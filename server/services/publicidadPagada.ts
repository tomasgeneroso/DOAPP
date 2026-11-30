/**
 * Lo que le pasa a un aviso cuando entra la plata, cuando el equipo lo aprueba o lo saca, y cuando se termina. Hay UNA función para activar lo que un pago compra y la
 * usan todas las puertas que confirman un pago (la vuelta de Mercado Pago y la aprobación manual del equipo). La regla de estados está en `shared/publicidad/avisos.ts`.
 */
import { Op } from 'sequelize';
import cron from 'node-cron';
import { Advertisement } from '../models/sql/Advertisement.model.js';
import { Payment } from '../models/sql/Payment.model.js';
import { Notification } from '../models/sql/Notification.model.js';
import { User } from '../models/sql/User.model.js';
import { DONDE_ES_ADMIN } from '../utils/admins.js';
import { conSistema } from '../db/contextoRls.js';
import { logEvento } from '../utils/auditLog.js';
import { avisarPorTodosLados } from './avisarPorTodosLados.js';
import { fallaDeTarea } from './avisarFalla.js';
import logger from './logger.js';
import { FORMATOS_DE_AVISO, accionesDelEquipo, estadoDelAviso, periodoAlPublicar, type EstadoDelAviso } from '../../shared/publicidad/avisos.js';

export const TIPOS_DE_PAGO_DE_PUBLICIDAD: readonly string[] = ['advertisement', 'profile_promotion'];
const FORMATOS: string[] = [...FORMATOS_DE_AVISO];

const dia = (d: Date) => d.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric' });
const pesos = (n: number) => `$${Number(n).toLocaleString('es-AR')}`;

/** El estado de AHORA de los pagos ligados a esos avisos (por id de pago). */
export async function estadosDeLosPagos(avisos: Array<{ paymentId?: string | null }>): Promise<Map<string, string>> {
  const ids = [...new Set(avisos.map((a) => a.paymentId).filter(Boolean).map(String))];
  if (ids.length === 0) return new Map();
  const pagos: any[] = await conSistema(() => Payment.findAll({ where: { id: { [Op.in]: ids } } as any, attributes: ['id', 'status'] }));
  return new Map(pagos.map((p) => [String(p.id), String(p.status)]));
}

export async function conSuEstado<T extends Advertisement>(avisos: T[]): Promise<Array<{ aviso: T; estadoDelPago: string | null; estado: EstadoDelAviso }>> {
  const pagos = await estadosDeLosPagos(avisos);
  const ahora = new Date();
  return avisos.map((aviso) => {
    const estadoDelPago = aviso.paymentId ? pagos.get(String(aviso.paymentId)) ?? null : null;
    return { aviso, estadoDelPago, estado: estadoDelAviso(aviso as any, estadoDelPago, ahora) };
  });
}

/**
 * Lo que se muestra al público: solo lo que HOY está publicado y con la plata adentro. Con `exigirPago`, además tiene que tener un pago ligado: a un aviso de un
 * anunciante solo se llega pagando.
 */
export async function soloLosQueSePuedenMostrar<T extends Advertisement>(avisos: T[], { exigirPago }: { exigirPago: boolean }): Promise<T[]> {
  return (await conSuEstado(avisos)).filter((x) => x.estado === 'publicado' && (!exigirPago || x.estadoDelPago === 'completed')).map((x) => x.aviso);
}

async function avisarAlEquipo(titulo: string, mensaje: string, relatedModel: string, relatedId: string, tipo: 'info' | 'error' = 'info'): Promise<void> {
  try {
    const equipo: any[] = await conSistema(() => User.findAll({ where: { [Op.or]: [DONDE_ES_ADMIN, { adminRole: 'marketing' }] } as any, attributes: ['id'] }));
    for (const persona of equipo) {
      await conSistema(() => Notification.create({ recipientId: persona.id, type: tipo, category: 'admin', title: titulo, message: mensaje, relatedModel, relatedId, actionUrl: '/admin/publicidad', actionText: 'Ver', sentVia: ['in_app'] } as any));
    }
  } catch (e: any) {
    logger.silentError('payments', `No se pudo avisar al equipo: ${titulo}`, e, { relatedId });
  }
}

async function avisarAQuienAnuncia(userId: string, titulo: string, mensaje: string, relatedId: string, tipo: 'info' | 'success' | 'warning' = 'info', relatedModel = 'Advertisement'): Promise<void> {
  try {
    await avisarPorTodosLados({ userId: String(userId), titulo, mensaje, ruta: '/publicidad', tipo, categoria: 'payment', relatedModel, relatedId });
  } catch (e: any) {
    logger.silentError('payments', `No se pudo avisar a quien anuncia: ${titulo}`, e, { userId });
  }
}

export const avisarAvisoParaRevisar = (aviso: Advertisement) =>
  avisarAlEquipo('Aviso nuevo para revisar', `«${aviso.title}» espera revisión en Publicidad.`, 'Advertisement', String(aviso.id));

/**
 * Activa lo que compra un pago de publicidad YA CONFIRMADO. Repetirla no hace nada (cada aviso se activa con un cambio condicionado a que siga sin pagar).
 * Si la plata entró y no quedó nada para activar (el aviso se borró, se rechazó o se pagó dos veces), se le avisa al equipo y a quien pagó.
 */
export async function activarPublicidadDeUnPago(payment: { id: string; payerId: string; paymentType: string; status: string; amount: unknown; metadata?: any }): Promise<{ activados: number; yaEstaban: boolean }> {
  if (!TIPOS_DE_PAGO_DE_PUBLICIDAD.includes(String(payment.paymentType)) || String(payment.status) !== 'completed') return { activados: 0, yaEstaban: false };
  return conSistema(async () => {
    const meta = payment.metadata || {};
    const ids: string[] = Array.isArray(meta.advertisementIds) ? meta.advertisementIds.map(String) : [];
    const yaActivados = await Advertisement.count({ where: { paymentId: String(payment.id), paymentStatus: 'paid' } as any });
    if (yaActivados > 0) return { activados: 0, yaEstaban: true };

    let activados = 0;
    let desde: Date | null = null;
    if (payment.paymentType === 'profile_promotion') {
      const [n] = ids.length
        ? await Advertisement.update(
            { paymentStatus: 'paid', status: 'active', isApproved: true, approvedAt: new Date(), paymentId: String(payment.id) } as any,
            { where: { id: { [Op.in]: ids }, advertiserId: payment.payerId, adType: 'profile', paymentStatus: 'pending' } as any },
          )
        : [0];
      activados = n;
    } else {
      for (const id of ids) {
        const aviso: any = await Advertisement.findOne({ where: { id, advertiserId: payment.payerId, adType: { [Op.in]: FORMATOS }, paymentStatus: 'pending' } as any });
        if (!aviso) continue;
        const sePublica = !!aviso.isApproved && aviso.status === 'pending';
        const periodo = periodoAlPublicar(aviso.startDate, aviso.endDate);
        const neto = Number(meta.neto) || Number(aviso.totalPrice);
        const [n] = await Advertisement.update(
          { paymentStatus: 'paid', paymentId: String(payment.id), totalPrice: neto, pricePerDay: Math.round(neto / (periodo.meses * 30)), ...(sePublica ? { status: 'active', startDate: periodo.inicio, endDate: periodo.fin } : {}) } as any,
          { where: { id, paymentStatus: 'pending' } as any },
        );
        if (n && sePublica) {
          activados += 1;
          desde = periodo.inicio;
        }
      }
    }

    if (activados === 0) {
      await logEvento({
        action: 'advertisement.paid_without_service', actor: 'publicidad', category: 'payment', severity: 'high',
        description: `Entró el pago ${payment.id} de publicidad por ${pesos(Number(payment.amount))} y no quedó nada para publicar.`,
        targetModel: 'Payment', targetId: String(payment.id), metadata: { avisos: ids },
      });
      await avisarAlEquipo('Publicidad cobrada sin nada para publicar', `Entró un pago de ${pesos(Number(payment.amount))} y el aviso no se pudo publicar (se borró, se rechazó o ya estaba pago). Revisalo en «Pagos» y devolvé el dinero si corresponde.`, 'Payment', String(payment.id), 'error');
      await avisarAQuienAnuncia(payment.payerId, 'Recibimos tu pago: lo revisa el equipo', `Entró tu pago de ${pesos(Number(payment.amount))} y no pudimos publicar con él. El equipo lo revisa y te escribe. Con este pago alcanza: esperá nuestra respuesta.`, String(payment.id), 'warning', 'Payment');
      return { activados: 0, yaEstaban: false };
    }

    if (payment.paymentType === 'profile_promotion') {
      await Notification.create({
        recipientId: payment.payerId, type: 'success', category: 'payment', title: 'Tu perfil está promocionado',
        message: `Se activaron ${activados} ${activados === 1 ? 'día' : 'días'} de promoción en los días que elegiste.`,
        relatedModel: 'Payment', relatedId: String(payment.id), sentVia: ['in_app'],
      } as any);
    } else {
      const yaEmpezo = !desde || desde.getTime() <= Date.now();
      await avisarAQuienAnuncia(payment.payerId, yaEmpezo ? 'Tu aviso está publicado' : 'Tu aviso está pagado', yaEmpezo ? 'Recibimos tu pago y tu aviso ya se está mostrando.' : `Recibimos tu pago. Tu aviso empieza a mostrarse el ${dia(desde!)}.`, ids[0], 'success');
    }
    return { activados, yaEstaban: false };
  });
}

/** Aprobar: sin pago, queda «aprobado, falta pagar». Con el pago ya adentro (cargas viejas), se publica. Devuelve null si ya no se podía. */
export async function aprobarAviso(aviso: Advertisement, quien: string): Promise<EstadoDelAviso | null> {
  const [{ estado }] = await conSuEstado([aviso]);
  if (!accionesDelEquipo(aviso as any, estado).aprobar) return null;
  const pagado = aviso.paymentStatus === 'paid';
  const periodo = pagado ? periodoAlPublicar(aviso.startDate, aviso.endDate) : null;
  const [n] = await Advertisement.update(
    { isApproved: true, approvedBy: quien, approvedAt: new Date(), ...(periodo ? { status: 'active', startDate: periodo.inicio, endDate: periodo.fin } : {}) } as any,
    { where: { id: aviso.id, isApproved: false, status: 'pending' } as any },
  );
  if (!n) return null;
  await avisarAQuienAnuncia(
    String(aviso.advertiserId),
    pagado ? 'Tu aviso está publicado' : 'Aprobamos tu aviso: falta el pago',
    pagado ? `Aprobamos «${aviso.title}» y ya está publicado.` : `Aprobamos «${aviso.title}». Entrá a Publicidad y pagalo para que se publique.`,
    String(aviso.id),
    'success',
  );
  await aviso.reload();
  return (await conSuEstado([aviso]))[0].estado;
}

/** Rechazar (antes de pagar) o sacar de la web (ya pagado). La plata no se toca: se decide desde «Pagos». */
export async function rechazarAviso(aviso: Advertisement, quien: string, motivo: string): Promise<boolean> {
  const [{ estado }] = await conSuEstado([aviso]);
  if (!accionesDelEquipo(aviso as any, estado).rechazar) return false;
  const [n] = await Advertisement.update(
    { status: 'rejected', isApproved: false, rejectionReason: motivo, approvedBy: quien } as any,
    { where: { id: aviso.id, status: { [Op.ne]: 'rejected' } } as any },
  );
  if (!n) return false;
  const pagado = aviso.paymentStatus === 'paid';
  await avisarAQuienAnuncia(
    String(aviso.advertiserId),
    pagado ? 'Sacamos tu aviso de la web' : 'No aprobamos tu aviso',
    `«${aviso.title}»: ${motivo}${pagado ? ' Por el pago, escribinos a soporte.' : ' No se cobró nada.'}`,
    String(aviso.id),
    'warning',
  );
  await aviso.reload();
  return true;
}

/** Marca como terminados los avisos cuyo período se cumplió y se lo dice a quien anuncia. */
export async function vencerAvisos(ahora: Date = new Date()): Promise<number> {
  return conSistema(async () => {
    const cumplidos: any[] = await Advertisement.findAll({ where: { status: { [Op.in]: ['active', 'paused'] }, endDate: { [Op.lt]: ahora } } as any, limit: 500 });
    let n = 0;
    for (const aviso of cumplidos) {
      const [cambio] = await Advertisement.update({ status: 'expired' } as any, { where: { id: aviso.id, status: { [Op.in]: ['active', 'paused'] } } as any });
      if (!cambio) continue;
      n += 1;
      // Las promociones de perfil son de a un día: un aviso por cada una sería ruido.
      if (FORMATOS.includes(aviso.adType)) await avisarAQuienAnuncia(aviso.advertiserId, 'Tu aviso terminó', `Se cumplió el período pagado de «${aviso.title}».`, String(aviso.id));
    }
    return n;
  });
}

export function startVencimientoDeAvisos(): void {
  cron.schedule('10 * * * *', async () => {
    try {
      const n = await vencerAvisos();
      if (n > 0) logger.info('payments', `Terminaron ${n} aviso(s) publicitario(s).`);
    } catch (e) {
      fallaDeTarea('vencimientoDeAvisos', '❌ [CRON] vencimientoDeAvisos:', (e as Error).message);
    }
  });
}
