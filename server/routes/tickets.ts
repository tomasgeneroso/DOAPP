import { Router, Request, Response } from "express";
import { avisarEnDoapp } from '../services/avisarPorTodosLados.js';
import { body, validationResult } from "express-validator";
import { Ticket } from "../models/sql/Ticket.model.js";
import { User } from "../models/sql/User.model.js";
import { Contract } from "../models/sql/Contract.model.js";
import { Job } from "../models/sql/Job.model.js";
import { protect, AuthRequest } from "../middleware/auth";
import { checkPermission } from "../middleware/checkPermission.js";
import { PERMISSIONS } from "../config/permissions.js";
import emailService from "../services/email.js";
import { uploadTicketAttachments, getFileUrl, verifyMagicBytes } from "../middleware/upload.js";
import { esCategoriaDeTicket } from "../../shared/tickets/reportes.js";
import { limitadorDeFormulariosPublicos } from "../middleware/security.js";
import { escaparHtml } from "../utils/escaparHtml.js";
import { relacionesDelTicket, ErrorDeReporte } from "../services/reportesDeSoporte.js";
import { siguienteNumeroDeTicket } from "../services/numeroDeTicket.js";
import { sequelize } from "../config/database.js";
import { logAudit } from "../utils/auditLog.js";
import { avisarMensajeDeTicket } from "../services/avisosDeMensajes.js";
import { alCerrarseElTicket, resumenDelProblemaDelTicket, seguirConElMismoTrabajo, ErrorDeProblema } from "../services/problemasDelTrabajo.js";
import { correoAlEquipo } from "../utils/remitenteDeCorreo.js";

const router = Router();
console.log("🎫 Tickets router created successfully");

/**
 * Create a ticket as a guest (no auth required)
 * The email must match an existing user account.
 * POST /api/tickets/guest
 */
router.post(
  "/guest",
  limitadorDeFormulariosPublicos,
  uploadTicketAttachments,
  verifyMagicBytes,
  [
    body("email").isEmail().withMessage("Email inválido").normalizeEmail(),
    body("subject").trim().notEmpty().withMessage("El asunto es requerido").isLength({ max: 200 }),
    body("message").trim().notEmpty().withMessage("El mensaje es requerido"),
    // Sin sesión no se puede denunciar un contrato ni abrir una disputa: la lista del formulario de invitado no se amplía con las categorías nuevas.
    body("category").isIn(["bug", "feature", "support", "report_user", "payment", "other"]).withMessage("Categoría inválida"),
  ],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ success: false, errors: errors.array(), message: errors.array()[0]?.msg });
        return;
      }

      const { email, subject, category = "support", priority = "medium", message } = req.body;

      const user = await User.findOne({ where: { email } });
      if (!user) {
        res.status(404).json({
          success: false,
          message: "No encontramos una cuenta registrada con ese email. Verificá el correo o iniciá sesión.",
          field: "email",
        });
        return;
      }

      const validPriorities = ["low", "medium", "high", "urgent"];
      const safePriority = validPriorities.includes(priority) ? priority : "medium";

      const files = (req as any).files as Express.Multer.File[];
      const attachments = files?.length ? files.map((file) => ({
        fileName: file.originalname,
        fileUrl: getFileUrl(file.path, req),
        fileType: (file.mimetype === "application/pdf" ? "pdf" : "image") as "image" | "pdf",
        fileSize: file.size,
        uploadedAt: new Date(),
      })) : [];

      const ticketNumber = await siguienteNumeroDeTicket(sequelize);

      const ticket = await Ticket.create({
        ticketNumber,
        subject,
        category,
        priority: safePriority,
        status: "open",
        createdBy: user.id,
        messages: [{
          author: user.id,
          message,
          isInternal: false,
          attachments: attachments.length ? attachments : undefined,
          createdAt: new Date(),
        }],
      });

      // Confirmation email to user
      await emailService.sendTicketCreatedEmail(ticket.id, ticketNumber, subject, user.email, user.name).catch(() => {});
      await avisarEnDoapp({ userId: String(user.id), titulo: `Recibimos tu consulta ${ticketNumber}`, mensaje: subject, ruta: `/tickets/${ticket.id}`, categoria: 'ticket', relatedModel: 'Ticket', relatedId: String(ticket.id) });

      // Notify support team
      const adminUrl = `${process.env.CLIENT_URL || "http://localhost:5173"}/admin/tickets/${ticket.id}`;
      await emailService.sendEmail(correoAlEquipo({
        responderA: user.email,
        asunto: `[Ticket Invitado] ${ticketNumber} - ${subject}`,
        // Todo lo que escribió la persona se escapa (antes el asunto y el mensaje llegaban como HTML a la casilla de soporte).
        html: `<p>Ticket creado sin sesión (email del usuario: ${escaparHtml(user.email)}).</p>
          <ul>
            <li><strong>Número:</strong> ${escaparHtml(ticketNumber)}</li>
            <li><strong>Usuario:</strong> ${escaparHtml(user.name)} (${escaparHtml(user.email)})</li>
            <li><strong>Categoría:</strong> ${escaparHtml(category)}</li>
            <li><strong>Asunto:</strong> ${escaparHtml(subject)}</li>
            <li><strong>Mensaje:</strong> ${escaparHtml(message)}</li>
          </ul>
          <a href="${adminUrl}">Ver ticket en panel admin</a>`,
      })).catch(() => {});

      res.status(201).json({
        success: true,
        message: "Ticket creado. Te enviamos un email de confirmación.",
        ticket: {
          id: ticket.id,
          ticketNumber: ticket.ticketNumber,
          subject: ticket.subject,
          status: ticket.status,
          category: ticket.category,
        },
      });
    } catch (error: any) {
      console.error("Guest ticket error:", error);
      res.status(500).json({ success: false, message: error.message || "Error del servidor" });
    }
  }
);

/**
 * Create a new ticket
 * POST /api/tickets
 */
router.post(
  "/",
  protect,
  checkPermission(PERMISSIONS.TICKET_CREATE),
  uploadTicketAttachments,
  verifyMagicBytes,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      // Validate required fields manually after upload
      const { subject, category, priority, message, tags } = req.body;

      if (!subject || !subject.trim()) {
        res.status(400).json({
          success: false,
          message: "El asunto es requerido",
        });
        return;
      }

      if (!message || !message.trim()) {
        res.status(400).json({
          success: false,
          message: "El mensaje es requerido",
        });
        return;
      }

      if (!category || !esCategoriaDeTicket(category)) {
        res.status(400).json({
          success: false,
          message: "Categoría inválida",
        });
        return;
      }

      // El contrato y el usuario sobre los que se escribe a soporte. No importa en qué estado estén: siempre se puede reportar un problema o dejar una
      // sugerencia (ver services/reportesDeSoporte.ts).
      let relaciones: { relatedUser?: string; relatedContract?: string };
      try {
        relaciones = await relacionesDelTicket(req.user, req.body);
      } catch (e) {
        if (e instanceof ErrorDeReporte) {
          res.status(e.status).json({ success: false, message: e.message });
          return;
        }
        throw e;
      }

      const files = (req as any).files as Express.Multer.File[];

      // Process uploaded files
      const attachments = files && files.length > 0 ? files.map((file) => {
        const fileType: "image" | "pdf" = file.mimetype === "application/pdf" ? "pdf" : "image";

        return {
          fileName: file.originalname,
          fileUrl: getFileUrl(file.path, req),
          fileType,
          fileSize: file.size,
          uploadedAt: new Date(),
        };
      }) : [];

      // Generate ticket number
      const ticketNumber = await siguienteNumeroDeTicket(sequelize);

      const ticket = await Ticket.create({
        ticketNumber,
        subject,
        category,
        priority: priority || "medium",
        createdBy: req.user.id,
        ...relaciones,
        // Spec 009, T25d (R14): la marca que frena el saldo (`conducta:*`) la pone solo el equipo, con su propia ruta; si llega en el pedido, se descarta.
        tags: (await import('../../shared/tickets/motivoDeConducta.js')).sinEtiquetasDeConducta(tags),
        attachments,
        messages: [
          {
            author: req.user.id,
            message,
            isInternal: false,
            attachments: attachments.length > 0 ? attachments : undefined,
            createdAt: new Date(),
          },
        ],
      });

      await ticket.reload({
        include: [
          {
            model: User,
            as: 'creator',
            attributes: ['id', 'name', 'email'],
          },
        ],
      });

      // Send email notification to user
      const user = await User.findByPk(req.user.id);
      if (user?.email) {
        await emailService.sendTicketCreatedEmail(
          ticket.id,
          ticketNumber,
          subject,
          user.email,
          user.name
        );
        await avisarEnDoapp({ userId: String(req.user.id), titulo: `Recibimos tu consulta ${ticketNumber}`, mensaje: subject, ruta: `/tickets/${ticket.id}`, categoria: 'ticket', relatedModel: 'Ticket', relatedId: String(ticket.id) });
      }

      // Notify support team
      const adminTicketUrl = `${process.env.CLIENT_URL || 'http://localhost:5173'}/admin/tickets/${ticket.id}`;
      await emailService.sendEmail(correoAlEquipo({
        responderA: user?.email,
        asunto: `[Nuevo Ticket] ${ticketNumber} - ${subject}`,
        html: `<p>Nuevo ticket de soporte recibido.</p>
          <ul>
            <li><strong>Número:</strong> ${ticketNumber}</li>
            <li><strong>Usuario:</strong> ${escaparHtml(user?.name || 'N/A')} (${escaparHtml(user?.email || 'N/A')})</li>
            <li><strong>Categoría:</strong> ${escaparHtml(category)}</li>
            <li><strong>Asunto:</strong> ${escaparHtml(subject)}</li>
            <li><strong>Mensaje:</strong> ${escaparHtml(message)}</li>
          </ul>
          <a href="${adminTicketUrl}">Ver ticket en panel admin</a>`,
      })).catch(() => {}); // Non-blocking

      res.status(201).json({
        success: true,
        ticket,
      });
    } catch (error: any) {
      console.error("Create ticket error:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

/**
 * Get all tickets (user's own tickets or all if admin)
 * GET /api/tickets
 */
router.get("/", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { status, category, priority } = req.query;
    const isAdmin = req.user.adminRole && ["owner", "super_admin", "admin", "support"].includes(req.user.adminRole);

    const where: any = isAdmin ? {} : { createdBy: req.user.id };

    if (status) where.status = status;
    if (category) where.category = category;
    if (priority) where.priority = priority;

    const tickets = await Ticket.findAll({
      where,
      include: [
        {
          model: User,
          as: 'creator',
          attributes: ['id', 'name', 'email'],
        },
        {
          model: User,
          as: 'assignee',
          attributes: ['id', 'name', 'email'],
        },
      ],
      order: [
        ['priority', 'DESC'],
        ['createdAt', 'DESC'],
      ],
    });

    res.json({
      success: true,
      count: tickets.length,
      tickets,
    });
  } catch (error: any) {
    console.error("Get tickets error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

/**
 * Get single ticket by ID
 * GET /api/tickets/:id
 */
router.get("/:id", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const ticket = await Ticket.findByPk(req.params.id, {
      include: [
        {
          model: User,
          as: 'creator',
          attributes: ['id', 'name', 'email', 'avatar'],
        },
        {
          model: User,
          as: 'assignee',
          attributes: ['id', 'name', 'email', 'avatar'],
        },
        {
          model: User,
          as: 'related',
          attributes: ['id', 'name', 'email'],
        },
        {
          model: Contract,
          as: 'contract',
          attributes: ['id', 'status', 'price'],
          include: [
            {
              model: Job,
              as: 'job',
              attributes: ['id', 'title'],
            },
          ],
        },
      ],
    });

    if (!ticket) {
      res.status(404).json({
        success: false,
        message: "Ticket no encontrado",
      });
      return;
    }

    // Check permissions
    const isAdmin = req.user.adminRole && ["owner", "super_admin", "admin", "support"].includes(req.user.adminRole);
    const isOwner = ticket.createdBy === req.user.id;

    if (!isAdmin && !isOwner) {
      res.status(403).json({
        success: false,
        message: "No tienes permiso para ver este ticket",
      });
      return;
    }

    // Si es un «hubo problemas durante el trabajo», la pantalla ofrece llevarlo a un reclamo o seguir con el mismo trabajo.
    const problemaDelTrabajo = await resumenDelProblemaDelTicket(ticket as any);

    res.json({
      success: true,
      ticket: { ...(ticket.toJSON() as any), problemaDelTrabajo },
    });
  } catch (error: any) {
    console.error("Get ticket error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

/**
 * Add message to ticket
 * POST /api/tickets/:id/messages
 */
router.post(
  "/:id/messages",
  protect,
  uploadTicketAttachments,
  verifyMagicBytes,
  [body("message").notEmpty().withMessage("El mensaje es requerido").trim()],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({
          success: false,
          message: errors.array().map((e: any) => String(e.msg)).filter((v, i, a) => v && a.indexOf(v) === i).join('. ') || 'Datos inválidos',
          errors: errors.array(),
        });
        return;
      }

      const ticket = await Ticket.findByPk(req.params.id);
      const files = (req as any).files as Express.Multer.File[];

      // Process uploaded files
      const attachments = files && files.length > 0 ? files.map((file) => {
        const fileType: "image" | "pdf" = file.mimetype === "application/pdf" ? "pdf" : "image";

        return {
          fileName: file.originalname,
          fileUrl: getFileUrl(file.path, req),
          fileType,
          fileSize: file.size,
          uploadedAt: new Date(),
        };
      }) : undefined;

      if (!ticket) {
        res.status(404).json({
          success: false,
          message: "Ticket no encontrado",
        });
        return;
      }

      // Check permissions
      const isAdmin = req.user.adminRole && ["owner", "super_admin", "admin", "support"].includes(req.user.adminRole);
      const isOwner = ticket.createdBy === req.user.id;

      if (!isAdmin && !isOwner) {
        res.status(403).json({
          success: false,
          message: "No tienes permiso para responder este ticket",
        });
        return;
      }

      const { message, isInternal } = req.body;

      // Use spread to ensure Sequelize detects JSONB change
      ticket.messages = [
        ...ticket.messages,
        {
          author: req.user.id,
          message,
          isInternal: isInternal && isAdmin ? true : false, // Only admins can create internal messages
          attachments,
          createdAt: new Date(),
        } as any
      ];
      ticket.changed('messages', true);

      // Update status if ticket was waiting for user response and user is responding
      if (ticket.status === "waiting_user" && isOwner) {
        ticket.status = "in_progress";
      }

      await ticket.save();

      // Reload ticket with associations
      await ticket.reload({
        include: [
          {
            model: User,
            as: 'creator',
            attributes: ['id', 'name', 'email', 'avatar'],
          },
        ],
      });

      // Notificación en la app (pedido del dueño, 2026-11-21): a quien lo abrió si responde el equipo, y a quien lo atiende si escribe quien lo abrió. Las notas internas no avisan a la persona.
      if (!(isInternal && isAdmin)) await avisarMensajeDeTicket(ticket as any, String(req.user.id));

      // Send email notification to the other party
      const sender = await User.findByPk(req.user.id);
      const recipient = isOwner && ticket.assignedTo
        ? await User.findByPk(ticket.assignedTo) // Notify admin if user replied
        : await User.findByPk(ticket.createdBy); // Notify creator if admin replied

      if (recipient?.email && sender) {
        // Don't send email to the sender (prevent self-notification)
        if (recipient.id !== sender.id) {
          await emailService.sendTicketMessageEmail(
            ticket.id,
            ticket.ticketNumber,
            ticket.subject,
            recipient.email,
            recipient.name,
            sender.name,
            message,
            isAdmin
          );
        }
      }

      res.json({
        success: true,
        ticket,
      });
    } catch (error: any) {
      console.error("Add message error:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

/**
 * Close ticket
 * PUT /api/tickets/:id/close
 */
router.put("/:id/close", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { resolution } = req.body;

    const ticket = await Ticket.findByPk(req.params.id);

    if (!ticket) {
      res.status(404).json({
        success: false,
        message: "Ticket no encontrado",
      });
      return;
    }

    // Check permissions
    const isAdmin = req.user.adminRole && ["owner", "super_admin", "admin", "support"].includes(req.user.adminRole);
    const isOwner = ticket.createdBy === req.user.id;

    if (!isAdmin && !isOwner) {
      res.status(403).json({
        success: false,
        message: "No tienes permiso para cerrar este ticket",
      });
      return;
    }

    ticket.status = "closed";
    ticket.resolution = resolution;
    ticket.closedAt = new Date();
    ticket.closedBy = req.user.id;

    await ticket.save();
    await alCerrarseElTicket(ticket as any);

    res.json({
      success: true,
      message: "Ticket cerrado exitosamente",
      ticket,
    });
  } catch (error: any) {
    console.error("Close ticket error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

/**
 * «Hubo problemas durante el trabajo» resuelto con el mismo trabajo (pedido del dueño, 2026-11-21): el ticket se cierra como resuelto, el contrato sigue y quien contrató
 * puede aceptar el fin del trabajo de nuevo (el plazo de 24 h de la confirmación automática empieza de cero). Lo hace quien abrió el ticket o el equipo.
 * POST /api/tickets/:id/seguir-con-el-trabajo
 */
router.post("/:id/seguir-con-el-trabajo", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { ticket, plazoNuevo } = await seguirConElMismoTrabajo({ ticketId: req.params.id, quien: { id: String(req.user.id), adminRole: req.user.adminRole }, nota: req.body?.nota });
    if (req.user.adminRole) {
      await logAudit({
        req,
        action: "ticket.seguir_con_el_trabajo",
        category: "ticket",
        severity: "low",
        description: `Ticket ${ticket.ticketNumber} resuelto con el mismo trabajo`,
        targetModel: "Ticket",
        targetId: ticket.id.toString(),
        targetIdentifier: ticket.ticketNumber,
        metadata: { contractId: ticket.relatedContract, plazoNuevo },
      }).catch(() => {});
    }
    res.json({ success: true, message: "El trabajo sigue. Quien contrató puede aceptar el fin del trabajo de nuevo.", plazoNuevo, ticket });
  } catch (error: any) {
    if (error instanceof ErrorDeProblema) {
      res.status(error.status).json({ success: false, code: error.code, message: error.message });
      return;
    }
    console.error("Seguir con el trabajo error:", error);
    res.status(500).json({ success: false, message: error.message || "Error del servidor" });
  }
});

export default router;
