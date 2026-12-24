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
  // H-03 (informe del 12/12): los campos se leen uno por uno. `{ ...t }` sobre un trabajo de Sequelize no copia sus campos (son getters): sin
  // `startDate`, la regla decía «no se cancela» y el barrido reabría en la misma corrida cada publicación que acababa de cancelar.
  return !seCancelaPorFaltaDeFin({ startDate: t.startDate, endDate: t.endDate, endDateFlexible: true }, ahora);
}

const ZONA = 'America/Argentina/Buenos_Aires';
/** «12/12/2026, 18:30 (hora de Argentina)». */
export function enHoraArgentina(d: Date | string): string {
  const t = new Date(d);
  const fecha = t.toLocaleDateString('es-AR', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric' });
  const hora = t.toLocaleTimeString('es-AR', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hour12: false });
  return `${fecha}, ${hora} (hora de Argentina)`;
}

/** El plazo para cargar la fecha de fin, para mostrarlo al marcar «No lo sé aún» (QA-006-02). */
export function textoDelPlazoDelFin(inicio: Date | string): string {
  return `Tenés hasta el ${enHoraArgentina(vencimientoDelFin(inicio))} para cargar la fecha de fin.`;
}

export const FIN_FLEXIBLE_FUERA_DE_PLAZO = 'FIN_FLEXIBLE_FUERA_DE_PLAZO';

/**
 * Informe QA 006, QA-006-02: L2755 se publicó con «No lo sé aún» y el inicio a menos de 24 h, o sea, ya nacía vencida. La misma regla que
 * cancela sola la publicación (`seCancelaPorFaltaDeFin`) decide si se puede guardar así: si no, se pide la fecha de fin o un inicio posterior.
 * Devuelve el motivo, o null si entra.
 */
export function motivoDelFinFlexibleFueraDePlazo(t: Fechas, ahora = new Date()): string | null {
  if (!seCancelaPorFaltaDeFin(t, ahora) || !t.startDate) return null;
  const minimo = new Date(ahora.getTime() + MS + 60_000);
  return (
    `Con «No lo sé aún» la fecha de fin se carga hasta ${HORAS_PARA_DEFINIR_EL_FIN} horas antes del inicio, y para este inicio ` +
    `(${enHoraArgentina(t.startDate)}) el plazo venció el ${enHoraArgentina(vencimientoDelFin(t.startDate))}. ` +
    `Cargá la fecha de fin o elegí un inicio a partir del ${enHoraArgentina(minimo)}.`
  );
}

export const FIN_SIN_PACTAR = 'FIN_SIN_PACTAR';
export const MOTIVO_FIN_SIN_PACTAR =
  'Antes de elegir a quien trabaja hay que cargar la fecha de fin del trabajo: arreglala con esa persona por el chat y cargala en la publicación. ' +
  'De esa fecha salen el plazo para reclamar y la fecha en que se le paga.';

/**
 * Spec 009 (Q1.b) y 007 C3: la fecha de fin se pacta antes de contratar. Con «No lo sé aún» y sin fecha cargada no se elige trabajador: el
 * contrato nacería con una fecha inventada, y de esa fecha salen el reclamo y la liquidación (shared/pagos/finDelContrato.ts).
 */
export function faltaPactarElFin(t: Fechas): boolean {
  return !!t.endDateFlexible && !t.endDate;
}
