/**
 * Spec 009, T25c (R13, dueño, 2026-12-28): «Si existe una disputa o ticket contra el usuario, este no puede retirar o utilizar su saldo. Para que pueda
 * utilizar o retirar, un usuario debe tener conducta limpia.»
 *
 * Frena TODO el saldo de la persona (usar dentro de la app y retirar), no solo el crédito del contrato en disputa:
 *  - una disputa abierta en la que es la reclamada (`against`), en un estado que todavía no se resolvió;
 *  - un ticket sin cerrar que la nombra como usuario relacionado (`relatedUser`), que creó OTRA persona y al que el equipo, al revisarlo, le confirmó
 *    un motivo que frena: estafa, mal trabajo o problema con el contrato (T25d, R14: «Lo confirma el equipo»; `shared/tickets/motivoDeConducta.ts`).
 *    Uno propio, uno sin motivo confirmado (todos los reportes viejos) o uno por otra cosa no cuenta.
 *
 * Se lee con permisos de sistema (lección 26): la persona no ve los reportes que otros hicieron sobre ella, y la cuenta se usa solo para frenar su propio saldo.
 * No se devuelve quién reclamó ni qué dice: solo cuántos hay de cada tipo.
 */
import { QueryTypes } from 'sequelize';
import { ETIQUETAS_QUE_FRENAN } from '../../shared/tickets/motivoDeConducta.js';

/** Los estados de una disputa que todavía no se resolvió (los mismos que `Dispute.estaAbierta`). */
export const ESTADOS_DE_DISPUTA_ABIERTA = ['negotiation', 'open', 'in_review', 'awaiting_info'] as const;
/** Los estados de un ticket que ya terminó. */
export const ESTADOS_DE_TICKET_CERRADO = ['resolved', 'closed'] as const;

export interface SaldoFrenadoPorConducta {
  code: 'SALDO_FRENADO_POR_CONDUCTA';
  disputas: number;
  reportes: number;
  message: string;
}

export function mensajeDelFreno(disputas: number, reportes: number): string {
  const que = disputas > 0 && reportes > 0 ? 'un reclamo y un reporte abiertos' : disputas > 0 ? 'un reclamo abierto' : 'un reporte abierto';
  return `Tenés ${que} en tu contra: hasta que se resuelva${disputas + reportes > 1 ? 'n' : ''}, no podés usar ni retirar tu saldo. Tu saldo no se pierde: queda igual.`;
}

/** null si la persona tiene conducta limpia; si no, cuántos reclamos y reportes en su contra la frenan. */
export async function frenoPorConducta(userId: string, opciones: { transaction?: unknown } = {}): Promise<SaldoFrenadoPorConducta | null> {
  if (!userId) return null;
  const [{ conSistema }, { sequelize }] = await Promise.all([import('../db/contextoRls.js'), import('../config/database.js')]);
  // `tags` es `text[]` en las bases creadas por migración (staging, producción) y `varchar[]` en las creadas desde el modelo (pruebas): se comparan
  // las dos como `text[]`, que anda en ambas. Con `::varchar[]` solo andaba en las pruebas y `GET /api/balance` daba 500 en staging (T35).
  const filas = (await conSistema(() =>
    sequelize.query(
      `SELECT
         (SELECT COUNT(*)::int FROM disputes
           WHERE against = :userId AND status IN (:disputaAbierta)) AS disputas,
         (SELECT COUNT(*)::int FROM tickets
           WHERE related_user = :userId AND created_by <> :userId AND status NOT IN (:ticketCerrado)
             AND tags::text[] && ARRAY[:etiquetasQueFrenan]::text[]) AS reportes`,
      {
        replacements: { userId, disputaAbierta: [...ESTADOS_DE_DISPUTA_ABIERTA], ticketCerrado: [...ESTADOS_DE_TICKET_CERRADO], etiquetasQueFrenan: [...ETIQUETAS_QUE_FRENAN] },
        type: QueryTypes.SELECT,
        transaction: opciones.transaction as any,
      },
    ),
  )) as Array<{ disputas: number; reportes: number }>;
  const disputas = Number(filas[0]?.disputas) || 0;
  const reportes = Number(filas[0]?.reportes) || 0;
  if (disputas === 0 && reportes === 0) return null;
  return { code: 'SALDO_FRENADO_POR_CONDUCTA', disputas, reportes, message: mensajeDelFreno(disputas, reportes) };
}
