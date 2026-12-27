import { randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
import { Payment } from '../models/sql/Payment.model.js';
import { Job } from '../models/sql/Job.model.js';
import { Contract } from '../models/sql/Contract.model.js';
import { Notification } from '../models/sql/Notification.model.js';
import { RefundRequest } from '../models/sql/RefundRequest.model.js';
import { acreditarDevolucion } from './quotePayment.js';
import { acreditadoAlSaldoPorElPago } from './controlesDeDinero.js';
import { contratosDeUnPago } from './vinculoDePagos.js';
import { logMoneyEvent } from '../utils/auditLog.js';

/**
 * Reembolso de un pago hecho por TRANSFERENCIA bancaria (regla del dueño, 2026-11-09: «interfaz de reembolso de pagos por transferencia, para administración y para
 * clientes»).
 *
 * Un pago de Mercado Pago se devuelve con «Devolver» (la pasarela lo devuelve al medio de pago). Uno por transferencia entró a la cuenta bancaria de DOAPP: devolverlo es
 * mover plata de DOAPP, así que:
 *  - lo decide y lo ejecuta una persona del equipo (nadie reembolsa un pago propio: lo hace otra persona, salvo el dueño; lo vigila la ruta);
 *  - sale al SALDO del cliente. Spec 009, T17: el destino «banco» (DOAPP transfería a mano y subía el comprobante) quedó reemplazado; lo que vuelve al saldo
 *    se retira con el flujo de retiros. Queda pendiente hasta la fecha de toda devolución al saldo (`devolucionDisponibleDesde`: el fin pactado más los días
 *    de reclamo; decisión del dueño, 2026-12-26, también con transferencias);
 *  - se hace con el pago BLOQUEADO en la base: dos reembolsos simultáneos no devuelven dos veces;
 *  - lo devuelto se cuenta igual que en el resto del sistema: lo que volvió al saldo queda en el libro del cliente con `metadata.pagoOrigenId`
 *    (`acreditadoAlSaldoPorElPago` lo suma); `payments.refunded_amount` guarda lo que salió al banco antes de T17. Restante = monto − refunded_amount −
 *    acreditado al saldo. El pago no se marca `refunded` (la liquidación frenaría el pendiente): queda `metadata.cerradoAlSaldo` (convención de T16);
 *  - queda anotado quién, cuándo, cuánto y por qué.
 *
 * Qué NO se reembolsa por acá: lo que respalda algo en marcha. Si el pago sostiene una publicación activa o un contrato que no terminó, devolverlo deja el trabajo sin
 * plata: primero se cancela (y se liquida con la regla de los términos, 9.1 a 9.3). Esto es para lo excepcional: un pago duplicado, un monto equivocado, algo que no se usó.
 */

/** 'banco' queda en el tipo solo para reconocer el pedido y rechazarlo (410): spec 009, T17. */
export type DestinoDeReembolso = 'saldo' | 'banco';

export const REEMBOLSO_AL_BANCO_REEMPLAZADO = {
  status: 410,
  code: 'REEMBOLSO_AL_BANCO_REEMPLAZADO',
  message: 'Los reembolsos ya no se transfieren al banco del cliente: vuelven a su saldo, y desde ahí el cliente pide el retiro. Reembolsá al saldo.',
} as const;

/** Estados de un pago que significan «la plata ya está en DOAPP» y por eso se puede devolver. */
export const PAGOS_REEMBOLSABLES = ['completed', 'approved', 'verified', 'held_escrow', 'confirmed_for_payout'];
const TIPOS_REEMBOLSABLES = ['job_publication', 'contract_payment', 'escrow_deposit', 'budget_increase'];
export const MINIMO_DEL_MOTIVO_DE_REEMBOLSO = 15;

const r2 = (n: number) => Math.round(n * 100) / 100;
const pesos = (n: number) => `$${Number(n).toLocaleString('es-AR')}`;

export interface Bloqueo {
  code: string;
  message: string;
}

/** ¿Es un pago por transferencia? (Los de Mercado Pago, PayPal y demás pasarelas se devuelven por su pasarela.) */
export function esPagoPorTransferencia(pago: { paymentMethod?: unknown; mercadopagoPaymentId?: unknown; paypalCaptureId?: unknown }): boolean {
  return !pago.mercadopagoPaymentId && !pago.paypalCaptureId && String(pago.paymentMethod ?? '') === 'bank_transfer';
}

/** Cuánto queda de un pago sin devolver: el monto, menos lo que volvió al banco, menos lo que ya se acreditó al saldo del cliente por este pago. */
export async function restanteReembolsable(pago: { id?: unknown; amount?: unknown; refundedAmount?: unknown }): Promise<number> {
  const alSaldo = pago.id ? await acreditadoAlSaldoPorElPago(String(pago.id)) : 0;
  return Math.max(0, r2((Number(pago.amount) || 0) - (Number(pago.refundedAmount) || 0) - alSaldo));
}

/** Por qué NO se puede reembolsar este pago ahora, o null si se puede. */
export async function bloqueoDelReembolso(pago: any): Promise<Bloqueo | null> {
  if (!esPagoPorTransferencia(pago)) {
    return { code: 'REEMBOLSO_NO_ES_TRANSFERENCIA', message: 'Este pago no se hizo por transferencia: se devuelve por su medio de pago (Mercado Pago: botón «Devolver»).' };
  }
  if (!TIPOS_REEMBOLSABLES.includes(String(pago.paymentType))) {
    return { code: 'REEMBOLSO_TIPO_DE_PAGO', message: `Un pago de tipo «${pago.paymentType}» no se reembolsa por acá.` };
  }
  if (!PAGOS_REEMBOLSABLES.includes(String(pago.status))) {
    return { code: 'REEMBOLSO_PAGO_SIN_PLATA', message: `Este pago está «${pago.status}»: todavía no tiene plata en DOAPP (o ya no la tiene), así que no hay nada para devolver.` };
  }
  if (pago.metadata?.cerradoAlSaldo === true || (await restanteReembolsable(pago)) <= 0) {
    return { code: 'REEMBOLSO_YA_DEVUELTO', message: 'Este pago ya se devolvió por completo.' };
  }

  return bloqueoPorAlgoEnMarcha(pago);
}

/** Lo que respalda algo en marcha no se devuelve sin cancelarlo antes. Vale para transferencias y para la pasarela. */
export async function bloqueoPorAlgoEnMarcha(pago: any): Promise<Bloqueo | null> {
  if (pago.contractId) {
    const contrato: any = await Contract.findByPk(pago.contractId, { attributes: ['id', 'status'] });
    if (contrato && !['cancelled', 'rejected'].includes(String(contrato.status))) {
      return { code: 'REEMBOLSO_CONTRATO_VIGENTE', message: 'Este pago respalda un contrato que sigue vigente. Cancelá el contrato primero: así se liquida con la regla de los términos (9.2 y 9.3).' };
    }
  }
  // Los trabajos que este pago respalda: el que el pago dice (`job_id`) y el que lo tiene como pago de su publicación (`publication_payment_id`). Se miran los dos porque
  // `job_id` se completa por el modelo y un pago anterior a eso, o uno que se vinculó por otra vía, puede no tenerlo.
  const trabajos: any[] = await Job.findAll({
    where: { [Op.or]: [{ publicationPaymentId: pago.id }, ...(pago.jobId ? [{ id: pago.jobId }] : [])] } as any,
    attributes: ['id', 'status', 'publicationPaymentId'],
  });
  for (const trabajo of trabajos) {
    if (String(trabajo.publicationPaymentId) === String(pago.id) && String(trabajo.status) !== 'cancelled') {
      return { code: 'REEMBOLSO_PUBLICACION_ACTIVA', message: 'Este pago sostiene una publicación que sigue activa. Cancelá la publicación primero: así se liquida con la regla de los términos (9.1).' };
    }
    const vigentes = await Contract.count({ where: { jobId: trabajo.id, status: { [Op.notIn]: ['cancelled', 'rejected'] } } as any });
    if (vigentes > 0) {
      return { code: 'REEMBOLSO_CONTRATO_VIGENTE', message: 'Hay un contrato vigente respaldado por este pago. Cancelalo primero.' };
    }
  }
  return null;
}

/**
 * El botón «Devolver» (la plata vuelve por Mercado Pago): a qué queda atada la devolución, o por qué no se puede. La usan la ruta y la ventana,
 * que lo dice antes de que se suba el comprobante.
 *  - Un pago con contrato propio: ese contrato.
 *  - Un pago sin contrato propio (el de una publicación): solo si no hay nadie elegido y no sostiene una publicación activa (quedaría abierta sin
 *    plata). Si hubo UN contrato, cancelado, queda atada a ese; si nunca hubo, a la publicación y al pago (`contratoId: null`).
 *  - De cada contrato o pago sale UNA sola devolución desde la app.
 */
export async function comoSeDevuelvePorMercadoPago(pago: any): Promise<{ bloqueo: Bloqueo | null; contratoId: string | null }> {
  let contratoId: string | null = pago.contractId ? String(pago.contractId) : null;
  if (!contratoId) {
    if (!TIPOS_REEMBOLSABLES.includes(String(pago.paymentType))) {
      return { bloqueo: { code: 'REEMBOLSO_TIPO_DE_PAGO', message: `Un pago de tipo «${pago.paymentType}» no se devuelve por acá.` }, contratoId };
    }
    const enMarcha = await bloqueoPorAlgoEnMarcha(pago);
    if (enMarcha) return { bloqueo: enMarcha, contratoId };
    const contratos = await contratosDeUnPago(pago);
    if (contratos.length === 1) contratoId = contratos[0].contratoId;
  }

  const { PaymentAction } = await import('../models/sql/PaymentAction.model.js');
  const { UNA_SOLA_DEVOLUCION } = await import('./paymentActions.js');
  const previa: any = await PaymentAction.findOne({
    where: { ...(contratoId ? { contractId: contratoId } : { contractId: null, paymentId: pago.id }), status: { [Op.ne]: 'FAILED' } } as any,
    order: [['createdAt', 'ASC']],
  });
  if (previa) {
    if (previa.actionType === 'PAYOUT') {
      return { bloqueo: { code: 'CONTRATO_YA_PAGADO', message: 'A este contrato ya se le pagó (o se le está pagando) al trabajador: no se puede además devolver.' }, contratoId };
    }
    if (previa.status !== 'SUCCEEDED') {
      return { bloqueo: { code: 'DEVOLUCION_SIN_RESPUESTA', message: `Hay una devolución de ${pesos(Number(previa.amount))} sin respuesta todavía. Mirá en Mercado Pago si salió antes de intentar otra cosa.` }, contratoId };
    }
    // La que salió y no llegó a anotarse en este pago se puede completar: es la misma y no se le vuelve a pedir a Mercado Pago.
    // Spec 009, T16: una devolución al saldo no cambia `refundedAmount`; la que ya está en las devoluciones anotadas del pago (con el id de la acción) está anotada.
    const anotada = (Array.isArray(pago.metadata?.devoluciones) ? pago.metadata.devoluciones : []).some((d: any) => String(d?.id) === String(previa.id));
    const sinAnotar = String(previa.paymentId) === String(pago.id) && !anotada && (Number(pago.refundedAmount) || 0) + 0.005 < Number(previa.amount);
    if (!sinAnotar) return { bloqueo: { code: 'YA_HAY_UNA_DEVOLUCION', message: UNA_SOLA_DEVOLUCION(Number(previa.amount)) }, contratoId };
  }
  return { bloqueo: null, contratoId };
}

export interface EstadoDeReembolsoParaElCliente {
  puede: boolean;
  motivoNo: string | null;
  restante: number;
  solicitud: { id: string; status: string; createdAt: string; resolutionNote: string | null; destination: string | null } | null;
}

/** Lo que la pantalla del cliente necesita para ofrecer (o no) «Pedir reembolso» en un pago. Solo para pagos por transferencia. */
export async function estadoDeReembolsoParaElCliente(pago: any, solicitudes: any[]): Promise<EstadoDeReembolsoParaElCliente> {
  const delPago = solicitudes.filter((s) => String(s.paymentId) === String(pago.id)).sort((x, y) => new Date(y.createdAt).getTime() - new Date(x.createdAt).getTime());
  const ultima = delPago[0] ?? null;
  const solicitud = ultima
    ? { id: String(ultima.id), status: String(ultima.status), createdAt: new Date(ultima.createdAt).toISOString(), resolutionNote: ultima.resolutionNote ?? null, destination: ultima.destination ?? null }
    : null;
  const restante = await restanteReembolsable(pago);
  if (ultima?.status === 'pending') return { puede: false, motivoNo: 'Ya pediste el reembolso: lo está revisando el equipo.', restante, solicitud };
  const bloqueo = await bloqueoDelReembolso(pago);
  return { puede: !bloqueo, motivoNo: bloqueo?.message ?? null, restante, solicitud };
}

export type ResultadoDelReembolso =
  | { ok: true; pagoId: string; monto: number; destino: DestinoDeReembolso; completo: boolean; restante: number }
  | { ok: false; status: number; code: string; message: string };

export interface ArgumentosDelReembolso {
  pagoId: string;
  /** Vacío = todo lo que queda. */
  monto?: number | null;
  /** Vacío = al saldo. 'banco' se rechaza (410). */
  destino?: DestinoDeReembolso | null;
  motivo: string;
  quien: string;
  /** El dueño reembolsa un pago del que es parte: se permite, pero queda anotado (como en las aprobaciones). */
  aprobacionPropiaDelDueno?: boolean;
}

const falla = (status: number, code: string, message: string): ResultadoDelReembolso => ({ ok: false, status, code, message });

/**
 * Los mismos controles que cualquier otra salida de dinero del equipo: arriba de `DEVOLUCION_QUE_PIDE_DUENO_ARS` lo hace el dueño, desde `MONTO_DOBLE_CONFIRMACION_ARS`
 * pide contraseña y 2FA, y el tope diario del rol. Devuelve null si puede seguir, o la respuesta HTTP que hay que dar.
 */
export async function controlesDelEquipoParaReembolsar(a: { adminId: string; rol: string; importe: number; passwordVerified: boolean }): Promise<{ status: number; body: Record<string, unknown> } | null> {
  const { DEVOLUCION_QUE_PIDE_DUENO_ARS } = await import('../../shared/constants/topesDeDinero.js');
  const { verificarTopeDiario, requiereDobleConfirmacion, MONTO_DOBLE_CONFIRMACION_ARS } = await import('./paymentSafeguards.js');
  if (a.importe > DEVOLUCION_QUE_PIDE_DUENO_ARS && a.rol !== 'owner') {
    return { status: 403, body: { success: false, code: 'REEMBOLSO_PIDE_AL_DUENO', message: `Un reembolso de más de ${pesos(DEVOLUCION_QUE_PIDE_DUENO_ARS)} lo hace el dueño. Pasale el caso.` } };
  }
  if (requiereDobleConfirmacion(a.importe) && !a.passwordVerified) {
    return {
      status: 403,
      body: { success: false, requiereVerificacion: true, monto: a.importe, message: `Los reembolsos de ${pesos(MONTO_DOBLE_CONFIRMACION_ARS)} o más piden confirmar tu contraseña y tu código de 2FA.` },
    };
  }
  const tope = await verificarTopeDiario(a.adminId, a.rol, a.importe, 'devolucion');
  if (!tope.permitido) return { status: 403, body: { success: false, message: tope.motivo, topeDiario: tope.detalle } };
  return null;
}

/** Ejecuta el reembolso. NO decide permisos (la ruta ya exigió un rol y que quien reembolsa no sea parte del pago). */
export async function reembolsarPagoPorTransferencia(a: ArgumentosDelReembolso): Promise<ResultadoDelReembolso> {
  const motivo = String(a.motivo ?? '').trim().replace(/\s+/g, ' ');
  if (motivo.length < MINIMO_DEL_MOTIVO_DE_REEMBOLSO) {
    return falla(400, 'REEMBOLSO_SIN_MOTIVO', `Escribí el motivo del reembolso (al menos ${MINIMO_DEL_MOTIVO_DE_REEMBOLSO} caracteres).`);
  }
  const destino = a.destino ?? 'saldo';
  if (destino === 'banco') return falla(REEMBOLSO_AL_BANCO_REEMPLAZADO.status, REEMBOLSO_AL_BANCO_REEMPLAZADO.code, REEMBOLSO_AL_BANCO_REEMPLAZADO.message);
  if (destino !== 'saldo') return falla(400, 'REEMBOLSO_DESTINO', 'Un reembolso solo puede ir al saldo del cliente.');

  const { sequelize } = await import('../config/database.js');
  let hecho!: { pago: any; monto: number; completo: boolean; restante: number; disponibleDesde: string | undefined };
  let anotarRechazo: (() => Promise<void>) | undefined;

  const error = await sequelize.transaction(async (t): Promise<ResultadoDelReembolso | null> => {
    // El pago queda bloqueado hasta el final: un segundo reembolso del mismo pago espera, lee el restante ya descontado y se frena solo.
    const pago: any = await Payment.findByPk(a.pagoId, { lock: t.LOCK.UPDATE, transaction: t });
    if (!pago) return falla(404, 'REEMBOLSO_PAGO_NO_ENCONTRADO', 'No existe ese pago.');

    const bloqueo = await bloqueoDelReembolso(pago);
    if (bloqueo) return falla(409, bloqueo.code, bloqueo.message);

    const restante = await restanteReembolsable(pago);
    const monto = a.monto === undefined || a.monto === null ? restante : r2(Number(a.monto));
    if (!Number.isFinite(monto) || monto <= 0) return falla(400, 'REEMBOLSO_MONTO', 'El monto a devolver tiene que ser mayor que cero.');
    if (monto > restante + 0.005) return falla(400, 'REEMBOLSO_MONTO', `No se puede devolver más de lo que queda del pago (${pesos(restante)}).`);
    const completo = monto + 0.005 >= restante;

    // El tope diario de quien devuelve, en la misma operación (si esta se deshace, la anotación también). Cada devolución parcial es una operación
    // distinta; que no salga dos veces lo cuida el pago bloqueado.
    const { anotarEgresoDelEquipo } = await import('./paymentSafeguards.js');
    const cupo = await anotarEgresoDelEquipo(t, { adminId: a.quien, monto, tipo: 'devolucion', origen: 'reembolso_transferencia', referencia: `${pago.id}:${randomUUID()}` });
    if (!cupo.permitido) {
      anotarRechazo = cupo.anotarRechazo;
      return falla(403, 'CAP_EXCEEDED', cupo.motivo || 'Supera tu tope diario.');
    }

    // La misma fecha que cualquier devolución al saldo: el fin pactado del contrato (o, sin contrato, del trabajo) más los días de reclamo. Una
    // transferencia no espera ninguna liberación de la pasarela. Sin trabajo ni contrato (un pago suelto) no hay fin que esperar.
    const { devolucionDisponibleDesde } = await import('./liberacionDeSaldo.js');
    const contrato: any = pago.contractId ? await Contract.findByPk(String(pago.contractId), { attributes: ['id', 'jobId', 'status', 'endDate', 'clientConfirmedAt', 'updatedAt'], transaction: t }) : null;
    const trabajo: any = !contrato && pago.jobId ? await Job.findByPk(String(pago.jobId), { attributes: ['id', 'endDate'], transaction: t }) : null;
    const disponibleDesde = devolucionDisponibleDesde({ contrato, trabajo, pago });
    await acreditarDevolucion(String(pago.payerId), monto, `Reembolso del pago ${String(pago.id).slice(0, 8)}: ${motivo}`, {
      relatedModel: 'Payment',
      relatedId: String(pago.id),
      metadata: {
        pagoOrigenId: String(pago.id), origen: 'reembolso_por_transferencia', motivo,
        ...(contrato ? { contractId: String(contrato.id) } : {}),
        ...(pago.jobId ? { jobId: String(pago.jobId) } : {}),
        ...(disponibleDesde ? { disponibleDesde } : {}),
      },
    });
    if (completo) {
      pago.metadata = { ...(pago.metadata || {}), cerradoAlSaldo: true };
      pago.changed('metadata', true);
    }
    pago.refundReason = motivo;
    pago.refundedAt = new Date();
    pago.refundedBy = a.quien;
    await pago.save({ transaction: t });

    hecho = { pago, monto, completo, restante: r2(restante - monto), disponibleDesde };
    return null;
  });
  if (error) {
    await anotarRechazo?.();
    return error;
  }

  const { pago, monto, completo, restante, disponibleDesde } = hecho;
  await logMoneyEvent({
    action: 'REFUND_TRANSFER',
    actor: `admin:${a.quien}`,
    severity: 'high',
    description: `Reembolso de ${pesos(monto)} de un pago por transferencia, al saldo del cliente: ${motivo}`,
    contractId: pago.contractId ? String(pago.contractId) : undefined,
    paymentId: String(pago.id),
    userId: String(pago.payerId),
    monto,
    moneda: String(pago.currency || 'ARS'),
    metadata: { destino: 'saldo', disponibleDesde: disponibleDesde ?? null, completo, restante, motivo, ...(a.aprobacionPropiaDelDueno ? { aprobacionPropiaDelDueno: true } : {}) },
  }).catch(() => undefined);

  await Notification.create({
    recipientId: pago.payerId,
    type: 'info',
    category: 'payment',
    title: 'Te devolvimos tu dinero',
    message:
      disponibleDesde
        ? `Se acreditaron ${pesos(monto)} a tu saldo. Vas a poder usarlos o retirarlos desde el ${new Date(disponibleDesde).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}. Motivo: ${motivo}`
        : `Se acreditaron ${pesos(monto)} a tu saldo, disponibles para usar o retirar. Motivo: ${motivo}`,
    relatedModel: 'Payment',
    relatedId: pago.id,
    sentVia: ['in_app'],
  } as any).catch(() => undefined);

  return { ok: true, pagoId: String(pago.id), monto, destino: 'saldo', completo, restante };
}

// ───────────────────────── Pedidos del cliente ─────────────────────────

export type ResultadoDeUnPedido = { ok: true; pedido: any } | { ok: false; status: number; code: string; message: string };
const fallaP = (status: number, code: string, message: string): ResultadoDeUnPedido => ({ ok: false, status, code, message });

/** El cliente pide que le devuelvan un pago suyo por transferencia. Solo hay un pedido pendiente por pago. */
export async function crearPedidoDeReembolso(a: { pagoId: string; userId: string; monto?: number | null; motivo: string }): Promise<ResultadoDeUnPedido> {
  const motivo = String(a.motivo ?? '').trim().replace(/\s+/g, ' ');
  if (motivo.length < MINIMO_DEL_MOTIVO_DE_REEMBOLSO) {
    return fallaP(400, 'REEMBOLSO_SIN_MOTIVO', `Contanos por qué pedís el reembolso (al menos ${MINIMO_DEL_MOTIVO_DE_REEMBOLSO} caracteres).`);
  }
  const pago: any = await Payment.findByPk(a.pagoId);
  // Un pago ajeno se responde igual que uno que no existe: no se revela que existe.
  if (!pago || String(pago.payerId) !== String(a.userId)) return fallaP(404, 'REEMBOLSO_PAGO_NO_ENCONTRADO', 'No encontramos ese pago.');
  const bloqueo = await bloqueoDelReembolso(pago);
  if (bloqueo) return fallaP(409, bloqueo.code, bloqueo.message);

  const restante = await restanteReembolsable(pago);
  const monto = a.monto === undefined || a.monto === null ? null : r2(Number(a.monto));
  if (monto !== null && (!Number.isFinite(monto) || monto <= 0 || monto > restante + 0.005)) {
    return fallaP(400, 'REEMBOLSO_MONTO', `El monto tiene que ser mayor que cero y no más de ${pesos(restante)}.`);
  }
  if (await RefundRequest.count({ where: { paymentId: pago.id, status: 'pending' } as any })) {
    return fallaP(409, 'REEMBOLSO_PEDIDO_REPETIDO', 'Ya hay un pedido de reembolso pendiente para este pago.');
  }
  try {
    const pedido = await RefundRequest.create({ paymentId: pago.id, requestedBy: a.userId, amount: monto, reason: motivo, status: 'pending' } as any);
    return { ok: true, pedido };
  } catch (e: any) {
    // El índice único parcial (un pendiente por pago) es la última defensa contra dos pedidos juntos.
    if (e?.name === 'SequelizeUniqueConstraintError' || e?.parent?.code === '23505') {
      return fallaP(409, 'REEMBOLSO_PEDIDO_REPETIDO', 'Ya hay un pedido de reembolso pendiente para este pago.');
    }
    throw e;
  }
}

/** El cliente retira su pedido mientras nadie lo resolvió. */
export async function cancelarPedidoDeReembolso(a: { id: string; userId: string }): Promise<ResultadoDeUnPedido> {
  const [n] = await RefundRequest.update(
    { status: 'cancelled', resolvedAt: new Date() } as any,
    { where: { id: a.id, requestedBy: a.userId, status: 'pending' } as any },
  );
  if (n === 0) return fallaP(409, 'REEMBOLSO_PEDIDO_NO_PENDIENTE', 'Ese pedido ya no está pendiente.');
  return { ok: true, pedido: await RefundRequest.findByPk(a.id) };
}

/** Una persona del equipo aprueba el pedido: se reclama primero (nadie más lo resuelve) y recién después se mueve la plata; si falla, vuelve a quedar pendiente. */
export async function aprobarPedidoDeReembolso(a: {
  id: string;
  quien: string;
  destino?: DestinoDeReembolso | null;
  monto?: number | null;
  nota?: string | null;
  aprobacionPropiaDelDueno?: boolean;
}): Promise<{ ok: true; reembolso: Extract<ResultadoDelReembolso, { ok: true }>; pedido: any } | { ok: false; status: number; code: string; message: string }> {
  const pedido: any = await RefundRequest.findByPk(a.id);
  if (!pedido) return { ok: false, status: 404, code: 'REEMBOLSO_PEDIDO_NO_ENCONTRADO', message: 'No existe ese pedido.' };
  // Spec 009, T17: antes de tocar el pedido, así sigue pendiente.
  if ((a.destino ?? 'saldo') === 'banco') return { ok: false, ...REEMBOLSO_AL_BANCO_REEMPLAZADO };
  const nota = String(a.nota ?? '').trim();
  const [n] = await RefundRequest.update({ status: 'approved' } as any, { where: { id: a.id, status: 'pending' } as any });
  if (n === 0) return { ok: false, status: 409, code: 'REEMBOLSO_PEDIDO_NO_PENDIENTE', message: 'Ese pedido ya lo resolvió otra persona (o lo retiró el cliente). Actualizá la pantalla.' };

  const volverAPendiente = () => RefundRequest.update({ status: 'pending' } as any, { where: { id: a.id, status: 'approved' } as any }).catch(() => undefined);
  const r = await reembolsarPagoPorTransferencia({
    pagoId: String(pedido.paymentId),
    monto: a.monto ?? (pedido.amount === null || pedido.amount === undefined ? null : Number(pedido.amount)),
    destino: 'saldo',
    motivo: `Pedido del cliente: ${String(pedido.reason)}${nota ? ` — Respuesta: ${nota}` : ''}`.slice(0, 900),
    quien: a.quien,
    aprobacionPropiaDelDueno: a.aprobacionPropiaDelDueno,
  }).catch(async (e) => {
    await volverAPendiente();
    throw e;
  });
  if (r.ok === false) {
    await volverAPendiente();
    return { ok: false, status: r.status, code: r.code, message: r.message };
  }
  await RefundRequest.update(
    { destination: 'saldo', resolvedAmount: r.monto, resolvedBy: a.quien, resolvedAt: new Date(), resolutionNote: nota || null } as any,
    { where: { id: a.id } as any },
  );
  return { ok: true, reembolso: r, pedido: await RefundRequest.findByPk(a.id) };
}

/** Una persona del equipo rechaza el pedido, con el motivo que va a leer el cliente. */
export async function rechazarPedidoDeReembolso(a: { id: string; quien: string; nota: string }): Promise<ResultadoDeUnPedido> {
  const nota = String(a.nota ?? '').trim().replace(/\s+/g, ' ');
  if (nota.length < MINIMO_DEL_MOTIVO_DE_REEMBOLSO) {
    return fallaP(400, 'REEMBOLSO_SIN_MOTIVO', `Escribí por qué se rechaza (al menos ${MINIMO_DEL_MOTIVO_DE_REEMBOLSO} caracteres): lo lee el cliente.`);
  }
  const pedido: any = await RefundRequest.findByPk(a.id);
  if (!pedido) return fallaP(404, 'REEMBOLSO_PEDIDO_NO_ENCONTRADO', 'No existe ese pedido.');
  const [n] = await RefundRequest.update(
    { status: 'rejected', resolvedBy: a.quien, resolvedAt: new Date(), resolutionNote: nota } as any,
    { where: { id: a.id, status: 'pending' } as any },
  );
  if (n === 0) return fallaP(409, 'REEMBOLSO_PEDIDO_NO_PENDIENTE', 'Ese pedido ya lo resolvió otra persona (o lo retiró el cliente). Actualizá la pantalla.');
  await logMoneyEvent({
    action: 'REFUND_TRANSFER_REJECTED',
    actor: `admin:${a.quien}`,
    severity: 'medium',
    description: `Se rechazó el pedido de reembolso: ${nota}`,
    paymentId: String(pedido.paymentId),
    userId: String(pedido.requestedBy),
    metadata: { pedidoId: String(pedido.id), nota },
  }).catch(() => undefined);
  await Notification.create({
    recipientId: pedido.requestedBy,
    type: 'info',
    category: 'payment',
    title: 'Tu pedido de reembolso no se aprobó',
    message: `${nota} Si tenés dudas, escribinos desde el Centro de Ayuda.`,
    relatedModel: 'Payment',
    relatedId: pedido.paymentId,
    sentVia: ['in_app'],
  } as any).catch(() => undefined);
  return { ok: true, pedido: await RefundRequest.findByPk(a.id) };
}

/** Los pedidos de un cliente sobre un conjunto de pagos (para mostrarle el estado en cada pago). */
export async function pedidosDeReembolsoDe(userId: string, idsDePagos: string[]): Promise<any[]> {
  if (idsDePagos.length === 0) return [];
  return RefundRequest.findAll({ where: { requestedBy: userId, paymentId: { [Op.in]: idsDePagos } } as any, order: [['createdAt', 'DESC']] });
}
