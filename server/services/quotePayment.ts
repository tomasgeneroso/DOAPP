import { Job } from '../models/sql/Job.model.js';
import { calculateCommission } from './commissionService.js';
import { splitFees } from '../../shared/pricing/processingCost.js';
import { POLITICAS } from '../../shared/constants/policies.js';
import { Op } from 'sequelize';
import {
  ErrorDeDinero,
  avisarProblemasDeDinero,
  comprobarSaldoContraLibro,
  detalleDeSaldoContraLibro,
  type SaldoContraLibro,
} from './controlesDeDinero.js';
import { conSistema } from '../db/contextoRls.js';
import { presupuestoContratado, presupuestoDevuelto, presupuestoSinAsignar } from './presupuestoDelTrabajo.js';

/**
 * Cuanto falta pagar para aceptar una cotizacion.
 *
 * Toda publicacion se paga con su precio al publicar (spec 008). Si acepta
 * contraofertas, el trabajador puede ofrecer otro monto o cotizar; recien
 * cuando se acepta esa oferta se sabe el precio real, y ahi hay que emparejar
 * lo pagado con lo acordado.
 *
 * Dos casos, y no se resuelven con la misma cuenta:
 *
 *   ofrece mas         se pago por menos: se paga la diferencia (mas su comision).
 *   ofrece menos       se pago de mas: la diferencia queda a favor del cliente.
 *
 * El ultimo caso no se devuelve a la tarjeta a proposito. Un reembolso parcial
 * cuesta una operacion en la pasarela y puede fallar segun el medio de pago;
 * un saldo a favor es inmediato, no falla, y el cliente lo usa en la proxima
 * publicacion. Si quiere la plata de vuelta, la retira como cualquier saldo.
 */

export interface QuoteSettlement {
  /** Lo que ya se pago al publicar, sin comision ni IVA. */
  yaPagado: number;
  /** El precio que se acordo con el trabajador. */
  acordado: number;
  /** Lo que falta cobrarle al cliente para poder contratar. */
  aPagar: number;
  /** Lo que le queda a favor si ya habia pagado de mas. */
  aFavor: number;
  /** Comision e IVA sobre lo que falta pagar. */
  comision: number;
  iva: number;
  /** Costo de procesamiento del pago que falta (sin IVA) y su IVA. Lo paga el cliente; no vuelve. */
  procesamiento: number;
  procesamientoIva: number;
  /** El total a cobrar: diferencia + comision + procesamiento + IVA de los dos. */
  totalACobrar: number;
  /** Lo que va a recibir el trabajador: el precio acordado, entero. */
  trabajadorRecibe: number;
  /** Si se puede contratar sin pagar nada mas. */
  listoParaContratar: boolean;
}

export async function settleQuote(job: Job, precioCotizado: number): Promise<QuoteSettlement> {
  const acordado = Math.max(0, Number(precioCotizado) || 0);

  // Sólo cuenta como pagado lo que efectivamente se cobró. Un trabajo
  // publicado y no pagado todavía vale cero acá, no su precio publicado.
  // Y de lo pagado, sólo lo que queda sin asignar: en un trabajo para varios, lo
  // que ya respalda el contrato de otro trabajador no sirve para éste, y lo que
  // ya se devolvió al saldo tampoco.
  const yaPagado = await presupuestoSinAsignar(job as any);

  const diferencia = acordado - yaPagado;

  if (diferencia <= 0) {
    // Cotizó por menos: no se cobra nada y la diferencia queda a favor.
    return {
      yaPagado,
      acordado,
      aPagar: 0,
      aFavor: Math.round(-diferencia * 100) / 100,
      comision: 0,
      iva: 0,
      procesamiento: 0,
      procesamientoIva: 0,
      totalACobrar: 0,
      trabajadorRecibe: acordado,
      listoParaContratar: true,
    };
  }

  // La comisión se calcula sobre la diferencia, no sobre el total: la parte ya
  // pagada ya pagó su comisión al publicarse. El procesamiento tambien: es
  // sobre lo que pasa por la pasarela ahora.
  // El mínimo se cobra solo la primera vez (dueño, 2026-12-23): si ya se pagó algo, la diferencia lleva el porcentaje y nada más.
  const c = await calculateCommission((job as any).clientId, diferencia, { sinMinimo: yaPagado > 0 });
  const s = splitFees(diferencia, c.commission, c.vat);

  return {
    yaPagado,
    acordado,
    aPagar: Math.round(diferencia * 100) / 100,
    aFavor: 0,
    comision: c.commission,
    iva: c.vat,
    procesamiento: s.processingCharge,
    procesamientoIva: s.processingVat,
    totalACobrar: s.clientPays,
    trabajadorRecibe: acordado,
    listoParaContratar: false,
  };
}

/**
 * Un solo paso del administrador al aceptar una cotización pagada.
 *
 * El cliente pagó la cotización por MercadoPago ANTES de que exista el contrato. El webhook dejó ese pago en
 * "pendiente de verificación" y creó el contrato pendiente de aprobación. Antes el administrador tenía que hacer dos
 * cosas: verificar el pago (y pasarlo a garantía) y aprobar el contrato. Ahora, al aprobar el contrato, el pago de la
 * cotización queda verificado y en garantía, y se vincula al contrato.
 *
 * Sólo lo hace con un pago que ya pasó TODOS los controles contra MercadoPago: es el único que tiene
 * `mercadopagoVerifiedAt` (el webhook lo pone después de comprobar monto exacto, moneda, y que no sea en cuotas ni con
 * cupón). Un pago que quedó en revisión por no coincidir NO se toca: sigue esperando a una persona. El estado del
 * contrato no cambia (sigue el flujo: aceptan las partes, emparejan, empieza).
 *
 * Escrow SYNC: pago, escrow del contrato y estado de pago del contrato cambian juntos.
 */
export async function verificarPagoDeCotizacionAlAprobar(
  contract: any,
  adminId: string,
): Promise<{ verificado: boolean; pagoId?: string }> {
  const { Proposal } = await import('../models/sql/Proposal.model.js');
  const { Payment } = await import('../models/sql/Payment.model.js');

  const propuestas: any[] = await Proposal.findAll({
    where: { jobId: contract.jobId, freelancerId: contract.doerId },
    attributes: ['id'],
  });
  const ids = new Set(propuestas.map((p) => String(p.id)));
  if (ids.size === 0) return { verificado: false };

  const candidatos: any[] = await Payment.findAll({
    where: {
      payerId: contract.clientId,
      paymentType: 'contract_payment',
      status: 'pending_verification',
      contractId: null,
      mercadopagoVerifiedAt: { [Op.ne]: null },
    } as any,
    order: [['createdAt', 'DESC']],
  });
  const pago = candidatos.find((p) => p.metadata?.tipo === 'aceptacion_cotizacion' && ids.has(String(p.metadata?.proposalId)));
  if (!pago) return { verificado: false };

  // El UPDATE es condicional al estado: dos aprobaciones simultáneas verifican una sola vez.
  const [filas] = await Payment.update(
    {
      contractId: contract.id,
      status: 'held_escrow',
      escrowVerifiedBy: adminId,
      escrowVerifiedAt: new Date(),
      adminNotes: `${pago.adminNotes || ''}\n[Escrow] Verificado al aprobar el contrato (cotización pagada y confirmada por MercadoPago).`.trim(),
    } as any,
    { where: { id: pago.id, status: 'pending_verification', contractId: null } as any },
  );
  if (filas === 0) return { verificado: false };

  contract.escrowStatus = 'held_escrow';
  contract.paymentStatus = 'escrow';
  contract.paymentDate = new Date();
  await contract.save();

  try {
    const { logMoneyEvent } = await import('../utils/auditLog.js');
    await logMoneyEvent({
      action: 'QUOTE_PAYMENT_VERIFIED_ON_APPROVAL',
      actor: `admin:${adminId}`,
      severity: 'medium',
      description: 'Se aprobó el contrato de una cotización pagada: el pago quedó verificado y en garantía en un solo paso.',
      contractId: String(contract.id),
      paymentId: String(pago.id),
      monto: Number(pago.amount),
      moneda: 'ARS',
    });
  } catch { /* el asiento accesorio no puede deshacer la verificación */ }

  return { verificado: true, pagoId: String(pago.id) };
}

export interface AumentoSettlement {
  precioActual: number;
  precioNuevo: number;
  diferencia: number;
  /** Comision e IVA sobre la diferencia. */
  comision: number;
  comisionRate: number;
  iva: number;
  /** Lo que se debe por el aumento: diferencia + comision + IVA. */
  totalRequerido: number;
  saldoDisponible: number;
  /** Cuanto del total se cubre con saldo a favor (no pasa por la pasarela: sin procesamiento). */
  saldoAUsar: number;
  /** Lo que queda por cobrar por la pasarela, antes del procesamiento. */
  restante: number;
  /** Procesamiento sobre lo que pasa por la pasarela, y su IVA. */
  procesamiento: number;
  procesamientoIva: number;
  /** Lo que el cliente paga por la pasarela: restante + procesamiento + su IVA. Cero si el saldo cubre todo. */
  aPagar: number;
}

/**
 * Cuanto cuesta subir el precio de una publicacion ya pagada, y como se paga.
 *
 * Una sola cuenta para los tres lugares que la necesitan: la ruta que recibe
 * el pedido (y decide si alcanza con el saldo), la que crea la orden de pago
 * (y tiene que cobrar exactamente eso) y la pantalla que lo muestra. Antes
 * cada una hacia la suya: una sin IVA, otra con la comision calculada sobre
 * el total en vez de sobre la diferencia.
 *
 * El procesamiento se cobra solo sobre lo que pasa por la pasarela. Lo que se
 * cubre con saldo a favor no la toca, asi que no lo paga.
 */
export async function liquidarAumento(
  job: { clientId: string; price: number | string },
  precioNuevo: number,
  saldoDisponible: number,
): Promise<AumentoSettlement> {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const precioActual = Number(job.price) || 0;
  const nuevo = Math.max(0, Number(precioNuevo) || 0);
  const diferencia = r2(Math.max(0, nuevo - precioActual));
  const saldo = Math.max(0, Number(saldoDisponible) || 0);

  // Un aumento sobre una publicación ya pagada: el mínimo ya se cobró la primera vez (dueño, 2026-12-23).
  const c = diferencia > 0 ? await calculateCommission(String(job.clientId), diferencia, { sinMinimo: true }) : { commission: 0, rate: 0, vat: 0 };
  const totalRequerido = r2(diferencia + c.commission + c.vat);
  const saldoAUsar = r2(Math.min(saldo, totalRequerido));
  const restante = r2(totalRequerido - saldoAUsar);

  // splitFees despeja el procesamiento sobre la base que pasa por la pasarela.
  // Se le pasa el restante como "precio" y cero de comision e IVA porque esos
  // ya estan adentro del restante: lo que importa es la base, no su desglose.
  const s = restante > 0 ? splitFees(restante, 0, 0) : null;

  return {
    precioActual,
    precioNuevo: nuevo,
    diferencia,
    comision: c.commission,
    comisionRate: c.rate,
    iva: c.vat,
    totalRequerido,
    saldoDisponible: saldo,
    saldoAUsar,
    restante,
    procesamiento: s?.processingCharge ?? 0,
    procesamientoIva: s?.processingVat ?? 0,
    aPagar: s?.clientPays ?? 0,
  };
}

/**
 * Acredita saldo a favor de un usuario.
 *
 * Lee el saldo con `FOR UPDATE` y escribe dentro de la misma transaccion. El
 * patron sin bloqueo -- leer el saldo, sumarle, guardarlo -- pierde plata si dos
 * procesos corren a la vez: los dos leen el mismo saldo previo y el segundo
 * pisa al primero. Con un solo acreditamiento por cotizacion es improbable,
 * pero es exactamente el tipo de error que no se detecta hasta que le pasa a
 * alguien y no hay forma de reconstruir cuanto se perdio.
 */
export async function acreditarSaldo(
  userId: string,
  monto: number,
  descripcion: string,
  ref: {
    relatedModel?: string;
    relatedId?: string;
    metadata?: Record<string, any>;
    /** 'refund' (plata que vuelve al cliente) o 'payment' (plata que cobra el trabajador). */
    tipo?: 'refund' | 'payment' | 'bonus';
  } = {},
): Promise<void> {
  if (!(monto > 0)) return;

  const { sequelize } = await import('../config/database.js');
  const { User } = await import('../models/sql/User.model.js');
  const BalanceTransaction = (await import('../models/sql/BalanceTransaction.model.js')).default;

  let descuadre = null as SaldoContraLibro | null;
  // Acreditar o debitar el saldo de un usuario toca SU libro aunque lo dispare otro (el cliente confirma y se le acredita al trabajador):
  // es una operación de sistema. Row Level Security solo le muestra a cada usuario sus propias filas (ver server/db/contextoRls.ts).
  await conSistema(() => sequelize.transaction(async (t) => {
    const user = await User.findByPk(userId, { lock: t.LOCK.UPDATE, transaction: t });
    if (!user) throw new Error(`Usuario ${userId} no encontrado al acreditar saldo`);

    const antes = parseFloat(String((user as any).balanceArs)) || 0;
    const despues = Math.round((antes + monto) * 100) / 100;

    // Un crédito sobre un saldo que no cierra con el libro no se frena (el cliente tiene que recuperar su plata), pero queda avisado.
    descuadre = await avisarSiNoCierra(userId, antes, t);

    await BalanceTransaction.create(
      {
        userId,
        type: ref.tipo || 'refund',
        amount: monto,
        balanceBefore: antes,
        balanceAfter: despues,
        description: descripcion,
        status: 'completed',
        // El modelo no tiene relatedModel/relatedId: van a relatedContractId
        // cuando corresponde y siempre a la metadata, donde la auditoria y el
        // retiro los leen.
        relatedContractId: ref.relatedModel === 'Contract' ? ref.relatedId : undefined,
        metadata: { ...(ref.metadata || {}), relatedModel: ref.relatedModel, relatedId: ref.relatedId },
      } as any,
      { transaction: t },
    );

    (user as any).balanceArs = despues;
    await user.save({ transaction: t });
  }));
  if (descuadre) await avisarDescuadre(userId, descuadre, 'acreditar');
}

export type ResultadoDelCobro = 'anotado' | 'acreditado' | 'ya_estaba' | 'sin_monto';

/**
 * El cobro de quien trabajó: UN SOLO movimiento por contrato, cambie las veces que cambie de estado. Un contrato puede cerrarse, reabrirse (un reclamo que se
 * cierra restaura el estado anterior; un administrador puede cambiarlo) y volver a cerrarse: antes cada cierre anotaba otro movimiento y, en trabajos de varios
 * lugares, volvía a sumar la plata (pagaba dos veces). Todo camino que cierra un contrato anota el cobro por acá.
 *  - `alSaldo` (varios lugares): se acredita UNA vez en su saldo. Si estaba anotado como pendiente, ese mismo movimiento pasa a acreditado.
 *  - Si no (un lugar): queda «pendiente», sin sumar al saldo; «Pagos a trabajadores» lo completa cuando el equipo transfiere.
 * El saldo se bloquea mientras se mira y se escribe: dos cierres a la vez dejan un solo movimiento.
 */
export async function anotarElCobroDelContrato(p: {
  userId: string;
  contractId: string;
  monto: number;
  descripcion: string;
  alSaldo: boolean;
  /** Entre otras cosas `disponibleDesde`: desde cuándo se puede retirar lo acreditado. */
  metadata?: Record<string, any>;
}): Promise<ResultadoDelCobro> {
  if (!(p.monto > 0)) return 'sin_monto';
  const { sequelize } = await import('../config/database.js');
  const { User } = await import('../models/sql/User.model.js');
  const BalanceTransaction = (await import('../models/sql/BalanceTransaction.model.js')).default;

  let descuadre = null as SaldoContraLibro | null;
  const resultado = await conSistema(() => sequelize.transaction(async (t): Promise<ResultadoDelCobro> => {
    const user = await User.findByPk(p.userId, { lock: t.LOCK.UPDATE, transaction: t });
    if (!user) throw new Error(`Usuario ${p.userId} no encontrado al anotar el cobro`);

    const previos: any[] = await BalanceTransaction.findAll({
      where: { userId: p.userId, relatedContractId: p.contractId, type: 'payment', status: { [Op.in]: ['pending', 'completed'] } } as any,
      order: [['createdAt', 'ASC']],
      transaction: t,
    });
    if (previos.some((x) => x.status === 'completed')) return 'ya_estaba';
    const pendiente = previos[0];
    const antes = parseFloat(String((user as any).balanceArs)) || 0;
    const despues = Math.round((antes + p.monto) * 100) / 100;
    const metadata = { ...(pendiente?.metadata || {}), ...(p.metadata || {}), contractId: p.contractId, relatedModel: 'Contract', relatedId: p.contractId };

    if (!p.alSaldo) {
      if (pendiente) return 'ya_estaba';
      await BalanceTransaction.create(
        { userId: p.userId, type: 'payment', amount: p.monto, balanceBefore: antes, balanceAfter: despues, description: p.descripcion, status: 'pending', relatedContractId: p.contractId, metadata } as any,
        { transaction: t },
      );
      return 'anotado';
    }

    descuadre = await avisarSiNoCierra(p.userId, antes, t);
    const datos = { amount: p.monto, balanceBefore: antes, balanceAfter: despues, description: p.descripcion, status: 'completed', metadata };
    if (pendiente) await pendiente.update(datos, { transaction: t });
    else await BalanceTransaction.create({ userId: p.userId, type: 'payment', relatedContractId: p.contractId, ...datos } as any, { transaction: t });
    (user as any).balanceArs = despues;
    await user.save({ transaction: t });
    return 'acreditado';
  }));
  if (descuadre) await avisarDescuadre(p.userId, descuadre, 'acreditar');
  return resultado;
}

/**
 * Anota plata que el cliente va a tener a favor pero que TODAVÍA NO ES SUYA: la del pago original sigue en Mercado Pago y no llegó a la cuenta de la
 * plataforma. Queda como asiento «pending» del libro, con `metadata.pendienteDeLiquidacion` y la fecha en `disponibleDesde`: no suma al saldo, no se
 * puede usar ni retirar. `liquidarSaldoPendiente` lo pasa a «completed» cuando llega esa fecha, y recién ahí el cliente lo tiene en su saldo.
 *
 * `balanceBefore`/`balanceAfter` guardan el saldo proyectado (el modelo exige que cierren con el monto); se corrigen con los reales al liquidar.
 */
export async function acreditarSaldoPendiente(
  userId: string,
  monto: number,
  descripcion: string,
  ref: { relatedModel?: string; relatedId?: string; metadata: Record<string, any> & { disponibleDesde: string } },
): Promise<string | null> {
  if (!(monto > 0)) return null;

  const { sequelize } = await import('../config/database.js');
  const { User } = await import('../models/sql/User.model.js');
  const BalanceTransaction = (await import('../models/sql/BalanceTransaction.model.js')).default;

  return conSistema(() => sequelize.transaction(async (t) => {
    const user = await User.findByPk(userId, { lock: t.LOCK.UPDATE, transaction: t });
    if (!user) throw new Error(`Usuario ${userId} no encontrado al anotar saldo pendiente`);
    const saldo = parseFloat(String((user as any).balanceArs)) || 0;
    const fila = await BalanceTransaction.create(
      {
        userId,
        type: 'refund',
        amount: monto,
        balanceBefore: saldo,
        balanceAfter: Math.round((saldo + monto) * 100) / 100,
        description: descripcion,
        status: 'pending',
        relatedContractId: ref.relatedModel === 'Contract' ? ref.relatedId : undefined,
        metadata: { ...ref.metadata, pendienteDeLiquidacion: true, relatedModel: ref.relatedModel, relatedId: ref.relatedId },
      } as any,
      { transaction: t },
    );
    return String((fila as any).id);
  }));
}

/** ¿Todavía falta para esa fecha (ISO)? Sin fecha, no falta nada. */
export const faltaParaLiberar = (disponibleDesde?: string | null, ahora: Date = new Date()): boolean => !!disponibleDesde && new Date(disponibleDesde).getTime() > ahora.getTime();

export interface ResultadoDeLaDevolucion {
  /** true = quedó a favor PENDIENTE (no está en el saldo); false = ya es saldo. */
  pendiente: boolean;
  /** Cuándo pasa a ser saldo, si es pendiente (ISO). */
  disponibleDesde?: string;
}

/**
 * Le devuelve plata a un cliente. Si el pago original TODAVÍA está en Mercado Pago (`metadata.disponibleDesde` es futura) la plata no está en la cuenta
 * de la plataforma: el cliente la ve a su favor, PENDIENTE, y no la puede usar ni retirar hasta esa fecha (`acreditarSaldoPendiente`; la pasa a saldo
 * `liquidarSaldoPendiente`). Si el pago ya está liberado (o no pasó por Mercado Pago) es saldo en el momento. Regla del dueño: si el dinero no está en
 * la cuenta de DOAPP, el cliente tampoco puede usarlo como saldo.
 *
 * Todo crédito de devolución tiene que pasar su `disponibleDesde`: sin él se toma como ya liberado (lo vigila tests/todoCreditoTieneFechaDeLiberacion).
 */
export async function acreditarDevolucion(
  userId: string,
  monto: number,
  descripcion: string,
  ref: { relatedModel?: string; relatedId?: string; metadata?: Record<string, any> } = {},
): Promise<ResultadoDeLaDevolucion> {
  if (!(monto > 0)) return { pendiente: false };
  const desde = typeof ref.metadata?.disponibleDesde === 'string' ? (ref.metadata.disponibleDesde as string) : undefined;
  if (faltaParaLiberar(desde)) {
    await acreditarSaldoPendiente(userId, monto, descripcion, { relatedModel: ref.relatedModel, relatedId: ref.relatedId, metadata: { ...(ref.metadata || {}), disponibleDesde: desde as string } });
    return { pendiente: true, disponibleDesde: desde };
  }
  // sin-espera: el pago original ya está liberado (o no pasó por Mercado Pago): la plata existe en la cuenta de la plataforma, es saldo en el momento.
  await acreditarSaldo(userId, monto, descripcion, { ...ref, tipo: 'refund' });
  return { pendiente: false };
}

/** Cómo se le dice al cliente lo que quedó a su favor: saldo ya, o pendiente hasta su fecha (spec 009: fin pactado + días de reclamo, o la liberación de Mercado Pago si es posterior). */
export function fraseDelAFavor(monto: number, r: ResultadoDeLaDevolucion): string {
  const m = `$${Number(monto || 0).toLocaleString('es-AR')}`;
  return r.pendiente && r.disponibleDesde
    ? `Quedaron ${m} a tu favor, PENDIENTES de liquidar: todavía no son tuyos. Pasan a tu saldo el ${new Date(r.disponibleDesde).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}: recién ahí los podés usar en la app o retirar.`
    : `Se acreditaron ${m} a tu saldo.`;
}

export type ResultadoDeLiquidacion =
  | { liquidado: true; monto: number; userId: string }
  | { liquidado: false; motivo: 'no_pendiente' | 'todavia_no' | 'pago_en_problemas'; detalle?: string; userId?: string; monto?: number };

/** Estados de un pago a cuya plata ya no se le puede dar por buena: se devolvió, se cayó o se contracargó. */
const PAGO_SIN_PLATA = ['refunded', 'failed', 'cancelled', 'rejected', 'disputed'];

/**
 * Pasa a saldo un asiento pendiente cuya fecha llegó: el pago original ya está liberado, la plata aparece en la cuenta de la plataforma y recién ahora
 * el cliente la tiene. Si el pago original se devolvió, se cayó o tiene un reembolso, NO se acredita (daría la misma plata dos veces): el asiento queda
 * marcado como bloqueado para que lo resuelva una persona. Idempotente: un asiento ya liquidado no se toca.
 */
export async function liquidarSaldoPendiente(asientoId: string, ahora: Date = new Date()): Promise<ResultadoDeLiquidacion> {
  const { sequelize } = await import('../config/database.js');
  const { User } = await import('../models/sql/User.model.js');
  const { Payment } = await import('../models/sql/Payment.model.js');
  const BalanceTransaction = (await import('../models/sql/BalanceTransaction.model.js')).default;

  let descuadre = null as SaldoContraLibro | null;
  const resultado = await conSistema(() => sequelize.transaction(async (t): Promise<ResultadoDeLiquidacion> => {
    // Primero la fila del usuario y después la del asiento: es el orden en que bloquean acreditarSaldo y debitarSaldo.
    const previo = await BalanceTransaction.findByPk(asientoId, { transaction: t });
    if (!previo) return { liquidado: false, motivo: 'no_pendiente' };
    const user = await User.findByPk(String((previo as any).userId), { lock: t.LOCK.UPDATE, transaction: t });
    const fila: any = await BalanceTransaction.findByPk(asientoId, { lock: t.LOCK.UPDATE, transaction: t });
    const meta = (fila?.metadata || {}) as Record<string, any>;
    if (!user || !fila || fila.status !== 'pending' || meta.pendienteDeLiquidacion !== true) return { liquidado: false, motivo: 'no_pendiente' };

    const monto = Math.round((Number(fila.amount) || 0) * 100) / 100;
    const userId = String(fila.userId);
    const desde = meta.disponibleDesde ? new Date(meta.disponibleDesde).getTime() : 0;
    if (desde > ahora.getTime()) return { liquidado: false, motivo: 'todavia_no', userId, monto };
    if (meta.bloqueada) return { liquidado: false, motivo: 'pago_en_problemas', detalle: String(meta.bloqueada.motivo || ''), userId, monto };

    // El pago del que sale la plata: el de la publicación (`pagoId`) o el del contrato (`pagoOrigenId`; no se llama `pagoId` para que no se lo confunda
    // con la devolución de una publicación cancelada, que `publicacionDevuelta` busca por ese nombre).
    const pagoDeOrigen = meta.pagoId || meta.pagoOrigenId;
    if (pagoDeOrigen) {
      const pago: any = await Payment.findByPk(String(pagoDeOrigen), { attributes: ['id', 'status', 'refundedAmount'], transaction: t });
      const motivo = !pago ? 'el pago original ya no existe' : PAGO_SIN_PLATA.includes(String(pago.status)) ? `el pago original está ${pago.status}` : Number(pago.refundedAmount) > 0 ? 'el pago original tiene un reembolso' : '';
      if (motivo) {
        await fila.update({ metadata: { ...meta, bloqueada: { motivo, el: ahora.toISOString() } } }, { transaction: t });
        return { liquidado: false, motivo: 'pago_en_problemas', detalle: motivo, userId, monto };
      }
    }

    const antes = parseFloat(String((user as any).balanceArs)) || 0;
    const despues = Math.round((antes + monto) * 100) / 100;
    descuadre = await avisarSiNoCierra(userId, antes, t);
    await fila.update(
      { status: 'completed', balanceBefore: antes, balanceAfter: despues, metadata: { ...meta, pendienteDeLiquidacion: false, liquidadoEl: ahora.toISOString() } },
      { transaction: t },
    );
    (user as any).balanceArs = despues;
    await user.save({ transaction: t });
    // Una publicación cancelada sin trabajador: su devolución sirve para volver a publicarla, pero solo desde que es saldo de verdad. Y solo si la
    // publicación sigue sin pagarse de nuevo: si el cliente ya la pagó otra vez (es otro pago), este saldo es libre, no está vinculado a nada.
    if (meta.vincularAlLiquidar === true && meta.jobId) {
      const { Job } = await import('../models/sql/Job.model.js');
      const trabajo: any = await Job.findByPk(String(meta.jobId), { attributes: ['id', 'status', 'publicationPaymentId'], transaction: t });
      const sigueSinRepagar = !!trabajo && (!meta.pagoId || String(trabajo.publicationPaymentId || '') === String(meta.pagoId));
      if (sigueSinRepagar && ['cancelled', 'pending_payment'].includes(String(trabajo.status))) {
        await Job.update({ publicationCredit: monto } as never, { where: { id: String(meta.jobId) }, transaction: t });
      }
    }
    return { liquidado: true, monto, userId };
  }));
  if (descuadre) await avisarDescuadre((resultado as any).userId, descuadre, 'acreditar');
  return resultado;
}

/**
 * Compara el saldo con la suma de los asientos del usuario. Devuelve el descuadre si lo hay, o null si cierra.
 * Se llama dentro de la transacción que ya bloqueó la fila del usuario.
 */
async function avisarSiNoCierra(userId: string, saldo: number, t: unknown): Promise<SaldoContraLibro | null> {
  const r = await comprobarSaldoContraLibro(userId, saldo, t);
  return r.cierra ? null : r;
}

async function avisarDescuadre(userId: string, d: SaldoContraLibro, que: 'acreditar' | 'debitar'): Promise<void> {
  await avisarProblemasDeDinero(
    [{ codigo: 'SALDO-NO-CIERRA-LIBRO', detalle: `al ${que} saldo: ${detalleDeSaldoContraLibro(userId, d)}` }],
    { titulo: 'El saldo de un usuario no cierra con sus movimientos', userId, relatedModel: 'User', relatedId: userId },
  );
}

/**
 * Debita saldo de un usuario para pagar algo dentro de la app (una publicacion,
 * un aumento de precio). Mismo bloqueo de fila que acreditarSaldo, y siempre
 * con asiento: un saldo que baja sin asiento es plata que despues nadie puede
 * explicar, y es como se rompio la conciliacion de saldos mas de una vez.
 *
 * Falla si no alcanza: quien llama tiene que haber verificado antes y cobrar
 * la diferencia por la pasarela.
 */
export async function debitarSaldo(
  userId: string,
  monto: number,
  descripcion: string,
  ref: {
    relatedModel?: string;
    relatedId?: string;
    metadata?: Record<string, any>;
    /**
     * Qué tipo de salida es. Por defecto 'adjustment' (pago con saldo dentro
     * de la app). Un retiro a un CBU tiene que decir 'withdrawal': es lo que
     * mira el resumen del usuario y la auditoría para distinguir la plata que
     * se usó adentro de la que se fue de la plataforma.
     */
    tipo?: 'adjustment' | 'withdrawal' | 'payment';
    /**
     * Si ya hay un asiento de este usuario y de este tipo con `metadata[campo] === valor`, NO se descuenta otra vez (devuelve false). Se mira con la
     * fila del usuario ya bloqueada, así dos pedidos a la vez no descuentan los dos. Es lo que hace seguro completar un retiro dos veces.
     */
    unicoPorMetadata?: { campo: string; valor: string };
  } = {},
): Promise<boolean> {
  if (!(monto > 0)) return false;

  const { sequelize } = await import('../config/database.js');
  const { User } = await import('../models/sql/User.model.js');
  const BalanceTransaction = (await import('../models/sql/BalanceTransaction.model.js')).default;

  let descuadre = null as SaldoContraLibro | null;
  let debitado = true;
  // Acreditar o debitar el saldo de un usuario toca SU libro aunque lo dispare otro (el cliente confirma y se le acredita al trabajador):
  // es una operación de sistema. Row Level Security solo le muestra a cada usuario sus propias filas (ver server/db/contextoRls.ts).
  await conSistema(() => sequelize.transaction(async (t) => {
    const user = await User.findByPk(userId, { lock: t.LOCK.UPDATE, transaction: t });
    if (!user) throw new Error(`Usuario ${userId} no encontrado al debitar saldo`);

    if (ref.unicoPorMetadata) {
      const yaDebitado = await BalanceTransaction.findOne({
        where: { userId, type: ref.tipo || 'adjustment', metadata: { [ref.unicoPorMetadata.campo]: ref.unicoPorMetadata.valor } } as any,
        attributes: ['id'],
        transaction: t,
      });
      if (yaDebitado) {
        debitado = false;
        return;
      }
    }

    const antes = parseFloat(String((user as any).balanceArs)) || 0;
    if (antes + 0.005 < monto) throw new Error(`Saldo insuficiente: tiene ${antes}, se necesitan ${monto}`);
    // Lo que un administrador ya APROBÓ para retirar (y todavía no se descontó) no se puede gastar en otra cosa: el retiro se paga con eso.
    // Un retiro, en cambio, sí descuenta de lo suyo. Lo pedido y sin aprobar sí se puede usar: ver cancelarRetirosSinSaldo (abajo).
    if (ref.tipo !== 'withdrawal') {
      const { reservadoEnRetiros } = await import('./saldoReservado.js');
      const reservado = await reservadoEnRetiros(userId, t);
      if (reservado > 0 && antes - reservado + 0.005 < monto) {
        throw new Error(`Saldo insuficiente: de tus $${antes.toLocaleString('es-AR')}, $${reservado.toLocaleString('es-AR')} están reservados para un retiro ya aprobado. Podés usar $${Math.max(0, antes - reservado).toLocaleString('es-AR')}.`);
      }
    }
    const despues = Math.round((antes - monto) * 100) / 100;

    // Un retiro SACA plata de la plataforma: no se ejecuta sobre un saldo que no cierra con el libro. Pagar algo dentro de la app no se
    // frena (no sale plata), pero queda avisado.
    descuadre = await avisarSiNoCierra(userId, antes, t);
    if (descuadre && ref.tipo === 'withdrawal') {
      throw new ErrorDeDinero('SALDO-NO-CIERRA-LIBRO', detalleDeSaldoContraLibro(userId, descuadre));
    }

    await BalanceTransaction.create(
      {
        userId,
        type: ref.tipo || 'adjustment',
        amount: -monto,
        balanceBefore: antes,
        balanceAfter: despues,
        description: descripcion,
        status: 'completed',
        relatedContractId: ref.relatedModel === 'Contract' ? ref.relatedId : undefined,
        metadata: {
          origen: ref.tipo === 'withdrawal' ? 'retiro' : 'pago_con_saldo',
          ...(ref.metadata || {}),
          relatedModel: ref.relatedModel,
          relatedId: ref.relatedId,
        },
      } as any,
      { transaction: t },
    );

    (user as any).balanceArs = despues;
    await user.save({ transaction: t });
  }));
  if (descuadre) await avisarDescuadre(userId, descuadre, 'debitar');

  // Se usó saldo que estaba pedido para un retiro sin aprobar: ese retiro ya no tiene con qué pagarse, se cancela y se avisa.
  if (ref.tipo !== 'withdrawal') {
    try {
      const { cancelarRetirosSinSaldo } = await import('./saldoReservado.js');
      await cancelarRetirosSinSaldo(userId);
    } catch (e: any) {
      console.error('No se pudieron revisar los retiros pendientes después de usar saldo:', e?.message);
    }
  }
  return debitado;
}

/**
 * Confirma el pago de una cotizacion y recien ahi selecciona al trabajador.
 *
 * El orden es deliberado y es lo unico que hace que el sistema sea honesto: el
 * trabajador queda comprometido cuando la plata esta, no cuando el cliente dice
 * que la va a poner. Antes de esto, aceptar era gratis y el trabajador podia
 * quedar seleccionado en un contrato que nunca se pagaba.
 *
 * Es idempotente: la pasarela reintenta los webhooks, y aprobar dos veces la
 * misma cotizacion crearia dos contratos. La aprobacion en si ya devuelve el
 * contrato existente si la propuesta esta aprobada, y acá se corta antes.
 */
export async function confirmarPagoDeCotizacion(
  proposalId: string,
  montoAcordado: number,
): Promise<{ ok: boolean; contractId?: string; motivo?: string }> {
  const { Proposal } = await import('../models/sql/Proposal.model.js');
  const { approveProposalHandler } = await import('../routes/proposals.js');

  const proposal = await Proposal.findByPk(proposalId);
  if (!proposal) return { ok: false, motivo: 'propuesta inexistente' };
  if ((proposal as any).status === 'approved') {
    return { ok: true, motivo: 'ya estaba aprobada' };
  }

  const job = await Job.findByPk((proposal as any).jobId);
  if (!job) return { ok: false, motivo: 'trabajo inexistente' };

  // El precio acordado pasa a ser el precio del trabajo y queda pagado. Sin
  // esto, settleQuote volveria a pedir la misma diferencia que se acaba de
  // cobrar y la aprobacion rebotaria con un 402 eterno. Si el trabajo ya tiene
  // contratos (otro trabajador de un trabajo para varios) o devolvió algo al
  // saldo, el presupuesto pagado es eso MÁS lo acordado ahora: pisarlo con el
  // acordado solo dejaría sin respaldo a los demás.
  job.price = (await presupuestoContratado(String(job.id))) + (await presupuestoDevuelto(String(job.id))) + montoAcordado;
  (job as any).publicationPaid = true;
  (job as any).publicationPaidAt = new Date();
  await job.save();

  // Se reusa el handler de la ruta en vez de repetir la creacion del contrato.
  // El res falso captura la respuesta: el webhook no tiene a quien contestarle,
  // pero si necesita saber si salio bien.
  const captura: { status: number; body: any } = { status: 0, body: null };
  const resFalso: any = {
    status(n: number) { captura.status = n; return this; },
    json(b: any) { captura.body = b; if (!captura.status) captura.status = 200; return this; },
  };

  await approveProposalHandler(
    { params: { id: proposalId }, body: {}, user: { id: (job as any).clientId } } as any,
    resFalso,
  );

  if (captura.status >= 400) {
    return { ok: false, motivo: captura.body?.message || `error ${captura.status}` };
  }
  return { ok: true, contractId: captura.body?.contractId };
}

/**
 * El cliente pago pero el trabajador no puede hacerlo.
 *
 * Pasa, y no es culpa de nadie: se enfermo, le salio otra cosa, se le rompio la
 * camioneta. Lo importante es que la plata ya esta cobrada, asi que no alcanza
 * con cancelar y listo -- hay que decidir que se hace con ella.
 *
 * Dos salidas, y las elige el cliente porque es su plata:
 *
 *   'liberar'  se libera el puesto y el trabajo vuelve al muro con el precio ya
 *              acordado y pagado. Otro trabajador puede tomarlo por ese mismo
 *              monto sin que el cliente pague nada mas ni vuelva a pasar por la
 *              pasarela. Es la salida barata para los dos: la plata no se mueve.
 *
 *   'parcial'  igual que 'liberar' pero republicando por menos. El cliente
 *              aprendio algo mientras cotizaba -- que el trabajo se consigue por
 *              80.000 y no por 100.000 -- y no tiene por que dejar los 20.000
 *              inmovilizados esperando a que aparezca alguien que cobre de mas.
 *              La diferencia le queda a favor y el trabajo sigue publicado.
 *
 *   'saldo'    la plata vuelve entera al saldo del cliente. Usarla dentro de la
 *              app no cuesta nada; si la quiere en el banco, paga el costo de
 *              pasarela como cualquier devolucion, porque DOAPP tampoco lo
 *              recupera.
 *
 * El trabajador que no pudo no se penaliza acá: eso lo decide la reputacion y,
 * si hubo mala fe, una disputa. Un sistema que castiga automaticamente al que
 * avisa consigue que la proxima vez no avise.
 */
export async function trabajadorNoDisponible(
  contractId: string,
  opcion: 'liberar' | 'parcial' | 'saldo',
  motivo: string,
  nuevoPrecio?: number,
): Promise<{ ok: boolean; motivo?: string; aFavor?: number; precioPublicado?: number; pendienteHasta?: string | null }> {
  const { sequelize } = await import('../config/database.js');
  const { Contract } = await import('../models/sql/Contract.model.js');
  const { Proposal } = await import('../models/sql/Proposal.model.js');
  const { Notification } = await import('../models/sql/Notification.model.js');

  const contract = await Contract.findByPk(contractId);
  if (!contract) return { ok: false, motivo: 'contrato inexistente' };

  // Un trabajo ya ENTREGADO no se resuelve por acá: hay trabajo hecho que
  // valorar y eso es una disputa, no un trámite. Un trabajo en curso que el
  // trabajador abandona sí: el que se baja a mitad de camino renuncia a lo
  // hecho (le corre la escalera) y el cliente decide qué hacer con su plata,
  // igual que si se hubiera bajado antes de empezar.
  const yaEntregado = ['awaiting_confirmation', 'completed'].includes(String(contract.status));
  if (yaEntregado) {
    return { ok: false, motivo: 'el trabajo ya fue entregado: si hay un problema, corresponde un reclamo' };
  }

  const job = await Job.findByPk(contract.jobId);
  if (!job) return { ok: false, motivo: 'trabajo inexistente' };

  const doerId = String(contract.doerId);
  const montoPagado = Number(contract.price) || 0;

  // Cuanto se republica y cuanto vuelve al cliente. Sólo 'parcial' los separa.
  let precioNuevo = montoPagado;
  let aFavor = 0;

  if (opcion === 'parcial') {
    precioNuevo = Number(nuevoPrecio) || 0;
    if (precioNuevo <= 0 || precioNuevo >= montoPagado) {
      return {
        ok: false,
        motivo: `El nuevo precio tiene que ser mayor a cero y menor a $${montoPagado.toLocaleString('es-AR')}. Si no querés bajarlo, elegí dejarlo publicado como está.`,
      };
    }
    aFavor = Math.round((montoPagado - precioNuevo) * 100) / 100;
  } else if (opcion === 'saldo') {
    aFavor = montoPagado;
  }

  // El contrato se cierra en los dos casos; lo que cambia es que pasa con la
  // publicacion y con la plata. Va en una transaccion porque dejar el contrato
  // cancelado y el trabajo sin reabrir seria perder el puesto y la plata a la vez.
  await sequelize.transaction(async (t) => {
    contract.status = 'cancelled';
    (contract as any).cancellationReason = `Trabajador no disponible: ${motivo}`;
    // Quien cancela queda registrado: es lo que alimenta la escalera de
    // penalidades. Sin esto la cancelacion no le cuenta a nadie.
    (contract as any).cancelledBy = doerId;
    await contract.save({ transaction: t });

    // La propuesta vuelve a estar disponible o queda rechazada segun la salida.
    await Proposal.update(
      { status: opcion === 'liberar' ? 'pending' : 'rejected' } as any,
      { where: { jobId: job.id, freelancerId: doerId }, transaction: t },
    );

    // El trabajador sale de la lista de seleccionados en ambos casos.
    const seleccionados: string[] = ((job as any).selectedWorkers || []).filter(
      (w: string) => String(w) !== doerId,
    );
    (job as any).selectedWorkers = seleccionados;
    job.changed('selectedWorkers', true);
    if (String((job as any).doerId) === doerId) (job as any).doerId = seleccionados[0] || null;

    if (opcion === 'saldo') {
      job.status = 'cancelled';
    } else {
      // El trabajo vuelve al muro con el precio ya pagado. publicationPaid queda
      // en true a proposito: eso es lo que hace que el proximo trabajador entre
      // sin que el cliente vuelva a pagar.
      job.status = 'open';
      (job as any).pausedForInactivityAt = null;
      // En 'parcial' se republica por menos: el precio del trabajo baja y la
      // diferencia sale del escrow hacia el saldo. Sigue estando pago, porque
      // lo que queda retenido alcanza y sobra para el precio nuevo.
      job.price = precioNuevo;
    }
    await job.save({ transaction: t });
  });

  let pendienteHasta: string | null = null;
  let resultadoDeLaDevolucion: ResultadoDeLaDevolucion = { pendiente: false };
  if (aFavor > 0) {
    // Lo que vuelve es el precio (o la diferencia), sin retencion al retirar:
    // la comision ya se retuvo en el acto porque hubo un trabajador
    // seleccionado (T&C 7.5), y el procesamiento lo pago el cliente al pagar.
    // Transferir a un CBU no tiene costo.
    //
    // Fuera de la transaccion porque acreditarSaldo abre la suya con su propio
    // bloqueo de fila. Si fallara acá, el contrato ya quedo cancelado y el
    // saldo no se acredito: por eso se avisa a administracion y no se traga.
    try {
      // Si el pago del contrato todavía está en Mercado Pago, lo que vuelve queda a favor PENDIENTE: pasa al saldo cuando lo libere.
      const liberacion = await (await import('./liberacionDeSaldo.js')).liberacionDelPagoDelContrato(String(contract.id));
      const devolucion = await acreditarDevolucion(
        String(contract.clientId),
        aFavor,
        opcion === 'parcial'
          ? `Diferencia por republicar "${job.title}" a $${precioNuevo.toLocaleString('es-AR')}`
          : `Devolución por trabajador no disponible: ${job.title}`,
        {
          relatedModel: 'Contract',
          relatedId: contract.id,
          metadata: {
            origen: 'cancelacion',
            jobId: job.id,
            motivo: 'trabajador_no_disponible',
            alRetirar: { comision: 0 },
            // Hasta cuándo espera a Mercado Pago (si esa fecha todavía no pasó, es a favor pendiente y no saldo).
            disponibleDesde: liberacion.disponibleDesde,
            pagoOrigenId: liberacion.pagoId,
          },
        },
      );
      resultadoDeLaDevolucion = devolucion;
      if (devolucion.pendiente) pendienteHasta = devolucion.disponibleDesde ?? null;
    } catch (e: any) {
      return { ok: false, motivo: `contrato cancelado pero el saldo no se acredito: ${e.message}` };
    }
  }

  const mensajePorOpcion = {
    liberar: `"${job.title}" volvió a estar publicado con el precio que ya abonaste. Otro trabajador puede tomarlo por ese mismo monto sin que pagues nada más.`,
    parcial: `"${job.title}" volvió a estar publicado a $${precioNuevo.toLocaleString('es-AR')}. ${fraseDelAFavor(aFavor, resultadoDeLaDevolucion)}`,
    saldo: pendienteHasta
      ? fraseDelAFavor(aFavor, resultadoDeLaDevolucion)
      : `Se acreditaron $${aFavor.toLocaleString('es-AR')} a tu saldo. Podés usarlos en la app o pedir su transferencia al banco; ninguna de las dos tiene costo.`,
  };

  await Notification.create({
    recipientId: contract.clientId,
    type: opcion === 'saldo' ? 'info' : 'warning',
    category: 'contracts',
    title: 'El trabajador no puede realizar el trabajo',
    message: mensajePorOpcion[opcion],
    relatedModel: 'Job',
    relatedId: job.id,
    sentVia: ['in_app'],
  } as any);

  // La escalera de penalidades corre despues de que todo lo demas quedo
  // resuelto: si fallara, el cliente ya tiene su trabajo republicado o su
  // saldo, que es lo que importa. Un error en la penalidad no puede dejar al
  // cliente sin salida.
  try {
    const { aplicarEscalera } = await import('./cancellationLadder.js');
    await aplicarEscalera(doerId, String(contract.id));
  } catch (e: any) {
    console.error('No se pudo aplicar la escalera de cancelaciones:', e.message);
  }

  return { ok: true, aFavor, precioPublicado: opcion === 'saldo' ? 0 : precioNuevo, pendienteHasta };
}

/**
 * Dias habiles entre dos fechas, sin contar feriados.
 *
 * No se contemplan los feriados argentinos a proposito: mantener ese calendario
 * al dia es trabajo permanente, y para pausar una publicacion la diferencia de
 * uno o dos dias no cambia nada. Si alguna vez importa, se agrega acá y el
 * resto del sistema no se entera.
 */
export function diasHabilesDesde(desde: Date, hasta: Date = new Date()): number {
  const a = new Date(desde);
  a.setHours(0, 0, 0, 0);
  const b = new Date(hasta);
  b.setHours(0, 0, 0, 0);
  if (b <= a) return 0;

  let dias = 0;
  const cursor = new Date(a);
  while (cursor < b) {
    cursor.setDate(cursor.getDate() + 1);
    const d = cursor.getDay();
    if (d !== 0 && d !== 6) dias++;
  }
  return dias;
}

/**
 * A los cuantos dias habiles sin postulacion aceptada el tablero del panel marca una publicacion como trabada.
 * El numero vive en shared/constants/policies.ts.
 */
export const DIAS_HABILES_PARA_MARCAR_TRABADA = POLITICAS.DIAS_HABILES_PARA_MARCAR_TRABADA;

/**
 * Una cotización pagada que un ADMINISTRADOR acredita (transferencia, comprobante cargado por el equipo): se concreta igual que cuando la acredita
 * Mercado Pago. Queda elegido el trabajador, nace el contrato y el pago pasa a la garantía de ese contrato. Antes solo lo hacía el aviso de Mercado
 * Pago; aprobado desde el panel, el pago quedaba «verificado» sin contrato y la propuesta pendiente (caso 18 de la regresión, 2026-12-23).
 *
 * Sirve también para los que ya quedaron así (`verified`, sin contrato). Es idempotente: si la propuesta ya estaba aprobada, solo vincula el pago.
 */
export async function concretarCotizacionPagada(
  pagoId: string,
  adminId: string,
): Promise<{ ok: boolean; contractId?: string; motivo?: string }> {
  const { Payment } = await import('../models/sql/Payment.model.js');
  const { Contract } = await import('../models/sql/Contract.model.js');
  const { Proposal } = await import('../models/sql/Proposal.model.js');
  const pago: any = await Payment.findByPk(pagoId);
  const info = pago?.metadata?.tipo === 'aceptacion_cotizacion' ? pago.metadata : null;
  if (!pago || !info?.proposalId) return { ok: false, motivo: 'No es el pago de una cotización.' };
  if (pago.contractId) return { ok: true, contractId: String(pago.contractId), motivo: 'ya tenía contrato' };

  const r = await confirmarPagoDeCotizacion(String(info.proposalId), Number(info.montoAcordado) || 0);
  if (!r.ok) {
    await pago.update({ metadata: { ...(pago.metadata || {}), cotizacionSinContrato: r.motivo ?? 'No se pudo crear el contrato.' } });
    return r;
  }
  // El contrato de esa propuesta (recién creado o el que ya estaba).
  const propuesta: any = await Proposal.findByPk(String(info.proposalId), { attributes: ['id', 'jobId', 'freelancerId'] });
  // Si la propuesta ya estaba aprobada, su contrato se busca, pero sin adivinar: con más de uno posible el pago queda suelto para que lo vincule una persona.
  let contrato: any = r.contractId ? await Contract.findByPk(r.contractId) : null;
  if (!contrato && propuesta) {
    const posibles: any[] = await Contract.findAll({ where: { jobId: propuesta.jobId, doerId: propuesta.freelancerId, clientId: pago.payerId } as any });
    contrato = posibles.length === 1 ? posibles[0] : null;
  }
  if (!contrato) {
    const motivo = 'Se aprobó la propuesta pero no hay un único contrato al que vincular el pago.';
    await pago.update({ metadata: { ...(pago.metadata || {}), cotizacionSinContrato: motivo } });
    return { ok: false, motivo };
  }

  const [filas] = await Payment.update(
    {
      contractId: contrato.id,
      status: 'held_escrow',
      escrowVerifiedBy: adminId,
      escrowVerifiedAt: new Date(),
      metadata: { ...(pago.metadata || {}), cotizacionSinContrato: null },
    } as any,
    { where: { id: pago.id, contractId: null } as any },
  );
  if (filas > 0) {
    contrato.escrowStatus = 'held_escrow';
    contrato.paymentStatus = 'escrow';
    contrato.paymentDate = new Date();
    await contrato.save();
  }
  return { ok: true, contractId: String(contrato.id) };
}
