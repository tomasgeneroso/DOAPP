/**
 * QA de staging, caso 7 (pedido del dueño, 2026-12-21). Una publicación sin ningún pago (el cliente eligió «Pagar y publicar después» y
 * transfirió sin tocar «Ya pagué») no tenía qué aprobar. El administrador registra la transferencia: se calcula el costo igual que cuando el
 * cliente la inicia (`POST /api/payments/create-order`, rama de la transferencia), se crea el pago a nombre del cliente esperando el
 * comprobante, y se aprueba como cualquier otra transferencia (T18e), con el comprobante obligatorio (D4).
 *
 * No publica nada por sí solo: solo crea el pago que faltaba.
 */
import { sequelize } from '../config/database.js';
import { Job } from '../models/sql/Job.model.js';
import { User } from '../models/sql/User.model.js';
import { Payment } from '../models/sql/Payment.model.js';
import { splitFees } from '../../shared/pricing/processingCost.js';
import { comisionDePublicacion, gastarCupoDeExencion, devolverCupoDeExencion } from './exencionDeComision.js';
import { MEDIOS_CON_COMPROBANTE_OBLIGATORIO, ESTADOS_DEL_PAGO_QUE_SE_APRUEBAN } from '../../shared/pagos/aprobacionConComprobante.js';

export interface CostoDeLaPublicacion {
  precio: number;
  comision: number;
  comisionRate: number;
  procesamiento: number;
  iva: number;
  total: number;
}

export class ErrorDeRegistro extends Error {
  constructor(public estado: number, public code: string, mensaje: string) {
    super(mensaje);
  }
}

const ESPERAN_EL_PAGO = ['draft', 'pending_payment'];

async function verificar(job: any): Promise<void> {
  if (!job) throw new ErrorDeRegistro(404, 'PUBLICACION_NO_ENCONTRADA', 'Publicación no encontrada');
  if (job.publicationPaid) throw new ErrorDeRegistro(409, 'YA_PAGADA', 'Esta publicación ya está pagada.');
  if (job.cancellationRequestedAt) {
    throw new ErrorDeRegistro(409, 'CANCELACION_PEDIDA', 'El cliente pidió cancelar esta publicación: no se registra el pago. Resolvé la cancelación.');
  }
  if (!ESPERAN_EL_PAGO.includes(String(job.status))) {
    throw new ErrorDeRegistro(409, 'PUBLICACION_NO_ESPERA_EL_PAGO', `La publicación está "${job.status}": no espera el pago.`);
  }
  if (job.publicationPaymentId) {
    const pago: any = await Payment.findByPk(job.publicationPaymentId, { attributes: ['id', 'paymentMethod', 'status'] });
    if (pago && MEDIOS_CON_COMPROBANTE_OBLIGATORIO.includes(String(pago.paymentMethod)) && ESTADOS_DEL_PAGO_QUE_SE_APRUEBAN.includes(String(pago.status))) {
      throw new ErrorDeRegistro(409, 'YA_HAY_UN_PAGO_POR_APROBAR', 'Esta publicación ya tiene un pago por transferencia o Binance esperando: usá «Aprobar con comprobante».');
    }
  }
}

/** Lo que pagaría el cliente por transferencia, con la misma cuenta que `create-order`. No gasta el cupo libre de comisión. */
export async function costoDeLaPublicacion(job: any): Promise<{ costo: CostoDeLaPublicacion; gastar: any; cliente: any }> {
  const cliente = await User.findByPk(job.clientId);
  if (!cliente) throw new ErrorDeRegistro(404, 'CLIENTE_NO_ENCONTRADO', 'No se encontró a quien publicó');
  const precio = parseFloat(job.price as any) || 0;
  const { comision, gastar } = await comisionDePublicacion(cliente as any, job, precio);
  const split = splitFees(precio, comision.commission, comision.vat);
  return {
    costo: {
      precio,
      comision: comision.commission,
      comisionRate: comision.rate,
      procesamiento: split.processingCharge,
      iva: split.totalVat,
      total: split.clientPays,
    },
    gastar,
    cliente,
  };
}

export async function verCostoParaRegistrar(jobId: string): Promise<CostoDeLaPublicacion> {
  const job: any = await Job.findByPk(jobId);
  await verificar(job);
  return (await costoDeLaPublicacion(job)).costo;
}

/** Crea el pago por transferencia que faltaba. Dos pedidos a la vez crean uno solo (candado por publicación). */
export async function registrarTransferencia(jobId: string, adminId: string): Promise<{ paymentId: string; costo: CostoDeLaPublicacion; titulo: string }> {
  return sequelize.transaction(async (t) => {
    await sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:clave))', { replacements: { clave: `pago-de-la-publicacion:${jobId}` }, transaction: t });
    const job: any = await Job.findByPk(jobId, { transaction: t, lock: t.LOCK.UPDATE });
    await verificar(job);
    const { costo, gastar, cliente } = await costoDeLaPublicacion(job);
    if (gastar && !(await gastarCupoDeExencion(cliente, job, gastar))) {
      throw new ErrorDeRegistro(409, 'CUPO_YA_USADO', 'El contrato libre de comisión de este mes se acaba de usar: volvé a abrir la ventana para ver el total actualizado.');
    }
    try {
      const pago: any = await Payment.create({
        contractId: null,
        payerId: job.clientId,
        recipientId: null,
        amount: costo.total,
        currency: 'ARS',
        status: 'pending_verification',
        paymentType: 'job_publication',
        paymentMethod: 'bank_transfer',
        description: `Publicación: ${job.title}`,
        jobId: job.id,
        metadata: { jobId: String(job.id), precioDelTrabajo: costo.precio, registradoDesdeElPanel: true, registradoPor: adminId },
        platformFee: costo.comision,
        platformFeePercentage: costo.comisionRate,
        processingCharge: costo.procesamiento,
        isEscrow: false,
      } as any, { transaction: t });
      job.publicationAmount = costo.total;
      job.publicationPaymentId = pago.id;
      job.status = 'pending_payment';
      await job.save({ transaction: t });
      return { paymentId: String(pago.id), costo, titulo: String(job.title) };
    } catch (e) {
      if (gastar) await devolverCupoDeExencion(cliente, job, gastar).catch(() => undefined);
      throw e;
    }
  });
}
