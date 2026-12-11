import { Router, Response } from "express";
import { protect, authorize, AuthRequest } from "../middleware/auth";
import { sanitizePlainText } from "../utils/sanitizer.js";
import { logAudit } from "../utils/auditLog.js";
import { DONDE_ES_ADMIN_O_SOPORTE } from "../utils/admins.js";
import { Review } from "../models/sql/Review.model.js";
import { Contract } from "../models/sql/Contract.model.js";
import { User } from "../models/sql/User.model.js";
import { Notification } from "../models/sql/Notification.model.js";
import { body, validationResult } from "express-validator";
import { Op } from "sequelize";
import { sequelize } from "../config/database.js";
import {
  POST_WORK_DRAFT,
  POST_WORK_DONE,
  findPendingPostWorkRatings,
  notifyPostWorkRatingPending,
  clearPostWorkRatingNotification,
} from "../services/postWorkRating.js";
import { recalculateUserRatings } from "../services/userRatings.js";
import { conSistema } from "../db/contextoRls.js";
import { avisarEnElChatDelContrato } from '../services/avisosEnElChat.js';
import { avisos } from '../../shared/chat/avisosDelTrabajo.js';

const router = Router();

/** Lo de la moderación es del equipo: no sale en las listas que ven las demás personas (el motivo de una denuncia lo escribió alguien). */
const DATOS_DE_MODERACION = ["flagReason", "isFlagged", "moderatedBy", "moderatedAt"] as const;
const ROLES_QUE_MODERAN = ["owner", "super_admin", "admin", "support"];

/**
 * Create a review for a completed contract
 * POST /api/reviews
 */
router.post(
  "/",
  protect,
  [
    body("contractId").notEmpty().withMessage("Contract ID es requerido"),
    body("rating").isInt({ min: 1, max: 5 }).withMessage("Rating debe ser entre 1 y 5"),
    body("comment").isString().isLength({ min: 10, max: 1000 }),
    body("privateComment").optional({ nullable: true }).isString().isLength({ max: 1000 }),
    body("timeliness").optional().isInt({ min: 1, max: 5 }),
    body("attendance").optional().isInt({ min: 1, max: 5 }),
    body("communication").optional().isInt({ min: 1, max: 5 }),
    body("fairPrice").optional().isInt({ min: 1, max: 5 }),
    body("quality").optional().isInt({ min: 1, max: 5 }),
    body("professionalism").optional().isInt({ min: 1, max: 5 }),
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

      const { contractId, rating, comment, privateComment, timeliness, attendance, communication, fairPrice, quality, professionalism } = req.body;
      const reviewerId = req.user.id;

      // Get contract
      const contract = await Contract.findByPk(contractId);
      if (!contract) {
        res.status(404).json({
          success: false,
          message: "Contrato no encontrado",
        });
        return;
      }

      // Verify contract is completed
      if (contract.status !== "completed") {
        res.status(400).json({
          success: false,
          message: "Solo puedes dejar reseñas en contratos completados",
        });
        return;
      }

      // Verify user is part of contract
      if (
        contract.clientId.toString() !== reviewerId.toString() &&
        contract.doerId.toString() !== reviewerId.toString()
      ) {
        res.status(403).json({
          success: false,
          message: "No puedes dejar una reseña para este contrato",
        });
        return;
      }

      // Determine who is being reviewed y en qué papel: la reputación como
      // trabajador y como cliente se promedian por separado.
      const reviewsTheDoer = contract.clientId.toString() === reviewerId.toString();
      const reviewedId = reviewsTheDoer ? contract.doerId : contract.clientId;
      const reviewedRole = reviewsTheDoer ? "doer" : "client";

      // Check if review already exists
      const existingReview = await Review.findOne({
        where: {
          contractId,
          reviewerId,
        },
      });

      if (existingReview) {
        res.status(400).json({
          success: false,
          message: "Ya has dejado una reseña para este contrato",
        });
        return;
      }

      // Create review
      const review = await Review.create({
        contractId,
        reviewerId,
        reviewedId,
        reviewedRole,
        rating,
        comment,
        privateComment: typeof privateComment === "string" && privateComment.trim() ? privateComment.trim() : null,
        timeliness,
        attendance,
        communication,
        fairPrice,
        quality,
        professionalism,
      });

      // Update reviewed user's rating
      await recalculateUserRatings(reviewedId);
      // La reseña también queda en el chat del trabajo (el comentario privado nunca: solo lo ve quien la recibe).
      await avisarEnElChatDelContrato(contract, String(reviewerId), avisos.resena(rating, String(contract.id)));

      // Notify reviewed user
      try {
        await Notification.create({
          recipientId: reviewedId,
          type: "success",
          category: "user",
          title: "Nueva reseña recibida",
          message: `Recibiste una reseña de ${rating} estrellas${review.privateComment ? ". También te dejaron una nota privada, que solo ves vos" : ""}`,
          data: { reviewId: review.id, contractId },
          read: false,
        });
      } catch (notifErr) {
        console.warn('⚠️ No se pudo crear notificación de review:', (notifErr as any).message);
      }

      res.status(201).json({
        success: true,
        data: review,
      });
    } catch (error: any) {
      console.error("Create review error:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

/**
 * Puntuación post-trabajo. Un solo modal con dos pantallas, ambas obligatorias:
 *
 *   Pantalla 1 → rating general + dimensiones (puntualidad, como persona, ...)
 *   Pantalla 2 → recommendsApp (¿recomendarías DoApp?) + note
 *
 * Mientras no estén las dos, la fila queda como borrador
 * (source = 'post_work_draft') y el usuario no puede publicar ni postularse.
 *
 * POST /api/reviews/post-work         → finaliza (exige ambas pantallas)
 * POST /api/reviews/post-work/draft   → guarda el progreso parcial
 */

const DIMENSION_FIELDS = [
  "timeliness",
  "attendance",
  "communication",
  "fairPrice",
  "quality",
  "professionalism",
] as const;

const dimensionValidators = DIMENSION_FIELDS.map((field) =>
  body(field).optional({ nullable: true }).isInt({ min: 1, max: 5 }).withMessage("Cada puntaje tiene que ser un número entero entre 1 y 5")
);

const postWorkValidators = [
  body("contractId").notEmpty().withMessage("Contract ID es requerido"),
  body("note")
    .optional({ nullable: true })
    .isString()
    .isLength({ max: 1000 })
    .withMessage("La nota no puede superar los 1000 caracteres"),
  body("privateNote")
    .optional({ nullable: true })
    .isString()
    .isLength({ max: 1000 })
    .withMessage("La nota privada no puede superar los 1000 caracteres"),
  ...dimensionValidators,
];

/** Lo que no cumple, dicho en una frase: antes la validación devolvía solo la lista y la pantalla mostraba un «No pudimos guardar» sin decir por qué. */
const mensajeDeValidacion = (errores: Array<{ msg?: unknown }>): string =>
  errores.map((e) => String(e.msg ?? "")).filter((v, i, a) => v && v !== "Invalid value" && a.indexOf(v) === i).join(". ") || "Revisá los datos de la puntuación.";

/** La reseña publica es obligatoria y tiene que decir algo: 10 caracteres. */
const NOTA_PUBLICA_MIN = 10;

interface PostWorkPayload {
  rating?: number;
  recommendsApp?: boolean;
  /** Reseña publica: se ve en el perfil. Obligatoria al terminar. */
  note?: string;
  /** Nota privada: la lee solo el reseñado. Opcional. */
  privateNote?: string;
  dimensions: Record<string, number>;
}

const readPostWorkPayload = (body: any): PostWorkPayload => {
  const dimensions: Record<string, number> = {};
  for (const field of DIMENSION_FIELDS) {
    const value = body[field];
    if (value !== undefined && value !== null && Number(value) > 0) {
      dimensions[field] = Number(value);
    }
  }

  return {
    rating:
      body.rating === undefined || body.rating === null
        ? undefined
        : Number(body.rating),
    recommendsApp:
      body.recommendsApp === undefined || body.recommendsApp === null
        ? undefined
        : Boolean(body.recommendsApp),
    note:
      typeof body.note === "string" && body.note.trim().length > 0
        ? body.note.trim()
        : undefined,
    privateNote:
      typeof body.privateNote === "string" && body.privateNote.trim().length > 0
        ? body.privateNote.trim()
        : undefined,
    dimensions,
  };
};

/**
 * Valida que el contrato exista, esté completado y que el usuario sea parte.
 * Devuelve el contrato y a quién le corresponde la puntuación, o null si ya
 * respondió (en cuyo caso la respuesta HTTP ya fue enviada).
 */
async function resolvePostWorkContract(
  req: AuthRequest,
  res: Response,
  opciones: { esBorrador?: boolean } = {}
): Promise<{
  contract: Contract;
  reviewedId: string;
  reviewedRole: "doer" | "client";
  existing: Review | null;
} | null> {
  const { contractId } = req.body;
  const reviewerId = req.user.id;

  const contract = await Contract.findByPk(contractId);
  if (!contract) {
    res.status(404).json({ success: false, message: "Contrato no encontrado" });
    return null;
  }

  if (contract.status !== "completed") {
    res.status(400).json({
      success: false,
      message: "Solo puedes puntuar contratos completados",
    });
    return null;
  }

  const isClient = contract.clientId.toString() === reviewerId.toString();
  const isDoer = contract.doerId.toString() === reviewerId.toString();
  if (!isClient && !isDoer) {
    res.status(403).json({
      success: false,
      message: "No puedes puntuar este contrato",
    });
    return null;
  }

  const existing = await Review.findOne({ where: { contractId, reviewerId } });

  if (existing && existing.source !== POST_WORK_DRAFT) {
    // Un borrador que llega DESPUÉS de terminar (el guardado automático de la pantalla corre a los 2,5 s y la persona ya había enviado) no es una falla de nadie:
    // no se toca la puntuación terminada y se contesta bien, con el código para quien quiera saberlo. Terminar dos veces sí es un error (400).
    if (opciones.esBorrador) {
      res.status(200).json({
        success: true,
        code: "ALREADY_RATED",
        message: "Ya dejaste tu puntuación para este contrato: no se cambió nada.",
        data: existing,
      });
      return null;
    }
    res.status(400).json({
      success: false,
      code: "ALREADY_RATED",
      message: "Ya dejaste tu puntuación para este contrato",
    });
    return null;
  }

  return {
    contract,
    reviewedId: isClient ? contract.doerId : contract.clientId,
    reviewedRole: isClient ? "doer" : "client",
    existing,
  };
}

/**
 * Guarda el progreso de una puntuación sin terminar, para poder retomarla.
 * POST /api/reviews/post-work/draft
 */
router.post(
  "/post-work/draft",
  protect,
  postWorkValidators,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ success: false, message: mensajeDeValidacion(errors.array()), errors: errors.array() });
        return;
      }

      const resolved = await resolvePostWorkContract(req, res, { esBorrador: true });
      if (!resolved) return;

      const { contract, reviewedId, reviewedRole, existing } = resolved;
      const { rating, recommendsApp, note, privateNote, dimensions } = readPostWorkPayload(req.body);

      if (rating !== undefined && (rating < 1 || rating > 5)) {
        res.status(400).json({
          success: false,
          message: "Rating debe ser entre 1 y 5",
        });
        return;
      }

      const values: Record<string, any> = {
        ...dimensions,
        source: POST_WORK_DRAFT,
      };
      if (rating !== undefined) values.rating = rating;
      if (recommendsApp !== undefined) values.recommendsApp = recommendsApp;
      if (note !== undefined) values.comment = note;
      if (privateNote !== undefined) values.privateComment = privateNote;

      let review: Review;
      if (existing) {
        await existing.update(values);
        review = existing;
      } else {
        review = await Review.create({
          contractId: contract.id,
          reviewerId: req.user.id,
          reviewedId,
          reviewedRole,
          ...values,
        });
      }

      // Aviso en notificaciones de que quedó una puntuación a medias
      await notifyPostWorkRatingPending(req.user.id, contract.id.toString(), {
        unfinished: true,
      });

      res.status(200).json({ success: true, data: review });
    } catch (error: any) {
      console.error("Post-work draft error:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

/**
 * Finaliza la puntuación post-trabajo. Exige las dos pantallas completas.
 * POST /api/reviews/post-work
 */
router.post(
  "/post-work",
  protect,
  [
    ...postWorkValidators,
    body("rating").isInt({ min: 1, max: 5 }).withMessage("Rating debe ser entre 1 y 5"),
    body("recommendsApp").isBoolean().withMessage("recommendsApp debe ser booleano"),
  ],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ success: false, message: mensajeDeValidacion(errors.array()), errors: errors.array() });
        return;
      }

      const resolved = await resolvePostWorkContract(req, res);
      if (!resolved) return;

      const { contract, reviewedId, reviewedRole, existing } = resolved;
      const { rating, recommendsApp, note, privateNote, dimensions } = readPostWorkPayload(req.body);

      if (rating === undefined || recommendsApp === undefined) {
        res.status(400).json({
          success: false,
          message: "Tenés que completar las dos pantallas de la puntuación",
        });
        return;
      }

      // La reseña publica es obligatoria: una estrella sola no le dice nada al
      // proximo que contrate. La privada es opcional.
      if (!note || note.length < NOTA_PUBLICA_MIN) {
        res.status(400).json({
          success: false,
          code: "PUBLIC_NOTE_REQUIRED",
          message: `Escribí una reseña pública de al menos ${NOTA_PUBLICA_MIN} caracteres. Es lo que va a leer el próximo que contrate.`,
        });
        return;
      }

      const values: Record<string, any> = {
        ...dimensions,
        rating,
        recommendsApp,
        comment: note,
        privateComment: privateNote ?? null,
        source: POST_WORK_DONE,
      };

      let review: Review;
      if (existing) {
        await existing.update(values);
        review = existing;
      } else {
        review = await Review.create({
          contractId: contract.id,
          reviewerId: req.user.id,
          reviewedId,
          reviewedRole,
          ...values,
        });
      }

      // Ya está completa: impacta en el promedio del reseñado
      await recalculateUserRatings(reviewedId);
      await avisarEnElChatDelContrato(contract, String(req.user.id), avisos.resena(rating, String(contract.id)));
      await clearPostWorkRatingNotification(req.user.id, contract.id.toString());

      try {
        await Notification.create({
          recipientId: reviewedId,
          type: "success",
          category: "user",
          title: "Nueva puntuación recibida",
          message: `Recibiste una puntuación de ${rating} estrellas${privateNote ? ". También te dejaron una nota privada, que solo ves vos" : ""}`,
          data: { reviewId: review.id, contractId: contract.id },
          read: false,
        });
      } catch (notifErr) {
        console.warn(
          "⚠️ No se pudo crear notificación de puntuación:",
          (notifErr as any).message
        );
      }

      res.status(201).json({ success: true, data: review });
    } catch (error: any) {
      console.error("Post-work rating error:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

/**
 * Puntuaciones post-trabajo sin terminar del usuario autenticado, con el
 * progreso guardado para poder retomarlas.
 *
 * GET /api/reviews/post-work/pending
 */
router.get(
  "/post-work/pending",
  protect,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const pending = await findPendingPostWorkRatings(req.user.id);
      res.json({ success: true, data: pending });
    } catch (error: any) {
      console.error("Pending post-work ratings error:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

/**
 * Get reviews for a user
 * GET /api/reviews/user/:userId
 */
router.get("/user/:userId", async (req, res): Promise<void> => {
  try {
    const { userId } = req.params;
    const { page = 1, limit = 10, role } = req.query;

    // Sólo se listan las reseñas con puntuación: la encuesta post-trabajo
    // puede haber respondido únicamente "¿recomendarías la app?".
    const publicReviewsWhere: any = {
      reviewedId: userId,
      rating: { [Op.ne]: null },
      // Las puntuaciones sin terminar (borradores) no son públicas
      source: { [Op.ne]: POST_WORK_DRAFT },
      [Op.or]: [
        { isVisible: true },
        { isVisible: null },
      ],
    };

    // ?role=doer|client para ver sólo la reputación de ese papel
    if (role === "doer" || role === "client") {
      publicReviewsWhere.reviewedRole = role;
    }

    // Las reseñas públicas de una persona vienen de contratos con OTRAS personas: con RLS un contrato es de sus dos partes y el `include` del contrato
    // saldría vacío, así que esta lista (pública, solo id y tipo del contrato) se lee como sistema.
    const reviews = await conSistema(() => Review.findAll({
      where: publicReviewsWhere,
      // La nota privada no sale del servidor por este camino: es del reseñado.
      attributes: { exclude: ["privateComment", ...DATOS_DE_MODERACION] },
      include: [
        {
          model: User,
          as: "reviewer",
          attributes: ["id", "name", "avatar"],
        },
        {
          model: Contract,
          as: "contract",
          attributes: ["id", "type"],
        },
      ],
      order: [["createdAt", "DESC"]],
      limit: Number(limit),
      offset: (Number(page) - 1) * Number(limit),
    }));

    const total = await Review.count({ where: publicReviewsWhere });

    // Calculate stats using Sequelize aggregation
    const statsResult = await Review.findAll({
      where: publicReviewsWhere,
      attributes: [
        [sequelize.fn("AVG", sequelize.col("rating")), "avgRating"],
        [sequelize.fn("AVG", sequelize.col("timeliness")), "avgPuntualidad"],
        [sequelize.fn("AVG", sequelize.col("attendance")), "avgPresencialidad"],
        [sequelize.fn("AVG", sequelize.col("communication")), "avgComoPersona"],
        [sequelize.fn("AVG", sequelize.col("fair_price")), "avgPrecioJusto"],
        [sequelize.fn("AVG", sequelize.col("quality")), "avgCalidadTrabajo"],
        [sequelize.fn("AVG", sequelize.col("professionalism")), "avgProfesionalidad"],
        [sequelize.fn("COUNT", sequelize.col("rating")), "count"],
      ],
      raw: true,
    });

    const stats = statsResult[0] || {
      avgRating: 0,
      avgPuntualidad: 0,
      avgPresencialidad: 0,
      avgComoPersona: 0,
      avgPrecioJusto: 0,
      avgCalidadTrabajo: 0,
      avgProfesionalidad: 0,
      count: 0,
    };

    // Desglose por rol: al doer se lo puntúa en las seis dimensiones y al
    // cliente sólo en las que le aplican, así que no se promedian juntas.
    const reviewed = await User.findByPk(userId, {
      attributes: [
        "ratingBreakdown",
        "doerRating",
        "doerReviewsCount",
        "clientRating",
        "clientReviewsCount",
      ],
    });

    const byRole = reviewed?.ratingBreakdown?.doer
      ? reviewed.ratingBreakdown
      : {
          doer: {
            rating: Number(reviewed?.doerRating || 0),
            count: Number(reviewed?.doerReviewsCount || 0),
            dimensions: {},
          },
          client: {
            rating: Number(reviewed?.clientRating || 0),
            count: Number(reviewed?.clientReviewsCount || 0),
            dimensions: {},
          },
        };

    res.json({
      success: true,
      data: reviews,
      stats,
      byRole,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        pages: Math.ceil(total / Number(limit)),
      },
    });
  } catch (error: any) {
    console.error("Get user reviews error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

/**
 * Las reseñas de un contrato, para sus partes. La nota privada viaja solo a
 * la persona reseñada (o a administracion); el que la escribio ve la suya.
 * GET /api/reviews/contract/:contractId
 */
router.get("/contract/:contractId", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { contractId } = req.params;
    const userId = String(req.user.id);
    const contract = await Contract.findByPk(contractId, { attributes: ["id", "clientId", "doerId"] });
    if (!contract) { res.status(404).json({ success: false, message: "Contrato no encontrado" }); return; }

    const esParte = String(contract.clientId) === userId || String(contract.doerId) === userId;
    const esAdmin = !!req.user.adminRole && ["owner", "super_admin", "admin", "moderator", "support"].includes(req.user.adminRole);
    if (!esParte && !esAdmin) { res.status(403).json({ success: false, message: "No sos parte de este contrato" }); return; }

    const reviews = await Review.findAll({
      where: { contractId, source: { [Op.ne]: POST_WORK_DRAFT } },
      include: [{ model: User, as: "reviewer", attributes: ["id", "name", "avatar"] }],
      order: [["createdAt", "ASC"]],
    });

    // Una reseña oculta por moderación no se le muestra a las partes.
    const data = reviews.filter((r) => esAdmin || r.isVisible !== false).map((r) => {
      const j: any = r.toJSON();
      if (!esAdmin) for (const campo of DATOS_DE_MODERACION) delete j[campo];
      const puedeVerPrivada = esAdmin || String(r.reviewedId) === userId || String(r.reviewerId) === userId;
      if (!puedeVerPrivada) delete j.privateComment;
      return j;
    });

    res.json({ success: true, data });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || "Error del servidor" });
  }
});

const erroresDe = (req: AuthRequest): string | null => {
  const errores = validationResult(req);
  return errores.isEmpty() ? null : errores.array().map((e: any) => String(e.msg)).filter((v, i, a) => v && a.indexOf(v) === i).join(". ") || "Datos inválidos";
};
const esUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
const resenaPorId = (id: string): Promise<any> => (esUuid(id) ? conSistema(() => Review.findByPk(id)) : Promise.resolve(null));

/**
 * Reseñas para revisar (equipo). `estado`: 'denunciadas' (por defecto) u 'ocultas'.
 * GET /api/reviews/moderacion
 */
router.get("/moderacion", protect, authorize(...ROLES_QUE_MODERAN), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const ocultas = req.query.estado === "ocultas";
    const personas = ["id", "name", "avatar"];
    const [lista, denunciadas, escondidas] = await conSistema(() =>
      Promise.all([
        Review.findAll({
          where: ocultas ? { isVisible: false } : { isFlagged: true },
          attributes: { exclude: ["privateComment"] },
          include: [
            { model: User, as: "reviewer", attributes: personas },
            { model: User, as: "reviewed", attributes: personas },
            { model: User, as: "moderator", attributes: ["id", "name"] },
          ],
          order: [["updatedAt", "DESC"]],
          limit: 200,
        }),
        Review.count({ where: { isFlagged: true } }),
        Review.count({ where: { isVisible: false } }),
      ]),
    );
    res.json({ success: true, data: lista, totales: { denunciadas, ocultas: escondidas } });
  } catch (error: any) {
    console.error("Reviews moderation list error:", error);
    res.status(500).json({ success: false, message: "No se pudo leer la lista de reseñas" });
  }
});

/**
 * Decisión del equipo sobre una reseña: 'ocultar' (con motivo), 'dejar' (sigue publicada) o 'restaurar' una oculta.
 * POST /api/reviews/:id/moderar
 */
router.post("/:id/moderar", protect, authorize(...ROLES_QUE_MODERAN), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const accion = String(req.body?.accion || "");
    const motivo = sanitizePlainText(String(req.body?.motivo || "")).trim().slice(0, 500);
    if (!["ocultar", "dejar", "restaurar"].includes(accion)) {
      res.status(400).json({ success: false, message: "Elegí qué hacer con la reseña: ocultar, dejar o restaurar." });
      return;
    }
    if (accion === "ocultar" && motivo.length < 10) {
      res.status(400).json({ success: false, message: "Para ocultarla, escribí el motivo (10 caracteres o más)." });
      return;
    }
    const review = await resenaPorId(req.params.id);
    if (!review) {
      res.status(404).json({ success: false, message: "Reseña no encontrada" });
      return;
    }
    if ([String(review.reviewerId), String(review.reviewedId)].includes(String(req.user.id))) {
      res.status(403).json({ success: false, message: "Esta reseña es tuya o habla de vos: la tiene que revisar otra persona del equipo." });
      return;
    }
    if ((accion === "dejar" && !review.isFlagged) || (accion === "restaurar" && review.isVisible !== false) || (accion === "ocultar" && review.isVisible === false)) {
      res.status(409).json({ success: false, message: "Alguien ya resolvió esta reseña. Actualizá la lista." });
      return;
    }
    const denuncia = review.flagReason || null;
    await conSistema(() =>
      review.update({
        isVisible: accion !== "ocultar",
        isFlagged: false,
        moderatedBy: req.user.id,
        moderatedAt: new Date(),
      }),
    );
    // La puntuación de la persona se calcula solo con lo que se ve.
    if (accion !== "dejar") await conSistema(() => recalculateUserRatings(String(review.reviewedId), { ponerEnCeroSiNoQuedaNinguna: true }));

    void logAudit({
      req, action: `review.${accion === "ocultar" ? "hide" : accion === "restaurar" ? "restore" : "keep"}`, category: "user", severity: accion === "ocultar" ? "medium" : "low",
      description: `${accion === "ocultar" ? "Ocultó" : accion === "restaurar" ? "Restauró" : "Dejó publicada"} la reseña ${review.id}${motivo ? `: ${motivo}` : ""}`,
      targetModel: "Review", targetId: String(review.id), metadata: { motivo: motivo || null, denuncia },
    });
    if (accion !== "dejar") {
      const texto = accion === "ocultar" ? `El equipo de DOAPP ocultó una reseña. Motivo: ${motivo}` : "El equipo de DOAPP volvió a publicar una reseña.";
      for (const recipientId of [String(review.reviewerId), String(review.reviewedId)]) {
        await Notification.create({ recipientId, type: "info", category: "system", title: accion === "ocultar" ? "Se ocultó una reseña" : "Se restauró una reseña", message: texto.slice(0, 1000), relatedModel: "Review", relatedId: String(review.id), sentVia: ["in_app"] } as any);
      }
    }
    res.json({ success: true, message: accion === "ocultar" ? "Reseña oculta." : accion === "restaurar" ? "La reseña vuelve a estar publicada." : "La reseña queda publicada." });
  } catch (error: any) {
    console.error("Moderate review error:", error);
    res.status(500).json({ success: false, message: "No se pudo guardar la decisión" });
  }
});

/**
 * Respond to a review
 * POST /api/reviews/:id/respond
 */
router.post(
  "/:id/respond",
  protect,
  [body("response").isString().trim().isLength({ min: 1, max: 500 }).withMessage("Escribí una respuesta de hasta 500 caracteres.")],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const error = erroresDe(req);
      if (error) {
        res.status(400).json({ success: false, message: error });
        return;
      }
      const review = await resenaPorId(req.params.id);
      if (!review || review.isVisible === false) {
        res.status(404).json({ success: false, message: "Reseña no encontrada" });
        return;
      }
      // Verify user is the one being reviewed
      if (String(review.reviewedId) !== String(req.user.id)) {
        res.status(403).json({ success: false, message: "Solo puedes responder a tus propias reseñas" });
        return;
      }
      const respuesta = sanitizePlainText(String(req.body.response)).trim();
      if (!respuesta) {
        res.status(400).json({ success: false, message: "Escribí una respuesta de hasta 500 caracteres." });
        return;
      }
      const eraNueva = !review.response;
      await conSistema(() => review.update({ response: respuesta, respondedAt: new Date() }));
      if (eraNueva) {
        await Notification.create({ recipientId: String(review.reviewerId), type: "info", category: "system", title: "Respondieron tu reseña", message: respuesta.slice(0, 300), relatedModel: "Review", relatedId: String(review.id), actionText: "Ver el perfil", data: { link: `/profile/${review.reviewedId}` }, sentVia: ["in_app"] } as any);
      }
      res.json({ success: true, data: { id: review.id, response: respuesta, respondedAt: review.respondedAt } });
    } catch (error: any) {
      console.error("Respond to review error:", error);
      res.status(500).json({ success: false, message: "No se pudo guardar tu respuesta" });
    }
  }
);

/**
 * Flag a review
 * POST /api/reviews/:id/flag
 */
router.post(
  "/:id/flag",
  protect,
  [body("reason").isString().trim().isLength({ min: 10, max: 500 }).withMessage("Contá el motivo en 10 a 500 caracteres.")],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const error = erroresDe(req);
      if (error) {
        res.status(400).json({ success: false, message: error });
        return;
      }
      const review = await resenaPorId(req.params.id);
      if (!review || review.isVisible === false) {
        res.status(404).json({ success: false, message: "Reseña no encontrada" });
        return;
      }
      if (String(review.reviewerId) === String(req.user.id)) {
        res.status(400).json({ success: false, message: "Esta reseña la escribiste vos: si querés cambiar algo, escribinos desde el Centro de ayuda." });
        return;
      }
      // Una denuncia ya en revisión no se pisa con otra.
      if (review.isFlagged) {
        res.json({ success: true, message: "Esta reseña ya está en revisión." });
        return;
      }
      await conSistema(() => review.update({ isFlagged: true, flagReason: sanitizePlainText(String(req.body.reason)).trim() }));
      const equipo = await conSistema(() => User.findAll({ where: { ...DONDE_ES_ADMIN_O_SOPORTE } as any, attributes: ["id"] }));
      for (const persona of equipo) {
        await Notification.create({ recipientId: persona.id, type: "warning", category: "admin", title: "Reseña denunciada", message: "Hay una reseña denunciada para revisar.", relatedModel: "Review", relatedId: String(review.id), actionText: "Revisar", data: { link: "/admin/resenas" }, sentVia: ["in_app"] } as any);
      }
      res.json({ success: true, message: "Gracias. El equipo la va a revisar." });
    } catch (error: any) {
      console.error("Flag review error:", error);
      res.status(500).json({ success: false, message: "No se pudo enviar la denuncia" });
    }
  }
);

export default router;
