/**
 * Cómo se llama un reclamo «cancelado» (estado `cancelled`).
 *
 * Ese estado guarda tres finales muy distintos y la pantalla del equipo decía «Cerrada sin decisión» en todos (pedido del dueño, 2026-11-22: «la disputa sigue diciendo
 * cerrada sin decisión cuando fue resuelta»):
 *  - las partes llegaron a un acuerdo de rehacer el trabajo (`Acuerdo directo entre las partes…`): está RESUELTO;
 *  - quien reclamó lo retiró (`Reclamo retirado por quien lo abrió…`): se resolvió por su cuenta;
 *  - el equipo lo cerró sin decidir nada (con su motivo): ese sí es «cerrada sin decisión».
 */
export interface CierreDeReclamo {
  texto: string;
  /** El reclamo terminó bien (acuerdo o retiro), no porque el equipo lo descartó. */
  resuelto: boolean;
}

/** Cómo empieza el texto de resolución de un reclamo «cancelado» que terminó bien (un solo lugar: lo usan la pantalla y las cuentas del servidor). */
export const PREFIJO_DE_ACUERDO = 'Acuerdo directo';
export const PREFIJO_DE_RETIRO = 'Reclamo retirado';

export function cierreDeReclamo(resolucion?: string | null): CierreDeReclamo {
  const r = String(resolucion || '').trim();
  if (r.toLowerCase().startsWith(PREFIJO_DE_ACUERDO.toLowerCase())) return { texto: 'Resuelta por acuerdo de las partes', resuelto: true };
  if (r.toLowerCase().startsWith(PREFIJO_DE_RETIRO.toLowerCase())) return { texto: 'Retirada por quien reclamó', resuelto: true };
  return { texto: 'Cerrada sin decisión', resuelto: false };
}

/** Los estados en que el equipo decidió sobre la plata. */
export const ESTADOS_DE_RECLAMO_DECIDIDOS = ['resolved_released', 'resolved_refunded', 'resolved_partial'] as const;

/**
 * ¿El reclamo está RESUELTO? (pedido del dueño, 2026-12-05: «2EBE22A9 está resuelta y sigo teniendo 0 resueltas»). Cuentan los tres finales con decisión del equipo y
 * los «cancelados» que en realidad terminaron bien (un acuerdo de las partes o un retiro de quien reclamó); un reclamo que el equipo cerró sin decidir NO.
 * Las tarjetas de números, los filtros y las insignias leen esta misma función.
 */
export function reclamoResuelto(estado: string, resolucion?: string | null): boolean {
  if ((ESTADOS_DE_RECLAMO_DECIDIDOS as readonly string[]).includes(estado)) return true;
  return estado === 'cancelled' && cierreDeReclamo(resolucion).resuelto;
}

/** El texto del estado de un reclamo, con el final correcto para los cancelados. `null` si no hay nada que corregir (se usa el texto de siempre). */
export function etiquetaDelEstadoDelReclamo(estado: string, resolucion?: string | null): string | null {
  return estado === 'cancelled' ? cierreDeReclamo(resolucion).texto : null;
}
