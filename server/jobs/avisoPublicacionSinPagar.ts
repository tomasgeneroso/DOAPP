import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Notification } from '../models/sql/Notification.model.js';
import { User } from '../models/sql/User.model.js';
import { conSistema } from '../db/contextoRls.js';
import { bloqueoParaOperar } from '../services/identidadDeclarada.js';
import { DIAS_MAXIMOS_PARA_AVISAR_SIN_PAGAR, HORAS_SIN_PAGAR_PARA_AVISAR, avisoDePublicacionSinPagar, claveDelAvisoSinPagar } from '../../shared/momentos/momentos.js';
import { fallaDeTarea } from '../services/avisarFalla.js';
import { reservarElAviso } from '../services/avisosConContexto.js';

/**
 * Aviso de una publicación que quedó guardada SIN PAGAR (pedido del dueño, 2026-12-05: «me quedó por enviar el pago de una publicación y no recibí ninguna notificación»).
 * Al ir a la pantalla de pago la publicación ya queda guardada (borrador o «pendiente de pago»); si la persona se va sin pagar, a las `HORAS_SIN_PAGAR_PARA_AVISAR` de la última
 * vez que se tocó recibe UN aviso en DOAPP, con el enlace directo para pagarla. Si ya había elegido transferencia y le falta subir el comprobante, el aviso lo dice.
 *
 * Topes: una vez por publicación (la marca se reserva ANTES de avisar: dos corridas a la vez no mandan dos), una por persona cada 24 horas, nada de publicaciones
 * abandonadas hace más de `DIAS_MAXIMOS_PARA_AVISAR_SIN_PAGAR` días, y no a quien apagó los avisos de pagos. Sale aunque el tope semanal de los avisos con contexto esté lleno
 * (es plata que quedó a medias), pero cuenta para él. Se avisa también a las cuentas del equipo: una publicación sin pagar es de quien la empezó, sea quien sea. No se avisa a
 * una cuenta que todavía no puede pagar (correo sin confirmar o registro sin terminar: pagar le daría `EMAIL_REQUIRED` / `KYC_REQUIRED`).
 */
export async function avisarPublicacionesSinPagar(ahora: Date = new Date()): Promise<number> {
  return conSistema(async () => {
    const candidatas = (await sequelize.query(
      `SELECT DISTINCT ON (j.client_id) j.id, j.title, j.client_id AS cliente,
              (p.id IS NOT NULL AND p.payment_method IN ('bank_transfer', 'binance')
                AND NOT EXISTS (SELECT 1 FROM payment_proofs pp WHERE pp.payment_id = p.id AND COALESCE(pp.kind, '') NOT IN ('note', 'admin_verification'))) AS "faltaElComprobante"
         FROM jobs j
         JOIN users u ON u.id = j.client_id
         LEFT JOIN payments p ON p.id = j.publication_payment_id
        WHERE j.deleted_at IS NULL
          AND j.status IN ('draft', 'pending_payment') AND j.publication_paid = false
          AND j.updated_at <= :yaPasaron AND j.updated_at > :todaviaVale
          AND (p.id IS NULL OR p.status NOT IN ('completed', 'verified', 'approved', 'held_escrow'))
          AND u.merged_into_id IS NULL AND u.is_banned = false
          AND COALESCE(u.notification_preferences->>'paymentUpdate', 'true') <> 'false'
          AND NOT EXISTS (SELECT 1 FROM user_moments m WHERE m.user_id = j.client_id AND m.moment_key = 'sin_pagar:' || j.id::text)
          AND NOT EXISTS (SELECT 1 FROM user_moments m WHERE m.user_id = j.client_id AND left(m.moment_key, 10) = 'sin_pagar:' AND m.seen_at > :hace)
        ORDER BY j.client_id, j.updated_at DESC
        LIMIT 200`,
      {
        replacements: {
          yaPasaron: new Date(ahora.getTime() - HORAS_SIN_PAGAR_PARA_AVISAR * 3_600_000).toISOString(),
          todaviaVale: new Date(ahora.getTime() - DIAS_MAXIMOS_PARA_AVISAR_SIN_PAGAR * 86_400_000).toISOString(),
          hace: new Date(ahora.getTime() - 24 * 3_600_000).toISOString(),
        },
        type: QueryTypes.SELECT,
      },
    )) as Array<{ id: string; title: string; cliente: string; faltaElComprobante: boolean }>;

    let enviados = 0;
    for (const j of candidatas) {
      // Quien todavía no puede pagar (correo sin confirmar, registro sin terminar) no recibe «pagala»: la misma regla que frena el pago (`bloqueoParaOperar`). No se reserva la marca:
      // si lo resuelve dentro del plazo, el aviso le llega entonces.
      const cuenta: any = await User.findByPk(j.cliente, { attributes: ['id', 'email', 'isVerified', 'dniVerified', 'registrationPending', 'dni'] });
      if (!cuenta || bloqueoParaOperar(cuenta)) continue;
      // Primero se reserva la marca: si dos corridas coinciden, solo una inserta y solo esa avisa.
      if (!(await reservarElAviso(j.cliente, claveDelAvisoSinPagar(j.id), ahora))) continue;
      try {
        const aviso = avisoDePublicacionSinPagar(j.title, j.faltaElComprobante);
        await Notification.create({
          recipientId: j.cliente,
          type: 'info',
          category: 'payment',
          title: aviso.titulo,
          message: aviso.mensaje,
          relatedModel: 'Job',
          relatedId: j.id,
          actionUrl: `/jobs/${j.id}/payment`,
          actionText: 'Pagar',
          sentVia: ['in_app'],
          data: { jobId: j.id },
        } as any);
        enviados++;
      } catch (e: any) {
        fallaDeTarea('avisoPublicacionSinPagar', 'Aviso de publicación sin pagar:', e?.message);
      }
    }
    return enviados;
  });
}

export function startAvisoPublicacionSinPagarJob(): void {
  const correr = () => { void avisarPublicacionesSinPagar().catch((e) => fallaDeTarea('avisoPublicacionSinPagar', 'Aviso de publicación sin pagar:', e?.message)); };
  // Cada 15 minutos (no cada hora): con el plazo de 3 horas, así el aviso llega poco después de cumplido y no hasta una hora más tarde.
  setInterval(correr, 15 * 60 * 1000);
}
