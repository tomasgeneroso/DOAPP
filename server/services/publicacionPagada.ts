import { Op } from 'sequelize';
import { Job } from '../models/sql/Job.model.js';
import { User } from '../models/sql/User.model.js';
import { Notification } from '../models/sql/Notification.model.js';
import { MODULO_APROBACION_DE_PUBLICACIONES } from '../../shared/constants/modulos.js';
import {
  destinoDeLaPublicacionPagada,
  type DestinoDeLaPublicacionPagada,
  type MedioDePagoDeLaPublicacion,
} from '../../shared/jobs/destinoDeLaPublicacionPagada.js';
import { moduloActivo } from './moduleFlags.js';
import { avisarPagoRecibido } from './avisoDePago.js';
import { DONDE_ES_ADMIN } from '../utils/admins.js';
import logger from './logger.js';

/**
 * Lo que pasa con una publicación cuando se confirma su pago (spec 008, D14). Lo usan la vuelta del pago (`capture-order`) y el aviso de
 * Mercado Pago (webhook): antes cada uno decidía por su cuenta y no coincidían (el aviso la dejaba siempre en revisión, sin mirar el módulo).
 * El pago con saldo y la transferencia usan la misma regla (`destinoDeLaPublicacionPagada`).
 */

/** Freno de emergencia: el módulo «Aprobación de publicaciones pagadas». Arranca APAGADO: sin fila en la base, se considera apagado. */
export function frenoDePublicaciones(): Promise<boolean> {
  return moduloActivo(MODULO_APROBACION_DE_PUBLICACIONES, false);
}

/** El estado al que va una publicación pagada por este medio, con el freno como esté ahora. */
export async function destinoAhora(medio: MedioDePagoDeLaPublicacion): Promise<DestinoDeLaPublicacionPagada> {
  return destinoDeLaPublicacionPagada({ medio, frenoEncendido: await frenoDePublicaciones() });
}

export interface ResultadoPublicacionPagada {
  /** El trabajo que esperaba este pago, si existe. */
  job: any | null;
  /** true si esta llamada la cambió de estado; false si ya no esperaba el pago (otra confirmación llegó antes, o está publicada, cancelada…). */
  cambiado: boolean;
  /** Estado en que quedó el trabajo. */
  estado: string | null;
}

async function avisarAAdmins(titulo: string, mensaje: string, job: any, tipo: 'warning' | 'info'): Promise<void> {
  const admins = await User.findAll({ where: { ...DONDE_ES_ADMIN } });
  if (admins.length === 0) {
    logger.error('payments', `Publicación pagada y no hay ningún administrador a quien avisar: ${titulo}`, { data: { jobId: String(job.id) } });
  }
  for (const admin of admins) {
    await Notification.create({
      recipientId: admin.id,
      type: tipo,
      category: 'admin',
      title: titulo,
      message: mensaje,
      relatedModel: 'Job',
      relatedId: job.id,
      sentVia: ['in_app'],
    } as any).catch((e: unknown) => logger.error('payments', 'No se pudo avisar a un administrador de una publicación pagada', {
      data: { jobId: String(job.id), adminId: String(admin.id), error: (e as Error)?.message },
    }));
  }
}

/**
 * Publica (o deja esperando al administrador) el trabajo que esperaba el pago `payment`, que ya está confirmado y reclamado por quien llama.
 *
 * El cambio de estado es un UPDATE condicional (solo desde borrador o esperando el pago): si la vuelta del pago y el aviso de Mercado Pago
 * llegan juntos, uno solo publica y avisa. Una publicación ya publicada, completada o cancelada no se reabre.
 * Queda «sin revisar» (`reviewedAt` vacío) para la lista del administrador.
 */
export async function publicarLaPublicacionPagada(payment: any, medio: MedioDePagoDeLaPublicacion): Promise<ResultadoPublicacionPagada> {
  const job: any = await Job.findOne({ where: { publicationPaymentId: payment.id } });
  if (!job) return { job: null, cambiado: false, estado: null };

  const previousStatus = String(job.status);
  if (!['draft', 'pending_payment'].includes(previousStatus)) {
    logger.warn('payments', `Pago de publicación confirmado pero el trabajo está en "${previousStatus}": no se cambia`, {
      data: { paymentId: String(payment.id), jobId: String(job.id) },
    });
    return { job, cambiado: false, estado: previousStatus };
  }

  const estado = await destinoAhora(medio);
  const ahora = new Date();
  const [cambiados] = await Job.update(
    { status: estado, publicationPaid: true, publicationPaidAt: ahora, reviewedAt: null, reviewedBy: null } as any,
    { where: { id: job.id, status: { [Op.in]: ['draft', 'pending_payment'] } } as any },
  );
  if (cambiados === 0) {
    await job.reload();
    return { job, cambiado: false, estado: String(job.status) };
  }
  Object.assign(job, { status: estado, publicationPaid: true, publicationPaidAt: ahora, reviewedAt: null, reviewedBy: null });

  const monto = Number(payment.amount);
  const montoTexto = `$${monto.toLocaleString('es-AR')} ARS`;
  const enRevision = estado === 'pending_approval';
  let socketService: any = null;
  try {
    socketService = (await import('../index.js')).socketService;
  } catch (e: any) {
    logger.silentError('payments', 'No se pudo cargar el aviso en vivo de una publicación pagada', e, { jobId: String(job.id) });
  }

  if (enRevision) {
    await Notification.create({
      recipientId: payment.payerId,
      type: 'info',
      category: 'payment',
      title: 'Pago recibido: tu publicación está en revisión',
      message: `Recibimos el pago de "${job.title}". Un administrador la revisa y, apenas la apruebe, queda visible para los profesionales. Te avisamos.`,
      relatedModel: 'Job',
      relatedId: job.id,
      sentVia: ['in_app'],
    } as any);
    await avisarAAdmins(
      'Publicación pagada para aprobar',
      `El cliente pagó la publicación "${job.title}" (${montoTexto}). Aprobala o rechazala desde Publicaciones.`,
      job,
      'warning',
    );
    socketService?.notifyJobStatusChanged?.(job.toJSON(), previousStatus);
  } else {
    await Notification.create({
      recipientId: payment.payerId,
      type: 'success',
      category: 'payment',
      title: 'Trabajo publicado',
      message: `Tu trabajo "${job.title}" ha sido publicado exitosamente. Los profesionales pueden ahora enviar propuestas.`,
      relatedModel: 'Job',
      relatedId: job.id,
      sentVia: ['in_app'],
    } as any);
    await avisarAAdmins(
      'Publicación nueva sin revisar',
      `"${job.title}" se publicó al confirmarse su pago por Mercado Pago (${montoTexto}). Revisala desde Publicaciones: marcala revisada, o pausala o rechazala si no está bien.`,
      job,
      'info',
    );
    socketService?.notifyNewJob?.(job.toJSON());
    socketService?.notifyJobStatusChanged?.(job.toJSON(), previousStatus);
  }

  // La notificación dentro de la app ya se creó arriba; falta el email para quien pagó.
  await avisarPagoRecibido({
    userId: payment.payerId,
    titulo: enRevision ? 'Recibimos tu pago: tu publicación está en revisión' : 'Recibimos tu pago: tu trabajo está publicado',
    mensaje: enRevision
      ? `Recibimos el pago de "${job.title}". Un administrador la revisa y, apenas la apruebe, queda visible para los profesionales. Te avisamos.`
      : `Recibimos el pago de "${job.title}" y ya está publicado: los profesionales pueden enviar propuestas.`,
    monto,
    ruta: `/jobs/${job.id}`,
    notificarEnLaApp: false,
  });

  return { job, cambiado: true, estado };
}
