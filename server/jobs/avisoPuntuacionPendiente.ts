import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { conSistema } from '../db/contextoRls.js';
import { User } from '../models/sql/User.model.js';
import { Notification } from '../models/sql/Notification.model.js';
import { avisarPorTodosLados } from '../services/avisarPorTodosLados.js';
import { fallaDeTarea } from '../services/avisarFalla.js';
import { POST_WORK_DRAFT, enforcedFrom } from '../services/postWorkRating.js';
import { quedaLugarEstaSemana, reemplazosDelTope, reservarElAviso } from '../services/avisosConContexto.js';
import { DIAS_MAXIMOS_PARA_RECORDAR_LA_PUNTUACION, DIAS_PARA_RECORDAR_LA_PUNTUACION, claveDeLaPuntuacionPendiente } from '../../shared/momentos/momentos.js';

/**
 * Aviso de puntuación pendiente (plan «Momentos DOAPP»: avisos según lo que la persona hizo). La web ya pide la puntuación al volver a entrar; esto le llega a quien
 * no volvió. Mismo criterio de «pendiente» que ese pedido (`services/postWorkRating.ts`). Una vez por contrato y persona, uno por persona en cada corrida y dentro
 * del tope semanal. Llega por correo salvo que la persona haya apagado los correos; no molesta a quien apagó los avisos de contratos ni al equipo.
 */
export async function avisarPuntuacionesPendientes(ahora: Date = new Date()): Promise<number> {
  return conSistema(async () => {
    const candidatas = (await sequelize.query(
      `SELECT DISTINCT ON (p.persona) c.id AS contrato, p.persona, j.title
         FROM contracts c
         JOIN jobs j ON j.id = c.job_id
         CROSS JOIN LATERAL (VALUES (c.client_id), (c.doer_id)) AS p(persona)
         JOIN users u ON u.id = p.persona
        WHERE c.status = 'completed' AND c.updated_at >= :seExigeDesde
          AND COALESCE(GREATEST(c.client_confirmed_at, c.doer_confirmed_at), c.updated_at) <= :yaPasaron AND COALESCE(GREATEST(c.client_confirmed_at, c.doer_confirmed_at), c.updated_at) > :todaviaVale
          AND u.admin_role IS NULL AND u.merged_into_id IS NULL AND u.is_banned = false
          AND COALESCE(u.notification_preferences->>'contractUpdate', 'true') <> 'false'
          AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.contract_id = c.id AND r.reviewer_id = p.persona AND COALESCE(r.source, 'full') <> :borrador)
          AND NOT EXISTS (SELECT 1 FROM user_moments m WHERE m.user_id = p.persona AND m.moment_key = 'resena_pendiente:' || c.id::text)
          AND ${quedaLugarEstaSemana('p.persona')}
        ORDER BY p.persona, COALESCE(GREATEST(c.client_confirmed_at, c.doer_confirmed_at), c.updated_at) DESC
        LIMIT 200`,
      {
        replacements: {
          seExigeDesde: enforcedFrom().toISOString(),
          yaPasaron: new Date(ahora.getTime() - DIAS_PARA_RECORDAR_LA_PUNTUACION * 86_400_000).toISOString(),
          todaviaVale: new Date(ahora.getTime() - DIAS_MAXIMOS_PARA_RECORDAR_LA_PUNTUACION * 86_400_000).toISOString(),
          borrador: POST_WORK_DRAFT,
          ...reemplazosDelTope(ahora),
        },
        type: QueryTypes.SELECT,
      },
    )) as Array<{ contrato: string; persona: string; title: string }>;

    let enviados = 0;
    for (const c of candidatas) {
      if (!(await reservarElAviso(c.persona, claveDeLaPuntuacionPendiente(c.contrato), ahora))) continue;
      const titulo = 'Falta tu puntuación';
      const mensaje = `Terminó «${c.title}» y todavía falta tu puntuación. Ayuda a otras personas a decidir con quién trabajar.`;
      try {
        const persona: any = await User.findByPk(c.persona, { attributes: ['id', 'notificationPreferences'] });
        if (persona?.notificationPreferences?.email === false) {
          await Notification.create({ recipientId: c.persona, type: 'info', category: 'contract', title: titulo, message: mensaje, relatedModel: 'Contract', relatedId: c.contrato, actionUrl: `/contracts/${c.contrato}`, actionText: 'Puntuar', sentVia: ['in_app'] } as any);
        } else {
          await avisarPorTodosLados({ userId: c.persona, titulo, mensaje, ruta: `/contracts/${c.contrato}`, tipo: 'info', categoria: 'contract', relatedModel: 'Contract', relatedId: c.contrato });
        }
        enviados++;
      } catch (e: any) {
        fallaDeTarea('avisoPuntuacionPendiente', 'Aviso de puntuación pendiente:', e?.message);
      }
    }
    return enviados;
  });
}

export function startAvisoPuntuacionPendienteJob(): void {
  const correr = () => { void avisarPuntuacionesPendientes().catch((e) => fallaDeTarea('avisoPuntuacionPendiente', 'Aviso de puntuación pendiente:', e?.message)); };
  setInterval(correr, 60 * 60 * 1000);
}
