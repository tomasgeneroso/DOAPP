import cron from 'node-cron';
import { Contract } from '../models/sql/Contract.model.js';
import { Job } from '../models/sql/Job.model.js';
import { User } from '../models/sql/User.model.js';
import { Notification } from '../models/sql/Notification.model.js';
import emailService from '../services/email.js';
import fcmService from '../services/fcm.js';
import { Op } from 'sequelize';
import { enmascararCorreo } from '../../shared/seguridad/datosPersonales.js';
import { fallaDeTarea } from '../services/avisarFalla.js';
import { conSistema } from '../db/contextoRls.js';
import { reservarElAviso } from '../services/avisosConContexto.js';
import { claveDeLaConfirmacion } from '../../shared/momentos/momentos.js';
import { POLITICAS } from '../../shared/constants/policies.js';

/**
 * Recordatorio de trabajo por confirmar: cuando llega la fecha de fin y alguna de las dos partes todavía no confirmó. Una vez por contrato. Cuenta para el tope de
 * los avisos con contexto, pero no se frena por él: pasadas las horas de la política, el trabajo se confirma solo.
 */
export async function enviarRecordatoriosDeConfirmacion(ahora: Date = new Date()): Promise<number> {
  return conSistema(async () => {
    const contracts = await Contract.findAll({
      where: {
        status: { [Op.in]: ['accepted', 'in_progress', 'awaiting_confirmation'] },
        confirmationReminderSent: false,
        [Op.or]: [
          { clientConfirmed: false },
          { doerConfirmed: false },
        ],
      },
      include: [
        { model: Job, as: 'job', required: true, where: { endDate: { [Op.lte]: ahora }, status: { [Op.in]: ['open', 'in_progress'] } }, attributes: ['id', 'title', 'endDate'] },
        { model: User, as: 'client', attributes: ['id', 'name', 'email'] },
        { model: User, as: 'doer', attributes: ['id', 'name', 'email'] },
      ],
    });

    let enviados = 0;
    for (const contract of contracts) {
      try {
        const job = contract.job as any;
        const client = contract.client as any;
        const doer = contract.doer as any;
        if (!job || !client || !doer) continue;

        // Se anota ANTES de mandar, y solo si seguía sin anotar: antes se anotaba al final y una falla en el medio repetía el correo cada 30 minutos.
        const [reclamado] = await Contract.update({ confirmationReminderSent: true } as any, { where: { id: contract.id, confirmationReminderSent: false } as any });
        if (!reclamado) continue;

        const partes = [
          { persona: client, falta: !contract.clientConfirmed, esCliente: true },
          { persona: doer, falta: !contract.doerConfirmed, esCliente: false },
        ].filter((p) => p.falta);
        for (const { persona, esCliente } of partes) {
          await reservarElAviso(String(persona.id), claveDeLaConfirmacion(String(contract.id)), ahora);
          // La campana primero: es lo que no se puede perder.
          await Notification.create({
            recipientId: persona.id,
            type: 'confirm_remind',
            category: 'contract',
            title: 'Falta tu confirmación',
            message: `«${job.title}» llegó a su fin. Contá cómo salió. Si hubo un problema, avisalo desde el contrato: pasadas ${POLITICAS.AUTO_CONFIRMACION_HORAS} horas sin aviso, se da por terminado solo.`,
            relatedModel: 'Contract',
            relatedId: contract.id,
            actionUrl: `/contracts/${contract.id}`,
            actionText: 'Confirmar trabajo',
            data: { contractId: contract.id, jobId: job.id },
            read: false,
          } as any);
          enviados++;
          // El correo y el aviso al celular no frenan a la otra parte si fallan.
          try {
            if (persona.email) await emailService.sendConfirmationReminder(persona.email, persona.name, job.title, contract.id, esCliente);
            await fcmService.sendToUser({ userId: persona.id, title: 'Falta tu confirmación', body: `«${job.title}» llegó a su fin. Confirmá cómo salió.`, data: { type: 'confirmation_reminder', contractId: contract.id } });
          } catch (error) {
            fallaDeTarea('sendConfirmationReminders', `❌ [CRON] El recordatorio quedó en DOAPP, pero no salió por correo o celular (contrato ${contract.id}):`, enmascararCorreo(String(persona.email || '')) + ' ' + ((error as Error)?.name || ''));
          }
        }
      } catch (error) {
        fallaDeTarea('sendConfirmationReminders', `❌ [CRON] Error sending reminder for contract ${contract.id}:`, error);
      }
    }
    return enviados;
  });
}

export function startConfirmationReminderJob() {
  cron.schedule('*/30 * * * *', async () => {
    try {
      const n = await enviarRecordatoriosDeConfirmacion();
      if (n > 0) console.log(`📨 [CRON] ${n} recordatorio(s) de confirmación enviados`);
    } catch (error) {
      fallaDeTarea('sendConfirmationReminders', '❌ [CRON] Error in confirmation reminder job:', error);
    }
  });

  console.log('✅ [CRON] Confirmation reminder job started (every 30 minutes)');
}
