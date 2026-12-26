import express, { Response } from "express";
import { caminoReemplazado } from '../../middleware/caminoReemplazado.js';
import { protect, AuthRequest } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/permissions.js";
import { Contract } from "../../models/sql/Contract.model.js";
import { User } from "../../models/sql/User.model.js";
import { Job } from "../../models/sql/Job.model.js";
import { Op } from 'sequelize';
import { cbuEnClaro, maskCBU } from "../../utils/encryption.js";

const router = express.Router();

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


// Spec 009, T9 (R6): el pago a mano al trabajador ya no existe. Los cobros se acreditan en el saldo al terminar el contrato y se retiran desde
// Retiros. Las rutas viejas responden 410 con cualquier rol (y aunque se pida forzar) y no tocan nada. Van al final: `/completed/list` (el
// historial, de solo lectura) se atiende antes que `/:contractId`. T11: también la consulta «¿por qué no está en Pagos a trabajadores?» (esa lista ya no existe).
router.get("/", protect, caminoReemplazado);
router.get("/explicar/:texto", protect, caminoReemplazado);
router.get("/export/csv", protect, caminoReemplazado);
router.post("/upload-proof", protect, caminoReemplazado);
router.get("/:contractId", protect, caminoReemplazado);
router.post("/:contractId/request-banking-info", protect, caminoReemplazado);
router.post("/:contractId/mark-paid", protect, caminoReemplazado);
router.post("/:contractId/fix-status", protect, caminoReemplazado);

export default router;
