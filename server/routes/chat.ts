import { Router, Response } from "express";
import { chatDelEquipoCerrado, cierreDelChat, cerrarSiElTrabajoYaTermino } from "../services/chatDelEquipo.js";
import { analyzeMessage, contactBlockedMessage } from "../../shared/chat/contactFilter.js";
import { protect, AuthRequest } from "../middleware/auth";
import { Conversation } from "../models/sql/Conversation.model.js";
import { ChatMessage } from "../models/sql/ChatMessage.model.js";
import { Contract } from "../models/sql/Contract.model.js";
import { User } from "../models/sql/User.model.js";
import { Job } from "../models/sql/Job.model.js";
import { body, validationResult } from "express-validator";
import { Op } from 'sequelize';
import { getIO } from "../services/socket.js";
import { conEstadoActual } from "../services/tarjetasDelChat.js";
import { validarPedidoDeComprobante } from "../services/pedidoDeComprobanteEnElChat.js";
import { fechaDelPedido } from '../../shared/fechas/zonaArgentina.js';

const router = Router();

/**
 * Get unread messages count
 * GET /api/chat/unread-count
 * Returns:
 * - unreadCount: total number of unread messages
 * - unreadConversations: number of conversations with unread messages
 */
router.get("/unread-count", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user.id;

    const conversations = await Conversation.findAll({
      where: {
        participants: {
          [Op.contains]: [userId],
        },
        archived: false,
      },
    });

    let totalUnread = 0;
    let unreadConversations = 0;

    conversations.forEach((conversation) => {
      const unreadCountMap = conversation.unreadCount as Record<string, number> | null;
      const count = unreadCountMap?.[userId.toString()] || 0;
      totalUnread += count;
      if (count > 0) {
        unreadConversations++;
      }
    });

    res.json({
      success: true,
      unreadCount: totalUnread,
      unreadConversations,
    });
  } catch (error: any) {
    console.error("Get unread count error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error al obtener mensajes no leídos",
    });
  }
});

/**
 * Get all conversations for the authenticated user
 * GET /api/chat/conversations
 */
router.get("/conversations", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user.id;
    const { type, page = 1, limit = 20 } = req.query;

    const where: any = {
      participants: {
        [Op.contains]: [userId],
      },
      archived: false,
    };

    if (type) {
      where.type = type;
    }

    // Only show conversations that have at least one message
    const conversationsWithMessages = await ChatMessage.findAll({
      attributes: [[ChatMessage.sequelize!.fn('DISTINCT', ChatMessage.sequelize!.col('conversation_id')), 'conversationId']],
      raw: true,
    });

    const conversationIds = conversationsWithMessages.map((c: any) => c.conversationId);
    where.id = { [Op.in]: conversationIds };

    const conversations = await Conversation.findAll({
      where,
      include: [
        {
          model: Contract,
          as: 'contract',
          attributes: ['id', 'status', 'jobId'],
          include: [{
            model: Job,
            as: 'job',
            attributes: ['title'],
          }],
        },
        {
          model: Job,
          as: 'job',
          attributes: ['title', 'allowCounterOffers'],
        },
      ],
      order: [['lastMessageAt', 'DESC']],
      limit: Number(limit),
      offset: (Number(page) - 1) * Number(limit),
    });

    // Collect all participant IDs
    const allParticipantIds = new Set<string>();
    conversations.forEach(conv => {
      conv.participants.forEach(id => allParticipantIds.add(id));
    });

    // Load all participant users in one query
    const participantUsers = await User.findAll({
      where: { id: { [Op.in]: Array.from(allParticipantIds) } },
      attributes: ['id', 'name', 'avatar', 'username'],
    });

    const usersMap = new Map(participantUsers.map(u => [u.id, u]));

    await cerrarSiElTrabajoYaTermino(conversations.filter((c) => (c.participants?.length || 0) > 2 || c.type === 'contract'));

    // Transform conversations to include participant objects
    const conversationsData = conversations.map(conv => {
      const data: any = conv.toJSON();
      data.cerrado = cierreDelChat(conv as any);
      data.participants = conv.participants.map(id => {
        const user = usersMap.get(id);
        return user ? {
          id: user.id,
          name: user.name,
          avatar: user.avatar,
          username: user.username,
        } : { id, name: 'Usuario', avatar: null };
      });
      return data;
    });

    const total = await Conversation.count({ where });

    res.json({
      success: true,
      data: conversationsData,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        pages: Math.ceil(total / Number(limit)),
      },
    });
  } catch (error: any) {
    console.error("Get conversations error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

/**
 * Get a single conversation by ID
 * GET /api/chat/conversations/:id
 */
router.get("/conversations/:id", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    // Validate UUID
    if (!id || id.trim() === '') {
      res.status(400).json({
        success: false,
        message: "ID de conversación inválido",
      });
      return;
    }

    const conversation = await Conversation.findByPk(id, {
      include: [
        {
          model: Contract,
          as: 'contract',
          attributes: ['id', 'status', 'jobId'],
          include: [{
            model: Job,
            as: 'job',
            attributes: ['title'],
          }],
        },
        {
          model: Job,
          as: 'job',
          attributes: ['title', 'allowCounterOffers'],
        },
      ],
    });

    if (!conversation) {
      res.status(404).json({
        success: false,
        message: "Conversación no encontrada",
      });
      return;
    }

    // Verify user is a participant
    const isParticipant = conversation.participants.includes(userId);

    if (!isParticipant) {
      res.status(403).json({
        success: false,
        message: "No tienes permiso para ver esta conversación",
      });
      return;
    }

    // Load participant user data
    const participantUsers = await User.findAll({
      where: { id: { [Op.in]: conversation.participants } },
      attributes: ['id', 'name', 'avatar', 'username'],
    });

    await cerrarSiElTrabajoYaTermino([conversation]);

    // Transform response to include participant objects
    const conversationData: any = conversation.toJSON();
    conversationData.cerrado = cierreDelChat(conversation as any);
    conversationData.participants = participantUsers.map(u => ({
      id: u.id,
      name: u.name,
      avatar: u.avatar,
      username: u.username,
    }));

    res.json({
      success: true,
      data: conversationData,
    });
  } catch (error: any) {
    console.error("Get conversation error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

/**
 * Create a new conversation (direct message)
 * POST /api/chat/conversations
 */
router.post(
  "/conversations",
  protect,
  [body("participantId").isUUID().withMessage("ID de participante inválido")],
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

      const userId = req.user.id;
      const { participantId, message, jobId } = req.body;

      // Don't allow chatting with yourself
      if (userId === participantId) {
        res.status(400).json({
          success: false,
          message: "No puedes iniciar una conversación contigo mismo",
        });
        return;
      }

      // Validate participant exists
      const participant = await User.findByPk(participantId, {
        attributes: ['id', 'name'],
      });
      if (!participant) {
        res.status(404).json({
          success: false,
          message: "Usuario no encontrado",
        });
        return;
      }

      // Validate job if provided
      let job: any = null;
      if (jobId) {
        job = await Job.findByPk(jobId, {
          attributes: ['id', 'title', 'price', 'status', 'location', 'category', 'clientId'],
          include: [{
            model: User,
            as: 'client',
            attributes: ['id', 'name'],
          }],
        });
        if (!job) {
          res.status(404).json({
            success: false,
            message: "Trabajo no encontrado",
          });
          return;
        }
      }

      // Check if conversation already exists
      let conversation = await Conversation.findOne({
        where: {
          participants: {
            [Op.contains]: [userId, participantId],
          },
          type: "direct",
        },
      });

      let isNew = false;
      if (!conversation) {
        isNew = true;
        // Create new conversation with job context
        conversation = await Conversation.create({
          participants: [userId, participantId],
          type: "direct",
          jobId: jobId || null,
          metadata: job ? { jobTitle: job.title } : undefined,
        });
      } else if (jobId && !conversation.jobId) {
        // Update existing conversation with job context if not already set
        conversation.jobId = jobId;
        conversation.metadata = {
          ...conversation.metadata,
          jobTitle: job?.title || null,
        };
        await conversation.save();
      }

      let unreadIncrement = 0;

      // Create job attachment system message if job provided
      if (job) {
        const senderName = req.user.name || 'Usuario';
        const isJobOwner = job.clientId === userId;
        const systemHeader = isJobOwner
          ? `${senderName} compartió su trabajo publicado`
          : `${senderName} adjuntó un trabajo`;
        const systemContent = `📋 ${job.title}\n💰 $${Number(job.price).toLocaleString('es-AR')}${job.location ? `\n📍 ${job.location}` : ''}${job.category ? `\n🏷️ ${job.category}` : ''}`;

        await ChatMessage.create({
          conversationId: conversation.id,
          senderId: userId,
          message: `${systemHeader}||${job.title}||${systemContent}`,
          type: 'system',
          metadata: {
            action: 'job_attachment',
            jobId: job.id,
            jobTitle: job.title,
            jobPrice: Number(job.price),
            // Sin la calle: el chat es previo a la contratacion y la direccion exacta
            // se muestra recien 48 h antes del inicio, en el contrato.
            jobLocation: [job.neighborhood, job.postalCode ? `CP ${job.postalCode}` : null, job.location, 'Argentina'].filter(Boolean).join(', ') || null,
            jobCategory: job.category || null,
            jobStatus: job.status,
            jobClientId: job.clientId,
            jobClientName: job.client?.name || null,
          },
        });

        conversation.lastMessage = `📋 ${job.title}`;
        conversation.lastMessageAt = new Date();
        unreadIncrement++;
      }

      // Create text message if provided
      if (message) {
        await ChatMessage.create({
          conversationId: conversation.id,
          senderId: userId,
          message,
        });

        conversation.lastMessage = message.substring(0, 200);
        conversation.lastMessageAt = new Date();
        unreadIncrement++;
      }

      // Update unread count
      if (unreadIncrement > 0) {
        if (!conversation.unreadCount) {
          conversation.unreadCount = {};
        }
        const currentUnread = conversation.unreadCount[participantId.toString()] || 0;
        conversation.unreadCount[participantId.toString()] = currentUnread + unreadIncrement;
        await conversation.save();

        // Notify via socket
        try {
          const io = getIO();
          if (io) {
            io.to(`user:${participantId}`).emit('chat:message', {
              conversationId: conversation.id,
            });
          }
        } catch (socketError) {
          console.error('Socket emit error:', socketError);
        }
      }

      // Load participant info for response
      const participantUsers = await User.findAll({
        where: { id: { [Op.in]: conversation.participants } },
        attributes: ['id', 'name', 'avatar', 'username'],
      });

      const conversationData = conversation.toJSON();
      conversationData.participants = participantUsers.map((u: any) => ({
        id: u.id,
        name: u.name,
        avatar: u.avatar,
        username: u.username,
      }));

      res.status(isNew ? 201 : 200).json({
        success: true,
        data: conversationData,
      });
    } catch (error: any) {
      console.error("Create conversation error:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

/**
 * Get conversation for a specific contract
 * GET /api/chat/contract/:contractId
 */
router.get("/contract/:contractId", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { contractId } = req.params;
    const userId = req.user.id;

    // Verify user is part of the contract
    const contract = await Contract.findByPk(contractId);

    if (!contract) {
      res.status(404).json({
        success: false,
        message: "Contrato no encontrado",
      });
      return;
    }

    const isParticipant =
      contract.clientId === userId ||
      contract.doerId === userId;

    if (!isParticipant) {
      res.status(403).json({
        success: false,
        message: "No tienes permiso para ver esta conversación",
      });
      return;
    }

    // Find or create conversation for this contract
    let conversation = await Conversation.findOne({
      where: { contractId },
      include: [
        {
          model: Contract,
          as: 'contract',
          attributes: ['id', 'status', 'jobId'],
          include: [{
            model: Job,
            as: 'job',
            attributes: ['title'],
          }],
        },
      ],
    });

    if (!conversation) {
      // Create conversation for this contract
      conversation = await Conversation.create({
        participants: [contract.clientId, contract.doerId],
        contractId,
        type: "contract",
      });

      conversation = await Conversation.findByPk(conversation.id, {
        include: [
          {
            model: Contract,
            as: 'contract',
            attributes: ['id', 'status', 'jobId'],
            include: [{
              model: Job,
              as: 'job',
              attributes: ['title'],
            }],
          },
        ],
      });
    }

    // Load participant user data
    const participantUsers = await User.findAll({
      where: { id: { [Op.in]: conversation!.participants } },
      attributes: ['id', 'name', 'avatar', 'username'],
    });

    // Transform response to include participant objects
    const conversationData = conversation!.toJSON();
    conversationData.participants = participantUsers.map(u => ({
      id: u.id,
      name: u.name,
      avatar: u.avatar,
      username: u.username,
    }));

    res.json({
      success: true,
      data: conversationData,
    });
  } catch (error: any) {
    console.error("Get contract conversation error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

/**
 * Get messages for a conversation
 * GET /api/chat/conversations/:id/messages
 */
router.get("/conversations/:id/messages", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const { page = 1, limit = 50, before } = req.query;

    // Validate UUID
    if (!id || id.trim() === '') {
      res.status(400).json({
        success: false,
        message: "ID de conversación inválido",
      });
      return;
    }

    // Verify user is participant
    const conversation = await Conversation.findByPk(id);

    if (!conversation) {
      res.status(404).json({
        success: false,
        message: "Conversación no encontrada",
      });
      return;
    }

    const isParticipant = conversation.participants.includes(userId);

    if (!isParticipant) {
      res.status(403).json({
        success: false,
        message: "No tienes permiso para ver estos mensajes",
      });
      return;
    }

    // Build query
    const where: any = {
      conversationId: id,
      deleted: false,
    };

    if (before) {
      where.createdAt = { [Op.lt]: fechaDelPedido(before) };
    }

    const messages = await ChatMessage.findAll({
      where,
      include: [
        {
          model: User,
          as: 'sender',
          attributes: ['id', 'name', 'avatar', 'adminRole'],
        },
      ],
      order: [['createdAt', 'DESC']],
      limit: Number(limit),
      offset: (Number(page) - 1) * Number(limit),
    });

    const total = await ChatMessage.count({ where });

    res.json({
      success: true,
      data: await conEstadoActual(messages.reverse()), // En orden, y cada tarjeta con el estado de AHORA
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        pages: Math.ceil(total / Number(limit)),
      },
    });
  } catch (error: any) {
    console.error("Get messages error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

/**
 * Send a message in a conversation
 * POST /api/chat/conversations/:id/messages
 */
router.post(
  "/conversations/:id/messages",
  protect,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { id: conversationId } = req.params;
      const userId = req.user.id;
      const { content, jobId, pedidoDeComprobante } = req.body;

      // Require either content or jobId
      if (!content && !jobId) {
        res.status(400).json({
          success: false,
          message: "Se requiere contenido del mensaje o un trabajo adjunto",
        });
        return;
      }

      // Verify conversation exists
      const conversation = await Conversation.findByPk(conversationId);

      if (!conversation) {
        res.status(404).json({
          success: false,
          message: "Conversación no encontrada",
        });
        return;
      }

      // Verify user is participant
      const isParticipant = conversation.participants.includes(userId);

      if (!isParticipant) {
        res.status(403).json({
          success: false,
          message: "No tienes permiso para enviar mensajes en esta conversación",
        });
        return;
      }

      // El chat del equipo se cierra cuando el trabajo termina o se cancela: se puede leer hasta que se borra, pero no escribir.
      if (chatDelEquipoCerrado(conversation as any)) {
        res.status(403).json({ success: false, code: 'CHAT_CERRADO', message: "Este chat se cerró porque el trabajo terminó. Se borra pasado el plazo para reclamar." });
        return;
      }

      /**
       * No se intercambian teléfonos ni correos por acá.
       *
       * Arreglar por fuera de la plataforma deja a las dos partes sin pago
       * protegido, sin sistema de disputas y sin respaldo. El que más pierde
       * es el usuario, y casi nunca se da cuenta hasta que algo sale mal.
       *
       * Es fricción, no un muro: quien escriba su número en letras pasa igual.
       * Alcanza, porque la mayoría de los desvíos no son deliberados.
       */
      const analisis = content ? analyzeMessage(String(content)) : { bloquear: [], revisar: [] };

      // «Pedir un comprobante» (solo el equipo): el mensaje lleva un cuadro para adjuntar el archivo ahí mismo. El cuadro lo pone el servidor, solo si el pago es de la otra
      // persona de la conversación y todavía admite un comprobante; un cliente común que mande este campo recibe 403 y no se manda nada.
      let metadataDelPedido: { action: string; paymentId: string } | null = null;
      if (pedidoDeComprobante) {
        if (!content) {
          res.status(400).json({ success: false, code: 'PEDIDO_SIN_TEXTO', message: 'Escribí el mensaje que acompaña al pedido del comprobante.' });
          return;
        }
        const pedido = await validarPedidoDeComprobante({ paymentId: (pedidoDeComprobante as any)?.paymentId, remitente: req.user as any, participantes: conversation.participants });
        if (!pedido.ok) {
          res.status(pedido.status).json({ success: false, code: pedido.code, message: pedido.message });
          return;
        }
        metadataDelPedido = pedido.metadata ?? null;
      }

      if (analisis.bloquear.length > 0) {
        res.status(422).json({
          success: false,
          code: 'CONTACT_INFO_BLOCKED',
          message: contactBlockedMessage(analisis.bloquear),
          detected: analisis.bloquear.map((c) => c.kind),
        });
        return;
      }

      const createdMessages: any[] = [];

      // If jobId provided, create a system message with job attachment first
      if (jobId) {
        const job = await Job.findByPk(jobId, {
          attributes: ['id', 'title', 'price', 'status', 'location', 'category', 'clientId'],
          include: [{
            model: User,
            as: 'client',
            attributes: ['id', 'name'],
          }],
        });

        // Solo se adjunta un trabajo propio o uno abierto (público): antes cualquier id mostraba título, precio y lugar de un borrador ajeno (auditoría 2026-11-24).
        if (job && (String(job.clientId) === String(userId) || job.status === 'open')) {
          const senderName = req.user.name || 'Usuario';
          const isJobOwner = job.clientId === userId;
          const systemHeader = isJobOwner
            ? `${senderName} compartió su trabajo publicado`
            : `${senderName} adjuntó un trabajo`;
          const systemContent = `📋 ${job.title}\n💰 $${Number(job.price).toLocaleString('es-AR')}${job.location ? `\n📍 ${job.location}` : ''}${job.category ? `\n🏷️ ${job.category}` : ''}`;

          const jobMessage = await ChatMessage.create({
            conversationId,
            senderId: userId,
            message: `${systemHeader}||${job.title}||${systemContent}`,
            type: 'system',
            metadata: {
              action: 'job_attachment',
              jobId: job.id,
              jobTitle: job.title,
              jobPrice: Number(job.price),
              // Sin la calle: el chat es previo a la contratacion y la direccion exacta
            // se muestra recien 48 h antes del inicio, en el contrato.
            jobLocation: [job.neighborhood, job.postalCode ? `CP ${job.postalCode}` : null, job.location, 'Argentina'].filter(Boolean).join(', ') || null,
              jobCategory: job.category || null,
              jobStatus: job.status,
              jobClientId: job.clientId,
              jobClientName: job.client?.name || null,
            },
          });
          createdMessages.push(jobMessage);
        }
      }

      // Create text message if content provided
      let message: any = null;
      if (content) {
        message = await ChatMessage.create({
          conversationId,
          senderId: userId,
          message: content,
          // Un numero con forma de telefono que el filtro dejo pasar por el
          // contexto ("te cobro 1123456789"). El mensaje se envia normal y
          // quien escribe no se entera: queda para que administracion mire.
          ...(analisis.revisar.length > 0 || metadataDelPedido
            ? {
                metadata: {
                  ...(analisis.revisar.length > 0 ? { posibleContacto: analisis.revisar.map((c) => c.text), marcadoEn: new Date().toISOString() } : {}),
                  ...(metadataDelPedido ?? {}),
                },
              }
            : {}),
        });
        createdMessages.push(message);
      } else {
        // Use the job message as the main message
        message = createdMessages[0];
      }

      // Update conversation last message
      const lastContent = content ? content.substring(0, 100) : (jobId ? `📋 Trabajo adjunto` : '');
      conversation.lastMessage = lastContent;
      conversation.lastMessageAt = new Date();
      await conversation.save();

      // Populate sender info (include id for message alignment in frontend)
      const populatedMessage = await ChatMessage.findByPk(message.id, {
        include: [
          {
            model: User,
            as: 'sender',
            attributes: ['id', 'name', 'avatar', 'adminRole'],
          },
        ],
      });

      // Emit socket event for real-time updates
      try {
        const io = getIO();
        if (io) {
          // Emit to the conversation room
          io.to(`conversation:${conversationId}`).emit('message:new', populatedMessage);

          // Also notify other participants individually for notifications
          const otherParticipants = conversation.participants.filter((p: string) => p !== userId);
          for (const participantId of otherParticipants) {
            io.to(`user:${participantId}`).emit('chat:message', {
              conversationId,
              message: populatedMessage,
            });
          }
        }
      } catch (socketError) {
        console.error('Socket emit error:', socketError);
        // Don't fail the request if socket fails
      }

      // Persist a notification so the recipient sees the message even if offline
      // (deduped: one unread "chat" notification per conversation). Admin senders
      // are shown by first name only (e.g. "Mensaje de Tomás (Soporte DOAPP)").
      try {
        const { Notification } = await import("../models/sql/Notification.model.js");
        const senderFirstName = (req.user.name || "Usuario").split(" ")[0];
        const isAdminSender = !!req.user.adminRole;
        const notifTitle = isAdminSender
          ? `Mensaje de ${senderFirstName} (Soporte DOAPP)`
          : `Nuevo mensaje de ${senderFirstName}`;
        const preview = content ? String(content).substring(0, 120) : (jobId ? "Te compartieron un trabajo" : "Nuevo mensaje");
        const recipients = conversation.participants.filter((p: string) => p !== userId);
        await Promise.all(recipients.map(async (participantId: string) => {
          const existing = await Notification.findOne({
            where: { recipientId: participantId, category: "chat", relatedId: conversationId, read: false },
          });
          if (existing) {
            existing.title = notifTitle;
            existing.message = preview;
            await existing.save();
          } else {
            await Notification.create({
              recipientId: participantId,
              type: "info",
              category: "chat",
              title: notifTitle,
              message: preview,
              relatedModel: "Conversation",
              relatedId: conversationId,
              sentVia: ["in_app"],
            });
          }
        }));
      } catch (notifErr) {
        console.error("Chat notification error:", notifErr);
      }

      // Populate and emit all created messages
      const allPopulated: any[] = [];
      for (const msg of createdMessages) {
        const populated = await ChatMessage.findByPk(msg.id, {
          include: [{
            model: User,
            as: 'sender',
            attributes: ['id', 'name', 'avatar', 'adminRole'],
          }],
        });
        if (populated) allPopulated.push(populated);
      }

      res.status(201).json({
        success: true,
        message: populatedMessage,
        messages: allPopulated.length > 1 ? allPopulated : undefined,
      });
    } catch (error: any) {
      console.error("Send message error:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

/**
 * Delete a message
 * DELETE /api/chat/messages/:id
 */
router.delete("/messages/:id", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const message = await ChatMessage.findByPk(id);

    if (!message) {
      res.status(404).json({
        success: false,
        message: "Mensaje no encontrado",
      });
      return;
    }

    // Only sender can delete their message
    if (message.senderId !== userId) {
      res.status(403).json({
        success: false,
        message: "Solo puedes eliminar tus propios mensajes",
      });
      return;
    }

    message.deleted = true;
    message.deletedAt = new Date();
    message.message = "[Mensaje eliminado]";
    await message.save();

    res.json({
      success: true,
      message: "Mensaje eliminado",
    });
  } catch (error: any) {
    console.error("Delete message error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

/**
 * Archive a conversation
 * PUT /api/chat/conversations/:id/archive
 */
router.put("/conversations/:id/archive", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const conversation = await Conversation.findByPk(id);

    if (!conversation) {
      res.status(404).json({
        success: false,
        message: "Conversación no encontrada",
      });
      return;
    }

    const isParticipant = conversation.participants.includes(userId);

    if (!isParticipant) {
      res.status(403).json({
        success: false,
        message: "No tienes permiso para archivar esta conversación",
      });
      return;
    }

    // Add user to archivedBy array
    if (!conversation.archivedBy) {
      conversation.archivedBy = [];
    }
    if (!conversation.archivedBy.includes(userId)) {
      conversation.archivedBy.push(userId);
    }

    // Mark as archived if all participants have archived it
    if (conversation.archivedBy.length === conversation.participants.length) {
      conversation.archived = true;
    }

    await conversation.save();

    res.json({
      success: true,
      message: "Conversación archivada",
    });
  } catch (error: any) {
    console.error("Archive conversation error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

/**
 * Get unread message count (duplicate endpoint - same as first one)
 * GET /api/chat/unread-count
 */
router.get("/unread-count-duplicate", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user.id;

    const conversations = await Conversation.findAll({
      where: {
        participants: {
          [Op.contains]: [userId],
        },
        archived: false,
      },
    });

    let totalUnread = 0;
    conversations.forEach((conversation) => {
      const unreadCount = conversation.unreadCount as Record<string, number> | null;
      const count = unreadCount?.[userId.toString()] || 0;
      totalUnread += count;
    });

    res.json({
      success: true,
      data: {
        total: totalUnread,
      },
    });
  } catch (error: any) {
    console.error("Get unread count error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

/**
 * Find or create a conversation with job context
 * POST /api/chat/conversations/find-or-create
 * Used when client wants to message a freelancer about a specific job/proposal
 */
router.post(
  "/conversations/find-or-create",
  protect,
  [body("participantId").isUUID().withMessage("ID de participante inválido")],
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

      const userId = req.user.id;
      const { participantId, jobId, proposalId } = req.body;

      // Don't allow chatting with yourself
      if (userId === participantId) {
        res.status(400).json({
          success: false,
          message: "No puedes iniciar una conversación contigo mismo",
        });
        return;
      }

      // Check if participant exists
      const participant = await User.findByPk(participantId);
      if (!participant) {
        res.status(404).json({
          success: false,
          message: "Usuario no encontrado",
        });
        return;
      }

      // Check if job exists (if provided)
      let job = null;
      if (jobId) {
        job = await Job.findByPk(jobId);
        if (!job) {
          res.status(404).json({
            success: false,
            message: "Trabajo no encontrado",
          });
          return;
        }
      }

      // Try to find existing direct conversation between these users
      let conversation = await Conversation.findOne({
        where: {
          participants: {
            [Op.contains]: [userId, participantId],
          },
          type: "direct",
        },
      });

      if (!conversation) {
        // Create new conversation with job context
        conversation = await Conversation.create({
          participants: [userId, participantId],
          type: "direct",
          jobId: jobId || null,
          metadata: {
            createdFromProposal: proposalId || null,
            jobTitle: job?.title || null,
          },
        });
      } else if (jobId && !conversation.jobId) {
        // Update existing conversation with job context if not already set
        conversation.jobId = jobId;
        conversation.metadata = {
          ...conversation.metadata,
          createdFromProposal: proposalId || null,
          jobTitle: job?.title || null,
        };
        await conversation.save();
      }

      // Populate participant info
      const otherParticipantId = conversation.participants.find((p: string) => p !== userId);
      const otherUser = await User.findByPk(otherParticipantId, {
        attributes: ['id', 'name', 'avatar', 'rating'],
      });

      res.json({
        success: true,
        conversation: {
          ...conversation.toJSON(),
          otherUser,
          job: job ? {
            id: job.id,
            title: job.title,
            status: job.status,
          } : null,
        },
      });
    } catch (error: any) {
      console.error("Find or create conversation error:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

export default router;
