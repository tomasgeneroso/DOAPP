import cron from 'node-cron';
import { Job } from '../models/sql/Job.model.js';
import { User } from '../models/sql/User.model.js';
import { Notification } from '../models/sql/Notification.model.js';
import emailService from '../services/email.js';
import { Op } from 'sequelize';
import { fallaDeTarea } from '../services/avisarFalla.js';
import { HORAS_PARA_DEFINIR_EL_FIN, puedeVolverAPublicarse, seCancelaPorFaltaDeFin, vencimientoDelFin, enHoraArgentina } from '../../shared/jobs/fechaDeFinFlexible.js';

/**
 * Cron job para suspender trabajos con fecha final flexible (endDateFlexible = true)
 * que no tienen fecha de fin definida 24 horas antes del inicio.
 *
 * Para quien publica es «la publicación se canceló sola»: vuelve a publicarse cuando elige una fecha u hora nueva (la fecha de fin,
 * o un inicio que deje otra vez más de 24 h para arreglarla). Ver shared/jobs/fechaDeFinFlexible.ts.
 *
 * Se ejecuta cada hora.
 */
/**
 * Cancela sola una publicación por no tener la fecha de fin a tiempo (estado `suspended`) y le avisa a quien publicó. La usan el barrido de cada
 * hora y la aprobación de un administrador (D-QA-02).
 */
export async function suspenderPorFaltaDeFin(job: any): Promise<void> {
  if (!job.client && job.clientId) job.client = await User.findByPk(job.clientId, { attributes: ['id', 'name', 'email'] });
  // Cambiar estado a suspended
  job.status = 'suspended';
  await job.save();

  const client = job.client as any;

  // Notificación al cliente
  await Notification.create({
    recipientId: job.clientId,
    type: 'warning',
    category: 'jobs',
    title: 'Se canceló tu publicación: faltó la fecha de fin',
    message: `La publicación de "${job.title}" se canceló sola porque no cargaste la fecha de fin hasta ${HORAS_PARA_DEFINIR_EL_FIN} horas antes del inicio. Para volver a publicarla, editá el trabajo y elegí una fecha u hora nueva: la fecha de fin que arreglaste con el trabajador, o un inicio más adelante.`,
    relatedModel: 'Job',
    relatedId: job.id,
    actionText: 'Editar trabajo',
    data: {
      jobId: job.id,
      reason: 'missing_end_date',
    },
    read: false,
  });

  // Email al cliente
  if (client?.email) {
    await emailService.sendEmail({
      to: client.email,
      subject: `⚠️ Se canceló tu publicación: ${job.title}`,
      html: `
        <h2>Se canceló tu publicación</h2>
        <p>La publicación de <strong>"${job.title}"</strong> se canceló sola porque no cargaste la fecha de fin hasta ${HORAS_PARA_DEFINIR_EL_FIN} horas antes del inicio.</p>
        <p>Para volver a publicarla, editá el trabajo y elegí una fecha u hora nueva: la fecha de fin que arreglaste con el trabajador, o un inicio más adelante.</p>
        <p>
          <a href="${process.env.CLIENT_URL}/jobs/${job.id}/edit"
             style="display: inline-block; padding: 12px 24px; background-color: #f59e0b; color: white; text-decoration: none; border-radius: 8px; font-weight: bold;">
            Editar trabajo
          </a>
        </p>
        <p style="color: #666; font-size: 12px;">
          Cuando guardes la fecha nueva, la publicación vuelve a estar visible.
        </p>
      `,
    });
  }
}

/** Cuánto antes del vencimiento se le avisa al administrador que aprueba (decisión del dueño, 2026-12-12). */
export const AVISO_AL_ADMIN_MINUTOS = 60;

export interface RevisionDelFinAlPublicar {
  /** Ya estaba vencida: se canceló en el momento, como lo habría hecho el barrido. */
  suspendida: boolean;
  /** Le falta menos de una hora para vencer: el aviso para el administrador. */
  avisoAlAdmin: string | null;
}

/**
 * D-QA-02 (dueño, 2026-12-12): cuando un administrador aprueba una publicación (o su pago), se corre la misma regla del barrido SOLO para ese
 * trabajo, en vez de esperar a la próxima hora en punto. Si ya venció, se cancela en el momento; si vence en menos de una hora, se le avisa al
 * administrador. No hay un barrido más frecuente.
 */
export async function revisarElFinAlPublicar(job: any, ahora = new Date()): Promise<RevisionDelFinAlPublicar> {
  if (!job || job.status !== 'open' || !job.endDateFlexible || job.endDate || !job.startDate) return { suspendida: false, avisoAlAdmin: null };
  if (seCancelaPorFaltaDeFin(job, ahora)) {
    await suspenderPorFaltaDeFin(job);
    return {
      suspendida: true,
      avisoAlAdmin: `Se aprobó, pero se canceló sola en el momento: no tiene fecha de fin y el plazo para cargarla venció el ${enHoraArgentina(vencimientoDelFin(job.startDate))}. Se le avisó a quien publicó.`,
    };
  }
  const falta = vencimientoDelFin(job.startDate).getTime() - ahora.getTime();
  if (falta < AVISO_AL_ADMIN_MINUTOS * 60_000) {
    return {
      suspendida: false,
      avisoAlAdmin: `Atención: no tiene fecha de fin y el plazo para cargarla vence el ${enHoraArgentina(vencimientoDelFin(job.startDate))} (en ${Math.max(1, Math.round(falta / 60_000))} min). Si no la carga, se cancela sola.`,
    };
  }
  return { suspendida: false, avisoAlAdmin: null };
}

/**
 * Una corrida del barrido: suspende las vencidas y reactiva las que ya tienen fecha nueva. Separada del cron para poder probarla con una hora
 * dada (H-03 del informe del 12/12).
 */
export async function barrerFinesFlexibles(now = new Date()): Promise<{ suspendidas: number; reactivadas: number }> {
      console.log('🔍 [CRON] Verificando trabajos con fecha final flexible...');

      const twentyFourHoursFromNow = new Date(now.getTime() + HORAS_PARA_DEFINIR_EL_FIN * 60 * 60 * 1000);

      // 1. SUSPENDER: Buscar trabajos con endDateFlexible=true que comienzan en las próximas 24 horas
      // y que aún no tienen fecha de fin definida
      const jobsToSuspend = await Job.findAll({
        where: {
          status: 'open',
          endDateFlexible: true,
          endDate: null, // No tiene fecha de fin definida
          startDate: {
            [Op.lte]: twentyFourHoursFromNow,
            [Op.gt]: now,
          },
        },
        include: [
          {
            model: User,
            as: 'client',
            attributes: ['id', 'name', 'email'],
          },
        ],
      });

      if (jobsToSuspend.length > 0) {
        console.log(`⚠️  [CRON] Encontrados ${jobsToSuspend.length} trabajos para suspender por falta de fecha final`);

        for (const job of jobsToSuspend) {
          try {
            await suspenderPorFaltaDeFin(job);
            console.log(`⏸️  [CRON] Trabajo "${job.title}" (${job.id}) suspendido por falta de fecha final`);
          } catch (error) {
            fallaDeTarea('suspendFlexibleEndDateJobs', `❌ [CRON] Error suspendiendo trabajo ${job.id}:`, error);
          }
        }
      } else {
        console.log('✅ [CRON] No hay trabajos para suspender por fecha final flexible');
      }

      // 2. REACTIVAR: las canceladas por falta de fin que ya tienen una fecha u hora nueva (normalmente se reactivan al guardar la
      // edición; esto cubre lo que haya quedado).
      const jobsToReactivate = await Job.findAll({
        where: {
          status: 'suspended',
          startDate: { [Op.gt]: now }, // Solo si la fecha de inicio aún no pasó
        },
        include: [
          {
            model: User,
            as: 'client',
            attributes: ['id', 'name', 'email'],
          },
        ],
      });

      let reactivadas = 0;
      if (jobsToReactivate.length > 0) {
        console.log(`🔄 [CRON] Encontrados ${jobsToReactivate.length} trabajos para reactivar`);

        for (const job of jobsToReactivate) {
          try {
            // Verificar que la fecha de fin sea válida (después de la fecha de inicio)
            // Las que suspendió un administrador (con estado anterior guardado) las reanuda él, no el barrido.
            if ((job as any).previousStatus) continue;
            if (!puedeVolverAPublicarse(job as any, now)) continue;

            // Reactivar el trabajo
            job.status = 'open';
            reactivadas++;
            if (job.endDate) job.endDateFlexible = false;
            await job.save();

            const client = job.client as any;

            // Notificación al cliente
            await Notification.create({
              recipientId: job.clientId,
              type: 'success',
              category: 'jobs',
              title: 'Tu publicación volvió a estar visible',
              message: `La publicación de "${job.title}" volvió a estar visible con las fechas nuevas.`,
              relatedModel: 'Job',
              relatedId: job.id,
              actionText: 'Ver trabajo',
              data: {
                jobId: job.id,
              },
              read: false,
            });

            // Email al cliente
            if (client?.email) {
              await emailService.sendEmail({
                to: client.email,
                subject: `✅ Tu publicación volvió a estar visible: ${job.title}`,
                html: `
                  <h2>Tu publicación volvió a estar visible</h2>
                  <p>La publicación de <strong>"${job.title}"</strong> volvió a estar visible con las fechas nuevas.</p>
                  <p>Los trabajadores ya pueden volver a postularse.</p>
                  <p>
                    <a href="${process.env.CLIENT_URL}/jobs/${job.id}"
                       style="display: inline-block; padding: 12px 24px; background-color: #22c55e; color: white; text-decoration: none; border-radius: 8px; font-weight: bold;">
                      Ver trabajo
                    </a>
                  </p>
                `,
              });
            }

            console.log(`▶️  [CRON] Trabajo "${job.title}" (${job.id}) reactivado`);
          } catch (error) {
            fallaDeTarea('suspendFlexibleEndDateJobs', `❌ [CRON] Error reactivando trabajo ${job.id}:`, error);
          }
        }
      } else {
        console.log('✅ [CRON] No hay trabajos suspendidos para reactivar');
      }

      console.log(`🎯 [CRON] Proceso de fecha flexible completado: ${jobsToSuspend.length} suspendidos, ${reactivadas} reactivados`);
      return { suspendidas: jobsToSuspend.length, reactivadas };
}

export function startSuspendFlexibleEndDateJob() {
  // Ejecutar cada hora: 0 * * * *
  cron.schedule('0 * * * *', async () => {
    try {
      await barrerFinesFlexibles();
    } catch (error) {
      fallaDeTarea('suspendFlexibleEndDateJobs', '❌ [CRON] Error en job de fecha flexible:', error);
    }
  });

  console.log('✅ [CRON] Job de suspensión de trabajos con fecha flexible iniciado (cada hora)');
}
