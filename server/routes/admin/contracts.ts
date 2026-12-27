import express, { Request, Response } from "express";
import { contratoAbierto } from '../../services/contratoCerrado.js';
import { Contract } from "../../models/sql/Contract.model.js";
import { User } from "../../models/sql/User.model.js";
import { Job } from "../../models/sql/Job.model.js";
import { Payment } from "../../models/sql/Payment.model.js";
import { PaymentProof } from "../../models/sql/PaymentProof.model.js";
import { Notification } from "../../models/sql/Notification.model.js";
import { protect } from "../../middleware/auth.js";
import { requirePermission, requireRole } from "../../middleware/permissions.js";
import { verifyOwnerPassword } from "../../middleware/ownerVerification.js";
import { logAudit, getSeverityForAction, detectChanges } from "../../utils/auditLog.js";
import emailService from "../../services/email.js";
import type { AuthRequest } from "../../types/index.js";
import { Op, literal } from "sequelize";
import { calculateCommission } from "../../services/commissionService.js";
import { isValidUUID } from "../../utils/sanitizer.js";
import { idsDeContratosPorPago, pagosSinVincularPorContrato, vincularPagoAlContrato } from "../../services/vinculoDePagos.js";
import { bloqueoPorAprobacionPropia } from "../../services/aprobacionDePagos.js";
import { resumenesDeTrabajos } from "../../services/panelDePublicaciones.js";

const escapeLike = (s: string) => s.replace(/[%_\\]/g, '\\$&').replace(/'/g, "''");

const router = express.Router();

router.use(protect);

// @route   GET /api/admin/contracts
// @desc    Obtener lista de contratos
// @access  Admin+
router.get(
  "/",
  requirePermission("contracts:read"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const {
        page = "1",
        limit = "50",
        status,
        paymentStatus,
        isDeleted,
        isHidden,
        userId,
        search,
        sortBy = "createdAt",
        sortOrder = "desc",
      } = req.query;

      const where: any = {};

      if (status) where.status = status;
      if (paymentStatus) where.paymentStatus = paymentStatus;
      if (isDeleted !== undefined) where.isDeleted = isDeleted === "true";
      if (isHidden !== undefined) where.isHidden = isHidden === "true";
      if (userId) {
        where[Op.or] = [
          { clientId: userId },
          { doerId: userId },
        ];
      }

      // Cross-table search: by contract ID, job ID, client ID, doer ID OR PAYMENT ID (partial or full)
      if (search && !userId) {
        const searchStr = String(search).trim();
        if (/^[0-9a-f-]{4,}$/i.test(searchStr)) {
          // Por un pago: el contrato que ese pago respalda, por las tres vías (contract_id, pago de la publicación del trabajo, cotización pagada
          // que todavía no se vinculó). Antes un id de pago no encontraba nada: la búsqueda solo miraba ids de contrato, trabajo, cliente y trabajador.
          const idsPorPago = await idsDeContratosPorPago(searchStr);
          where[Op.or] = [
            literal(`CAST("Contract"."id" AS TEXT) ILIKE '%${escapeLike(searchStr)}%'`),
            literal(`CAST("Contract"."job_id" AS TEXT) ILIKE '%${escapeLike(searchStr)}%'`),
            literal(`CAST("Contract"."client_id" AS TEXT) ILIKE '%${escapeLike(searchStr)}%'`),
            literal(`CAST("Contract"."doer_id" AS TEXT) ILIKE '%${escapeLike(searchStr)}%'`),
            ...(idsPorPago.length ? [{ id: { [Op.in]: idsPorPago } }] : []),
          ];
        }
        // Text search handled client-side (names, titles)
      }

      const offset = (parseInt(page as string) - 1) * parseInt(limit as string);
      const order: any = [[sortBy as string, sortOrder === "desc" ? "DESC" : "ASC"]];

      const [contractsRaw, total] = await Promise.all([
        Contract.findAll({
          where,
          include: [
            { model: User, as: "client", attributes: ["id", "name", "email"] },
            { model: User, as: "doer", attributes: ["id", "name", "email"] },
            { model: Job, as: "job", attributes: ["id", "title", "publicationPaymentId"] },
          ],
          order,
          offset,
          limit: parseInt(limit as string),
        }),
        Contract.count({ where }),
      ]);

      // Fetch payments for each contract separately to avoid association issues
      const contractIds = contractsRaw.map(c => c.id);
      const payments = contractIds.length > 0 ? await Payment.findAll({
        where: { contractId: { [Op.in]: contractIds } },
        include: [
          {
            model: PaymentProof,
            as: "proofs",
            required: false,
            where: { isActive: true },
            attributes: ["id", "fileUrl", "status", "uploadedAt", "isActive"]
          }
        ],
        attributes: ["id", "status", "amount", "platformFee", "contractId"]
      }) : [];

      // Map payments by contractId
      const paymentsByContractId = new Map<string, any>();
      for (const payment of payments) {
        paymentsByContractId.set(payment.contractId!, payment);
      }

      // Un contrato SIN pago propio puede estar respaldado por el pago de la publicación del trabajo, o tener una cotización pagada que quedó suelta
      // (sin `contract_id`). Se muestran las dos cosas para que no parezca que no tiene pago (ver services/vinculoDePagos.ts).
      const idsDePublicacion = [...new Set(contractsRaw.filter((c: any) => !paymentsByContractId.has(c.id) && c.job?.publicationPaymentId).map((c: any) => String(c.job.publicationPaymentId)))];
      const publicaciones: any[] = idsDePublicacion.length
        ? await Payment.findAll({ where: { id: { [Op.in]: idsDePublicacion } }, attributes: ["id", "status", "amount", "paymentType"] })
        : [];
      const publicacionPorId = new Map<string, any>(publicaciones.map((p) => [String(p.id), p.toJSON()]));
      const sueltosPorContrato = await pagosSinVincularPorContrato(
        contractsRaw.filter((c: any) => !paymentsByContractId.has(c.id)).map((c: any) => ({ id: c.id, jobId: c.jobId, doerId: c.doerId, clientId: c.clientId, status: c.status })),
      );

      // La situación de punta a punta de cada contrato (trabajo + contratos + pagos): la MISMA cuenta que el panel de Publicaciones y la lista de Pagos
      // (regla del dueño, 2026-11-12: «todo debe estar con los mismos estados»). Se calcula en cada lectura, así que nunca queda desfasada.
      const idsDeTrabajos = [...new Set(contractsRaw.map((c: any) => String(c.jobId)).filter(Boolean))];
      const trabajosDeLaPagina: any[] = idsDeTrabajos.length
        ? await Job.findAll({ where: { id: { [Op.in]: idsDeTrabajos } } as any, attributes: ["id", "status", "publicationPaid", "publicationPaymentId", "cancellationRequestedAt"] })
        : [];
      const resumenes = await resumenesDeTrabajos(trabajosDeLaPagina);

      // Attach payments to contracts
      const contracts = contractsRaw.map(contract => {
        const contractJson: any = contract.toJSON();
        const resumen = resumenes.get(String((contract as any).jobId));
        contractJson.situacion = resumen ? { estadoFinal: resumen.estadoFinal, contrato: resumen.contrato, pago: resumen.pago, alerta: resumen.alerta } : null;
        contractJson.payment = paymentsByContractId.get(contract.id) || null;
        const idPub = (contract as any).job?.publicationPaymentId;
        contractJson.pagoDePublicacion = !contractJson.payment && idPub ? publicacionPorId.get(String(idPub)) ?? null : null;
        contractJson.pagosSinVincular = sueltosPorContrato.get(String(contract.id)) ?? [];
        return contractJson;
      });

      res.json({
        success: true,
        data: contracts,
        pagination: {
          page: parseInt(page as string),
          limit: parseInt(limit as string),
          total,
          pages: Math.ceil(total / parseInt(limit as string)),
        },
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

/**
 * Vincular a mano un pago suelto a un contrato.
 * POST /api/admin/contracts/:id/link-payment   { paymentId, motivo }
 *
 * Una cotización pagada queda con `contract_id` vacío hasta que se aprueba el contrato; si un administrador aprobó el pago ANTES, el vínculo no se
 * hacía nunca (ver services/vinculoDePagos.ts) y el contrato no aparecía al buscarlo por su pago ni tenía pago «propio» del cual cobrar el trabajador.
 * Esto no mueve dinero ni cambia estados: solo deja que el pago cuente como el del contrato. Pide un motivo escrito y queda anotado con severidad alta.
 * Quien es parte del pago (lo pagó o lo cobra) no lo vincula: lo hace otra persona del equipo (salvo el dueño).
 */
router.post(
  "/:id/link-payment",
  requireRole("admin", "super_admin", "owner"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const contratoId = String(req.params.id);
      const { paymentId, motivo } = (req.body || {}) as { paymentId?: string; motivo?: string };
      if (!isValidUUID(contratoId) || !paymentId || !isValidUUID(String(paymentId))) {
        res.status(400).json({ success: false, code: "VINCULO_ID_INVALIDO", message: "Hacen falta el id completo del contrato y el id completo del pago." });
        return;
      }
      const razon = String(motivo ?? "").trim().replace(/\s+/g, " ");
      if (razon.length < 15) {
        res.status(400).json({ success: false, code: "VINCULO_SIN_MOTIVO", message: "Escribí el motivo del vínculo (al menos 15 caracteres): cómo comprobaste que ese pago es de este contrato." });
        return;
      }

      const pago: any = await Payment.findByPk(String(paymentId), { attributes: ["id", "payerId", "recipientId", "status", "amount"] });
      if (!pago) {
        res.status(404).json({ success: false, code: "VINCULO_PAGO_NO_ENCONTRADO", message: "No existe ese pago." });
        return;
      }
      const bloqueoPropio = bloqueoPorAprobacionPropia(pago, req.user);
      if (bloqueoPropio) {
        res.status(bloqueoPropio.status).json(bloqueoPropio.body);
        return;
      }

      const r = await vincularPagoAlContrato(String(paymentId), contratoId);
      if (r.ok === false) {
        res.status(r.status).json({ success: false, code: r.code, message: r.message });
        return;
      }

      void logAudit({
        req,
        action: "payment.link_contract",
        category: "payment",
        severity: "high",
        description: `Vinculó el pago ${r.pagoId} al contrato ${r.contratoId}: ${razon}`,
        targetModel: "Payment",
        targetId: r.pagoId,
        metadata: { contratoId: r.contratoId, motivo: razon, estadoDelPago: pago.status, monto: Number(pago.amount) || null },
      });

      res.json({
        success: true,
        message: "Pago vinculado al contrato. Seguí desde «Pagos»: verificar la garantía y confirmar para pagar al trabajador.",
        data: { paymentId: r.pagoId, contractId: r.contratoId },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || "Error del servidor" });
    }
  }
);

// @route   POST /api/admin/contracts/create
// @desc    Crear contrato (Admin)
// @access  Admin+
/**
 * Levantar la retención por alerta de fraude.
 * POST /api/admin/contracts/:id/clear-fraud-hold
 *
 * Se pide una justificación escrita. No es burocracia: la retención la puso una
 * máquina y la levanta una persona, así que lo único que queda para entender
 * después por qué se liberó ese pago es lo que esa persona escribió.
 *
 * No se puede "volver a poner" desde acá a propósito. Si aparece una razón
 * nueva, corresponde una disputa, que tiene su propio proceso y su propia
 * evidencia.
 */
router.post(
  "/:id/clear-fraud-hold",
  requirePermission("contract:update"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { justificacion } = req.body;

      if (!justificacion || String(justificacion).trim().length < 15) {
        res.status(400).json({
          success: false,
          message:
            "Contá en una o dos frases por qué considerás que el pago puede liberarse. " +
            "Es lo único que va a quedar para entender esta decisión más adelante.",
        });
        return;
      }

      const contract = await Contract.findByPk(req.params.id);
      if (!contract) {
        res.status(404).json({ success: false, message: "Contrato no encontrado" });
        return;
      }

      if (!(contract as any).fraudHoldAt || (contract as any).fraudHoldClearedAt) {
        res.status(400).json({
          success: false,
          message: "Este contrato no tiene una retención por fraude activa.",
        });
        return;
      }

      (contract as any).fraudHoldClearedAt = new Date();
      (contract as any).fraudHoldClearedBy = req.user.id;
      await contract.save();

      const { logMoneyEvent } = await import("../../utils/auditLog.js");
      await logMoneyEvent({
        action: "FRAUD_HOLD_CLEARED",
        actor: `admin:${req.user.id}`,
        severity: "critical",
        description: `Se levantó la retención por fraude. Justificación: ${String(justificacion).trim()}`,
        contractId: contract.id,
        monto: Number(contract.price),
        cuentas: { clienteId: contract.clientId, trabajadorId: contract.doerId },
        metadata: {
          retenidoDesde: (contract as any).fraudHoldAt,
          motivoRetencion: (contract as any).fraudHoldReason,
          justificacion: String(justificacion).trim(),
          adminId: req.user.id,
        },
      });

      res.json({
        success: true,
        message: "Retención levantada. El pago puede liberarse normalmente.",
      });
    } catch (error: any) {
      console.error("Error levantando la retención por fraude:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  },
);

// @route   POST /api/admin/contracts/create
// @desc    CERRADA (410). No tenía pantalla y siempre fallaba (le faltaban datos obligatorios). Un contrato nace al aceptar una postulación
//          (puerta única: services/contratacion.ts).
router.post("/create", requirePermission("contract:create"), (_req: AuthRequest, res: Response): void => {
  res.status(410).json({ success: false, code: "SE_CONTRATA_DESDE_LA_POSTULACION", message: "Un contrato se crea al aceptar una postulación." });
});

// @route   GET /api/admin/contracts/:id
// @desc    Obtener detalles de contrato
// @access  Admin+
// «/:id» solo atiende identificadores de contrato (UUID). Antes también atrapaba rutas fijas declaradas más abajo, como /cancellation-requests, y la pantalla de pedidos de
// cancelación recibía el error de esta consulta en vez de su lista (reporte del dueño, 2026-11-19).
const soloUuid = (req: Request, _res: Response, next: express.NextFunction) => (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(req.params.id)) ? next() : next("route"));

router.get(
  "/:id",
  soloUuid,
  requirePermission("contracts:read"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const contract = await Contract.findByPk(req.params.id, {
        include: [
          { model: User, as: "clientUser", attributes: ["name", "email", "phone", "avatar"] },
          { model: User, as: "doerUser", attributes: ["name", "email", "phone", "avatar"] },
          { model: User, as: "deletedByUser", attributes: ["name", "email"] },
        ],
      });

      if (!contract) {
        res.status(404).json({
          success: false,
          message: "Contrato no encontrado",
        });
        return;
      }

      res.json({
        success: true,
        data: contract,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   PUT /api/admin/contracts/:id
// @desc    Actualizar contrato (Owner con password)
// @access  Owner only
router.put(
  "/:id",
  requireRole("owner"),
  verifyOwnerPassword,
  contratoAbierto,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { status, price, notes } = req.body;

      const oldContract = await Contract.findByPk(req.params.id);

      if (!oldContract) {
        res.status(404).json({
          success: false,
          message: "Contrato no encontrado",
        });
        return;
      }

      const updateData: any = {};
      if (status) updateData.status = status;
      if (price !== undefined) updateData.price = price;
      if (notes) updateData.notes = notes;

      await oldContract.update(updateData);

      const changes = detectChanges(
        oldContract.get({ plain: true }),
        (await Contract.findByPk(req.params.id))!.get({ plain: true }),
        Object.keys(updateData)
      );

      await logAudit({
        req,
        action: "update_contract",
        category: "contract",
        severity: getSeverityForAction("update_contract"),
        description: `Contrato ${oldContract.id} actualizado`,
        targetModel: "Contract",
        targetId: oldContract.id.toString(),
        changes,
      });

      res.json({
        success: true,
        message: "Contrato actualizado correctamente",
        data: oldContract,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/admin/contracts/:id/approve
// @desc    Aprobar contrato - cambia estado a "ready" (listo para aceptación de las partes)
// @access  Admin+
router.post(
  "/:id/approve",
  requirePermission("contracts:update"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { adminNotes } = req.body;

      const contract = await Contract.findByPk(req.params.id, {
        include: [
          { model: User, as: 'client', attributes: ['id', 'name', 'email'] },
          { model: User, as: 'doer', attributes: ['id', 'name', 'email'] },
          { model: Job, as: 'job', attributes: ['id', 'title'] }
        ]
      });

      if (!contract) {
        res.status(404).json({
          success: false,
          message: "Contrato no encontrado",
        });
        return;
      }

      // Solo se puede aprobar contratos en estado pending o in_review
      if (!['pending', 'in_review'].includes(contract.status)) {
        res.status(400).json({
          success: false,
          message: `No se puede aprobar un contrato con estado "${contract.status}". Solo contratos pendientes o en revisión.`,
        });
        return;
      }

      const previousStatus = contract.status;

      // Cambiar estado a "ready" - listo para que las partes acepten
      await contract.update({
        status: 'ready',
        notes: adminNotes ? `${contract.notes || ''}\n[Admin] ${adminNotes}`.trim() : contract.notes,
      });

      // Cotización pagada por MercadoPago: aprobar el contrato también verifica el pago y lo deja en garantía (un solo paso
      // del administrador). Sólo con un pago que ya pasó todos los controles; si algo falla, el contrato queda aprobado y
      // el pago sigue esperando verificación manual.
      let pagoDeCotizacion: { verificado: boolean; pagoId?: string } = { verificado: false };
      try {
        const { verificarPagoDeCotizacionAlAprobar } = await import('../../services/quotePayment.js');
        pagoDeCotizacion = await verificarPagoDeCotizacionAlAprobar(contract, String(req.user.id));
      } catch (e: any) {
        console.error(`[approve-contract] No se pudo verificar el pago de la cotización del contrato ${contract.id}: ${e?.message}`);
      }

      const client = contract.client as any;
      const doer = contract.doer as any;
      const job = contract.job as any;
      const jobTitle = job?.title || 'Contrato';

      // Notificar al cliente
      await Notification.create({
        recipientId: contract.clientId,
        type: 'success',
        category: 'contract',
        title: 'Contrato aprobado',
        message: `El contrato para "${jobTitle}" ha sido aprobado y está listo para tu aceptación.`,
        relatedModel: 'Contract',
        relatedId: contract.id,
        actionText: 'Ver contrato',
        data: { contractId: contract.id, jobId: job?.id },
        read: false,
      });

      // Notificar al trabajador
      await Notification.create({
        recipientId: contract.doerId,
        type: 'success',
        category: 'contract',
        title: 'Contrato aprobado',
        message: `El contrato para "${jobTitle}" ha sido aprobado y está listo para tu aceptación.`,
        relatedModel: 'Contract',
        relatedId: contract.id,
        actionText: 'Ver contrato',
        data: { contractId: contract.id, jobId: job?.id },
        read: false,
      });

      // Enviar emails
      if (client?.email) {
        await emailService.sendEmail({
          to: client.email,
          subject: `Contrato aprobado - ${jobTitle}`,
          html: `
            <h2>¡Tu contrato ha sido aprobado!</h2>
            <p>El contrato para <strong>"${jobTitle}"</strong> ha sido revisado y aprobado por nuestro equipo.</p>
            <p>Ahora está listo para que ambas partes lo acepten y puedan comenzar a trabajar.</p>
            <p>
              <a href="${process.env.CLIENT_URL}/contracts/${contract.id}"
                 style="display: inline-block; padding: 12px 24px; background-color: #22c55e; color: white; text-decoration: none; border-radius: 8px; font-weight: bold;">
                Ver contrato
              </a>
            </p>
          `,
        });
      }

      if (doer?.email) {
        await emailService.sendEmail({
          to: doer.email,
          subject: `Contrato aprobado - ${jobTitle}`,
          html: `
            <h2>¡El contrato ha sido aprobado!</h2>
            <p>El contrato para <strong>"${jobTitle}"</strong> ha sido revisado y aprobado.</p>
            <p>Ahora está listo para que ambas partes lo acepten y puedan comenzar a trabajar.</p>
            <p>
              <a href="${process.env.CLIENT_URL}/contracts/${contract.id}"
                 style="display: inline-block; padding: 12px 24px; background-color: #22c55e; color: white; text-decoration: none; border-radius: 8px; font-weight: bold;">
                Ver contrato
              </a>
            </p>
          `,
        });
      }

      await logAudit({
        req,
        action: "approve_contract",
        category: "contract",
        severity: "medium",
        description: `Admin ${req.user.name} aprobó contrato ${contract.id}. Estado: ${previousStatus} → ready`,
        targetModel: "Contract",
        targetId: contract.id.toString(),
        metadata: { previousStatus, newStatus: 'ready', adminNotes, pagoDeCotizacionVerificado: pagoDeCotizacion.verificado },
      });

      res.json({
        success: true,
        message: pagoDeCotizacion.verificado
          ? "Contrato aprobado y pago de la cotización verificado en garantía. Las partes han sido notificadas."
          : "Contrato aprobado correctamente. Las partes han sido notificadas.",
        pagoDeCotizacionVerificado: pagoDeCotizacion.verificado,
        data: contract,
      });
    } catch (error: any) {
      console.error("Error approving contract:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/admin/contracts/:id/reject
// @desc    Rechazar contrato en revisión
// @access  Admin+
router.post(
  "/:id/reject",
  requirePermission("contracts:update"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { reason } = req.body;

      if (!reason) {
        res.status(400).json({
          success: false,
          message: "Debe proporcionar una razón para el rechazo",
        });
        return;
      }

      const contract = await Contract.findByPk(req.params.id, {
        include: [
          { model: User, as: 'client', attributes: ['id', 'name', 'email'] },
          { model: User, as: 'doer', attributes: ['id', 'name', 'email'] },
          { model: Job, as: 'job', attributes: ['id', 'title'] }
        ]
      });

      if (!contract) {
        res.status(404).json({
          success: false,
          message: "Contrato no encontrado",
        });
        return;
      }

      if (!['pending', 'in_review'].includes(contract.status)) {
        res.status(400).json({
          success: false,
          message: `No se puede rechazar un contrato con estado "${contract.status}".`,
        });
        return;
      }

      const previousStatus = contract.status;

      await contract.update({
        status: 'rejected',
        cancellationReason: reason,
        cancelledBy: req.user.id,
      });

      const client = contract.client as any;
      const doer = contract.doer as any;
      const job = contract.job as any;
      const jobTitle = job?.title || 'Contrato';

      // Notificar a ambas partes
      for (const user of [client, doer]) {
        if (user) {
          await Notification.create({
            recipientId: user.id,
            type: 'error',
            category: 'contract',
            title: 'Contrato rechazado',
            message: `El contrato para "${jobTitle}" ha sido rechazado. Razón: ${reason}`,
            relatedModel: 'Contract',
            relatedId: contract.id,
            actionText: 'Ver detalles',
            data: { contractId: contract.id, reason },
            read: false,
          });

          if (user.email) {
            await emailService.sendEmail({
              to: user.email,
              subject: `Contrato rechazado - ${jobTitle}`,
              html: `
                <h2>El contrato ha sido rechazado</h2>
                <p>El contrato para <strong>"${jobTitle}"</strong> ha sido rechazado por nuestro equipo.</p>
                <p><strong>Razón:</strong> ${reason}</p>
                <p>Por favor, revisa los detalles y considera crear un nuevo contrato que cumpla con nuestras políticas.</p>
              `,
            });
          }
        }
      }

      await logAudit({
        req,
        action: "reject_contract",
        category: "contract",
        severity: "medium",
        description: `Admin ${req.user.name} rechazó contrato ${contract.id}. Razón: ${reason}`,
        targetModel: "Contract",
        targetId: contract.id.toString(),
        metadata: { previousStatus, reason },
      });

      res.json({
        success: true,
        message: "Contrato rechazado. Las partes han sido notificadas.",
        data: contract,
      });
    } catch (error: any) {
      console.error("Error rejecting contract:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/admin/contracts/:id/hide
// @desc    Ocultar contrato (soft delete)
// @access  Admin+
router.post(
  "/:id/hide",
  requirePermission("contracts:ban"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { reason } = req.body;

      if (!reason) {
        res.status(400).json({
          success: false,
          message: "La razón es requerida",
        });
        return;
      }

      const contract = await Contract.findByPk(req.params.id);

      if (!contract) {
        res.status(404).json({
          success: false,
          message: "Contrato no encontrado",
        });
        return;
      }

      const newInfractions = (contract.infractions || 0) + 1;

      await contract.update({
        isHidden: true,
        deletionReason: reason,
        deletedBy: req.user.id,
        infractions: newInfractions,
      });

      await logAudit({
        req,
        action: "ban_contract",
        category: "contract",
        severity: getSeverityForAction("ban_contract"),
        description: `Contrato ${contract.id} ocultado. Razón: ${reason}`,
        targetModel: "Contract",
        targetId: contract.id.toString(),
        metadata: { reason, infractions: newInfractions },
      });

      res.json({
        success: true,
        message: "Contrato ocultado correctamente",
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/admin/contracts/:id/unhide
// @desc    Mostrar contrato oculto
// @access  Admin+
router.post(
  "/:id/unhide",
  requirePermission("contracts:unban"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const contract = await Contract.findByPk(req.params.id);

      if (!contract) {
        res.status(404).json({
          success: false,
          message: "Contrato no encontrado",
        });
        return;
      }

      await contract.update({
        isHidden: false,
        deletionReason: null,
      });

      await logAudit({
        req,
        action: "unban_contract",
        category: "contract",
        severity: getSeverityForAction("unban_contract"),
        description: `Contrato ${contract.id} visible nuevamente`,
        targetModel: "Contract",
        targetId: contract.id.toString(),
      });

      res.json({
        success: true,
        message: "Contrato visible nuevamente",
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/admin/contracts/:id/change-status
// @desc    Cambiar manualmente el estado de un contrato (con auditoría)
// @access  Admin+
router.post(
  "/:id/change-status",
  requirePermission("contracts:update"),
  contratoAbierto,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { status, reason, linkedDisputeId } = req.body;

      if (!status) {
        res.status(400).json({
          success: false,
          message: "El nuevo estado es requerido",
        });
        return;
      }

      if (!reason || reason.trim().length < 10) {
        res.status(400).json({
          success: false,
          message: "La razón del cambio es requerida (mínimo 10 caracteres)",
        });
        return;
      }

      const validStatuses = [
        'pending', 'ready', 'accepted', 'in_progress',
        'awaiting_confirmation', 'completed', 'cancelled',
        'rejected', 'disputed'
      ];

      if (!validStatuses.includes(status)) {
        res.status(400).json({
          success: false,
          message: `Estado inválido. Estados válidos: ${validStatuses.join(', ')}`,
        });
        return;
      }

      const contract = await Contract.findByPk(req.params.id, {
        include: [
          { model: User, as: "client", attributes: ["id", "name", "email"] },
          { model: User, as: "doer", attributes: ["id", "name", "email"] },
          { model: Job, as: "job", attributes: ["id", "title"] },
        ],
      });

      if (!contract) {
        res.status(404).json({
          success: false,
          message: "Contrato no encontrado",
        });
        return;
      }

      const previousStatus = contract.status;

      // Update status with admin metadata
      const statusChangeLog = {
        from: previousStatus,
        to: status,
        changedBy: req.user.id,
        changedByName: req.user.name,
        reason,
        linkedDisputeId: linkedDisputeId || null,
        timestamp: new Date(),
      };

      const statusHistory: any[] = (contract as any).statusHistory || [];
      statusHistory.push(statusChangeLog);

      await contract.update({
        status,
        statusHistory,
      });

      const client = contract.client as any;
      const doer = contract.doer as any;
      const job = contract.job as any;
      const jobTitle = job?.title || "Contrato";

      // Notificar a ambas partes
      for (const user of [client, doer]) {
        if (user) {
          await Notification.create({
            recipientId: user.id,
            type: "info",
            category: "contract",
            title: "Estado del contrato actualizado",
            message: `El estado del contrato "${jobTitle}" fue cambiado de ${previousStatus.toUpperCase()} a ${status.toUpperCase()} por un administrador. Razón: ${reason}${linkedDisputeId ? ` (Disputa vinculada: ${linkedDisputeId})` : ''}`,
            relatedModel: "Contract",
            relatedId: contract.id,
            actionText: "Ver contrato",
            data: { contractId: contract.id, previousStatus, newStatus: status, linkedDisputeId },
            read: false,
          });

          if (user.email) {
            await emailService.sendEmail({
              to: user.email,
              subject: `Estado de contrato actualizado - ${jobTitle}`,
              html: `
                <h2>Estado del contrato actualizado</h2>
                <p>El estado del contrato para <strong>"${jobTitle}"</strong> ha sido actualizado por un administrador.</p>
                <p><strong>Estado anterior:</strong> ${previousStatus.toUpperCase()}</p>
                <p><strong>Nuevo estado:</strong> ${status.toUpperCase()}</p>
                <p><strong>Razón:</strong> ${reason}</p>
                ${linkedDisputeId ? `<p><strong>Disputa vinculada:</strong> <code>${linkedDisputeId}</code></p>` : ''}
                <p>
                  <a href="${process.env.CLIENT_URL}/contracts/${contract.id}"
                     style="display: inline-block; padding: 12px 24px; background-color: #0284c7; color: white; text-decoration: none; border-radius: 8px; font-weight: bold;">
                    Ver contrato
                  </a>
                </p>
              `,
            });
          }
        }
      }

      await logAudit({
        req,
        action: "change_contract_status",
        category: "contract",
        severity: "high",
        description: `Admin ${req.user.name} cambió el estado del contrato ${contract.id} de ${previousStatus} a ${status}. Razón: ${reason}${linkedDisputeId ? `. Disputa vinculada: ${linkedDisputeId}` : ''}`,
        targetModel: "Contract",
        targetId: contract.id.toString(),
        metadata: { previousStatus, newStatus: status, reason, linkedDisputeId },
      });

      res.json({
        success: true,
        message: "Estado del contrato actualizado correctamente. Las partes han sido notificadas.",
        data: {
          contract,
          statusChange: statusChangeLog,
        },
      });
    } catch (error: any) {
      console.error("Error changing contract status:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   DELETE /api/admin/contracts/:id
// @desc    Eliminar contrato permanentemente (Owner, 2+ infracciones)
// @access  Owner only
router.delete(
  "/:id",
  requireRole("owner"),
  verifyOwnerPassword,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const contract = await Contract.findByPk(req.params.id);

      if (!contract) {
        res.status(404).json({
          success: false,
          message: "Contrato no encontrado",
        });
        return;
      }

      if (contract.infractions < 2) {
        res.status(400).json({
          success: false,
          message:
            "El contrato debe tener al menos 2 infracciones para ser eliminado permanentemente",
          currentInfractions: contract.infractions,
        });
        return;
      }

      await contract.update({
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: req.user.id,
      });

      await logAudit({
        req,
        action: "delete_contract",
        category: "contract",
        severity: getSeverityForAction("delete_contract"),
        description: `Contrato ${contract.id} eliminado permanentemente`,
        targetModel: "Contract",
        targetId: contract.id.toString(),
        metadata: { infractions: contract.infractions },
      });

      res.json({
        success: true,
        message: "Contrato eliminado permanentemente",
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// ============================================================
// CANCELLATION REQUESTS
// ============================================================

// @route   GET /api/admin/contracts/cancellation-requests
// @desc    Get all cancellation requests with filters
// @access  Admin+
router.get(
  "/cancellation-requests",
  requirePermission("contracts:read"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const {
        page = "1",
        limit = "20",
        status,
        priority,
        assignedTo,
        sortBy = "createdAt",
        sortOrder = "desc",
      } = req.query;

      const { ContractCancellationRequest } = await import("../../models/sql/ContractCancellationRequest.model.js");

      const where: any = {};
      if (status) where.status = status;
      if (priority) where.priority = priority;
      if (assignedTo) where.assignedTo = assignedTo;

      const offset = (parseInt(page as string) - 1) * parseInt(limit as string);
      const order: any = [[sortBy as string, sortOrder === "desc" ? "DESC" : "ASC"]];

      const [requests, total] = await Promise.all([
        ContractCancellationRequest.findAll({
          where,
          include: [
            { model: Contract, as: 'contract', include: [{ model: Job, as: 'job', attributes: ['id', 'title'] }] },
            { model: User, as: 'requester', attributes: ['id', 'name', 'email', 'avatar'] },
            { model: User, as: 'otherParty', attributes: ['id', 'name', 'email', 'avatar'] },
            { model: User, as: 'assignedAdmin', attributes: ['id', 'name', 'email'] },
          ],
          order,
          offset,
          limit: parseInt(limit as string),
        }),
        ContractCancellationRequest.count({ where }),
      ]);

      res.json({
        success: true,
        data: requests,
        pagination: {
          page: parseInt(page as string),
          limit: parseInt(limit as string),
          total,
          pages: Math.ceil(total / parseInt(limit as string)),
        },
      });
    } catch (error: any) {
      console.error("Error fetching cancellation requests:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   GET /api/admin/contracts/cancellation-requests/:id
// @desc    Get cancellation request details
// @access  Admin+
router.get(
  "/cancellation-requests/:id",
  requirePermission("contracts:read"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { ContractCancellationRequest } = await import("../../models/sql/ContractCancellationRequest.model.js");

      const request = await ContractCancellationRequest.findByPk(req.params.id, {
        include: [
          {
            model: Contract,
            as: 'contract',
            include: [
              { model: Job, as: 'job' },
              { model: User, as: 'client', attributes: ['id', 'name', 'email', 'avatar'] },
              { model: User, as: 'doer', attributes: ['id', 'name', 'email', 'avatar'] },
            ]
          },
          { model: User, as: 'requester', attributes: ['id', 'name', 'email', 'avatar'] },
          { model: User, as: 'otherParty', attributes: ['id', 'name', 'email', 'avatar'] },
          { model: User, as: 'assignedAdmin', attributes: ['id', 'name', 'email'] },
          { model: User, as: 'resolver', attributes: ['id', 'name', 'email'] },
        ],
      });

      if (!request) {
        res.status(404).json({
          success: false,
          message: "Solicitud de cancelación no encontrada",
        });
        return;
      }

      res.json({
        success: true,
        data: request,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/admin/contracts/cancellation-requests/:id/assign
// @desc    Assign cancellation request to admin
// @access  Admin+
router.post(
  "/cancellation-requests/:id/assign",
  requirePermission("contracts:update"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { adminId } = req.body;
      const assignToId = adminId || req.user.id;

      const { ContractCancellationRequest } = await import("../../models/sql/ContractCancellationRequest.model.js");

      const request = await ContractCancellationRequest.findByPk(req.params.id);

      if (!request) {
        res.status(404).json({
          success: false,
          message: "Solicitud de cancelación no encontrada",
        });
        return;
      }

      // Verify target admin exists and has admin role
      const targetAdmin = await User.findByPk(assignToId);
      if (!targetAdmin || !targetAdmin.adminRole) {
        res.status(400).json({
          success: false,
          message: "El usuario asignado debe ser un administrador",
        });
        return;
      }

      await request.assignToAdmin(assignToId);

      // Add to status history
      const statusHistory = request.statusHistory || [];
      statusHistory.push({
        status: request.status,
        changedAt: new Date(),
        changedBy: req.user.id,
        note: `Asignado a ${targetAdmin.name}`
      });
      request.statusHistory = statusHistory;
      await request.save();

      await logAudit({
        req,
        action: "assign_cancellation_request",
        category: "contract",
        severity: "low",
        description: `Admin ${req.user.name} asignó solicitud de cancelación ${request.id} a ${targetAdmin.name}`,
        targetModel: "ContractCancellationRequest",
        targetId: request.id,
        metadata: { assignedTo: assignToId },
      });

      res.json({
        success: true,
        message: `Solicitud asignada a ${targetAdmin.name}`,
        data: request,
      });
    } catch (error: any) {
      console.error("Error assigning cancellation request:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/admin/contracts/cancellation-requests/:id/approve
// @desc    Approve cancellation request - cancels the contract
// @access  Admin+
router.post(
  "/cancellation-requests/:id/approve",
  requirePermission("contracts:update"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { resolutionNote, refundApproved, refundAmount } = req.body;

      const { ContractCancellationRequest } = await import("../../models/sql/ContractCancellationRequest.model.js");

      const request = await ContractCancellationRequest.findByPk(req.params.id, {
        include: [
          { model: Contract, as: 'contract', include: [{ model: Job, as: 'job' }] },
          { model: User, as: 'requester', attributes: ['id', 'name', 'email'] },
          { model: User, as: 'otherParty', attributes: ['id', 'name', 'email'] },
        ],
      });

      if (!request) {
        res.status(404).json({
          success: false,
          message: "Solicitud de cancelación no encontrada",
        });
        return;
      }

      if (request.status !== 'pending') {
        res.status(400).json({
          success: false,
          message: `No se puede aprobar una solicitud con estado "${request.status}"`,
        });
        return;
      }

      const contract = request.contract as any;
      const job = contract?.job as any;
      const requester = request.requester as any;
      const otherParty = request.otherParty as any;

      /**
       * TODO lo que puede frenar la aprobación se resuelve antes de cambiar nada. Antes el pedido se aprobaba y el contrato se cancelaba
       * primero: un reparto a mano mal justificado contestaba «error» con las dos cosas ya hechas y sin repartir la plata, y el pedido ya no se
       * podía volver a resolver.
       */
      const { liquidarCancelacion } = await import('../../../shared/pricing/processingCost.js');
      const { POLITICAS } = await import('../../../shared/constants/policies.js');
      const { logMoneyEvent } = await import('../../utils/auditLog.js');
      const { Payment } = await import('../../models/sql/Payment.model.js');
      const { componentesDelPago } = await import('../../services/payoutAmount.js');

      const yaLiquidado = ['refunded', 'completed', 'cancelled_settled'].includes(String(contract.paymentStatus));

      /**
       * Si el que se bajo fue el TRABAJADOR y la publicacion puede volver a
       * estar abierta, la plata no se mueve: sigue siendo el escrow del trabajo
       * y el cliente elige otro trabajador. Devolverla y a la vez reabrir el
       * trabajo dejaria una publicacion abierta sin fondos.
       */
      const pidioElTrabajador = String(request.requestedBy) === String(contract.doerId);
      const jobVuelveAbierto =
        pidioElTrabajador && !!request.previousJobStatus && ['open', 'pending_approval'].includes(request.previousJobStatus);

      type Liquidacion = { aCliente: number; aTrabajador: number; procesamientoNoVuelve: number; retieneApp: number; alRetirar: { comision: number }; regla: string };
      let liquidacion: Liquidacion | null = null;
      let plan: { precio: number; regla: Liquidacion; seAparta: boolean; justificacion?: string; tardia: boolean; horasHastaInicio: number } | null = null;
      // Si lo que le toca al cliente quedó a favor PENDIENTE (el pago del contrato sigue en Mercado Pago): la fecha en que pasa a su saldo.
      let clientePendienteHasta: string | null = null;

      /**
       * La plata. Antes esta ruta ponía paymentStatus = 'refunded' y mandaba un
       * email que decía "Reembolso aprobado: $X" sin acreditar un peso a nadie.
       *
       * Ahora aplica la misma regla que la cancelación de una publicación
       * (liquidarCancelacion, T&C 9.1–9.3): comisión retenida, y si el cliente
       * canceló tarde, la mitad al trabajador. El costo de procesamiento no
       * entra: lo pagó el cliente al pagar y no vuelve. Si el que pidió
       * cancelar fue el trabajador, el cliente recupera el precio y el
       * trabajador entra en la escalera (más abajo).
       *
       * El admin puede apartarse de la regla mandando montos propios, pero solo
       * con justificación, y queda asentado con severidad alta.
       */
      if (!yaLiquidado && !jobVuelveAbierto && Number(contract.price) > 0) {
        const precio = Number(contract.allocatedAmount || contract.price) || 0;
        const pub = job?.publicationPaymentId ? await Payment.findByPk(job.publicationPaymentId).catch(() => null) : null;
        const { comision, iva, procesamiento } = componentesDelPago(pub as any, Number(job?.price) || 0);

        const horasHastaInicio = (new Date(contract.startDate).getTime() - Date.now()) / 3_600_000;
        const tardia = contract.status === 'in_progress' || horasHastaInicio <= POLITICAS.CANCELACION_CLIENTE_HORAS_ANTES;

        const regla = liquidarCancelacion({
          precio,
          comision,
          iva,
          procesamiento,
          aprobada: true,
          // Si canceló el trabajador, no se le paga nada: hayTrabajador=false
          // hace que la bolsa entera vuelva al cliente.
          hayTrabajador: !pidioElTrabajador,
          tardia,
          parteTrabajador: POLITICAS.CANCELACION_TARDIA_PARTE_TRABAJADOR,
        });

        const { montoCliente, montoTrabajador, justificacion } = req.body as {
          montoCliente?: number; montoTrabajador?: number; justificacion?: string;
        };
        const cargado = (v: unknown) => v !== undefined && v !== null && v !== '';
        const seAparta = cargado(montoCliente) || cargado(montoTrabajador);
        if (seAparta) {
          const montos = [montoCliente, montoTrabajador].map((v) => (cargado(v) ? Number(v) : 0));
          if (montos.some((m) => !Number.isFinite(m) || m < 0)) {
            res.status(400).json({ success: false, message: 'Los montos del reparto tienen que ser números de cero para arriba.', reglaSugerida: regla });
            return;
          }
          if (!justificacion || String(justificacion).trim().length < 15) {
            res.status(400).json({
              success: false,
              message: 'Para apartarte de la regla de los términos tenés que justificarlo (mínimo 15 caracteres).',
              reglaSugerida: regla,
            });
            return;
          }
          const totalPropuesto = montos[0] + montos[1];
          const totalRegla = regla.aCliente + regla.aTrabajador;
          if (totalPropuesto > totalRegla + 0.01) {
            res.status(400).json({
              success: false,
              message: `No se puede repartir más de lo que hay (${totalRegla.toLocaleString('es-AR')}). La comisión y el costo de procesamiento no se devuelven.`,
              reglaSugerida: regla,
            });
            return;
          }
          liquidacion = { ...regla, aCliente: montos[0], aTrabajador: montos[1], regla: `manual (${regla.regla})` };
        } else {
          liquidacion = regla;
        }
        plan = { precio, regla, seAparta, justificacion, tardia, horasHastaInicio };
      }

      /**
       * La toma del pedido (una sola persona, una sola vez) y la anotación en el tope diario van juntas: si no hay cupo, el pedido queda
       * pendiente como estaba. Antes dos aprobaciones a la vez repartían la plata dos veces.
       */
      const { sequelize } = await import('../../config/database.js');
      const { anotarEgresoDelEquipo } = await import('../../services/paymentSafeguards.js');
      class SinCupo extends Error {
        constructor(public control: { motivo?: string; detalle?: Record<string, any>; anotarRechazo?: () => Promise<void> }) {
          super('sin cupo');
        }
      }
      try {
        const tomado = await sequelize.transaction(async (t) => {
          const [filas] = await ContractCancellationRequest.update({ status: 'approved' } as any, { where: { id: request.id, status: 'pending' } as any, transaction: t });
          if (filas === 0) return false;
          const partes = [
            { tipo: 'devolucion' as const, monto: liquidacion?.aCliente ?? 0, parte: 'cliente' },
            { tipo: 'pago' as const, monto: liquidacion?.aTrabajador ?? 0, parte: 'trabajador' },
          ];
          for (const p of partes.filter((x) => x.monto > 0)) {
            const cupo = await anotarEgresoDelEquipo(t, { adminId: String(req.user.id), monto: p.monto, tipo: p.tipo, origen: 'cancelacion', referencia: `${request.id}:${p.parte}` });
            if (!cupo.permitido) throw new SinCupo(cupo);
          }
          return true;
        });
        if (!tomado) {
          res.status(409).json({ success: false, code: 'PEDIDO_YA_RESUELTO', message: 'Ese pedido ya lo resolvió otra persona. Actualizá la pantalla.' });
          return;
        }
      } catch (e) {
        if (!(e instanceof SinCupo)) throw e;
        await e.control.anotarRechazo?.();
        res.status(403).json({ success: false, code: 'CAP_EXCEEDED', message: e.control.motivo, topeDiario: e.control.detalle });
        return;
      }

      // Approve the request
      await request.approve(req.user.id, resolutionNote || 'Solicitud aprobada', refundAmount);

      // Cancel the contract
      await contract.update({
        status: 'cancelled',
        cancellationReason: request.reason,
        cancelledBy: request.requestedBy,
      });

      // Si el que pidió cancelar fue el trabajador, corre la escalera (T&C 9.4).
      // Este era el único camino de cancelación con trabajador que no la
      // aplicaba: la penalidad existía solo si avisaba por /worker-unavailable,
      // y desaparecía si lo pedía por acá.
      if (String(request.requestedBy) === String(contract.doerId)) {
        try {
          const { aplicarEscalera } = await import('../../services/cancellationLadder.js');
          await aplicarEscalera(String(contract.doerId), String(contract.id));
        } catch (e: any) {
          console.error('[cancelación aprobada] no se pudo aplicar la escalera:', e.message);
        }
      }

      if (plan && liquidacion) {
        const { precio, regla, seAparta, justificacion, tardia, horasHastaInicio } = plan;

        // acreditarSaldo bloquea la fila y escribe el asiento en la misma
        // transaccion. alRetirar viaja en la metadata para que el retiro sepa
        // que descontar si saca este saldo a efectivo.
        const { acreditarSaldo, acreditarDevolucion } = await import('../../services/quotePayment.js');
        // Lo que se reparte sale del pago del cliente: no se puede retirar antes de que Mercado Pago lo libere.
        const { liberacionDelPagoDelContrato } = await import('../../services/liberacionDeSaldo.js');
        const { disponibleDesde, pagoId: pagoOrigenId } = await liberacionDelPagoDelContrato(String(contract.id));
        const metadataBase = { reason: 'contract_cancellation_approved', origen: 'cancelacion', cancellationRequestId: request.id, ...liquidacion };

        // El cliente: lo que le toca es a favor PENDIENTE mientras el pago siga en Mercado Pago (no es saldo, no se usa ni se retira); saldo si ya se liberó.
        if (liquidacion.aCliente > 0) {
          const devolucion = await acreditarDevolucion(String(contract.clientId), liquidacion.aCliente, `Saldo a favor por cancelación de "${job?.title || 'contrato'}"`, {
            relatedModel: 'Contract',
            relatedId: String(contract.id),
            metadata: { ...metadataBase, disponibleDesde, pagoOrigenId },
          });
          clientePendienteHasta = devolucion.pendiente ? devolucion.disponibleDesde ?? null : null;
        }
        // El trabajador cobra su compensación como siempre: se suma al saldo y se retira desde `disponibleDesde`.
        if (liquidacion.aTrabajador > 0) {
          await acreditarSaldo(String(contract.doerId), liquidacion.aTrabajador, `Compensación por cancelación tardía de "${job?.title || 'contrato'}"`, {
            relatedModel: 'Contract',
            relatedId: String(contract.id),
            tipo: 'payment',
            metadata: { ...metadataBase, disponibleDesde, pagoOrigenId },
          });
        }

        contract.paymentStatus = 'refunded';
        contract.escrowStatus = 'refunded';
        await contract.save();

        await logMoneyEvent({
          action: seAparta ? 'CONTRACT_CANCELLATION_SETTLED_MANUAL' : 'CONTRACT_CANCELLATION_SETTLED',
          actor: `admin:${req.user.id}`,
          severity: seAparta ? 'high' : 'medium',
          description: seAparta
            ? `Cancelación aprobada con reparto manual. Justificación: ${String(justificacion).trim()}`
            : `Cancelación aprobada, liquidada por regla ${regla.regla}.`,
          contractId: contract.id,
          userId: String(request.requestedBy),
          monto: precio,
          moneda: 'ARS',
          cuentas: { clienteId: contract.clientId, trabajadorId: contract.doerId },
          metadata: { liquidacion, reglaSugerida: regla, pidioElTrabajador, tardia, horasHastaInicio: Math.round(horasHastaInicio * 100) / 100 },
        });
      }

      // El trabajo: vuelve a estar abierto solo si el que se bajo fue el
      // trabajador y la plata quedo como escrow; si no, queda cancelado (el
      // cliente ya tiene su saldo para republicar).
      if (job) {
        if (jobVuelveAbierto) {
          job.status = request.previousJobStatus;
          job.pausedReason = null;
          job.pausedAt = null;
          job.selectedWorkers = (Array.isArray(job.selectedWorkers) ? job.selectedWorkers : []).filter((w: string) => String(w) !== String(contract.doerId));
        } else {
          job.status = 'cancelled';
        }
        await job.save();
      }

      // Notify both parties, each with THEIR number. Antes decía "Reembolso
      // aprobado: $X" a los dos, con un X que nadie había acreditado.
      const $ = (n: number) => `$${Number(n || 0).toLocaleString('es-AR')}`;
      for (const user of [requester, otherParty]) {
        if (!user) continue;
        const esCliente = String(user.id) === String(contract.clientId);
        const suMonto = liquidacion ? (esCliente ? liquidacion.aCliente : liquidacion.aTrabajador) : 0;
        const retencion = liquidacion ? liquidacion.alRetirar.comision : 0;
        const proc = liquidacion && liquidacion.procesamientoNoVuelve > 0
          ? ` El costo de procesamiento del pago (${$(liquidacion.procesamientoNoVuelve)}) no se devuelve: la pasarela ya lo cobró.`
          : '';
        const suTexto = !liquidacion
          ? (jobVuelveAbierto && esCliente
              ? ' Tu publicación volvió a estar abierta con el dinero intacto: podés elegir otro trabajador.'
              : '')
          : suMonto > 0
            ? esCliente
              ? ` Tenés ${$(suMonto)} ${clientePendienteHasta ? `a favor, pendientes de liquidar (vuelven a tu saldo y los podés usar o retirar desde el ${new Date(clientePendienteHasta).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}; hasta entonces no)` : 'de saldo a favor'}${liquidacion.retieneApp > 0 ? ' (la comisión de publicación no se devuelve: ya había un trabajador seleccionado)' : ' (precio y comisión)'}. Usarlo en tu próxima publicación no cuesta nada.${retencion > 0 ? ` Si lo retirás a tu cuenta se descuentan ${$(retencion)} de la comisión por la revisión ya hecha: recibirías ${$(Math.max(0, suMonto - retencion))}.` : ' Retirarlo a tu cuenta tampoco tiene costo.'}${proc}`
              : ` Por el día que reservaste se acreditaron ${$(suMonto)} a tu saldo. Podés pedir la transferencia desde Balance.`
            : esCliente
              ? ' No hay saldo a devolver en este caso.'
              : ' No corresponde compensación en este caso.';

        await Notification.create({
          recipientId: user.id,
          type: 'info',
          category: 'contract',
          title: 'Cancelación aprobada',
          message: `La cancelación de "${job?.title || 'Contrato'}" fue aprobada y el contrato quedó cancelado.${suTexto}`,
          relatedModel: 'Contract',
          relatedId: contract.id,
          actionText: 'Ver detalles',
          data: { contractId: contract.id, cancellationRequestId: request.id, monto: suMonto },
          read: false,
        });

        if (user.email) {
          await emailService.sendEmail({
            to: user.email,
            subject: `Cancelación aprobada - ${job?.title || 'Contrato'}`,
            html: `
              <h2>Cancelación aprobada</h2>
              <p>La cancelación de <strong>"${job?.title || 'Contrato'}"</strong> fue aprobada y el contrato quedó cancelado.</p>
              ${suTexto ? `<p>${suTexto.trim()}</p>` : ''}
              ${resolutionNote ? `<p><strong>Nota del administrador:</strong> ${resolutionNote}</p>` : ''}
            `,
          });
        }
      }

      await logAudit({
        req,
        action: "approve_cancellation_request",
        category: "contract",
        severity: "high",
        description: `Admin ${req.user.name} aprobó solicitud de cancelación ${request.id}. Contrato ${contract.id} cancelado.`,
        targetModel: "ContractCancellationRequest",
        targetId: request.id,
        metadata: { contractId: contract.id, refundApproved, refundAmount, resolutionNote },
      });

      res.json({
        success: true,
        message: "Solicitud de cancelación aprobada. El contrato ha sido cancelado.",
        data: request,
      });
    } catch (error: any) {
      console.error("Error approving cancellation request:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/admin/contracts/cancellation-requests/:id/reject
// @desc    Reject cancellation request - restore previous status
// @access  Admin+
router.post(
  "/cancellation-requests/:id/reject",
  requirePermission("contracts:update"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { resolutionNote } = req.body;

      if (!resolutionNote || resolutionNote.trim().length < 10) {
        res.status(400).json({
          success: false,
          message: "Debe proporcionar una razón detallada para el rechazo (mínimo 10 caracteres)",
        });
        return;
      }

      const { ContractCancellationRequest } = await import("../../models/sql/ContractCancellationRequest.model.js");

      const request = await ContractCancellationRequest.findByPk(req.params.id, {
        include: [
          { model: Contract, as: 'contract', include: [{ model: Job, as: 'job' }] },
          { model: User, as: 'requester', attributes: ['id', 'name', 'email'] },
          { model: User, as: 'otherParty', attributes: ['id', 'name', 'email'] },
        ],
      });

      if (!request) {
        res.status(404).json({
          success: false,
          message: "Solicitud de cancelación no encontrada",
        });
        return;
      }

      if (request.status !== 'pending') {
        res.status(400).json({
          success: false,
          message: `No se puede rechazar una solicitud con estado "${request.status}"`,
        });
        return;
      }

      const contract = request.contract as any;
      const job = contract?.job as any;
      const requester = request.requester as any;
      const otherParty = request.otherParty as any;

      // La toma del pedido es la misma que la de la aprobación: aprobar y rechazar a la vez no pueden ganar los dos (quedaba la plata repartida
      // y el contrato activo).
      const [tomado] = await ContractCancellationRequest.update({ status: 'rejected' } as any, { where: { id: request.id, status: 'pending' } as any });
      if (tomado === 0) {
        res.status(409).json({ success: false, code: 'PEDIDO_YA_RESUELTO', message: 'Ese pedido ya lo resolvió otra persona. Actualizá la pantalla.' });
        return;
      }

      // Reject the request
      await request.reject(req.user.id, resolutionNote);

      // Restore previous statuses
      if (request.previousContractStatus && contract) {
        await contract.update({ status: request.previousContractStatus });
      }

      if (request.previousJobStatus && job) {
        job.status = request.previousJobStatus;
        job.pausedReason = null;
        job.pausedAt = null;
        await job.save();
      }

      // Notify both parties
      for (const user of [requester, otherParty]) {
        if (user) {
          await Notification.create({
            recipientId: user.id,
            type: 'warning',
            category: 'contract',
            title: 'Solicitud de cancelación rechazada',
            message: `La solicitud de cancelación para "${job?.title || 'Contrato'}" ha sido rechazada. El contrato continúa activo.`,
            relatedModel: 'Contract',
            relatedId: contract.id,
            actionText: 'Ver contrato',
            data: { contractId: contract.id, cancellationRequestId: request.id, rejectionReason: resolutionNote },
            read: false,
          });

          if (user.email) {
            await emailService.sendEmail({
              to: user.email,
              subject: `Cancelación rechazada - ${job?.title || 'Contrato'}`,
              html: `
                <h2>Solicitud de cancelación rechazada</h2>
                <p>La solicitud de cancelación para <strong>"${job?.title || 'Contrato'}"</strong> ha sido rechazada.</p>
                <p><strong>Razón:</strong> ${resolutionNote}</p>
                <p>El contrato continúa activo y se ha restaurado a su estado anterior.</p>
                <p>
                  <a href="${process.env.CLIENT_URL}/contracts/${contract.id}"
                     style="display: inline-block; padding: 12px 24px; background-color: #0284c7; color: white; text-decoration: none; border-radius: 8px; font-weight: bold;">
                    Ver contrato
                  </a>
                </p>
              `,
            });
          }
        }
      }

      await logAudit({
        req,
        action: "reject_cancellation_request",
        category: "contract",
        severity: "medium",
        description: `Admin ${req.user.name} rechazó solicitud de cancelación ${request.id}. Razón: ${resolutionNote}`,
        targetModel: "ContractCancellationRequest",
        targetId: request.id,
        metadata: { contractId: contract.id, resolutionNote },
      });

      res.json({
        success: true,
        message: "Solicitud de cancelación rechazada. Los estados han sido restaurados.",
        data: request,
      });
    } catch (error: any) {
      console.error("Error rejecting cancellation request:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/admin/contracts/cancellation-requests/:id/add-note
// @desc    Add admin note to cancellation request
// @access  Admin+
router.post(
  "/cancellation-requests/:id/add-note",
  requirePermission("contracts:update"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { note } = req.body;

      if (!note || note.trim().length < 5) {
        res.status(400).json({
          success: false,
          message: "La nota debe tener al menos 5 caracteres",
        });
        return;
      }

      const { ContractCancellationRequest } = await import("../../models/sql/ContractCancellationRequest.model.js");

      const request = await ContractCancellationRequest.findByPk(req.params.id);

      if (!request) {
        res.status(404).json({
          success: false,
          message: "Solicitud de cancelación no encontrada",
        });
        return;
      }

      await request.addNote(req.user.id, (req.user as any).name || 'Admin', note.trim());

      res.json({
        success: true,
        message: "Nota añadida correctamente",
        data: request,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

export default router;
