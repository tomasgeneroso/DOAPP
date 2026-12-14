import { rotuloDeEstadoDePublicacion } from "../jobs/rotuloDeEstadoDePublicacion.js";
/**
 * Qué decir de una publicación en UNA fila del panel de administración: su estado final, el de su contrato y el de su pago.
 *
 * Regla del dueño (2026-11-09): en vez de una lista por cada cosa (publicaciones, contratos, pagos…), una sola fila por publicación con tres columnas —ESTADO
 * FINAL («esperando pago», «contrato en proceso»), CONTRATO («en proceso») y PAGO («pago verificado»)— y desde ahí se llega al resto.
 *
 * Todo lo que decide qué rótulo va acá está en funciones puras (sin base de datos ni React) para poder probarlo; el servidor arma los datos y la pantalla solo
 * los muestra.
 */

export interface TrabajoParaResumir {
  status: string;
  previousStatus?: string | null;
  pausedByAdmin?: boolean;
  publicationPaid?: boolean | null;
  publicationPaymentId?: string | null;
  cancellationRequestedAt?: Date | string | null;
  /** «quote» = a cotizar: se publica sin pagar y el precio se define (y se paga) al aceptar una cotización. Ver shared/jobs/modalidadDePrecio.ts. */
  pricingMode?: string | null;
}

export interface ContratoParaResumir {
  id: string;
  status: string;
  paymentStatus?: string | null;
  /**
   * El cobro de quien trabajó YA está en su saldo de DOAPP (trabajos de varios lugares: se acredita al cerrar el contrato y se retira desde «Retiros»). Ese contrato
   * queda `pending_payout` para siempre —nadie lo transfiere desde «Pagos a trabajadores»— y no debe decir «falta pagar al trabajador» (pedido del dueño,
   * 2026-12-10: «ya pagué y sigue apareciendo que debo pagar»). Lo calcula el servidor mirando el libro; sin dato, no se supone.
   */
  cobroEnSuSaldo?: boolean | null;
}

export interface PagoParaResumir {
  id: string;
  status: string;
  paymentType: string;
  contractId?: string | null;
  amount?: number | string | null;
}

export interface Rotulo {
  clave: string;
  rotulo: string;
}

/** Estados de un pago que significan «la plata ya está en DOAPP». */
const PLATA_ADENTRO = ['completed', 'approved', 'verified', 'held_escrow', 'confirmed_for_payout'];
const EN_REVISION = ['pending', 'processing', 'pending_verification', 'awaiting_confirmation'];
const RECHAZADO = ['rejected', 'failed', 'cancelled'];

const CONTRATO_NO_CUENTA = ['cancelled', 'rejected'];
const CONTRATO_POR_EMPEZAR = ['pending', 'ready', 'accepted'];

/** El pago con que se publicó el trabajo: el que el trabajo señala, y si no, el último de tipo publicación. */
export function pagoDeLaPublicacion(trabajo: TrabajoParaResumir, pagos: PagoParaResumir[]): PagoParaResumir | null {
  if (trabajo.publicationPaymentId) {
    const señalado = pagos.find((p) => p.id === trabajo.publicationPaymentId);
    if (señalado) return señalado;
  }
  const deTipo = pagos.filter((p) => p.paymentType === 'job_publication');
  return deTipo.length ? deTipo[deTipo.length - 1] : null;
}

/** Estado de la plata de la PUBLICACIÓN: a cotizar (no se paga todavía), sin pagar, en revisión, verificado, rechazado o devuelto. */
export function estadoDelPagoDePublicacion(trabajo: TrabajoParaResumir, pagos: PagoParaResumir[]): Rotulo & { pagoId: string | null } {
  const p = pagoDeLaPublicacion(trabajo, pagos);
  if (p && p.status === 'refunded') return { clave: 'devuelto', rotulo: 'Pago devuelto', pagoId: p.id };
  if (p && RECHAZADO.includes(p.status)) return { clave: 'rechazado', rotulo: 'Pago rechazado', pagoId: p.id };
  if (trabajo.publicationPaid || (p && PLATA_ADENTRO.includes(p.status))) return { clave: 'verificado', rotulo: 'Pago verificado', pagoId: p?.id ?? null };
  if (p && EN_REVISION.includes(p.status)) return { clave: 'en_revision', rotulo: 'Pago en revisión', pagoId: p.id };
  // A cotizar y sin ningún pago: no hay deuda. Se paga al aceptar una cotización (QA-006-01: decía «Sin pagar» / «Falta pagar la publicación»).
  if (trabajo.pricingMode === 'quote') return { clave: 'a_cotizar', rotulo: 'A cotizar: sin pago hasta aceptar una cotización', pagoId: null };
  return { clave: 'sin_pagar', rotulo: 'Sin pagar', pagoId: p?.id ?? null };
}

const vigentes = (contratos: ContratoParaResumir[]) => contratos.filter((c) => !CONTRATO_NO_CUENTA.includes(c.status));

/** Terminado y todavía sin pagarle al trabajador: no se le transfirió y tampoco se le acreditó en su saldo. */
const faltaPagarleAlTrabajador = (c: ContratoParaResumir) => c.status === 'completed' && c.paymentStatus !== 'completed' && !c.cobroEnSuSaldo;
/** Terminado y con el cobro resuelto: transferido por el equipo o acreditado en el saldo de quien trabajó. */
const cobroResuelto = (c: ContratoParaResumir) => c.status === 'completed' && (c.paymentStatus === 'completed' || !!c.cobroEnSuSaldo);

/** Estado del/los contrato(s) de la publicación. Con varios, manda el que más atención pide. */
export function estadoDelContrato(contratos: ContratoParaResumir[]): Rotulo & { cantidad: number; terminados: number; contratoId: string | null } {
  const v = vigentes(contratos);
  const terminados = v.filter((c) => c.status === 'completed').length;
  if (v.length === 0) {
    return contratos.length
      ? { clave: 'cancelado', rotulo: 'Cancelado', cantidad: 0, terminados: 0, contratoId: contratos[0].id }
      : { clave: 'sin_contrato', rotulo: 'Sin contrato', cantidad: 0, terminados: 0, contratoId: null };
  }
  const primero = (estados: string[]) => v.find((c) => estados.includes(c.status));
  const pesa =
    primero(['disputed', 'in_review']) ? ({ clave: 'en_disputa', rotulo: 'En disputa' } as Rotulo)
    : primero(['awaiting_confirmation']) ? { clave: 'esperando_confirmacion', rotulo: 'Esperando confirmación' }
    : primero(['in_progress']) ? { clave: 'en_proceso', rotulo: 'En proceso' }
    : primero(CONTRATO_POR_EMPEZAR) ? { clave: 'por_empezar', rotulo: 'Por empezar' }
    : { clave: 'terminado', rotulo: 'Terminado' };
  const contratoId = (primero(['disputed', 'in_review']) ?? primero(['awaiting_confirmation']) ?? primero(['in_progress']) ?? primero(CONTRATO_POR_EMPEZAR) ?? v[0]).id;
  return { ...pesa, cantidad: v.length, terminados, contratoId };
}

/**
 * Estado de la plata, de punta a punta: si hay contratos terminados manda lo que falta con el TRABAJADOR («falta pagarle»); si no, el estado del pago de la
 * publicación. El detalle repite el de la publicación cuando el principal habla del trabajador.
 */
export function estadoDelPago(
  trabajo: TrabajoParaResumir,
  contratos: ContratoParaResumir[],
  pagos: PagoParaResumir[],
): Rotulo & { detalle: string | null; deLaPublicacion: Rotulo | null; pagoId: string | null } {
  const publicacion = estadoDelPagoDePublicacion(trabajo, pagos);
  const v = vigentes(contratos);
  const terminadosSinPagar = v.filter(faltaPagarleAlTrabajador);
  const terminadosPagados = v.filter((c) => c.status === 'completed' && c.paymentStatus === 'completed');
  if (terminadosSinPagar.length > 0) {
    return { clave: 'falta_pagar_trabajador', rotulo: 'Falta pagar al trabajador', detalle: publicacion.rotulo, deLaPublicacion: { clave: publicacion.clave, rotulo: publicacion.rotulo }, pagoId: publicacion.pagoId };
  }
  if (terminadosPagados.length > 0 && terminadosPagados.length === v.length) {
    return { clave: 'pagado_trabajador', rotulo: 'Pagado al trabajador', detalle: publicacion.rotulo, deLaPublicacion: { clave: publicacion.clave, rotulo: publicacion.rotulo }, pagoId: publicacion.pagoId };
  }
  // Todos terminaron y alguno cobra por su saldo (varios lugares): no hay nada que transferir desde «Pagos a trabajadores»; lo retira desde «Retiros».
  if (v.length > 0 && v.every(cobroResuelto)) {
    return { clave: 'cobro_en_saldo_trabajador', rotulo: 'Cobro en el saldo del trabajador', detalle: publicacion.rotulo, deLaPublicacion: { clave: publicacion.clave, rotulo: publicacion.rotulo }, pagoId: publicacion.pagoId };
  }
  return { ...publicacion, detalle: null, deLaPublicacion: null };
}

/**
 * Las pantallas muestran el estado final y, al lado, el estado del pago. Cuando el final ya dice lo mismo («Terminada: falta pagar al trabajador» + «Falta pagar al
 * trabajador») la segunda etiqueta no se dibuja.
 */
export function elPagoRepiteElEstadoFinal(claveDelFinal: string | null | undefined, claveDelPago: string | null | undefined): boolean {
  return (
    (claveDelFinal === 'terminada_falta_pagar' && claveDelPago === 'falta_pagar_trabajador') ||
    (claveDelFinal === 'terminada_pagada' && claveDelPago === 'pagado_trabajador') ||
    (claveDelFinal === 'terminada_cobro_en_saldo' && claveDelPago === 'cobro_en_saldo_trabajador')
  );
}

/** El estado final: una sola frase que dice en qué está la publicación de punta a punta. */
export function estadoFinal(trabajo: TrabajoParaResumir, contratos: ContratoParaResumir[], pagos: PagoParaResumir[]): Rotulo {
  if (trabajo.status === 'cancelled') return { clave: 'cancelada', rotulo: 'Cancelada' };
  if (trabajo.cancellationRequestedAt) return { clave: 'cancelacion_pedida', rotulo: 'Pidió cancelar' };

  const v = vigentes(contratos);
  if (v.some((c) => c.status === 'disputed' || c.status === 'in_review')) return { clave: 'en_disputa', rotulo: 'En disputa' };
  if (v.length > 0 && v.every((c) => c.status === 'completed')) {
    if (v.every((c) => c.paymentStatus === 'completed')) return { clave: 'terminada_pagada', rotulo: 'Terminada y pagada' };
    if (v.every(cobroResuelto)) return { clave: 'terminada_cobro_en_saldo', rotulo: 'Terminada: cobro en el saldo del trabajador' };
    return { clave: 'terminada_falta_pagar', rotulo: 'Terminada: falta pagar al trabajador' };
  }
  if (v.some((c) => c.status === 'awaiting_confirmation')) return { clave: 'esperando_confirmacion', rotulo: 'Esperando confirmación' };
  if (v.some((c) => c.status === 'in_progress')) return { clave: 'contrato_en_proceso', rotulo: 'Contrato en proceso' };
  if (v.some((c) => CONTRATO_POR_EMPEZAR.includes(c.status))) return { clave: 'contrato_por_empezar', rotulo: 'Contrato por empezar' };

  // Sin contrato vigente: manda el estado de la publicación misma.
  // H-09 (informe del 12/12): `suspended` es «se canceló sola por falta de fecha de fin», no una deuda. Caía en «Esperando pago» porque no estaba en
  // la lista de estados conocidos, y la persona veía «Falta pagar la publicación».
  if (trabajo.status === 'suspended') return { clave: 'suspendida', rotulo: rotuloDeEstadoDePublicacion(trabajo) };
  const pago = estadoDelPagoDePublicacion(trabajo, pagos);
  // A cotizar sin publicar: no falta ningún pago (falta completar el registro para publicar). Nunca «esperando pago» (QA-006-01).
  if (pago.clave === 'a_cotizar' && trabajo.status === 'draft') return { clave: 'sin_publicar', rotulo: 'Sin publicar' };
  if (['draft', 'pending_payment'].includes(trabajo.status) || (!['open', 'paused', 'pending_approval', 'in_progress', 'completed'].includes(trabajo.status)) || pago.clave === 'sin_pagar') {
    return { clave: 'esperando_pago', rotulo: 'Esperando pago' };
  }
  if (pago.clave === 'en_revision') return { clave: 'esperando_pago', rotulo: 'Esperando pago' };
  if (trabajo.status === 'pending_approval') return { clave: 'esperando_aprobacion', rotulo: 'Esperando aprobación' };
  if (trabajo.status === 'paused') return { clave: 'pausada', rotulo: rotuloDeEstadoDePublicacion(trabajo) };
  if (trabajo.status === 'in_progress') return { clave: 'en_curso_sin_contrato', rotulo: 'En curso, sin contrato' };
  if (trabajo.status === 'completed') return { clave: 'terminada_sin_contrato', rotulo: 'Terminada, sin contrato' };
  return { clave: 'abierta', rotulo: 'Abierta: esperando trabajador' };
}

/** Una alerta cuando algo de la fila no cierra entre sí (el trabajo, el contrato y el pago se contradicen). null si todo cuadra. */
export function alertaDeLaFila(trabajo: TrabajoParaResumir, contratos: ContratoParaResumir[], pagos: PagoParaResumir[]): string | null {
  const v = vigentes(contratos);
  const pago = estadoDelPagoDePublicacion(trabajo, pagos);
  if (trabajo.status === 'in_progress' && v.length > 0 && v.every((c) => c.status === 'completed')) {
    return 'Todos sus contratos terminaron pero la publicación sigue «en curso»: se cierra sola en unos minutos.';
  }
  if (v.some((c) => ['in_progress', 'awaiting_confirmation', 'completed'].includes(c.status)) && pago.clave !== 'verificado' && pago.clave !== 'a_cotizar') {
    return 'Hay un contrato en marcha pero el pago de la publicación no figura como verificado.';
  }
  if (trabajo.status === 'cancelled' && v.some((c) => !['completed', 'cancelled', 'rejected'].includes(c.status))) {
    return 'La publicación está cancelada pero tiene un contrato que no se cerró.';
  }
  return null;
}

export interface ResumenDeFila {
  estadoFinal: Rotulo;
  contrato: ReturnType<typeof estadoDelContrato>;
  pago: ReturnType<typeof estadoDelPago>;
  alerta: string | null;
}

export function resumenDePublicacion(trabajo: TrabajoParaResumir, contratos: ContratoParaResumir[], pagos: PagoParaResumir[]): ResumenDeFila {
  return {
    estadoFinal: estadoFinal(trabajo, contratos, pagos),
    contrato: estadoDelContrato(contratos),
    pago: estadoDelPago(trabajo, contratos, pagos),
    alerta: alertaDeLaFila(trabajo, contratos, pagos),
  };
}

/**
 * Los estados finales que puede mostrar la fila, en el orden en que conviene mirarlos (lo que pide atención primero), con el tono con que se pintan.
 * La pantalla arma de acá los filtros; un estado nuevo en `estadoFinal` se agrega acá o la prueba falla.
 */
export type TonoDeEstado = 'atender' | 'espera' | 'marcha' | 'fin' | 'cancelada';

export const ESTADOS_FINALES: ReadonlyArray<{ clave: string; rotulo: string; tono: TonoDeEstado }> = [
  { clave: 'en_disputa', rotulo: 'En disputa', tono: 'atender' },
  { clave: 'cancelacion_pedida', rotulo: 'Pidió cancelar', tono: 'atender' },
  { clave: 'terminada_falta_pagar', rotulo: 'Terminada: falta pagar al trabajador', tono: 'atender' },
  { clave: 'en_curso_sin_contrato', rotulo: 'En curso, sin contrato', tono: 'atender' },
  { clave: 'esperando_pago', rotulo: 'Esperando pago', tono: 'espera' },
  { clave: 'sin_publicar', rotulo: 'Sin publicar', tono: 'espera' },
  { clave: 'esperando_aprobacion', rotulo: 'Esperando aprobación', tono: 'espera' },
  { clave: 'abierta', rotulo: 'Abierta: esperando trabajador', tono: 'espera' },
  { clave: 'pausada', rotulo: rotuloDeEstadoDePublicacion({status:'paused'}), tono: 'espera' },
  { clave: 'suspendida', rotulo: rotuloDeEstadoDePublicacion({status:'suspended'}), tono: 'atender' },
  { clave: 'contrato_por_empezar', rotulo: 'Contrato por empezar', tono: 'marcha' },
  { clave: 'contrato_en_proceso', rotulo: 'Contrato en proceso', tono: 'marcha' },
  { clave: 'esperando_confirmacion', rotulo: 'Esperando confirmación', tono: 'marcha' },
  { clave: 'terminada_pagada', rotulo: 'Terminada y pagada', tono: 'fin' },
  { clave: 'terminada_cobro_en_saldo', rotulo: 'Terminada: cobro en el saldo del trabajador', tono: 'fin' },
  { clave: 'terminada_sin_contrato', rotulo: 'Terminada, sin contrato', tono: 'fin' },
  { clave: 'cancelada', rotulo: 'Cancelada', tono: 'cancelada' },
];

/**
 * Qué dice UN pago por sí mismo (no la operación entera): en qué paso de la verificación está. La lista de Pagos lo muestra además de la situación de punta a
 * punta, y es lo que dice un pago que no es de un trabajo (una membresía), donde antes quedaba un «Pendiente» a secas (pedido del dueño, 2026-11-12).
 */
export function rotuloDelEstadoDeUnPago(status: string | null | undefined): Rotulo & { tono: TonoDeEstado } {
  switch (status) {
    case 'pending_verification': return { clave: 'por_verificar', rotulo: 'Pago por verificar', tono: 'atender' };
    case 'pending': return { clave: 'pendiente', rotulo: 'Pago sin acreditar', tono: 'espera' };
    case 'processing': return { clave: 'procesando', rotulo: 'Pago en proceso', tono: 'espera' };
    case 'verified':
    case 'approved': return { clave: 'aprobado', rotulo: 'Pago aprobado: falta la garantía', tono: 'atender' };
    case 'held_escrow': return { clave: 'en_garantia', rotulo: 'Plata en garantía', tono: 'marcha' };
    case 'awaiting_confirmation': return { clave: 'esperando_confirmacion', rotulo: 'Esperando la confirmación de las partes', tono: 'marcha' };
    case 'confirmed_for_payout': return { clave: 'listo_para_pagar', rotulo: 'Confirmado: listo para pagar al trabajador', tono: 'atender' };
    case 'completed': return { clave: 'completado', rotulo: 'Pago completado', tono: 'fin' };
    case 'disputed': return { clave: 'en_disputa', rotulo: 'Pago en disputa', tono: 'atender' };
    case 'refunded': return { clave: 'devuelto', rotulo: 'Pago devuelto', tono: 'cancelada' };
    case 'rejected': return { clave: 'rechazado', rotulo: 'Pago rechazado', tono: 'cancelada' };
    case 'failed': return { clave: 'fallido', rotulo: 'Pago fallido', tono: 'cancelada' };
    case 'cancelled': return { clave: 'cancelado', rotulo: 'Pago cancelado', tono: 'cancelada' };
    default: return { clave: 'desconocido', rotulo: status ? `Pago: ${status}` : 'Pago sin estado', tono: 'espera' };
  }
}
