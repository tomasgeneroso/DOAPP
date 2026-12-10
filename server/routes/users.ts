import express, { Request, Response } from "express";
import fs from "fs";
import { getEffectiveTier } from '../services/platformPhase.js';
import { telefonoCuentaParaLaCredibilidad } from '../services/verificacionDeTelefono.js';
import { horarioParaElPerfilPublico } from '../../shared/perfil/horarioDisponible.js';
import { experienciaParaElPerfilPublico, sanearExperiencia } from '../../shared/perfil/experiencia.js';
import { borrarCurriculum, guardarCurriculum, motivoDelRechazo, nombreDeLaDescarga, rutaDelCurriculum, subirCurriculum } from '../services/curriculum.js';
import { Op, fn, col, literal } from "sequelize";
import { User } from "../models/sql/User.model.js";
import { Contract } from "../models/sql/Contract.model.js";
import { Job } from "../models/sql/Job.model.js";
import { Review } from "../models/sql/Review.model.js";
import { JOB_CATEGORIES } from "../constants/categories.js";
import { dataMinimizationMiddleware } from "../middleware/dataMinimization.js";
import { protect, type AuthRequest } from "../middleware/auth.js";
import { SEGUNDOS_DE_UN_ENLACE_FIRMADO, firmarArchivo } from "../middleware/archivosPrivados.js";
import { puedeVerLosArchivosDeLaMatricula, leerArchivoDeMatricula } from "../services/matricula.js";
import { logEvento } from "../utils/auditLog.js";
import { conSistema } from "../db/contextoRls.js";
import { esRubroValido, etiquetaDeRubro } from "../../shared/perfiles/zonaDeTrabajo.js";
import { interpretarBusqueda, type BusquedaInterpretada } from "../../shared/busqueda/tolerancia.js";
import { condicionDeNombre, condicionDeTexto, ordenPorCoincidencia } from "../utils/busquedaTolerante.js";
import { anotarBusqueda } from "../services/registroDeUso.js";
import { preciosHabituales } from "../services/precioHabitual.js";
import { MAXIMO_DE_CANDIDATOS_A_ORDENAR, ajusteDeUnCandidato, compararPorAjuste, criteriosPedidos, hayCriteriosDeAjuste, type AjusteDeUnCandidato } from "../../shared/busqueda/ajuste.js";

/**
 * Las zonas de trabajo como las ve cualquier persona: el nombre y el radio. La forma marcada en el mapa (el centro de un radio o los vértices de un polígono) NO sale: un radio
 * centrado en la casa de alguien la delataría. `enMapa` solo avisa que esa zona se marcó en un mapa.
 */
function zonasPublicas(zonas: unknown): Array<{ name: string; radiusKm?: number; enMapa?: boolean }> {
  if (!Array.isArray(zonas)) return [];
  return zonas.map((z: any) => {
    const radiusKm = z?.area?.tipo === 'radio' ? z.area.radiusKm : z?.radiusKm;
    return { name: String(z?.name ?? ''), ...(radiusKm ? { radiusKm } : {}), ...(z?.area ? { enMapa: true } : {}) };
  });
}

const router = express.Router();

/**
 * La marca de cancelaciones (T&C 9.4), solo si sigue vigente.
 *
 * Se devuelve en los perfiles publicos a proposito: la escalera funciona
 * porque el cliente la ve al elegir. Una marca que nadie ve no disuade nada.
 * Vencida, no se devuelve: el trabajador ya pago.
 */
function marcaVigente(hasta: Date | string | null | undefined): string | null {
  if (!hasta) return null;
  const d = new Date(hasta);
  return d > new Date() ? d.toISOString() : null;
}

// @route   GET /api/users/check-username/:username
// @desc    Check if username is available
// @access  Public
router.get("/check-username/:username", async (req: Request, res: Response): Promise<void> => {
  try {
    const username = req.params.username.toLowerCase().trim();

    // Validate username format
    const usernameRegex = /^[a-z0-9._]{3,30}$/;
    if (!usernameRegex.test(username)) {
      res.json({
        success: true,
        available: false,
        message: "Formato de usuario inválido",
      });
      return;
    }

    const existingUser = await User.findOne({ where: { username } });

    res.json({
      success: true,
      available: !existingUser,
      message: existingUser ? "Este nombre de usuario ya está en uso" : "Nombre de usuario disponible",
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   GET /api/users/directory
// @desc    Directorio de perfiles (tarjetas con foto, nombre, reputación y rubros). Filtros: q (nombre, usuario o profesión), rubro, role (worker|client|all),
//          minRating, location (ciudad, provincia o zona de trabajo). Público y sin datos de contacto ni la calle del domicilio.
//          Orden opcional (decisión del dueño, 2026-12-10: distancia, presupuesto, disponibilidad; reglas en shared/busqueda/ajuste.ts): lat y lng de quien busca
//          (primero quien trabaja en su zona, después los más cerca), presupuesto (primero a quien su precio habitual le entra) y cuando (AAAA-MM-DD: primero quien
//          atiende ese día, solo con horario público). Nada se filtra y nunca se devuelve una distancia ni un precio: cada perfil trae solo si coincide (`ajuste`).
//          guardar=1 (la persona confirmó la búsqueda) guarda el texto buscado, sin personas ni hora (Política de privacidad 1.8).
// @access  Public
router.get("/directory", async (req: Request, res: Response): Promise<void> => {
  try {
    const { sequelize } = await import("../config/database.js");
    const q = String(req.query.q ?? "").trim().slice(0, 80);
    const rubro = String(req.query.rubro ?? "").trim();
    const role = ["client", "all"].includes(String(req.query.role)) ? String(req.query.role) : "worker";
    const minRating = Math.min(5, Math.max(0, Number(req.query.minRating) || 0));
    const location = String(req.query.location ?? "").trim().slice(0, 80);
    const page = Math.max(1, parseInt(String(req.query.page)) || 1);
    const limit = Math.min(48, Math.max(1, parseInt(String(req.query.limit)) || 12));
    const comodin = (s: string) => sequelize.escape("%" + s.replace(/[\\%_]/g, (c) => "\\" + c) + "%");
    // Si quien busca da más datos (dónde está, cuánto quiere gastar, qué día lo necesita) los resultados se ordenan también por eso: ver `shared/busqueda/ajuste.ts`.
    const criterios = criteriosPedidos({ lat: req.query.lat, lng: req.query.lng, presupuesto: req.query.presupuesto, cuando: req.query.cuando });
    const conAjuste = hayCriteriosDeAjuste(criterios);
    // El texto buscado solo se guarda si la persona lo confirmó (botón o Enter): lo que se va escribiendo letra por letra no es una búsqueda.
    const confirmada = String(req.query.guardar) === "1";

    // Solo se muestra a quien puede trabajar o contratar: registro terminado y correo confirmado (`correoConfirmado`: `is_verified` y un correo cargado). Una cuenta a medio
    // registrar no puede aceptar un contrato, así que mostrarla en una búsqueda es mostrar a alguien a quien no se puede contratar.
    const inicioDeLaBusqueda = Date.now();
    const condiciones: any[] = [
      { isBanned: false }, { mergedIntoId: null },
      { registrationPending: false }, { isVerified: true }, { email: { [Op.and]: [{ [Op.ne]: null }, { [Op.ne]: "" }] } },
    ];
    if (role === "worker") condiciones.push({ role: { [Op.in]: ["doer", "both"] } });
    else if (role === "client") condiciones.push({ role: { [Op.in]: ["client", "both", "user"] } });
    if (rubro && esRubroValido(rubro)) {
      // Quien eligió «cualquier rubro» sirve para todos.
      condiciones.push({ [Op.or]: [{ workCategories: { [Op.contains]: [rubro] } }, { workAnyCategory: true }] });
    }
    if (minRating > 0) condiciones.push({ rating: { [Op.gte]: minRating } });
    if (location) {
      const l = comodin(location);
      condiciones.push(sequelize.literal(`(("address"->>'city') ILIKE ${l} OR ("address"->>'state') ILIKE ${l} OR "work_zones"::text ILIKE ${l})`));
    }

    // Búsqueda tolerante (informe de staging, 2026-12-10: «electricsta» devolvía cero): sin tildes, con los sinónimos del oficio y el rubro que eligió quien trabaja.
    // Los errores de tipeo se corrigen en una SEGUNDA pasada y solo si lo escrito tal cual no encontró a nadie (un apellido parecido a un oficio no trae a todo el oficio).
    const ATRIBUTOS = ["id", "name", "username", "avatar", "rating", "reviewsCount", "completedJobs", "role", "profession", "address", "membershipTier", "hasMembership", "isPremiumVerified", "hasFamilyPlan", "workCategories", "workAnyCategory", "workZones", "workRadiusKm"];
    const consultar = async (busqueda: BusquedaInterpretada): Promise<{ count: number; rows: any[]; ajustes: Map<string, AjusteDeUnCandidato> }> => {
      const texto = condicionDeTexto(busqueda, { columnas: ['"User"."name"', '"User"."username"', '"User"."profession"'], columnaDeRubros: 'workCategories' });
      const relevancia = ordenPorCoincidencia(busqueda, '"User"."profession"');
      const where = { [Op.and]: texto ? [...condiciones, texto] : condiciones };
      const orden = [...(relevancia ? [[relevancia, "ASC"]] : []), ["rating", "DESC"], ["completedJobs", "DESC"], ["createdAt", "DESC"]] as any;
      if (!conAjuste) {
        const { count, rows } = await User.findAndCountAll({ where, attributes: ATRIBUTOS, order: orden, offset: (page - 1) * limit, limit });
        return { count, rows, ajustes: new Map() };
      }
      // Con datos de quien busca se ordenan en memoria los mejores candidatos por relevancia y puntuación (hasta un tope) y se corta la página después.
      const [count, candidatos] = await Promise.all([
        User.count({ where }),
        User.findAll({
          where,
          attributes: [...ATRIBUTOS, "availabilitySchedule", "isAvailabilityPublic", ...(relevancia ? [[relevancia, "relevancia"]] : [])] as any,
          order: orden,
          limit: MAXIMO_DE_CANDIDATOS_A_ORDENAR,
        }),
      ]);
      const rubros = rubro && esRubroValido(rubro) ? [rubro] : [...new Set(busqueda.grupos.flatMap((g) => g.rubros))];
      const precios = criterios.presupuesto ? await preciosHabituales(candidatos.map((u: any) => String(u.id)), rubros) : new Map<string, number>();
      const filas = candidatos.map((u: any, posicion) => ({
        u,
        posicion,
        ajuste: ajusteDeUnCandidato(
          { zonas: u.workZones, horario: { publico: u.isAvailabilityPublic === true, tramos: u.availabilitySchedule?.slots }, precioHabitual: precios.get(String(u.id)) ?? null },
          criterios,
        ),
        relevancia: Number(u.getDataValue("relevancia") ?? 0),
        rating: Number(u.rating) || 0,
        completedJobs: Number(u.completedJobs) || 0,
      }));
      filas.sort((a, b) => compararPorAjuste(a, b) || a.posicion - b.posicion);
      const pagina = filas.slice((page - 1) * limit, page * limit);
      return { count, rows: pagina.map((f) => f.u), ajustes: new Map(pagina.map((f) => [String(f.u.id), f.ajuste])) };
    };
    let resultado = await consultar(interpretarBusqueda(q, { corregir: false }));
    let corregida: string | null = null;
    if (q && resultado.count === 0) {
      const conCorreccion = interpretarBusqueda(q);
      if (conCorreccion.corregida) {
        const segundo = await consultar(conCorreccion);
        if (segundo.count > 0) { resultado = segundo; corregida = conCorreccion.corregida; }
      }
    }
    const { count, rows, ajustes } = resultado;
    // Medición sin personas: cuántas búsquedas, cuántas sin resultado, cuántas corregidas y cuánto tardaron (`/admin/metricas`), y qué texto se confirmó (Política de privacidad 1.8).
    // Un listado sin texto no es una búsqueda.
    if (q) void anotarBusqueda({ tipo: "perfiles", sinResultados: count === 0, corregida: corregida !== null, ms: Date.now() - inicioDeLaBusqueda, texto: confirmada ? q : null });

    res.json({
      success: true,
      users: rows.map((u: any) => ({
        id: u.id,
        name: u.name,
        username: u.username,
        avatar: u.avatar,
        rating: u.rating,
        reviewsCount: u.reviewsCount,
        completedJobs: u.completedJobs,
        role: u.role,
        profession: u.profession,
        // Solo la ciudad y la provincia: la calle y el número no salen.
        city: u.address?.city || null,
        state: u.address?.state || null,
        rubros: (u.workCategories || []).map((id: string) => ({ id, label: etiquetaDeRubro(id) })),
        workAnyCategory: !!u.workAnyCategory,
        workZones: zonasPublicas(u.workZones),
        workRadiusKm: u.workRadiusKm ?? null,
        membershipTier: u.membershipTier,
        hasMembership: u.hasMembership,
        isPremiumVerified: u.isPremiumVerified,
        hasFamilyPlan: u.hasFamilyPlan,
        // Solo lo que cumple, y solo si quien busca lo pidió: nunca una distancia ni un precio (la zona marcada en el mapa y los precios no salen).
        ...(conAjuste ? (() => {
          const a = ajustes.get(String(u.id));
          return { ajuste: { enZona: !!criterios.punto && a?.enZona === true, dentroDelPresupuesto: a?.presupuesto === "entra", disponibleEseDia: a?.disponible === true } };
        })() : {}),
      })),
      pagination: { page, limit, total: count, pages: Math.ceil(count / limit) },
      // Lo que se entendió cuando se corrigió un error de tipeo («Mostramos resultados para electricista»); `null` si se buscó tal cual.
      busqueda: { corregida },
      // Con qué datos de quien busca se ordenó (para que la pantalla lo diga).
      orden: { cercania: !!criterios.punto, presupuesto: !!criterios.presupuesto, disponibilidad: !!criterios.dia },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || "Error del servidor" });
  }
});

// @route   GET /api/users/search
// @desc    Search users by name, username
// @access  Public
router.get("/search", async (req: Request, res: Response): Promise<void> => {
  try {
    const query = (req.query.q as string)?.trim();
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 10;
    const offset = (page - 1) * limit;

    if (!query || query.length < 2) {
      res.json({
        success: true,
        users: [],
        pagination: { page, limit, total: 0, pages: 0 },
      });
      return;
    }

    // Sin tildes ni mayúsculas y sin la «@» de «@usuario» (condicionDeNombre): «jose» encuentra «José». Un texto que queda vacío (solo «@») no busca a nadie.
    const porNombre = condicionDeNombre(query, ['"User"."name"', '"User"."username"']);
    if (!porNombre) {
      res.json({ success: true, users: [], pagination: { page, limit, total: 0, pages: 0 } });
      return;
    }

    const { count, rows: users } = await User.findAndCountAll({
      where: {
        [Op.and]: [porNombre, { isBanned: false }],
      },
      attributes: ['id', 'name', 'username', 'avatar', 'bio', 'rating', 'reviewsCount', 'completedJobs', 'membershipTier', 'hasMembership', 'isPremiumVerified', 'hasFamilyPlan'],
      order: [['completedJobs', 'DESC'], ['rating', 'DESC']],
      offset,
      limit,
    });

    res.json({
      success: true,
      users: users.map(user => ({
        id: user.id,
        name: user.name,
        username: user.username,
        avatar: user.avatar,
        bio: user.bio,
        rating: user.rating,
        reviewsCount: user.reviewsCount,
        completedJobs: user.completedJobs,
        membershipTier: user.membershipTier,
        hasMembership: user.hasMembership,
        isPremiumVerified: user.isPremiumVerified,
        hasFamilyPlan: user.hasFamilyPlan,
      })),
      pagination: {
        page,
        limit,
        total: count,
        pages: Math.ceil(count / limit),
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   GET /api/users/u/:username
// @desc    Get public user profile by username
// @access  Public
router.get("/u/:username", async (req: Request, res: Response): Promise<void> => {
  try {
    const username = req.params.username.toLowerCase();

    const user = await User.findOne({
      where: { username },
      attributes: {
        exclude: ['password', 'twoFactorSecret', 'twoFactorBackupCodes', 'bankingInfo', 'notificationPreferences', 'dni']
      }
    });

    if (!user) {
      res.status(404).json({
        success: false,
        message: "Usuario no encontrado",
      });
      return;
    }

    res.json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        // Sin email ni phone: perfil publico, sin login. Ver nota en GET /:id.
        avatar: user.avatar,
        coverImage: (user as any).coverImage,
        bio: user.bio,
        rating: user.rating,
        workQualityRating: user.workQualityRating,
        workerRating: user.workerRating,
        contractRating: user.contractRating,
        reviewsCount: user.reviewsCount,
        workQualityReviewsCount: user.workQualityReviewsCount,
        workerReviewsCount: user.workerReviewsCount,
        contractReviewsCount: user.contractReviewsCount,
        puntualidadRating: user.puntualidadRating,
        presencialidadRating: user.presencialidadRating,
        comoPersonaRating: user.comoPersonaRating,
        precioJustoRating: user.precioJustoRating,
        calidadTrabajoRating: user.calidadTrabajoRating,
        profesionalidadRating: user.profesionalidadRating,
        doerRating: user.doerRating,
        doerReviewsCount: user.doerReviewsCount,
        clientRating: user.clientRating,
        clientReviewsCount: user.clientReviewsCount,
        ratingBreakdown: user.ratingBreakdown,
        completedJobs: user.completedJobs,
        role: user.role,
        isVerified: user.isVerified,
        membershipTier: user.membershipTier,
        hasMembership: user.hasMembership,
        isPremiumVerified: user.isPremiumVerified,
        hasFamilyPlan: user.hasFamilyPlan,
        workCategories: user.workCategories,
        workAnyCategory: user.workAnyCategory,
        workZones: zonasPublicas(user.workZones),
        workRadiusKm: user.workRadiusKm,
        city: user.address?.city || null,
        createdAt: user.createdAt,
        cancellationMarkUntil: marcaVigente((user as any).cancellationMarkUntil),
        // El horario disponible, solo si la persona lo hizo público (y sin los motivos de sus excepciones).
        ...horarioParaElPerfilPublico(user as any),
        // Experiencia y currículum: solo si la persona los muestra (engranaje del perfil); del currículum, solo si hay uno.
        ...experienciaParaElPerfilPublico(user as any),
        profession: user.profession,
        licenseNumber: user.licenseNumber,
        licenseCategory: user.licenseCategory,
        licenseCertNumber: user.licenseCertNumber,
        // La referencia del archivo (encriptado) nunca sale por una ruta pública: sólo si hay uno cargado. Los archivos se piden
        // por GET /api/users/:id/license-document/:lado, que decide quién puede verlos.
        hasLicenseDocument: !!(user.licenseDocumentUrl || (user as any).licenseDocumentBackUrl),
        licenseVerified: user.licenseVerified,
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   GET /api/users/:id/profile
// @desc    Get public user profile by ID
// @access  Public
router.get("/:id/profile", dataMinimizationMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.params.id;

    const user = await User.findByPk(userId, {
      attributes: {
        exclude: ['password', 'twoFactorSecret', 'twoFactorBackupCodes', 'bankingInfo', 'notificationPreferences', 'dni']
      }
    });

    if (!user) {
      res.status(404).json({
        success: false,
        message: "Usuario no encontrado",
      });
      return;
    }

    res.json({
      success: true,
      data: {
        id: user.id,
        name: user.name,
        username: user.username,
        // email y phone se quedan SOLO para el dueño y admins: este endpoint
        // pasa por dataMinimizationMiddleware, que los saca para el resto.
        email: user.email,
        avatar: user.avatar,
        coverImage: (user as any).coverImage,
        bio: user.bio,
        location: user.address,
        cancellationMarkUntil: marcaVigente((user as any).cancellationMarkUntil),
        rating: user.rating,
        workQualityRating: user.workQualityRating,
        workerRating: user.workerRating,
        contractRating: user.contractRating,
        reviewsCount: user.reviewsCount,
        jobsCompleted: user.completedJobs,
        contractsCompleted: (user as any).completedContracts,
        role: user.role,
        isVerified: user.isVerified,
        membershipType: user.membershipTier || 'free',
        skills: (user as any).skills || [],
        phone: user.phone,
        createdAt: user.createdAt,
        // Antes mandaba el horario entero, con los motivos de las excepciones: solo salen los tramos.
        ...horarioParaElPerfilPublico(user as any),
        // Experiencia y currículum (la app lee el perfil por esta ruta): solo si la persona los muestra; del currículum, solo si hay uno.
        ...experienciaParaElPerfilPublico(user as any),
        profession: user.profession,
        licenseNumber: user.licenseNumber,
        licenseCategory: user.licenseCategory,
        licenseCertNumber: user.licenseCertNumber,
        // La referencia del archivo (encriptado) nunca sale por una ruta pública: sólo si hay uno cargado. Los archivos se piden
        // por GET /api/users/:id/license-document/:lado, que decide quién puede verlos.
        hasLicenseDocument: !!(user.licenseDocumentUrl || (user as any).licenseDocumentBackUrl),
        licenseVerified: user.licenseVerified,
        insuranceVerified: user.insuranceVerified,
        phoneVerified: user.phoneVerified,
        dniVerified: user.dniVerified,
        credibility: user.getCredibilityInfo({ exigeTelefono: await telefonoCuentaParaLaCredibilidad() }),
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   GET /api/users/:id/completed-by-category
// @desc    Get user's completed jobs grouped by category with average ratings
// @access  Public
/**
 * Entrega un archivo de la matrícula (desencriptado al vuelo).
 * GET /api/users/:id/license-document/:lado   (lado = front | back)
 *
 * Lo ven: el dueño, administración, y el cliente que ya tiene un contrato con él (una vez que ambas partes se
 * encuentran, para que pueda verificar la matrícula por su cuenta). Cualquier otro: 403. Falla cerrado.
 * La sesión es la de siempre (cookie httpOnly o Bearer), así que un <img> o un enlace del navegador la manda solo.
 */
router.get("/:id/license-document/:lado", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const lado = req.params.lado;
    if (lado !== "front" && lado !== "back") {
      res.status(400).json({ success: false, message: "El lado tiene que ser front o back" });
      return;
    }
    const dueno: any = await User.findByPk(req.params.id, { attributes: ["id", "email", "licenseDocumentUrl", "licenseDocumentBackUrl"] });
    if (!dueno) {
      res.status(404).json({ success: false, message: "Usuario no encontrado" });
      return;
    }
    if (!(await puedeVerLosArchivosDeLaMatricula(req.user as any, String(dueno.id)))) {
      res.status(403).json({ success: false, message: "No tenés permiso para ver este archivo" });
      return;
    }
    const ref = lado === "front" ? dueno.licenseDocumentUrl : dueno.licenseDocumentBackUrl;
    if (!ref) {
      res.status(404).json({ success: false, message: "No hay un archivo cargado de ese lado" });
      return;
    }

    let archivo: { datos: Buffer; mime: string };
    try {
      archivo = await leerArchivoDeMatricula(ref);
    } catch (error: any) {
      console.error("[matrícula] no se pudo leer el archivo de", dueno.id, "-", error?.message);
      res.status(404).json({ success: false, message: "El archivo no está disponible" });
      return;
    }

    // Quien no es el dueño deja constancia: es un dato sensible y después hay que poder reconstruir quién lo miró.
    if (String(req.user!.id) !== String(dueno.id)) {
      await logEvento({
        action: "LICENSE_DOCUMENT_VIEWED",
        actor: `user:${req.user!.id}`,
        category: "user",
        severity: "low",
        description: `${(req.user as any).email} vio ${lado === "front" ? "el frente" : "el reverso"} de la matrícula de ${dueno.email}`,
        performedBy: String(req.user!.id),
        targetModel: "User",
        targetId: String(dueno.id),
        targetIdentifier: dueno.email,
        metadata: { lado },
      });
    }

    res.setHeader("Content-Type", archivo.mime);
    res.setHeader("Content-Disposition", `inline; filename="matricula-${lado}.${archivo.mime === "application/pdf" ? "pdf" : archivo.mime.split("/")[1]}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.send(archivo.datos);
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || "Error del servidor" });
  }
});

router.get("/:id/completed-by-category", async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.params.id;

    // Verify user exists
    const user = await User.findByPk(userId);
    if (!user) {
      res.status(404).json({
        success: false,
        message: "Usuario no encontrado",
      });
      return;
    }

    // Get all completed contracts for this user as doer. El perfil es público: con RLS un contrato es de sus dos partes, así que esto se lee como sistema.
    const completedContracts = await conSistema(() => Contract.findAll({
      where: {
        doerId: userId,
        status: 'completed',
      },
      include: [
        {
          model: Job,
          as: 'job',
          attributes: ['id', 'category'],
        },
      ],
    }));

    // Get reviews for the completed contracts
    const contractIds = completedContracts.map(c => c.id);
    const reviews = await Review.findAll({
      where: {
        contractId: { [Op.in]: contractIds },
        reviewedId: userId,
        isVisible: { [Op.ne]: false },
      },
      attributes: ['contractId', 'rating', 'workQualityRating'],
    });

    // Create a map of contract reviews
    const reviewsByContract: Record<string, { rating: number; workQualityRating?: number }> = {};
    reviews.forEach(review => {
      reviewsByContract[review.contractId] = {
        rating: review.rating ?? 0,
        workQualityRating: review.workQualityRating,
      };
    });

    // Group by category and calculate stats
    const categoryStats: Record<string, { count: number; totalRating: number; ratingCount: number }> = {};

    completedContracts.forEach(contract => {
      const category = (contract as any).job?.category || 'otros';

      if (!categoryStats[category]) {
        categoryStats[category] = { count: 0, totalRating: 0, ratingCount: 0 };
      }

      categoryStats[category].count++;

      // Add rating if available
      const review = reviewsByContract[contract.id];
      if (review) {
        const ratingToUse = review.workQualityRating || review.rating;
        if (ratingToUse) {
          categoryStats[category].totalRating += ratingToUse;
          categoryStats[category].ratingCount++;
        }
      }
    });

    // Transform to array with category labels and average ratings
    const categoriesWithStats = Object.entries(categoryStats)
      .map(([categoryId, stats]) => {
        const categoryInfo = JOB_CATEGORIES.find(c => c.id === categoryId);
        return {
          id: categoryId,
          label: categoryInfo?.label || categoryId,
          icon: categoryInfo?.icon || '📋',
          count: stats.count,
          averageRating: stats.ratingCount > 0
            ? Math.round((stats.totalRating / stats.ratingCount) * 10) / 10
            : null,
        };
      })
      .sort((a, b) => b.count - a.count); // Sort by count descending

    res.json({
      success: true,
      categories: categoriesWithStats,
      totalCompleted: completedContracts.length,
    });
  } catch (error: any) {
    console.error("Error fetching completed jobs by category:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// ── Experiencia y currículum del perfil (pedido del dueño, 2026-12-08; regla: shared/perfil/experiencia.ts; Política de privacidad 1.7) ──

/** Lo que la persona cargó, aunque lo tenga oculto (para editarlo desde el engranaje de su perfil). */
router.get("/me/experiencia", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const u: any = await User.findByPk(req.user.id, { attributes: ["id", "showExperience", "profileExperience", "cvFile", "cvUploadedAt"] });
    res.json({
      success: true,
      data: {
        mostrar: !!u?.showExperience,
        experiencia: sanearExperiencia(u?.profileExperience).experiencia,
        curriculum: u?.cvFile ? { subidoEl: u.cvUploadedAt } : null,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: "No pudimos cargar tu experiencia." });
  }
});

/** Guarda si se muestra y/o la lista de puestos. Una lista con un puesto mal cargado no se guarda a medias: se dice qué corregir. */
router.put("/me/experiencia", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const cambios: Record<string, unknown> = {};
    if (req.body?.mostrar !== undefined) cambios.showExperience = req.body.mostrar === true;
    if (req.body?.experiencia !== undefined) {
      if (!Array.isArray(req.body.experiencia)) {
        res.status(400).json({ success: false, code: "EXPERIENCIA_INVALIDA", message: "La experiencia tiene que ser una lista de puestos." });
        return;
      }
      const { experiencia, errores } = sanearExperiencia(req.body.experiencia);
      if (errores.length > 0) {
        res.status(400).json({ success: false, code: "EXPERIENCIA_INVALIDA", message: errores.join(" "), errores });
        return;
      }
      cambios.profileExperience = experiencia;
    }
    if (Object.keys(cambios).length === 0) {
      res.status(400).json({ success: false, code: "SIN_CAMBIOS", message: "No llegó nada para guardar." });
      return;
    }
    await User.update(cambios as any, { where: { id: req.user.id } });
    const u: any = await User.findByPk(req.user.id, { attributes: ["id", "showExperience", "profileExperience", "cvFile", "cvUploadedAt"] });
    res.json({
      success: true,
      data: { mostrar: !!u?.showExperience, experiencia: sanearExperiencia(u?.profileExperience).experiencia, curriculum: u?.cvFile ? { subidoEl: u.cvUploadedAt } : null },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: "No pudimos guardar tu experiencia." });
  }
});

/** Sube (o reemplaza) el currículum: un PDF de hasta 5 MB, comprobado por su contenido. */
router.post("/me/curriculum", protect, (req: AuthRequest, res: Response): void => {
  subirCurriculum(req as any, res as any, async (error?: unknown) => {
    try {
      if (error) {
        res.status(400).json({ success: false, code: "CURRICULUM_INVALIDO", message: motivoDelRechazo(error) });
        return;
      }
      const archivo = (req as any).file as Express.Multer.File | undefined;
      if (!archivo?.buffer) {
        res.status(400).json({ success: false, code: "CURRICULUM_INVALIDO", message: "Elegí un PDF para subir." });
        return;
      }
      const r = await guardarCurriculum(String(req.user.id), archivo.buffer);
      if (!r.ok) {
        res.status(400).json({ success: false, code: "CURRICULUM_INVALIDO", message: (r as { mensaje: string }).mensaje });
        return;
      }
      res.json({ success: true, data: { subidoEl: (r as { subidoEl: Date }).subidoEl } });
    } catch {
      res.status(500).json({ success: false, message: "No pudimos guardar el currículum." });
    }
  });
});

router.delete("/me/curriculum", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    await borrarCurriculum(String(req.user.id));
    res.json({ success: true });
  } catch {
    res.status(500).json({ success: false, message: "No pudimos quitar el currículum." });
  }
});

/**
 * Descarga el currículum de una persona. Con sesión: lo baja cualquiera si la persona tiene la sección a la vista; si la tiene oculta, solo ella.
 * Sale como descarga (nunca se abre dentro de DOAPP) y sin guardarse en cachés compartidas.
 */
router.get("/:id/curriculum", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      res.status(404).json({ success: false, code: "SIN_CURRICULUM", message: "Esta persona no tiene un currículum para descargar." });
      return;
    }
    const persona: any = await conSistema(() => User.findByPk(id, { attributes: ["id", "name", "showExperience", "cvFile"] }));
    const esPropio = String(req.user.id) === id;
    const ruta = rutaDelCurriculum(persona?.cvFile);
    if (!persona || !ruta || (!persona.showExperience && !esPropio) || !fs.existsSync(ruta)) {
      res.status(404).json({ success: false, code: "SIN_CURRICULUM", message: "Esta persona no tiene un currículum para descargar." });
      return;
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${nombreDeLaDescarga(persona.name)}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "sandbox");
    res.setHeader("Cache-Control", "private, no-store");
    fs.createReadStream(ruta).pipe(res);
  } catch {
    res.status(500).json({ success: false, message: "No pudimos descargar el currículum." });
  }
});

/**
 * El enlace al currículum para la APP: el navegador del teléfono no lleva la sesión, así que quien PUEDE descargarlo (la misma regla que la ruta de arriba: con sesión, y
 * si la persona tiene la sección a la vista o es la suya) recibe una dirección firmada que vale 10 minutos y solo para ESE archivo (`firmarArchivo`, como el resto
 * de los archivos privados). Quien no puede, recibe lo mismo que al descargar: 404. El nombre del archivo no sale de acá fuera del enlace firmado.
 */
router.get("/:id/curriculum/enlace", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const sinCurriculum = () => res.status(404).json({ success: false, code: "SIN_CURRICULUM", message: "Esta persona no tiene un currículum para descargar." });
    if (!/^[0-9a-f-]{36}$/i.test(id)) return void sinCurriculum();
    const persona: any = await conSistema(() => User.findByPk(id, { attributes: ["id", "showExperience", "cvFile"] }));
    const esPropio = String(req.user.id) === id;
    const ruta = rutaDelCurriculum(persona?.cvFile);
    if (!persona || !ruta || (!persona.showExperience && !esPropio) || !fs.existsSync(ruta)) return void sinCurriculum();
    const f = firmarArchivo("cv", String(persona.cvFile));
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ success: true, url: `/api/archivo?ruta=${encodeURIComponent(f.ruta)}&firma=${f.firma}&vence=${f.vence}`, venceEnSegundos: SEGUNDOS_DE_UN_ENLACE_FIRMADO });
  } catch {
    res.status(500).json({ success: false, message: "No pudimos preparar el enlace al currículum." });
  }
});

// @route   GET /api/users/:id/completed-jobs
// @desc    Get user's completed jobs with details, optionally filtered by category
// @access  Public
router.get("/:id/completed-jobs", async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.params.id;
    const { category, page = '1', limit = '10' } = req.query;

    // Verify user exists
    const user = await User.findByPk(userId);
    if (!user) {
      res.status(404).json({
        success: false,
        message: "Usuario no encontrado",
      });
      return;
    }

    // `publicados=1`: solo los trabajos que esta persona compartió en su perfil (lo que se muestra ahí). Cada uno trae su publicación.
    // También los que compartió quien la contrató etiquetándola (pedido del dueño, 2026-12-08): el trabajo hecho va en «Trabajados» aunque la publicación
    // sea de la otra parte. Si apagó «que me etiqueten», esos no cuentan (igual que en «Etiquetado»). Una publicación propia gana a la ajena.
    const { trabajosYaCompartidos, trabajosDondeLoEtiquetaron, puedeSerEtiquetado } = await import("../services/etiquetasDePublicaciones.js");
    const compartidos = {
      ...(puedeSerEtiquetado((user as any).notificationPreferences) ? await trabajosDondeLoEtiquetaron(String(userId)) : {}),
      ...(await trabajosYaCompartidos(String(userId))),
    };
    const soloPublicados = req.query.publicados === '1';

    // Build job where clause for category filter
    const jobWhere: any = {};
    if (category && category !== 'all') {
      jobWhere.category = category;
    }

    // Get completed contracts for this user as doer (perfil público: se lee como sistema, ver arriba)
    const { count, rows: contracts } = await conSistema(() => Contract.findAndCountAll({
      where: {
        doerId: userId,
        status: 'completed',
        ...(soloPublicados ? { jobId: Object.keys(compartidos) } : {}),
      },
      include: [
        {
          model: Job,
          as: 'job',
          where: Object.keys(jobWhere).length > 0 ? jobWhere : undefined,
          attributes: ['id', 'title', 'category', 'description', 'price', 'startDate', 'endDate', 'images'],
        },
        {
          model: User,
          as: 'client',
          attributes: ['id', 'name', 'avatar'],
        },
      ],
      order: [['updatedAt', 'DESC']],
      limit: Number(limit),
      offset: (Number(page) - 1) * Number(limit),
    }));

    // Get reviews for these contracts
    const contractIds = contracts.map(c => c.id);
    const reviews = await Review.findAll({
      where: {
        contractId: { [Op.in]: contractIds },
        reviewedId: userId,
        isVisible: { [Op.ne]: false },
      },
      attributes: ['contractId', 'rating', 'workQualityRating', 'comment', 'createdAt'],
      include: [
        {
          model: User,
          as: 'reviewer',
          attributes: ['id', 'name', 'avatar'],
        },
      ],
    });

    // Create a map of reviews by contract
    const reviewsByContract: Record<string, any> = {};
    reviews.forEach(review => {
      reviewsByContract[review.contractId] = review;
    });

    // Format contracts with reviews
    const formattedContracts = contracts.map(contract => {
      const job = (contract as any).job;
      const client = (contract as any).client;
      const review = reviewsByContract[contract.id];
      const categoryInfo = JOB_CATEGORIES.find(c => c.id === job?.category);

      return {
        id: contract.id,
        completedAt: (contract as any).completedAt || contract.updatedAt,
        publicacionId: job ? compartidos[String(job.id)] || null : null,
        price: contract.price,
        job: job ? {
          id: job.id,
          title: job.title,
          category: job.category,
          categoryLabel: categoryInfo?.label || job.category,
          categoryIcon: categoryInfo?.icon || '📋',
          description: job.description?.substring(0, 200),
          image: job.images?.[0] || null,
          startDate: job.startDate,
          endDate: job.endDate,
        } : null,
        client: client ? {
          id: client.id,
          name: client.name,
          avatar: client.avatar,
        } : null,
        review: review ? {
          rating: review.workQualityRating || review.rating,
          comment: review.comment,
          createdAt: review.createdAt,
          reviewer: review.reviewer,
        } : null,
      };
    });

    res.json({
      success: true,
      contracts: formattedContracts,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total: count,
        pages: Math.ceil(count / Number(limit)),
      },
    });
  } catch (error: any) {
    console.error("Error fetching completed jobs:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   GET /api/users/:id
// @desc    Get public user profile by ID (legacy support)
// @access  Public
router.get("/:id", async (req: Request, res: Response): Promise<void> => {
  try {
    const user = await User.findByPk(req.params.id, {
      attributes: {
        exclude: ['password', 'twoFactorSecret', 'twoFactorBackupCodes', 'bankingInfo', 'notificationPreferences', 'dni']
      }
    });

    if (!user) {
      res.status(404).json({
        success: false,
        message: "Usuario no encontrado",
      });
      return;
    }

    res.json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        avatar: user.avatar,
        coverImage: (user as any).coverImage,
        bio: user.bio,
        rating: user.rating,
        workQualityRating: user.workQualityRating,
        workerRating: user.workerRating,
        contractRating: user.contractRating,
        reviewsCount: user.reviewsCount,
        workQualityReviewsCount: user.workQualityReviewsCount,
        workerReviewsCount: user.workerReviewsCount,
        contractReviewsCount: user.contractReviewsCount,
        puntualidadRating: user.puntualidadRating,
        presencialidadRating: user.presencialidadRating,
        comoPersonaRating: user.comoPersonaRating,
        precioJustoRating: user.precioJustoRating,
        calidadTrabajoRating: user.calidadTrabajoRating,
        profesionalidadRating: user.profesionalidadRating,
        doerRating: user.doerRating,
        doerReviewsCount: user.doerReviewsCount,
        clientRating: user.clientRating,
        clientReviewsCount: user.clientReviewsCount,
        ratingBreakdown: user.ratingBreakdown,
        completedJobs: user.completedJobs,
        role: user.role,
        isVerified: user.isVerified,
        membershipTier: user.membershipTier,
        hasMembership: user.hasMembership,
        isPremiumVerified: user.isPremiumVerified,
        hasFamilyPlan: user.hasFamilyPlan,
        workCategories: user.workCategories,
        workAnyCategory: user.workAnyCategory,
        workZones: zonasPublicas(user.workZones),
        workRadiusKm: user.workRadiusKm,
        city: user.address?.city || null,
        // Ni phone ni email: es el perfil PUBLICO y esta ruta no pide login.
        // Los dos se devolvian, mientras el formulario de registro promete que
        // el telefono "no aparece en tu perfil". Lo que se le promete al
        // usuario en el formulario tiene que ser verdad en la API.
        createdAt: user.createdAt,
        // Marca de cancelaciones (T&C 9.4): solo mientras esta vigente. Es
        // publica a proposito: es lo que hace que la escalera funcione.
        cancellationMarkUntil: marcaVigente((user as any).cancellationMarkUntil),
        // El horario disponible, solo si la persona lo hizo público (y sin los motivos de sus excepciones).
        ...horarioParaElPerfilPublico(user as any),
        // Experiencia y currículum: solo si la persona los muestra (engranaje del perfil); del currículum, solo si hay uno.
        ...experienciaParaElPerfilPublico(user as any),
        // La profesión ya era pública en el buscador y en la tarjeta de promoción; el perfil la muestra junto a los rubros.
        profession: user.profession,
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   POST /api/users/:id/track-share
// @desc    Track when a user's profile is shared
// @access  Public (can be called without auth for external shares)
router.post("/:id/track-share", async (req: Request, res: Response): Promise<void> => {
  try {
    const { type, targetUserId } = req.body;

    if (!type || !['copy_link', 'private_message'].includes(type)) {
      res.status(400).json({
        success: false,
        message: "Tipo de share inválido",
      });
      return;
    }

    const user = await User.findByPk(req.params.id);

    if (!user) {
      res.status(404).json({
        success: false,
        message: "Usuario no encontrado",
      });
      return;
    }

    // Update share statistics: sumas hechas por la base, sin guardar el usuario entero (con dos pedidos a la vez uno pisaba al otro, y también pisaba cambios del perfil).
    await User.increment(
      type === 'copy_link' ? { profileSharesCount: 1, profileSharesViaLink: 1 } : { profileSharesCount: 1, profileSharesViaMessage: 1 },
      { where: { id: user.id } },
    );
    await User.update({ lastProfileShareAt: new Date() } as any, { where: { id: user.id } });

    res.json({
      success: true,
      message: "Share registrado",
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   GET /api/users/:id/share-stats
// @desc    Get profile share statistics (for PRO users)
// @access  Private (owner only)
router.get("/:id/share-stats", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    // Decía «Private (owner only)» pero no pedía sesión: cualquiera veía las estadísticas y el plan de cualquier persona (auditoría 2026-11-24).
    if (String(req.user.id) !== String(req.params.id) && !(req.user as any).adminRole) {
      res.status(403).json({ success: false, message: "No tenés permiso para ver estas estadísticas" });
      return;
    }
    const user = await User.findByPk(req.params.id, {
      attributes: [
        'profileSharesCount',
        'profileSharesViaLink',
        'profileSharesViaMessage',
        'lastProfileShareAt',
        'hasMembership',
        'membershipTier',
      ],
    });

    if (!user) {
      res.status(404).json({
        success: false,
        message: "Usuario no encontrado",
      });
      return;
    }

    res.json({
      success: true,
      stats: {
        totalShares: user.profileSharesCount || 0,
        sharesViaLink: user.profileSharesViaLink || 0,
        sharesViaMessage: user.profileSharesViaMessage || 0,
        lastShareAt: user.lastProfileShareAt,
        // Only PRO users get detailed stats
        hasFullAccess: ['pro', 'super_pro'].includes(await getEffectiveTier(user.membershipTier, (user as any).adminRole)),
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

export default router;
