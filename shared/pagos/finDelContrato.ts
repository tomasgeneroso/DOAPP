/**
 * El fin de un contrato es UNA sola fecha: la fecha de fin del trabajo que se cargó en el formulario (`endDate`). De ella sale el plazo para
 * reclamar (spec 009, R8). Antes el reclamo contaba desde la última escritura del contrato, que se movía cada vez que el sistema escribía algo en
 * un contrato ya terminado.
 *
 * La liquidación NO sale de acá: sigue como estaba (desde la confirmación más los días de reclamo, o la liberación de Mercado Pago si es
 * posterior; `pagableDesde` en server/services/liberacionDeSaldo.ts), por decisión del dueño del 2026-12-24. Las horas reales (`actualEndDate`, `proposedEndTime`) quedan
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
