import express, { Request, Response } from "express";
import { avisarEnDoapp } from '../services/avisarPorTodosLados.js';
import { body, param, validationResult } from "express-validator";
import { Proposal } from "../models/sql/Proposal.model.js";
import { sePuedeVolverAPostular, POSTULACION_QUITADA_POR_PRESUPUESTO } from '../../shared/jobs/cambioDePresupuesto.js';
import { fueInvitada } from '../services/sugerencias.js';
import { Quote } from "../models/sql/Quote.model.js";
import { Job } from "../models/sql/Job.model.js";
import { Contract } from "../models/sql/Contract.model.js";
import { Conversation } from "../models/sql/Conversation.model.js";
import { ChatMessage } from "../models/sql/ChatMessage.model.js";
import { User } from "../models/sql/User.model.js";
import { Notification } from "../models/sql/Notification.model.js";
import { protect, requireKyc } from "../middleware/auth.js";
import { requirePostWorkRating, requireNotSuspended } from "../middleware/postWorkRating.js";

import type { AuthRequest } from "../types/index.js";
import emailService from "../services/email.js";
import { ATRIBUTOS_DE_PUNTUACION } from "../services/userRatings.js";
import { config } from "../config/env.js";
import { socketService } from "../index.js";
import { Op, Sequelize } from 'sequelize';
import { laHoraDeInicioYaPaso, MOTIVO_DE_POSTULACION_FUERA_DE_HORA } from '../../shared/contratos/inicioYFinDelContrato.js';
import cacheService from "../services/cacheService.js";
import { sequelize } from "../config/database.js";
import { logger } from "../services/logger.js";
import { settleQuote } from "../services/quotePayment.js";
import { intentarDevolverPresupuesto } from "../services/presupuestoDelTrabajo.js";
import { calculateCommission } from "../services/commissionService.js";
import { esContraoferta, lugaresDelTrabajo, precioDeUnLugar } from "../../shared/jobs/precioDelLugar.js";
import { POLITICAS } from "../../shared/constants/policies.js";
import { avisarContratoAlChatDelEquipo, sincronizarChatDelEquipo } from "../services/chatDelEquipo.js";
import { PROPUESTA_DESACTUALIZADA, MENSAJE_PROPUESTA_DESACTUALIZADA, contratar, ContratacionFrenada } from "../services/contratacion.js";
import { escaparHtml } from "../utils/escaparHtml.js";
import { avisarEnElChat } from '../services/avisosEnElChat.js';
import { avisos } from '../../shared/chat/avisosDelTrabajo.js';



/** La ronda que manda la tarjeta del chat (body.ronda). Sin ronda (pantallas que no son el chat, clientes viejos) se toma la vigente. */
function rondaPedida(req: AuthRequest): number | undefined {
  const r = (req.body ?? {}).ronda;
  if (r === undefined || r === null || r === '') return undefined;
  const n = Number(r);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/**
 * Cambia SOLO la tarjeta del chat de esa ronda, sumando a lo que ya decía (no borra contraoferta, ronda ni el resto). Las tarjetas anteriores a la
 * columna no tienen ronda: cuentan como ronda 1 y la vigente es la más reciente. Las de rondas terminadas conservan su estado (QA-006-05).
 */
export async function marcarTarjetasDeLaRonda(proposalId: string, ronda: number, cambios: Record<string, unknown>): Promise<void> {
  await sequelize.query(
    `UPDATE chat_messages SET metadata = COALESCE(metadata, '{}'::jsonb) || CAST(:cambios AS jsonb), updated_at = NOW()
      WHERE id = (
        SELECT id FROM chat_messages
         WHERE type = 'system' AND metadata->>'proposalId' = :proposalId AND metadata->>'action' = 'job_application'
           AND COALESCE(NULLIF(metadata->>'ronda', '')::int, 1) = :ronda
         ORDER BY created_at DESC LIMIT 1)`,
    { replacements: { cambios: JSON.stringify(cambios), proposalId, ronda } },
  );
}

const router = express.Router();

/**
 * Crear o actualizar chat grupal para trabajos con múltiples trabajadores
 */
async function createOrUpdateGroupChat(job: Job, workerIds: string[]): Promise<Conversation | null> {
  try {
    // Todos los participantes: cliente + trabajadores
    const allParticipants = [job.clientId, ...workerIds];

    // Buscar si ya existe un chat grupal para este trabajo
    let groupChat = job.groupChatId
      ? await Conversation.findByPk(job.groupChatId)
      : null;

    if (groupChat) {
      // Actualizar participantes del chat grupal existente
      groupChat.participants = allParticipants;
      await groupChat.save();
    } else {
      // Crear nuevo chat grupal
      groupChat = await Conversation.create({
        participants: allParticipants,
        jobId: job.id,
        type: 'contract' as any, // Tipo especial para chats grupales de trabajo
        lastMessage: `Chat grupal creado para el trabajo "${job.title}"`,
        lastMessageAt: new Date(),
      });

      // Guardar referencia al chat grupal en el trabajo
      job.groupChatId = groupChat.id;
      await job.save();

      // Crear mensaje del sistema informando sobre el chat grupal
      await ChatMessage.create({
        conversationId: groupChat.id,
        senderId: job.clientId,
        message: `📋 Chat grupal del trabajo: ${job.title}||Equipo de trabajo||Este chat incluye al cliente y a todos los trabajadores seleccionados para este trabajo.\n\n👥 Participantes: ${allParticipants.length}\n📍 Ubicación: ${job.location}\n📅 Inicio: ${new Date(job.startDate).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}`,
        type: 'system',
        metadata: {
          jobId: job.id,
          action: 'group_chat_created',
        },
      });
    }

    // Notificar a todos los participantes sobre el chat grupal
    for (const participantId of allParticipants) {
      const notification = await Notification.create({
        recipientId: participantId,
        type: 'group_chat',
        category: 'chat',
        title: 'Chat grupal disponible',
        message: `Se ha creado un chat grupal para el trabajo "${job.title}" con ${allParticipants.length} participantes.`,
        relatedModel: 'Conversation',
        relatedId: groupChat.id,
        actionText: 'Ir al chat',
        data: {
          jobId: job.id,
          conversationId: groupChat.id,
          participantCount: allParticipants.length,
        },
        read: false,
      });

      // Send real-time notification
      const { socketService } = await import('../index.js');
      // La notificación llega en vivo sola: la engancha el modelo (services/avisosPorCambios.ts).
    }

    return groupChat;
  } catch (error) {
    console.error('Error creating/updating group chat:', error);
    return null;
  }
}

/**
 * La cotización de cada propuesta, con su detalle (conceptos, impuestos, notas, condiciones de pago): quien se postula con una cotización la
 * manda como propuesta, y quien la recibe veía la propuesta pero NO lo que se cotizó. Una por propuesta (la última).
 */
const CAMPOS_DE_LA_COTIZACION = ['id', 'proposalId', 'quoteNumber', 'title', 'items', 'subtotal', 'taxRate', 'taxAmount', 'otherTaxes', 'total', 'notes', 'paymentTerms', 'validUntil', 'status'];
async function cotizacionesDeLasPropuestas(proposalIds: string[]): Promise<Record<string, any>> {
  if (proposalIds.length === 0) return {};
  const quotes = await Quote.findAll({ where: { proposalId: proposalIds }, attributes: CAMPOS_DE_LA_COTIZACION, order: [['createdAt', 'DESC']] });
  const porPropuesta: Record<string, any> = {};
  for (const q of quotes) if (!porPropuesta[(q as any).proposalId]) porPropuesta[(q as any).proposalId] = q.toJSON();
  return porPropuesta;
}

// @route   GET /api/proposals
// @desc    Obtener propuestas del usuario (enviadas o recibidas)
// @access  Private
router.get("/", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { status, type } = req.query;

    const whereClause: any = {};

    // type: 'sent' (propuestas enviadas) o 'received' (propuestas recibidas)
    if (type === "sent") {
      whereClause.freelancerId = req.user.id;
    } else if (type === "received") {
      whereClause.clientId = req.user.id;
    } else {
      // Por defecto, mostrar todas las propuestas relacionadas con el usuario
      whereClause[Op.or] = [
        { freelancerId: req.user.id },
        { clientId: req.user.id }
      ];
    }

    if (status) {
      whereClause.status = status;
    }

    const proposals = await Proposal.findAll({
      where: whereClause,
      include: [
        {
          model: Job,
          as: 'job',
          attributes: ['id', 'title', 'description', 'summary', 'price', 'location', 'category', 'status', 'startDate', 'endDate', 'images']
        },
        {
          model: User,
          as: 'freelancer',
          attributes: ['name', 'avatar', 'rating', 'reviewsCount', 'completedJobs']
        },
        {
          model: User,
          as: 'client',
          attributes: ['name', 'avatar']
        }
      ],
      order: [['createdAt', 'DESC']]
    });

    const cotizaciones = await cotizacionesDeLasPropuestas(proposals.map((p) => p.id));
    const conCotizacion = proposals.map((p) => ({ ...p.toJSON(), quote: cotizaciones[p.id] || null }));

    res.json({
      success: true,
      count: proposals.length,
      proposals: conCotizacion,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   GET /api/proposals/check/:jobId
// @desc    Verificar si el usuario ya aplicó a un trabajo
// @access  Private
router.get("/check/:jobId",
  protect,
  [param("jobId").isUUID().withMessage("ID de trabajo inválido")],
  async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({
        success: false,
        message: "ID de trabajo inválido",
        errors: errors.array(),
      });
      return;
    }

    const proposal = await Proposal.findOne({
      where: {
        jobId: req.params.jobId,
        freelancerId: req.user.id,
      },
    });

    res.json({
      success: true,
      // Una postulación rechazada o retirada no cuenta: el trabajador puede volver a postularse.
      hasApplied: !!proposal && ['pending', 'approved'].includes(String(proposal.status)),
      proposalId: proposal?.id || null,
      proposalStatus: proposal?.status || null,
      // Su postulación se quitó porque cambió el presupuesto: la pantalla se lo dice y le ofrece postularse de nuevo.
      quitadaPorPresupuesto: !!proposal && String(proposal.status) === 'cancelled' && proposal.cancellationReason === POSTULACION_QUITADA_POR_PRESUPUESTO,
      // Quien publicó el trabajo la invitó a postularse (la pantalla se lo dice y le ofrece hacerlo).
      invitada: await fueInvitada(String(req.params.jobId), String(req.user.id)),
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   GET /api/proposals/job/:jobId
// @desc    Obtener propuestas de un trabajo específico
// @access  Private
router.get("/job/:jobId",
  protect,
  [param("jobId").isUUID().withMessage("ID de trabajo inválido")],
  async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({
        success: false,
        message: "ID de trabajo inválido",
        errors: errors.array(),
      });
      return;
    }

    const job = await Job.findByPk(req.params.jobId);

    if (!job) {
      res.status(404).json({
        success: false,
        message: "Trabajo no encontrado",
      });
      return;
    }

    // Verificar que el usuario sea el dueño del trabajo
    if (job.clientId !== req.user.id) {
      res.status(403).json({
        success: false,
        message: "No tienes permiso para ver las propuestas de este trabajo",
      });
      return;
    }

    const cacheKey = `proposals:job:${req.params.jobId}`;
    const cached = cacheService.get(cacheKey);
    if (cached) {
      res.json({ success: true, count: (cached as any[]).length, proposals: cached });
      return;
    }

    const proposals = await Proposal.findAll({
      where: { jobId: req.params.jobId },
      include: [
        {
          model: User,
          as: 'freelancer',
          attributes: ['id', 'name', 'avatar', 'rating', 'reviewsCount', 'completedJobs',
            'profession', 'licenseNumber', 'licenseCategory', 'licenseCertNumber', 'licenseVerified',
            // La marca de cancelaciones va donde el cliente elige (T&C 9.4).
            'cancellationMarkUntil']
        }
      ],
      order: [['createdAt', 'DESC']]
    });

    // Attach quote data for each proposal (workers who applied via quote)
    const proposalIds = proposals.map(p => p.id);
    const quoteByProposalId = await cotizacionesDeLasPropuestas(proposalIds);

    const proposalsWithQuote = proposals.map(p => ({
      ...p.toJSON(),
      quote: quoteByProposalId[p.id] || null,
    }));

    cacheService.set(cacheKey, proposalsWithQuote, 30); // 30s cache

    res.json({
      success: true,
      count: proposals.length,
      proposals: proposalsWithQuote,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   GET /api/proposals/:id
// @desc    Obtener propuesta por ID
// @access  Private
router.get("/:id",
  protect,
  [param("id").isUUID().withMessage("ID de propuesta inválido")],
  async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({
        success: false,
        message: "ID de propuesta inválido",
        errors: errors.array(),
      });
      return;
    }

    const proposal = await Proposal.findByPk(req.params.id, {
      include: [
        {
          model: Job,
          as: 'job'
        },
        {
          model: User,
          as: 'freelancer',
          // Sin email: la otra parte no recibe datos de contacto antes de
          // contratar (es la misma regla que el filtro del chat). La marca de
          // cancelaciones si, porque es lo que el cliente necesita para elegir.
          attributes: ['id', 'name', 'avatar', 'rating', 'reviewsCount', ...ATRIBUTOS_DE_PUNTUACION, 'completedJobs', 'cancellationMarkUntil']
        },
        {
          model: User,
          as: 'client',
          attributes: ['id', 'name', 'avatar']
        }
      ]
    });

    if (!proposal) {
      res.status(404).json({
        success: false,
        message: "Propuesta no encontrada",
      });
      return;
    }

    // Verificar que el usuario sea parte de la propuesta
    const isFreelancer = proposal.freelancerId === req.user.id;
    const isClient = proposal.clientId === req.user.id;

    if (!isFreelancer && !isClient) {
      res.status(403).json({
        success: false,
        message: "No tienes permiso para ver esta propuesta",
      });
      return;
    }

    const transformedProposal = proposal.toJSON() as any;
    transformedProposal.quote = (await cotizacionesDeLasPropuestas([proposal.id]))[proposal.id] || null;

    res.json({
      success: true,
      proposal: transformedProposal,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   POST /api/proposals
// @desc    Enviar propuesta a un trabajo
// @access  Private
router.post(
  "/",
  protect,
  requireKyc,
  requirePostWorkRating, // No se puede postular con una puntuación pendiente
  requireNotSuspended,   // Ni suspendido por cancelar trabajos aceptados
  [
    body("job").notEmpty().withMessage("El trabajo es requerido"),
    body("coverLetter")
      .notEmpty()
      .withMessage("La carta de presentación es requerida")
      .isLength({ max: 1000 })
      .withMessage("La carta no puede exceder 1000 caracteres"),
    body("proposedPrice")
      .isNumeric()
      .withMessage("El precio debe ser un número")
      .custom((value) => value >= 0)
      .withMessage("El precio no puede ser negativo"),
    body("estimatedDuration")
      .isInt({ min: 1 })
      .withMessage("La duración debe ser al menos 1 día"),
  ],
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

      const { job: jobId, coverLetter, proposedPrice, estimatedDuration } = req.body;

      logger.proposal('CREATE_START', 'Starting proposal creation', {
        jobId,
        freelancerId: req.user.id,
        data: { proposedPrice, estimatedDuration }
      });

      // Verificar que el trabajo existe y está abierto
      const job = await Job.findByPk(jobId);
      if (!job) {
        res.status(404).json({
          success: false,
          message: "Trabajo no encontrado",
        });
        return;
      }

      if (job.status !== "open") {
        res.status(400).json({
          success: false,
          message: "Este trabajo ya no está abierto para propuestas",
        });
        return;
      }

      // Verificar que el usuario no sea el dueño del trabajo
      if (job.clientId === req.user.id) {
        res.status(400).json({
          success: false,
          message: "No puedes enviar una propuesta a tu propio trabajo",
        });
        return;
      }

      if ((Array.isArray(job.selectedWorkers) ? job.selectedWorkers.length : 0) >= (Number(job.maxWorkers) || 1)) {
        res.status(409).json({ success: false, code: "SIN_LUGAR", message: "Este trabajo ya completó sus lugares: no recibe más postulaciones." });
        return;
      }

      // Con la hora de inicio ya pasada no se puede contratar (services/contratacion.ts), así que tampoco se recibe una postulación: el
      // trabajo aceptaba propuestas pasada su hora de fin y se cancelaba solo minutos después (informe UX 2026-12-05, hallazgo 17).
      if (laHoraDeInicioYaPaso(job.startDate)) {
        res.status(409).json({ success: false, code: "HORA_DE_INICIO_PASADA", message: MOTIVO_DE_POSTULACION_FUERA_DE_HORA });
        return;
      }

      // Una postulación sin importe nunca puede contratarse (la aprobación pide más de cero): se frena al crearla. A cotizar no hay precio publicado
      // al que postularse, así que la postulación ES el importe que cotiza esa persona (informe QA 006, QA-006-04).
      if (!(Number(proposedPrice) > 0)) {
        res.status(400).json({
          success: false,
          code: (job as any).pricingMode === 'quote' ? 'COTIZACION_SIN_IMPORTE' : 'PRECIO_INVALIDO',
          message: (job as any).pricingMode === 'quote'
            ? 'Este trabajo es a cotizar: indicá el importe que cotizás (mayor a cero).'
            : 'El precio propuesto tiene que ser mayor a cero.',
        });
        return;
      }

      // Verificar que no haya enviado una propuesta previamente
      const existingProposal = await Proposal.findOne({
        where: {
          jobId: jobId,
          freelancerId: req.user.id,
        }
      });

      if (existingProposal && !sePuedeVolverAPostular(existingProposal)) {
        res.status(400).json({
          success: false,
          message: "Ya has enviado una propuesta para este trabajo",
        });
        return;
      }

      // Detectar si es contraoferta (precio diferente al publicado PARA ESE LUGAR: en un trabajo de 2 lugares de $10.000, pedir $5.000 es el precio publicado, no una contraoferta).
      const lugares = lugaresDelTrabajo(job);
      const precioDelLugar = precioDeUnLugar(job);
      // A cotizar no hay precio publicado: lo que manda cada persona es su cotización, no una contraoferta (antes «Precio original: $0»). QA-006-04.
      const isCounterOffer = (job as any).pricingMode === 'quote' ? false : esContraoferta(job, proposedPrice);

      // Respetar la configuración del dueño: si el trabajo no permite contraofertas,
      // la propuesta debe coincidir con el precio publicado.
      if (isCounterOffer && (job as any).allowCounterOffers === false) {
        res.status(400).json({
          success: false,
          message: "Este trabajo no permite contraofertas. Debés postularte al precio publicado.",
        });
        return;
      }

      // Crear propuesta (si la anterior fue rechazada o retirada, se reabre con los datos nuevos: hay una sola por trabajo y trabajador)
      const datosDeLaPropuesta = {
        coverLetter,
        proposedPrice,
        estimatedDuration,
        isCounterOffer,
        originalJobPrice: precioDelLugar,
      };
      const proposal = existingProposal
        ? await existingProposal.update({ ...datosDeLaPropuesta, status: 'pending', round: (Number((existingProposal as any).round) || 1) + 1, cancellationReason: null, rejectionReason: null, withdrawnReason: null } as any)
        : await Proposal.create({
            jobId: jobId,
            freelancerId: req.user.id,
            clientId: job.clientId,
            ...datosDeLaPropuesta,
          });

      const populatedProposal = await Proposal.findByPk(proposal.id, {
        include: [
          {
            model: Job,
            as: 'job',
            attributes: ['title', 'summary', 'price', 'location']
          },
          {
            model: User,
            as: 'freelancer',
            attributes: ['name', 'avatar', 'rating', 'reviewsCount']
          },
          {
            model: User,
            as: 'client',
            attributes: ['name', 'avatar']
          }
        ]
      });

      // Crear o encontrar conversación
      let conversation = await Conversation.findOne({
        where: {
          participants: {
            [Op.contains]: [req.user.id, job.clientId]
          },
          jobId: job.id,
          type: "direct",
        }
      });

      if (!conversation) {
        conversation = await Conversation.create({
          participants: [req.user.id, job.clientId],
          jobId: job.id,
          type: "direct",
        });
      }

      // Crear mensaje del sistema
      const avisoDeLugares = lugares > 1 ? `\n**Trabajo de ${lugares} trabajadores:** el total de $${Number(job.price).toLocaleString("es-AR")} ARS se reparte entre ellos` : '';
      const messageText = isCounterOffer
        ? `${req.user.name} envió una contraoferta||${job.title}||**Contraoferta:** $${Number(proposedPrice).toLocaleString("es-AR")} ARS (Precio original: $${precioDelLugar.toLocaleString("es-AR")} ARS)\n**Ubicación:** ${job.location}\n**Duración estimada:** ${estimatedDuration} días${avisoDeLugares}\n\n**Mensaje:**\n${coverLetter}`
        : `${req.user.name} aplicó al trabajo||${job.title}||**Precio propuesto:** $${Number(proposedPrice).toLocaleString("es-AR")} ARS\n**Ubicación:** ${job.location}\n**Duración estimada:** ${estimatedDuration} días\n**Fecha de inicio:** ${new Date(job.startDate).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "numeric", month: "long", year: "numeric" })}${avisoDeLugares}`;

      const applicationMessage = await ChatMessage.create({
        conversationId: conversation.id,
        senderId: req.user.id,
        message: messageText,
        type: "system",
        metadata: {
          jobId: job.id,
          proposalId: proposal.id,
          proposalStatus: 'pending',
          action: "job_application",
          isCounterOffer,
          ronda: Number((proposal as any).round) || 1,
        },
      });

      // Reload and emit system message with sender data
      await applicationMessage.reload({
        include: [{
          model: User,
          as: 'sender',
          attributes: ['id', 'name', 'avatar'],
        }],
      });

      // Debug: Log what's being emitted
      const messageToEmit = applicationMessage.toJSON();
      console.log('📤 Emitting proposal message via socket:', {
        id: messageToEmit.id,
        type: messageToEmit.type,
        hasMessage: !!messageToEmit.message,
        messagePreview: messageToEmit.message?.substring(0, 50),
        metadata: messageToEmit.metadata,
        isCounterOffer: messageToEmit.metadata?.isCounterOffer,
      });

      socketService.getIO().to(`conversation:${conversation.id}`).emit('message:new', messageToEmit);

      // Actualizar conversación
      conversation.lastMessage = isCounterOffer ? "Nueva contraoferta recibida" : "Nueva aplicación recibida";
      conversation.lastMessageAt = new Date();

      // Increment unread count for the client (job owner)
      if (!conversation.unreadCount) {
        conversation.unreadCount = {};
      }
      const clientIdStr = job.clientId.toString();
      conversation.unreadCount[clientIdStr] = (conversation.unreadCount[clientIdStr] || 0) + 1;
      conversation.changed('unreadCount', true);

      await conversation.save();

      // Notify client about unread message update
      // Get total unread count for the client
      const clientConversations = await Conversation.findAll({
        where: {
          participants: { [Op.contains]: [clientIdStr] },
          archived: false,
        },
        attributes: ['id', 'unreadCount']
      });
      let totalUnread = 0;
      let unreadConversations = 0;
      clientConversations.forEach((conv) => {
        const unreadMap = conv.unreadCount as Record<string, number> | null;
        const count = unreadMap?.[clientIdStr] || 0;
        totalUnread += count;
        if (count > 0) unreadConversations++;
      });
      socketService.notifyUnreadMessagesUpdate(clientIdStr, totalUnread, unreadConversations);

      // Send real-time notifications via Socket.io
      socketService.notifyProposalUpdate(
        proposal.id,
        req.user.id,
        job.clientId,
        {
          action: 'created',
          proposal: populatedProposal,
          isCounterOffer
        }
      );

      // Notify admin panel and job owner of new proposal
      socketService.notifyNewProposal(populatedProposal?.toJSON(), job.clientId);

      // Notify dashboard refresh for both parties
      socketService.notifyDashboardRefresh(req.user.id);
      socketService.notifyDashboardRefresh(job.clientId);

      // Create persistent notification for job owner
      const freelancerUser = await User.findByPk(req.user.id, {
        attributes: ['name', 'avatar']
      });

      // La primera respuesta es un momento: quien publicó la está esperando.
      const esLaPrimera = (await Proposal.count({ where: { jobId: job.id } })) === 1;
      const notificationTitle = isCounterOffer
        ? 'Nueva contraoferta recibida'
        : esLaPrimera ? 'Llegó tu primera postulación' : 'Nueva postulación recibida';
      const notificationMessage = isCounterOffer
        ? `${freelancerUser?.name || 'Un trabajador'} envió una contraoferta de $${proposedPrice.toLocaleString('es-AR')} ARS para "${job.title}"`
        : `${freelancerUser?.name || 'Un trabajador'} se postuló para "${job.title}" por $${proposedPrice.toLocaleString('es-AR')} ARS`;

      try {
        logger.proposal('CREATE_NOTIFICATION', 'Creating proposal notification for client', {
          proposalId: proposal.id,
          jobId: job.id,
          freelancerId: req.user.id,
          clientId: job.clientId,
          data: { isCounterOffer, proposedPrice }
        });

        const notification = await Notification.create({
          recipientId: job.clientId,
          type: isCounterOffer ? 'counter_offer' : 'new_proposal',
          category: 'proposal',
          title: notificationTitle,
          message: notificationMessage,
          relatedModel: 'Proposal',
          relatedId: proposal.id,
          actionText: 'Ver postulación',
          data: {
            jobId: job.id,
            jobTitle: job.title,
            proposalId: proposal.id,
            freelancerId: req.user.id,
            freelancerName: freelancerUser?.name,
            freelancerAvatar: freelancerUser?.avatar,
            proposedPrice,
            isCounterOffer,
          },
          read: false,
        });

        logger.notification('CREATED', 'Proposal notification created successfully', {
          notificationId: notification.id,
          recipientId: job.clientId,
          type: isCounterOffer ? 'counter_offer' : 'new_proposal',
          category: 'proposal'
        });

        // Send real-time notification to job owner
        // La notificación llega en vivo sola: la engancha el modelo (services/avisosPorCambios.ts).
      } catch (notifError: any) {
        // Use silentError to always capture this, even in production
        logger.silentError('proposals', 'Failed to create proposal notification', notifError, {
          proposalId: proposal.id,
          jobId: job.id,
          clientId: job.clientId,
          freelancerId: req.user.id
        });
        // Don't fail the whole request if notification fails
      }

      res.status(201).json({
        success: true,
        proposal: populatedProposal,
        conversationId: conversation.id,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   PUT /api/proposals/:id/approve
// @desc    Aprobar propuesta (por el cliente) - soporta múltiples trabajadores con asignación de pago personalizada
// @access  Private
/**
 * Aprueba una cotizacion y genera el contrato.
 *
 * Vive como funcion con nombre y no inline en la ruta porque tiene dos puntos
 * de entrada: el cliente que aprueba, y el webhook de la pasarela cuando se
 * acredita el pago de una cotizacion. Duplicar esta logica en el webhook seria
 * la peor decision posible -- es donde se crea el contrato y se reparte la
 * plata, y dos copias divergen sin que nadie se entere.
 *
 * El cuerpo es exactamente el que estaba en la ruta, sin cambios.
 */
export const approveProposalHandler = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({
        success: false,
        message: "ID de propuesta inválido",
        errors: errors.array(),
      });
      return;
    }

    // Extract optional allocated amount from request body
    const { allocatedAmount } = req.body ?? {};

    const proposal = await Proposal.findByPk(req.params.id, {
      include: [
        {
          model: Job,
          as: 'job'
        },
        {
          model: User,
          as: 'freelancer',
          attributes: ['id', 'name', 'email']
        }
      ]
    });

    if (!proposal) {
      res.status(404).json({
        success: false,
        message: "Propuesta no encontrada",
      });
      return;
    }

    // Verificar que el usuario sea el cliente
    if (proposal.clientId !== req.user.id) {
      res.status(403).json({
        success: false,
        message: "Solo el cliente puede aprobar esta propuesta",
      });
      return;
    }

    const ronda = rondaPedida(req);
    if (ronda !== undefined && ronda !== (Number((proposal as any).round) || 1)) {
      res.status(409).json({ success: false, code: PROPUESTA_DESACTUALIZADA, message: MENSAJE_PROPUESTA_DESACTUALIZADA });
      return;
    }

    if (proposal.status === "approved") {
      // Idempotent: find existing contract and return success
      const existingContract = await Contract.findOne({
        where: { jobId: proposal.jobId, doerId: proposal.freelancerId },
        order: [['createdAt', 'DESC']],
      });
      res.json({
        success: true,
        message: "Este trabajador ya fue aprobado",
        contractId: existingContract?.id || null,
        proposal,
      });
      return;
    }

    if (proposal.status !== "pending") {
      res.status(400).json({
        success: false,
        message: `Esta propuesta no puede ser aprobada porque su estado es "${proposal.status}" (debe ser "pending")`,
      });
      return;
    }

    // Obtener el trabajo para verificar maxWorkers
    const job = await Job.findByPk(proposal.jobId, {
      include: [
        {
          model: User,
          as: 'client',
          attributes: ['id', 'name', 'email']
        }
      ]
    });

    if (!job) {
      res.status(404).json({
        success: false,
        message: "Trabajo no encontrado",
      });
      return;
    }

    // Solo se elige trabajador en un trabajo ABIERTO. Uno que ya empezó, terminó, se pausó o se canceló no suma gente: el dueño decide si hace falta
    // completar el equipo para empezar (o empieza con los elegidos), y a partir de ahí ya no se elige a nadie más.
    if (job.status !== 'open') {
      const motivo: Record<string, string> = {
        in_progress: 'Este trabajo ya empezó: no se pueden sumar más trabajadores.',
        completed: 'Este trabajo ya terminó: no se puede elegir a nadie más.',
        cancelled: 'Este trabajo fue cancelado.',
        paused: 'Este trabajo está pausado: volvé a publicarlo para elegir trabajadores.',
      };
      res.status(409).json({ success: false, code: 'TRABAJO_NO_ABIERTO', message: motivo[String(job.status)] || 'Este trabajo no está abierto: no se puede elegir trabajadores.' });
      return;
    }

    const maxWorkers = job.maxWorkers || 1;
    const currentWorkers = job.selectedWorkers || [];
    const currentWorkerCount = currentWorkers.length;

    // Verificar si ya se alcanzó el máximo de trabajadores
    if (currentWorkerCount >= maxWorkers) {
      res.status(400).json({
        success: false,
        message: `Este trabajo ya tiene el máximo de ${maxWorkers} trabajador${maxWorkers > 1 ? 'es' : ''} seleccionado${maxWorkers > 1 ? 's' : ''}`,
      });
      return;
    }

    // Verificar si este trabajador ya fue seleccionado
    if (currentWorkers.includes(proposal.freelancerId)) {
      res.status(400).json({
        success: false,
        message: "Este trabajador ya fue seleccionado para este trabajo",
      });
      return;
    }

    // Un trabajador, un contrato por trabajo: si ya tiene uno vigente (por ejemplo lo creó la cotización pagada) no se crea otro. Un segundo contrato para la misma persona
    // duplicaría lo que respalda el presupuesto y pediría pagar de nuevo.
    const contratoVigente = await Contract.findOne({
      where: { jobId: proposal.jobId, doerId: proposal.freelancerId, status: { [Op.notIn]: ['cancelled', 'rejected'] } } as any,
      attributes: ['id'],
    });
    if (contratoVigente) {
      res.status(409).json({
        success: false,
        code: 'CONTRATO_YA_EXISTE',
        message: 'Este trabajador ya tiene un contrato vigente en este trabajo: no se crea otro.',
        contractId: (contratoVigente as any).id,
      });
      return;
    }

    // ============================================
    // LIQUIDACIÓN DE LA COTIZACIÓN
    // ============================================
    // El precio publicado es indicativo. Recién acá se sabe el precio real, y
    // hay que emparejar lo que el cliente pagó con lo que se acordó.
    //
    // Esta verificación va ANTES de cualquier mutación a propósito: si falta
    // plata, la aprobación no puede quedar a medias con el trabajador ya
    // agregado a selectedWorkers y sin contrato.
    const cotizado = Number((proposal as any).proposedPrice) || Number(job.price) || 0;

    // No hay monto minimo de trabajo. La comision minima la aplica
    // calculateCommission; que el trabajo la valga es decision del cliente.
    if (!(cotizado > 0)) {
      res.status(400).json({ success: false, message: 'La cotización debe ser mayor a cero.' });
      return;
    }

    const liquidacion = await settleQuote(job, cotizado);

    if (!liquidacion.listoParaContratar) {
      res.status(402).json({
        success: false,
        message:
          liquidacion.yaPagado > 0
            ? `La cotización supera lo que pagaste. Falta abonar $${liquidacion.aPagar.toLocaleString('es-AR')} más comisión para poder contratar.`
            : `Para contratar hay que abonar $${liquidacion.aPagar.toLocaleString('es-AR')} más comisión.`,
        requierePago: true,
        liquidacion,
      });
      return;
    }

    // Si cotizó por menos de lo pagado, la diferencia va al saldo del cliente (no a la tarjeta: un reembolso parcial cuesta una operación en la
    // pasarela y puede fallar según el medio de pago; el saldo es inmediato y el cliente lo retira cuando quiera). Pero se acredita AL FINAL,
    // con el contrato ya guardado y solo si el equipo quedó cerrado: ver services/presupuestoDelTrabajo.ts. Acreditar acá, antes de crear nada,
    // dejaba el crédito hecho aunque la aprobación fallara después, y devolvía el presupuesto de los lugares que todavía se podían cubrir.

    // Nada se modifica hasta contratar: el guardado es uno solo, al final (services/contratacion.ts).

    // ============================================
    // WORKER PAYMENT ALLOCATION LOGIC
    // ============================================
    const jobPrice = typeof job.price === 'string' ? parseFloat(job.price) : Number(job.price);

    // Calculate worker's allocated amount
    let workerAllocation: number;

    if (allocatedAmount !== undefined && allocatedAmount !== null) {
      // Client specified a custom amount for this worker
      workerAllocation = parseFloat(allocatedAmount);

      // Validate allocation doesn't exceed remaining budget
      const currentAllocatedTotal = (job.workerAllocations || []).reduce((sum, a) => sum + (Number(a.allocatedAmount) || 0), 0);
      const remainingBudget = jobPrice - currentAllocatedTotal;

      if (workerAllocation > remainingBudget) {
        res.status(400).json({
          success: false,
          message: `El monto asignado ($${workerAllocation.toLocaleString()}) excede el presupuesto restante ($${remainingBudget.toLocaleString()})`,
        });
        return;
      }
    } else {
      // Default: use proposed price; fallback to job price if worker applied without specifying amount
      workerAllocation = Number(proposal.proposedPrice) > 0 ? Number(proposal.proposedPrice) : jobPrice;
    }

    // Validar monto mínimo ANTES de modificar el job
    const MINIMUM_CONTRACT_AMOUNT = 1;
    if (workerAllocation < MINIMUM_CONTRACT_AMOUNT) {
      res.status(400).json({
        success: false,
        message: `El monto mínimo del contrato es de $${MINIMUM_CONTRACT_AMOUNT.toLocaleString()} ARS. El presupuesto del trabajo es $${jobPrice.toLocaleString()} ARS`,
      });
      return;
    }

    // La tarea del lugar que ocupa, si la publicación las separa.
    const lugarQueOcupa = currentWorkers.length + 1;
    const vacancySlot = (job as any).vacancyTaskAssignments?.find(
      (v: any) => !currentWorkers.includes(v.taskName) && v.slot === lugarQueOcupa
    ) || (job as any).vacancyTaskAssignments?.[lugarQueOcupa - 1];
    const assignedTaskName: string | undefined = vacancySlot?.taskName || undefined;

    // La comisión sale del embudo único (calculateCommission): 0 durante la beta y la vigente después. Antes era un 10%
    // fijo acá: en la beta el contrato salía con comisión y el cliente pagaba de más (la beta es sin comisión).
    const commission = (await calculateCommission(String(proposal.clientId), workerAllocation)).commission;

    // Use job dates or calculate from estimatedDuration
    const startDate = job.startDate ? new Date(job.startDate) : new Date();
    const endDate = job.endDate
      ? new Date(job.endDate)
      : new Date(startDate.getTime() + (proposal.estimatedDuration || 7) * 24 * 60 * 60 * 1000);

    // Postulación, trabajo y contrato se guardan juntos o no se guarda nada. Si la hora de inicio ya llegó, el contrato empieza en el momento.
    const contratacion = await contratar({
      jobId: String(job.id),
      porQuien: 'cliente',
      elecciones: [{
        proposalId: String(proposal.id),
        monto: workerAllocation,
        comision: Number(commission),
        inicio: startDate,
        fin: endDate,
        tarea: assignedTaskName,
        ronda,
        datosDelContrato: {
          pairingCode: Math.floor(100000 + Math.random() * 900000).toString(),
          pairingGeneratedAt: new Date(),
          pairingExpiry: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      }],
    });
    const contract = contratacion.contratos[0];
    await proposal.reload();
    await job.reload();

    // Crear o actualizar chat grupal si hay múltiples trabajadores (recién con la contratación hecha).
    const updatedWorkers = (job.selectedWorkers || []) as string[];
    if (updatedWorkers.length > 1 || maxWorkers > 1) {
      await createOrUpdateGroupChat(job, updatedWorkers);
    }

    // Lo que sobra del presupuesto pagado vuelve al saldo del cliente, si el equipo quedó cerrado (completo). Es un asiento del libro: NUNCA un pedido
    // de retiro; sacarlo al banco lo pide el cliente. Si falla, se avisa a administración y el barrido lo reintenta (el contrato ya está hecho).
    const devolucion = await intentarDevolverPresupuesto(String(job.id));
    const saldoAFavor = devolucion.devuelto;
    const avisoDelSaldo = devolucion.aviso;

    // Update the chat message metadata to reflect approved status
    try {
      await marcarTarjetasDeLaRonda(String(proposal.id), Number((proposal as any).round) || 1, { proposalStatus: 'approved', contractId: String(contract.id) });
    } catch (chatUpdateError) {
      console.error('⚠️ Error updating chat message (non-critical):', chatUpdateError);
      // Continue - this is not critical for the approval process
    }

    // Send real-time notifications via Socket.io
    socketService.notifyProposalUpdate(
      proposal.id,
      proposal.freelancerId,
      req.user.id,
      {
        action: 'approved',
        proposal,
        proposalStatus: 'approved',
      }
    );

    // Notify dashboard refresh for both parties
    socketService.notifyDashboardRefresh(proposal.freelancerId);
    socketService.notifyDashboardRefresh(req.user.id);

    // La contratación también queda en el chat del trabajo (además de la notificación de abajo).
    await avisarEnElChat({ ...avisos.elegido((contract as any).price ?? proposal.proposedPrice, String(contract.id)), jobId: String(proposal.jobId), deId: String(req.user.id), paraId: String(proposal.freelancerId) });

    // Create persistent notification for the freelancer
    const notification = await Notification.create({
      recipientId: proposal.freelancerId,
      type: "success",
      category: "contract",
      title: "¡Has sido seleccionado!",
      message: `Felicitaciones! Fuiste elegido para el trabajo "${job?.title}". Revisa los detalles del contrato. Recordá: cuando termines tocá «Completé el trabajo»; si no lo hacés, se confirma solo ${POLITICAS.AUTO_CONFIRMACION_HORAS} horas después de la hora de fin, salvo que quien contrató se oponga.`,
      relatedModel: 'Contract',
      relatedId: contract.id,
      actionText: 'Ver contrato',
      data: {
        jobId: proposal.jobId,
        proposalId: proposal.id,
        contractId: contract.id,
      },
      read: false,
    });

    // Send real-time notification
    // La notificación llega en vivo sola: la engancha el modelo (services/avisosPorCambios.ts).
    // Y por correo, para quien no tiene DOAPP abierto. No frena la aceptación.
    const correoDelElegido = (proposal as any).freelancer?.email;
    if (correoDelElegido) {
      void Promise.resolve(emailService.sendEmail({
        to: correoDelElegido,
        subject: `¡Te eligieron! - ${job.title}`,
        html: `<h2>¡Te eligieron para un trabajo!</h2><p>Quien publicó «${escaparHtml(job.title)}» aceptó tu postulación.</p><p><a href="${process.env.CLIENT_URL}/contracts/${contract.id}">Ver el contrato</a></p>`,
      })).catch((e: unknown) => console.error('No se pudo mandar el correo de aceptación:', (e as Error)?.message));
    }

    // Al cliente se le avisó que quedó plata a su favor (la notificación la crea services/presupuestoDelTrabajo.ts): acá solo llega en vivo.
    // La notificación llega en vivo sola: la engancha el modelo (services/avisosPorCambios.ts).

    // Notify admin panel of new contract
    const populatedContract = await Contract.findByPk(contract.id, {
      include: [
        { model: User, as: 'client', attributes: ['id', 'name', 'email'] },
        { model: User, as: 'doer', attributes: ['id', 'name', 'email'] },
        { model: Job, as: 'job', attributes: ['id', 'title'] }
      ]
    });
    socketService.notifyNewContract(populatedContract?.toJSON());

    // Invalidate job and proposals cache
    cacheService.delPattern(`jobs:*`);
    cacheService.delPattern(`job:${job.id}*`);
    cacheService.del(`proposals:job:${job.id}`);

    // Emit job update event with updated job data for real-time UI refresh
    const updatedJob = await Job.findByPk(job.id, {
      include: [
        { model: User, as: 'client', attributes: ['id', 'name', 'avatar', 'rating'] },
        { model: User, as: 'doer', attributes: ['id', 'name', 'avatar', 'rating'], required: false }
      ]
    });

    // Chat del equipo: se anota quién fue elegido y los integrantes siguen a los elegidos (pedido del dueño, 2026-11-22).
    if ((updatedJob?.maxWorkers || 1) > 1) {
      await avisarContratoAlChatDelEquipo(String(contract.id), (n) => `👤 ${n} fue elegido (${(updatedJob?.selectedWorkers || []).length} de ${updatedJob?.maxWorkers}).`, 'trabajador_elegido');
      await sincronizarChatDelEquipo(String(job.id));
    }

    // Notify job update to refresh the job detail page
    socketService.notifyJobUpdate(job.id, req.user.id, {
      action: 'worker_selected',
      job: updatedJob?.toJSON(),
      selectedWorkers: updatedJob?.selectedWorkers,
      maxWorkers: updatedJob?.maxWorkers,
    });

    // Also emit jobs:refresh for the list views
    (socketService as any).io?.emit("jobs:refresh", {
      action: "worker_selected",
      jobId: job.id,
      job: updatedJob?.toJSON()
    });

    res.json({
      success: true,
      proposal,
      contractId: contract.id,
      saldoAFavor,
      // Si el sobrante todavía no es del cliente (Mercado Pago no liberó el pago original), queda a favor PENDIENTE hasta esa fecha.
      saldoAFavorPendiente: devolucion.pendiente === true,
      saldoAFavorDesde: devolucion.disponibleDesde ?? null,
      message: avisoDelSaldo ? `Propuesta aprobada y contrato creado. ${avisoDelSaldo}` : "Propuesta aprobada y contrato creado",
    });
  } catch (error: any) {
    if (error instanceof ContratacionFrenada) {
      res.status(error.status).json({ success: false, code: error.code, message: error.message, ...error.datos });
      return;
    }
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
};

router.put("/:id/approve",
  protect,
  [param("id").isUUID().withMessage("ID de propuesta inválido")],
  approveProposalHandler,
);

// @route   PUT /api/proposals/:id/reject
// @desc    Rechazar propuesta (por el cliente)
// @access  Private
router.put(
  "/:id/reject",
  protect,
  [
    param("id").isUUID().withMessage("ID de propuesta inválido"),
    body("rejectionReason").optional().isLength({ max: 500 })
  ],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({
          success: false,
          message: "ID de propuesta inválido",
          errors: errors.array(),
        });
        return;
      }

      const { rejectionReason } = req.body ?? {};

      const proposal = await Proposal.findByPk(req.params.id);

      if (!proposal) {
        res.status(404).json({
          success: false,
          message: "Propuesta no encontrada",
        });
        return;
      }

      // Verificar que el usuario sea el cliente
      if (proposal.clientId !== req.user.id) {
        res.status(403).json({
          success: false,
          message: "Solo el cliente puede rechazar esta propuesta",
        });
        return;
      }

      const ronda = rondaPedida(req);
      const rondaVigente = Number((proposal as any).round) || 1;
      if (ronda !== undefined && ronda !== rondaVigente) {
        res.status(409).json({ success: false, code: PROPUESTA_DESACTUALIZADA, message: MENSAJE_PROPUESTA_DESACTUALIZADA });
        return;
      }

      if (proposal.status !== "pending") {
        res.status(400).json({
          success: false,
          message: "Esta propuesta no puede ser rechazada",
        });
        return;
      }

      // Se cambia con la condición en el mismo UPDATE (sigue pendiente y en la misma ronda): una aceptación o una reapertura a la vez no se pisan.
      const [cambiadas] = await Proposal.update(
        { status: 'rejected', rejectionReason: rejectionReason ?? null } as any,
        { where: { id: proposal.id, status: 'pending', round: rondaVigente } as any },
      );
      if (cambiadas !== 1) {
        res.status(409).json({ success: false, code: 'POSTULACION_NO_PENDIENTE', message: "Esta propuesta no puede ser rechazada: ya cambió." });
        return;
      }
      await proposal.reload();
      // La tarjeta de la postulación cambia de estado y, además, queda un aviso nuevo: así le llega como mensaje sin leer.
      await avisarEnElChat({ ...avisos.noElegido(), jobId: String(proposal.jobId), deId: String(req.user.id), paraId: String(proposal.freelancerId) });

      // Update the chat message metadata to reflect rejected status
      await marcarTarjetasDeLaRonda(String(proposal.id), Number((proposal as any).round) || 1, { proposalStatus: 'rejected' });

      // Send real-time notifications via Socket.io
      socketService.notifyProposalUpdate(
        proposal.id,
        proposal.freelancerId,
        req.user.id,
        {
          action: 'rejected',
          proposal,
          proposalStatus: 'rejected',
          rejectionReason
        }
      );

      // Notify dashboard refresh for both parties
      socketService.notifyDashboardRefresh(proposal.freelancerId);
      socketService.notifyDashboardRefresh(req.user.id);

      res.json({
        success: true,
        proposal,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   PUT /api/proposals/:id/withdraw
// @desc    Retirar propuesta (por el freelancer)
// @access  Private
router.put(
  "/:id/withdraw",
  protect,
  [
    param("id").isUUID().withMessage("ID de propuesta inválido"),
    body("withdrawnReason").optional().isLength({ max: 500 })
  ],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({
          success: false,
          message: "ID de propuesta inválido",
          errors: errors.array(),
        });
        return;
      }

      const { withdrawnReason } = req.body ?? {};

      const proposal = await Proposal.findByPk(req.params.id);

      if (!proposal) {
        res.status(404).json({
          success: false,
          message: "Propuesta no encontrada",
        });
        return;
      }

      // Verificar que el usuario sea el freelancer
      if (proposal.freelancerId !== req.user.id) {
        res.status(403).json({
          success: false,
          message: "Solo el freelancer puede retirar esta propuesta",
        });
        return;
      }

      const ronda = rondaPedida(req);
      const rondaVigente = Number((proposal as any).round) || 1;
      if (ronda !== undefined && ronda !== rondaVigente) {
        res.status(409).json({ success: false, code: PROPUESTA_DESACTUALIZADA, message: MENSAJE_PROPUESTA_DESACTUALIZADA });
        return;
      }

      if (proposal.status !== "pending") {
        res.status(400).json({
          success: false,
          message: "Esta propuesta no puede ser retirada",
        });
        return;
      }

      // Se cambia con la condición en el mismo UPDATE (sigue pendiente y en la misma ronda): una aceptación o una reapertura a la vez no se pisan.
      const [cambiadas] = await Proposal.update(
        { status: 'withdrawn', withdrawnReason: withdrawnReason ?? null } as any,
        { where: { id: proposal.id, status: 'pending', round: rondaVigente } as any },
      );
      if (cambiadas !== 1) {
        res.status(409).json({ success: false, code: 'POSTULACION_NO_PENDIENTE', message: "Esta propuesta no puede ser retirada: ya cambió." });
        return;
      }
      await proposal.reload();
      await avisarEnElChat({ ...avisos.postulacionRetirada(), jobId: String(proposal.jobId), deId: String(req.user.id), paraId: String(proposal.clientId) });

      // Update the chat message metadata to reflect withdrawn status
      await marcarTarjetasDeLaRonda(String(proposal.id), Number((proposal as any).round) || 1, { proposalStatus: 'withdrawn' });

      // Send real-time notifications via Socket.io
      socketService.notifyProposalUpdate(
        proposal.id,
        req.user.id,
        proposal.clientId,
        {
          action: 'withdrawn',
          proposal,
          proposalStatus: 'withdrawn',
          withdrawnReason
        }
      );

      // Notify dashboard refresh for both parties
      socketService.notifyDashboardRefresh(req.user.id);
      socketService.notifyDashboardRefresh(proposal.clientId);

      res.json({
        success: true,
        proposal,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   DELETE /api/proposals/:id
// @desc    Eliminar propuesta (solo si está pending y es el freelancer)
// @access  Private
router.delete("/:id",
  protect,
  [param("id").isUUID().withMessage("ID de propuesta inválido")],
  async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({
        success: false,
        message: "ID de propuesta inválido",
        errors: errors.array(),
      });
      return;
    }

    const proposal = await Proposal.findByPk(req.params.id);

    if (!proposal) {
      res.status(404).json({
        success: false,
        message: "Propuesta no encontrada",
      });
      return;
    }

    // Verificar que el usuario sea el freelancer
    if (proposal.freelancerId !== req.user.id) {
      res.status(403).json({
        success: false,
        message: "No tienes permiso para eliminar esta propuesta",
      });
      return;
    }

    if (proposal.status !== "pending") {
      res.status(400).json({
        success: false,
        message: "Solo puedes eliminar propuestas pendientes",
      });
      return;
    }

    await proposal.destroy();

    res.json({
      success: true,
      message: "Propuesta eliminada",
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   POST /api/proposals/apply-and-accept
// @desc    CERRADA (410). Anotaba a quien llamaba como elegido y NUNCA creaba el contrato: el trabajo terminaba «en curso» sin contrato, sin
//          que nadie pudiera completarlo ni cobrarlo (trabajo c713daeb, 27/11). Además se lo quedaba sin que quien publicó eligiera.
//          Postularse es `POST /api/proposals`; contratar es la puerta única de services/contratacion.ts.
router.post("/apply-and-accept", protect, (_req: AuthRequest, res: Response): void => {
  res.status(410).json({
    success: false,
    code: "USAR_POSTULACION",
    message: "Esta forma de tomar un trabajo ya no existe. Postulate: quien publicó elige y ahí se crea el contrato. Si ves este aviso, actualizá la página.",
  });
});

// @route   POST /api/proposals/start-negotiation
// @desc    Iniciar negociación (crea conversación sin aceptar el trabajo)
// @access  Private
router.post(
  "/start-negotiation",
  protect,
  [body("jobId").notEmpty().withMessage("El trabajo es requerido")],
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

      const { jobId } = req.body;

      // Verificar que el trabajo existe
      const job = await Job.findByPk(jobId, {
        include: [
          {
            model: User,
            as: 'client',
            attributes: ['name', 'email']
          }
        ]
      });
      if (!job) {
        res.status(404).json({
          success: false,
          message: "Trabajo no encontrado",
        });
        return;
      }

      // Verificar que el usuario no sea el dueño del trabajo
      if (job.clientId === req.user.id) {
        res.status(400).json({
          success: false,
          message: "No puedes negociar tu propio trabajo",
        });
        return;
      }

      // Verificar si el trabajo está abierto
      if (job.status !== 'open') {
        res.status(400).json({
          success: false,
          message: "Este trabajo ya no está disponible para aplicar",
          jobStatus: job.status,
        });
        return;
      }

      // Verificar si ya existe una propuesta del usuario para este trabajo
      const existingProposal = await Proposal.findOne({
        where: {
          jobId: job.id,
          freelancerId: req.user.id,
        }
      });

      // Solo crear o encontrar conversación (NO crear propuesta automáticamente)
      let conversation = await Conversation.findOne({
        where: {
          participants: {
            [Op.contains]: [req.user.id, job.clientId]
          },
          jobId: job.id,
          type: "direct",
        }
      });

      if (!conversation) {
        conversation = await Conversation.create({
          participants: [req.user.id, job.clientId],
          jobId: job.id,
          type: "direct",
        });
      }

      // Actualizar conversación
      conversation.lastMessage = "Nueva conversación iniciada";
      conversation.lastMessageAt = new Date();
      await conversation.save();

      res.json({
        success: true,
        conversationId: conversation.id,
        message: "Conversación iniciada",
        alreadyApplied: !!existingProposal && !sePuedeVolverAPostular(existingProposal),
        proposalId: existingProposal?.id || null,
        proposalStatus: existingProposal?.status || null,
        jobStatus: job.status,
      });
    } catch (error: any) {
      console.error("Error in start-negotiation:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/proposals/direct  y  PUT /api/proposals/:id/accept-direct
// @desc    CERRADAS (410). La propuesta directa del chat nunca funcionó: aceptarla fallaba siempre (le faltaban datos obligatorios del
//          trabajo y del contrato) y, de haber andado, creaba un trabajo «en curso» sin ningún pago. Rechazar una vieja sigue disponible.
const propuestaDirectaNoDisponible = (_req: AuthRequest, res: Response): void => {
  res.status(410).json({ success: false, code: "PROPUESTA_DIRECTA_NO_DISPONIBLE", message: "Las propuestas de contrato directas todavía no están disponibles. Para contratar a alguien, publicá el trabajo: la persona se postula y la elegís." });
};
router.post("/direct", protect, propuestaDirectaNoDisponible);
router.put("/:id/accept-direct", protect, propuestaDirectaNoDisponible);

// @route   PUT /api/proposals/:id/reject-direct
// @desc    Rechazar propuesta directa
// @access  Private
router.put(
  "/:id/reject-direct",
  protect,
  [
    param("id").isUUID().withMessage("ID de propuesta inválido"),
    body("reason").optional().isLength({ max: 500 }),
  ],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({
          success: false,
          message: "Datos inválidos",
          errors: errors.array(),
        });
        return;
      }

      const { reason } = req.body;

      const proposal = await Proposal.findByPk(req.params.id, {
        include: [
          { model: User, as: 'client', attributes: ['id', 'name', 'email'] },
        ],
      });

      if (!proposal) {
        res.status(404).json({
          success: false,
          message: "Propuesta no encontrada",
        });
        return;
      }

      // Verificar que es una propuesta directa
      if (!proposal.isDirectProposal) {
        res.status(400).json({
          success: false,
          message: "Esta no es una propuesta directa",
        });
        return;
      }

      // Verificar que el usuario que rechaza es el destinatario
      if (proposal.freelancerId !== req.user.id) {
        res.status(403).json({
          success: false,
          message: "No tienes permiso para rechazar esta propuesta",
        });
        return;
      }

      // Verificar que está pendiente
      if (proposal.status !== 'pending') {
        res.status(400).json({
          success: false,
          message: "Esta propuesta ya fue procesada",
        });
        return;
      }

      // Rechazar propuesta
      proposal.status = 'rejected';
      proposal.rejectionReason = reason;
      await proposal.save();

      // Crear mensaje de rechazo en el chat
      if (proposal.conversationId) {
        const rejectedMessage = await ChatMessage.create({
          conversationId: proposal.conversationId,
          senderId: req.user.id,
          message: `system||Propuesta Rechazada||${req.user.name} ha rechazado la propuesta de contrato${reason ? `: ${reason}` : ''}`,
          type: 'system',
          metadata: {
            action: 'direct_proposal_rejected',
            proposalId: proposal.id,
            reason,
          },
        });

        // Reload and emit system message
        await rejectedMessage.reload({
          include: [{
            model: User,
            as: 'sender',
            attributes: ['id', 'name', 'avatar'],
          }],
        });
        socketService.getIO().to(`conversation:${proposal.conversationId}`).emit('message:new', rejectedMessage);
      }

      // Notificar al cliente
      await Notification.create({
        recipientId: proposal.clientId,
        type: 'warning',
        category: 'proposal',
        title: 'Propuesta rechazada',
        message: `${req.user.name} ha rechazado tu propuesta de contrato: ${proposal.directTitle}`,
        relatedModel: 'Proposal',
        relatedId: proposal.id,
        actionUrl: `/messages?conversation=${proposal.conversationId}`,
        actionText: 'Ver chat',
      });

      // Notificar en tiempo real
      socketService.notifyUser(proposal.clientId, 'proposal:rejected', {
        proposalId: proposal.id,
        reason,
      });

      res.json({
        success: true,
        message: "Propuesta rechazada",
        proposal: {
          id: proposal.id,
          status: proposal.status,
        },
      });
    } catch (error: any) {
      console.error("Error rejecting direct proposal:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

export default router;
