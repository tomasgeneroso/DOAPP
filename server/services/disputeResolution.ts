import { Dispute } from '../models/sql/Dispute.model.js';
import { avisarContratoAlChatDelEquipo } from './chatDelEquipo.js';
import { avisarDeDoappEnElChatDelContrato } from './avisosEnElChat.js';
import { avisos } from '../../shared/chat/avisosDelTrabajo.js';
import { Contract } from '../models/sql/Contract.model.js';
import { Payment } from '../models/sql/Payment.model.js';
import { Notification } from '../models/sql/Notification.model.js';
import { logMoneyEvent } from '../utils/auditLog.js';
import { logger } from './logger.js';
import { quienConfirmoElPago } from './controlesDeDinero.js';

export type TipoResolucion = 'full_release' | 'full_refund' | 'partial_refund' | 'no_action';

export interface ResolucionParams {
  disputeId: string;
  tipo: TipoResolucion;
  /** Texto que ven las dos partes. */
  resolucion: string;
  /** Solo para partial_refund: cuanto vuelve al cliente. */
  montoDevolucion?: number;
  /** 'admin:<id>' o 'system:silencio'. */
  actor: string;
  /** Id del admin que resolvio, si fue una persona. */
  resueltoPor?: string | null;
  /**
   * Camino reemplazado (spec 009, T15): antes el admin confirmaba una devolución hecha FUERA de la app para los pagos que no pasaron por
   * MercadoPago. Ahora toda devolución vuelve al saldo del cliente, así que pedirla se rechaza con `DEVOLUCION_AL_SALDO` (no se ignora: si la
   * plata ya salió por fuera, acreditarla al saldo la pagaría dos veces, y eso lo tiene que mirar una persona).
   */
  devolucionManual?: boolean;
  /** Es la ejecución de un acuerdo que las dos partes aceptaron: ver `FinancialActionRequest.acordadoPorLasPartes`. */
  acordadoPorLasPartes?: boolean;
}

/** Un reclamo viejo no guardó cómo estaba el contrato: se deduce de lo que quedó escrito en él. */
const estadoSegunSusDatos = (c: any): string => (c.clientConfirmed && c.doerConfirmed ? 'completed' : c.awaitingConfirmationAt ? 'awaiting_confirmation' : 'in_progress');

/**
 * Cómo estaba el pago antes del reclamo lo anota el modelo al marcarlo «en disputa». Si es un pago viejo sin esa anotación, solo vuelve a figurar con el dinero
 * adentro cuando hay constancia de que entró; si no la hay, queda «por verificar» para que alguien mire el banco: cerrar un reclamo nunca inventa plata.
 */
const estadoDelPagoAlCerrar = (pago: any): string => {
  const antes = pago.metadata?.estadoAntesDelReclamo;
  if (antes && antes !== 'disputed') return String(antes);
  if (quienConfirmoElPago(pago) || pago.paidAt) return pago.isEscrow ? 'held_escrow' : 'completed';
  return 'pending_verification';
};

type ReclamoCerrado = { contractStatusBefore?: string | null; paymentId?: string | null };

/** A qué vuelven el contrato y el pago cuando un reclamo se cierra sin decidir sobre la plata. Solo cambia lo que el reclamo había frenado. */
export function aQueVuelve(d: ReclamoCerrado, contrato: any, pago: any): { contrato: string | null; pago: string | null } {
  const previo = d.contractStatusBefore && d.contractStatusBefore !== 'disputed' ? d.contractStatusBefore : estadoSegunSusDatos(contrato);
  return {
    contrato: String(contrato.status) === 'disputed' ? previo : null,
    pago: pago && String(pago.status) === 'disputed' ? estadoDelPagoAlCerrar(pago) : null,
  };
}

const pagoDelReclamo = (d: ReclamoCerrado, contratoId: string) => (d.paymentId ? Payment.findByPk(d.paymentId) : Payment.findOne({ where: { contractId: contratoId } }));

/**
 * El reclamo se cerró sin decidir nada sobre la plata (retirado, acuerdo de rehacer el trabajo o resolución «sin medidas»): el contrato vuelve a donde estaba y el
 * pago deja de estar en disputa.
 */
export async function volverElContrato(d: ReclamoCerrado, contract: Contract, ahora = new Date()): Promise<void> {
  const pago: any = await pagoDelReclamo(d, String(contract.id));
  const destino = aQueVuelve(d, contract, pago);
  const cambios: Record<string, unknown> = { disputeId: null, disputeResolvedAt: ahora };
  if (destino.contrato) {
    cambios.status = destino.contrato;
    // El reclamo frena el reloj: si esperaba confirmación, las horas para confirmar empiezan de nuevo (si no, se confirmaría solo en el momento).
    if (destino.contrato === 'awaiting_confirmation') cambios.awaitingConfirmationAt = ahora;
  }
  await contract.update(cambios as any);
  if (destino.pago) await pago.update({ status: destino.pago, disputeId: null } as any);
}

const ESTADO_EN_PALABRAS: Record<string, string> = {
  pending: 'pendiente', ready: 'listo para empezar', accepted: 'aceptado', in_progress: 'en curso', awaiting_confirmation: 'esperando confirmación', completed: 'terminado', cancelled: 'cancelado',
};

/**
 * Repara los que quedaron frenados: hasta el 2026-11-29 «sin medidas» cerraba el reclamo pero el contrato seguía «en disputa». Solo toca los que tienen todos sus
 * reclamos cerrados y el último sin decisión sobre la plata. Los demás (reclamo abierto, sin reclamo como un contracargo, o con una decisión) se muestran y no se tocan.
 */
export async function destrabarContratosEnDisputa(aplicar: boolean, escribir: (t: string) => void = console.log): Promise<{ destrabados: string[]; aMano: string[] }> {
  const corto = (id: unknown) => String(id).slice(0, 8);
  const destrabados: string[] = [];
  const aMano: string[] = [];
  const frenados = (await Contract.findAll({ where: { status: 'disputed' } as any, attributes: ['id'] })).map((c) => String(c.id));
  const conPagoFrenado = (await Payment.findAll({ where: { status: 'disputed' } as any, attributes: ['contractId'] })).map((p: any) => p.contractId).filter(Boolean).map(String);

  for (const id of new Set([...frenados, ...conPagoFrenado])) {
    const contrato: any = await Contract.findByPk(id);
    if (!contrato) continue;
    const reclamos: any[] = await Dispute.findAll({ where: { contractId: id }, order: [['createdAt', 'ASC']] });
    if (reclamos.some((d) => d.isOpen())) continue; // está frenado a propósito
    const ultimo = reclamos[reclamos.length - 1];
    if (!ultimo || (ultimo.resolutionType && ultimo.resolutionType !== 'no_action')) {
      aMano.push(id);
      escribir(`Contrato ${corto(id)} (${contrato.status}): se mira a mano, ${ultimo ? `su reclamo se cerró como ${ultimo.resolutionType}` : 'no tiene ningún reclamo cargado (puede ser un contracargo)'}. No se toca.`);
      continue;
    }
    const pago: any = await pagoDelReclamo(ultimo, id);
    const destino = aQueVuelve(ultimo, contrato, pago);
    if (!destino.contrato && !destino.pago) continue;
    destrabados.push(id);
    escribir(`Contrato ${corto(id)}: ${destino.contrato ? `en disputa → ${ESTADO_EN_PALABRAS[destino.contrato] || destino.contrato}` : `queda ${contrato.status}`}${destino.pago ? `; pago ${corto(pago.id)}: en disputa → ${destino.pago}` : ''} (reclamo ${corto(ultimo.id)} cerrado sin medidas)`);
    if (!aplicar) continue;
    await volverElContrato(ultimo, contrato);
    await logMoneyEvent({
      action: 'CONTRACT_UNFROZEN_AFTER_DISPUTE',
      actor: 'script:destrabarContratosEnDisputa',
      severity: 'high',
      description: 'El reclamo estaba cerrado sin medidas y el contrato seguía frenado: volvió a donde estaba.',
      contractId: id,
      disputeId: String(ultimo.id),
      paymentId: pago ? String(pago.id) : undefined,
      metadata: destino,
    });
    const { avisarPorTodosLados } = await import('./avisarPorTodosLados.js');
    for (const userId of [String(contrato.clientId), String(contrato.doerId)]) {
      await avisarPorTodosLados({
        userId,
        titulo: 'Tu contrato ya no figura en disputa',
        mensaje: `El reclamo se había cerrado sin medidas, pero el contrato seguía figurando en disputa. Ya lo corregimos${destino.contrato ? `: quedó ${ESTADO_EN_PALABRAS[destino.contrato] || destino.contrato}` : ''}.`,
        ruta: `/contracts/${id}`,
        categoria: 'contract',
        relatedModel: 'Contract',
        relatedId: id,
      }).catch((e) => escribir(`No se pudo avisar a una de las partes: ${e?.message}`));
    }
  }

  escribir(destrabados.length ? `\n${destrabados.length} para destrabar${aplicar ? ': hecho.' : ' (solo vista previa: falta --aplicar)'}` : '\nNo hay contratos frenados por un reclamo ya cerrado sin medidas.');
  return { destrabados, aMano };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

async function tituloDelTrabajo(contract: any): Promise<string> {
  if (!contract?.jobId) return 'Contrato';
  const { Job } = await import('../models/sql/Job.model.js');
  const j: any = await Job.findByPk(String(contract.jobId), { attributes: ['title'] });
  return String(j?.title || 'Contrato');
}

/** El cobro del trabajador por este contrato que ya entró a su saldo (T6), o que espera como pendiente. */
async function cobroDelTrabajador(contract: any): Promise<any | null> {
  const { BalanceTransaction } = await import('../models/sql/BalanceTransaction.model.js');
  const { Op } = await import('sequelize');
  const { conSistema } = await import('../db/contextoRls.js');
  // Como sistema: quien resuelve (un moderador, por ejemplo) no ve el libro del trabajador, y sin verlo se le acreditaría el cobro otra vez.
  return conSistema(() =>
    BalanceTransaction.findOne({
      where: { userId: String(contract.doerId), relatedContractId: String(contract.id), type: 'payment', status: { [Op.in]: ['pending', 'completed'] } } as any,
      order: [['createdAt', 'ASC']],
    }),
  );
}

/**
 * Spec 009, T15: si el cobro del trabajador todavía no entró a su saldo (el reclamo se abrió antes de terminar), le entra lo que le queda después de
 * la devolución, con la fecha de siempre. Si ya estaba, no hace nada (lo ajusta `ajustarElCobroDelTrabajador`).
 */
async function acreditarLoQueLeQuedaAlTrabajador(contract: any, payment: any, devuelto: number): Promise<void> {
  if (await cobroDelTrabajador(contract)) return;
  const { montoParaElTrabajador } = await import('./payoutAmount.js');
  const monto = r2(montoParaElTrabajador(contract, payment).neto - devuelto);
  if (!(monto > 0)) return;
  const { Job } = await import('../models/sql/Job.model.js');
  const job: any = contract.jobId ? await Job.findByPk(String(contract.jobId), { attributes: ['id', 'title', 'maxWorkers', 'price'] }) : null;
  const { acreditarElCobroAlTerminar } = await import('./cobroAlTerminar.js');
  await acreditarElCobroAlTerminar({ contract, payment, job, monto });
}

/**
 * Spec 009, T15 (decisión del dueño, 2026-12-26): con una devolución por reclamo, el cobro del trabajador se anula (total) o se le descuenta lo
 * devuelto (parcial). Lo resuelve siempre un admin: `resolverDisputa` se llama solo desde las rutas del panel. El reclamo congela el retiro, así
 * que el cobro sigue en su saldo. No descuenta dos veces: el asiento lleva el reclamo (`unicoPorMetadata`).
 */
async function ajustarElCobroDelTrabajador(contract: any, payment: any, dispute: any, cuanto: 'anular' | number): Promise<void> {
  const cobro = await cobroDelTrabajador(contract);
  if (!cobro) {
    if (cuanto !== 'anular') await acreditarLoQueLeQuedaAlTrabajador(contract, payment, cuanto);
    return;
  }
  const monto = r2(Number(cobro.amount) || 0);
  const descuento = cuanto === 'anular' ? monto : r2(Math.min(monto, cuanto));
  if (!(descuento > 0)) return;
  const motivo = cuanto === 'anular' ? 'se devolvió todo al cliente' : `se le devolvieron $${descuento.toLocaleString('es-AR')} al cliente`;
  if (cobro.status === 'pending') {
    // Todavía no sumaba al saldo: se corrige el asiento mismo.
    const metadata = { ...(cobro.metadata || {}), ajustadoPorReclamo: { disputeId: String(dispute.id), antes: monto, descuento } };
    const { conSistema } = await import('../db/contextoRls.js');
    await conSistema(() => cobro.update(descuento >= monto ? { status: 'failed', metadata } : { amount: r2(monto - descuento), metadata }));
    return;
  }
  const { debitarSaldo } = await import('./quotePayment.js');
  const hecho = await debitarSaldo(String(contract.doerId), descuento, `Reclamo resuelto: ${motivo} (contrato ${String(contract.id).slice(0, 8)})`, {
    relatedModel: 'Dispute',
    relatedId: String(dispute.id),
    tipo: 'adjustment',
    metadata: { reason: 'dispute_worker_adjustment', disputeId: String(dispute.id), contractId: String(contract.id), cobroId: String(cobro.id), anulado: cuanto === 'anular' },
    unicoPorMetadata: { campo: 'disputeId', valor: String(dispute.id) },
  });
  if (!hecho) {
    // Ya descontado por este reclamo (otro intento): no se vuelve a descontar.
    const { BalanceTransaction } = await import('../models/sql/BalanceTransaction.model.js');
    const { conSistema } = await import('../db/contextoRls.js');
    const ya = await conSistema(() => BalanceTransaction.count({ where: { userId: String(contract.doerId), type: 'adjustment', metadata: { disputeId: String(dispute.id) } } as any }));
    if (!ya) throw new Error(`no se pudo descontar el cobro del trabajador (${descuento})`);
  }
}

/**
 * Resuelve una disputa y mueve la plata segun el resultado.
 *
 * Vive como servicio y no dentro de la ruta de admin porque tiene dos puntos
 * de entrada: el administrador que decide, y el sistema cuando una parte deja
 * de responder. Duplicar el movimiento de plata en el cron seria la peor
 * decision posible -- dos copias divergen sin que nadie se entere, y esta es
 * la parte que reparte el dinero de un contrato en conflicto.
 *
 * Las devoluciones pasan por executeFinancialAction. La ruta original llamaba
 * al proveedor directo, y eso saltaba dos cosas: la exclusion mutua (no
 * devolver despues de haber pagado, ni pagar despues de haber devuelto) y el
 * acumulado de refunded_amount que impide devolver dos veces. Una disputa es
 * exactamente el momento en que esas dos protecciones mas hacen falta.
 */
export async function resolverDisputa(p: ResolucionParams): Promise<{ ok: boolean; motivo?: string; codigo?: string }> {
  const dispute = await Dispute.findByPk(p.disputeId);
  if (!dispute) return { ok: false, motivo: 'disputa inexistente' };

  if (String(dispute.status).startsWith('resolved') || dispute.status === 'cancelled') {
    return { ok: false, motivo: `la disputa ya esta ${dispute.status}` };
  }

  const contract = await Contract.findByPk(dispute.contractId);
  if (!contract) return { ok: false, motivo: 'contrato inexistente' };

  const payment = (dispute as any).paymentId
    ? await Payment.findByPk((dispute as any).paymentId)
    : await Payment.findOne({ where: { contractId: contract.id } });

  const total = Number(payment?.amount) || 0;
  let estadoDisputa: string;
  let devuelto = 0;
  // Spec 009, T18: el aviso del reclamo dice adónde fue la plata y desde cuándo se usa o se retira.
  let devueltoDisponibleDesde: string | undefined;

  switch (p.tipo) {
    case 'full_release': {
      await contract.update({
        status: 'completed',
        paymentStatus: 'released',
        escrowStatus: 'released',
        clientConfirmed: true,
        doerConfirmed: true,
      } as any);
      if (payment) {
        await payment.update({ status: 'completed', escrowReleasedAt: new Date() } as any);
      }
      // Spec 009, T15: si el reclamo se abrió antes de que el cobro entrara al saldo, entra ahora, con la fecha de siempre (antes quedaba `released`
      // sin acreditar). Si ya estaba, no se acredita de nuevo.
      await acreditarLoQueLeQuedaAlTrabajador(contract, payment, 0);
      estadoDisputa = 'resolved_released';
      break;
    }

    case 'full_refund':
    case 'partial_refund': {
      // Cuánto vuelve. En full_refund se devuelve el PRECIO del trabajo: la comisión de la plataforma no se reembolsa (término 7.5) y su IVA viaja con
      // ella. En partial_refund es lo que decidió quien resolvió.
      // Spec 009, T16: lo devuelto cuenta en los dos lugares: lo que volvió por Mercado Pago (`refundedAmount`) y lo que ya se acreditó al saldo del
      // cliente por este pago (el libro, con `pagoOrigenId`).
      const { acreditadoAlSaldoPorElPago } = await import('./controlesDeDinero.js');
      const yaDevuelto = (Number((payment as any)?.refundedAmount) || 0) + (payment ? await acreditadoAlSaldoPorElPago(String(payment.id)) : 0);
      const disponible = Math.round((total - yaDevuelto) * 100) / 100;

      const precioContrato = Number((contract as any).allocatedAmount || (contract as any).price) || 0;
      const objetivo =
        p.tipo === 'full_refund'
          ? Math.round(Math.max(0, Math.min(precioContrato || total, total)) * 100) / 100
          : Math.round((Number(p.montoDevolucion) || 0) * 100) / 100;

      devuelto = Math.min(objetivo, disponible);

      if (devuelto <= 0) {
        return { ok: false, motivo: 'no queda nada por devolver en este pago' };
      }

      // Spec 009, T15: la devolución va al saldo del cliente, también la de un pago por transferencia. Ya no hay devolución «hecha por fuera».
      if (p.devolucionManual) {
        return {
          ok: false,
          codigo: 'DEVOLUCION_AL_SALDO',
          motivo:
            'Las devoluciones de un reclamo ya no se hacen por fuera de la app: vuelven al saldo del cliente, que después pide su retiro. ' +
            'Resolvé sin marcar la devolución como hecha por fuera. Si la plata ya se le devolvió por otro medio, no resuelvas: avisá al owner para que lo revise.',
        };
      }

      if (payment) {
        const { executeFinancialAction } = await import('./paymentActions.js');
        // La fecha de T13 (el fin pactado más los días de reclamo, o la liberación del pago si es posterior), con el contrato todavía en disputa.
        const { devolucionDisponibleDesde } = await import('./liberacionDeSaldo.js');
        const disponibleDesde = devolucionDisponibleDesde({ contrato: contract as any, pago: payment as any });
        devueltoDisponibleDesde = disponibleDesde;

        const r = await executeFinancialAction(
          {
            contractId: String(contract.id),
            paymentId: String(payment.id),
            provider: 'saldo',
            actionType: devuelto >= total - 0.01 ? 'REFUND_TOTAL' : 'REFUND_PARTIAL',
            amount: devuelto,
            currency: String(payment.currency || 'ARS'),
            executedById: p.resueltoPor ?? null,
            acordadoPorLasPartes: p.acordadoPorLasPartes === true,
            requestPayload: { disputeId: dispute.id, tipo: p.tipo, actor: p.actor },
          },
          async () => {
            try {
              // Primero el cobro del trabajador (si no alcanza, no se le devuelve nada al cliente y la disputa sigue abierta); después el cliente.
              await ajustarElCobroDelTrabajador(contract, payment, dispute, p.tipo === 'full_refund' ? 'anular' : devuelto);
              const { acreditarDevolucion } = await import('./quotePayment.js');
              await acreditarDevolucion(String((contract as any).clientId), devuelto, `Devolución por el reclamo del trabajo «${await tituloDelTrabajo(contract)}»`, {
                relatedModel: 'Dispute',
                relatedId: String(dispute.id),
                metadata: {
                  reason: 'dispute_refund',
                  disputeId: String(dispute.id),
                  contractId: String(contract.id),
                  jobId: (contract as any).jobId ? String((contract as any).jobId) : undefined,
                  // Spec 009, T16: lleva el pago como cualquier devolución al saldo. El pago no se marca `refunded` por esto (ver abajo), así que la liquidación
                  // solo frena el pendiente si después llega un reembolso o un contracargo de Mercado Pago.
                  pagoOrigenId: String(payment.id),
                  ...(disponibleDesde ? { disponibleDesde } : {}),
                },
              });
              return { ok: true, resourceId: `saldo:${dispute.id}` };
            } catch (e: any) {
              return { ok: false, error: e.message };
            }
          },
        );

        if (!r.ok) {
          return { ok: false, motivo: r.message || 'no se pudo procesar la devolucion', ...(r.reason === 'CAP_EXCEEDED' ? { codigo: 'CAP_EXCEEDED' } : {}) };
        }

        // La disputa cierra el pago aunque quede un resto: lo que no volvió al cliente es del trabajador o de la plataforma, y no se va a devolver
        // después. Spec 009, T16: la plata no salió por Mercado Pago, así que `refundedAmount` no cambia y el pago no queda `refunded` (lo marca la
        // conciliación si Mercado Pago lo devuelve de verdad); queda `completed` y cerrado al saldo.
        await payment.update({
          refundedAt: new Date(),
          refundedBy: p.resueltoPor ?? null,
          status: 'completed',
          metadata: { ...((payment as any).metadata || {}), cerradoAlSaldo: true, devueltoAlSaldoPorReclamo: devuelto, disputeId: String(dispute.id) },
        } as any);
      }

      const esTotal = p.tipo === 'full_refund';
      await contract.update({
        status: esTotal ? 'cancelled' : 'completed',
        paymentStatus: esTotal ? 'refunded' : 'partially_refunded',
        escrowStatus: esTotal ? 'refunded' : 'released',
      } as any);

      estadoDisputa = esTotal ? 'resolved_refunded' : 'resolved_partial';
      break;
    }

    case 'no_action': {
      await volverElContrato(dispute, contract);
      estadoDisputa = 'resolved_released';
      break;
    }
  }

  const logs = [...((dispute as any).logs || [])];
  logs.push({
    action: 'Disputa resuelta',
    performedBy: p.resueltoPor ?? null,
    actor: p.actor,
    timestamp: new Date(),
    details: `Tipo: ${p.tipo}${devuelto ? ` · devuelto $${devuelto}` : ''}`,
  });

  await dispute.update({
    status: estadoDisputa,
    resolution: p.resolucion,
    resolutionType: p.tipo,
    resolvedAt: new Date(),
    resolvedBy: p.resueltoPor ?? null,
    refundAmount: devuelto || null,
    platformFeeRefunded: false,
    logs,
  } as any);

  // También en el chat del trabajo entre las dos partes, con la misma resolución que ya les llega en la notificación.
  await avisarDeDoappEnElChatDelContrato(contract as any, avisos.reclamoResuelto(p.resolucion, String(dispute.id)));
  void avisarContratoAlChatDelEquipo(String(contract.id), (n) => `✅ Se resolvió el reclamo del trabajo de ${n}.`, 'reclamo_resuelto');

  await logMoneyEvent({
    action: 'DISPUTE_RESOLVED',
    actor: p.actor,
    severity: 'critical',
    description: `Disputa resuelta como ${p.tipo}. ${p.resolucion}`,
    contractId: String(contract.id),
    disputeId: String(dispute.id),
    paymentId: payment ? String(payment.id) : undefined,
    monto: devuelto || total,
    cuentas: {
      clienteId: (contract as any).clientId,
      trabajadorId: (contract as any).doerId,
      idPagoMercadoPago: payment?.mercadopagoPaymentId,
    },
    metadata: { tipo: p.tipo, devuelto, total, resueltoPor: p.resueltoPor ?? null },
  });

  const fechaAR = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
  const montoAR = (n: number) => `$${Number(n).toLocaleString('es-AR')}`;
  const plataDelAviso = (esCliente: boolean): string => {
    if (!(devuelto > 0) || (p.tipo !== 'full_refund' && p.tipo !== 'partial_refund')) return '';
    if (esCliente) {
      return devueltoDisponibleDesde
        ? ` Te devolvimos ${montoAR(devuelto)} a tu saldo de DOAPP: los podés usar o retirar desde el ${fechaAR(devueltoDisponibleDesde)}.`
        : ` Te devolvimos ${montoAR(devuelto)} a tu saldo de DOAPP: ya los podés usar o retirar.`;
    }
    return p.tipo === 'full_refund' ? ' El cobro de este trabajo se anuló: se le devolvió a quien contrató.' : ` A tu cobro de este trabajo se le descontaron ${montoAR(devuelto)}, lo que se le devolvió a quien contrató.`;
  };
  for (const destinatario of [(contract as any).clientId, (contract as any).doerId]) {
    await Notification.create({
      recipientId: destinatario,
      type: 'info',
      category: 'disputes',
      title: 'Disputa resuelta',
      message: `${p.resolucion}${plataDelAviso(String(destinatario) === String((contract as any).clientId))}`,
      relatedModel: 'Dispute',
      relatedId: dispute.id,
      sentVia: ['in_app'],
    } as any);
  }

  logger.info('disputes', `Disputa ${dispute.id} resuelta (${p.tipo}) por ${p.actor}`);
  return { ok: true };
}
