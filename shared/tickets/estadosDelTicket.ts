/**
 * Cuándo un ticket cuenta como RESUELTO (pedido del dueño, 2026-12-05: «128D3B71 es un ticket cerrado y sigo teniendo 0 resueltos»).
 *
 * «Resuelto» y «cerrado» eran dos tarjetas separadas, y un ticket cerrado no sumaba en «Resueltos». Para quien atiende, un ticket cerrado ES un ticket terminado:
 * las tarjetas, los filtros y las cuentas leen estas listas y no las repiten.
 */
export const ESTADOS_DE_TICKET_TERMINADOS = ['resolved', 'closed'] as const;
/** El equipo ya lo está atendiendo. */
export const ESTADOS_DE_TICKET_EN_CURSO = ['in_progress', 'assigned'] as const;
/** La pelota está del lado de quien escribió. */
export const ESTADOS_DE_TICKET_ESPERANDO = ['waiting_user', 'waiting_response'] as const;

export const ticketTerminado = (estado: string): boolean => (ESTADOS_DE_TICKET_TERMINADOS as readonly string[]).includes(estado);

/**
 * Los filtros agrupados de la lista del equipo: cada tarjeta filtra por el MISMO grupo que cuenta (antes «En progreso» contaba también los asignados
 * pero la lista solo mostraba los «en progreso»). Un valor que no es un grupo es un estado suelto.
 */
export function estadosDelFiltro(valor: string): string[] {
  if (valor === 'terminados') return [...ESTADOS_DE_TICKET_TERMINADOS];
  if (valor === 'en_curso') return [...ESTADOS_DE_TICKET_EN_CURSO];
  if (valor === 'esperando') return [...ESTADOS_DE_TICKET_ESPERANDO];
  return [valor];
}

const sumar = (porEstado: Record<string, number>, estados: readonly string[]) => estados.reduce((n, e) => n + (Number(porEstado[e]) || 0), 0);

/** Los números de las tarjetas, desde el conteo por estado que manda el servidor. */
export function resumenDeTickets(porEstado: Record<string, number> | null | undefined) {
  const p = porEstado ?? {};
  const abiertos = sumar(p, ['open']);
  const enCurso = sumar(p, ESTADOS_DE_TICKET_EN_CURSO);
  const esperando = sumar(p, ESTADOS_DE_TICKET_ESPERANDO);
  const resueltos = sumar(p, ESTADOS_DE_TICKET_TERMINADOS);
  return { abiertos, enCurso, esperando, resueltos, total: Object.values(p).reduce((n, v) => n + (Number(v) || 0), 0) };
}
