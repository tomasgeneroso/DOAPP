import { Payment } from '../models/sql/Payment.model.js';
import { Job } from '../models/sql/Job.model.js';
import { User } from '../models/sql/User.model.js';
import { Contract } from '../models/sql/Contract.model.js';
import { armarDetalleDelPago, type DetalleDelPago } from '../../shared/pagos/detalleDelPago.js';
import { pagoAdmiteComprobante } from '../../shared/pagos/transferencia.js';
import { cambioDeMontoDelPago } from '../../shared/pagos/cambioDeMonto.js';
import { plazosDelContrato } from './liberacionDeSaldo.js';
import { detalleDelPagoDeLaPublicacion } from './detalleDelPagoDeLaPublicacion.js';

const ES_EQUIPO = ['admin', 'super_admin', 'owner', 'support'];

/**
 * El detalle de un pago para «Mis pagos» (pedido del dueño, 2026-12-23). Lo ven quien pagó, quien recibió y el equipo; a cualquier otro le
 * responde null (la ruta dice 404, así no confirma que el pago existe). Solo devuelve lo que se muestra: sin correos ni datos internos.
 */
export async function detalleDelPago(paymentId: string, quien: { id: string; role?: string | null; adminRole?: string | null }): Promise<DetalleDelPago | null> {
  const pago: any = await Payment.findByPk(paymentId);
  if (!pago) return null;
  const esParte = [pago.payerId, pago.recipientId].filter(Boolean).map(String).includes(String(quien.id));
  const esEquipo = ES_EQUIPO.includes(String(quien.role ?? '')) || !!quien.adminRole;
  if (!esParte && !esEquipo) return null;

  const contrato: any = pago.contractId
    ? await Contract.findByPk(pago.contractId, { attributes: ['id', 'jobId', 'status', 'paymentStatus', 'startDate', 'endDate', 'clientConfirmedAt'] })
    : null;
  const jobId = contrato?.jobId ?? pago.metadata?.jobId ?? null;
  const trabajo: any =
    (await Job.findOne({ where: { publicationPaymentId: pago.id } as any })) ?? (jobId ? await Job.findByPk(jobId) : null);

  const ids = [pago.payerId, pago.recipientId].filter(Boolean).map(String);
  const personas: any[] = ids.length ? await User.findAll({ where: { id: ids } as any, attributes: ['id', 'name'] }) : [];
  const nombreDe = (id: unknown) => (id ? personas.find((u) => String(u.id) === String(id))?.name ?? null : null);

  // El pago de una publicación trae sus «Detalles del pago» (historia incluida), los mismos de la ficha del trabajo.
  const publicacion =
    pago.paymentType === 'job_publication' && trabajo && String(trabajo.publicationPaymentId) === String(pago.id)
      ? (await detalleDelPagoDeLaPublicacion(trabajo, { verNombres: esEquipo })).detalle
      : null;

  return armarDetalleDelPago({
    usuarioId: String(quien.id),
    pago: {
      id: String(pago.id),
      status: String(pago.status),
      paymentType: pago.paymentType,
      amount: pago.amount,
      currency: pago.currency,
      platformFee: pago.platformFee,
      paymentMethod: pago.paymentMethod,
      mercadopagoPaymentId: pago.mercadopagoPaymentId,
      mercadopagoVerifiedAt: pago.mercadopagoVerifiedAt,
      approvedAt: pago.approvedAt,
      paymentTypeId: pago.paymentTypeId,
      cardBrand: pago.cardBrand,
      cardLastFourDigits: pago.cardLastFourDigits,
      createdAt: pago.createdAt,
      payerId: pago.payerId ? String(pago.payerId) : null,
      recipientId: pago.recipientId ? String(pago.recipientId) : null,
      description: pago.description,
    },
    pagador: nombreDe(pago.payerId),
    receptor: nombreDe(pago.recipientId),
    trabajo: trabajo ? { id: String(trabajo.id), title: trabajo.title } : null,
    contrato: contrato ? { id: String(contrato.id) } : null,
    publicacion,
    cambioDeMonto: cambioDeMontoDelPago(pago, contrato ? null : trabajo),
    // Lo que sigue con la plata del contrato, con fechas (dueño, 2026-12-24). Solo en pagos de contrato que están en DOAPP. Spec 009, T25: también
    // con el pago cerrado (`completed`: el cobro ya entró al saldo), que es cuando importa desde cuándo se puede retirar; y a quien trabaja, en
    // segunda persona («tu saldo»).
    plazos: contrato && ['held_escrow', 'confirmed_for_payout', 'verified', 'pending_verification', 'completed'].includes(String(pago.status))
      ? await plazosDelContrato(contrato, pago, { paraElTrabajador: !!pago.recipientId && String(pago.recipientId) === String(quien.id) })
      : null,
    puedeSubirComprobante: String(pago.payerId) === String(quien.id) && pagoAdmiteComprobante(pago.paymentMethod, pago.status),
  });
}
