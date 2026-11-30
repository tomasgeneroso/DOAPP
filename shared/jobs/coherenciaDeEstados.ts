/**
 * Qué estados de un trabajo, sus contratos y sus postulaciones pueden convivir (pedido del dueño, 2026-11-30: «sintonizar todos los cambios
 * de estados para que se cambien simultáneamente»).
 *
 * UNA sola lista de reglas: la usan el barrido que corrige solo lo seguro, el panel que avisa lo que necesita una persona, el script de
 * reparación y las pruebas de los circuitos. Una regla nueva va acá.
 *
 * El caso que la originó (27/11): un trabajo «en curso», con una persona elegida y sin contrato. Nadie podía terminarlo ni pagarlo.
 */

/** Contratos que ya no ocupan un lugar. */
export const CONTRATOS_QUE_NO_CUENTAN: readonly string[] = ['cancelled', 'rejected'];
/** Contratos que dicen que el trabajo ya empezó. */
export const CONTRATOS_EMPEZADOS: readonly string[] = ['in_progress', 'awaiting_confirmation'];
/** Contratos que todavía no terminaron. */
const CONTRATOS_SIN_TERMINAR: readonly string[] = ['pending', 'ready', 'accepted', ...CONTRATOS_EMPEZADOS];
/** Estados de un trabajo en los que puede haber alguien elegido. */
export const TRABAJOS_CON_ELEGIDOS: readonly string[] = ['open', 'in_progress', 'paused'];

export interface TrabajoParaRevisar {
  status?: unknown;
  doerId?: unknown;
  selectedWorkers?: unknown;
  maxWorkers?: unknown;
  partialStartAllowed?: unknown;
}
export interface ContratoParaRevisar {
  doerId?: unknown;
  status?: unknown;
}
export interface PostulacionParaRevisar {
  freelancerId?: unknown;
  status?: unknown;
}

export const INCOHERENCIAS = {
  'en-curso-sin-contrato': { titulo: 'Figura en curso y no tiene ningún contrato', seCorrigeSolo: false },
  'elegido-sin-contrato': { titulo: 'Tiene una persona elegida sin contrato', seCorrigeSolo: false },
  'aceptada-sin-contrato': { titulo: 'Tiene una postulación aceptada sin contrato', seCorrigeSolo: false },
  'trabajo-cerrado-con-contrato-abierto': { titulo: 'Figura terminado o cancelado y tiene un contrato sin cerrar', seCorrigeSolo: false },
  'contrato-empezado-trabajo-sin-empezar': { titulo: 'Un contrato ya empezó y el trabajo sigue como publicado', seCorrigeSolo: true },
  'contratos-terminados-trabajo-abierto': { titulo: 'Terminaron todos los contratos y el trabajo no figura terminado', seCorrigeSolo: true },
} as const;

export type CodigoDeIncoherencia = keyof typeof INCOHERENCIAS;

/**
 * ¿La pantalla puede decir «el trabajo terminó» y ofrecer confirmarlo? Solo con un contrato que haya empezado y la hora de fin pasada.
 * Mirar nada más la fecha del trabajo mostraba «En progreso» y «Trabajo finalizado» a la vez en uno que ni siquiera tenía contrato.
 */
export function sePuedeDarPorTerminado(fin: unknown, contrato: { status?: unknown } | null | undefined, ahora: Date = new Date()): boolean {
  if (!fin || !contrato) return false;
  return [...CONTRATOS_EMPEZADOS, 'completed'].includes(String(contrato.status)) && new Date(fin as string) <= ahora;
}

/** Lo que se le dice a quien mira un trabajo que tiene a alguien anotado y no tiene contrato. */
export const AVISO_DE_CONTRATO_FALTANTE = {
  corto: 'Falta el contrato',
  titulo: 'A este trabajo le falta el contrato',
  detalle:
    'Hay una persona anotada, pero el contrato no se creó. Por eso el trabajo todavía no se puede confirmar ni pagar. El equipo de DOAPP lo ve marcado en su panel. Si pasa un día y sigue igual, escribí a soporte.',
} as const;

/** Las personas que el trabajo tiene anotadas como elegidas. */
export function elegidosDelTrabajo(trabajo: TrabajoParaRevisar): string[] {
  const lista = Array.isArray(trabajo.selectedWorkers) ? trabajo.selectedWorkers : [];
  return [...new Set([trabajo.doerId, ...lista].filter(Boolean).map(String))];
}

/**
 * ¿Puede empezar? Una publicación que pide el equipo completo no arranca con la mitad: lo promete la pantalla de postulación
 * («no arranca hasta cubrir todos los lugares»).
 */
export function puedeArrancarElTrabajo(trabajo: TrabajoParaRevisar): boolean {
  const lugares = Number(trabajo.maxWorkers) || 1;
  if (lugares <= 1 || trabajo.partialStartAllowed !== false) return true;
  return (Array.isArray(trabajo.selectedWorkers) ? trabajo.selectedWorkers.length : 0) >= lugares;
}

/** Lo que NO cierra entre un trabajo, sus contratos y sus postulaciones. Vacío = todo coincide. */
export function incoherenciasDelTrabajo(
  trabajo: TrabajoParaRevisar,
  contratos: ContratoParaRevisar[],
  postulaciones: PostulacionParaRevisar[] = [],
): CodigoDeIncoherencia[] {
  const estado = String(trabajo.status);
  const vigentes = contratos.filter((c) => !CONTRATOS_QUE_NO_CUENTAN.includes(String(c.status)));
  const conContratoVigente = new Set(vigentes.map((c) => String(c.doerId)));
  const conAlgunContrato = new Set(contratos.map((c) => String(c.doerId)));
  const salida: CodigoDeIncoherencia[] = [];

  if (estado === 'in_progress' && vigentes.length === 0) salida.push('en-curso-sin-contrato');
  if (TRABAJOS_CON_ELEGIDOS.includes(estado)) {
    if (elegidosDelTrabajo(trabajo).some((id) => !conContratoVigente.has(id))) salida.push('elegido-sin-contrato');
    // Una postulación aceptada cuyo contrato después se canceló es historia; una que nunca tuvo contrato es el error.
    if (postulaciones.some((p) => String(p.status) === 'approved' && !conAlgunContrato.has(String(p.freelancerId)))) salida.push('aceptada-sin-contrato');
  }
  if ((estado === 'completed' || estado === 'cancelled') && vigentes.some((c) => CONTRATOS_SIN_TERMINAR.includes(String(c.status)))) {
    salida.push('trabajo-cerrado-con-contrato-abierto');
  }
  if (estado === 'open' && vigentes.some((c) => CONTRATOS_EMPEZADOS.includes(String(c.status)))) salida.push('contrato-empezado-trabajo-sin-empezar');
  if ((estado === 'open' || estado === 'in_progress') && vigentes.length > 0 && vigentes.every((c) => String(c.status) === 'completed')) {
    salida.push('contratos-terminados-trabajo-abierto');
  }
  return salida;
}
