import { Op } from 'sequelize';
import { Job } from '../models/sql/Job.model.js';
import { Contract } from '../models/sql/Contract.model.js';
import { Proposal } from '../models/sql/Proposal.model.js';
import { User } from '../models/sql/User.model.js';
import { Notification } from '../models/sql/Notification.model.js';
import emailService from '../services/email.js';
import cacheService from '../services/cacheService.js';
import { fallaDeTarea } from '../services/avisarFalla.js';

/**
 * Una publicación a la que nadie se postuló y cuya hora de inicio ya llegó se PAUSA y se le avisa al cliente que actualice la fecha
 * (regla del dueño, 2026-12-09; informe UX 2026-12-05, hallazgo 17).
 *
 * Pausa, no cancela: el pago de la publicación sigue con ella y se vuelve a publicar con la fecha nueva, sin pagar otra vez. Antes una
 * publicación así seguía abierta pasada su hora (recibía postulaciones a un trabajo que ya no se podía contratar) y se cancelaba recién
 * al pasar la fecha de FIN, con la devolución del pago (autoCancelExpiredJobs).
 *
 * Mientras siga pausada por este motivo no se cancela sola: espera a que el cliente actualice la fecha o la cancele él.
 * Reanudarla sin cambiar la fecha no se permite (ver PATCH /api/jobs/:id/resume): volvería a la misma situación.
 *
 * Si nunca se reprograma, queda pausada y el pago sigue a favor del cliente hasta que lo reclame (cancelando la publicación):
 * ninguna tarea la cancela ni la devuelve sola (decisión del dueño, 2026-12-09).
 */

export const TITULO_DEL_AVISO = 'Actualizá la fecha de tu publicación';

export function mensajeDelAviso(titulo: string): string {
  return (
    `Llegó la fecha que propusiste para «${titulo}» y nadie se postuló, así que la pausamos. ` +
    'Actualizá la fecha para volver a publicarla: el pago sigue a tu favor en la publicación, sin vencimiento, y con el mismo precio no pagás de nuevo ' +
    '(si subís el precio, pagás sólo la diferencia). Si ya no lo necesitás, podés cancelarla desde la publicación y lo que corresponde devolver pasa a tu saldo.'
  );
}

/** ¿Nadie se postuló nunca y no hay contrato? (Las postulaciones se cuentan todas, igual que en autoCancelExpiredJobs.) */
export async function nadieSePostulo(jobId: string): Promise<boolean> {
  const [postulaciones, contratos] = await Promise.all([
    Proposal.count({ where: { jobId } }),
    Contract.count({ where: { jobId, status: { [Op.notIn]: ['cancelled', 'rejected'] } } as any }),
  ]);
  return postulaciones === 0 && contratos === 0;
}

/** Pausa UNA publicación abierta sin postulados y avisa al cliente. Devuelve si la pausó. */
export async function pausarPorFaltaDePostulados(job: Job, enviarCorreo = true): Promise<boolean> {
  if (job.status !== 'open' || (job as any).doerId) return false;
  if (!(await nadieSePostulo(String(job.id)))) return false;

  job.previousStatus = 'open' as any;
  job.status = 'paused' as any;
  await job.save();

  await Notification.create({
    recipientId: job.clientId,
    type: 'job_no_applicants',
    category: 'jobs',
    title: TITULO_DEL_AVISO,
    message: mensajeDelAviso(job.title),
    relatedModel: 'Job',
    relatedId: job.id,
    actionText: 'Actualizar la fecha',
    data: { jobId: job.id, noApplicants: true, pausadaSinPostulados: true },
    read: false,
  } as any);

  if (enviarCorreo) {
    try {
      const cliente: any = (job as any).client || (await User.findByPk(job.clientId, { attributes: ['id', 'name', 'email'] }));
      if (cliente?.email) {
        await emailService.sendEmail({
          to: cliente.email,
          subject: `${TITULO_DEL_AVISO}: ${job.title}`,
          html: `
            <h2>${TITULO_DEL_AVISO}</h2>
            <p>Hola ${cliente.name || ''},</p>
            <p>${mensajeDelAviso(job.title)}</p>
            <p>
              <a href="${process.env.CLIENT_URL}/jobs/${job.id}/edit"
                 style="display: inline-block; padding: 12px 24px; background-color: #F77B19; color: #0B1423; text-decoration: none; border-radius: 8px; font-weight: bold;">
                Actualizar la fecha
              </a>
            </p>
          `,
        });
      }
    } catch (e: any) {
      fallaDeTarea('pausaSinPostulados', `No se pudo enviar el correo de la publicación ${job.id} pausada sin postulados:`, e?.message);
    }
  }
  return true;
}

/** Recorre las publicaciones abiertas cuya hora de inicio ya llegó, sin nadie elegido. Si se pasa un cliente, solo las suyas. */
export async function pausarPublicacionesSinPostulados(ahora: Date = new Date(), clienteId?: string): Promise<number> {
  const candidatas = await Job.findAll({
    where: {
      status: 'open',
      startDate: { [Op.lte]: ahora },
      doerId: null,
      ...(clienteId ? { clientId: clienteId } : {}),
    } as any,
    limit: 500,
  });
  let pausadas = 0;
  for (const job of candidatas) {
    try {
      if (await pausarPorFaltaDePostulados(job)) pausadas++;
    } catch (e: any) {
      fallaDeTarea('pausaSinPostulados', `No se pudo pausar la publicación ${job.id} sin postulados:`, e?.message);
    }
  }
  if (pausadas > 0) cacheService.delPattern('jobs:*');
  return pausadas;
}

/** ¿Está pausada porque nadie se postuló y la fecha ya pasó? Entonces no se cancela sola ni se reanuda sin cambiar la fecha. */
export async function pausadaEsperandoFechaNueva(job: Job, ahora: Date = new Date()): Promise<boolean> {
  if (job.status !== 'paused' || (job as any).pausedByAdmin || (job as any).pausedForInactivityAt) return false;
  if (!job.startDate || new Date(job.startDate).getTime() > ahora.getTime()) return false;
  return nadieSePostulo(String(job.id));
}
