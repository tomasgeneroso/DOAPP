import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { Op } from 'sequelize';
import { config } from '../config/env.js';
import { Advertisement } from '../models/sql/Advertisement.model.js';
import { MAXIMO_DE_SEGUNDOS_POR_VISITA, esRebote } from '../../shared/promocion/rendimiento.js';

/**
 * Medir qué pasa después del clic en la tarjeta de un perfil promocionado (pedido del dueño, 2026-12-02): cuánto se quedó la persona en el perfil, si se fue enseguida y si escribió.
 * Son contadores por día de promoción, SIN personas ni direcciones de internet (Política de Privacidad, 1.5).
 *
 * Cómo se evita inflar los números a mano: el clic devuelve un token firmado que vale para UNA visita de UNA promoción, vence a las 2 horas y se firma con una clave derivada
 * (no sirve como sesión). Informar la visita exige ese token y solo se acepta una vez. Los números no se cobran ni cambian el precio: son para entender si la promoción sirve.
 */
export const VIDA_DE_LA_VISITA_SEGUNDOS = 2 * 60 * 60;

const claveDeLaVisita = (): string => crypto.createHash('sha256').update(`${config.jwtSecret}:visita-de-promocion`).digest('hex');

/** Las promociones de perfil que están al aire ahora para esa persona (una por día: no se superponen). */
const alAire = (perfilId: string, ahora: Date) => ({
  adType: 'profile',
  paymentStatus: 'paid',
  status: 'active',
  advertiserId: perfilId,
  startDate: { [Op.lte]: ahora },
  endDate: { [Op.gte]: ahora },
});

/**
 * Anota el clic en la tarjeta y devuelve el token de esa visita, o null si no había nada al aire. El clic de la propia persona SÍ cuenta (pedido del dueño, 2026-12-03: «el clic en mi
 * propia tarjeta debe sumar visitas y clics»); lo que no cuenta es MIRAR la propia tarjeta (las vistas las mide el muro y de ellas depende el precio de los días).
 */
export async function anotarClicEnLaTarjeta(perfilId: string): Promise<string | null> {
  const aviso = await Advertisement.findOne({ where: alAire(perfilId, new Date()) as any, attributes: ['id'] });
  if (!aviso) return null;
  await Advertisement.increment('clicks', { by: 1, where: { id: aviso.id } });
  return jwt.sign({ typ: 'visita-de-promocion', ad: String(aviso.id), jti: crypto.randomBytes(12).toString('hex') }, claveDeLaVisita(), { expiresIn: VIDA_DE_LA_VISITA_SEGUNDOS });
}

// Las visitas ya informadas (jti → cuándo se puede olvidar). En memoria: si el servidor se reinicia, una visita de las últimas 2 horas podría repetirse; son números informativos.
const informadas = new Map<string, number>();
const olvidarLasViejas = (ahora: number) => {
  for (const [jti, hasta] of informadas) if (hasta < ahora) informadas.delete(jti);
};

export type ResultadoDeLaVisita = 'anotada' | 'repetida' | 'invalida';

/** Anota cómo terminó una visita: los segundos que se quedó y si escribió. Una visita se informa una sola vez. */
export async function anotarVisitaDeLaTarjeta(token: unknown, segundos: unknown, contacto: unknown): Promise<ResultadoDeLaVisita> {
  if (typeof token !== 'string' || token.length === 0 || token.length > 2000) return 'invalida';
  let datos: { typ?: string; ad?: string; jti?: string };
  try {
    datos = jwt.verify(token, claveDeLaVisita()) as typeof datos;
  } catch {
    return 'invalida';
  }
  if (datos.typ !== 'visita-de-promocion' || !datos.ad || !datos.jti) return 'invalida';

  const ahora = Date.now();
  olvidarLasViejas(ahora);
  if (informadas.has(datos.jti)) return 'repetida';
  informadas.set(datos.jti, ahora + VIDA_DE_LA_VISITA_SEGUNDOS * 1000);

  const s = Math.min(MAXIMO_DE_SEGUNDOS_POR_VISITA, Math.max(0, Math.round(Number(segundos) || 0)));
  const escribio = contacto === true;
  await Advertisement.increment(
    { visits: 1, visitSeconds: s, bounces: esRebote(s, escribio) ? 1 : 0, contacts: escribio ? 1 : 0 },
    { where: { id: datos.ad, adType: 'profile' } as any },
  );
  return 'anotada';
}
