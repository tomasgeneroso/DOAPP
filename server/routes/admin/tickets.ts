import express, { Request, Response } from "express";
import { Op, cast, col, fn, where as sqlWhere } from "sequelize";
import { Ticket } from "../../models/sql/Ticket.model.js";
import { User } from "../../models/sql/User.model.js";
import { Notification } from "../../models/sql/Notification.model.js";
import { Contract } from "../../models/sql/Contract.model.js";
import { siguienteNumeroDeTicket } from "../../services/numeroDeTicket.js";
import { sequelize } from "../../config/database.js";
import { protect } from "../../middleware/auth.js";
import { requirePermission, requireAdminRole, requireRole } from "../../middleware/permissions.js";
import { relacionesDelTicket, ErrorDeReporte } from "../../services/reportesDeSoporte.js";
import { logAudit, logEvento, getSeverityForAction } from "../../utils/auditLog.js";
import type { AuthRequest } from "../../types/index.js";
import { premiumPrimero, esPremium, ATRIBUTOS_DE_MEMBRESIA } from "../../services/prioridadDeSoporte.js";
import { alCerrarseElTicket, resumenDelProblemaDelTicket } from "../../services/problemasDelTrabajo.js";
import { avisarMensajeDeTicket } from "../../services/avisosDeMensajes.js";
import { fechaDelPedido } from '../../../shared/fechas/zonaArgentina.js';
import { estadosDelFiltro } from '../../../shared/tickets/estadosDelTicket.js';

import { esCategoriaDeTicket } from '../../../shared/tickets/reportes.js';
const router = express.Router();

async function auditarTicket(req: AuthRequest, ticket: Ticket, action: string) {
  const affectedUserId = String(ticket.createdBy);
  const datos = { action, category: 'ticket' as const, severity: 'low' as const,
    description: `Ticket ${ticket.ticketNumber}: ${action}`, targetModel: 'Ticket',
    targetId: String(ticket.id), targetIdentifier: ticket.ticketNumber, metadata: { affectedUserId } };
  if (req.user.adminRole) await logAudit({ req, ...datos });
  else await logEvento({ ...datos, performedBy: String(req.user.id), actor: `user:${req.user.id}` });
}


/** Quiénes pueden reabrir un ticket cerrado o resuelto. */
const PUEDEN_REABRIR = ["owner", "super_admin", "support"];

router.use(protect);

// @route   GET /api/admin/tickets
// @desc    Obtener todos los tickets (staff) o propios (usuarios)
// @access  Private
router.get("/", async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const {
      page = "1",
      limit = "20",
      status,
      category,
      priority,
      assignedTo,
      sortBy = "createdAt",
      sortOrder = "desc",
      search,
      dateFrom,
      dateTo,
    } = req.query;

    const query: any = {};

    // Si no es staff, solo ver sus propios tickets
    if (!req.user.adminRole) {
      query.createdBy = req.user.id;
    } else {
      // Staff puede filtrar por asignado
      if (assignedTo) query.assignedTo = assignedTo;
    }

    // Las tarjetas filtran por grupo («terminados» = resueltos + cerrados, «en_curso», «esperando»): misma lista que las cuentas (`shared/tickets/estadosDelTicket.ts`).
    if (status) query.status = { [Op.in]: estadosDelFiltro(String(status)) };
    if (category) query.category = category;
    if (priority) query.priority = priority;

    // The client was already sending `search`, `dateFrom` and `dateTo`; this
    // route ignored all three and returned the same page regardless, so the
    // admin search box appeared to work while doing nothing. Filtering has to
    // happen here: the list is paginated to 20, and anything that matches
    // outside that page cannot be found by filtering the page in the browser.
    const q = typeof search === 'string' ? search.trim() : '';
    if (q) {
      const like = { [Op.iLike]: `%${q}%` };
      query[Op.or] = [
        { ticketNumber: like },
        { subject: like },
        // The body of a ticket lives inside the messages JSONB, not in a
        // column of its own; cast so the whole thread is searchable.
        sqlWhere(cast(col('Ticket.messages'), 'text'), like),
        { resolution: like },
        { '$creator.name$': like },
        { '$creator.email$': like },
      ];
    }

    const range: any = {};
    if (typeof dateFrom === 'string' && dateFrom) range[Op.gte] = fechaDelPedido(dateFrom);
    if (typeof dateTo === 'string' && dateTo) range[Op.lte] = fechaDelPedido(dateTo, 'final');
    if (Object.getOwnPropertySymbols(range).length) query.createdAt = range;

    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);
    const sortOptions: any = {};
    sortOptions[sortBy as string] = sortOrder === "desc" ? -1 : 1;

    const { rows: tickets, count: total } = await Ticket.findAndCountAll({
      where: query,
      limit: parseInt(limit as string),
      offset: skip,
      // Prioridad de soporte (T&C 8.1): los tickets de cuentas con la membresía PRO van primero; después, el orden pedido.
      order: [
        ...(req.user.adminRole ? [premiumPrimero('creator') as any] : []),
        ...Object.entries(sortOptions).map(([key, value]) => [key, value === -1 ? 'DESC' : 'ASC']),
      ],
      include: [
        { model: User, as: 'creator', attributes: ['id', 'name', 'email', 'avatar', ...ATRIBUTOS_DE_MEMBRESIA] },
        { model: User, as: 'assignee', attributes: ['id', 'name', 'email', 'avatar'] },
        { model: User, as: 'related', attributes: ['id', 'name', 'email'] },
        { model: Contract, as: 'contract' }
      ]
    });

    // Counts over every ticket, not over the page. The cards used to count
    // inside the 20 rows that happened to arrive, so "Abiertos: 4" meant
    // "4 of the 20 I am looking at" while reading as a total -- and applying a
    // status filter drove the other three cards to zero.
    const byStatus = await Ticket.findAll({
      attributes: [
        'status',
        [fn('COUNT', col('id')), 'count'],
      ],
      where: req.user.adminRole ? {} : { createdBy: req.user.id },
      group: ['status'],
      raw: true,
    }) as unknown as Array<{ status: string; count: string }>;

    const stats: Record<string, number> = {};
    for (const row of byStatus) stats[row.status] = Number(row.count);

    // Cada fila dice si su autor es premium, para marcarla en el panel.
    const filas = tickets.map((t) => ({ ...(t.toJSON() as any), premium: esPremium((t as any).creator) }));

    res.json({
      success: true,
      data: filas,
      stats,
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
});

// @route   GET /api/admin/tickets/:id
// @desc    Obtener detalles de ticket
// @access  Private
router.get("/:id", async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const ticket = await Ticket.findByPk(req.params.id, {
      include: [
        { model: User, as: 'creator', attributes: ['id', 'name', 'email', 'avatar'] },
        { model: User, as: 'assignee', attributes: ['id', 'name', 'email', 'avatar', 'adminRole'] },
        { model: User, as: 'related', attributes: ['id', 'name', 'email'] },
        { model: Contract, as: 'contract' },
        { model: User, as: 'closer', attributes: ['id', 'name', 'email'] }
      ]
    });

    if (!ticket) {
      res.status(404).json({
        success: false,
        message: "Ticket no encontrado",
      });
      return;
    }

    // Usuarios normales solo ven sus tickets
    const createdById = typeof ticket.createdBy === "object" ? (ticket.createdBy as any)?.id : ticket.createdBy;
    if (!req.user.adminRole && createdById.toString() !== req.user.id.toString()) {
      res.status(403).json({
        success: false,
        message: "No tienes permiso para ver este ticket",
      });
      return;
    }

    // Filtrar mensajes internos si no es staff
    if (!req.user.adminRole && ticket.messages) {
      ticket.messages = ticket.messages.filter((msg: any) => !msg.isInternal);
    }

    // Populate message authors
    if (ticket.messages && ticket.messages.length > 0) {
      const authorIds = [...new Set(ticket.messages.map((m: any) => m.author).filter(Boolean))];
      if (authorIds.length > 0) {
        const authors = await User.findAll({
          where: { id: authorIds as string[] },
          attributes: ['id', 'name', 'email', 'avatar', 'adminRole'],
        });
        const authorMap = Object.fromEntries(authors.map(u => [u.id, u]));
        ticket.messages = ticket.messages.map((msg: any) => ({
          ...msg,
          author: authorMap[msg.author] || { id: msg.author, name: 'Usuario' },
        }));
      }
    }

    // «Hubo problemas durante el trabajo»: el equipo ve si puede llevarlo a un reclamo o resolverlo con el mismo trabajo.
    const problemaDelTrabajo = await resumenDelProblemaDelTicket(ticket as any);

    res.json({
      success: true,
      data: { ...(ticket.toJSON() as any), problemaDelTrabajo },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   POST /api/admin/tickets
// @desc    Crear ticket
// @access  Private (cualquier usuario autenticado)
router.post("/", async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { subject, category, priority, message } = req.body;

    if (!subject || !category || !message) {
      res.status(400).json({
        success: false,
        message: "Asunto, categoría y mensaje son requeridos",
      });
      return;
    }

    if (!esCategoriaDeTicket(category)) {
      res.status(400).json({ success: false, message: 'Categoría inválida' });
      return;
    }

    // El contrato y el usuario del reporte se validan como en /api/tickets: un contrato ajeno no se puede atar a un ticket propio
    // (el detalle del ticket devuelve el contrato entero y lo ve quien creó el ticket). Auditoría de seguridad, 2026-11-24.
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

    const ticket = await Ticket.create({
      ticketNumber: await siguienteNumeroDeTicket(sequelize),
      subject,
      category,
      priority: priority || "medium",
      createdBy: req.user.id,
      relatedUser: relaciones.relatedUser,
      relatedContract: relaciones.relatedContract,
      messages: [
        {
          author: req.user.id,
          message,
          isInternal: false,
          createdAt: new Date(),
          isAdminResponse: Boolean(req.user.adminRole),
        },
      ],
    });

    await ticket.reload({
      include: [{ model: User, as: 'creator', attributes: ['id', 'name', 'email', 'avatar'] }]
    });

    await auditarTicket(req, ticket, "create_ticket");

    // Notificar a staff
    // TODO: Implementar lógica de notificación a support team

    res.status(201).json({
      success: true,
      message: "Ticket creado correctamente",
      data: ticket,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   POST /api/admin/tickets/:id/messages
// @desc    Agregar mensaje a ticket
// @access  Private
router.post("/:id/messages", async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { message, isInternal = false } = req.body;

    if (!message) {
      res.status(400).json({
        success: false,
        message: "El mensaje es requerido",
      });
      return;
    }

    const ticket = await Ticket.findByPk(req.params.id);

    if (!ticket) {
      res.status(404).json({
        success: false,
        message: "Ticket no encontrado",
      });
      return;
    }

    // Usuarios normales solo pueden comentar en sus tickets
    const createdById = typeof ticket.createdBy === "object" ? (ticket.createdBy as any)?.id : ticket.createdBy;
    if (!req.user.adminRole && createdById.toString() !== req.user.id.toString()) {
      res.status(403).json({
        success: false,
        message: "No tienes permiso para comentar en este ticket",
      });
      return;
    }

    // Solo staff puede hacer comentarios internos
    const messageIsInternal = req.user.adminRole ? isInternal : false;

    // Una lista NUEVA y `changed`: agregar al arreglo que ya tenía el ticket no le avisaba a Sequelize que la columna cambió, y la respuesta no se guardaba
    // (el aviso salía igual, pero la conversación quedaba como estaba; reporte del dueño, 2026-11-21).
    ticket.messages = [
      ...(ticket.messages || []),
      {
        author: req.user.id,
        message,
        isInternal: messageIsInternal,
        isAdminResponse: Boolean(req.user.adminRole),
        createdAt: new Date(),
      } as any,
    ];
    ticket.changed('messages', true);
    await ticket.save();
    await ticket.reload();

    await auditarTicket(req, ticket, "reply_ticket");

    // Si escribe quien abrió el ticket (por esta ruta), se avisa a quien lo atiende.
    if (!req.user.adminRole) await avisarMensajeDeTicket(ticket as any, String(req.user.id));

    // Notificar al creador si el mensaje es de staff
    if (req.user.adminRole && !messageIsInternal) {
      const notifyRecipientId = typeof ticket.createdBy === "object" ? (ticket.createdBy as any)?.id : ticket.createdBy;
      await Notification.create({
        recipientId: notifyRecipientId,
        type: "info",
        category: "ticket",
        title: `Nuevo mensaje en ticket ${ticket.ticketNumber}`,
        message: `${req.user.name} ha respondido a tu ticket`,
        relatedModel: "Ticket",
        relatedId: ticket.id,
        // La pantalla de quien abrió el ticket, no la del panel (a esa no puede entrar).
        actionUrl: `/tickets/${ticket.id}`,
        actionText: "Ver ticket",
        sentVia: ["in_app"],
      });
    }

    res.json({
      success: true,
      message: "Mensaje agregado correctamente",
      data: ticket,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   PUT /api/admin/tickets/:id/assign
// @desc    Asignar ticket a staff
// @access  Support+
router.put(
  "/:id/assign",
  requirePermission("tickets:assign"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { assignedTo } = req.body;

      const ticket = await Ticket.findByPk(req.params.id);

      if (!ticket) {
        res.status(404).json({
          success: false,
          message: "Ticket no encontrado",
        });
        return;
      }

      await ticket.update({
        assignedTo,
        status: assignedTo ? "assigned" : "open",
      });

      await ticket.reload({
        include: [
          { model: User, as: 'creator', attributes: ['name', 'email'] },
          { model: User, as: 'assignee', attributes: ['name', 'email'] }
        ]
      });

      await logAudit({
        req,
        action: "assign_ticket",
        category: "ticket",
        severity: "low",
        description: `Ticket ${ticket.ticketNumber} asignado`,
        targetModel: "Ticket",
        targetId: ticket.id.toString(),
        targetIdentifier: ticket.ticketNumber,
        metadata: { assignedTo },
      });

      res.json({
        success: true,
        message: "Ticket asignado correctamente",
        data: ticket,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   PUT /api/admin/tickets/:id/status
// @desc    Cambiar estado del ticket
// @access  Support+
router.put(
  "/:id/status",
  requirePermission("tickets:update"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { status, resolution } = req.body;

      if (!status) {
        res.status(400).json({
          success: false,
          message: "El estado es requerido",
        });
        return;
      }

      const ticket = await Ticket.findByPk(req.params.id);

      if (!ticket) {
        res.status(404).json({
          success: false,
          message: "Ticket no encontrado",
        });
        return;
      }

      // Sacar un ticket de «cerrado» o «resuelto» es reabrirlo: solo quienes pueden (la misma regla que el botón).
      const estabaTerminado = ['closed', 'resolved'].includes(String(ticket.status));
      if (estabaTerminado && !['closed', 'resolved'].includes(String(status)) && !PUEDEN_REABRIR.includes(String(req.user.adminRole))) {
        res.status(403).json({ success: false, code: 'REABRIR_NO_PERMITIDO', message: 'Un ticket cerrado lo reabren el owner, un super admin o soporte.' });
        return;
      }

      const updateData: any = { status };
      if (resolution) updateData.resolution = resolution;
      if (status === 'resolved' && !(ticket as any).resolvedAt) updateData.resolvedAt = new Date();
      if (status === 'closed') updateData.closedAt = new Date();
      await ticket.update(updateData);
      await alCerrarseElTicket(ticket as any);
      await ticket.reload({
        include: [{ model: User, as: 'creator', attributes: ['name', 'email'] }]
      });

      await logAudit({
        req,
        action: "update_ticket_status",
        category: "ticket",
        severity: "low",
        description: `Estado de ticket ${ticket.ticketNumber} cambiado a ${status}`,
        targetModel: "Ticket",
        targetId: ticket.id.toString(),
        targetIdentifier: ticket.ticketNumber,
        metadata: { status },
      });

      res.json({
        success: true,
        message: "Estado actualizado correctamente",
        data: ticket,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   PUT /api/admin/tickets/:id/motivo-de-conducta
// @desc    Spec 009, T25d (R14): el equipo confirma que un reporte es por estafa, mal trabajo o un problema con el contrato. Mientras siga abierto, frena el
//          saldo de la persona reportada (usar y retirar). `motivo: null` lo saca.
// @access  quien puede actualizar tickets
router.put("/:id/motivo-de-conducta", requirePermission("tickets:update"), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { esMotivoQueFrena, conMotivoDeConducta, motivoDeConductaDe } = await import('../../../shared/tickets/motivoDeConducta.js');
    const motivo = req.body?.motivo ?? null;
    if (motivo !== null && !esMotivoQueFrena(motivo)) {
      res.status(400).json({ success: false, code: 'MOTIVO_NO_VALIDO', message: 'El motivo tiene que ser estafa, mal trabajo o problema con el contrato.' });
      return;
    }
    const ticket: any = await Ticket.findByPk(req.params.id);
    if (!ticket) {
      res.status(404).json({ success: false, message: "Ticket no encontrado" });
      return;
    }
    if (!ticket.relatedUser || String(ticket.relatedUser) === String(ticket.createdBy)) {
      res.status(400).json({ success: false, code: 'SIN_PERSONA_REPORTADA', message: 'Este ticket no es un reporte sobre otra persona: no frena ningún saldo.' });
      return;
    }
    const antes = motivoDeConductaDe(ticket.tags);
    await ticket.update({ tags: conMotivoDeConducta(ticket.tags, motivo) });
    await logAudit({
      req,
      action: "update_ticket_conduct_reason",
      category: "ticket",
      severity: "medium",
      description: motivo
        ? `Reporte ${ticket.ticketNumber}: motivo confirmado «${motivo}». Frena el saldo de la persona reportada mientras siga abierto.`
        : `Reporte ${ticket.ticketNumber}: se sacó el motivo «${antes ?? 'ninguno'}». Ya no frena el saldo.`,
      targetModel: "Ticket",
      targetId: String(ticket.id),
      targetIdentifier: ticket.ticketNumber,
      metadata: { antes, despues: motivo, personaReportada: String(ticket.relatedUser) },
    });
    res.json({ success: true, data: { motivo, tags: ticket.tags } });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || "Error del servidor" });
  }
});

// @route   PUT /api/admin/tickets/:id/reopen
// @desc    Reabrir un ticket cerrado o resuelto (pedido del dueño, 2026-11-26)
// @access  owner, super_admin, support
router.put("/:id/reopen", requireRole(...PUEDEN_REABRIR), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const ticket = await Ticket.findByPk(req.params.id);
    if (!ticket) {
      res.status(404).json({ success: false, message: "Ticket no encontrado" });
      return;
    }
    const anterior = { status: ticket.status, closedAt: ticket.closedAt ?? null, closedBy: ticket.closedBy ?? null, resolvedAt: (ticket as any).resolvedAt ?? null };
    // Un solo cambio condicional: dos toques seguidos reabren una vez.
    const [reabiertos] = await Ticket.update(
      { status: 'open', closedAt: null, closedBy: null, resolvedAt: null } as any,
      { where: { id: ticket.id, status: { [Op.in]: ['closed', 'resolved'] } } },
    );
    if (reabiertos === 0) {
      res.status(409).json({ success: false, message: "Ese ticket ya está abierto." });
      return;
    }
    await ticket.reload();
    ticket.messages = [...(ticket.messages || []), { author: req.user.id, message: 'Ticket reabierto por el equipo.', isInternal: false, createdAt: new Date() } as any];
    ticket.changed('messages', true);
    await ticket.save();

    await logAudit({
      req,
      action: "reopen_ticket",
      category: "ticket",
      severity: "medium",
      description: `Ticket ${ticket.ticketNumber} reabierto`,
      targetModel: "Ticket",
      targetId: ticket.id.toString(),
      targetIdentifier: ticket.ticketNumber,
      // Lo que se vació queda anotado.
      metadata: { anterior },
    });
    await Notification.create({
      recipientId: typeof ticket.createdBy === "object" ? (ticket.createdBy as any)?.id : ticket.createdBy,
      type: "info",
      category: "ticket",
      title: `Ticket ${ticket.ticketNumber} reabierto`,
      message: "El equipo de DOAPP reabrió tu consulta: ya podés responder.",
      relatedModel: "Ticket",
      relatedId: ticket.id,
      actionUrl: `/tickets/${ticket.id}`,
      actionText: "Ver ticket",
      sentVia: ["in_app"],
    } as any);

    res.json({ success: true, message: "Ticket reabierto", data: ticket });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || "Error del servidor" });
  }
});

// @route   PUT /api/admin/tickets/:id/priority
// @desc    Cambiar prioridad del ticket
// @access  Support+
router.put(
  "/:id/priority",
  requirePermission("tickets:update"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { priority } = req.body;
      const validPriorities = ['low', 'medium', 'high', 'urgent'];

      if (!priority || !validPriorities.includes(priority)) {
        res.status(400).json({ success: false, message: "Prioridad inválida" });
        return;
      }

      const ticket = await Ticket.findByPk(req.params.id);
      if (!ticket) {
        res.status(404).json({ success: false, message: "Ticket no encontrado" });
        return;
      }

      await ticket.update({ priority });

      res.json({
        success: true,
        message: "Prioridad actualizada correctamente",
        data: { id: ticket.id, priority: ticket.priority },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || "Error del servidor" });
    }
  }
);

// @route   PUT /api/admin/tickets/:id/close
// @desc    Cerrar ticket
// @access  Support+
router.put(
  "/:id/close",
  requirePermission("tickets:close"),
  async (req: AuthRequest, res: Response): Promise<void> => {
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

      await ticket.update({
        status: "closed",
        resolution,
        closedAt: new Date(),
        closedBy: req.user.id,
      });
      await alCerrarseElTicket(ticket as any);

      await ticket.reload({
        include: [
          { model: User, as: 'creator', attributes: ['name', 'email'] },
          { model: User, as: 'closer', attributes: ['name', 'email'] }
        ]
      });

      await logAudit({
        req,
        action: "close_ticket",
        category: "ticket",
        severity: "low",
        description: `Ticket ${ticket.ticketNumber} cerrado`,
        targetModel: "Ticket",
        targetId: ticket.id.toString(),
        targetIdentifier: ticket.ticketNumber,
        metadata: { resolution },
      });

      // Notificar al creador
      const createdById = typeof ticket.createdBy === "object" ? (ticket.createdBy as any)?.id : ticket.createdBy;
      await Notification.create({
        recipientId: createdById,
        type: "success",
        category: "ticket",
        title: `Ticket ${ticket.ticketNumber} cerrado`,
        message: resolution || "Tu ticket ha sido cerrado",
        relatedModel: "Ticket",
        relatedId: ticket.id,
        actionUrl: `/tickets/${ticket.id}`,
        actionText: "Ver ticket",
        sentVia: ["in_app"],
      });

      res.json({
        success: true,
        message: "Ticket cerrado correctamente",
        data: ticket,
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
 * POST /api/admin/tickets/create
 * Create a ticket on behalf of a user (admin only)
 */
router.post("/create", requireAdminRole, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { userId, subject, category, priority, message } = req.body;

    if (!userId || !subject || !category || !priority || !message) {
      res.status(400).json({
        success: false,
        message: "Faltan campos requeridos",
      });
      return;
    }

    if (!esCategoriaDeTicket(category)) {
      res.status(400).json({ success: false, message: 'Categoría inválida' });
      return;
    }

    // Verify user exists
    const user = await User.findByPk(userId);
    if (!user) {
      res.status(404).json({
        success: false,
        message: "Usuario no encontrado",
      });
      return;
    }

    // Create ticket
    const ticket = await Ticket.create({
      ticketNumber: await siguienteNumeroDeTicket(sequelize),
      createdBy: userId,
      relatedUser: userId,
      subject,
      category,
      priority,
      status: "open",
      messages: [
        {
          author: req.user.id,
          message,
          isInternal: false,
          createdAt: new Date(),
          isAdminResponse: true,
        },
      ],
    });

    await ticket.reload({
      include: [{ model: User, as: 'creator', attributes: ['name', 'email', 'avatar'] }]
    });

    await auditarTicket(req, ticket, "create_ticket_for_user");

    res.status(201).json({
      success: true,
      message: "Ticket creado exitosamente",
      data: ticket,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

export default router;
