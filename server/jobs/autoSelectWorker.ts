import cron from 'node-cron';
import { Job } from '../models/sql/Job.model.js';
import { Proposal } from '../models/sql/Proposal.model.js';
import { Contract } from '../models/sql/Contract.model.js';
import { User } from '../models/sql/User.model.js';
import { Notification } from '../models/sql/Notification.model.js';
import { ChatMessage } from '../models/sql/ChatMessage.model.js';
import emailService from '../services/email.js';
import { calculateCommission } from '../services/commissionService.js';
import { contratar, ContratacionFrenada } from '../services/contratacion.js';
import { CONTRATOS_QUE_NO_CUENTAN } from '../../shared/jobs/coherenciaDeEstados.js';
import { getIO } from '../services/socket.js';
import { Op } from 'sequelize';
import { fallaDeTarea } from '../services/avisarFalla.js';
import { settleQuote } from '../services/quotePayment.js';
import { POLITICAS } from '../../shared/constants/policies.js';

/** Elige solo para los trabajos que empiezan pronto y todavía no tienen a quien los haga. Exportada para poder probarla. */
export async function autoSeleccionar(): Promise<void> {
  try {
    console.log('🔍 [CRON] Verificando trabajos para auto-selección de trabajador...');

    const now = new Date();
    const twentyFourHoursFromNow = new Date(now.getTime() + POLITICAS.SELECCION_AUTOMATICA_HORAS_ANTES * 60 * 60 * 1000);

    // Buscar trabajos abiertos que comienzan en las próximas 24 horas
    // Incluir trabajos que no tienen el máximo de trabajadores seleccionados
    const jobsNeedingSelection = await Job.findAll({
      where: {
        status: 'open',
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

    // Quién ocupa un lugar: lo anotado en el trabajo y quienes tienen contrato vigente. Una postulación «aceptada» sin contrato no ocupa
    // ninguno (contarla dejaba el trabajo sin nadie y sin que se eligiera a otra persona).
    const conContrato = (await Contract.findAll({
      where: { jobId: { [Op.in]: jobsNeedingSelection.map((j) => j.id) }, status: { [Op.notIn]: [...CONTRATOS_QUE_NO_CUENTAN] } } as any,
      attributes: ['jobId', 'doerId'],
      raw: true,
    })) as any[];
    const ocupados = (job: any): string[] => [
      ...new Set([...(job.selectedWorkers || []).map(String), ...conContrato.filter((c) => String(c.jobId) === String(job.id)).map((c) => String(c.doerId))]),
    ];

    const jobsToProcess = jobsNeedingSelection.filter((job) => ocupados(job).length < (job.maxWorkers || 1));

    if (jobsToProcess.length === 0) {
      console.log('✅ [CRON] No hay trabajos que requieran auto-selección');
      return;
    }

    console.log(`⚠️  [CRON] Encontrados ${jobsToProcess.length} trabajos para auto-selección`);

    let autoSelectedCount = 0;

    for (const job of jobsToProcess) {
      try {
        const maxWorkers = job.maxWorkers || 1;
        const currentWorkers = ocupados(job);
        const workersNeeded = maxWorkers - currentWorkers.length;

        if (workersNeeded <= 0) {
          console.log(`⏭️  [CRON] Trabajo ${job.id} ya tiene sus lugares ocupados, saltando`);
          continue;
        }

        // Buscar propuestas pendientes ordenadas por fecha de creación
        // Defensive limit: never select more than workersNeeded
        const pendingProposals = await Proposal.findAll({
          where: {
            jobId: job.id,
            status: 'pending',
            ...(currentWorkers.length > 0 && {
              freelancerId: { [Op.notIn]: currentWorkers },
            }),
          },
          include: [
            {
              model: User,
              as: 'freelancer',
              attributes: ['id', 'name', 'email'],
            },
          ],
          order: [['createdAt', 'ASC']],
          limit: Math.max(0, workersNeeded),
        });

        if (pendingProposals.length === 0) {
          console.log(`⚠️  [CRON] Trabajo ${job.id} no tiene postulados pendientes, no se puede auto-seleccionar`);
          continue;
        }

        // No se contrata por encima de lo que el cliente pagó: una contraoferta mayor la tiene que aceptar (y pagar) una persona.
        const alcanzan: typeof pendingProposals = [];
        let sinAsignar = (await settleQuote(job, 0)).yaPagado;
        for (const p of pendingProposals) {
          const pide = Number(p.proposedPrice) || 0;
          if (pide > 0 && pide <= sinAsignar + 0.005) {
            alcanzan.push(p);
            sinAsignar -= pide;
          }
        }
        if (alcanzan.length === 0) continue;
        pendingProposals.splice(0, pendingProposals.length, ...alcanzan);

        // Se contrata por la puerta única: postulación, trabajo y contrato se guardan juntos o no se guarda nada (services/contratacion.ts).
        // Las fechas son las del trabajo (antes el contrato empezaba «ahora» y terminaba según la duración estimada).
        const elecciones = [];
        for (const proposal of pendingProposals) {
          // Comisión del embudo único (0 en la beta). Antes un 10% fijo que ignoraba la beta.
          const precio = Number(proposal.proposedPrice);
          const comision = Number((await calculateCommission(String(job.clientId), precio)).commission);
          const inicio = job.startDate ? new Date(job.startDate) : new Date();
          const fin = job.endDate ? new Date(job.endDate) : new Date(inicio.getTime() + (proposal.estimatedDuration || 7) * 86_400_000);
          elecciones.push({ proposalId: String(proposal.id), monto: precio, comision, inicio, fin });
        }
        const contratacion = await contratar({
          jobId: String(job.id),
          porQuien: 'automatica',
          elecciones,
          motivoParaElResto: (lugares) => `Auto-selección: Se completaron los ${lugares} puesto${lugares > 1 ? 's' : ''} disponible${lugares > 1 ? 's' : ''}`,
        });
        await job.reload();
        const selectedWorkerIds: string[] = (job.selectedWorkers || []).map(String);

        // Notificar al frontend para que actualice el worker count
        try {
          const io = getIO();
          if (io) {
            io.emit('jobs:refresh', {
              jobId: job.id,
              selectedWorkers: job.selectedWorkers,
              status: job.status,
              autoSelected: true,
            });
          }
        } catch (_) { /* socket no crítico */ }

        const client = job.client as any;

        // Avisos a cada persona elegida.
        for (const [indice, proposal] of pendingProposals.entries()) {
          const contract = contratacion.contratos[indice];

          const freelancer = proposal.freelancer as any;
          // Empieza, termina y desde cuándo podrá retirar lo que cobre (spec 009, T24b).
          const { plazosDelContrato } = await import('../services/liberacionDeSaldo.js');
          const fechasDelContrato = (await plazosDelContrato(contract, null, { paraElTrabajador: true })).proximo;

          // Notificación al trabajador seleccionado
          await Notification.create({
            recipientId: proposal.freelancerId,
            type: 'success',
            category: 'contract',
            title: '¡Has sido seleccionado automáticamente!',
            message: `Fuiste elegido automáticamente para el trabajo "${job.title}" ya que el cliente no seleccionó un trabajador antes del límite de 24 horas. ${fechasDelContrato}`,
            relatedModel: 'Contract',
            relatedId: contract.id,
            actionText: 'Ver contrato',
            data: {
              jobId: job.id,
              proposalId: proposal.id,
              contractId: contract.id,
            },
            read: false,
          });

          // Enviar email al trabajador
          if (freelancer?.email) {
            await emailService.sendEmail({
              to: freelancer.email,
              subject: `¡Has sido seleccionado automáticamente! - ${job.title}`,
              html: `
                <h2>¡Felicitaciones ${freelancer.name}!</h2>
                <p>Has sido seleccionado automáticamente para el trabajo <strong>"${job.title}"</strong>.</p>
                <p>El cliente no seleccionó un trabajador antes del límite de 24 horas previas al inicio del trabajo, por lo que fuiste elegido automáticamente.</p>
                <p>${fechasDelContrato}</p>
                <p>Por favor, revisa los detalles del contrato lo antes posible.</p>
                <p>
                  <a href="${process.env.CLIENT_URL}/contracts/${contract.id}"
                     style="display: inline-block; padding: 12px 24px; background-color: #22c55e; color: white; text-decoration: none; border-radius: 8px; font-weight: bold;">
                    Ver contrato
                  </a>
                </p>
              `,
            });
          }

          // Actualizar el mensaje del chat para reflejar la autoselección
          // Solo la tarjeta de la ronda vigente (QA-006-05): las de rondas terminadas conservan su estado.
          const delaRonda: any[] = await ChatMessage.findAll({
            where: {
              'metadata.proposalId': proposal.id,
              'metadata.action': 'job_application',
            } as any,
            order: [['createdAt', 'DESC']],
          });
          const ronda = Number((proposal as any).round) || 1;
          const chatMessage = delaRonda.find((m) => (Number(m.metadata?.ronda) || 1) === ronda) ?? null;

          if (chatMessage) {
            // Actualizar metadata para reflejar aprobación automática
            await chatMessage.update({
              metadata: {
                ...chatMessage.metadata,
                proposalStatus: 'approved',
                contractId: contract.id,
                autoSelected: true,
                autoSelectedAt: new Date().toISOString(),
              },
            });

            // Emitir actualización por socket
            const updatedMessage = await ChatMessage.findByPk(chatMessage.id, {
              include: [{
                model: User,
                as: 'sender',
                attributes: ['id', 'name', 'avatar'],
              }],
            });

            if (updatedMessage) {
              getIO()?.to(`conversation:${chatMessage.conversationId}`).emit('message:updated', updatedMessage);
            }
          }
        }

        // Notificación al cliente (una sola vez con todos los trabajadores)
        const workerNames = pendingProposals.map(p => (p.freelancer as any)?.name || 'Trabajador').join(', ');
        await Notification.create({
          recipientId: job.clientId,
          type: 'info',
          category: 'jobs',
          title: `${pendingProposals.length > 1 ? 'Trabajadores asignados' : 'Trabajador asignado'} automáticamente`,
          message: `Se asignó automáticamente a ${workerNames} para tu trabajo "${job.title}" ya que no seleccionaste antes del límite de 24 horas.`,
          relatedModel: 'Job',
          relatedId: job.id,
          actionText: 'Ver trabajo',
          data: {
            jobId: job.id,
            workerIds: selectedWorkerIds,
          },
          read: false,
        });

        // Email al cliente
        if (client?.email) {
          await emailService.sendEmail({
            to: client.email,
            subject: `${pendingProposals.length > 1 ? 'Trabajadores asignados' : 'Trabajador asignado'} automáticamente - ${job.title}`,
            html: `
              <h2>${pendingProposals.length > 1 ? 'Trabajadores asignados' : 'Trabajador asignado'} automáticamente</h2>
              <p>Como no seleccionaste ${pendingProposals.length > 1 ? 'trabajadores' : 'un trabajador'} para <strong>"${job.title}"</strong> antes del límite de 24 horas previas al inicio, hemos asignado automáticamente a: <strong>${workerNames}</strong>.</p>
              <p>Por favor, revisa los detalles del trabajo.</p>
              <p>
                <a href="${process.env.CLIENT_URL}/jobs/${job.id}"
                   style="display: inline-block; padding: 12px 24px; background-color: #0ea5e9; color: white; text-decoration: none; border-radius: 8px; font-weight: bold;">
                  Ver trabajo
                </a>
              </p>
            `,
          });
        }

        autoSelectedCount += pendingProposals.length;
        console.log(
          `✅ [CRON] Auto-seleccionados ${pendingProposals.length} trabajador(es) para trabajo "${job.title}"`
        );
      } catch (error) {
        // La hora de inicio llegó mientras corría la tarea: ya no se contrata (se reprograma el trabajo). No es una falla del sistema.
        if (error instanceof ContratacionFrenada && error.code === 'HORA_DE_INICIO_PASADA') {
          console.log(`⏭️  [CRON] Trabajo ${job.id}: la hora de inicio ya pasó, no se contrata`);
          continue;
        }
        // Sin fecha de fin pactada no se contrata (spec 009 Q1.b): el barrido del fin flexible cancela la publicación a las 24 h del inicio.
        if (error instanceof ContratacionFrenada && error.code === 'FIN_SIN_PACTAR') {
          console.log(`⏭️  [CRON] Trabajo ${job.id}: falta la fecha de fin, no se contrata`);
          continue;
        }
        fallaDeTarea('autoSelectWorker', `❌ [CRON] Error auto-seleccionando para trabajo ${job.id}:`, error);
      }
    }

    console.log(
      `🎯 [CRON] Proceso completado: ${autoSelectedCount}/${jobsNeedingSelection.length} trabajos con trabajador auto-seleccionado`
    );
  } catch (error) {
    fallaDeTarea('autoSelectWorker', '❌ [CRON] Error en job de auto-selección:', error);
  }
}

/**
 * Cron job para auto-seleccionar trabajador 24h antes del inicio del trabajo
 * Se ejecuta cada hora para verificar trabajos que necesitan auto-selección
 */
export function startAutoSelectWorkerJob() {
  // Cada hora.
  cron.schedule('0 * * * *', () => void autoSeleccionar());

  console.log('✅ [CRON] Job de auto-selección de trabajadores iniciado (cada hora)');
}
