import { Payment } from '../models/sql/Payment.model.js';
import { ACCION_PEDIDO_DE_COMPROBANTE } from '../../shared/chat/pedidoDeArchivo.js';
import { pagoAdmiteComprobante } from '../../shared/pagos/transferencia.js';

/**
 * El pedido de un comprobante por el chat (pedido del dueño, 2026-12-05): el equipo le pide a quien pagó que vuelva a subir el comprobante y el MENSAJE lleva un cuadro para
 * adjuntarlo ahí mismo. Ese cuadro lo agrega el servidor (`metadata.action`), nunca el cliente, y solo si:
 *  - quien escribe es del equipo (con su pase de panel: `protect` tapa el rol sin él);
 *  - el pago existe, lo hizo la otra persona de la conversación y todavía admite un comprobante (estado de AHORA).
 * Si algo de eso no se cumple se responde con el motivo y NO se manda el mensaje: un cuadro que después no puede subir nada confunde más que ayuda.
 */
const ROLES_QUE_PUEDEN_PEDIRLO = ['owner', 'super_admin', 'admin', 'support'];

/** Un solo tipo (el proyecto no usa `strictNullChecks`, así que una unión por `ok` no se estrecha): con `ok: true` viene `metadata`; con `ok: false`, el motivo. */
export interface ResultadoDelPedido {
  ok: boolean;
  metadata?: { action: string; paymentId: string };
  status: number;
  code: string;
  message: string;
}

const SI = (metadata: { action: string; paymentId: string }): ResultadoDelPedido => ({ ok: true, metadata, status: 200, code: '', message: '' });
const NO = (status: number, code: string, message: string): ResultadoDelPedido => ({ ok: false, status, code, message });

export async function validarPedidoDeComprobante(a: {
  paymentId: unknown;
  /** El usuario que escribe, tal como lo deja `protect`. */
  remitente: { id?: string; adminRole?: string | null };
  /** Quiénes están en la conversación. */
  participantes: string[];
}): Promise<ResultadoDelPedido> {
  if (!a.remitente.adminRole || !ROLES_QUE_PUEDEN_PEDIRLO.includes(String(a.remitente.adminRole))) {
    return NO(403, 'SOLO_EL_EQUIPO', 'Solo el equipo de DOAPP puede pedir un comprobante por el chat.');
  }
  const id = String(a.paymentId ?? '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NO(400, 'PAGO_INVALIDO', 'El id del pago no es válido.');
  }
  const pago: any = await Payment.findByPk(id, { attributes: ['id', 'payerId', 'paymentMethod', 'status'] });
  if (!pago) return NO(404, 'PAGO_NO_ENCONTRADO', 'No existe ese pago.');
  // Quien pagó tiene que ser la OTRA persona de la conversación: si el pago es de quien escribe, o de alguien que no está en el chat, el cuadro le llegaría a quien no lo puede resolver.
  const esDeQuienEscribe = !!a.remitente.id && String(pago.payerId) === String(a.remitente.id);
  if (esDeQuienEscribe || !a.participantes.map(String).includes(String(pago.payerId))) {
    return NO(409, 'NO_ES_QUIEN_PAGO', 'Ese pago no lo hizo la persona de este chat: abrí el chat con quien pagó para pedirle el comprobante.');
  }
  if (!pagoAdmiteComprobante(pago.paymentMethod, pago.status)) {
    return NO(409, 'PAGO_SIN_COMPROBANTE_PENDIENTE', `Ese pago está en «${pago.status}» y ya no admite un comprobante nuevo (solo se pide en pagos por transferencia o Binance que siguen sin aprobar).`);
  }
  return SI({ action: ACCION_PEDIDO_DE_COMPROBANTE, paymentId: String(pago.id) });
}
