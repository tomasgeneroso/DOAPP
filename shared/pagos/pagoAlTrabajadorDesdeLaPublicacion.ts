/**
 * Qué ofrecer, en el expediente de una publicación, para el pago al trabajador de cada contrato
 * (pedido del dueño, 2026-12-05: «Poder pagar al trabajador desde publicaciones en panel admin»).
 *
 * Hasta acá el pago al trabajador se hacía sólo desde «Pagos» y desde la publicación no había cómo llegar al
 * pago de ESE trabajador: con varios contratos en un trabajo había que buscarlo a mano en la lista.
 *
 * Lo que decide esta función es SÓLO qué mostrar y a qué sub-pestaña llevar. NO decide si se le puede pagar:
 * eso lo resuelve el servidor y queda en un solo lugar (routes/admin/pendingPayments.ts y
 * services/pagosAlTrabajador.ts), donde sin el pago del cliente confirmado no se le paga al trabajador y la
 * salida de emergencia es sólo de owner y super_admin, con justificación y asiento de severidad alta.
 *
 * Los dos casos que sí se cortan acá son los que no admiten duda y que el servidor también rechaza: un
 * contrato cancelado o rechazado no tiene nada que pagarse, y uno cuya plata se devolvió tampoco. El resto
 * va al panel, que es el que sabe.
 */

/** Los estados de pago de un contrato (Contract.model.ts: PaymentStatus). */
export type EstadoDePagoDelContrato = 'pending' | 'held' | 'released' | 'refunded' | 'completed' | 'escrow' | 'pending_payout';

export type QueHacerConElPagoAlTrabajador =
  /** Se puede ir a pagarle: lleva a «Pendiente», que es donde el panel arma la lista de los que faltan pagar. */
  | { tipo: 'pagar'; sub: 'pending'; rotulo: string }
  /** Ya se le pagó: lleva a «Pagados», porque en «Pendiente» no aparecería. */
  | { tipo: 'ver'; sub: 'paid'; rotulo: string }
  /** No hay nada que pagar, y el motivo se muestra en lugar del enlace. */
  | { tipo: 'nada'; motivo: string };

export function queHacerConElPagoAlTrabajador(contrato: { estado: string; pago: string }): QueHacerConElPagoAlTrabajador {
  const estado = String(contrato.estado || '');
  const pago = String(contrato.pago || '');

  if (estado === 'cancelled') return { tipo: 'nada', motivo: 'No se le paga: contrato cancelado' };
  if (estado === 'rejected') return { tipo: 'nada', motivo: 'No se le paga: contrato rechazado' };
  if (pago === 'refunded') return { tipo: 'nada', motivo: 'No se le paga: la plata se devolvió' };
  if (pago === 'completed') return { tipo: 'ver', sub: 'paid', rotulo: 'Ver el pago al trabajador' };
  return { tipo: 'pagar', sub: 'pending', rotulo: 'Pagar al trabajador' };
}

/** La dirección del panel de pagos puesta en ese contrato, en la sub-pestaña donde sí aparece. */
export function enlaceAlPagoAlTrabajador(contratoId: string, sub: 'pending' | 'paid'): string {
  return `/admin/pending-payments?tab=workers&sub=${sub}&search=${encodeURIComponent(contratoId)}`;
}
