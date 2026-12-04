import crypto from 'crypto';
import { Op, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import { config } from '../config/env.js';
import { SurveyResponse } from '../models/sql/SurveyResponse.model.js';
import { SurveyGift } from '../models/sql/SurveyGift.model.js';
import { User } from '../models/sql/User.model.js';
import emailService from './email.js';
import { isBetaPhase } from './platformPhase.js';
import { fallaDeTarea } from './avisarFalla.js';
import { POLITICAS } from '../../shared/constants/policies.js';
import { diaArgentino } from '../../shared/fechas/zonaArgentina.js';
import {
  VERSION_DE_LA_ENCUESTA,
  formatearCodigoDeRegalo,
  normalizarCodigoDeRegalo,
  normalizarCorreoDeLaEncuesta,
  validarRespuestas,
  type Respuestas,
} from '../../shared/encuesta/preguntas.js';

/**
 * Encuesta de mercado y su regalo (pedido del dueño, 2026-12-05). Las respuestas y el regalo se guardan en tablas SEPARADAS y sin nada que las una (las respuestas llevan el día, no la hora):
 * el correo existe solo para mandar el regalo. Política de privacidad, 1.6.
 *
 * El regalo es UNA publicación libre de comisión: suma uno a `users.free_contracts_remaining`, el mismo contador de los contratos libres del lanzamiento y de los referidos (se gasta uno por
 * trabajo con comisión; durante la beta la comisión es 0% y no se gasta). Uso único: o por el enlace o por el código, una sola vez, y una sola vez por cuenta.
 */

const DIA_MS = 86_400_000;
const ALFABETO_DEL_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sin I, L, O, 0 ni 1: se confunden al escribirlos
const LARGO_DEL_CODIGO = 8;
const INTENTOS_DE_ENVIO = 5;
const DIAS_PARA_REINTENTAR = 3;

/** Huella con la clave del servidor: no se puede deshacer ni adivinar sin ella (un código de 8 letras no resistiría una huella simple si se filtrara la base). */
export const huella = (valor: string): string => crypto.createHmac('sha256', config.jwtSecret).update(valor).digest('hex');

export function generarCuerpoDelCodigo(): string {
  let cuerpo = '';
  for (let i = 0; i < LARGO_DEL_CODIGO; i++) cuerpo += ALFABETO_DEL_CODIGO[crypto.randomInt(ALFABETO_DEL_CODIGO.length)];
  return cuerpo;
}

const esRepetido = (e: any): boolean => e?.name === 'SequelizeUniqueConstraintError' || e?.parent?.code === '23505';

// ------------------------------------------------------------------ respuestas

export type ResultadoDeGuardar = { ok: true } | { ok: false; mensaje: string };

/** Valida contra la definición y guarda SOLO las respuestas que le tocaban a la persona, con el día argentino (nunca la hora ni nada de quien las mandó). */
export async function guardarRespuestas(crudo: unknown, ahora: Date = new Date()): Promise<ResultadoDeGuardar> {
  const v = validarRespuestas(crudo);
  if (v.ok === false) return { ok: false, mensaje: v.motivo };
  await SurveyResponse.create({ surveyVersion: VERSION_DE_LA_ENCUESTA, answers: v.respuestas as Respuestas, day: diaArgentino(ahora) } as never);
  return { ok: true };
}

// ------------------------------------------------------------------ el regalo

export type EstadoDelEnvio = 'enviado' | 'pendiente' | 'repetido' | 'invalido';

const venceElTexto = (fecha: Date): string => fecha.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: 'numeric', month: 'long', year: 'numeric' });

/** Manda el correo con un código NUEVO (el anterior nunca llegó o es el primero) y anota el intento. Devuelve si salió. */
async function mandarElRegalo(gift: SurveyGift): Promise<boolean> {
  const cuerpo = generarCuerpoDelCodigo();
  const codigo = formatearCodigoDeRegalo(cuerpo);
  // Primero se anota el código nuevo y el intento: si el correo sale y la base falla después, el código que llegó es el que vale.
  await gift.update({ codeHash: huella(cuerpo), sendAttempts: (gift.sendAttempts ?? 0) + 1 } as never);
  const enlace = `${config.clientUrl}/regalo/${codigo}`;
  const salio = await emailService.sendRegaloDeLaEncuesta(String(gift.email), codigo, enlace, venceElTexto(new Date(gift.expiresAt)), await isBetaPhase());
  if (salio) await gift.update({ sentAt: new Date() } as never);
  return salio;
}

/**
 * Crea el regalo de un correo y lo manda. Un mismo correo (o sus variantes: puntos de Gmail, «+etiqueta») recibe UN solo regalo; el segundo pedido no hace nada y la pantalla responde
 * lo mismo que al primero (así no se puede averiguar qué correos ya participaron). Si el correo no sale ahora, queda `pendiente` y `reenviarRegalosPendientes` lo reintenta.
 */
export async function emitirRegalo(correoCrudo: unknown, ahora: Date = new Date()): Promise<EstadoDelEnvio> {
  const c = normalizarCorreoDeLaEncuesta(correoCrudo);
  if (!c) return 'invalido';
  let gift: SurveyGift;
  try {
    gift = await SurveyGift.create({
      emailKey: huella(c.clave),
      email: c.correo,
      codeHash: huella(`sin-enviar:${crypto.randomUUID()}`),
      expiresAt: new Date(ahora.getTime() + POLITICAS.REGALO_DE_ENCUESTA_VENCE_DIAS * DIA_MS),
    } as never);
  } catch (e) {
    if (esRepetido(e)) return 'repetido';
    throw e;
  }
  try {
    return (await mandarElRegalo(gift)) ? 'enviado' : 'pendiente';
  } catch (e) {
    fallaDeTarea('regalo-de-la-encuesta', 'No se pudo mandar el regalo de la encuesta', e);
    return 'pendiente';
  }
}

/** Reintenta los regalos que no salieron (cada hora): hasta 5 intentos y solo durante 3 días; pasado eso se deja de intentar y el correo se borra con la limpieza. */
export async function reenviarRegalosPendientes(ahora: Date = new Date()): Promise<{ intentados: number; enviados: number }> {
  const pendientes = await SurveyGift.findAll({
    where: {
      sentAt: null,
      redeemedAt: null,
      email: { [Op.ne]: null },
      sendAttempts: { [Op.lt]: INTENTOS_DE_ENVIO },
      expiresAt: { [Op.gt]: ahora },
      createdAt: { [Op.gt]: new Date(ahora.getTime() - DIAS_PARA_REINTENTAR * DIA_MS) },
    } as never,
    limit: 50,
    order: [['createdAt', 'ASC']],
  });
  let enviados = 0;
  for (const gift of pendientes) {
    try {
      if (await mandarElRegalo(gift)) enviados++;
    } catch (e) {
      fallaDeTarea('regalo-de-la-encuesta', 'No se pudo reenviar un regalo de la encuesta', e);
    }
  }
  return { intentados: pendientes.length, enviados };
}

export type EstadoDelRegalo = 'disponible' | 'usado' | 'vencido' | 'no_existe';

/** Qué le pasa a un código: lo usan la pantalla de canje (para decir qué hacer) y el canje mismo. No dice de quién es ni qué correo lo recibió. */
export async function estadoDelRegalo(codigoCrudo: unknown, ahora: Date = new Date()): Promise<EstadoDelRegalo> {
  const cuerpo = normalizarCodigoDeRegalo(codigoCrudo);
  if (!cuerpo) return 'no_existe';
  const gift = await SurveyGift.findOne({ where: { codeHash: huella(cuerpo) }, attributes: ['id', 'redeemedAt', 'expiresAt'] });
  if (!gift) return 'no_existe';
  if (gift.redeemedAt) return 'usado';
  if (new Date(gift.expiresAt).getTime() <= ahora.getTime()) return 'vencido';
  return 'disponible';
}

export type ResultadoDelCanje = { ok: true; regaloId: string } | { ok: false; status: number; code: string; mensaje: string };

const MENSAJES_DEL_CANJE: Record<Exclude<EstadoDelRegalo, 'disponible'>, { status: number; code: string; mensaje: string }> = {
  no_existe: { status: 404, code: 'REGALO_INEXISTENTE', mensaje: 'No encontramos ese código. Revisalo: está en el correo del regalo (empieza con ENC).' },
  usado: { status: 409, code: 'REGALO_YA_USADO', mensaje: 'Ese regalo ya se usó: es de un solo uso.' },
  vencido: { status: 410, code: 'REGALO_VENCIDO', mensaje: 'Ese regalo venció.' },
};

/**
 * Canjea el regalo para una cuenta: marca el código como usado Y suma el contrato libre en la MISMA transacción (o las dos cosas o ninguna). El UPDATE condicional hace que dos canjes
 * simultáneos del mismo código no sumen dos veces, y el índice único de `redeemed_by` impide que una misma cuenta canjee dos regalos de la encuesta.
 */
export async function canjearRegalo(userId: string, codigoCrudo: unknown, ahora: Date = new Date()): Promise<ResultadoDelCanje> {
  const cuerpo = normalizarCodigoDeRegalo(codigoCrudo);
  if (!cuerpo) return { ok: false, status: 400, code: 'CODIGO_INVALIDO', mensaje: 'El código no tiene el formato correcto. Es el que figura en el correo del regalo (ENC-XXXX-XXXX).' };
  const hash = huella(cuerpo);
  try {
    return await sequelize.transaction(async (t): Promise<ResultadoDelCanje> => {
      const [filas] = (await sequelize.query(
        `UPDATE survey_gifts SET redeemed_by = :userId, redeemed_at = CAST(:ahora AS timestamptz), email = NULL
          WHERE code_hash = :hash AND redeemed_at IS NULL AND expires_at > CAST(:ahora AS timestamptz) RETURNING id`,
        { replacements: { userId, hash, ahora: ahora.toISOString() }, transaction: t },
      )) as unknown as [Array<{ id: string }>, unknown];
      if (!filas || filas.length === 0) {
        const gift = await SurveyGift.findOne({ where: { codeHash: hash }, attributes: ['id', 'redeemedAt', 'expiresAt'], transaction: t });
        const estado: Exclude<EstadoDelRegalo, 'disponible'> = !gift ? 'no_existe' : gift.redeemedAt ? 'usado' : 'vencido';
        return { ok: false, ...MENSAJES_DEL_CANJE[estado] };
      }
      const [sumadas] = await User.update({ freeContractsRemaining: literal('COALESCE("free_contracts_remaining", 0) + 1') } as never, { where: { id: userId }, transaction: t });
      // Si no se sumó a ninguna cuenta (no existe), se deshace TODO: el código vuelve a estar sin usar.
      if (sumadas !== 1) throw new Error('CUENTA_INEXISTENTE_AL_CANJEAR');
      return { ok: true, regaloId: filas[0].id };
    });
  } catch (e) {
    if (esRepetido(e)) {
      return { ok: false, status: 409, code: 'YA_CANJEASTE_UN_REGALO', mensaje: 'Esta cuenta ya canjeó un regalo de la encuesta: hay uno por persona.' };
    }
    throw e;
  }
}

// ------------------------------------------------------------------ limpieza

/**
 * Cada día: el correo se borra del regalo canjeado o vencido (y del que no se pudo mandar en 3 días); y a los `REGALO_DE_ENCUESTA_SE_GUARDA_DIAS` (400) días se borra el registro entero,
 * con su huella. Lo que dice la Política de privacidad (1.6) es esto.
 */
export async function limpiarRegalosViejos(ahora: Date = new Date()): Promise<{ sinCorreo: number; borrados: number }> {
  const [, sinCorreo] = (await sequelize.query(
    `UPDATE survey_gifts SET email = NULL
      WHERE email IS NOT NULL
        AND (redeemed_at IS NOT NULL OR expires_at <= CAST(:ahora AS timestamptz) OR (sent_at IS NULL AND created_at <= CAST(:ahora AS timestamptz) - make_interval(days => :reintento)))`,
    { replacements: { ahora: ahora.toISOString(), reintento: DIAS_PARA_REINTENTAR } },
  )) as unknown as [unknown, { rowCount?: number }];
  const [, borrados] = (await sequelize.query('DELETE FROM survey_gifts WHERE created_at <= CAST(:ahora AS timestamptz) - make_interval(days => :dias)', {
    replacements: { ahora: ahora.toISOString(), dias: POLITICAS.REGALO_DE_ENCUESTA_SE_GUARDA_DIAS },
  })) as unknown as [unknown, { rowCount?: number }];
  return { sinCorreo: sinCorreo?.rowCount ?? 0, borrados: borrados?.rowCount ?? 0 };
}
