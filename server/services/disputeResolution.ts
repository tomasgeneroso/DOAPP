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
   * El admin confirma que la devolución ya se hizo (o se va a hacer) FUERA de MercadoPago: el pago no pasó por
   * MercadoPago (transferencia, otro medio) y no hay un reembolso automático que ejecutar. Sin esto, resolver un
   * reembolso sobre un pago sin id de MercadoPago se rechaza: antes la disputa se cerraba como "reembolsada" y el
   * contrato como "cancelado" sin que ninguna plata se moviera.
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
      estadoDisputa = 'resolved_released';
      break;
    }

    case 'full_refund':
    case 'partial_refund': {
      // Cuanto vuelve. En full_refund se devuelve el PRECIO del trabajo: la
      // comision de la plataforma no se reembolsa (termino 7.5) y su IVA viaja
      // con ella. Antes se hacia total - comision, que devolvia el IVA de una
      // comision que se retenia. En partial_refund es lo que decidio quien
      // resolvio. El reembolso sale por MP al medio de pago original; MP
      // devuelve su tarifa en proporcion, asi que la pasarela no se descuenta.
      const yaDevuelto = Number((payment as any)?.refundedAmount) || 0;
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

      const esMp = !!payment?.mercadopagoPaymentId;
      if (!esMp && !p.devolucionManual) {
        return {
          ok: false,
          // Lo lee la pantalla de administración para pedir la confirmación en vez de mostrar un error de API.
          codigo: 'DEVOLUCION_MANUAL_REQUERIDA',
          motivo:
            'El pago no se hizo por MercadoPago, así que la devolución no se puede ejecutar desde acá. ' +
            'Hacela por fuera y confirmalo al resolver (casillero «La devolución se hizo por fuera», devolucionManual: true); hasta entonces la disputa sigue abierta.',
        };
      }

      if (payment) {
        const { executeFinancialAction } = await import('./paymentActions.js');
        const mercadoPagoService = (await import('./mercadopago.js')).default;

        const r = await executeFinancialAction(
          {
            contractId: String(contract.id),
            paymentId: String(payment.id),
            provider: esMp ? 'mercadopago' : 'transferencia_manual',
            actionType: devuelto >= total - 0.01 ? 'REFUND_TOTAL' : 'REFUND_PARTIAL',
            amount: devuelto,
            currency: String(payment.currency || 'ARS'),
            executedById: p.resueltoPor ?? null,
            acordadoPorLasPartes: p.acordadoPorLasPartes === true,
            requestPayload: { disputeId: dispute.id, tipo: p.tipo, actor: p.actor },
          },
          async () => {
            // Devolución hecha por fuera de MercadoPago: queda asentada en el libro (quién, cuánto y cuándo),
            // pero no hay nada que llamarle a un proveedor.
            if (!esMp) return { ok: true, resourceId: 'devolucion-manual' };
            try {
              const res = await mercadoPagoService.refundPayment(
                payment.mercadopagoPaymentId!,
                'mercadopago',
                // Total solo si no hubo devolucion previa y se devuelve todo el
                // pago; si no, parcial con monto explicito. MercadoPago no
                // documenta que hace una total sobre un pago con parcial encima.
                yaDevuelto <= 0.01 && devuelto >= total - 0.01 ? undefined : devuelto,
              );
              return { ok: true, resourceId: res.refundId };
            } catch (e: any) {
              return { ok: false, error: e.message };
            }
          },
        );

        if (!r.ok) {
          return { ok: false, motivo: r.message || 'no se pudo procesar la devolucion', ...(r.reason === 'CAP_EXCEEDED' ? { codigo: 'CAP_EXCEEDED' } : {}) };
        }

        const acumulado = Math.round((yaDevuelto + devuelto) * 100) / 100;
        await payment.update({
          refundedAmount: acumulado,
          refundedAt: new Date(),
          refundedBy: p.resueltoPor ?? null,
          // La disputa cierra el pago aunque quede un resto: lo que no volvio
          // al cliente es del trabajador o de la plataforma, y no se va a
          // devolver despues.
          status: 'refunded',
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

  for (const destinatario of [(contract as any).clientId, (contract as any).doerId]) {
    await Notification.create({
      recipientId: destinatario,
      type: 'info',
      category: 'disputes',
      title: 'Disputa resuelta',
      message: p.resolucion,
      relatedModel: 'Dispute',
      relatedId: dispute.id,
      sentVia: ['in_app'],
    } as any);
  }

  logger.info('disputes', `Disputa ${dispute.id} resuelta (${p.tipo}) por ${p.actor}`);
  return { ok: true };
}
