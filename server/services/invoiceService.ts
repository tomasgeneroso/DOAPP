import { Invoice } from '../models/sql/Invoice.model.js';
import { default as Payment } from '../models/sql/Payment.model.js';
import { default as Contract } from '../models/sql/Contract.model.js';
import { default as WithdrawalRequest } from '../models/sql/WithdrawalRequest.model.js';
import { User } from '../models/sql/User.model.js';
import { Job } from '../models/sql/Job.model.js';
import pdfGenerator from './pdfGenerator.js';
import { Op } from 'sequelize';
import { conSistema } from '../db/contextoRls.js';
import { montoParaElTrabajador } from './payoutAmount.js';
import { pagoQueRespalda } from './liquidacionDelContrato.js';
import { armarComprobanteDelCliente, armarComprobanteDelTrabajador } from '../../shared/pagos/comprobanteDelPago.js';

/**
 * Invoice Service
 * Generates automatic invoices/receipts for all platform payments
 */

/**
 * Generate sequential invoice number: DOAPP-YYYY-NNNNNN
 */
async function getNextInvoiceNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `DOAPP-${year}-`;

  // El último número se mira entre TODAS las facturas: con RLS cada persona ve solo las suyas y repetiría un número.
  const lastInvoice = await conSistema(() => Invoice.findOne({
    where: {
      invoiceNumber: { [Op.like]: `${prefix}%` },
    },
    order: [['invoiceNumber', 'DESC']],
  }));

  let nextNum = 1;
  if (lastInvoice) {
    const lastNum = parseInt(lastInvoice.invoiceNumber.split('-')[2], 10);
    if (!isNaN(lastNum)) nextNum = lastNum + 1;
  }

  return `${prefix}${String(nextNum).padStart(6, '0')}`;
}

/**
 * Generate invoice when a client makes a payment (job publication, contract payment)
 */
export async function generateClientPaymentInvoice(paymentId: string): Promise<Invoice | null> {
  try {
    const payment = await Payment.findByPk(paymentId, {
      include: [
        { model: User, as: 'payer', attributes: ['id', 'name', 'email', 'address', 'legalInfo'] },
        { model: Contract, as: 'contract', include: [{ model: Job, as: 'job', attributes: ['id', 'title'] }] },
      ],
    });

    if (!payment) {
      console.error(`[Invoice] Payment ${paymentId} not found`);
      return null;
    }

    // Don't duplicate invoices
    const existing = await Invoice.findOne({ where: { paymentId, type: 'client_payment' } });
    if (existing) return existing;

    const invoiceNumber = await getNextInvoiceNumber();
    const payer = (payment as any).payer;
    const contract = (payment as any).contract;
    const job = contract?.job;

    const amount = parseFloat(payment.amount as any) || 0;
    const platformFee = parseFloat(payment.platformFee as any) || 0;
    const total = amount;

    // Misma regla que los Términos 7.3 y 7.16: lo que pagó quien contrata es el precio MÁS la comisión, su IVA y el procesamiento (no un descuento).
    const procesamiento = (payment as any).processingCharge;
    const desglose = armarComprobanteDelCliente({
      total: amount,
      comision: platformFee,
      tasaDeComision: parseFloat(payment.platformFeePercentage as any) || null,
      procesamientoSinIva: procesamiento == null ? null : parseFloat(procesamiento as any) || 0,
    });

    // Generate PDF
    const pdfPath = await pdfGenerator.generateInvoice({
      invoiceNumber,
      date: new Date(),
      sellerName: 'DOAPP S.R.L.',
      sellerEmail: 'support@doapparg.com',
      sellerAddress: 'Argentina',
      sellerCuit: process.env.COMPANY_CUIT || '30-12345678-9',
      buyerName: payer?.name || 'Cliente',
      buyerEmail: payer?.email || '',
      buyerAddress: payer?.address?.city || '',
      buyerCuit: payer?.legalInfo?.vatNumber || payer?.legalInfo?.idNumber || '',
      items: [{
        description: job?.title || payment.description || 'Servicio de publicación',
        quantity: 1,
        unitPrice: desglose.precio,
        total: desglose.precio,
      }],
      subtotal: desglose.precio,
      renglones: desglose.suma,
      total,
      currency: payment.currency || 'ARS',
      paymentMethod: payment.paymentMethod || 'mercadopago',
      transactionId: payment.mercadopagoPaymentId || payment.id,
      contractId: payment.contractId || undefined,
      jobTitle: job?.title,
      notes: desglose.nota,
    });

    // Create invoice record
    const invoice = await Invoice.create({
      invoiceNumber,
      type: 'client_payment',
      userId: payment.payerId,
      paymentId: payment.id,
      contractId: payment.contractId || null,
      amount,
      commission: platformFee,
      total,
      currency: payment.currency || 'ARS',
      pdfUrl: pdfPath,
      status: 'generated',
      metadata: {
        jobTitle: job?.title,
        jobId: job?.id,
        paymentMethod: payment.paymentMethod,
        transactionId: payment.mercadopagoPaymentId,
        description: payment.description,
      },
    });

    console.log(`✅ [Invoice] Generated client invoice ${invoiceNumber} for payment ${paymentId}`);
    return invoice;
  } catch (error: any) {
    console.error(`❌ [Invoice] Error generating client invoice:`, error.message);
    return null;
  }
}

/**
 * Generate receipt when platform pays a worker (admin marks payment as completed)
 */
export async function generateWorkerPaymentInvoice(contractId: string): Promise<Invoice | null> {
  try {
    const contract = await Contract.findByPk(contractId, {
      include: [
        { model: User, as: 'doer', attributes: ['id', 'name', 'email', 'address', 'legalInfo'] },
        { model: User, as: 'client', attributes: ['id', 'name', 'email'] },
        { model: Job, as: 'job', attributes: ['id', 'title'] },
      ],
    });

    if (!contract) {
      console.error(`[Invoice] Contract ${contractId} not found`);
      return null;
    }

    // Don't duplicate
    const existing = await Invoice.findOne({ where: { contractId, type: 'worker_payment' } });
    if (existing) return existing;

    const invoiceNumber = await getNextInvoiceNumber();
    const doer = (contract as any).doer;
    const client = (contract as any).client;
    const job = (contract as any).job;

    // Quien trabaja cobra su parte del precio ENTERA (Términos 7.10 y 7.16; `montoParaElTrabajador` es la cuenta del pago real): la comisión y el procesamiento los pagó
    // quien contrató. Esta cuenta restaba la comisión del cobro y el comprobante contradecía lo que de verdad se transfirió.
    const pagoDelContrato = await conSistema(() => pagoQueRespalda(contract)).catch(() => null);
    const monto = montoParaElTrabajador(contract as any, pagoDelContrato as any);
    const allocatedAmount = monto.bruto;
    const comprobante = armarComprobanteDelTrabajador({ parte: monto.bruto, devueltoAQuienContrato: monto.devueltoAlCliente });
    const workerAmount = comprobante.total;

    // Generate PDF
    const pdfPath = await pdfGenerator.generateInvoice({
      invoiceNumber,
      date: new Date(),
      sellerName: doer?.name || 'Trabajador',
      sellerEmail: doer?.email || '',
      sellerAddress: doer?.address?.city || '',
      sellerCuit: doer?.legalInfo?.vatNumber || doer?.legalInfo?.idNumber || '',
      buyerName: 'DOAPP S.R.L.',
      buyerEmail: 'support@doapparg.com',
      buyerAddress: 'Argentina',
      buyerCuit: process.env.COMPANY_CUIT || '30-12345678-9',
      items: [{
        description: `Trabajo: ${job?.title || 'Servicio completado'}`,
        quantity: 1,
        unitPrice: allocatedAmount,
        total: allocatedAmount,
      }],
      subtotal: allocatedAmount,
      renglones: comprobante.resta,
      total: workerAmount,
      currency: 'ARS',
      paymentMethod: 'Transferencia bancaria',
      contractId: contract.id,
      jobTitle: job?.title,
      notes: `Pago por contrato completado. Cliente: ${client?.name || 'N/A'}. ${comprobante.nota}`,
    });

    const invoice = await Invoice.create({
      invoiceNumber,
      type: 'worker_payment',
      userId: doer?.id || contract.doerId,
      contractId: contract.id,
      amount: allocatedAmount,
      // La comisión no es de quien trabajó: la pagó quien contrató y no baja este cobro.
      commission: 0,
      total: workerAmount,
      currency: 'ARS',
      pdfUrl: pdfPath,
      status: 'generated',
      metadata: {
        jobTitle: job?.title,
        jobId: job?.id,
        clientName: client?.name,
        devueltoAQuienContrato: monto.devueltoAlCliente,
        paymentMethod: 'bank_transfer',
      },
    });

    console.log(`✅ [Invoice] Generated worker invoice ${invoiceNumber} for contract ${contractId}`);
    return invoice;
  } catch (error: any) {
    console.error(`❌ [Invoice] Error generating worker invoice:`, error.message);
    return null;
  }
}

/**
 * Generate receipt when a withdrawal is completed
 */
export async function generateWithdrawalReceipt(withdrawalId: string): Promise<Invoice | null> {
  try {
    const withdrawal = await WithdrawalRequest.findByPk(withdrawalId, {
      include: [
        { model: User, as: 'user', attributes: ['id', 'name', 'email', 'address', 'legalInfo'] },
      ],
    });

    if (!withdrawal) {
      console.error(`[Invoice] Withdrawal ${withdrawalId} not found`);
      return null;
    }

    // Don't duplicate
    const existing = await Invoice.findOne({ where: { withdrawalId, type: 'withdrawal' } });
    if (existing) return existing;

    const invoiceNumber = await getNextInvoiceNumber();
    const user = (withdrawal as any).user;
    const amount = parseFloat(withdrawal.amount as any) || 0;

    const pdfPath = await pdfGenerator.generateReceipt({
      receiptNumber: invoiceNumber,
      date: new Date(),
      userName: user?.name || 'Usuario',
      userEmail: user?.email || '',
      description: `Retiro de fondos a CBU`,
      amount,
      currency: 'ARS',
      paymentMethod: 'Transferencia bancaria (CBU)',
      transactionId: withdrawal.id,
      status: 'Completado',
      notes: `Retiro procesado el ${new Date().toLocaleDateString('es-AR')}`,
    });

    const invoice = await Invoice.create({
      invoiceNumber,
      type: 'withdrawal',
      userId: user?.id || withdrawal.userId,
      withdrawalId: withdrawal.id,
      amount,
      commission: 0,
      total: amount,
      currency: 'ARS',
      pdfUrl: pdfPath,
      status: 'generated',
      metadata: {
        paymentMethod: 'bank_transfer',
        description: 'Retiro de fondos a CBU',
      },
    });

    console.log(`✅ [Invoice] Generated withdrawal receipt ${invoiceNumber} for withdrawal ${withdrawalId}`);
    return invoice;
  } catch (error: any) {
    console.error(`❌ [Invoice] Error generating withdrawal receipt:`, error.message);
    return null;
  }
}

/**
 * Get all invoices for a user
 */
export async function getUserInvoices(userId: string): Promise<Invoice[]> {
  return Invoice.findAll({
    where: { userId },
    order: [['createdAt', 'DESC']],
  });
}

/**
 * Get invoice by ID (with ownership check)
 */
export async function getInvoiceById(invoiceId: string, userId: string): Promise<Invoice | null> {
  return Invoice.findOne({
    where: { id: invoiceId, userId },
  });
}

export default {
  generateClientPaymentInvoice,
  generateWorkerPaymentInvoice,
  generateWithdrawalReceipt,
  getUserInvoices,
  getInvoiceById,
};
