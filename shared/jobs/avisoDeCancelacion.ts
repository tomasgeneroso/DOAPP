/**
 * Lo que la ficha de quien publicó le avisa ANTES de cancelar (informe QA 006, QA-006-03). Sale de la misma regla que liquida la cancelación
 * (`liquidarCancelacion` en shared/pricing/processingCost.ts y server/services/jobCancellation.ts): con trabajador elegido se decide por
 * `selectedWorkers`, la tardía por las horas de la política, y sin plata retenida no se promete ningún reparto.
 *
 * Antes la ficha mostraba el texto de «tardía con trabajador» solo por la hora: en L2755 (0 de 2 elegidos, inicio en menos de 24 h) decía «ya hay un
 * trabajador seleccionado. La mitad del precio se le paga a él», que no era lo que iba a pasar.
 */
import { POLITICAS } from '../constants/policies.js';

export type ReglaDelAviso = 'sin_pago' | 'sin_trabajador' | 'con_tiempo' | 'tardia_con_trabajador';

export interface DatosDelAviso {
  /** Personas elegidas con contrato vigente (job.selectedWorkers). */
  elegidos: number;
  /** Lugares del trabajo (job.maxWorkers). */
  lugares: number;
  /** Horas hasta el inicio; null si no hay fecha. */
  horasHastaInicio: number | null;
  /** Si hay plata del cliente retenida por esta publicación (publicationPaid y precio > 0). */
  hayPlataRetenida: boolean;
}

export function reglaDelAviso(d: DatosDelAviso): ReglaDelAviso {
  if (!d.hayPlataRetenida) return 'sin_pago';
  if (d.elegidos <= 0) return 'sin_trabajador';
  const tardia = d.horasHastaInicio !== null && d.horasHastaInicio <= POLITICAS.CANCELACION_CLIENTE_HORAS_ANTES;
  return tardia ? 'tardia_con_trabajador' : 'con_tiempo';
}

const PORCENTAJE = Math.round(POLITICAS.CANCELACION_TARDIA_PARTE_TRABAJADOR * 100);

/** El aviso de la ficha. null cuando no hay nada que avisar (con tiempo: lo cubre el contador de «cuánto falta»). */
export function avisoDeCancelacion(d: DatosDelAviso): string | null {
  const h = POLITICAS.CANCELACION_CLIENTE_HORAS_ANTES;
  const dentroDelUmbral = d.horasHastaInicio !== null && d.horasHastaInicio <= h;
  switch (reglaDelAviso(d)) {
    case 'sin_pago':
      return dentroDelUmbral ? `Faltan menos de ${h} h para el inicio. Todavía no pagaste nada por esta publicación: si la cancelás, no hay dinero que devolver ni que repartir.` : null;
    case 'sin_trabajador':
      return dentroDelUmbral
        ? `Faltan menos de ${h} h para el inicio, pero todavía no elegiste a nadie (${d.elegidos} de ${d.lugares}). Si cancelás, no hay trabajador al que pagarle: el precio y la comisión vuelven a tu favor (si Mercado Pago todavía no liberó el pago original, quedan «a favor pendientes» hasta que lo libere). Retirarlos a tu banco descuenta la mitad de la comisión por la revisión ya hecha; el costo de procesamiento del pago no se devuelve.`
        : null;
    case 'con_tiempo':
      return null;
    case 'tardia_con_trabajador': {
      const quien = d.elegidos === 1 ? 'ya hay un trabajador seleccionado. El' : `ya hay ${d.elegidos} trabajadores seleccionados. El`;
      const para = d.elegidos === 1 ? 'se le paga a él' : 'se reparte entre ellos en partes iguales';
      return `Cancelación tardía: faltan menos de ${h} h para el inicio y ${quien} ${PORCENTAJE} % del precio ${para} por el día que reservó y el resto vuelve a tu favor: si Mercado Pago todavía no liberó el pago original queda como «a favor pendiente» y pasa a tu saldo cuando lo libere. Lo que vuelve a tu favor lo podés retirar a tu banco sin costo; la comisión de publicación y el costo de procesamiento del pago quedan aplicados.`;
    }
  }
}
