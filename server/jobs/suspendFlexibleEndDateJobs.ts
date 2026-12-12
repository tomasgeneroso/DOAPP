import cron from 'node-cron';
import { Job } from '../models/sql/Job.model.js';
import { User } from '../models/sql/User.model.js';
import { Notification } from '../models/sql/Notification.model.js';
import emailService from '../services/email.js';
import { Op } from 'sequelize';
import { fallaDeTarea } from '../services/avisarFalla.js';
import { HORAS_PARA_DEFINIR_EL_FIN, puedeVolverAPublicarse } from '../../shared/jobs/fechaDeFinFlexible.js';

/**
 * Cron job para suspender trabajos con fecha final flexible (endDateFlexible = true)
 * que no tienen fecha de fin definida 24 horas antes del inicio.
 *
 * Para quien publica es «la publicación se canceló sola»: vuelve a publicarse cuando elige una fecha u hora nueva (la fecha de fin,
 * o un inicio que deje otra vez más de 24 h para arreglarla). Ver shared/jobs/fechaDeFinFlexible.ts.
 *
 * Se ejecuta cada hora.
 */
export function startSuspendFlexibleEndDateJob() {
  // Ejecutar cada hora: 0 * * * *
  cron.schedule('0 * * * *', async () => {
    try {
      console.log('🔍 [CRON] Verificando trabajos con fecha final flexible...');

      const now = new Date();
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

      if (jobsToReactivate.length > 0) {
        console.log(`🔄 [CRON] Encontrados ${jobsToReactivate.length} trabajos para reactivar`);

        for (const job of jobsToReactivate) {
          try {
            // Verificar que la fecha de fin sea válida (después de la fecha de inicio)
            if (!puedeVolverAPublicarse(job as any, now)) continue;

            // Reactivar el trabajo
            job.status = 'open';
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

      console.log(`🎯 [CRON] Proceso de fecha flexible completado: ${jobsToSuspend.length} suspendidos, ${jobsToReactivate.length} reactivados`);
    } catch (error) {
      fallaDeTarea('suspendFlexibleEndDateJobs', '❌ [CRON] Error en job de fecha flexible:', error);
    }
  });

  console.log('✅ [CRON] Job de suspensión de trabajos con fecha flexible iniciado (cada hora)');
}
