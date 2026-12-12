/**
 * «No lo sé aún» en la fecha de fin (pedido del dueño, 2026-12-12): la fecha de fin se arregla con el trabajador y se carga
 * hasta 24 horas antes del inicio. Si no, la publicación se cancela sola (estado `suspended`) y para volver a publicarla hay que
 * elegir una fecha u hora nueva: o la fecha de fin, o un inicio que vuelva a dejar más de 24 horas para arreglarla.
 */
export const HORAS_PARA_DEFINIR_EL_FIN = 24;

const MS = HORAS_PARA_DEFINIR_EL_FIN * 3_600_000;

/** El texto que ve quien publica al marcar «No lo sé aún». Igual en la web y en la app. */
export const AVISO_FIN_FLEXIBLE =
  `Arreglá la fecha de fin con el trabajador que elijas (podés hablarlo por el chat del trabajo) y cargala hasta ${HORAS_PARA_DEFINIR_EL_FIN} horas antes del inicio. ` +
  'Si no, la publicación se cancela sola y para volver a publicarla tenés que elegir una fecha u hora nueva.';

/** Cuándo vence el plazo para cargar la fecha de fin. */
export function vencimientoDelFin(inicio: Date | string): Date {
  return new Date(new Date(inicio).getTime() - MS);
}

type Fechas = { startDate?: Date | string | null; endDate?: Date | string | null; endDateFlexible?: boolean | null };

/** Se cancela sola: sin fecha de fin y a menos de 24 h del inicio (o con el inicio ya pasado). */
export function seCancelaPorFaltaDeFin(t: Fechas, ahora = new Date()): boolean {
  if (!t.endDateFlexible || t.endDate || !t.startDate) return false;
  return ahora >= vencimientoDelFin(t.startDate);
}

/** Una publicación cancelada por falta de fecha de fin vuelve a publicarse con estas fechas. */
export function puedeVolverAPublicarse(t: Fechas, ahora = new Date()): boolean {
  if (!t.startDate) return false;
  const inicio = new Date(t.startDate);
  if (!(inicio > ahora)) return false;
  if (t.endDate) return new Date(t.endDate) > inicio;
  return !seCancelaPorFaltaDeFin({ ...t, endDateFlexible: true }, ahora);
}
