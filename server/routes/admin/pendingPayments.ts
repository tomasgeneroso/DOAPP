import express, { Response } from "express";
import { celdaDeTextoCsv } from '../../utils/csvSeguro.js';
import { nombreSeguro } from "../../utils/archivoSeguro.js";
import multer from "multer";
import path from "path";
import fs from "fs";
import { protect, AuthRequest } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/permissions.js";
import { logAudit } from "../../utils/auditLog.js";
import { Contract } from "../../models/sql/Contract.model.js";
import { User } from "../../models/sql/User.model.js";
import { Job } from "../../models/sql/Job.model.js";
import { Payment } from "../../models/sql/Payment.model.js";
import { PaymentProof } from "../../models/sql/PaymentProof.model.js";
import { Notification } from "../../models/sql/Notification.model.js";
import { Op } from 'sequelize';
import { isValidUUID } from "../../utils/sanitizer.js";
import { generateWorkerPaymentInvoice } from "../../services/invoiceService.js";
import { executeFinancialAction } from "../../services/paymentActions.js";
import { montoParaElTrabajador } from "../../services/payoutAmount.js";
import { logMoneyEvent } from "../../utils/auditLog.js";
import { PAGO_TRABAJADOR_RETENCION_DIAS } from "../../../shared/constants/policies.js";
import { pagableDesde } from "../../services/liberacionDeSaldo.js";
import { bloqueoPorAprobacionPropia } from "../../services/aprobacionDePagos.js";
import { respaldadosPorLaPublicacion, PAGOS_CON_LA_PLATA_ADENTRO, pedirDatosDeCobro, ultimoPedidoDeDatos, explicarPagoAlTrabajador } from "../../services/pagosAlTrabajador.js";
import { tieneDondeCobrar } from "../../../shared/pagos/destinoDeRetiro.js";
import { cbuEnClaro, maskCBU } from "../../utils/encryption.js";
import { pagosSinVincularPorContrato } from "../../services/vinculoDePagos.js";
import { resumenesDeTrabajos } from "../../services/panelDePublicaciones.js";
import { ErrorResponse } from '../../middleware/errorHandler.js';
import { fechaDelPedido, diaArgentino } from '../../../shared/fechas/zonaArgentina.js';

const router = express.Router();

// Configure multer for worker payment proof uploads (admin uploads proof of bank transfer to worker)
const workerPaymentProofStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = 'uploads/worker-payment-proofs';
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    cb(null, nombreSeguro(file, 'worker-payment-'));
  }
});

const workerPaymentProofUpload = multer({
  storage: workerPaymentProofStorage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'application/pdf'];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new ErrorResponse('Tipo de archivo no permitido. Solo se permiten imágenes y PDFs.', 400));
    }
  }
});

interface WorkerPaymentInfo {
  workerId: string;
  workerName: string;
  workerEmail: string;
  workerDni: string | null;
  workerPhone: string | null;
  workerAddress: {
    street: string | null;
    city: string | null;
    state: string | null;
    postalCode: string | null;
    country: string | null;
  } | null;
  bankingInfo: {
    bankName: string | null;
    accountHolder: string | null;
    accountType: string | null;
    cbu: string | null;
    alias: string | null;
  } | null;
  hasBankingInfo: boolean;
  amountToPay: number;
  commission: number;
  percentageOfBudget: number | null;
}

interface PaymentProofInfo {
  id: string;
  fileUrl: string;
  status: string;
  uploadedAt: Date;
}

interface ContractPaymentRow {
  contractId: string;
  contractNumber: number;
  jobId: string;
  jobTitle: string;
  clientId: string;
  clientName: string;
  clientEmail: string;
  totalContractAmount: number;
  totalCommission: number;
  completedAt: Date;
  /** Desde cuando se puede transferir (fin del trabajo + plazo para disputar). */
  pagableDesde: string;
  /** Si todavia no se puede: el cliente puede reclamar. */
  enRetencion: boolean;
  paymentStatus: string;
  escrowStatus: string;
  contractStatus: string;
  // Payment record status (for admin verification tracking)
  paymentRecordStatus: string;
  /** El pago de este contrato existe pero quedó suelto (sin `contract_id`): una cotización pagada antes del contrato. Se vincula desde «Gestión de contratos». */
  pagoSinVincular: boolean;
  commissionVerified: boolean;
  workers: WorkerPaymentInfo[];
  // Payment proof info (client's payment proof)
  paymentId?: string;
  proofs?: PaymentProofInfo[];
  // Worker payment proof (admin's proof of transfer to worker)
  workerPaymentProofUrl?: string | null;
  /** Cuándo el trabajador pidió su cobro (solo se puede pedir con el pago ya liberado), o null. El equipo lo paga como siempre. */
  cobroPedidoEl?: string | null;
  /** Un trabajo con N trabajadores tiene N pagos (uno por contrato): cuál es éste y cuántos son. Un trabajo de un solo lugar: 1 de 1. */
  pagoNumero?: number;
  pagosDelTrabajo?: number;
  /** Situación de punta a punta del trabajo (la misma cuenta que Publicaciones, Pagos y Contratos). */
  situacion?: {
    estadoFinal: { clave: string; rotulo: string };
    contrato: { clave: string; rotulo: string };
    pago: { clave: string; rotulo: string };
    alerta: string | null;
  } | null;
}

/**
 * Get pending payments report
 * GET /api/admin/pending-payments
 *
 * Query params:
 * - period: 'daily' | 'weekly' | 'monthly' | 'custom'
 * - startDate: ISO date string (for custom period)
 * - endDate: ISO date string (for custom period)
 * - sortBy: 'contractNumber' | 'completedAt' | 'amount' | 'clientName' | 'workerCount'
 * - sortOrder: 'asc' | 'desc'
 */
router.get("/", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const {
      period = 'daily',
      startDate: customStart,
      endDate: customEnd,
      sortBy = 'completedAt',
      sortOrder = 'desc',
      onlyVerified = 'true', // Only show contracts where commission is verified (Payment in held_escrow)
    } = req.query;

    // Calculate date range based on period
    let startDate = new Date();
    let endDate = new Date();

    switch (period) {
      case 'daily':
        startDate.setHours(0, 0, 0, 0);
        endDate.setHours(23, 59, 59, 999);
        break;
      case 'weekly': {
        const dayOfWeek = startDate.getDay();
        startDate.setDate(startDate.getDate() - dayOfWeek);
        startDate.setHours(0, 0, 0, 0);
        endDate.setHours(23, 59, 59, 999);
        break;
      }
      case 'monthly':
        startDate.setDate(1);
        startDate.setHours(0, 0, 0, 0);
        endDate.setHours(23, 59, 59, 999);
        break;
      case 'custom':
        if (customStart && customEnd) {
          startDate = fechaDelPedido(customStart);
          endDate = fechaDelPedido(customEnd);
          endDate.setHours(23, 59, 59, 999);
        }
        break;
    }

    // Map sortBy to actual column names (completedAt doesn't exist, use updatedAt instead)
    const sortByColumnMap: Record<string, string> = {
      'completedAt': 'updatedAt',
      'contractNumber': 'id',
      'amount': 'price',
      'clientName': 'clientId', // Will be sorted in-memory later
    };
    const actualSortBy = sortByColumnMap[sortBy as string] || sortBy as string;

    // First, find all payments that are confirmed for payout
    const confirmedPayments = await Payment.findAll({
      where: {
        status: 'confirmed_for_payout',
        paymentType: { [Op.in]: ['contract_payment', 'escrow_deposit'] }
      },
      attributes: ['contractId']
    });

    // Además de los contratos con un pago propio «confirmado para pagar», los terminados cuyo dinero ya estaba en DOAPP por el pago de la PUBLICACIÓN del trabajo
    // (el flujo normal: se paga al publicar y el contrato nace sin pago propio). Antes esos no aparecían en ninguna lista (services/pagosAlTrabajador.ts).
    const respaldadosPorPublicacion = await respaldadosPorLaPublicacion();
    const confirmedContractIds = [
      ...new Set([
        ...(confirmedPayments.map(p => p.contractId).filter(Boolean) as string[]),
        ...respaldadosPorPublicacion.map(r => r.contratoId),
      ]),
    ];

    // If no confirmed payments, return empty result early (prevents UUID error)
    if (confirmedContractIds.length === 0) {
      res.status(200).json({
        success: true,
        report: {
          period: period as string,
          startDate,
          endDate,
          generatedAt: new Date(),
          summary: {
            totalContracts: 0,
            totalWorkers: 0,
            totalAmountToPay: 0,
            totalCommissionCollected: 0,
            averagePaymentPerWorker: 0,
            bankBreakdown: {},
          },
          data: []
        }
      });
      return;
    }

    // Query contracts that are ready for worker payout
    // Show contracts where the Payment is in 'confirmed_for_payout' status
    const contracts = await Contract.findAll({
      where: {
        id: { [Op.in]: confirmedContractIds },
        // Solo los trabajos TERMINADOS se le pagan al trabajador: antes entraba cualquier contrato no cancelado (2026-12-23).
        status: 'completed'
      },
      include: [
        {
          model: User,
          as: 'client',
          attributes: ['id', 'name', 'email', 'dni', 'phone', 'address']
        },
        {
          model: User,
          as: 'doer',
          attributes: ['id', 'name', 'email', 'dni', 'phone', 'address', 'bankingInfo']
        },
        {
          model: Job,
          as: 'job',
          attributes: ['id', 'title', 'maxWorkers', 'selectedWorkers', 'workerAllocations', 'publicationPaymentId']
        }
      ],
      order: [[actualSortBy, sortOrder as string]]
    });

    // UN PAGO POR TRABAJADOR (pedido del dueño, 2026-11-23: «si el trabajo tiene dos trabajadores, separar los pagos en N pagos a N trabajadores»). Antes un trabajo con dos
    // trabajadores era UNA fila con los dos y «marcar pagado» miraba solo el primer contrato: ahora cada contrato es su fila, con su monto, su comprobante y su estado.
    const jobContractsMap = new Map<string, Contract[]>();
    for (const contract of contracts) jobContractsMap.set(String(contract.id), [contract]);

    // «Pago 1 de 2»: cuántos contratos vigentes tiene el trabajo y cuál es éste.
    const idsDeLosTrabajos = [...new Set(contracts.map((c) => String(c.jobId)))];
    const contratosDeLosTrabajos = idsDeLosTrabajos.length
      ? await Contract.findAll({ where: { jobId: { [Op.in]: idsDeLosTrabajos }, status: { [Op.notIn]: ['cancelled', 'rejected'] } } as any, attributes: ['id', 'jobId', 'createdAt'], order: [['createdAt', 'ASC']] })
      : [];
    const posicionDelPago = new Map<string, { numero: number; de: number }>();
    for (const idDelTrabajo of idsDeLosTrabajos) {
      const delTrabajo = contratosDeLosTrabajos.filter((c) => String(c.jobId) === idDelTrabajo);
      delTrabajo.forEach((c, i) => posicionDelPago.set(String(c.id), { numero: i + 1, de: delTrabajo.length }));
    }

    // Build the payment rows
    const paymentRows: ContractPaymentRow[] = [];
    let rowNumber = 1;

    for (const [, jobContracts] of jobContractsMap) {
      const firstContract = jobContracts[0];
      const jobId = String(firstContract.jobId);
      const job = firstContract.job as any;
      const client = firstContract.client as any;

      // Calculate total amounts for this job
      let totalContractAmount = 0;
      let totalCommission = 0;
      const workers: WorkerPaymentInfo[] = [];

      for (const contract of jobContracts) {
        const doer = contract.doer as any;

        // Use allocated amount for multi-worker jobs, otherwise full price
        const amountToPay = contract.allocatedAmount
          ? parseFloat(contract.allocatedAmount.toString())
          : parseFloat(contract.price.toString());

        const commission = parseFloat(contract.commission.toString());

        totalContractAmount += amountToPay;
        totalCommission += commission;

        // Check if worker has banking info (CBU/CVU) to receive payments
        const hasBankingInfo = tieneDondeCobrar(doer?.bankingInfo);

        workers.push({
          workerId: doer?.id || '',
          workerName: doer?.name || 'N/A',
          workerEmail: doer?.email || 'N/A',
          workerDni: doer?.dni || null,
          workerPhone: doer?.phone || null,
          workerAddress: doer?.address || null,
          bankingInfo: doer?.bankingInfo ? {
            bankName: doer.bankingInfo.bankName || null,
            accountHolder: doer.bankingInfo.accountHolder || null,
            accountType: doer.bankingInfo.accountType || null,
            cbu: cbuEnClaro(doer.bankingInfo.cbu),
            alias: doer.bankingInfo.alias || null,
          } : null,
          hasBankingInfo,
          amountToPay,
          commission,
          percentageOfBudget: contract.percentageOfBudget
            ? parseFloat(contract.percentageOfBudget.toString())
            : null,
        });
      }

      // Skip if no workers match payment method filter
      if (workers.length === 0) continue;

      // Get the Payment record for this contract to check commission verification
      const buscarElPago = (where: Record<string, unknown>) =>
        Payment.findOne({
          where: where as any,
          attributes: ['id', 'status', 'amount', 'platformFee', 'approvedAt', 'createdAt', 'moneyReleaseDate'],
          include: [
            {
              model: PaymentProof,
              as: 'proofs',
              where: { isActive: true },
              required: false,
              attributes: ['id', 'fileUrl', 'status', 'uploadedAt']
            }
          ]
        });
      let paymentRecord = await buscarElPago({ contractId: firstContract.id });
      // Sin pago propio: el que respalda al contrato es el de la publicación del trabajo.
      if (!paymentRecord && (job as any)?.publicationPaymentId) {
        paymentRecord = await buscarElPago({ id: (job as any).publicationPaymentId });
      }
      // Tercera vía: una cotización pagada ANTES de que existiera el contrato queda con `contract_id` vacío (services/vinculoDePagos.ts). Sin esto la fila decía «pendiente»
      // aunque el cliente ya había pagado, porque no encontraba ese pago.
      let pagoSinVincular = false;
      if (!paymentRecord) {
        const sueltos = (await pagosSinVincularPorContrato([firstContract as any])).get(String(firstContract.id)) ?? [];
        const suyo = sueltos.find((p) => PAGOS_CON_LA_PLATA_ADENTRO.includes(p.status)) ?? sueltos[0];
        if (suyo) {
          paymentRecord = await buscarElPago({ id: suyo.id });
          pagoSinVincular = !!paymentRecord;
        }
      }

      // Commission is verified if Payment status is 'held_escrow', 'confirmed_for_payout', 'completed', or 'awaiting_confirmation'
      const commissionVerifiedStatuses = ['held_escrow', 'confirmed_for_payout', 'completed', 'awaiting_confirmation', 'released'];
      const commissionVerified = paymentRecord
        ? commissionVerifiedStatuses.includes(paymentRecord.status)
        : false;

      // Skip if onlyVerified=true and commission is not verified
      // This ensures contracts only appear in "Pagos a Trabajadores" after admin verified the payment
      if (onlyVerified === 'true' && !commissionVerified) {
        continue;
      }

      // Get proofs from the payment record
      const paymentProofs: PaymentProofInfo[] = (paymentRecord as any)?.proofs?.map((p: any) => ({
        id: p.id,
        fileUrl: p.fileUrl,
        status: p.status,
        uploadedAt: p.uploadedAt
      })) || [];

      paymentRows.push({
        contractId: firstContract.id,
        contractNumber: rowNumber++,
        jobId,
        jobTitle: job?.title || 'N/A',
        clientId: client?.id || '',
        clientName: client?.name || 'N/A',
        clientEmail: client?.email || 'N/A',
        totalContractAmount,
        totalCommission,
        completedAt: firstContract.clientConfirmedAt || firstContract.updatedAt,
        // Retencion: desde cuando se puede transferir, y si ya se puede. El
        // panel lo muestra para que el admin no intente antes y se coma el 409.
        pagableDesde: pagableDesde(firstContract as any, (paymentRecord as any)?.approvedAt || (paymentRecord as any)?.createdAt, (paymentRecord as any)?.moneyReleaseDate).toISOString(),
        enRetencion: new Date() < pagableDesde(firstContract as any, (paymentRecord as any)?.approvedAt || (paymentRecord as any)?.createdAt, (paymentRecord as any)?.moneyReleaseDate),
        paymentStatus: firstContract.paymentStatus || 'pending',
        escrowStatus: firstContract.escrowStatus || 'pending',
        contractStatus: firstContract.status,
        paymentRecordStatus: paymentRecord?.status || 'no_payment_record',
        pagoSinVincular,
        commissionVerified,
        pagoNumero: posicionDelPago.get(String(firstContract.id))?.numero ?? 1,
        pagosDelTrabajo: posicionDelPago.get(String(firstContract.id))?.de ?? 1,
        workers,
        paymentId: paymentRecord?.id,
        proofs: paymentProofs,
        // Worker payment proof (admin's proof of transfer to worker)
        workerPaymentProofUrl: firstContract.paymentProofUrl || null,
        cobroPedidoEl: (firstContract as any).payoutRequestedAt ? new Date((firstContract as any).payoutRequestedAt).toISOString() : null,
      });
    }

    // La situación de cada fila, de punta a punta (regla del dueño, 2026-11-12: «todo debe estar con los mismos estados»): la misma cuenta que el panel de
    // Publicaciones y las listas de Pagos y de Contratos, calculada en cada lectura.
    const idsDeTrabajos = [...new Set(paymentRows.map((r) => String(r.jobId)).filter(Boolean))];
    const trabajosDeLaLista: any[] = idsDeTrabajos.length
      ? await Job.findAll({ where: { id: { [Op.in]: idsDeTrabajos } } as any, attributes: ['id', 'status', 'publicationPaid', 'publicationPaymentId', 'cancellationRequestedAt'] })
      : [];
    const resumenes = await resumenesDeTrabajos(trabajosDeLaLista);
    for (const row of paymentRows) {
      const r = resumenes.get(String(row.jobId));
      row.situacion = r ? { estadoFinal: r.estadoFinal, contrato: r.contrato, pago: r.pago, alerta: r.alerta } : null;
    }

    // Sort the results
    if (sortBy === 'workerCount') {
      paymentRows.sort((a, b) => {
        const diff = a.workers.length - b.workers.length;
        return sortOrder === 'asc' ? diff : -diff;
      });
    }

    // Calculate summary statistics
    const totalAmountToPay = paymentRows.reduce(
      (sum, row) => sum + row.workers.reduce((wSum, w) => wSum + w.amountToPay, 0),
      0
    );
    const totalCommissionCollected = paymentRows.reduce(
      (sum, row) => sum + row.totalCommission,
      0
    );
    const totalContracts = paymentRows.length;
    const totalWorkers = paymentRows.reduce((sum, row) => sum + row.workers.length, 0);

    // Group by bank for summary
    const bankSummary: Record<string, { count: number; totalAmount: number }> = {};

    for (const row of paymentRows) {
      for (const worker of row.workers) {
        const bankName = worker.bankingInfo?.bankName || 'Sin banco';
        if (!bankSummary[bankName]) {
          bankSummary[bankName] = { count: 0, totalAmount: 0 };
        }
        bankSummary[bankName].count++;
        bankSummary[bankName].totalAmount += worker.amountToPay;
      }
    }

    res.status(200).json({
      success: true,
      report: {
        period: period as string,
        startDate,
        endDate,
        generatedAt: new Date(),
        summary: {
          totalContracts,
          totalWorkers,
          totalAmountToPay,
          totalCommissionCollected,
          averagePaymentPerWorker: totalWorkers > 0 ? totalAmountToPay / totalWorkers : 0,
          bankBreakdown: bankSummary,
        },
        data: paymentRows
      }
    });
  } catch (error: any) {
    console.error("Error generating pending payments report:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error al generar reporte de pagos pendientes"
    });
  }
});

/**
 * Export pending payments report as CSV
 * GET /api/admin/pending-payments/export/csv
 */
router.get("/export/csv", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { period = 'monthly' } = req.query;

    // Calculate date range
    const startDate = new Date();
    const endDate = new Date();

    switch (period) {
      case 'daily':
        startDate.setHours(0, 0, 0, 0);
        break;
      case 'weekly':
        startDate.setDate(startDate.getDate() - 7);
        break;
      case 'monthly':
        startDate.setMonth(startDate.getMonth() - 1);
        break;
    }

    const contracts = await Contract.findAll({
      where: {
        status: 'completed',
        clientConfirmed: true,
        doerConfirmed: true,
        updatedAt: { [Op.between]: [startDate, endDate] }
      },
      include: [
        { model: User, as: 'client', attributes: ['name', 'email'] },
        { model: User, as: 'doer', attributes: ['name', 'email', 'dni', 'phone', 'address', 'bankingInfo'] },
        { model: Job, as: 'job', attributes: ['title'] }
      ]
    });

    // Generate CSV content
    const csvHeaders = [
      'Nro Contrato',
      'Trabajo',
      'Cliente',
      'Email Cliente',
      'Trabajador',
      'Email Trabajador',
      'DNI',
      'Teléfono',
      'Dirección',
      'Banco',
      'CBU',
      'Alias',
      'Monto a Pagar',
      'Comisión',
      'Monto Total',
      'Fecha Completado'
    ].join(',');

    const csvRows = contracts.map((contract, index) => {
      const doer = contract.doer as any;
      const client = contract.client as any;
      const job = contract.job as any;
      const address = doer?.address
        ? `${doer.address.street || ''} ${doer.address.city || ''} ${doer.address.state || ''}`.trim()
        : '';

      return [
        index + 1,
        // Todo texto que escribió una persona va entre comillas y sin fórmulas (utils/csvSeguro.ts): un alias con comas movía las columnas del monto.
        celdaDeTextoCsv(job?.title),
        celdaDeTextoCsv(client?.name),
        celdaDeTextoCsv(client?.email),
        celdaDeTextoCsv(doer?.name),
        celdaDeTextoCsv(doer?.email),
        celdaDeTextoCsv(doer?.dni),
        celdaDeTextoCsv(doer?.phone),
        celdaDeTextoCsv(address),
        celdaDeTextoCsv(doer?.bankingInfo?.bankName),
        celdaDeTextoCsv(cbuEnClaro(doer?.bankingInfo?.cbu)),
        celdaDeTextoCsv(doer?.bankingInfo?.alias),
        contract.allocatedAmount || contract.price,
        contract.commission,
        contract.totalPrice,
        (contract.clientConfirmedAt ? diaArgentino(contract.clientConfirmedAt) : '')
      ].join(',');
    });

    const csvContent = [csvHeaders, ...csvRows].join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=pagos-pendientes-${period}-${diaArgentino()}.csv`);
    res.send('\uFEFF' + csvContent); // BOM for Excel UTF-8 support
  } catch (error: any) {
    console.error("Error exporting payments CSV:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error al exportar CSV"
    });
  }
});

/**
 * Get completed payments history
 * GET /api/admin/pending-payments/completed
 */
router.get("/completed/list", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const {
      period = 'monthly',
      sortBy = 'paymentProcessedAt',
      sortOrder = 'desc',
    } = req.query;

    // Calculate date range based on period
    let startDate = new Date();
    const endDate = new Date();

    switch (period) {
      case 'daily':
        startDate.setHours(0, 0, 0, 0);
        break;
      case 'weekly': {
        const dayOfWeek = startDate.getDay();
        startDate.setDate(startDate.getDate() - dayOfWeek);
        startDate.setHours(0, 0, 0, 0);
        break;
      }
      case 'monthly':
        startDate.setDate(1);
        startDate.setHours(0, 0, 0, 0);
        break;
      case 'all':
        startDate = new Date(0); // All time
        break;
    }

    // Query contracts where payment is completed
    const contracts = await Contract.findAll({
      where: {
        paymentStatus: 'completed',
        paymentProcessedAt: { [Op.gte]: startDate }
      },
      include: [
        {
          model: User,
          as: 'client',
          attributes: ['id', 'name', 'email']
        },
        {
          model: User,
          as: 'doer',
          attributes: ['id', 'name', 'email', 'bankingInfo']
        },
        {
          model: Job,
          as: 'job',
          attributes: ['id', 'title']
        },
        {
          model: User,
          as: 'paymentProcessor',
          attributes: ['id', 'name', 'email']
        }
      ],
      order: [[sortBy as string === 'paymentProcessedAt' ? 'paymentProcessedAt' : 'updatedAt', sortOrder as string]]
    });

    // Build payment rows
    const completedPayments = contracts.map((contract, index) => {
      const doer = contract.doer as any;
      const client = contract.client as any;
      const job = contract.job as any;
      const processor = (contract as any).paymentProcessor as any;

      const workerAmount = contract.allocatedAmount || contract.price;
      const commission = contract.commission || 0;
      const netAmount = parseFloat(workerAmount.toString()) - parseFloat(commission.toString());

      return {
        contractId: contract.id,
        rowNumber: index + 1,
        jobId: job?.id,
        jobTitle: job?.title || 'N/A',
        clientName: client?.name || 'N/A',
        clientEmail: client?.email || 'N/A',
        workerName: doer?.name || 'N/A',
        workerEmail: doer?.email || 'N/A',
        bankName: doer?.bankingInfo?.bankName || 'N/A',
        // Los ya pagados solo muestran los últimos 4 (el CBU completo se ve en el pago pendiente, que es cuando hace falta para transferir).
        cbu: (() => { const claro = cbuEnClaro(doer?.bankingInfo?.cbu); return claro ? maskCBU(claro) : 'N/A'; })(),
        grossAmount: parseFloat(workerAmount.toString()),
        commission: parseFloat(commission.toString()),
        netAmount,
        paymentProofUrl: contract.paymentProofUrl,
        paymentAdminNotes: contract.paymentAdminNotes,
        processedBy: processor?.name || 'Sistema',
        processedByEmail: processor?.email,
        processedAt: contract.paymentProcessedAt,
        completedAt: contract.clientConfirmedAt,
      };
    });

    // Calculate summary
    const totalPayments = completedPayments.length;
    const totalGrossAmount = completedPayments.reduce((sum, p) => sum + p.grossAmount, 0);
    const totalCommission = completedPayments.reduce((sum, p) => sum + p.commission, 0);
    const totalNetPaid = completedPayments.reduce((sum, p) => sum + p.netAmount, 0);

    res.status(200).json({
      success: true,
      data: completedPayments,
      summary: {
        totalPayments,
        totalGrossAmount,
        totalCommission,
        totalNetPaid,
      },
      period,
    });
  } catch (error: any) {
    console.error("Error fetching completed payments:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error al obtener pagos completados"
    });
  }
});

/**
 * Upload worker payment proof (comprobante de transferencia al trabajador)
 * POST /api/admin/pending-payments/upload-proof
 *
 * IMPORTANT: This route MUST be defined BEFORE parameterized routes like /:contractId
 */
router.post("/upload-proof", protect, requireRole('admin', 'super_admin', 'owner'), workerPaymentProofUpload.single('file'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ success: false, message: "No se subió ningún archivo" });
      return;
    }

    const fileUrl = `/uploads/worker-payment-proofs/${req.file.filename}`;

    res.status(200).json({
      success: true,
      url: fileUrl,
      filename: req.file.filename,
      originalName: req.file.originalname,
      size: req.file.size,
      mimetype: req.file.mimetype
    });
  } catch (error: any) {
    console.error("Error uploading worker payment proof:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error al subir comprobante"
    });
  }
});

/**
 * «¿Por qué este contrato no está en Pagos a trabajadores?»
 * GET /api/admin/pending-payments/explicar/:texto  (el id completo del contrato o un pedazo)
 * Solo lee: dice si entra a la lista, por dónde, y si no, qué condición no se cumple.
 */
router.get("/explicar/:texto", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const explicacion = await explicarPagoAlTrabajador(String(req.params.texto || ''));
    res.json({ success: true, data: explicacion });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error?.message || 'No se pudo revisar ese contrato.' });
  }
});

/**
 * Get detailed payment info for a specific contract
 * GET /api/admin/pending-payments/:contractId
 *
 * IMPORTANT: This route MUST be defined AFTER all static routes like /export/csv, /completed/list, and /upload-proof
 * to prevent Express from matching "export" or "completed" as a contractId
 */
router.get("/:contractId", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { contractId } = req.params;

    // Validate UUID to prevent PostgreSQL errors
    if (!isValidUUID(contractId)) {
      res.status(400).json({ success: false, message: "ID de contrato inválido" });
      return;
    }

    const contract = await Contract.findByPk(contractId, {
      include: [
        {
          model: User,
          as: 'client',
          attributes: ['id', 'name', 'email', 'dni', 'phone', 'address']
        },
        {
          model: User,
          as: 'doer',
          attributes: ['id', 'name', 'email', 'dni', 'phone', 'address', 'bankingInfo']
        },
        {
          model: Job,
          as: 'job',
          attributes: ['id', 'title', 'description', 'price', 'maxWorkers', 'selectedWorkers', 'workerAllocations', 'location']
        }
      ]
    });

    if (!contract) {
      res.status(404).json({ success: false, message: "Contrato no encontrado" });
      return;
    }

    const doer = contract.doer as any;
    const client = contract.client as any;
    const job = contract.job as any;

    // Get associated payment
    const payment = await Payment.findOne({
      where: { contractId }
    });

    // Get proofs separately to avoid query issues
    let proofs: any[] = [];
    if (payment) {
      const paymentProofs = await PaymentProof.findAll({
        where: { paymentId: payment.id, isActive: true },
        attributes: ['id', 'fileUrl', 'status', 'uploadedAt']
      });
      proofs = paymentProofs.map(p => p.toJSON());
    }

    // Calculate amounts
    const workerAmount = contract.allocatedAmount || contract.price;
    const commission = contract.commission || 0;
    const netAmount = parseFloat(workerAmount.toString()) - parseFloat(commission.toString());

    // Build detailed payment info
    const paymentInfo = {
      contract: {
        id: contract.id,
        status: contract.status,
        paymentStatus: contract.paymentStatus,
        escrowStatus: contract.escrowStatus,
        price: parseFloat(contract.price.toString()),
        allocatedAmount: contract.allocatedAmount ? parseFloat(contract.allocatedAmount.toString()) : null,
        percentageOfBudget: contract.percentageOfBudget ? parseFloat(contract.percentageOfBudget.toString()) : null,
        commission: parseFloat(commission.toString()),
        netAmount,
        createdAt: contract.createdAt,
        completedAt: contract.clientConfirmedAt || contract.updatedAt,
        paymentProcessedAt: contract.paymentProcessedAt,
        paymentProofUrl: contract.paymentProofUrl,
        paymentAdminNotes: contract.paymentAdminNotes,
      },
      job: job ? {
        id: job.id,
        title: job.title,
        description: job.description,
        totalBudget: parseFloat(job.price.toString()),
        maxWorkers: job.maxWorkers || 1,
        selectedWorkersCount: Array.isArray(job.selectedWorkers) ? job.selectedWorkers.length : 1,
        location: job.location || 'No especificada',
      } : null,
      client: client ? {
        id: client.id,
        name: client.name,
        email: client.email,
        dni: client.dni,
        phone: client.phone,
        address: client.address,
      } : null,
      worker: doer ? {
        id: doer.id,
        name: doer.name,
        email: doer.email,
        dni: doer.dni,
        phone: doer.phone,
        address: doer.address,
        bankingInfo: doer.bankingInfo ? {
          bankName: doer.bankingInfo.bankName || null,
          accountHolder: doer.bankingInfo.accountHolder || null,
          accountType: doer.bankingInfo.accountType || null,
          cbu: cbuEnClaro(doer.bankingInfo.cbu),
          alias: doer.bankingInfo.alias || null,
          lemonTag: doer.bankingInfo.lemonTag || null,
        } : null,
        hasBankingInfo: tieneDondeCobrar(doer.bankingInfo),
        // Cuándo se le pidió que cargue sus datos (para no pedírselo dos veces el mismo día).
        pedidoDeDatos: await ultimoPedidoDeDatos(String(contract.id), String(doer.id)).then((d) => (d ? { enviadoEl: d.toISOString() } : null)),
      } : null,
      payment: payment ? {
        id: payment.id,
        status: payment.status,
        amount: parseFloat(payment.amount.toString()),
        platformFee: payment.platformFee ? parseFloat(payment.platformFee.toString()) : null,
        createdAt: payment.createdAt,
        paidAt: payment.paidAt,
        proofs: proofs,
      } : null,
    };

    res.status(200).json({
      success: true,
      data: paymentInfo
    });
  } catch (error: any) {
    console.error("Error fetching contract payment details:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error al obtener detalles del pago"
    });
  }
});

/**
 * Mark payment as processed (manual bank transfer)
 * POST /api/admin/pending-payments/:contractId/mark-paid
 */
/**
 * Pedirle a quien trabajó que cargue dónde cobrar. POST /api/admin/pending-payments/:contractId/request-banking-info  { nota? }
 * Le llega el aviso en DOAPP y por correo; uno por día y por contrato. No mueve plata.
 */
router.post("/:contractId/request-banking-info", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { contractId } = req.params;
    if (!isValidUUID(contractId)) {
      res.status(400).json({ success: false, message: "ID de contrato inválido" });
      return;
    }
    const r = await pedirDatosDeCobro({ contratoId: contractId, nota: req.body?.nota });
    if (r.ok === false) {
      res.status(r.status).json({ success: false, code: r.code, message: r.message, ...(r.enviadoEl ? { enviadoEl: r.enviadoEl.toISOString() } : {}) });
      return;
    }
    void logAudit({
      req, action: 'worker_payout.request_banking_info', category: 'payment', severity: 'low',
      description: `Le pidió a quien trabajó que cargue sus datos bancarios (contrato ${contractId})`,
      targetModel: 'Contract', targetId: contractId,
    });
    res.json({ success: true, message: 'Le avisamos por DOAPP y por correo que cargue sus datos bancarios.', data: { enviadoEl: r.enviadoEl.toISOString() } });
  } catch (error: any) {
    console.error('Error pidiendo los datos bancarios:', error);
    res.status(500).json({ success: false, message: error.message || 'Error del servidor' });
  }
});

router.post("/:contractId/mark-paid", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { contractId } = req.params;
    const { proofOfPayment, adminNotes, paymentMethod, deductions } = req.body;
    const adminId = req.user.id;

    // Validate UUID to prevent PostgreSQL errors
    if (!isValidUUID(contractId)) {
      res.status(400).json({ success: false, message: "ID de contrato inválido" });
      return;
    }

    const contract = await Contract.findByPk(contractId, {
      include: [
        { model: User, as: 'doer' },
        { model: Job, as: 'job' }
      ]
    });

    if (!contract) {
      res.status(404).json({ success: false, message: "Contrato no encontrado" });
      return;
    }

    const doer = contract.doer as any;
    const job = contract.job as any;

    // Nadie se marca a sí mismo como pagado (ni paga un contrato propio) salvo el dueño: el pago al trabajador lo da por hecho otra persona.
    const bloqueoPropio = bloqueoPorAprobacionPropia({ payerId: contract.clientId, recipientId: contract.doerId }, req.user);
    if (bloqueoPropio) {
      res.status(bloqueoPropio.status).json(bloqueoPropio.body);
      return;
    }

    // Un contrato ya pagado no se paga dos veces. El libro contesta "ok" a un reintento de la misma
    // acción (es idempotente a propósito), y esta ruta rehacía todo lo demás: notificación al trabajador,
    // comprobante, asientos y la factura.
    if (contract.paymentStatus === 'completed') {
      res.status(409).json({ success: false, code: 'PAYOUT_YA_PAGADO', message: 'Este contrato ya figura como pagado al trabajador.' });
      return;
    }
    if (String(contract.status) !== 'completed') {
      // Antes solo se rechazaban los cancelados: un contrato sin terminar se podía marcar pagado (2026-12-23).
      res.status(409).json({ success: false, code: 'PAYOUT_CONTRATO_NO_PAGABLE', message: `Al trabajador se le paga cuando el trabajo termina (este contrato está ${contract.status}).` });
      return;
    }

    /**
     * El pago del cliente tiene que estar confirmado para pagar. El listado de pagos pendientes ya muestra
     * sólo los contratos con un pago en `confirmed_for_payout`, pero esta ruta aceptaba cualquier contrato
     * por su id —aunque el cliente nunca hubiera pagado, o el pago estuviera reembolsado o fallido— y
     * marcaba como pagado "cualquier pago que encontrara". Salida de emergencia: sólo owner o super_admin,
     * con justificación, y queda asentada con severidad alta.
     */
    const pagoConfirmado = await Payment.findOne({ where: { contractId, status: 'confirmed_for_payout' }, attributes: ['id'] });
    // Si no tiene un pago propio confirmado pero su dinero ya estaba en DOAPP por el pago de la publicación del trabajo, eso es el pago del cliente confirmado.
    const respaldoDePublicacion = pagoConfirmado ? null : (await respaldadosPorLaPublicacion(contractId))[0] ?? null;
    if (!pagoConfirmado && !respaldoDePublicacion) {
      const { forzarSinPago, justificacionSinPago } = req.body as { forzarSinPago?: boolean; justificacionSinPago?: string };
      const rolDelAdmin = String((req.user as any)?.adminRole || '');
      const puedeForzar = ['owner', 'super_admin'].includes(rolDelAdmin);
      if (!(forzarSinPago === true && puedeForzar && String(justificacionSinPago || '').trim().length >= 15)) {
        res.status(409).json({
          success: false,
          code: 'PAYOUT_SIN_PAGO_CONFIRMADO',
          message:
            'El pago del cliente por este contrato no está confirmado para pagar al trabajador (estado confirmed_for_payout). ' +
            'Confirmalo primero desde Pagos. Sólo un owner o super_admin puede saltearlo, con forzarSinPago: true y una justificación de al menos 15 caracteres.',
        });
        return;
      }
      await logMoneyEvent({
        action: 'PAYOUT_WITHOUT_CONFIRMED_PAYMENT',
        actor: `admin:${adminId}`,
        severity: 'high',
        description: 'Pago al trabajador marcado sin un pago del cliente confirmado para pagar.',
        contractId,
        userId: doer?.id,
        moneda: 'ARS',
        metadata: { justificacion: String(justificacionSinPago).trim() },
      });
    }

    /**
     * Lo que corresponde pagarle: su parte menos la pasarela real del pago.
     *
     * Esto restaba la COMISION al trabajador (`workerAmount - commission`). La
     * comision la paga el cliente; restarsela al trabajador tambien era
     * cobrarla dos veces. Ahora es la misma cuenta que al completar y al
     * auto-confirmar (payoutAmount.ts), con la tarifa real de fee_details.
     */
    const pagoDelClienteParaMonto = await Payment.findOne({ where: { contractId }, order: [['createdAt', 'ASC']] }).catch(() => null);
    const calc = montoParaElTrabajador(contract as any, pagoDelClienteParaMonto as any);
    const workerAmount = calc.bruto;
    const netBeforeDeductions = calc.neto;

    // Apply deductions if provided (retenciones impositivas, etc.)
    // Todo lo que viene del cuerpo se valida ANTES de asentar nada. Antes se usaba tal cual: un texto en
    // `taxAmount` rompía con un 500 en `.toFixed` DESPUÉS de registrar el pago en el libro, y un
    // `finalAmountPaid` mayor que lo adeudado se transfería y se acreditaba sin tope.
    if (deductions !== undefined && deductions !== null && (typeof deductions !== 'object' || Array.isArray(deductions))) {
      res.status(400).json({ success: false, code: 'PAYOUT_DEDUCCIONES_INVALIDAS', message: 'Las deducciones tienen que ser un objeto.' });
      return;
    }
    const aImporte = (v: unknown): number =>
      v === undefined || v === null || v === '' ? 0 : typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : NaN;
    const bankFee = aImporte(deductions?.bankFee);
    const taxAmount = aImporte(deductions?.taxAmount);
    const otherDeductions = aImporte(deductions?.otherDeductions);
    const pedido = deductions?.finalAmountPaid;
    const finalAmountPaid: number =
      pedido === undefined || pedido === null || pedido === '' ? netBeforeDeductions : (typeof pedido === 'number' ? pedido : NaN);
    if (
      [bankFee, taxAmount, otherDeductions].some((n) => !Number.isFinite(n)) ||
      !Number.isFinite(finalAmountPaid) ||
      finalAmountPaid <= 0 ||
      finalAmountPaid > netBeforeDeductions + 0.01
    ) {
      res.status(400).json({
        success: false,
        code: 'PAYOUT_MONTO_INVALIDO',
        message: `Los importes no son válidos: deben ser números, y el monto final (mayor que cero) no puede superar lo que se le adeuda al trabajador ($${netBeforeDeductions.toLocaleString('es-AR')}).`,
      });
      return;
    }

    // Use the final amount with all deductions for the worker's balance
    const netAmount = finalAmountPaid;

    /**
     * Retencion: no se transfiere antes de que venza el plazo para disputar.
     *
     * Sin esto, un admin podia pagar el dia 1 y una disputa del dia 5 no tenia
     * nada que retener. Se puede forzar con justificacion, y queda asentado con
     * severidad alta: cada excepcion tiene que poder reconstruirse.
     */
    const pagoDelCliente =
      (await Payment.findOne({ where: { contractId }, attributes: ['approvedAt', 'createdAt', 'moneyReleaseDate'], order: [['createdAt', 'ASC']] }).catch(() => null)) ??
      (respaldoDePublicacion ? respaldoDePublicacion.pago : null);
    // Con la fecha REAL de liberación de Mercado Pago, igual que el listado: antes este chequeo la ignoraba y dejaba pagar antes de que la plata existiera.
    const desde = pagableDesde(contract as any, (pagoDelCliente as any)?.approvedAt || (pagoDelCliente as any)?.createdAt, (pagoDelCliente as any)?.moneyReleaseDate);
    const { forzar, justificacion } = req.body as { forzar?: boolean; justificacion?: string };
    if (new Date() < desde) {
      if (!forzar || !justificacion || String(justificacion).trim().length < 15) {
        res.status(409).json({
          success: false,
          code: 'PAYOUT_EN_RETENCION',
          message:
            `Este pago se puede transferir a partir del ${desde.toLocaleDateString('es-AR')}: ` +
            `el cliente todavia puede reclamar (${PAGO_TRABAJADOR_RETENCION_DIAS} dias desde el fin del trabajo). ` +
            `Para adelantarlo hace falta un motivo escrito de al menos 15 caracteres (en el panel: «Adelantar igual»; por la API: forzar: true y justificacion).`,
          pagableDesde: desde.toISOString(),
        });
        return;
      }
      await logMoneyEvent({
        action: 'PAYOUT_HOLD_OVERRIDDEN',
        actor: `admin:${adminId}`,
        severity: 'high',
        description: `Pago al trabajador adelantado antes del fin de la retención (pagable desde ${desde.toISOString()}).`,
        contractId,
        userId: doer?.id,
        monto: netAmount,
        moneda: 'ARS',
        metadata: { justificacion: String(justificacion).trim(), pagableDesde: desde.toISOString() },
      });
    }

    /**
     * Pasa por el libro, como toda accion terminal con plata.
     *
     * Esta ruta escribia directo en el contrato y en el saldo del trabajador,
     * sin pasar por executeFinancialAction. O sea: pagaba contratos en
     * disputa, con retencion por fraude, o ya pagados, y el indice que impide
     * dos acciones terminales sobre el mismo contrato no la veia. El
     * "proveedor" aca es la transferencia manual que el admin ya hizo y prueba
     * con el comprobante; el libro registra que paso, y una sola vez.
     */
    const libro = await executeFinancialAction(
      {
        contractId,
        actionType: 'PAYOUT',
        provider: 'transferencia_manual',
        amount: Number(netAmount),
        currency: 'ARS',
        executedById: adminId,
        requestPayload: { proofOfPayment: proofOfPayment || null, paymentMethod: paymentMethod || null, deductions: deductions || null },
      },
      async () => ({ ok: true, resourceId: proofOfPayment || undefined }),
    );
    if (!libro.ok) {
      res.status(libro.reason === 'CAP_EXCEEDED' ? 403 : 409).json({
        success: false,
        topeDiario: libro.detalle,
        code: libro.reason,
        message: libro.message || 'No se pudo registrar el pago.',
      });
      return;
    }

    // Update contract payment status with proof and admin info
    contract.paymentStatus = 'completed';
    contract.paymentDate = new Date();
    contract.paymentProcessedBy = adminId;
    contract.paymentProcessedAt = new Date();
    if (proofOfPayment) contract.paymentProofUrl = proofOfPayment;
    // Store admin notes with deductions info
    const fullNotes = [
      adminNotes,
      deductions ? `Deducciones: Comisión bancaria: $${bankFee}, Impuestos: $${taxAmount.toFixed(2)} (${deductions.taxPercentage || 0}%), Otras: $${otherDeductions}${deductions.otherDeductionsDescription ? ` (${deductions.otherDeductionsDescription})` : ''}. Monto final: $${finalAmountPaid.toFixed(2)}` : ''
    ].filter(Boolean).join(' | ');
    if (fullNotes) contract.paymentAdminNotes = fullNotes;
    await contract.save();

    void logAudit({
      req, action: 'worker_payout.mark_paid', category: 'payment', severity: 'high',
      description: `Marcó como pagado al trabajador ${doer?.name || ''} del contrato ${contractId} · monto $${Number(netAmount).toLocaleString('es-AR')}`,
      targetModel: 'Contract', targetId: contractId,
      metadata: { netAmount, paymentMethod: paymentMethod || null, deductions: deductions || null, doerId: doer?.id || null },
    });

    // Update worker's balance with the payment
    if (doer) {
      // El administrador YA transfirió esta plata al banco del trabajador: su saldo en la app no cambia. El asiento queda en su historial
      // (qué cobró y cuándo) marcado `fueraDelSaldo` para que la suma de movimientos no lo cuente (si no, el saldo «no cierra» con el libro
      // y se le frenan los retiros). Antes acá se «actualizaba» un campo `balance` que el modelo no tiene: no hacía nada.
      const currentBalance = parseFloat(String((doer as any).balanceArs ?? 0)) || 0;
      const newBalance = currentBalance;

      // Update or create the balance transaction as completed
      const BalanceTransaction = (await import('../../models/sql/BalanceTransaction.model.js')).default;
      // El movimiento de cobro de ESE trabajador para este contrato (hay uno solo); si quedaron repetidos de antes, primero el pendiente.
      const existingTransaction = await BalanceTransaction.findOne({
        where: { userId: doer.id, relatedContractId: contract.id, type: 'payment', status: { [Op.in]: ['pending', 'completed'] } },
        order: [['status', 'ASC'], ['createdAt', 'ASC']],
      });

      if (existingTransaction) {
        existingTransaction.status = 'completed';
        existingTransaction.balanceAfter = newBalance;
        existingTransaction.metadata = {
          ...(existingTransaction.metadata || {}),
          processedBy: adminId,
          processedAt: new Date(),
          proofOfPayment,
          deductions: deductions || null,
          grossAmount: netBeforeDeductions,
          finalAmount: netAmount,
          fueraDelSaldo: true,
        };
        existingTransaction.balanceBefore = currentBalance;
        existingTransaction.amount = netAmount;
        await existingTransaction.save();
      } else {
        await BalanceTransaction.create({
          userId: doer.id,
          type: 'payment',
          amount: netAmount,
          balanceBefore: currentBalance,
          balanceAfter: newBalance,
          description: `Pago por contrato - ${job?.title || 'Trabajo'}`,
          status: 'completed',
          relatedContractId: contract.id,
          metadata: {
            processedBy: adminId,
            processedAt: new Date(),
            proofOfPayment,
            deductions: deductions || null,
            grossAmount: netBeforeDeductions,
            finalAmount: netAmount,
            fueraDelSaldo: true,
          },
        });
      }
    }

    // Update associated payment if exists and create proof record
    // Look for the payment that is in confirmed_for_payout status (ready for worker payout)
    const payment = await Payment.findOne({
      where: {
        contractId,
        status: 'confirmed_for_payout'
      }
    });

    // If not found, try to find any payment associated with this contract
    const anyPayment = payment || await Payment.findOne({ where: { contractId } });
    console.log(`[mark-paid] Contract ${contractId}: Payment (confirmed_for_payout) found = ${!!payment}, Any payment found = ${!!anyPayment}, current status = ${anyPayment?.status}`);

    // Use the confirmed_for_payout payment if found, otherwise use any payment
    const paymentToUpdate = payment || anyPayment;

    if (paymentToUpdate) {
      const previousStatus = paymentToUpdate.status;
      paymentToUpdate.status = 'completed';
      paymentToUpdate.paidAt = new Date();
      if (adminNotes) paymentToUpdate.adminNotes = adminNotes;
      await paymentToUpdate.save();
      console.log(`[mark-paid] Payment ${paymentToUpdate.id}: status changed from ${previousStatus} to ${paymentToUpdate.status}`);

      // Verify the change was persisted
      const verifyPayment = await Payment.findByPk(paymentToUpdate.id);
      console.log(`[mark-paid] VERIFICATION: Payment ${paymentToUpdate.id} status in DB = ${verifyPayment?.status}`);
      if (verifyPayment?.status !== 'completed') {
        console.error(`[mark-paid] ERROR: Payment status was not updated! Expected 'completed', got '${verifyPayment?.status}'`);
      }

      // Also update any other payments for this contract that might be in confirmed_for_payout
      const otherPayments = await Payment.findAll({
        where: {
          contractId,
          status: 'confirmed_for_payout',
          id: { [Op.ne]: paymentToUpdate.id }
        }
      });

      for (const otherPayment of otherPayments) {
        const otherPrevStatus = otherPayment.status;
        otherPayment.status = 'completed';
        otherPayment.paidAt = new Date();
        await otherPayment.save();
        console.log(`[mark-paid] Additional payment ${otherPayment.id}: status changed from ${otherPrevStatus} to completed`);
      }

      // Create a PaymentProof record if proof was uploaded
      if (proofOfPayment) {
        // Registro accesorio: el pago ya está asentado en el libro y en el contrato. Antes este create
        // faltaba userId y fileSize (obligatorios) y lanzaba SIEMPRE que se adjuntaba comprobante: la ruta
        // respondía 500 con el pago ya hecho, el trabajador nunca recibía el aviso y el admin reintentaba.
        // El comprobante de la transferencia al trabajador es evidencia de administración (kind 'note'),
        // no el recibo del cliente, y no pisa al recibo activo del pago.
        try {
          const proof = await PaymentProof.create({
            paymentId: paymentToUpdate.id,
            userId: adminId,
            fileUrl: String(proofOfPayment),
            fileName: 'comprobante-de-pago-al-trabajador',
            fileSize: 0,
            kind: 'note',
            uploadedByRole: 'admin',
            status: 'approved',
            uploadedAt: new Date(),
            verifiedBy: adminId,
            verifiedAt: new Date(),
            isActive: false,
            notes: `Comprobante de pago al trabajador - ${job?.title || 'Contrato'}`,
          } as any);
          console.log(`[mark-paid] PaymentProof created: ${proof.id} for payment ${paymentToUpdate.id}`);
        } catch (error: any) {
          // El pago ya está asentado, así que no se corta la respuesta, pero el comprobante de la transferencia se
          // perdía sin dejar rastro (sólo un console.error): ahora queda en el registro de dinero, con severidad alta.
          console.error(`[mark-paid] No se pudo guardar el comprobante (el pago ya está asentado): ${error.message}`);
          await logMoneyEvent({
            action: 'PAYOUT_PROOF_NOT_SAVED',
            actor: `admin:${adminId}`,
            severity: 'high',
            description: `Se pagó al trabajador pero NO se pudo guardar el comprobante de la transferencia: ${String(error?.message || error).slice(0, 300)}. Volvé a cargarlo.`,
            contractId,
            paymentId: String(paymentToUpdate.id),
            metadata: { archivo: proofOfPayment ? 'recibido' : 'sin archivo' },
          }).catch(() => undefined);
        }
      }
    } else if (respaldoDePublicacion) {
      // El contrato lo respaldaba el pago de la publicación: ese pago no cambia de estado (puede respaldar otros usos), pero el comprobante de la transferencia al
      // trabajador queda como evidencia en él.
      if (proofOfPayment) {
        try {
          await PaymentProof.create({
            paymentId: respaldoDePublicacion.pagoId,
            userId: adminId,
            fileUrl: String(proofOfPayment),
            fileName: 'comprobante-de-pago-al-trabajador',
            fileSize: 0,
            kind: 'note',
            uploadedByRole: 'admin',
            status: 'approved',
            uploadedAt: new Date(),
            verifiedBy: adminId,
            verifiedAt: new Date(),
            isActive: false,
            notes: `Comprobante de pago al trabajador - ${job?.title || 'Contrato'}`,
          } as any);
        } catch (error: any) {
          console.error(`[mark-paid] No se pudo guardar el comprobante en el pago de la publicación: ${error.message}`);
        }
      }
    } else {
      console.log(`[mark-paid] WARNING: No Payment record found for contract ${contractId}`);
    }

    // Notify worker about payment
    await Notification.create({
      recipientId: doer?.id,
      type: 'success',
      category: 'payment',
      title: '¡Pago recibido!',
      message: `Has recibido $${netAmount.toLocaleString('es-AR')} ARS por "${job?.title}". El pago ha sido transferido a tu cuenta bancaria.`,
      relatedModel: 'Contract',
      relatedId: contract.id,
      sentVia: ['in_app', 'email', 'push'],
      data: {
        amount: netAmount,
        contractId: contract.id,
        jobTitle: job?.title,
      },
    });

    // Generate worker payment invoice (async, don't block response)
    generateWorkerPaymentInvoice(contract.id).catch(err =>
      console.error('[Invoice] Failed to generate worker invoice:', err.message)
    );

    res.status(200).json({
      success: true,
      message: "Pago marcado como completado",
      paymentMethod: 'bank_transfer_manual',
      contract
    });
  } catch (error: any) {
    console.error("Error marking payment as paid:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error al marcar pago"
    });
  }
});

/**
 * Fix stuck payment - marks all payments for a contract as completed
 * POST /api/admin/pending-payments/:contractId/fix-status
 */
router.post("/:contractId/fix-status", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { contractId } = req.params;
    const adminId = req.user.id;

    // Validate UUID
    if (!isValidUUID(contractId)) {
      res.status(400).json({ success: false, message: "ID de contrato inválido" });
      return;
    }

    // Find all payments for this contract
    const allPayments = await Payment.findAll({ where: { contractId } });

    console.log(`[fix-status] Contract ${contractId}: Found ${allPayments.length} payments`);
    allPayments.forEach(p => {
      console.log(`[fix-status] - Payment ${p.id}: status=${p.status}, type=${p.paymentType}`);
    });

    // Check the contract
    const contract = await Contract.findByPk(contractId);
    console.log(`[fix-status] Contract status: ${contract?.status}, paymentStatus: ${contract?.paymentStatus}, paymentProofUrl: ${contract?.paymentProofUrl ? 'YES' : 'NO'}`);

    // Update all payments to completed
    let updatedCount = 0;
    for (const payment of allPayments) {
      if (payment.status !== 'completed') {
        const prevStatus = payment.status;
        payment.status = 'completed';
        payment.paidAt = new Date();
        await payment.save();
        console.log(`[fix-status] Payment ${payment.id}: ${prevStatus} -> completed`);
        updatedCount++;
      }
    }

    res.status(200).json({
      success: true,
      message: `Fixed ${updatedCount} payments for contract ${contractId}`,
      paymentsFound: allPayments.length,
      paymentsUpdated: updatedCount,
      contractStatus: contract?.status,
      contractPaymentStatus: contract?.paymentStatus,
    });
  } catch (error: any) {
    console.error("Error fixing payment status:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error al corregir estado del pago"
    });
  }
});

export default router;
