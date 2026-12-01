import { Transaction } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Contract } from '../models/sql/Contract.model.js';
import {
  PaymentAction,
  PaymentActionType,
  TERMINAL_ACTION_TYPES,
} from '../models/sql/PaymentAction.model.js';

/**
 * Ejecucion segura de movimientos de dinero irreversibles.
 *
 * El problema que resuelve: hoy no hay ni una transaccion ni un lock en todo el
 * flujo de plata de la app. Dos procesos que corren a la vez -- el cron de
 * vencimiento y un admin apretando "marcar pagado", un webhook que Mercado Pago
 * reintenta, dos clicks -- pueden pagarle al trabajador y devolverle al cliente
 * el mismo dinero, y ninguna de las dos operaciones se puede deshacer.
 *
 * La secuencia es deliberada:
 *
 *   1. BEGIN + SELECT ... FOR UPDATE sobre el contrato
 *   2. verificar el estado
 *   3. reservar la accion en payment_actions  <- el indice unico decide quien gana
 *   4. COMMIT                                 <- se suelta el lock
 *   5. recien ahora, llamar al proveedor      <- afuera de la transaccion
 *   6. registrar el resultado
 *
 * El paso 4 antes del 5 no es un detalle: mantener una transaccion abierta
 * mientras se espera a un servicio externo hace que un timeout de Mercado Pago
 * se convierta en filas bloqueadas y conexiones agotadas para todos los demas.
 *
 * A cambio, entre el 4 y el 6 existe una ventana donde la accion quedo
 * reservada sin resultado conocido. Eso es correcto y es el punto: el registro
 * en la base es lo que impide que otro proceso arranque una operacion distinta
 * mientras esta esta en el aire.
 */

export interface FinancialActionRequest {
  /** El contrato al que queda atado. `null` solo para devolver un pago que nunca tuvo contrato (entonces `paymentId` es obligatorio). */
  contractId: string | null;
  actionType: PaymentActionType;
  provider: string;
  amount: number;
  currency?: string;
  paymentId?: string;
  externalReference?: string;
  executedById?: string | null;
  /**
   * El monto y el destino ya los aceptaron las dos partes de un reclamo (eso solo lo marca una acción de una de ellas): quien lo ejecuta no
   * decide nada. Suma en su cuenta del día pero no se frena por su tope (soporte, que tiene tope cero, ejecuta acuerdos).
   */
  acordadoPorLasPartes?: boolean;
  requestPayload?: any;
  /**
   * Clave estable de la operacion. Un reintento de la MISMA operacion debe
   * traer la misma clave; una operacion distinta, una distinta. Si no se pasa
   * se deriva del contrato y el tipo, que es estable por definicion.
   */
  idempotencyKey?: string;
}

export interface FinancialActionResult {
  ok: boolean;
  action?: PaymentAction;
  /** Codigo estable para que el llamador decida, en vez de leer el mensaje. */
  reason?:
    | 'CONTRACT_NOT_FOUND'
    | 'ALREADY_SETTLED'
    | 'IN_FLIGHT'
    | 'STATE_NOT_ALLOWED'
    | 'PROVIDER_FAILED'
    /** No entra en el tope diario de quien lo ejecuta: no se reservó nada ni se llamó a nadie. */
    | 'CAP_EXCEEDED';
  message?: string;
  /** Con CAP_EXCEEDED: la cuenta del día, para mostrarla. */
  detalle?: Record<string, any>;
  /** `ok` sin haber llamado a nadie: esta misma operación ya se había hecho. Quien la anota en otro lado tiene que mirar que no esté anotada. */
  repetida?: boolean;
}

/** Derivada del contrato (o del pago, si no hay contrato) y el tipo: estable entre reintentos sin coordinacion. */
export function defaultIdempotencyKey(contractId: string | null, actionType: PaymentActionType, paymentId?: string | null): string {
  return `${actionType.toLowerCase()}:${contractId ?? `pago:${paymentId}`}`;
}

const esDevolucion = (tipo: PaymentActionType) => tipo !== 'PAYOUT';

/** Lo que se contesta cuando se pide otra devolución sobre lo mismo. */
export const UNA_SOLA_DEVOLUCION = (monto: number) =>
  `Desde la app sale una sola devolución por cada contrato o pago, y ya hubo una de $${monto.toLocaleString('es-AR')}. Si falta devolver algo, hacelo desde el panel de Mercado Pago: DOAPP lo va a marcar como diferencia en la conciliación.`;

/**
 * Reserva la accion. Devuelve la fila creada, o el motivo por el que no se
 * puede: ya hay una operacion terminal viva para ese contrato.
 *
 * Corre entera dentro de la transaccion del llamador, con el contrato tomado.
 */
async function reserve(
  req: FinancialActionRequest,
  tx: Transaction,
): Promise<
  | { action: PaymentAction; alreadyInFlight?: boolean }
  | { reason: FinancialActionResult['reason']; message: string; detalle?: Record<string, any>; anotarRechazo?: () => Promise<void> }
> {
  // El candado va sobre lo que ata la operación: el contrato, o el pago si nunca hubo contrato.
  let contract: Contract | null = null;
  if (req.contractId) {
    contract = await Contract.findByPk(req.contractId, { transaction: tx, lock: tx.LOCK.UPDATE });
    if (!contract) {
      return { reason: 'CONTRACT_NOT_FOUND', message: 'El contrato no existe' };
    }
  } else {
    if (!req.paymentId || !esDevolucion(req.actionType)) {
      return { reason: 'STATE_NOT_ALLOWED', message: 'Sin contrato solo se puede devolver un pago.' };
    }
    const { Payment } = await import('../models/sql/Payment.model.js');
    if (!(await Payment.findByPk(req.paymentId, { transaction: tx, lock: tx.LOCK.UPDATE, attributes: ['id'] }))) {
      return { reason: 'CONTRACT_NOT_FOUND', message: 'El pago no existe' };
    }
  }

  /**
   * Un contrato en disputa o con contracargo no paga.
   *
   * Es la guarda que mas plata salva del archivo. En un contracargo el banco le
   * devuelve el dinero al cliente y despues nos lo debita a nosotros; si entre
   * medio le pagamos al trabajador, la plata sale dos veces y la segunda no
   * vuelve. La ventana entre que llega la notificacion y que alguien la mira
   * puede ser de horas, y la liberacion automatica del escrow corre sola.
   *
   * Los reembolsos si se permiten: devolverle al cliente lo que reclama es
   * exactamente lo que corresponde hacer, y muchas veces es como se resuelve
   * el contracargo antes de perderlo.
   */
  /**
   * Retencion por alerta de fraude.
   *
   * Va antes que la de disputa porque el mensaje es distinto y el trabajador
   * merece saber cual de las dos cosas le esta pasando: nadie lo denuncio.
   *
   * Solo frena el pago al trabajador. Devolverle al cliente sigue permitido: si
   * el fraude se confirma, devolver es lo que corresponde.
   */
  const retencionFraudeActiva =
    !!(contract as any)?.fraudHoldAt && !(contract as any)?.fraudHoldClearedAt;

  if (contract && retencionFraudeActiva && req.actionType === 'PAYOUT') {
    const { logMoneyEvent } = await import('../utils/auditLog.js');
    await logMoneyEvent({
      action: 'PAYOUT_BLOCKED_FRAUD_HOLD',
      actor: req.executedById ? `admin:${req.executedById}` : 'system',
      severity: 'high',
      description: 'Se intentó liberar el pago de un contrato con retención por alerta de fraude.',
      contractId: contract.id,
      monto: req.amount,
      moneda: req.currency || 'ARS',
      cuentas: { clienteId: contract.clientId, trabajadorId: contract.doerId },
      metadata: { motivo: (contract as any).fraudHoldReason },
    });

    return {
      reason: 'STATE_NOT_ALLOWED',
      message:
        'Este contrato tiene una retención por alerta de fraude. Un administrador tiene que revisarlo ' +
        'y levantarla antes de que se pueda liberar el pago.',
    };
  }

  if (contract && String(contract.status) === 'disputed' && req.actionType === 'PAYOUT') {
    // Queda asentado. Un intento de pagar sobre un contrato en disputa importa
    // aunque se haya frenado: puede ser la liberacion automatica haciendo su
    // trabajo, o alguien empujando un pago que no corresponde. La diferencia
    // solo se ve si los dos casos dejan rastro.
    const { logMoneyEvent } = await import('../utils/auditLog.js');
    await logMoneyEvent({
      action: 'PAYOUT_BLOCKED_DISPUTED',
      actor: req.executedById ? `admin:${req.executedById}` : 'system',
      severity: 'high',
      description: 'Se intentó liberar el pago de un contrato en disputa. Se rechazó.',
      contractId: contract.id,
      paymentId: req.paymentId ?? undefined,
      monto: req.amount,
      moneda: req.currency || 'ARS',
      cuentas: {
        clienteId: contract.clientId,
        trabajadorId: contract.doerId,
        referenciaExterna: req.externalReference ?? null,
      },
      metadata: { provider: req.provider, estadoContrato: contract.status },
    });

    return {
      reason: 'STATE_NOT_ALLOWED',
      message:
        'Este contrato tiene una disputa o un contracargo abierto. No se puede liberar el pago hasta resolverlo.',
    };
  }

  // Lo que ya haya pasado con la plata de este contrato (o de este pago sin contrato), bajo el lock.
  const existing = await PaymentAction.findAll({
    where: (req.contractId ? { contractId: req.contractId } : { contractId: null, paymentId: req.paymentId }) as any,
    transaction: tx,
  });
  const key = req.idempotencyKey || defaultIdempotencyKey(req.contractId, req.actionType, req.paymentId);

  const live = existing.filter(
    (a) => TERMINAL_ACTION_TYPES.includes(a.actionType) && a.status !== 'FAILED',
  );

  if (live.length > 0) {
    const prev = live[0];

    // La misma operacion otra vez. Que se haga depende de si la primera ya
    // termino:
    //
    //   SUCCEEDED  -> se devuelve el resultado, sin volver a llamar a nadie.
    //   CREATED/SENT -> hay otro proceso ejecutandola AHORA. No se la vuelve a
    //                   ejecutar: reintentar sobre una operacion en vuelo es
    //                   exactamente como se paga dos veces.
    //
    // Retomar una operacion que quedo colgada (el proceso murio entre el
    // COMMIT y la respuesta) es trabajo de una reconciliacion que le pregunte
    // al proveedor que paso, no de un reintento a ciegas.
    // «La misma» es misma clave, mismo monto y mismo pago. Con la clave sola, una SEGUNDA devolución (otro monto u otro pago) se tomaba por
    // repetición: contestaba que salió bien sin llamar a nadie, y quien llamaba la anotaba como devuelta.
    const esLaMisma =
      prev.idempotencyKey === key && Math.abs(Number(prev.amount) - Number(req.amount)) < 0.005 && String(prev.paymentId ?? '') === String(req.paymentId ?? '');
    if (esLaMisma) {
      return { action: prev, alreadyInFlight: prev.status !== 'SUCCEEDED' };
    }

    return prev.status === 'SUCCEEDED'
      ? {
          reason: 'ALREADY_SETTLED',
          message:
            esDevolucion(prev.actionType) && esDevolucion(req.actionType)
              ? UNA_SOLA_DEVOLUCION(Number(prev.amount))
              : `Este contrato ya se cerro con ${prev.actionType}. No se puede además hacer ${req.actionType}.`,
        }
      : {
          reason: 'IN_FLIGHT',
          message: `Hay un ${prev.actionType} en curso sobre este contrato. Hay que resolverlo antes de intentar otra cosa.`,
        };
  }

  /**
   * El tope diario de quien ejecuta, acá adentro y con el turno tomado: es la única forma de que dos movimientos lanzados a la vez no lo pasen
   * entre los dos. Vale para toda puerta que use el libro. Lo que ejecuta el sistema solo (sin persona) no tiene tope. Va después de las
   * demás reglas y de la repetición: reintentar la misma operación no vuelve a pedir cupo.
   */
  if (req.executedById && !req.acordadoPorLasPartes) {
    const { exigirCupo } = await import('./paymentSafeguards.js');
    const cupo = await exigirCupo(tx, { adminId: req.executedById, monto: req.amount, tipo: req.actionType === 'PAYOUT' ? 'pago' : 'devolucion' });
    if (!cupo.permitido) return { reason: 'CAP_EXCEEDED', message: cupo.motivo || 'Supera el tope diario.', detalle: cupo.detalle, anotarRechazo: cupo.anotarRechazo };
  }

  // La clave es única en la base: un intento que FALLÓ la dejaba ocupada y la misma operación no se podía volver a intentar nunca. El intento
  // fallido queda guardado, con su clave marcada.
  const fallidos = await PaymentAction.findAll({ where: { idempotencyKey: key, status: 'FAILED' }, transaction: tx });
  for (const f of fallidos) await f.update({ idempotencyKey: `${key}:fallo:${f.id}`.slice(0, 160) }, { transaction: tx });

  const action = await PaymentAction.create(
    {
      contractId: req.contractId,
      paymentId: req.paymentId ?? null,
      provider: req.provider,
      actionType: req.actionType,
      status: 'CREATED',
      amount: req.amount,
      currency: req.currency || 'ARS',
      externalReference: req.externalReference ?? null,
      idempotencyKey: key,
      requestPayload: req.requestPayload || {},
      executedById: req.executedById ?? null,
    },
    { transaction: tx },
  );

  return { action };
}

/**
 * Ejecuta un movimiento de dinero.
 *
 * `callProvider` es la unica parte que habla con Mercado Pago (o con quien sea)
 * y se invoca fuera de la transaccion. Se recibe como parametro para que la
 * regla de exclusion y la de idempotencia se puedan probar sin llamar a nadie.
 */
export async function executeFinancialAction(
  req: FinancialActionRequest,
  callProvider: (action: PaymentAction) => Promise<{ ok: boolean; resourceId?: string; error?: string }>,
): Promise<FinancialActionResult> {
  let action: PaymentAction;

  try {
    const reserved = await sequelize.transaction(async (tx) => reserve(req, tx));
    if ('reason' in reserved) {
      // Con la transacción ya cerrada: el rechazo por tope queda escrito.
      await reserved.anotarRechazo?.();
      return { ok: false, reason: reserved.reason, message: reserved.message, detalle: reserved.detalle };
    }
    action = reserved.action;

    // Otro proceso la esta ejecutando en este momento: no se la toca.
    if (reserved.alreadyInFlight) {
      return {
        ok: false,
        action,
        reason: 'IN_FLIGHT',
        message: 'La operacion ya esta en curso. No se ejecuto una segunda vez.',
      };
    }
  } catch (err: any) {
    // El indice unico parcial: dos procesos llegaron juntos y este perdio.
    // Perder la carrera es el resultado correcto, no un error que reportar.
    if (String(err?.name).includes('Unique') || String(err?.message).includes('unique')) {
      return {
        ok: false,
        reason: 'IN_FLIGHT',
        message: 'Otra operacion sobre el mismo contrato se adelanto. No se hizo nada.',
      };
    }
    throw err;
  }

  // Ya resuelta en un intento anterior: no se vuelve a llamar al proveedor.
  if (action.status === 'SUCCEEDED') {
    return { ok: true, action, repetida: true };
  }

  await action.update({ status: 'SENT' });

  let result: { ok: boolean; resourceId?: string; error?: string };
  try {
    result = await callProvider(action);
  } catch (err: any) {
    // Un throw acá puede ser un timeout: la operacion quizas SI ocurrio del
    // otro lado. Queda en SENT, no en FAILED, para que nadie la interprete como
    // "no paso nada" y dispare otra cosa sobre el mismo contrato.
    await action.update({ errorDetail: `Sin respuesta del proveedor: ${err?.message}` });
    return {
      ok: false,
      action,
      reason: 'PROVIDER_FAILED',
      message:
        'No hubo respuesta del proveedor. La operacion queda en curso hasta confirmar que paso.',
    };
  }

  await action.update({
    status: result.ok ? 'SUCCEEDED' : 'FAILED',
    providerResourceId: result.resourceId ?? null,
    errorDetail: result.ok ? null : result.error ?? 'El proveedor rechazo la operacion',
  });

  return result.ok
    ? { ok: true, action }
    : { ok: false, action, reason: 'PROVIDER_FAILED', message: result.error };
}

/** Como quedo la plata de un contrato, si es que ya se movio. */
export async function getSettlement(contractId: string): Promise<PaymentAction | null> {
  const actions = await PaymentAction.findAll({ where: { contractId } });
  return (
    actions.find((a) => TERMINAL_ACTION_TYPES.includes(a.actionType) && a.status !== 'FAILED') ||
    null
  );
}
