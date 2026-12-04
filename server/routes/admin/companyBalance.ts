import express, { Response } from "express";
import { protect, authorize } from "../../middleware/auth.js";
import { ESTADOS_SIN_PAGO, SQL_ES_UN_INTENTO_ANIDADO, emparejarIntentos, esEstadoSinPago } from "../../../shared/pagos/intentosDePago.js";
import { AuthRequest } from "../../types/index.js";
import { Payment } from "../../models/sql/Payment.model.js";
import { Contract } from "../../models/sql/Contract.model.js";
import { Membership } from "../../models/sql/Membership.model.js";
import { WithdrawalRequest } from "../../models/sql/WithdrawalRequest.model.js";
import { Advertisement } from "../../models/sql/Advertisement.model.js";
import { Promoter } from "../../models/sql/Promoter.model.js";
import { PaymentProof } from "../../models/sql/PaymentProof.model.js";
import { Job } from "../../models/sql/Job.model.js";
import { Op, literal } from 'sequelize';
import { fechaDelPedido } from '../../../shared/fechas/zonaArgentina.js';
import { cbuEnClaro, maskCBU } from '../../utils/encryption.js';

const router = express.Router();

// Get company balance overview (Owner only)
router.get(
  "/overview",
  protect,
  authorize("owner"),
  async (req: AuthRequest, res: Response) => {
    try {
      const now = new Date();
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

      // Total revenue from commissions (all in ARS for Argentina)
      const completedContracts = await Contract.findAll({
        where: { status: "completed" },
        attributes: ["price", "commission", "updatedAt"],
      });

      let totalRevenueARS = 0;
      let monthlyRevenueARS = 0;

      for (const contract of completedContracts) {
        const commission = Number(contract.commission) || 0;
        totalRevenueARS += commission;
        if (contract.updatedAt && contract.updatedAt >= startOfMonth) {
          monthlyRevenueARS += commission;
        }
      }

      // Membership revenue
      const membershipPayments = await Payment.findAll({
        where: {
          status: "approved",
          [Op.or]: [
            { description: { [Op.iLike]: '%membership%' } },
            { description: { [Op.iLike]: '%membresía%' } },
            { paymentType: 'membership' }
          ]
        },
        attributes: ["amount", "currency", "amountUsd", "amountArs", "createdAt"],
      });

      let totalMembershipRevenueARS = 0;
      let totalMembershipRevenueUSD = 0;
      let monthlyMembershipRevenueARS = 0;
      let monthlyMembershipRevenueUSD = 0;

      for (const payment of membershipPayments) {
        // Use amountArs/amountUsd if available, otherwise use amount with currency
        const arsAmount = Number(payment.amountArs) || (payment.currency === 'ARS' ? Number(payment.amount) || 0 : 0);
        const usdAmount = Number(payment.amountUsd) || (payment.currency === 'USD' ? Number(payment.amount) || 0 : 0);

        totalMembershipRevenueARS += arsAmount;
        totalMembershipRevenueUSD += usdAmount;

        if (payment.createdAt >= startOfMonth) {
          monthlyMembershipRevenueARS += arsAmount;
          monthlyMembershipRevenueUSD += usdAmount;
        }
      }

      // Advertisement revenue
      const promoters = await Promoter.findAll({
        where: { status: { [Op.in]: ["active", "ended"] } },
        attributes: ["pricing", "analytics"],
      });

      let totalAdRevenueARS = 0;
      let totalAdRevenueUSD = 0;

      for (const promoter of promoters) {
        const totalPaid = Number(promoter.pricing?.totalPaid) || 0;
        if (promoter.pricing?.currency === "USD") {
          totalAdRevenueUSD += totalPaid;
        } else {
          totalAdRevenueARS += totalPaid;
        }
      }

      // Avisos y promociones cobrados: el ingreso de DOAPP es el precio sin IVA ni costo de la pasarela (queda en el desglose del pago).
      const pagosDePublicidad = await Payment.findAll({
        where: { paymentType: { [Op.in]: ["advertisement", "profile_promotion"] }, status: "completed" } as any,
        attributes: ["amount", "metadata"],
      });
      for (const pago of pagosDePublicidad as any[]) totalAdRevenueARS += Number(pago.metadata?.neto) || 0;

      // Pending withdrawals (all in ARS)
      const pendingWithdrawals = await WithdrawalRequest.findAll({
        where: { status: { [Op.in]: ["pending", "approved", "processing"] } },
        attributes: ["amount"],
      });

      let pendingWithdrawalsARS = 0;

      for (const withdrawal of pendingWithdrawals) {
        pendingWithdrawalsARS += Number(withdrawal.amount) || 0;
      }

      // Active memberships count
      const activeMemberships = await Membership.count({
        where: { status: "active" },
      });

      const proMemberships = await Membership.count({
        where: { status: "active", plan: "PRO" },
      });

      const superProMemberships = await Membership.count({
        where: { status: "active", plan: "SUPER_PRO" },
      });

      // Real recurring revenue per plan: sum of the ARS price each active
      // membership pays (locked at its purchase-day dólar blue rate).
      const proRevenueARS =
        (await Membership.sum("priceARS", { where: { status: "active", plan: "PRO" } })) || 0;
      const superProRevenueARS =
        (await Membership.sum("priceARS", { where: { status: "active", plan: "SUPER_PRO" } })) || 0;

      // Active promoters
      const activePromoters = await Promoter.count({
        where: { status: "active", isEnabled: true },
      });

      // Calculate net balance (revenue - pending withdrawals)
      const netBalanceARS = totalRevenueARS + totalMembershipRevenueARS + totalAdRevenueARS - pendingWithdrawalsARS;
      const netBalanceUSD = totalMembershipRevenueUSD + totalAdRevenueUSD;

      res.json({
        revenue: {
          commissions: {
            totalARS: totalRevenueARS,
            totalUSD: 0,
            monthlyARS: monthlyRevenueARS,
            monthlyUSD: 0,
          },
          memberships: {
            totalARS: totalMembershipRevenueARS,
            totalUSD: totalMembershipRevenueUSD,
            monthlyARS: monthlyMembershipRevenueARS,
            monthlyUSD: monthlyMembershipRevenueUSD,
            activeCount: activeMemberships,
            proCount: proMemberships,
            superProCount: superProMemberships,
            proRevenueARS,
            superProRevenueARS,
          },
          advertisements: {
            totalARS: totalAdRevenueARS,
            totalUSD: totalAdRevenueUSD,
            activePromotersCount: activePromoters,
          },
          total: {
            ARS: totalRevenueARS + totalMembershipRevenueARS + totalAdRevenueARS,
            USD: totalMembershipRevenueUSD + totalAdRevenueUSD,
          },
        },
        expenses: {
          pendingWithdrawals: {
            ARS: pendingWithdrawalsARS,
            USD: 0,
          },
        },
        netBalance: {
          ARS: netBalanceARS,
          USD: netBalanceUSD,
        },
      });
    } catch (error) {
      console.error("Error fetching company balance:", error);
      res.status(500).json({ message: "Error al obtener balance de empresa" });
    }
  }
);

// Get detailed revenue breakdown (Owner only)
router.get(
  "/revenue-breakdown",
  protect,
  authorize("owner"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { startDate, endDate } = req.query;

      const where: any = { status: "completed" };

      if (startDate || endDate) {
        where.updatedAt = {};
        if (startDate) where.updatedAt[Op.gte] = fechaDelPedido(startDate);
        if (endDate) where.updatedAt[Op.lte] = fechaDelPedido(endDate, 'final');
      }

      const contracts = await Contract.findAll({
        where,
        attributes: ["id", "price", "commission", "updatedAt"],
        include: [
          { association: "client", attributes: ["name", "email"] },
          { association: "doer", attributes: ["name", "email"] },
          { association: "job", attributes: ["title"] },
        ],
        order: [["updatedAt", "DESC"]],
      });

      const breakdown = contracts.map((contract: any) => ({
        contractId: contract.id,
        title: contract.job?.title || 'Sin título',
        client: contract.client,
        doer: contract.doer,
        contractValue: contract.price,
        currency: 'ARS',
        commission: contract.commission,
        commissionPercentage: ((contract.commission || 0) / contract.price) * 100,
        completedAt: contract.updatedAt,
      }));

      res.json({ breakdown });
    } catch (error) {
      console.error("Error fetching revenue breakdown:", error);
      res.status(500).json({ message: "Error al obtener desglose de ingresos" });
    }
  }
);

// Get monthly revenue trends (Owner only)
router.get(
  "/trends",
  protect,
  authorize("owner"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { months = 12 } = req.query;

      const monthsAgo = new Date();
      monthsAgo.setMonth(monthsAgo.getMonth() - Number(months));

      // Aggregate contracts by month - TODO: implement with Sequelize raw query
      const contractRevenue: any[] = [];

      // Aggregate membership payments by month - TODO: implement with Sequelize raw query
      const membershipRevenue: any[] = [];

      res.json({
        contractRevenue,
        membershipRevenue,
      });
    } catch (error) {
      console.error("Error fetching revenue trends:", error);
      res.status(500).json({ message: "Error al obtener tendencias de ingresos" });
    }
  }
);

// Get all financial transactions/movements (Owner/Admin only)
router.get(
  "/transactions",
  protect,
  authorize("owner", "super_admin", "admin"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { page = 1, limit = 50, type, status, startDate, endDate, search } = req.query;

      const offset = (Number(page) - 1) * Number(limit);

      // Build Sequelize where clause
      const where: any = {};
      if (type && type !== 'all') where.paymentType = type;
      if (status && status !== 'all') where.status = status;
      if (startDate || endDate) {
        where.createdAt = {};
        if (startDate) where.createdAt[Op.gte] = fechaDelPedido(startDate);
        if (endDate) where.createdAt[Op.lte] = fechaDelPedido(endDate, 'final');
      }

      // Seed accounts were being dropped in JS after the page was fetched,
      // which made each page a different size and, worse, made the total a
      // count of the page. Excluding them in SQL lets COUNT be truthful.
      const notMockup = (fk: string) => literal(
        `NOT EXISTS (SELECT 1 FROM users mu WHERE mu.id = "Payment"."${fk}"` +
        ` AND (mu.email LIKE '%@example.com' OR mu.email LIKE '%@test.com'))`
      );
      const conditions: any[] = [notMockup("payer_id"), notMockup("recipient_id")];

      // Searched in SQL for the same reason as the other admin lists: the page
      // is 50 rows and a match outside it is otherwise unreachable.
      //
      // Written as EXISTS subqueries rather than `$payer.name$`: this query
      // paginates over a hasMany include, so Sequelize wraps it in a subquery
      // and the joined aliases are not visible from the outer WHERE. The term
      // travels as a bound parameter, never as concatenated SQL.
      const q = typeof search === 'string' ? search.trim() : '';
      const replacements: any = {};
      if (q) {
        replacements.q = `%${q}%`;
        const parts = [
          `EXISTS (SELECT 1 FROM users su WHERE su.id = "Payment"."payer_id" AND su.name ILIKE :q)`,
          `EXISTS (SELECT 1 FROM users su WHERE su.id = "Payment"."recipient_id" AND su.name ILIKE :q)`,
          `EXISTS (SELECT 1 FROM contracts sc JOIN jobs sj ON sj.id = sc.job_id
                   WHERE sc.id = "Payment"."contract_id" AND sj.title ILIKE :q)`,
          `CAST("Payment"."id" AS TEXT) ILIKE :q`,
        ];
        conditions.push(literal(`(${parts.join(" OR ")})`));
      }
      // Los intentos de pago que no se completaron (se tocó «Pagar» y no se pagó) no se listan por su cuenta cuando después hubo un pago efectivo del mismo
      // trato: van anidados dentro de ese pago, solo como rastro. Con un filtro de estado puesto se muestran todos (si no, «pendientes» saldría vacío).
      const sinFiltroDeEstado = !status || status === 'all';
      if (sinFiltroDeEstado) conditions.push(literal(`NOT ${SQL_ES_UN_INTENTO_ANIDADO}`));
      where[Op.and] = conditions;

      // Withdrawals live in a separate model (WithdrawalRequest). When the admin
      // filters by "withdrawal", list those here mapped to the transaction shape,
      // with proper pagination.
      if (type === 'withdrawal') {
        const wWhere: any = {};
        if (status && status !== 'all') wWhere.status = status;
        if (startDate || endDate) {
          wWhere.requestedAt = {};
          if (startDate) wWhere.requestedAt[Op.gte] = fechaDelPedido(startDate);
          if (endDate) wWhere.requestedAt[Op.lte] = fechaDelPedido(endDate, 'final');
        }
        const { count, rows } = await WithdrawalRequest.findAndCountAll({
          where: wWhere,
          include: [{ association: 'user', attributes: ['name', 'email'], required: false }],
          order: [['requestedAt', 'DESC']],
          offset,
          limit: Number(limit),
        });
        const wTransactions = rows
          .filter((w: any) => !(w.user?.email || '').match(/@(example|test)\.com$/))
          .map((w: any) => ({
            id: w.id,
            date: w.requestedAt || w.createdAt,
            type: 'withdrawal',
            // A completed withdrawal means the money left the platform → "Retirado"
            status: w.status === 'completed' ? 'withdrawn' : w.status,
            totalAmount: Number(w.amount) || 0,
            currency: 'ARS',
            platformFee: 0,
            platformFeePercentage: 0,
            doer: null,
            jobTitle: null,
            jobPrice: null,
            contract: null,
            payer: null,
            recipient: w.user ? { name: w.user.name, email: w.user.email } : null,
            isEscrow: false,
            escrowAmount: 0,
            escrowReleased: false,
            paymentMethod: 'bank_transfer',
            description: `Retiro · ${w.bankingInfo?.bankName || 'Banco'} · CBU ${(() => { const claro = cbuEnClaro(w.bankingInfo?.cbu); return claro ? maskCBU(claro) : '—'; })()}`,
            proofOfTransfer: w.proofOfTransfer || null,
          }));
        res.json({
          success: true,
          data: {
            transactions: wTransactions,
            pagination: { total: count, page: Number(page), limit: Number(limit), pages: Math.ceil(count / Number(limit)) },
          },
        });
        return;
      }

      // Get payments with contract, user details, and payment proof
      const payments = await Payment.findAll({
        where,
        include: [
          { association: 'payer', attributes: ['name', 'email'] },
          { association: 'recipient', attributes: ['name', 'email'] },
          {
            association: 'contract',
            attributes: ['price', 'commission', 'status'],
            include: [
              { association: 'client', attributes: ['name', 'email'] },
              { association: 'doer', attributes: ['name', 'email'] },
              { association: 'job', attributes: ['title'] }
            ]
          },
          {
            model: PaymentProof,
            as: 'proofs',
            where: { isActive: true },
            required: false,
            attributes: ['id', 'fileUrl', 'fileType', 'fileName', 'status', 'uploadedAt', 'isOwnBankAccount', 'thirdPartyAccountHolder', 'senderBankName']
          }
        ],
        order: [['createdAt', 'DESC']],
        offset,
        limit: Number(limit),
        replacements,
      });

      // Seed accounts are already excluded by the WHERE clause above.
      const realPayments = payments;

      // Counted over the whole table, not over the page. This used to be
      // `realPayments.length`, so `pages` was always 1 and the admin could
      // never reach anything older than the 50 most recent movements.
      const total = Number(await Payment.count({ where, replacements } as any));

      // Get payment IDs for job_publication payments to find associated jobs
      const publicationPaymentIds = realPayments
        .filter((p: any) => p.paymentType === 'job_publication')
        .map((p: any) => p.id);

      // Find jobs that have these publication payments
      const jobsWithPublicationPayments = publicationPaymentIds.length > 0
        ? await Job.findAll({
            where: { publicationPaymentId: { [Op.in]: publicationPaymentIds } },
            attributes: ['id', 'title', 'publicationPaymentId', 'doerId', 'price'],
            include: [
              { association: 'doer', attributes: ['id', 'name', 'email'] }
            ]
          })
        : [];

      // Create a map of paymentId -> job for quick lookup
      const paymentToJobMap = new Map<string, any>();
      for (const job of jobsWithPublicationPayments) {
        if (job.publicationPaymentId) {
          paymentToJobMap.set(job.publicationPaymentId, job);
        }
      }

      // Los intentos de pago sin completar de cada pago efectivo de esta página (rastro, sin dinero).
      const intentosPorPago = new Map<string, any[]>();
      if (sinFiltroDeEstado) {
        // El pago que cuenta es el último de cada operación, esté pagado o todavía no (si el último sigue sin confirmar, los anteriores son sus intentos).
        const efectivos = realPayments;
        if (efectivos.length > 0) {
          const candidatos: any[] = await Payment.findAll({
            where: {
              status: { [Op.in]: [...ESTADOS_SIN_PAGO] },
              payerId: { [Op.in]: [...new Set(efectivos.map((p: any) => p.payerId).filter(Boolean))] },
              paymentType: { [Op.in]: [...new Set(efectivos.map((p: any) => p.paymentType))] },
            } as any,
            attributes: ['id', 'status', 'payerId', 'paymentType', 'jobId', 'contractId', 'metadata', 'createdAt', 'amount', 'description', 'paymentMethod'],
            order: [['createdAt', 'ASC']],
            limit: 500,
          });
          const paraEmparejar = (p: any) => ({ id: p.id, status: p.status, payerId: p.payerId, paymentType: p.paymentType, jobId: p.jobId, metadataJobId: p.metadata?.jobId, contractId: p.contractId, descripcion: p.description, monto: p.amount, createdAt: p.createdAt });
          const porId = new Map(candidatos.map((c: any) => [c.id, c]));
          const emparejados = emparejarIntentos(efectivos.map(paraEmparejar), candidatos.map(paraEmparejar));
          for (const [pagoId, intentos] of emparejados) {
            intentosPorPago.set(pagoId, intentos.map((i) => {
              const c: any = porId.get(i.id);
              return { id: c.id, date: c.createdAt, status: c.status, totalAmount: c.amount, paymentMethod: c.paymentMethod };
            }));
          }
        }
      }

      // Format transactions (only real user transactions)
      const transactions = realPayments.map((payment: any) => {
        const contract = payment.contract;
        const activeProof = payment.proofs && payment.proofs.length > 0 ? payment.proofs[0] : null;

        // Calculate commission details from payment or contract
        let platformFee = Number(payment.platformFee) || 0;
        let platformFeePercentage = Number(payment.platformFeePercentage) || 0;

        // If payment doesn't have commission but contract does, calculate it
        if (platformFee === 0 && contract && contract.commission > 0) {
          platformFee = Number(contract.commission);
          const price = Number(contract.price) || Number(payment.amount) || 0;
          if (price > 0) {
            platformFeePercentage = (platformFee / price) * 100;
          }
        }

        // Get doer from contract or from job (for job_publication payments)
        let doer = contract?.doer || null;
        let jobTitle = contract?.job?.title || null;
        let jobPrice = contract?.price || null;

        // For job_publication payments, look up the associated job
        if (!doer && payment.paymentType === 'job_publication') {
          const associatedJob = paymentToJobMap.get(payment.id);
          if (associatedJob) {
            doer = associatedJob.doer || null;
            jobTitle = associatedJob.title;
            jobPrice = associatedJob.price;
          }
        }

        // Escrow amount: for escrow payments, use the payment amount
        // For contract payments, use contract price minus commission
        let escrowAmount = 0;
        if (payment.isEscrow || payment.paymentType === 'escrow_deposit' || payment.paymentType === 'contract_payment') {
          escrowAmount = Number(payment.escrowAmount) || Number(payment.amount) || 0;
        }

        return {
          id: payment.id,
          // Para ir a gestionar el contrato desde la lista (el `include` del contrato no trae su id).
          contractId: payment.contractId ?? null,
          date: payment.createdAt,
          type: payment.paymentType,
          status: payment.status,

          // Amounts
          totalAmount: payment.amount || payment.amountARS || payment.amountUSD || 0,
          currency: payment.currency || 'ARS',

          // Commission details
          platformFee,
          platformFeePercentage,

          // Doer (worker) - from contract or job
          doer,

          // Job info (for job_publication without contract)
          jobTitle,
          jobPrice,

          // Contract details
          contract: contract ? {
            id: contract.id,
            title: contract.job?.title || 'Sin título',
            price: contract.price,
            currency: 'ARS',
            commission: contract.commission,
            status: contract.status,
            client: contract.client,
            doer: contract.doer
          } : null,

          // Payment details
          payer: payment.payer,
          recipient: payment.recipient,

          // Escrow details
          isEscrow: payment.isEscrow,
          escrowAmount,
          escrowReleased: payment.status === 'released' || payment.status === 'completed',

          // Payment method details
          paymentMethod: payment.paymentMethod,
          cardBrand: payment.cardBrand,
          cardLastFourDigits: payment.cardLastFourDigits,
          paymentMethodId: payment.paymentMethodId,

          // Bank transfer details (from PaymentProof)
          isOwnBankAccount: activeProof?.isOwnBankAccount,
          thirdPartyAccountHolder: activeProof?.thirdPartyAccountHolder,
          senderBankName: activeProof?.senderBankName,

          // Uploaded payment proofs (receipts) — so the transaction modal can show them
          proofs: (payment.proofs || []).map((pr: any) => ({
            id: pr.id,
            fileUrl: pr.fileUrl,
            fileType: pr.fileType,
            fileName: pr.fileName,
            status: pr.status,
            uploadedAt: pr.uploadedAt,
          })),
          hasProof: !!(payment.proofs && payment.proofs.length > 0),

          // Associated job for job_publication payments (enables linking to the publication)
          jobId: paymentToJobMap.get(payment.id)?.id || null,

          // Intentos de pago anteriores que no se completaron (rastro, sin dinero): se muestran anidados a este pago.
          intentos: intentosPorPago.get(payment.id) ?? [],

          // Payment IDs
          paypalOrderId: payment.paypalOrderId,
          paypalCaptureId: payment.paypalCaptureId,
          mercadopagoPaymentId: payment.mercadopagoPaymentId,

          // Description
          description: payment.description,

          // Refund info
          refundedAt: payment.refundedAt,
          refundAmount: payment.refundAmount
        };
      });

      res.json({
        success: true,
        data: {
          transactions,
          pagination: {
            total,
            page: Number(page),
            limit: Number(limit),
            pages: Math.ceil(total / Number(limit))
          }
        }
      });
    } catch (error) {
      console.error("Error fetching transactions:", error);
      res.status(500).json({
        success: false,
        message: "Error al obtener transacciones"
      });
    }
  }
);

// Get transaction statistics (Owner/Admin only)
router.get(
  "/transaction-stats",
  protect,
  authorize("owner", "super_admin", "admin"),
  async (req: AuthRequest, res: Response) => {
    try {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

      // Total transactions by type - TODO: implement with Sequelize raw query
      const totalByType: any[] = [];

      // Escrow stats
      const escrowHeld = await Payment.count({
        where: { isEscrow: true, status: "held_escrow" }
      });

      // Escrow total - TODO: implement with Sequelize raw query
      const escrowTotal: any[] = [];

      // Recent activity (last 30 days)
      const recentTransactions = await Payment.count({
        where: { createdAt: { [Op.gte]: thirtyDaysAgo } }
      });

      // Recent revenue - TODO: implement with Sequelize raw query
      const recentRevenue: any[] = [];

      res.json({
        success: true,
        data: {
          totalByType,
          escrow: {
            held: escrowHeld,
            totals: escrowTotal
          },
          recent: {
            transactions: recentTransactions,
            revenue: recentRevenue[0]?.total || 0
          }
        }
      });
    } catch (error) {
      console.error("Error fetching transaction stats:", error);
      res.status(500).json({
        success: false,
        message: "Error al obtener estadísticas"
      });
    }
  }
);

export default router;
