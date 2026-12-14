/**
 * Métricas de tickets para «Analytics de tickets» del panel (H19, informe QA del 14/12/2026).
 *
 * El endpoint devolvía listas vacías fijas (quedó un TODO): la pantalla mostraba 0 tickets aunque el padrón tuviera tickets abiertos del día.
 *
 * Población: los tickets CREADOS dentro del período (7, 30 o 90 días hacia atrás desde ahora), la misma que se ve en el padrón filtrando por fecha
 * de creación. Se cuenta por estado, categoría y prioridad.
 *
 * Tiempo promedio de resolución: NO se calcula. Un ticket «resuelto» no guarda fecha (solo «cerrado» guarda `closedAt`), así que hay que decidir
 * qué cuenta como resuelto y desde cuándo se mide. Es una decisión del dueño (pendiente en la spec 006): mientras tanto se devuelve `null` y la
 * pantalla muestra «—» en vez de un 0,0 h que parece un dato.
 */
import { Op, fn, col } from 'sequelize';
import { Ticket } from '../models/sql/Ticket.model.js';

export type PeriodoDeMetricas = '7d' | '30d' | '90d';

export interface ConteoPorClave { clave: string; count: number }

export interface MetricasDeTickets {
  ticketsByStatus: ConteoPorClave[];
  ticketsByCategory: ConteoPorClave[];
  ticketsByPriority: ConteoPorClave[];
  avgResolutionTimeHours: number | null;
}

export function diasDelPeriodo(periodo: unknown): number {
  return periodo === '7d' ? 7 : periodo === '90d' ? 90 : 30;
}

/** Nombres viejos que todavía pueden estar guardados: se cuentan junto con el estado actual (igual que `rotuloTicket`). */
const ALIAS_DE_ESTADO: Record<string, string> = { waiting_response: 'waiting_user' };

async function contarPor(campo: 'status' | 'category' | 'priority', desde: Date, alias: Record<string, string> = {}): Promise<ConteoPorClave[]> {
  const filas = (await Ticket.findAll({
    attributes: [[col(campo), 'clave'], [fn('COUNT', col('id')), 'count']],
    where: { createdAt: { [Op.gte]: desde } },
    group: [col(campo)],
    raw: true,
  })) as unknown as Array<{ clave: string | null; count: string | number }>;
  const total = new Map<string, number>();
  for (const fila of filas) {
    const clave = fila.clave == null ? 'sin_dato' : alias[fila.clave] ?? fila.clave;
    total.set(clave, (total.get(clave) ?? 0) + Number(fila.count));
  }
  return [...total.entries()].map(([clave, count]) => ({ clave, count })).sort((a, b) => b.count - a.count || a.clave.localeCompare(b.clave));
}

export async function metricasDeTickets(periodo: unknown, ahora: Date = new Date()): Promise<MetricasDeTickets> {
  const desde = new Date(ahora.getTime() - diasDelPeriodo(periodo) * 24 * 60 * 60 * 1000);
  const [ticketsByStatus, ticketsByCategory, ticketsByPriority] = await Promise.all([
    contarPor('status', desde, ALIAS_DE_ESTADO),
    contarPor('category', desde),
    contarPor('priority', desde),
  ]);
  return { ticketsByStatus, ticketsByCategory, ticketsByPriority, avgResolutionTimeHours: null };
}
