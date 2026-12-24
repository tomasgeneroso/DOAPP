import { inicioDelDiaArgentino } from '../fechas/zonaArgentina.js';

/**
 * Spec 009, R9: las horas reales que propone la primera parte al confirmar el fin (`proposedStartTime`, `proposedEndTime`) son un registro de
 * lo trabajado y no mueven plazos. Igual se validan: no pueden salirse de los días pactados (desde el comienzo del día de inicio hasta el final
 * del día de fin, en hora argentina). Un trabajo que de verdad se extiende se pide con una extensión antes del fin, que mueve la fecha pactada.
 */
export const HORAS_FUERA_DE_LO_PACTADO = 'HORAS_FUERA_DE_LO_PACTADO';
export const MENSAJE_HORAS_FUERA_DE_LO_PACTADO =
  'Las horas trabajadas tienen que estar dentro de los días pactados del contrato. Si el trabajo se extendió, se pide una extensión antes del fin.';

const DIA = 86_400_000;

export function horasDentroDeLoPactado(
  propuestas: { inicio: Date; fin: Date },
  pactado: { startDate: Date | string; endDate: Date | string },
): boolean {
  const desde = inicioDelDiaArgentino(new Date(pactado.startDate)).getTime();
  const hasta = inicioDelDiaArgentino(new Date(pactado.endDate)).getTime() + DIA;
  return propuestas.inicio.getTime() >= desde && propuestas.fin.getTime() <= hasta;
}
