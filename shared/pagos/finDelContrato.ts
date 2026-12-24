/**
 * El fin de un contrato es UNA sola fecha: la fecha de fin del trabajo que se cargó en el formulario (`endDate`). De ella salen todos los plazos:
 * hasta cuándo se puede reclamar, desde cuándo se liquida el cobro (y se puede retirar) y la confirmación automática (spec 009, R8).
 *
 * Antes cada plazo contaba desde otra fecha (el reclamo desde la última escritura del contrato, la liquidación desde la confirmación), y los dos
 * se separaban cada vez que el sistema escribía algo en un contrato ya terminado. Las horas reales (`actualEndDate`, `proposedEndTime`) quedan
 * solo como registro de lo trabajado: no mueven plazos (R9). Un contrato terminado no se modifica, así que esta fecha ya no cambia.
 */
const DIA = 86_400_000;

export interface ContratoConFin {
  endDate?: string | Date | null;
}

const fecha = (v: string | Date | null | undefined): Date | null => {
  const d = v ? new Date(v) : null;
  return d && Number.isFinite(d.getTime()) ? d : null;
};

/** La fecha de fin del contrato, o null si no la tiene. */
export function finDelContrato(contrato: ContratoConFin | null | undefined): Date | null {
  return fecha(contrato?.endDate);
}

/** Hasta cuándo se puede abrir un reclamo: el fin más los días de reclamo. */
export function vencePlazoDeReclamo(contrato: ContratoConFin | null | undefined, diasDeReclamo: number): Date | null {
  const fin = finDelContrato(contrato);
  return fin ? new Date(fin.getTime() + diasDeReclamo * DIA) : null;
}

/**
 * Desde cuándo se liquida el cobro: el vencimiento del plazo de reclamo o la liberación de Mercado Pago, la que sea posterior. Sin fecha de fin,
 * solo cuenta la liberación (y si tampoco hay, null).
 */
export function liquidaDesde(
  contrato: ContratoConFin | null | undefined,
  diasDeReclamo: number,
  liberaMercadoPagoEl?: string | Date | null,
): Date | null {
  const reclamo = vencePlazoDeReclamo(contrato, diasDeReclamo);
  const mp = fecha(liberaMercadoPagoEl);
  if (!reclamo && !mp) return null;
  return new Date(Math.max(reclamo?.getTime() ?? 0, mp?.getTime() ?? 0));
}
