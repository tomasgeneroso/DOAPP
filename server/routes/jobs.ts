import { DONDE_ES_ADMIN } from '../utils/admins.js';
import { logEvento } from "../utils/auditLog.js";
const DIAS_EN_LA_PAPELERA = 30;
import { pagosDeLasPublicaciones } from "../services/pagoDeLaPublicacion.js";
import { ATRIBUTOS_DE_PUNTUACION } from "../services/userRatings.js";
import express, { Request, Response } from "express";
import { body, param, validationResult } from "express-validator";
import { Job } from "../models/sql/Job.model.js";
import { User } from "../models/sql/User.model.js";
import { Payment } from "../models/sql/Payment.model.js";
import { Contract } from "../models/sql/Contract.model.js";
import { Proposal } from "../models/sql/Proposal.model.js";
import { BalanceTransaction } from "../models/sql/BalanceTransaction.model.js";
import { JobTask } from "../models/sql/JobTask.model.js";
import { Notification } from "../models/sql/Notification.model.js";
import { aumentoPagadoEnRevision, describirAumentoPendiente } from "../services/aumentoDePrecio.js";
import { puedeVerLosArchivosDeLaMatricula, presentarArchivosDeLaMatricula } from "../services/matricula.js";
import { Conversation } from "../models/sql/Conversation.model.js";
import { ChatMessage } from "../models/sql/ChatMessage.model.js";
import { protect, requireKyc } from "../middleware/auth.js";
import { requirePostWorkRating } from "../middleware/postWorkRating.js";
import { POLITICAS } from "../../shared/constants/policies.js";
import { optionalAuth } from "../middleware/auth.js";
import { isValidUUID } from "../utils/sanitizer.js";
import { nombreSeguro } from "../utils/archivoSeguro.js";
import { esDireccionDeArchivoPropia } from "../utils/direccionDeArchivo.js";
import { paraQuienMira, ocultarDireccion, ocultarContacto } from "../services/privacidadTrabajo.js";
import type { AuthRequest } from "../types/index.js";
import { socketService } from "../index.js";
import { Op, Sequelize } from 'sequelize';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { cacheService, generateCacheKey } from "../services/cacheService.js";
import { sanearCalle, validarCalleYNumero } from "../../shared/geo/lugares.js";
import { leerTareasDeCreacion, type ResultadoDeTareas } from "../../shared/jobs/tareasDeCreacion.js";
import { contratoAceptadoPorLasDosPartes } from "../../shared/contratos/aceptacion.js";
import tasksRoutes from "./tasks.js";
import { checkAndProcessUserExpiredJobs } from "../jobs/autoCancelExpiredJobs.js";
import { laHoraDeInicioYaPaso } from "../../shared/contratos/inicioYFinDelContrato.js";
import { calculateCommission } from "../services/commissionService.js";
import { publicacionDevuelta } from "../services/creditoDePublicacion.js";
import { elegidosDelTrabajo, situacionDeLaLista } from "../services/listaDeTareas.js";
import { ErrorDeCambio } from "../services/cambiosDeTareas.js";
import {
  columnasAcordadas,
  historialDeCambiosDelTrabajo,
  pedirCambioDelTrabajo,
  responderCambioDelTrabajo,
  retirarPedidoDelTrabajo,
  retirarPedidosDelTrabajoSinSentido,
  situacionDelTrabajo,
} from "../services/cambiosDelTrabajo.js";
import { CAMPOS_QUE_SE_CAMBIAN_DIRECTO, COLUMNAS_QUE_SE_PUEDEN_APLICAR, camposDelTrabajoQueCambian, valorParaComparar } from "../../shared/jobs/cambiosDelTrabajo.js";
import { requisitosNuevos, MOTIVO_REQUISITOS_FIJADOS_AL_CONTRATAR } from "../../shared/jobs/listaDeTareas.js";
import { intentarDevolverPresupuesto } from "../services/presupuestoDelTrabajo.js";
import { canJobsOverlap, getCategoryById } from "../constants/categories.js";
import { escapeIcsText, formatIcsDate, generateCalendarToken, idDelDuenoDelCalendario } from "../utils/calendarIcs.js";
import { conSistema } from "../db/contextoRls.js";
import { situacionesDeTrabajosParaPersona } from "../services/panelDePublicaciones.js";
import { detalleDelPagoDeLaPublicacion } from "../services/detalleDelPagoDeLaPublicacion.js";
import { ErrorResponse } from '../middleware/errorHandler.js';
import { bloqueoParaOperar } from "../services/identidadDeclarada.js";
import { verificacionConDiditActiva } from "../services/didit.js";
import { sanearRubros, sanearPunto, sanearRadio, leerAreasPedidas, puntoEnArea } from "../../shared/perfiles/zonaDeTrabajo.js";
import { algunaEtiquetaContiene } from "../services/etiquetas.js";
import { interpretarBusqueda } from "../../shared/busqueda/tolerancia.js";
import { condicionDeTexto } from "../utils/busquedaTolerante.js";
import { anotarBusqueda } from "../services/registroDeUso.js";
import {
  bloqueoParaCambiarElPrecio,
  contratosVigentesDelTrabajo,
  analizarCambio,
  cambiarElPresupuesto,
  responderElCambio,
  cancelarElPedido,
  pedidoParaQuienMira,
  quitarPostuladosPorCambioDePrecio,
  CambioFrenado,
} from "../services/cambioDePresupuesto.js";
import { efectosDelCambio } from "../../shared/jobs/cambioDePresupuesto.js";
import { ErrorDeDinero } from "../services/controlesDeDinero.js";
import { CATALOGO_DE_PROBLEMAS } from "../../shared/errores/catalogoDeProblemas.js";
import { leerDestino, leerPies, leerMapaDePies, piesDeLasFotos } from "../../shared/jobs/destinoYPies.js";
import { fechaDelPedido } from '../../shared/fechas/zonaArgentina.js';
import { reactivarRequiereRevision } from '../../shared/jobs/reactivarPublicacion.js';
import { motivoDeLugaresACotizar, A_COTIZAR_UN_TRABAJADOR, PRECIO_OBLIGATORIO, MENSAJE_PRECIO_OBLIGATORIO } from '../../shared/jobs/modalidadDePrecio.js';
import { motivoDeCodigoPostalDeOtraProvincia } from '../../shared/geo/provinciaDelCodigoPostal.js';
import { puedeVolverAPublicarse, motivoDelFinFlexibleFueraDePlazo, FIN_FLEXIBLE_FUERA_DE_PLAZO } from '../../shared/jobs/fechaDeFinFlexible.js';

const router = express.Router();

/** La zona del destino es pública: se revisa como el resto del texto (la calle y el número tienen sus propios campos, privados). */
const zonaDelDestino = (valor: unknown): string => {
  const d = leerDestino(valor);
  return d.ok && d.destino ? [d.destino.neighborhood, d.destino.location].filter(Boolean).join(' · ') : '';
};

// Ensure upload directory exists
const JOB_IMAGES_DIR = path.join(process.cwd(), 'uploads', 'job-images');
if (!fs.existsSync(JOB_IMAGES_DIR)) {
  fs.mkdirSync(JOB_IMAGES_DIR, { recursive: true });
}

// Configure multer for job image uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, JOB_IMAGES_DIR);
  },
  filename: (req, file, cb) => {
    cb(null, nombreSeguro(file, 'job-'));
  }
});

const fileFilter = (req: any, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
  // Accept only image files
  if (file.mimetype.startsWith('image/')) {
    cb(null, true);
  } else {
    cb(new ErrorResponse('Solo se permiten archivos de imagen', 400));
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB max
    files: 5 // Max 5 files
  }
});

// Distancia en km entre dos puntos (fórmula de Haversine).
const distanciaEnKm = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
  const rad = (g: number) => (g * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
};

// Normalize location string: remove punctuation and convert to lowercase
const normalizeLocation = (location: string): string => {
  return location
    .toLowerCase()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, '') // Remove punctuation
    .replace(/\s+/g, ' ') // Normalize spaces
    .trim();
};

// @route   GET /api/jobs
// @desc    Obtener todos los trabajos con búsqueda avanzada (las personas se buscan en /api/users/directory y /api/users/search)
// @access  Public
router.get("/", async (req: Request, res: Response): Promise<void> => {
  try {
    const inicioDeLaBusqueda = Date.now();
    const {
      status,
      category,
      minPrice,
      maxPrice,
      limit = "20",
      query: searchQuery,
      location,
      tags,
      sortBy = 'date',
      type, // 'jobs' (default) or 'users'
      client: clientePedido,
      userId: usuarioPedido,
      categories: categoriasPedidas, // rubros del trabajador, separados por coma («Para mí»)
      zones: zonasPedidas, // zonas de trabajo, separadas por |
      areas: areasPedidas, // zonas marcadas en el mapa (círculos y polígonos), ver areasComoTexto
      nearLat,
      nearLng,
      radiusKm,
      acceptsCounterOffers, // spec 008, T5: «1» = solo las que aceptan contraofertas (con otro monto o con una cotización)
    } = req.query;
    const soloConContraofertas = acceptsCounterOffers === '1' || acceptsCounterOffers === 'true';
    // `type=users` CERRADO (2026-12-10, decisión del dueño: «si no se usa, cerralas»): ninguna pantalla buscaba personas por acá. Los perfiles se buscan en
    // `GET /api/users/directory` y por nombre en `GET /api/users/search` (los dos con tolerancia a tildes y mayúsculas).
    if (type === 'users') {
      res.status(410).json({ success: false, code: 'USAR_BUSQUEDA_DE_PERSONAS', message: 'Las personas se buscan con GET /api/users/directory (perfiles) o GET /api/users/search (por nombre).' });
      return;
    }
    // `userId` lo mandan varias pantallas con el mismo sentido que `client`: sólo los trabajos de esa persona.
    const clienteFiltro = clientePedido ?? usuarioPedido;

    // Este listado es PÚBLICO (sin sesión): sólo puede mostrar lo que ya está publicado. Antes `status` se copiaba tal
    // cual a la consulta, así que `?status=draft`, `pending_payment`, `pending_approval` o `cancelled` devolvía los
    // borradores, los trabajos sin pagar y los dados de baja de OTRAS personas (con sus datos); y sin `status`
    // devolvía todo. Los propios se piden en /my-jobs y la administración tiene su listado.
    const ESTADOS_PUBLICOS = ['open', 'in_progress', 'completed'];
    if (status !== undefined && !(typeof status === 'string' && ESTADOS_PUBLICOS.includes(status))) {
      res.status(400).json({
        success: false,
        message: `Estado no válido. Los trabajos publicados están en: ${ESTADOS_PUBLICOS.join(', ')}.`,
      });
      return;
    }
    // Sin `status` se devuelven todos los estados PÚBLICOS (lo que ya mostraba), nunca los privados.
    const estadoPedido: string | undefined = typeof status === 'string' ? status : undefined;
    // Tope del resultado: antes se cargaban TODOS los trabajos de la base y recién después se cortaba en memoria.
    const limiteSolicitado = Number.parseInt(String(limit), 10);
    const limiteFinal = Number.isFinite(limiteSolicitado) && limiteSolicitado > 0 ? Math.min(limiteSolicitado, 500) : 20;

    // Generate cache key for this request
    const cacheKey = generateCacheKey('jobs:search', {
      status: estadoPedido ?? 'publicos', category, minPrice, maxPrice, limit: limiteFinal, searchQuery, location, tags, sortBy, clienteFiltro,
      categoriasPedidas, zonasPedidas, areasPedidas, nearLat, nearLng, radiusKm, soloConContraofertas,
    });

    // Check cache first (cache for 60 seconds for search results)
    // Medición sin texto ni personas (`/admin/metricas`): solo una búsqueda de trabajos con texto cuenta, también la que sale de la caché.
    const esBusquedaDeTrabajos = typeof searchQuery === 'string' && searchQuery.trim() !== '';
    const contarBusqueda = (cantidad: number) => {
      // El texto solo se guarda si la persona confirmó la búsqueda (botón o Enter), sin persona ni dirección de internet (Política de privacidad 1.8).
      if (esBusquedaDeTrabajos) void anotarBusqueda({ tipo: 'trabajos', sinResultados: cantidad === 0, ms: Date.now() - inicioDeLaBusqueda, texto: String(req.query.guardar) === '1' ? String(searchQuery) : null });
    };

    const cachedResult = cacheService.get(cacheKey);
    if (cachedResult) {
      contarBusqueda(Array.isArray((cachedResult as any).jobs) ? (cachedResult as any).jobs.length : 1);
      res.json(cachedResult);
      return;
    }

    // Zonas del «Para mí»: nombres de lugares y/o un punto con su radio en km.
    const zonasBuscadas: string[] = typeof zonasPedidas === 'string'
      ? zonasPedidas.split('|').map((z) => normalizeLocation(z)).filter((z) => z.length >= 2).slice(0, 12)
      : [];
    const punto = sanearPunto(nearLat, nearLng);
    const radio = sanearRadio(radiusKm);
    const areasBuscadas = leerAreasPedidas(areasPedidas);
    const hayFiltroDeZona = zonasBuscadas.length > 0 || (!!punto && !!radio) || areasBuscadas.length > 0;

    const query: any = {};
    // Cada grupo de condiciones "una u otra" va en su propio elemento de Op.and: antes la búsqueda de texto
    // reemplazaba a la condición de "no vencida" (las dos usaban query[Op.or]) y una búsqueda con status=open
    // devolvía también trabajos abiertos con la fecha de fin ya pasada.
    const condiciones: any[] = [];

    // Status filter
    query.status = estadoPedido ?? { [Op.in]: ESTADOS_PUBLICOS };

    // If filtering by "open" status, also exclude jobs with past end dates
    if (estadoPedido === 'open') {
      condiciones.push({
        [Op.or]: [
          // Jobs without end date (flexible)
          { endDate: null },
          // Jobs with end date in the future
          { endDate: { [Op.gte]: new Date() } },
        ],
      });
    }

    // Los trabajos de una persona (lo usa el chat para ver los de quien le escribe). Antes este parámetro se
    // ignoraba y devolvía los de todos.
    if (typeof clienteFiltro === 'string') {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clienteFiltro)) {
        res.status(400).json({ success: false, message: 'client no es un identificador válido' });
        return;
      }
      query.clientId = clienteFiltro;
    }

    // Category filter
    if (category) {
      query.category = category;
    } else if (typeof categoriasPedidas === 'string' && categoriasPedidas.trim()) {
      // «Para mí»: solo los rubros que existen (lo que no es un rubro se ignora).
      const ids = sanearRubros(categoriasPedidas.split(','));
      if (ids.length > 0) query.category = { [Op.in]: ids };
    }

    // Spec 008, T5: filtro «acepta contraofertas». Sin tildar, todas.
    if (soloConContraofertas) query.allowCounterOffers = true;

    // Price range filter (Sequelize syntax)
    if (minPrice || maxPrice) {
      query.price = {};
      if (minPrice) query.price[Op.gte] = Number(minPrice);
      if (maxPrice) query.price[Op.lte] = Number(maxPrice);
    }

    // Text search (title, description, summary) - Sequelize ILIKE for PostgreSQL
    if (searchQuery && typeof searchQuery === 'string') {
      // Búsqueda tolerante (informe de staging, 2026-12-10): sin tildes, con errores de tipeo y con los sinónimos del oficio («plomero» encuentra «Arreglo de pérdida» de la
      // categoría Plomería). Los comodines de LIKE que escriba quien busca son texto, no patrón: "100%" no tiene que significar "todo" (lo escapa `condicionDeTexto`).
      const tolerante = condicionDeTexto(interpretarBusqueda(searchQuery), {
        columnas: ['"Job"."title"', '"Job"."summary"', '"Job"."description"'],
        columnaDeCategoria: 'category',
      });
      condiciones.push({
        [Op.or]: [
          ...(tolerante ? [tolerante] : []),
          // También por etiqueta («#plomería» o «plomeria»).
          algunaEtiquetaContiene('Job', searchQuery),
        ],
      });
    }
    if (condiciones.length > 0) query[Op.and] = condiciones;

    // Location - will be handled with post-processing for normalized matching
    // Just ensure location exists (not null/empty)
    if (location && typeof location === 'string') {
      query.location = { [Op.ne]: null };
    }

    // Tags filter (match any of the provided tags) - use overlap for PostgreSQL arrays
    if (tags) {
      const tagsArray = typeof tags === 'string' ? tags.split(',') : tags;
      if (Array.isArray(tagsArray) && tagsArray.length > 0) {
        query.tags = { [Op.overlap]: tagsArray };
      }
    }

    // Determine sort order based on sortBy parameter
    let sortOrder: any = [['createdAt', 'DESC']]; // default

    if (sortBy === 'budget-asc') {
      sortOrder = [['price', 'ASC']];
    } else if (sortBy === 'budget-desc') {
      sortOrder = [['price', 'DESC']];
    }
    // «Más cercanos» (antes la pantalla lo ofrecía y el servidor lo ignoraba): se ordena en memoria por la distancia al punto de quien busca. Sin ese punto no hay desde dónde
    // medir y queda por fecha. Los que no tienen ubicación en el mapa van al final.
    const ordenarPorCercania = sortBy === 'proximity' && !!punto;

    // Debug: Log the query being executed
    console.log('📝 Jobs query:', JSON.stringify(query, (key, value) => {
      // Handle Sequelize symbols
      if (typeof value === 'symbol') return value.toString();
      return value;
    }, 2));

    let jobs = await Job.findAll({
      where: query,
      include: [
        {
          model: User,
          as: 'client',
          attributes: ['id', 'name', 'avatar', 'rating', 'reviewsCount']
        },
        {
          model: User,
          as: 'doer',
          attributes: ['id', 'name', 'avatar', 'rating', 'reviewsCount'],
          required: false // LEFT JOIN (doer can be null)
        }
      ],
      order: sortOrder,
      // En SQL cuando se puede. Con filtro de ubicación hay que traer candidatos y filtrar en memoria (la
      // normalización no se puede hacer en la consulta), pero con un techo: antes se traía toda la tabla.
      limit: (location && typeof location === 'string') || hayFiltroDeZona || ordenarPorCercania ? 2000 : limiteFinal,
    });

    // Apply location filter with normalization if provided
    if (location && typeof location === 'string') {
      const normalizedSearchLocation = normalizeLocation(location);
      jobs = jobs.filter((job: any) => {
        if (!job.location) return false;
        const normalizedJobLocation = normalizeLocation(job.location);
        return normalizedJobLocation.includes(normalizedSearchLocation);
      });
    }

    // «Para mí» por zona: el trabajo está en alguna de mis zonas (el nombre aparece en su ubicación) O dentro de mi radio (distancia real entre los puntos). Cualquiera de las dos sirve.
    if (hayFiltroDeZona) {
      jobs = jobs.filter((job: any) => {
        const lugar = job.location ? normalizeLocation(String(job.location)) : '';
        if (zonasBuscadas.some((z) => lugar.includes(z))) return true;
        if (punto && radio && Number.isFinite(Number(job.latitude)) && Number.isFinite(Number(job.longitude))) {
          if (distanciaEnKm(punto.lat, punto.lng, Number(job.latitude), Number(job.longitude)) <= radio) return true;
        }
        // Zonas marcadas en el mapa (círculos y polígonos): el trabajo cae adentro de alguna.
        if (areasBuscadas.length > 0 && Number.isFinite(Number(job.latitude)) && Number.isFinite(Number(job.longitude))) {
          return areasBuscadas.some((a) => puntoEnArea(Number(job.latitude), Number(job.longitude), a));
        }
        return false;
      });
    }

    if (ordenarPorCercania && punto) {
      const km = (job: any): number => {
        const lat = Number(job.latitude);
        const lng = Number(job.longitude);
        return job.latitude !== null && job.longitude !== null && Number.isFinite(lat) && Number.isFinite(lng) ? distanciaEnKm(punto.lat, punto.lng, lat, lng) : Infinity;
      };
      const medidos = jobs.map((job: any, posicion: number) => ({ job, posicion, km: km(job) }));
      medidos.sort((a, b) => (a.km === b.km ? a.posicion - b.posicion : a.km - b.km));
      jobs = medidos.map((m) => m.job);
    }

    // Apply limit after filtering
    jobs = jobs.slice(0, limiteFinal);

    // A objetos planos: las instancias de Sequelize no se serializan solas
    const plainJobs = jobs.map(job => {
      // Listado publico y cacheado por consulta, no por usuario: nadie necesita
      // la direccion exacta en una lista. Se saca siempre.
      const jobData = ocultarDireccion(ocultarContacto(job.toJSON() as any));
      // Ensure clientId is included at root level for filtering
      if (!jobData.clientId && job.clientId) {
        jobData.clientId = job.clientId;
      }
      // Convert numeric strings to numbers for frontend compatibility
      if (jobData.price) jobData.price = parseFloat(jobData.price);
      if (jobData.publicationAmount) jobData.publicationAmount = parseFloat(jobData.publicationAmount);
      if (jobData.client?.rating) jobData.client.rating = parseFloat(jobData.client.rating);
      if (jobData.doer?.rating) jobData.doer.rating = parseFloat(jobData.doer.rating);
      return jobData;
    });

    const response = {
      success: true,
      count: plainJobs.length,
      jobs: plainJobs,
    };

    // Cache the result for 60 seconds
    cacheService.set(cacheKey, response, 60);

    contarBusqueda(plainJobs.length);
    res.json(response);
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   POST /api/jobs/check-expired
// @desc    Check and process expired jobs for the current user (triggers notifications)
// @access  Private
router.post("/check-expired", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const expiredCount = await checkAndProcessUserExpiredJobs(req.user.id);

    res.json({
      success: true,
      expiredJobsProcessed: expiredCount,
      message: expiredCount > 0
        ? `Se procesaron ${expiredCount} trabajos expirados`
        : 'No hay trabajos expirados para procesar'
    });
  } catch (error: any) {
    console.error('❌ Error checking expired jobs:', error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   GET /api/jobs/my-jobs/papelera
// @desc    Los trabajos que eliminé en los últimos 30 días (después dejan de verse para mí; el equipo los guarda siempre)
// @access  Private
router.get("/my-jobs/papelera", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const desde = new Date(Date.now() - DIAS_EN_LA_PAPELERA * 86_400_000);
    const eliminados = await Job.findAll({
      where: { clientId: req.user.id, deletedAt: { [Op.gte]: desde } } as any,
      paranoid: false,
      attributes: ['id', 'title', 'price', 'category', 'status', 'deletedAt'],
      order: [['deletedAt', 'DESC']],
      limit: 200,
    });
    res.json({
      success: true,
      dias: DIAS_EN_LA_PAPELERA,
      jobs: eliminados.map((j) => {
        const eliminadoEl = new Date(j.deletedAt as Date);
        const hastaEl = new Date(eliminadoEl.getTime() + DIAS_EN_LA_PAPELERA * 86_400_000);
        return { id: j.id, title: j.title, price: Number(j.price) || 0, category: j.category, status: j.status, eliminadoEl, dejaDeVerseEl: hastaEl };
      }),
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || "Error del servidor" });
  }
});

// @route   GET /api/jobs/my-jobs
// @desc    Get all jobs posted by the authenticated user
// @access  Private
router.get("/my-jobs", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    console.log('🔍 /my-jobs called by user:', req.user?.id, req.user?.email);

    // Check for expired jobs and process them immediately (don't wait for cron)
    // This ensures user sees notifications as soon as they check their jobs
    const expiredCount = await checkAndProcessUserExpiredJobs(req.user.id);
    if (expiredCount > 0) {
      console.log(`⚠️ Processed ${expiredCount} expired jobs for user ${req.user.id}`);
    }

    const jobs = await Job.findAll({
      where: { clientId: req.user.id },
      order: [['createdAt', 'DESC']]
    });

    console.log(`✅ Found ${jobs.length} jobs for user ${req.user.id}`);

    // Get proposal counts for all jobs
    const jobIds = jobs.map(j => j.id);
    const proposalCounts = await Proposal.findAll({
      attributes: [
        'jobId',
        [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']
      ],
      where: { jobId: { [Op.in]: jobIds } },
      group: ['jobId']
    });

    // Create a map of jobId -> proposalCount
    const countMap = new Map<string, number>();
    proposalCounts.forEach((p: any) => {
      countMap.set(p.jobId, parseInt(p.get('count'), 10));
    });

    // En qué está cada trabajo dicho para quien lo publicó: el mismo estado que ve el equipo (regla del dueño, 2026-11-12: «todo debe estar con los mismos estados»).
    const situaciones = await situacionesDeTrabajosParaPersona(jobIds.map(String), String(req.user.id));

    // El pago de la publicación de cada trabajo (para «Subir comprobante»): antes iba `payment: null` y el botón nunca aparecía.
    const pagosDeLasPublicaciones_ = await pagosDeLasPublicaciones(jobs as any, String(req.user.id));

    // Add proposal counts to jobs
    const jobsWithCounts = jobs.map(job => ({
      ...job.toJSON(),
      proposalCount: countMap.get(job.id) || 0,
      payment: pagosDeLasPublicaciones_.get(String(job.id)) ?? null,
      situacion: situaciones.get(String(job.id)) ?? null,
    }));

    res.json({
      success: true,
      jobs: jobsWithCounts,
    });
  } catch (error: any) {
    console.error('❌ Error fetching my jobs:', error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   GET /api/jobs/:id/payment-details
// @desc    «Detalles del pago» de MI publicación: monto, comisión, método y cuándo y cómo se aprobó el pago y el trabajo (automático o por un administrador)
// @access  Private (solo quien publicó el trabajo; el equipo usa /api/admin/jobs/:id/payment)
router.get("/:id/payment-details", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const job = await Job.findByPk(req.params.id);
    if (!job || String(job.clientId) !== String(req.user.id)) {
      res.status(404).json({ success: false, message: "Trabajo no encontrado" });
      return;
    }
    const { detalle } = await detalleDelPagoDeLaPublicacion(job, { verNombres: false });
    res.json({ success: true, data: { detalle } });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || "Error del servidor" });
  }
});

// Helper function to get tasks with unlock status
const getTasksWithStatus = async (jobId: string): Promise<any[]> => {
  try {
    // Simple query without includes for reliability
    const tasks = await JobTask.findAll({
      where: { jobId },
      order: [['orderIndex', 'ASC']],
    });

    // Batch-fetch all referenced users in a single query
    const userIds = [...new Set([
      ...tasks.map(t => t.createdById).filter(Boolean),
      ...tasks.map(t => t.completedById).filter(Boolean),
    ])] as string[];
    const users = userIds.length > 0
      ? await User.findAll({ where: { id: userIds }, attributes: ['id', 'name', 'avatar'] })
      : [];
    const userMap = Object.fromEntries(users.map(u => [u.id, u.toJSON()]));

    const tasksWithData = tasks.map(task => {
      const taskData = task.toJSON() as any;
      taskData.isUnlocked = task.isUnlocked(tasks);
      taskData.createdBy = task.createdById ? (userMap[task.createdById] || null) : null;
      taskData.completedBy = task.completedById ? (userMap[task.completedById] || null) : null;
      return taskData;
    });

    return tasksWithData;
  } catch (error: any) {
    console.error(`❌ Error getting tasks for job ${jobId}:`, error.message);
    return [];
  }
};

// @route   GET /api/jobs/my-active-tasks
// @desc    Get all active tasks for jobs where user is a worker (for "Work in Progress" section)
// @access  Private
router.get("/my-active-tasks", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user.id;

    // Validate userId
    if (!userId) {
      res.json({
        success: true,
        jobs: [],
        totalJobs: 0,
      });
      return;
    }

    // Find all jobs where user is a worker (doer)
    const jobsAsDoer = await Job.findAll({
      where: {
        status: 'in_progress',
        doerId: userId
      },
      include: [
        {
          model: User,
          as: 'client',
          attributes: ['id', 'name', 'avatar']
        }
      ]
    });

    // For selectedWorkers, we handle it in-memory to avoid JSONB/UUID issues
    const jobsWithSelectedWorkers = await Job.findAll({
      where: {
        status: 'in_progress',
        [Op.or]: [
          { doerId: null },
          { doerId: { [Op.ne]: userId } }
        ]
      },
      include: [
        {
          model: User,
          as: 'client',
          attributes: ['id', 'name', 'avatar']
        }
      ]
    });

    // Filter jobs where user is in selectedWorkers
    const jobsFromSelectedWorkers = jobsWithSelectedWorkers.filter(job => {
      if (!job.selectedWorkers || !Array.isArray(job.selectedWorkers)) return false;
      return job.selectedWorkers.includes(userId);
    });

    // Combine without duplicates
    const jobsAsWorker = [...jobsAsDoer];
    for (const job of jobsFromSelectedWorkers) {
      if (!jobsAsWorker.some(j => j.id === job.id)) {
        jobsAsWorker.push(job);
      }
    }

    // Also find jobs through active contracts
    const activeContracts = await Contract.findAll({
      where: {
        doerId: userId,
        status: { [Op.in]: ['active', 'in_progress'] }
      },
      include: [
        {
          model: Job,
          as: 'job',
          include: [
            {
              model: User,
              as: 'client',
              attributes: ['id', 'name', 'avatar']
            }
          ]
        }
      ]
    });

    // Combine job IDs
    const jobIds = new Set<string>();
    jobsAsWorker.forEach(job => jobIds.add(job.id));
    activeContracts.forEach(contract => {
      if (contract.jobId) jobIds.add(contract.jobId);
    });

    if (jobIds.size === 0) {
      res.json({
        success: true,
        jobs: [],
        totalJobs: 0,
      });
      return;
    }

    // Get all tasks for these jobs
    const result = [];

    for (const jobId of jobIds) {
      const job = await Job.findByPk(jobId, {
        include: [
          {
            model: User,
            as: 'client',
            attributes: ['id', 'name', 'avatar']
          }
        ]
      });

      if (!job) continue;

      const tasks = await getTasksWithStatus(jobId);
      const progress = JobTask.getProgressPercentage(tasks);

      // El contrato DE ESTA PERSONA en el trabajo y si ya confirmó: en un trabajo de varios lugares cada trabajador tiene el suyo y la tarjeta tiene que dejar de ofrecer
      // «Completé el trabajo» cuando ya lo dijo (pedido del dueño, 2026-11-21: el botón seguía igual después de confirmar).
      const miContrato: any = await Contract.findOne({
        where: { jobId: job.id, doerId: userId, status: { [Op.notIn]: ['cancelled', 'rejected'] } } as any,
        attributes: ['id', 'status', 'doerConfirmed', 'clientConfirmed', 'endDate'],
        order: [['createdAt', 'DESC']],
      });

      if (tasks.length > 0) {
        result.push({
          job: {
            id: job.id,
            title: job.title,
            status: job.status,
            client: job.client,
          },
          miContrato: miContrato
            ? {
                id: String(miContrato.id),
                status: miContrato.status,
                doerConfirmed: Boolean(miContrato.doerConfirmed),
                clientConfirmed: Boolean(miContrato.clientConfirmed),
                // Para nombrar el botón «Finalizar antes» (un fin flexible sin fecha no tiene «antes»).
                endDate: job.endDateFlexible ? null : miContrato.endDate ?? null,
              }
            : null,
          tasks,
          progress,
          totalTasks: tasks.length,
          completedTasks: tasks.filter((t: any) => t.status === 'completed').length,
          inProgressTasks: tasks.filter((t: any) => t.status === 'in_progress').length,
          pendingTasks: tasks.filter((t: any) => t.status === 'pending').length,
        });
      }
    }

    res.json({
      success: true,
      jobs: result,
      totalJobs: result.length,
    });
  } catch (error: any) {
    console.error('❌ Error fetching active tasks:', error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// GET /api/jobs/debug-by-code/:code se eliminó. Era un diagnóstico "temporal" que devolvía los correos del cliente
// y del trabajador de cualquier trabajo a cualquier usuario con sesión, y además cargaba TODOS los trabajos de la
// base (con sus joins) en cada llamada. Ninguna pantalla lo usaba.

// --- iCal Calendar Feed (must be before /:id route) ---

// Get subscription URL for authenticated user
router.get("/calendar/subscription-url", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const token = generateCalendarToken(req.user!.id);
    const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const feedUrl = `${baseUrl}/api/jobs/calendar/feed/${token}.ics`;

    res.json({
      success: true,
      data: {
        feedUrl,
        instructions: 'En Google Calendar: click en "+" al lado de "Otros calendarios" > "Desde una URL" > pegar esta URL',
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Public iCal feed (authenticated by token in URL)
router.get("/calendar/feed/:token.ics", async (req: Request, res: Response): Promise<void> => {
  try {
    const { token } = req.params;

    const idDelDueno = await idDelDuenoDelCalendario(String(token));
    const user = idDelDueno ? await User.findByPk(idDelDueno, { attributes: ['id', 'name', 'availabilitySchedule'] }) : null;

    if (!user) {
      res.status(404).send('Calendar not found');
      return;
    }

    const clientJobs = await Job.findAll({
      where: {
        clientId: user.id,
        status: { [Op.in]: ['open', 'in_progress', 'completed', 'pending_approval'] },
      },
    });

    const workerContracts = await Contract.findAll({
      where: {
        doerId: user.id,
        status: { [Op.in]: ['accepted', 'in_progress', 'awaiting_confirmation', 'completed'] },
      },
      include: [{ model: Job, as: 'job' }],
    });

    const now = formatIcsDate(new Date());
    const events: string[] = [];

    for (const job of clientJobs) {
      const start = formatIcsDate(new Date(job.startDate));
      const end = formatIcsDate(new Date(job.endDate || job.startDate));
      const desc = escapeIcsText(`Estado: ${job.status}\nPrecio: $${(job.price || 0).toLocaleString('es-AR')} ARS`);

      events.push([
        'BEGIN:VEVENT', `UID:job-${job.id}@doapp.com`, `DTSTAMP:${now}`,
        `DTSTART:${start}`, `DTEND:${end}`,
        `SUMMARY:[Cliente] ${escapeIcsText(job.title)}`, `DESCRIPTION:${desc}`,
        job.location ? `LOCATION:${escapeIcsText(job.location)}` : '',
        'STATUS:CONFIRMED',
        'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:Recordatorio de trabajo', 'END:VALARM',
        'END:VEVENT',
      ].filter(Boolean).join('\r\n'));
    }

    for (const contract of workerContracts) {
      const job = (contract as any).job;
      if (!job) continue;
      const start = formatIcsDate(new Date(job.startDate));
      const end = formatIcsDate(new Date(job.endDate || job.startDate));
      const desc = escapeIcsText(`Contrato: ${contract.status}\nMonto: $${(contract.price || 0).toLocaleString('es-AR')} ARS`);

      events.push([
        'BEGIN:VEVENT', `UID:contract-${contract.id}@doapp.com`, `DTSTAMP:${now}`,
        `DTSTART:${start}`, `DTEND:${end}`,
        `SUMMARY:[Trabajo] ${escapeIcsText(job.title)}`, `DESCRIPTION:${desc}`,
        job.location ? `LOCATION:${escapeIcsText(job.location)}` : '',
        'STATUS:CONFIRMED',
        'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:Recordatorio de trabajo', 'END:VALARM',
        'END:VEVENT',
      ].filter(Boolean).join('\r\n'));
    }

    // Add availability slots as recurring weekly events
    const ICS_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
    const DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    const schedule = (user as any).availabilitySchedule;
    if (schedule?.slots?.length) {
      for (let i = 0; i < schedule.slots.length; i++) {
        const slot = schedule.slots[i];
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const diff = ((slot.day - today.getDay()) + 7) % 7 || 7;
        const refDate = new Date(today);
        refDate.setDate(today.getDate() + diff);
        const [startH, startM] = slot.start.split(':').map(Number);
        const [endH, endM] = slot.end.split(':').map(Number);
        const dtStart = new Date(refDate);
        dtStart.setHours(startH, startM, 0, 0);
        const dtEnd = new Date(refDate);
        dtEnd.setHours(endH, endM, 0, 0);
        events.push([
          'BEGIN:VEVENT',
          `UID:availability-${user.id}-${slot.day}-${slot.start}-${i}@doapp.com`,
          `DTSTAMP:${now}`,
          `DTSTART:${formatIcsDate(dtStart)}`,
          `DTEND:${formatIcsDate(dtEnd)}`,
          `RRULE:FREQ=WEEKLY;BYDAY=${ICS_DAYS[slot.day]}`,
          `SUMMARY:Disponible (${DAY_NAMES[slot.day]} ${slot.start}-${slot.end})`,
          'DESCRIPTION:Horario de disponibilidad - DOAPP',
          'STATUS:CONFIRMED',
          'TRANSP:TRANSPARENT',
          'END:VEVENT',
        ].join('\r\n'));
      }
    }

    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DOAPP//Job Calendar//ES',
      'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      `X-WR-CALNAME:DOAPP - ${escapeIcsText(user.name)}`,
      'X-WR-TIMEZONE:America/Argentina/Buenos_Aires',
      'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
      ...events, 'END:VCALENDAR',
    ].join('\r\n');

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=1800');
    res.send(ics);
  } catch (error: any) {
    console.error('Error generating calendar feed:', error);
    res.status(500).send('Error generating calendar');
  }
});

// @route   GET /api/jobs/:id
// @desc    Obtener trabajo por ID
// @access  Public (con más datos para el dueño y el trabajador contratado)
router.get("/:id",
  optionalAuth,
  [param("id").isUUID().withMessage("ID de trabajo inválido")],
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

    const job = await Job.findByPk(req.params.id, {
      // Un trabajo eliminado no se ve para nadie, salvo el equipo (lo ve marcado como eliminado).
      paranoid: !req.user?.adminRole,
      include: [
        {
          model: User,
          // Sin phone ni email: ruta publica. Para hablar esta el chat.
          as: 'client',
          // createdAt: «Miembro desde» (el perfil público ya lo muestra).
          attributes: ['id', 'name', 'avatar', 'rating', 'reviewsCount', 'createdAt', ...ATRIBUTOS_DE_PUNTUACION]
        },
        {
          model: User,
          as: 'doer',
          attributes: ['id', 'name', 'avatar', 'rating', 'reviewsCount', ...ATRIBUTOS_DE_PUNTUACION,
            'profession', 'licenseNumber', 'licenseCategory', 'licenseCertNumber', 'licenseDocumentUrl', 'licenseDocumentBackUrl', 'licenseVerified',
            'cancellationMarkUntil'],
          required: false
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

    // Una publicación sin publicar (borrador, pago pendiente o comprobante en revisión) la ve SOLO quien la publicó, hasta que paga y se
    // publica (regla del dueño, 2026-12-09; informe UX 2026-12-05, hallazgo 16). Ni otros usuarios ni el equipo por esta ruta: la
    // administración revisa los pagos desde su propio panel. A cualquier otro se le responde lo mismo que si no existiera.
    if (['draft', 'pending_payment', 'pending_approval'].includes(String(job.status))) {
      const quien = req.user ? String((req.user as any).id) : null;
      if (!quien || quien !== String(job.clientId)) {
        res.status(404).json({ success: false, code: 'TRABAJO_NO_PUBLICADO', message: "Trabajo no encontrado" });
        return;
      }
    }

    // La direccion exacta solo para el dueño, un admin, o el trabajador
    // contratado desde 48 h antes del inicio. El resto ve barrio y zona.
    const jobData = paraQuienMira(job.toJSON() as any, req.user as any);
    // Convert numeric strings to numbers for frontend compatibility
    if (jobData.price) jobData.price = parseFloat(jobData.price);
    if (jobData.publicationAmount) jobData.publicationAmount = parseFloat(jobData.publicationAmount);
    if (jobData.client?.rating) jobData.client.rating = parseFloat(jobData.client.rating);
    if (jobData.doer?.rating) jobData.doer.rating = parseFloat(jobData.doer.rating);

    // Fetch selected workers data for multi-worker jobs
    if (jobData.selectedWorkers && jobData.selectedWorkers.length > 0) {
      const selectedWorkersData = await User.findAll({
        where: { id: { [Op.in]: jobData.selectedWorkers } },
        attributes: ['id', 'name', 'avatar', 'rating', 'reviewsCount', ...ATRIBUTOS_DE_PUNTUACION,
          'profession', 'licenseNumber', 'licenseCategory', 'licenseCertNumber', 'licenseDocumentUrl', 'licenseDocumentBackUrl', 'licenseVerified']
      });
      jobData.selectedWorkersData = selectedWorkersData.map((w: any) => ({
        ...w.toJSON(),
        rating: w.rating ? parseFloat(w.rating) : 0
      }));
    }

    // Los archivos de la matrícula van encriptados: acá nunca sale la referencia interna, sólo la dirección para quien puede verlos.
    const conArchivosDeMatriculaParaQuienMira = async (u: any) => {
      if (!u) return u;
      const { licenseDocumentUrl, licenseDocumentBackUrl, ...resto } = u;
      const puede = await puedeVerLosArchivosDeLaMatricula(req.user as any, String(u.id));
      return { ...resto, ...presentarArchivosDeLaMatricula({ id: u.id, licenseDocumentUrl, licenseDocumentBackUrl }, puede) };
    };
    if (jobData.doer) jobData.doer = await conArchivosDeMatriculaParaQuienMira(jobData.doer);
    if (Array.isArray(jobData.selectedWorkersData)) {
      jobData.selectedWorkersData = await Promise.all(jobData.selectedWorkersData.map(conArchivosDeMatriculaParaQuienMira));
    }

    // El dueño con un cambio de precio a medias ve si falta pagar o si ya pagó y espera al administrador (así ninguna
    // pantalla le ofrece pagar dos veces lo que ya pagó).
    if (req.user && String((req.user as any).id) === String(job.clientId) && job.pendingNewPrice) {
      jobData.aumentoPendiente = await describirAumentoPendiente(job);
    }

    // Quien publicó el trabajo ve en qué está de punta a punta (el mismo estado que ve el equipo).
    if (req.user && String((req.user as any).id) === String(job.clientId)) {
      jobData.situacion = (await situacionesDeTrabajosParaPersona([String(job.id)], String((req.user as any).id))).get(String(job.id)) ?? null;
      jobData.payment = (await pagosDeLasPublicaciones([job as any], String((req.user as any).id))).get(String(job.id)) ?? null;
    }

    res.json({
      success: true,
      job: jobData,
    });
  } catch (error: any) {
    console.error('❌ Error in GET /api/jobs/:id:', error.message);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   POST /api/jobs
// @desc    Crear nuevo trabajo
// @access  Private
router.post(
  "/",
  protect,
  requirePostWorkRating, // No se puede publicar con una puntuación pendiente
  upload.array('images', 5), // Handle up to 5 image uploads
  [
    body("title").trim().notEmpty().withMessage("El título es requerido"),
    body("summary").trim().notEmpty().withMessage("El resumen es requerido"),
    body("description").trim().notEmpty().withMessage("La descripción es requerida"),
    // Spec 008 (D7): toda publicación tiene precio base; «a cotizar» ya no existe (el rechazo con su motivo va primero, en el manejador).
    body("price")
      .isNumeric().withMessage("El precio debe ser un número")
      .custom((value) => {
        const num = Number(value);
        if (num <= 0) throw new Error('El precio debe ser mayor a cero');
        if (num > 999999999) throw new Error('El precio máximo es $999,999,999 ARS');
        return true;
      }),
    body("location").trim().notEmpty().withMessage("La ubicación es requerida"),
    body("startDate").isISO8601().withMessage("Fecha de inicio inválida"),
    body("endDate").optional().isISO8601().withMessage("Fecha de fin inválida"),
    body("endDateFlexible").optional().isBoolean().withMessage("endDateFlexible debe ser booleano"),
    body("singleDelivery").optional().isBoolean().withMessage("singleDelivery debe ser booleano"),
  ],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      // Spec 008, T6 (D7): sin precio, con precio 0 o pidiendo «a cotizar» (una app vieja) se rechaza con un motivo claro.
      const precioPedido = req.body?.price;
      if (req.body?.pricingMode === 'quote' || precioPedido === undefined || precioPedido === null || String(precioPedido).trim() === '' || !(Number(precioPedido) > 0)) {
        res.status(400).json({ success: false, code: PRECIO_OBLIGATORIO, message: MENSAJE_PRECIO_OBLIGATORIO });
        return;
      }
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        // Con el motivo en `message`: sin él la pantalla mostraba «Error al crear el trabajo» sin decir qué campo estaba mal.
        const motivos = [...new Set(errors.array().map((e: any) => String(e.msg)))];
        res.status(400).json({
          success: false,
          code: 'DATOS_INVALIDOS',
          message: motivos.join('. '),
          errors: errors.array(),
        });
        return;
      }

      /**
       * Ni teléfonos, ni correos, ni la dirección exacta en el texto libre.
       *
       * La publicación la lee cualquiera, incluso sin cuenta. La dirección se
       * le muestra solo al trabajador contratado y 48 h antes de empezar
       * (regla de la plataforma): escribirla en la descripción la publica para
       * todo internet junto con el horario en que va a haber —o no— alguien en
       * casa. Casi nunca es a propósito; es alguien que copió y pegó donde no
       * iba, y por eso se frena acá en vez de descubrirlo después.
       */
      const { revisarPublicacion, mensajeDeRechazo } = await import('../../shared/jobs/textoPublico.js');
      const hallazgos = revisarPublicacion({
        title: req.body.title,
        summary: req.body.summary,
        description: req.body.description,
        requirements: req.body.requirements,
        imageCaptions: leerPies(req.body.imageCaptions).join(' · '),
        destino: zonaDelDestino(req.body.destination),
      });
      if (hallazgos.length > 0) {
        res.status(400).json({
          success: false,
          code: 'DATOS_DE_CONTACTO_EN_LA_PUBLICACION',
          message: mensajeDeRechazo(hallazgos),
          hallazgos: hallazgos.map((h) => ({ tipo: h.tipo, campo: h.campo })),
        });
        return;
      }

      /**
       * Con protección de pago, o sin ella.
       *
       * La validación está acá y no en el modelo porque es la única capa que
       * el navegador no controla: una pantalla que no muestra la opción no es
       * una restricción, es una cortesía. Con el módulo apagado, cualquier
       * `paymentMode` que llegue se ignora y el trabajo sale con protección —
       * se ignora en silencio a propósito: el cliente no pidió esto, lo pidió
       * un formulario viejo en caché o alguien probando la API, y en los dos
       * casos el resultado correcto es el modo seguro.
       */
      const { esModoValido, MODO_POR_DEFECTO, REQUIERE_COTIZACION } = await import(
        '../../shared/pagos/modoDePago.js'
      );
      const { moduloPagoAlTerminarActivo } = await import('../services/pagoAlTerminar.js');

      const modoPedido = req.body.paymentMode;
      let modoDePago = MODO_POR_DEFECTO;
      if (esModoValido(modoPedido) && modoPedido === 'on_completion') {
        if (await moduloPagoAlTerminarActivo()) {
          modoDePago = 'on_completion';
        } else {
          console.warn(
            `⚠️ Trabajo pedido con pago al terminar por ${req.user.id}, pero el módulo está apagado. Sale con protección.`,
          );
        }
      }

      // Get full user data to check free contracts
      const user = await User.findByPk(req.user.id);
      if (!user) {
        res.status(404).json({ success: false, message: "User not found" });
        return;
      }

      // Los contratos libres de comisión (cupos iniciales o mensuales) NO publican sin pagar: eximen la comisión de DOAPP, pero el costo del
      // trabajo y el del medio de pago se abonan en la pantalla de pago (ver services/exencionDeComision.ts). Antes se publicaba sin cobrar
      // y se marcaba el trabajo como pagado, así que el costo del trabajo no se cobraba nunca.
      //
      // KYC gate: sin identidad verificada un trabajo se CREA pero no se publica: queda en borrador.
      // Identidad suficiente: la verificada o —con Didit apagado— el registro completo con DNI (`services/identidadDeclarada.ts`).
      // Para PUBLICAR: correo confirmado (2026-11-12) e identidad suficiente. Sin eso el trabajo se crea pero queda en borrador.
      const bloqueoParaPublicar = bloqueoParaOperar(req.user as any);
      const identityVerified = bloqueoParaPublicar === null;

      // "A cotizar": el cliente no fija precio y no paga nada al publicar. El
      // precio real aparece cuando un trabajador cotiza, y se cobra al aceptar
      // esa cotizacion. Publica sin pasar por el pago, pero sigue necesitando
      // identidad verificada como cualquier publicacion.
      let pricingMode: 'fixed' | 'quote' =
        req.body.pricingMode === 'quote' ? 'quote' : 'fixed';

      /**
       * Pagar al terminar obliga a cotizar.
       *
       * Sin protección de pago no hay nada que respalde el acuerdo salvo el
       * acuerdo mismo, así que el acuerdo tiene que existir de verdad y tiene
       * que estar detallado: qué incluye el precio, cuánto es cada cosa. Una
       * cotización aceptada es ese papel.
       *
       * La diferencia práctica es grande. Con protección, si al final las dos
       * partes no coinciden en qué se había acordado, hay plata retenida y un
       * administrador puede repartirla. Sin protección no hay nada que
       * repartir: lo único que queda es el papel. Entonces el papel tiene que
       * ser bueno.
       *
       * Se fuerza en vez de rechazar: el formulario ya lo impone, así que un
       * 'fixed' que llegue acá es un cliente viejo en caché, no alguien
       * pidiendo otra cosa. Devolverle un error no le explica nada.
       */
      if (modoDePago === 'on_completion' && REQUIERE_COTIZACION.on_completion && pricingMode !== 'quote') {
        console.warn(
          `⚠️ Trabajo con pago al terminar publicado con precio fijo por ${req.user.id}. Se publica a cotizar.`,
        );
        pricingMode = 'quote';
      }

      // Solo se publica de entrada un trabajo «a cotizar» (no hay precio que cobrar todavía: se cobra al aceptar la cotización).
      const willPublish = pricingMode === 'quote' && identityVerified;

      // Process uploaded images
      const uploadedFiles = req.files as Express.Multer.File[];
      const imageUrls = uploadedFiles?.map(file => `/uploads/job-images/${file.filename}`) || [];

      // Parse tags if sent as JSON string
      let tags = req.body.tags;
      if (typeof tags === 'string') {
        try {
          tags = JSON.parse(tags);
        } catch (e) {
          tags = [];
        }
      }

      // Parse and validate maxWorkers (1-5)
      let maxWorkers = parseInt(req.body.maxWorkers) || 1;
      maxWorkers = Math.max(1, Math.min(5, maxWorkers));
      // D-QA-04: a cotizar es para un solo trabajador. Se rechaza en vez de recortar: recortarlo en silencio publicaría otra cosa de la que pidió.
      const motivoDeLugares = motivoDeLugaresACotizar(pricingMode === 'quote', maxWorkers);
      if (motivoDeLugares) {
        res.status(400).json({ success: false, code: A_COTIZAR_UN_TRABAJADOR, message: motivoDeLugares });
        return;
      }

      // Parse endDateFlexible - defaults to false
      const endDateFlexible = req.body.endDateFlexible === 'true' || req.body.endDateFlexible === true;

      // Parse singleDelivery - defaults to true
      const singleDelivery = req.body.singleDelivery !== 'false' && req.body.singleDelivery !== false;

      // Dirección: la calle sin el número adentro y el número de puerta solo con dígitos. Si el número vino escrito en la calle
      // («Av Corrientes 1234») y el campo del número está vacío, se pasa a su lugar; si algo no cierra, se avisa en vez de guardarlo mal.
      let addressStreet = String(req.body.addressStreet ?? '').trim();
      let addressNumber = String(req.body.addressNumber ?? '').trim();
      {
        const separada = sanearCalle(addressStreet);
        if (separada.numero && !addressNumber) {
          addressStreet = separada.calle;
          addressNumber = separada.numero;
        }
        const problemaDeDireccion = validarCalleYNumero(addressStreet, addressNumber);
        if (problemaDeDireccion) {
          res.status(400).json({ success: false, code: 'DIRECCION_INVALIDA', message: problemaDeDireccion });
          return;
        }
      }
      // QA-006-06: el código postal no puede ser de otra provincia que la ubicación (la letra del CPA dice la provincia).
      {
        const otraProvincia = motivoDeCodigoPostalDeOtraProvincia(req.body.location, req.body.postalCode);
        if (otraProvincia) {
          res.status(400).json({ success: false, code: 'CODIGO_POSTAL_DE_OTRA_PROVINCIA', message: otraProvincia });
          return;
        }
      }

      // Tareas (pasos para terminar el trabajo, cada una con su día): solo con «entrega por tareas», y dentro de las fechas del trabajo.
      const tareasLeidas: ResultadoDeTareas = singleDelivery
        ? { ok: true, tareas: [] }
        : leerTareasDeCreacion(req.body.tasks, { inicio: req.body.startDate, fin: endDateFlexible ? null : req.body.endDate });
      if (tareasLeidas.ok === false) {
        res.status(400).json({ success: false, code: 'TAREAS_INVALIDAS', message: tareasLeidas.mensaje });
        return;
      }

      // Validate that endDate is provided if endDateFlexible is false
      if (!endDateFlexible && !req.body.endDate) {
        res.status(400).json({
          success: false,
          message: "La fecha de fin es requerida si no seleccionaste 'Todavía no lo sé'",
        });
        return;
      }

      // QA-006-02: con «No lo sé aún» y el inicio a menos de 24 h, la publicación nacería ya vencida (la cancelaría sola el barrido). No se guarda así.
      if (endDateFlexible) {
        const motivo = motivoDelFinFlexibleFueraDePlazo({ startDate: fechaDelPedido(req.body.startDate), endDate: null, endDateFlexible: true });
        if (motivo) {
          res.status(400).json({ success: false, code: FIN_FLEXIBLE_FUERA_DE_PLAZO, message: motivo });
          return;
        }
      }

      // Check for overlapping jobs with same category type
      const newJobCategory = req.body.category;
      const newJobStartDate = fechaDelPedido(req.body.startDate);
      const newJobEndDate = endDateFlexible ? null : fechaDelPedido(req.body.endDate, 'final');

      // Find user's existing active jobs (open, in_progress)
      const existingJobs = await Job.findAll({
        where: {
          clientId: req.user.id,
          status: {
            [Op.in]: ['open', 'in_progress', 'pending_payment', 'pending_approval']
          }
        },
        attributes: ['id', 'title', 'category', 'startDate', 'endDate', 'endDateFlexible']
      });

      // Check for date overlap with same category type
      for (const existingJob of existingJobs) {
        const existingStartDate = new Date(existingJob.startDate);
        const existingEndDate = existingJob.endDateFlexible ? null : (existingJob.endDate ? new Date(existingJob.endDate) : null);

        // Check if dates overlap
        let datesOverlap = false;

        // If either job has flexible end date, check if start dates are on the same day
        if (endDateFlexible || existingJob.endDateFlexible) {
          // For flexible jobs, check if start dates overlap (same day)
          const newStart = newJobStartDate.toDateString();
          const existingStart = existingStartDate.toDateString();
          datesOverlap = newStart === existingStart;
        } else if (newJobEndDate && existingEndDate) {
          // Both have fixed dates - check proper overlap
          // Overlap: newStart <= existingEnd AND newEnd >= existingStart
          datesOverlap = newJobStartDate <= existingEndDate && newJobEndDate >= existingStartDate;
        }

        if (datesOverlap) {
          // Check if categories can overlap (only different types can overlap)
          if (!canJobsOverlap(newJobCategory, existingJob.category)) {
            const existingCategoryInfo = getCategoryById(existingJob.category);
            const newCategoryInfo = getCategoryById(newJobCategory);

            res.status(400).json({
              success: false,
              message: `No puedes crear un trabajo de ${newCategoryInfo?.label || newJobCategory} que se superponga con tu trabajo "${existingJob.title}" (${existingCategoryInfo?.label || existingJob.category}). Los trabajos presenciales no pueden superponerse entre sí. Solo puedes superponer un trabajo presencial con uno remoto (tecnología).`,
              overlappingJob: {
                id: existingJob.id,
                title: existingJob.title,
                category: existingJob.category,
                startDate: existingJob.startDate,
                endDate: existingJob.endDate
              }
            });
            return;
          }
        }
      }

      const destinoLeido = leerDestino(req.body.destination);
      if (destinoLeido.ok === false) {
        res.status(400).json({ success: false, code: 'DESTINO_INVALIDO', message: destinoLeido.mensaje });
        return;
      }

      const jobData = {
        destination: destinoLeido.destino,
        imageCaptions: piesDeLasFotos([], {}, imageUrls, leerPies(req.body.imageCaptions)),
        title: req.body.title,
        summary: req.body.summary,
        description: req.body.description,
        price: pricingMode === 'quote' ? 0 : Number(req.body.price),
        category: req.body.category,
        tags: tags || [],
        location: req.body.location,
        neighborhood: req.body.neighborhood || null,
        postalCode: req.body.postalCode || null,
        addressStreet: addressStreet || null,
        addressNumber: addressNumber || null,
        addressDetails: req.body.addressDetails || null,
        latitude: req.body.latitude ? parseFloat(req.body.latitude) : null,
        longitude: req.body.longitude ? parseFloat(req.body.longitude) : null,
        startDate: req.body.startDate,
        endDate: endDateFlexible ? null : req.body.endDate,
        endDateFlexible,
        // A cotizar no hay precio publicado del que apartarse: «sin contraofertas» dejaba rechazar TODA cotización (cualquier importe difiere de $0). Se ignora (QA-006-04).
        allowCounterOffers: pricingMode === 'quote' ? true : !(req.body.allowCounterOffers === 'false' || req.body.allowCounterOffers === false),
        remoteOk: req.body.remoteOk === 'true',
        images: imageUrls,
        clientId: req.user.id, // Sequelize uses camelCase foreign keys
        pricingMode,
        paymentMode: modoDePago,
        status: willPublish ? "open" : "draft", // Publish only if free-eligible AND KYC-verified
        // Un trabajo "a cotizar" publica sin pagar, pero no esta pagado: la
        // liquidacion al aceptar la cotizacion se apoya en este campo para
        // saber cuanto cobrar, y marcarlo en true le regalaria el trabajo.
        publicationPaid: willPublish && pricingMode === 'fixed',
        publicationAmount: 0, // Will be calculated if payment needed
        maxWorkers, // New: support for multiple workers (1-5)
        // ¿Puede empezar con menos trabajadores de los pedidos? Por defecto sí.
        partialStartAllowed: req.body.partialStartAllowed === undefined ? true : (req.body.partialStartAllowed === 'true' || req.body.partialStartAllowed === true),
        selectedWorkers: [], // Initialize empty array
        singleDelivery, // If true, single final delivery; if false, per-task due dates
        completionRequirements: (() => {
          const raw = req.body.completionRequirements;
          if (Array.isArray(raw)) return raw.filter((r: string) => r && r.trim());
          if (typeof raw === 'string') {
            try { const parsed = JSON.parse(raw); return Array.isArray(parsed) ? parsed.filter((r: string) => r && r.trim()) : []; }
            catch { return []; }
          }
          return [];
        })(),
        vacancyTaskAssignments: (() => {
          const raw = req.body.vacancyTaskAssignments;
          if (Array.isArray(raw)) return raw;
          if (typeof raw === 'string') {
            try { return JSON.parse(raw) || []; }
            catch { return []; }
          }
          return [];
        })(),
      };

      const job = await Job.create(jobData);

      // Las tareas que se definieron al crear: pasos a seguir, cada una con su día. Son una ayuda para guiarse, así que no se
      // bloquean entre sí (no hace falta terminar una para empezar la siguiente).
      if (tareasLeidas.tareas.length > 0) {
        await JobTask.bulkCreate(
          tareasLeidas.tareas.map((t, i) => ({
            jobId: job.id,
            createdById: req.user.id,
            title: t.title,
            dueDate: t.dueDate ? new Date(`${t.dueDate}T12:00:00-03:00`) : null,
            orderIndex: i,
            status: 'pending',
            requiresPreviousCompletion: false,
          })) as any,
        );
      }

      // Invalidate jobs cache so new job appears immediately
      cacheService.delPattern('jobs:*');

      // Populate job for response and notifications
      const populatedJob = await Job.findByPk(job.id, {
        include: [
          {
            model: User,
            as: 'client',
            attributes: ['id', 'name', 'avatar', 'rating', 'reviewsCount']
          }
        ]
      });

      // Send real-time notifications via Socket.io
      socketService.notifyJobUpdate(
        job.id,
        req.user.id,
        {
          action: 'created',
          job: populatedJob?.toJSON()
        }
      );

      // Notify admin panel of new job (only if published)
      if (willPublish) {
        socketService.notifyNewJob(populatedJob?.toJSON());
      }

      // Different responses: published / draft pending KYC / needs payment.
      if (willPublish) {
        res.status(201).json({
          success: true,
          message: "Trabajo publicado exitosamente",
          job: populatedJob?.toJSON(),
          requiresPayment: false,
        });
      } else if (!identityVerified) {
        const sinCorreo = bloqueoParaPublicar?.codigo === 'EMAIL_REQUIRED';
        res.status(201).json({
          success: true,
          message: sinCorreo
            ? "Guardamos tu trabajo como borrador. Confirmá tu correo electrónico para poder publicarlo: te mandamos un enlace a tu casilla."
            : verificacionConDiditActiva()
              ? "Guardamos tu trabajo como borrador. Verificá tu identidad para poder publicarlo."
              : "Guardamos tu trabajo como borrador. Completá tu registro con tu número de DNI para poder publicarlo.",
          job: populatedJob?.toJSON(),
          requiresPayment: false,
          ...(sinCorreo ? { requiresEmail: true, code: 'EMAIL_REQUIRED' } : { requiresKyc: true }),
        });
      } else {
        res.status(201).json({
          success: true,
          message: "Job creado. Procede al pago para publicarlo",
          job: populatedJob?.toJSON(),
          requiresPayment: true,
        });
      }
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   PUT /api/jobs/:id
// @desc    Actualizar trabajo
// @access  Private
router.put("/:id", protect, upload.array('images', 5), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const job = await Job.findByPk(req.params.id);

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
        message: "No tienes permiso para actualizar este trabajo",
      });
      return;
    }

    // La misma revisión que al crear: si no estuviera acá, alcanzaría con
    // publicar limpio y editar después para dejar la dirección publicada.
    // Solo se miran los campos que vienen en el pedido.
    {
      const { revisarPublicacion, mensajeDeRechazo } = await import('../../shared/jobs/textoPublico.js');
      const aRevisar: Record<string, unknown> = {};
      for (const campo of ['title', 'summary', 'description', 'requirements']) {
        if (req.body[campo] !== undefined) aRevisar[campo] = req.body[campo];
      }
      aRevisar.imageCaptions = [...leerPies(req.body.imageCaptions), ...Object.values(leerMapaDePies(req.body.existingCaptions) ?? {})].join(' · ');
      aRevisar.destino = zonaDelDestino(req.body.destination);
      const hallazgos = revisarPublicacion(aRevisar);
      if (hallazgos.length > 0) {
        res.status(400).json({
          success: false,
          code: 'DATOS_DE_CONTACTO_EN_LA_PUBLICACION',
          message: mensajeDeRechazo(hallazgos),
          hallazgos: hallazgos.map((h) => ({ tipo: h.tipo, campo: h.campo })),
        });
        return;
      }
    }

    // Check if job is permanently cancelled
    if (job.permanentlyCancelled) {
      res.status(403).json({
        success: false,
        message: "Este trabajo ha sido cancelado definitivamente y no puede ser editado",
      });
      return;
    }

    // Check if job has past dates (expired) - only if endDateFlexible is false
    const now = new Date();
    const jobEndDate = job.endDate ? new Date(job.endDate) : null;
    // Default endDateFlexible to false for jobs created before this field existed
    const jobEndDateFlexible = job.endDateFlexible ?? false;
    const hasExpiredDates = !jobEndDateFlexible && jobEndDate && jobEndDate < now;

    // Parse endDateFlexible from request
    const newEndDateFlexible = req.body.endDateFlexible === 'true' || req.body.endDateFlexible === true;

    // Store previous status for notification
    const previousStatus = job.status;

    // If job was rejected or cancelled by admin (not permanently), change to pending_approval when edited
    const requiresReapproval = ['rejected', 'cancelled'].includes(job.status) && !job.permanentlyCancelled;

    // Una publicación cuyo pago ya volvió al saldo (se canceló sin trabajador) NO sale gratis al reprogramarla: queda pendiente de pago y se
    // paga entera, con el saldo vinculado a ella si alcanza o por la pasarela. Ahí el precio se puede cambiar libremente: todavía no está pagado.
    // Editar una publicación pausada la marca como editada: al volver a publicarla pasa por revisión.
    const editadaMientrasPausada = job.status === 'paused';
    const hayQuePagarDeNuevo = job.status === 'cancelled' && !job.permanentlyCancelled && (await publicacionDevuelta(job as any));

    // Prepare update data.
    //
    // SÓLO los campos de contenido que la persona puede editar. Antes era `{ ...req.body }`: el dueño del
    // trabajo podía escribir CUALQUIER columna con el cuerpo del pedido —`status: 'open'` para publicar sin
    // pagar ni pasar la revisión, `publicationPaid`, `publicationPaymentId`, `clientId`, `doerId`,
    // `selectedWorkers`, `permanentlyCancelled: false` para "resucitar" un trabajo dado de baja, los campos
    // de revisión de un admin, etc. Lo que no está en la lista se ignora. El estado, el pago y el resto lo
    // cambian sólo las rutas que corresponden (pago, aprobación de un admin, pausa, cancelación).
    const CAMPOS_EDITABLES_DEL_TRABAJO = [
      'title', 'summary', 'description', 'requirements',
      'price', 'category', 'tags', 'allowCounterOffers',
      'location', 'neighborhood', 'postalCode', 'addressStreet', 'addressNumber', 'addressDetails', 'latitude', 'longitude',
      'startDate', 'endDate', 'endDateFlexible',
      'remoteOk', 'singleDelivery', 'urgency', 'experienceLevel',
      'completionRequirements', 'vacancyTaskAssignments', 'partialStartAllowed',
    ] as const;
    const updateData: any = {};
    for (const campo of CAMPOS_EDITABLES_DEL_TRABAJO) {
      if (req.body[campo] !== undefined) updateData[campo] = req.body[campo];
    }
    // H-01 (informe del 12/12): una publicación a cotizar no tiene precio que editar: lo define la cotización aceptada (que la pasa a precio fijo).
    // Se ignora en vez de rechazar: un formulario viejo en caché lo manda, y la persona solo quería guardar el resto.
    if ((job as any).pricingMode === 'quote' && req.body.price !== undefined) {
      delete updateData.price;
      delete req.body.price;
    }

    // Los requisitos de finalización pesan en un reclamo: con contrato quedan fijos, igual que la lista de tareas (pedido del dueño, 2026-12-02). Quitar uno se
    // deja (lo pierde quien publicó); sumar o reescribir uno no.
    if (updateData.completionRequirements !== undefined) {
      const nuevos = requisitosNuevos((job as any).completionRequirements, updateData.completionRequirements);
      const situacion = nuevos.length > 0 ? await situacionDeLaLista(job) : null;
      // Un trabajo cancelado sin contrato se puede reprogramar (ahí no hay nada acordado); uno en curso o terminado no.
      if (situacion && (situacion.hayContrato || ['in_progress', 'completed'].includes(situacion.estadoDelTrabajo))) {
        res.status(409).json({ success: false, code: 'REQUISITOS_CERRADOS', message: MOTIVO_REQUISITOS_FIJADOS_AL_CONTRATAR });
        return;
      }
    }

    if (updateData.partialStartAllowed !== undefined) {
      updateData.partialStartAllowed = !(updateData.partialStartAllowed === 'false' || updateData.partialStartAllowed === false);
    }

    // Coerce the counter-offer flag from a FormData string to a boolean
    if (updateData.allowCounterOffers !== undefined) {
      updateData.allowCounterOffers = !(updateData.allowCounterOffers === 'false' || updateData.allowCounterOffers === false);
      // A cotizar no se puede cerrar a contraofertas: no hay precio publicado (QA-006-04).
      if ((job as any).pricingMode === 'quote') updateData.allowCounterOffers = true;
    }

    // Coerce coordinates from FormData strings to numbers (null when cleared)
    if (updateData.latitude !== undefined) {
      updateData.latitude = updateData.latitude ? parseFloat(updateData.latitude) : null;
    }
    if (updateData.longitude !== undefined) {
      updateData.longitude = updateData.longitude ? parseFloat(updateData.longitude) : null;
    }

    // Dirección: la calle sin el número adentro y el número solo con dígitos (lo mismo que al crear).
    if (updateData.addressStreet !== undefined || updateData.addressNumber !== undefined) {
      let calle = String(updateData.addressStreet ?? (job as any).addressStreet ?? '').trim();
      let numero = String(updateData.addressNumber ?? (job as any).addressNumber ?? '').trim();
      const separada = sanearCalle(calle);
      if (separada.numero && !numero) {
        calle = separada.calle;
        numero = separada.numero;
      }
      const problemaDeDireccion = validarCalleYNumero(calle, numero);
      if (problemaDeDireccion) {
        res.status(400).json({ success: false, code: 'DIRECCION_INVALIDA', message: problemaDeDireccion });
        return;
      }
      updateData.addressStreet = calle || null;
      updateData.addressNumber = numero || null;
    }
    if (updateData.location !== undefined || updateData.postalCode !== undefined) {
      const otraProvincia = motivoDeCodigoPostalDeOtraProvincia(updateData.location ?? job.location, updateData.postalCode !== undefined ? updateData.postalCode : (job as any).postalCode);
      if (otraProvincia) {
        res.status(400).json({ success: false, code: 'CODIGO_POSTAL_DE_OTRA_PROVINCIA', message: otraProvincia });
        return;
      }
    }

    // Process uploaded images (new images)
    const uploadedFiles = req.files as Express.Multer.File[];
    const newImageUrls = uploadedFiles?.map(file => `/uploads/job-images/${file.filename}`) || [];

    // Handle existing images (parse from JSON string if needed)
    let existingImages: string[] = [];
    if (req.body.existingImages) {
      try {
        existingImages = typeof req.body.existingImages === 'string'
          ? JSON.parse(req.body.existingImages)
          : req.body.existingImages;
      } catch (e) {
        existingImages = [];
      }
    }

    // Solo se conservan fotos de la propia plataforma: una dirección de afuera en una publicación sirve para rastrear a quien la mira
    // (auditoría 2026-11-24). Acepta la ruta o la dirección completa de nuestras carpetas.
    existingImages = (Array.isArray(existingImages) ? existingImages : []).filter((d) => {
      if (typeof d !== 'string') return false;
      if (esDireccionDeArchivoPropia(d)) return true;
      try {
        const u = new URL(d);
        return /^https?:$/.test(u.protocol) && esDireccionDeArchivoPropia(u.pathname + u.search);
      } catch {
        return false;
      }
    });

    // Combine existing and new images
    if (newImageUrls.length > 0 || req.body.existingImages !== undefined) {
      updateData.images = [...existingImages, ...newImageUrls];
    }
    // Remove existingImages from updateData (it's not a real field)
    delete updateData.existingImages;

    // El pie de cada foto: las que quedan conservan el suyo (o el nuevo texto) y las recién subidas toman el suyo por orden.
    const piesDeAntes = leerMapaDePies(req.body.existingCaptions) ?? ((job as any).imageCaptions || {});
    if (updateData.images !== undefined || req.body.existingCaptions !== undefined) {
      updateData.imageCaptions = piesDeLasFotos(updateData.images !== undefined ? existingImages : (job.images || []), piesDeAntes, newImageUrls, leerPies(req.body.imageCaptions));
    }

    if (req.body.destination !== undefined) {
      const destinoLeido = leerDestino(req.body.destination);
      if (destinoLeido.ok === false) {
        res.status(400).json({ success: false, code: 'DESTINO_INVALIDO', message: destinoLeido.mensaje });
        return;
      }
      updateData.destination = destinoLeido.destino;
    }

    // Parse tags if sent as JSON string
    if (updateData.tags && typeof updateData.tags === 'string') {
      try {
        updateData.tags = JSON.parse(updateData.tags);
      } catch (e) {
        updateData.tags = [];
      }
    }

    // Parse vacancyTaskAssignments if sent as JSON string
    if (updateData.vacancyTaskAssignments && typeof updateData.vacancyTaskAssignments === 'string') {
      try {
        updateData.vacancyTaskAssignments = JSON.parse(updateData.vacancyTaskAssignments);
      } catch (e) {
        updateData.vacancyTaskAssignments = [];
      }
    }

    // Handle endDateFlexible
    if (newEndDateFlexible !== undefined) {
      updateData.endDateFlexible = newEndDateFlexible;
      if (newEndDateFlexible) {
        updateData.endDate = null; // Clear endDate if flexible
      }
    }

    // Validate endDate if not flexible
    if (!newEndDateFlexible && !req.body.endDate && !jobEndDateFlexible) {
      // Only require endDate if job wasn't already flexible
      res.status(400).json({
        success: false,
        message: "La fecha de fin es requerida si no seleccionaste 'Todavía no lo sé'",
      });
      return;
    }

    // If job has expired dates, only allow updating dates first
    if (hasExpiredDates) {
      // Check if new dates are being provided
      const { startDate, endDate } = req.body;

      // If switching to flexible, allow it
      if (newEndDateFlexible) {
        console.log(`📅 Job ${job.id} has expired dates, switching to flexible end date`);
      } else if (!startDate || !endDate) {
        res.status(400).json({
          success: false,
          message: "Este trabajo tiene fechas vencidas. Debes actualizar las fechas de inicio y fin antes de poder editar otros campos.",
          requiresDateUpdate: true,
        });
        return;
      } else {
        const newStartDate = fechaDelPedido(startDate);
        const newEndDate = fechaDelPedido(endDate, 'final');

        // Validate new dates are in the future
        if (newStartDate <= now) {
          res.status(400).json({
            success: false,
            message: "La nueva fecha de inicio debe ser posterior a la fecha actual.",
            requiresDateUpdate: true,
          });
          return;
        }

        if (newEndDate <= newStartDate) {
          res.status(400).json({
            success: false,
            message: "La fecha de fin debe ser posterior a la fecha de inicio.",
            requiresDateUpdate: true,
          });
          return;
        }

        // Only allow date fields to be updated when dates are expired
        // (unless new valid dates are provided, then allow all fields)
        console.log(`📅 Job ${job.id} has expired dates, updating with new dates: ${startDate} - ${endDate}`);
      }
    }

    // Check for overlapping jobs if dates or category changed
    const finalCategory = req.body.category || job.category;
    const finalStartDate = req.body.startDate ? fechaDelPedido(req.body.startDate) : new Date(job.startDate);
    const finalEndDateFlexible = newEndDateFlexible !== undefined ? newEndDateFlexible : jobEndDateFlexible;
    const finalEndDate = finalEndDateFlexible ? null : (req.body.endDate ? fechaDelPedido(req.body.endDate, 'final') : (job.endDate ? new Date(job.endDate) : null));

    // QA-006-02: la misma regla que cancela sola la publicación decide si se puede guardar sin fecha de fin. Solo mientras nadie fue elegido
    // (el barrido tampoco toca un trabajo con personas elegidas).
    {
      const flexibleAlFinal = req.body.endDateFlexible !== undefined ? newEndDateFlexible : jobEndDateFlexible && !req.body.endDate;
      const sinElegidos = !Array.isArray(job.selectedWorkers) || job.selectedWorkers.length === 0;
      const motivo = sinElegidos && flexibleAlFinal
        ? motivoDelFinFlexibleFueraDePlazo({ startDate: finalStartDate, endDate: null, endDateFlexible: true })
        : null;
      if (motivo) {
        res.status(400).json({ success: false, code: FIN_FLEXIBLE_FUERA_DE_PLAZO, message: motivo, requiresDateUpdate: true });
        return;
      }
    }

    // Only check overlap if dates or category have changed
    const datesChanged = req.body.startDate || req.body.endDate || newEndDateFlexible !== undefined;
    const categoryChanged = req.body.category && req.body.category !== job.category;

    if (datesChanged || categoryChanged) {
      // Find user's OTHER existing active jobs (exclude current job)
      const existingJobs = await Job.findAll({
        where: {
          clientId: req.user.id,
          id: { [Op.ne]: job.id }, // Exclude current job
          status: {
            [Op.in]: ['open', 'in_progress', 'pending_payment', 'pending_approval']
          }
        },
        attributes: ['id', 'title', 'category', 'startDate', 'endDate', 'endDateFlexible']
      });

      // Check for date overlap with same category type
      for (const existingJob of existingJobs) {
        const existingStartDate = new Date(existingJob.startDate);
        const existingEndDate = existingJob.endDateFlexible ? null : (existingJob.endDate ? new Date(existingJob.endDate) : null);

        // Check if dates overlap
        let datesOverlap = false;

        // If either job has flexible end date, check if start dates are on the same day
        if (finalEndDateFlexible || existingJob.endDateFlexible) {
          const newStart = finalStartDate.toDateString();
          const existingStart = existingStartDate.toDateString();
          datesOverlap = newStart === existingStart;
        } else if (finalEndDate && existingEndDate) {
          // Both have fixed dates - check proper overlap
          datesOverlap = finalStartDate <= existingEndDate && finalEndDate >= existingStartDate;
        }

        if (datesOverlap) {
          // Check if categories can overlap (only different types can overlap)
          if (!canJobsOverlap(finalCategory, existingJob.category)) {
            const existingCategoryInfo = getCategoryById(existingJob.category);
            const newCategoryInfo = getCategoryById(finalCategory);

            res.status(400).json({
              success: false,
              message: `No puedes modificar este trabajo porque se superpondría con tu trabajo "${existingJob.title}" (${existingCategoryInfo?.label || existingJob.category}). Los trabajos presenciales no pueden superponerse entre sí.`,
              overlappingJob: {
                id: existingJob.id,
                title: existingJob.title,
                category: existingJob.category,
                startDate: existingJob.startDate,
                endDate: existingJob.endDate
              }
            });
            return;
          }
        }
      }
    }

    // Si cambian las fechas, se guardan las anteriores: el panel de administración muestra de dónde viene la fecha nueva.
    const cambioDeFecha = (campo: 'startDate' | 'endDate') =>
      updateData[campo] !== undefined && new Date(updateData[campo]).getTime() !== new Date((job as any)[campo] ?? 0).getTime();
    if (cambioDeFecha('startDate') || cambioDeFecha('endDate')) {
      updateData.rescheduledFrom = { startDate: job.startDate, endDate: job.endDate ?? null, at: new Date().toISOString() };
    }

    if (editadaMientrasPausada) {
      updateData.reviewedAt = null;
      updateData.reviewedBy = null;
      // D-M05: se editó en pausa, así que al reactivar ya no es «sin cambios» y pasa por revisión (resume lee `previousStatus`).
      updateData.previousStatus = 'pending_approval';
    }

    if (requiresReapproval && hayQuePagarDeNuevo) {
      updateData.status = 'pending_payment';
      updateData.publicationPaid = false;
      updateData.rejectedReason = null;
      updateData.reviewedBy = null;
      updateData.reviewedAt = null;
    } else if (requiresReapproval) {
      updateData.status = 'pending_approval';
      updateData.rejectedReason = null; // Clear previous rejection reason
      updateData.reviewedBy = null;
      updateData.reviewedAt = null;
      console.log(`📝 Job ${job.id} was ${previousStatus}, changing to pending_approval after edit`);
    }

    // ============================================
    // VALIDACIÓN DE CAMBIO DE PRECIO
    // Si el precio aumenta, requiere pago de diferencia + comisión
    // ============================================
    const newPrice = req.body.price !== undefined ? Number(req.body.price) : null;
    const oldPrice = Number(job.price);

    // Con alguien ya contratado, lo acordado (precio y fechas) no se cambia desde la publicación: se acuerda en el contrato.
    const cambiaDeVerdad = (campo: 'startDate' | 'endDate') => {
      if (updateData[campo] === undefined) return false;
      const minuto = (v: unknown) => (v ? Math.floor(new Date(v as string).getTime() / 60_000) : null);
      return minuto(updateData[campo]) !== minuto((job as any)[campo]);
    };
    if (!requiresReapproval && (cambiaDeVerdad('startDate') || cambiaDeVerdad('endDate')) && (await contratosVigentesDelTrabajo(String(job.id))) > 0) {
      res.status(409).json({ success: false, code: 'FECHAS_ACORDADAS_EN_EL_CONTRATO', message: "Las fechas ya están acordadas en el contrato. Para cambiarlas, pedí el cambio desde el contrato: la otra parte lo tiene que aceptar." });
      return;
    }

    const cambiaElPrecio = newPrice !== null && Number.isFinite(newPrice) && newPrice !== oldPrice && !hayQuePagarDeNuevo;
    // Con la publicación pagada el precio se cambia SOLO por «Cambiar presupuesto»: analiza los saldos, avisa lo que va a pasar y, con alguien elegido, pide su aceptación.
    if (cambiaElPrecio && job.publicationPaid) {
      res.status(409).json({ success: false, code: 'USAR_CAMBIAR_PRESUPUESTO', message: 'El precio de una publicación pagada se cambia con «Cambiar presupuesto», con el trabajo ya publicado. Guardá acá los otros cambios con el mismo precio.' });
      return;
    }
    // Sin pagar: el precio nuevo se guarda con el resto, sin mover plata.
    if (cambiaElPrecio) {
      const frenado = await bloqueoParaCambiarElPrecio(job, requiresReapproval ? { status: 'draft', startDate: updateData.startDate ?? job.startDate, soloContratos: true } : {});
      if (frenado) {
        res.status(409).json({ success: false, code: frenado.codigo, message: frenado.mensaje });
        return;
      }
    }

    // Con alguien elegido, lo acordado (descripción, lugar, fotos, requisitos…) NO se cambia por cuenta de quien contrató: se PIDE y aceptan TODAS las personas elegidas; hasta entonces el trabajo
    // queda como estaba (pedido del dueño, 2026-12-03). El precio y las fechas ya tienen sus propias puertas más arriba. El formulario manda todo cada vez: solo cuenta lo que cambia de verdad.
    {
      const situacionDeCambios = await situacionDelTrabajo(job as any);
      await retirarPedidosDelTrabajoSinSentido(job as any, situacionDeCambios);
      const cambiosDeLoAcordado = situacionDeCambios.modo === 'directo' ? [] : camposDelTrabajoQueCambian(columnasAcordadas(job as any), updateData);
      if (cambiosDeLoAcordado.length > 0) {
        if (situacionDeCambios.modo === 'cerrado') {
          res.status(409).json({ success: false, code: 'TRABAJO_CERRADO', message: situacionDeCambios.motivo });
          return;
        }
        const libres = Object.fromEntries(CAMPOS_QUE_SE_CAMBIAN_DIRECTO.filter((c) => updateData[c] !== undefined).map((c) => [c, updateData[c]]));
        const pedido = await pedirCambioDelTrabajo({ job: job as any, quienId: String(req.user.id), cambios: cambiosDeLoAcordado, antes: columnasAcordadas(job as any) });
        if (Object.keys(libres).length > 0) await job.update(libres);
        cacheService.delPattern('jobs:*');
        res.json({
          success: true,
          pedidoDeCambio: pedido,
          job: (await Job.findByPk(job.id))?.toJSON(),
          message: 'Pedido enviado: el trabajo queda como estaba hasta que todas las personas elegidas lo acepten.',
        });
        return;
      }
      // Con personas elegidas, lo que el formulario reenvía «igual» (salvo mayúsculas, espacios o el formato de un número) no pisa lo guardado: reescribir el texto de lo acordado sin pedirlo sería
      // un cambio sin aceptación.
      if (situacionDeCambios.modo !== 'directo') {
        const guardadas = columnasAcordadas(job as any);
        for (const col of COLUMNAS_QUE_SE_PUEDEN_APLICAR) {
          if (updateData[col] !== undefined && valorParaComparar(col, guardadas[col]) === valorParaComparar(col, updateData[col])) delete updateData[col];
        }
      }
    }

    // Cancelada sola por no cargar la fecha de fin a tiempo: con una fecha u hora nueva vuelve a publicarse en el momento.
    if (job.status === 'suspended' && !updateData.status) {
      const fechasNuevas = {
        startDate: updateData.startDate ?? job.startDate,
        endDate: updateData.endDate !== undefined ? updateData.endDate : job.endDate,
        endDateFlexible: updateData.endDateFlexible !== undefined ? updateData.endDateFlexible : job.endDateFlexible,
      };
      if (fechasNuevas.endDateFlexible) fechasNuevas.endDate = null;
      if (puedeVolverAPublicarse(fechasNuevas)) {
        updateData.status = 'open';
        if (fechasNuevas.endDate) updateData.endDateFlexible = false;
      }
    }

    // Update the job
    await job.update(updateData);
    // Las postulaciones que esperaban respuesta eran por el precio anterior.
    if (cambiaElPrecio) await quitarPostuladosPorCambioDePrecio(job, oldPrice, Number(job.price));

    // Invalidate jobs cache
    cacheService.delPattern('jobs:*');

    // Fetch updated job with associations
    const updatedJob = await Job.findByPk(req.params.id, {
      include: [
        {
          model: User,
          as: 'client',
          attributes: ['id', 'name', 'avatar', 'rating', 'reviewsCount']
        },
        {
          model: User,
          as: 'doer',
          attributes: ['id', 'name', 'avatar', 'rating', 'reviewsCount'],
          required: false
        }
      ]
    });

    // Send real-time notifications via Socket.io
    socketService.notifyJobUpdate(
      job.id,
      req.user.id,
      {
        action: 'updated',
        job: updatedJob?.toJSON()
      }
    );

    // Also notify admin panel
    socketService.notifyAdminJobUpdated(updatedJob?.toJSON());

    // If job was resubmitted for approval, notify as a new job for admin
    if (requiresReapproval && !hayQuePagarDeNuevo && updatedJob) {
      socketService.notifyNewJob(updatedJob.toJSON());
      console.log(`🔔 Job ${job.id} resubmitted for approval, notified admin panel`);
    }

    res.json({
      success: true,
      job: updatedJob?.toJSON(),
      message: (hayQuePagarDeNuevo
        ? "Trabajo reprogramado. Falta pagar la publicación para volver a publicarla."
        : requiresReapproval
          ? "Trabajo actualizado y enviado para aprobación"
          : "Trabajo actualizado exitosamente"),
      requiresApproval: requiresReapproval && !hayQuePagarDeNuevo,
      requiresPayment: hayQuePagarDeNuevo,
      redirectTo: hayQuePagarDeNuevo ? `/jobs/${job.id}/payment` : undefined,
    });
  } catch (error: any) {
    if (error instanceof ErrorDeCambio) {
      res.status(error.estado).json({ success: false, code: error.code, message: error.message });
      return;
    }
    console.error('❌ Error updating job:', error.message);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

const ES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Los pedidos de cambio del trabajo los ven y responden quien contrató y las personas elegidas: se carga el trabajo y se comprueba que la persona sea parte. */
const cargarTrabajoParaCambios = async (req: AuthRequest, res: Response): Promise<Job | null> => {
  if (!ES_UUID.test(String(req.params.id))) {
    res.status(404).json({ success: false, message: "Trabajo no encontrado" });
    return null;
  }
  const trabajo = await Job.findByPk(req.params.id);
  if (!trabajo) {
    res.status(404).json({ success: false, message: "Trabajo no encontrado" });
    return null;
  }
  if (String(trabajo.clientId) !== String(req.user.id) && !(await elegidosDelTrabajo(trabajo as any)).includes(String(req.user.id))) {
    res.status(403).json({ success: false, message: "No tenés permiso sobre los cambios de este trabajo" });
    return null;
  }
  return trabajo;
};

/** Lo que la pantalla necesita para mostrar los cambios del trabajo: cómo se cambia AHORA (el servidor decide) y la cronología. */
const cambiosParaLaPantalla = async (trabajo: Job) => {
  const situacion = await situacionDelTrabajo(trabajo as any);
  // Un pedido que ya no tiene sentido (venció el contrato, se cerró el trabajo) se retira antes de mostrarlo como pendiente.
  await retirarPedidosDelTrabajoSinSentido(trabajo as any, situacion);
  return { modoDeCambio: situacion.modo, motivoSinCambios: situacion.motivo, cambios: await historialDeCambiosDelTrabajo(String(trabajo.id)) };
};

const contestarSiEsDeCambios = (error: unknown, res: Response): boolean => {
  if (!(error instanceof ErrorDeCambio)) return false;
  res.status(error.estado).json({ success: false, code: error.code, message: error.message });
  return true;
};

// @route   GET /api/jobs/:id/cambios
// @desc    Los pedidos de cambio del trabajo (cronología) y cómo se cambia el trabajo ahora (pedido del dueño, 2026-12-03)
// @access  Private (quien contrató o quien está elegido)
router.get("/:id/cambios", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const trabajo = await cargarTrabajoParaCambios(req, res);
    if (!trabajo) return;
    res.json({ success: true, esDueno: String(trabajo.clientId) === String(req.user.id), ...(await cambiosParaLaPantalla(trabajo)) });
  } catch (error: any) {
    if (contestarSiEsDeCambios(error, res)) return;
    res.status(500).json({ success: false, message: error.message || "Error del servidor" });
  }
});

// @route   POST /api/jobs/:id/cambios/:cambioId/responder
// @desc    Una persona elegida acepta o rechaza el pedido. Cuando aceptaron todas, el cambio se aplica al trabajo.
// @access  Private (a quien le toca responder)
router.post("/:id/cambios/:cambioId/responder", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!ES_UUID.test(String(req.params.cambioId))) {
      res.status(404).json({ success: false, code: 'PEDIDO_NO_ENCONTRADO', message: 'No encontramos ese pedido de cambio.' });
      return;
    }
    if (typeof req.body?.acepta !== 'boolean' && req.body?.acepta !== 'true' && req.body?.acepta !== 'false') {
      res.status(400).json({ success: false, code: 'DATOS_INVALIDOS', message: 'Tenés que aceptar o rechazar.' });
      return;
    }
    const trabajo = await cargarTrabajoParaCambios(req, res);
    if (!trabajo) return;
    const { resultado, cambio } = await responderCambioDelTrabajo({ job: trabajo as any, cambioId: req.params.cambioId, quienId: String(req.user.id), acepta: req.body.acepta === true || req.body.acepta === 'true', motivo: req.body.motivo });
    const mensaje =
      resultado === 'aplicado' ? 'Aceptado: el cambio ya está aplicado al trabajo.' : resultado === 'rechazado' ? 'Rechazado: el trabajo queda como estaba.' : resultado === 'registrado' ? 'Aceptado. Falta la respuesta de las demás personas elegidas.' : resultado === 'vencido' ? 'Ese pedido venció: el contrato terminó antes de que lo respondieran. El trabajo queda como estaba.' : 'Ese pedido ya no se puede aplicar: el trabajo queda como estaba.';
    res.json({ success: true, resultado, message: mensaje, cambio, ...(await cambiosParaLaPantalla((await Job.findByPk(trabajo.id)) ?? trabajo)) });
  } catch (error: any) {
    if (contestarSiEsDeCambios(error, res)) return;
    res.status(500).json({ success: false, message: error.message || "Error del servidor" });
  }
});

// @route   DELETE /api/jobs/:id/cambios/:cambioId
// @desc    Quien hizo el pedido lo retira mientras nadie lo resolvió.
// @access  Private (quien lo pidió)
router.delete("/:id/cambios/:cambioId", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!ES_UUID.test(String(req.params.cambioId))) {
      res.status(404).json({ success: false, code: 'PEDIDO_NO_ENCONTRADO', message: 'No encontramos ese pedido de cambio.' });
      return;
    }
    const trabajo = await cargarTrabajoParaCambios(req, res);
    if (!trabajo) return;
    const cambio = await retirarPedidoDelTrabajo({ job: trabajo as any, cambioId: req.params.cambioId, quienId: String(req.user.id) });
    res.json({ success: true, message: 'Retiraste el pedido.', cambio, ...(await cambiosParaLaPantalla(trabajo)) });
  } catch (error: any) {
    if (contestarSiEsDeCambios(error, res)) return;
    res.status(500).json({ success: false, message: error.message || "Error del servidor" });
  }
});

// @route   POST /api/jobs/:id/restore
// @desc    Recuperar de la papelera: vuelve con el estado y los datos que tenía
// @access  Private (solo quien lo publicó, dentro de los 30 días)
router.post("/:id/restore", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const desde = new Date(Date.now() - DIAS_EN_LA_PAPELERA * 86_400_000);
    const job = /^[0-9a-f-]{36}$/i.test(String(req.params.id))
      ? await Job.findOne({ where: { id: req.params.id, clientId: req.user.id, deletedAt: { [Op.gte]: desde } } as any, paranoid: false })
      : null;
    if (!job) {
      res.status(404).json({ success: false, message: "Ese trabajo no está en tu papelera." });
      return;
    }
    await job.restore();
    job.deletedBy = null as any;
    await job.save();
    await logEvento({
      action: 'job.restored_by_owner',
      actor: `user:${req.user.id}`,
      performedBy: String(req.user.id),
      category: 'system',
      severity: 'low',
      description: `El dueño recuperó de la papelera el trabajo «${job.title}».`,
      targetModel: 'Job',
      targetId: String(job.id),
      targetIdentifier: job.title,
      metadata: { estado: job.status },
    });
    cacheService.delPattern('jobs:*');
    socketService.notifyJobUpdate(job.id, req.user.id, { action: 'restored', job: job.toJSON() });
    res.json({ success: true, message: "Trabajo recuperado: quedó como estaba.", job: { id: job.id, title: job.title, status: job.status } });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || "Error del servidor" });
  }
});

// @route   DELETE /api/jobs/:id
// @desc    Eliminar trabajo
// @access  Private
router.delete("/:id", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const job = await Job.findByPk(req.params.id);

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
        message: "No tienes permiso para eliminar este trabajo",
      });
      return;
    }

    // Un trabajo pagado y vigente no se elimina: se cancela, que es lo que devuelve la plata según los términos. Antes solo la pantalla lo impedía.
    if ((job as any).publicationPaid && !['cancelled', 'rejected'].includes(String(job.status))) {
      res.status(409).json({ success: false, code: 'CANCELAR_PRIMERO', message: "Este trabajo está pagado: primero cancelalo (así se liquida tu pago) y después lo podés eliminar." });
      return;
    }
    if (!(job as any).publicationPaid && (job as any).publicationPaymentId && (await Payment.count({ where: { id: (job as any).publicationPaymentId, status: 'pending_verification' } as any })) > 0) {
      res.status(409).json({ success: false, code: 'PAGO_EN_REVISION', message: "Hay un pago de esta publicación en revisión. Cuando se resuelva la podés eliminar." });
      return;
    }

    const jobId = job.id;
    const jobTitle = job.title;

    // Importar Proposal
    const { Proposal } = await import('../models/sql/Proposal.model.js');

    // Verificar contratos en progreso o completados (no se pueden eliminar)
    const inProgressContracts = await Contract.findAll({
      where: {
        jobId: job.id,
        status: { [Op.in]: ['in_progress', 'awaiting_confirmation', 'completed'] }
      }
    });

    if (inProgressContracts.length > 0) {
      res.status(400).json({
        success: false,
        message: "No puedes eliminar un trabajo que tiene contratos en progreso o completados.",
      });
      return;
    }

    // Obtener contratos activos (pending, ready, accepted) para cancelarlos
    const activeContracts = await Contract.findAll({
      where: {
        jobId: job.id,
        status: { [Op.in]: ['pending', 'ready', 'accepted'] }
      },
      include: [{ model: User, as: 'doer', attributes: ['id', 'name', 'email'] }]
    });

    // Cancelar contratos activos y notificar a los workers
    for (const contract of activeContracts) {
      contract.status = 'cancelled';
      contract.cancellationReason = 'El trabajo fue eliminado por el cliente';
      contract.cancelledBy = req.user.id;
      await contract.save();

      if (contract.doerId) {
        // Crear notificación persistente
        await Notification.create({
          recipientId: contract.doerId,
          type: 'warning',
          title: 'Contrato cancelado',
          message: `El trabajo "${jobTitle}" ha sido eliminado por el cliente. Tu contrato ha sido cancelado.`,
          category: 'contract',
          relatedId: contract.id,
          data: { jobId, jobTitle, contractId: contract.id, action: 'job_deleted' }
        });

        // Notificar en tiempo real
        // La notificación llega en vivo sola: la engancha el modelo (services/avisosPorCambios.ts).
      }
    }

    // Obtener propuestas aprobadas que no tienen contrato (workers seleccionados sin contrato aún)
    const approvedProposals = await Proposal.findAll({
      where: {
        jobId: job.id,
        status: 'approved'
      },
      include: [{ model: User, as: 'freelancer', attributes: ['id', 'name'] }]
    });

    // Notificar a workers con propuestas aprobadas (si no fueron notificados ya por contrato)
    const notifiedWorkerIds = new Set(activeContracts.map(c => c.doerId));
    for (const proposal of approvedProposals) {
      if (proposal.freelancerId && !notifiedWorkerIds.has(proposal.freelancerId)) {
        // Crear notificación persistente
        await Notification.create({
          recipientId: proposal.freelancerId,
          type: 'warning',
          title: 'Trabajo eliminado',
          message: `El trabajo "${jobTitle}" para el que fuiste seleccionado ha sido eliminado por el cliente.`,
          category: 'job',
          relatedId: jobId,
          data: { jobId, jobTitle, action: 'job_deleted' }
        });

        // Notificar en tiempo real
        // La notificación llega en vivo sola: la engancha el modelo (services/avisosPorCambios.ts).
      }
    }

    // No se borra nada de lo relacionado (tareas, postulaciones, chats, contratos): se esconde junto con el trabajo y vuelve entero si se recupera de la papelera.
    // El trabajo NO se borra: queda guardado como eliminado (pedido del dueño, 2026-11-23). Su dueño lo ve 30 días en «Ver papelera de trabajos»; el equipo lo ve siempre.
    job.deletedBy = String(req.user.id);
    await job.save();
    await job.destroy();
    await logEvento({
      action: 'job.deleted_by_owner',
      actor: `user:${req.user.id}`,
      performedBy: String(req.user.id),
      category: 'system',
      severity: 'medium',
      description: `El dueño eliminó el trabajo «${jobTitle}» (queda guardado como eliminado).`,
      targetModel: 'Job',
      targetId: String(jobId),
      targetIdentifier: jobTitle,
      metadata: { estado: job.status, precio: Number(job.price) || 0, publicacionPagada: !!(job as any).publicationPaid, contratosCancelados: activeContracts.length },
    });

    // Invalidate jobs cache
    cacheService.delPattern('jobs:*');

    // Send real-time notifications via Socket.io
    socketService.notifyJobUpdate(
      jobId,
      req.user.id,
      {
        action: 'deleted',
        jobId
      }
    );

    res.json({
      success: true,
      message: "Trabajo eliminado: queda 30 días en «Ver papelera de trabajos».",
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   PUT /api/jobs/:id/apply
// Cerrada (2026-11-29): dejaba que cualquier cuenta se quedara con cualquier trabajo abierto (la anotaba como elegida y lo ponía «en curso», sin que quien publicó
// aceptara, sin contrato y sin mirar el pago). Ninguna pantalla la usaba. A un trabajo se entra solo postulándose: POST /api/proposals.
router.put("/:id/apply", protect, (_req: AuthRequest, res: Response): void => {
  res.status(410).json({ success: false, code: 'USAR_POSTULACIONES', message: 'Para postularte usá el botón «Postularme» del trabajo.' });
});

// @route   POST /api/jobs/:id/initiate-payment
// @desc    Iniciar pago para publicar trabajo
// @access  Private
router.post("/:id/initiate-payment", protect, requireKyc, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const job = await Job.findByPk(req.params.id);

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
        message: "No tienes permiso para publicar este trabajo",
      });
      return;
    }

    // Verificar que el job esté en estado draft
    if (job.status !== "draft") {
      res.status(400).json({
        success: false,
        message: "Este trabajo ya ha sido publicado o procesado",
      });
      return;
    }

    // Verificar si ya pagó
    if (job.publicationPaid) {
      res.status(400).json({
        success: false,
        message: "Este trabajo ya fue pagado",
      });
      return;
    }

    // TODO: Definir el costo de publicación (puede ser fijo o basado en duración/categoría)
    const PUBLICATION_FEE = 10; // $10 USD por publicar un trabajo

    // Guardar el jobId en la sesión para usarlo después del pago
    job.status = "pending_payment";
    job.publicationAmount = PUBLICATION_FEE;
    await job.save();

    res.json({
      success: true,
      message: "Procede al pago para publicar tu trabajo",
      jobId: job.id,
      publicationFee: PUBLICATION_FEE,
      paymentUrl: `/payment/job-publication?jobId=${job.id}&amount=${PUBLICATION_FEE}`,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// ============================================
// PRESUPUESTO: la ÚNICA puerta que cambia el precio de una publicación (reglas en shared/jobs/cambioDePresupuesto.ts; lógica en services/cambioDePresupuesto.ts)
// ============================================
function responderCambioFrenado(res: Response, error: any): void {
  if (error instanceof CambioFrenado) {
    res.status(error.estado).json({ success: false, code: error.codigo, message: error.message });
    return;
  }
  if (error instanceof ErrorDeDinero) {
    res.status(409).json({ success: false, code: error.codigo, message: `${CATALOGO_DE_PROBLEMAS[error.codigo].paraElUsuario} (${error.codigo})` });
    return;
  }
  console.error('Error al cambiar el presupuesto:', error);
  res.status(500).json({ success: false, message: 'No pudimos cambiar el presupuesto. Revisá el trabajo y probá de nuevo.' });
}

const precioPedido = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null);

async function trabajoPropio(req: AuthRequest, res: Response): Promise<any | null> {
  const job = await Job.findByPk(req.params.id);
  if (!job) {
    res.status(404).json({ success: false, message: "Trabajo no encontrado" });
    return null;
  }
  if (job.clientId !== req.user.id) {
    res.status(403).json({ success: false, message: "No tienes permiso para modificar este trabajo" });
    return null;
  }
  return job;
}

// @route   POST /api/jobs/:id/budget/analisis
// @desc    Qué va a pasar si el presupuesto cambia (no cambia nada). La pantalla se lo muestra a quien publicó antes de que acepte.
// @access  Private (quien publicó)
router.post("/:id/budget/analisis", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const nuevo = precioPedido(req.body?.newPrice);
    if (!nuevo) {
      res.status(400).json({ success: false, message: "El nuevo presupuesto debe ser un número mayor a 0" });
      return;
    }
    const job = await trabajoPropio(req, res);
    if (!job) return;
    const analisis = await analizarCambio(job, nuevo);
    res.json({ success: true, analisis, efectos: analisis.puede ? efectosDelCambio(analisis) : [] });
  } catch (error: any) {
    responderCambioFrenado(res, error);
  }
});

// @route   PATCH /api/jobs/:id/budget
// @desc    Cambiar el presupuesto. Con consecuencias (plata, postulaciones o aceptación de alguien) hace falta `aceptaEfectos: true`.
// @access  Private (quien publicó)
router.patch("/:id/budget", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { reason, aceptaEfectos } = req.body || {};
    const nuevo = precioPedido(req.body?.newPrice);
    if (!nuevo) {
      res.status(400).json({ success: false, message: "El nuevo presupuesto debe ser un número mayor a 0" });
      return;
    }
    if (!reason || typeof reason !== 'string' || reason.trim().length < 10) {
      res.status(400).json({ success: false, message: "Debes proporcionar una razón de al menos 10 caracteres" });
      return;
    }
    const job = await trabajoPropio(req, res);
    if (!job) return;
    // Un aumento ya pagado que espera al administrador no se puede pisar con otro monto: el pago corresponde al anterior.
    if (await aumentoPagadoEnRevision(job)) {
      res.status(409).json({ success: false, code: 'AUMENTO_PAGADO_EN_REVISION', message: "Ya pagaste un aumento de este trabajo y está en revisión. Cuando se apruebe podés cambiar el presupuesto de nuevo." });
      return;
    }
    const r = await cambiarElPresupuesto(String(job.id), { precioNuevo: nuevo, motivo: reason, aceptaEfectos: aceptaEfectos === true, por: String(req.user.id) });
    const actualizado: any = await Job.findByPk(job.id);

    if (r.tipo === 'falta_pagar') {
      res.status(402).json({
        success: false,
        requiresPayment: true,
        message: r.mensaje,
        amountRequired: r.aPagar,
        breakdown: {
          oldPrice: Number(job.price),
          newPrice: nuevo,
          priceDifference: r.desglose.diferencia,
          commission: r.desglose.comision,
          commissionRate: r.desglose.diferencia > 0 ? Math.round((r.desglose.comision / r.desglose.diferencia) * 1000) / 10 : 0,
          vat: r.desglose.iva,
          processingCharge: r.desglose.gastosDeTransferencia,
          balanceToUse: r.saldoAUsar,
          amountToPay: r.aPagar,
          total: r.aPagar,
        },
        redirectTo: `/jobs/${job.id}/payment?amount=${r.aPagar}&reason=budget_increase&oldPrice=${Number(job.price)}&newPrice=${nuevo}&balanceUsed=${r.saldoAUsar}`,
        job: { id: job.id, title: job.title, status: actualizado.status, newPrice: nuevo },
      });
      return;
    }
    res.json({
      success: true,
      tipo: r.tipo,
      message: r.mensaje,
      esperandoRespuesta: r.tipo === 'esperando_respuesta',
      postulantesQuitados: r.tipo === 'aplicado' ? r.postulantesQuitados : 0,
      job: { id: job.id, title: job.title, price: Number(actualizado.price), newPrice: nuevo },
      balanceUpdate: r.tipo === 'aplicado' && r.aFavor ? { refundedAmount: r.aFavor, pendiente: r.pendiente === true, disponibleDesde: r.disponibleDesde, newBalance: Number(((await User.findByPk(req.user.id, { attributes: ['id', 'balanceArs'] })) as any)?.balanceArs) || 0 } : undefined,
    });
  } catch (error: any) {
    responderCambioFrenado(res, error);
  }
});

// @route   GET /api/jobs/:id/budget/solicitud
// @desc    El cambio de presupuesto en curso, para quien publicó o para una persona elegida (ve solo su parte)
// @access  Private
router.get("/:id/budget/solicitud", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const job = await Job.findByPk(req.params.id);
    if (!job) {
      res.status(404).json({ success: false, message: "Trabajo no encontrado" });
      return;
    }
    res.json({ success: true, solicitud: await pedidoParaQuienMira(job, String(req.user.id)) });
  } catch (error: any) {
    responderCambioFrenado(res, error);
  }
});

// @route   POST /api/jobs/:id/budget/solicitud/responder
// @desc    Una persona elegida acepta o rechaza el cambio de presupuesto
// @access  Private
router.post("/:id/budget/solicitud/responder", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (typeof req.body?.acepta !== 'boolean') {
      res.status(400).json({ success: false, message: "Decinos si aceptás o no el cambio." });
      return;
    }
    const r = await responderElCambio(String(req.params.id), String(req.user.id), req.body.acepta);
    res.json({ success: true, tipo: r.tipo, message: r.mensaje });
  } catch (error: any) {
    responderCambioFrenado(res, error);
  }
});

// @route   DELETE /api/jobs/:id/budget/solicitud
// @desc    Quien publicó retira el pedido de cambio
// @access  Private
router.delete("/:id/budget/solicitud", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const job = await trabajoPropio(req, res);
    if (!job) return;
    await cancelarElPedido(String(job.id));
    res.json({ success: true, message: "Retiraste el pedido: el presupuesto sigue como estaba." });
  } catch (error: any) {
    responderCambioFrenado(res, error);
  }
});

// @route   PATCH /api/jobs/:id/cancel-budget-change
// @desc    Cancelar el cambio de presupuesto pendiente y restaurar el estado anterior
// @access  Private (only job owner)
router.patch("/:id/cancel-budget-change", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const job = await Job.findByPk(req.params.id);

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
        message: "No tienes permiso para modificar este trabajo",
      });
      return;
    }

    // Verificar que hay un cambio de presupuesto pendiente
    if (!job.pendingNewPrice && !job.pendingPaymentAmount) {
      res.status(400).json({
        success: false,
        message: "No hay cambio de presupuesto pendiente",
      });
      return;
    }

    // Con el aumento ya pagado y esperando al administrador no se cancela: la plata está cobrada y el precio se aplica
    // al aprobarse (o solo, pasado el plazo). Si no, quedaría un pago confirmado sin nada que lo respalde.
    if (await aumentoPagadoEnRevision(job)) {
      res.status(409).json({
        success: false,
        code: 'AUMENTO_PAGADO_EN_REVISION',
        message: "Ya pagaste este aumento y está en revisión: no se puede cancelar. Si querés deshacerlo, escribinos desde el Centro de ayuda.",
      });
      return;
    }

    // Restaurar el estado anterior (con alguien elegido el trabajo no se pausa: su estado siguió su curso y no se toca).
    const previousStatus = ['paused', 'pending_payment'].includes(job.status) ? job.previousStatus || 'open' : job.status;

    await job.update({
      pendingNewPrice: null,
      pendingPaymentAmount: 0,
      pendingBalanceDeduction: 0,
      previousStatus: null,
      priceChangeReason: null,
      status: previousStatus,
      budgetChangeRequest: null,
    });

    // Notificar actualización
    socketService.notifyJobStatusChanged(job.toJSON(), previousStatus);

    res.json({
      success: true,
      message: "Cambio de presupuesto cancelado. El trabajo ha sido restaurado.",
      job: {
        id: job.id,
        title: job.title,
        price: job.price,
        status: job.status,
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   PATCH /api/jobs/:id/pause
// @desc    Pausar una publicación de trabajo
// @access  Private (only job owner)
router.patch("/:id/pause", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const job = await Job.findByPk(req.params.id);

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
        message: "No tienes permiso para pausar este trabajo",
      });
      return;
    }

    // Se pausa lo publicado o lo que espera revisión: pausar es la alternativa a cancelar (pausás, editás y volvés a publicar).
    if (job.status !== "open" && job.status !== "pending_approval") {
      res.status(400).json({
        success: false,
        message: "Solo puedes pausar trabajos publicados o en revisión",
      });
      return;
    }

    // Si ya hay trabajadores seleccionados, no se puede pausar unilateralmente
    const hasAssignedWorkers = job.selectedWorkers && Array.isArray(job.selectedWorkers) && job.selectedWorkers.length > 0;
    if (hasAssignedWorkers) {
      res.status(400).json({
        success: false,
        message: "No podés pausar este trabajo porque ya tenés trabajadores asignados. Necesitás su aprobación para pausarlo.",
        requiresWorkerApproval: true,
      });
      return;
    }

    // Verificar que falten más de 24 horas para el inicio del trabajo
    const now = new Date();
    const startDate = new Date(job.startDate);
    const hoursUntilStart = (startDate.getTime() - now.getTime()) / (1000 * 60 * 60);

    if (hoursUntilStart <= 24) {
      res.status(400).json({
        success: false,
        message: "No puedes pausar el trabajo con menos de 24 horas de anticipación.",
      });
      return;
    }

    // Pausar el trabajo
    job.previousStatus = job.status;
    job.status = "paused";
    (job as any).pausedByAdmin = false;
    (job as any).pausedAt = new Date();
    await job.save();

    // Notificar actualizacion en tiempo real
    socketService.notifyJobStatusChanged(job.toJSON(), 'open');

    res.json({
      success: true,
      message: "Publicación pausada. Podés editarla y volver a publicarla, o cancelarla.",
      job,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   POST /api/jobs/:id/start-with-current
// @desc    Empezar el trabajo con los trabajadores ya confirmados (p. ej. 1 de 2): se cierran las vacantes que faltan
// @access  Private (job owner only)
router.post("/:id/start-with-current", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const job = await Job.findByPk(req.params.id);
    if (!job) { res.status(404).json({ success: false, message: "Trabajo no encontrado" }); return; }
    if (job.clientId !== req.user.id) { res.status(403).json({ success: false, message: "Sin permiso" }); return; }
    if (job.status !== "open") { res.status(409).json({ success: false, message: "Solo se puede empezar un trabajo publicado." }); return; }

    const elegidos: string[] = Array.isArray(job.selectedWorkers) ? (job.selectedWorkers as any) : [];
    const maxWorkers = Number(job.maxWorkers) || 1;
    if (elegidos.length < 1) { res.status(400).json({ success: false, message: "Todavía no elegiste a ningún trabajador." }); return; }
    if (elegidos.length >= maxWorkers) { res.status(400).json({ success: false, message: "El equipo ya está completo." }); return; }
    if ((job as any).partialStartAllowed === false) {
      res.status(409).json({ success: false, code: "EQUIPO_COMPLETO_REQUERIDO", message: "Esta publicación necesita el equipo completo: así la publicaste. No puede empezar con menos trabajadores." });
      return;
    }

    // Alcanza con que algún trabajador elegido haya aceptado su contrato: es el que va a trabajar.
    // El contrato nace «pending» con las dos aceptaciones marcadas (contratacion.ts): cuenta como aceptado (shared/contratos/aceptacion.ts).
    const delTrabajo = await Contract.findAll({ where: { jobId: job.id } as any, attributes: ["id", "status", "termsAcceptedByClient", "termsAcceptedByDoer"] });
    const aceptados = delTrabajo.filter((c: any) => contratoAceptadoPorLasDosPartes(c)).length;
    if (aceptados < 1) {
      res.status(409).json({ success: false, message: "Esperá a que al menos uno de los trabajadores elegidos acepte el contrato." });
      return;
    }

    // Se cierran las vacantes que faltan y se rechazan las postulaciones pendientes (ya no hay lugar).
    const pendientes = await Proposal.findAll({ where: { jobId: job.id, status: "pending" } as any });
    await Proposal.update({ status: "rejected" } as any, { where: { jobId: job.id, status: "pending" } as any });
    for (const p of pendientes as any[]) {
      await Notification.create({
        recipientId: p.freelancerId,
        type: "info",
        category: "proposal",
        title: "El trabajo ya tiene su equipo",
        message: `El dueño de "${job.title}" empezó con los trabajadores que ya había confirmado. Tu postulación quedó cerrada.`,
        relatedModel: "Job",
        relatedId: job.id,
        read: false,
      } as any).catch(() => {});
    }

    const lugaresPedidos = maxWorkers;
    job.maxWorkers = elegidos.length as any;
    if (!(job as any).doerId) (job as any).doerId = elegidos[0] as any;
    job.status = "in_progress";
    await job.save();

    // Los lugares que no se cubrieron ya no se van a contratar: lo que quedaba de su presupuesto vuelve al SALDO del cliente (un asiento del libro,
    // nunca un pedido de retiro). Si falla, se avisa a administración y el barrido lo reintenta.
    const devolucion = await intentarDevolverPresupuesto(String(job.id), { lugaresPedidos });
    // La notificación llega en vivo sola: la engancha el modelo (services/avisosPorCambios.ts).

    cacheService.delPattern("jobs:*");
    socketService.notifyJobStatusChanged(job.toJSON(), "open");
    socketService.notifyJobUpdate(job.id, req.user.id, { action: "updated", job: job.toJSON() });

    res.json({
      success: true,
      message: `El trabajo empieza con ${elegidos.length} trabajador${elegidos.length > 1 ? "es" : ""}. Se cerraron las vacantes que faltaban.${devolucion.repartido ? ` Como la publicación admitía empezar con menos, el presupuesto de las plazas sin cubrir se reparte entre quienes empiezan${elegidos.length === 1 ? " (esa persona cobra el 100 %)" : ""}: no queda saldo a favor.` : ""}${devolucion.aviso ? ` ${devolucion.aviso} No se retira solo: el retiro lo pedís vos.` : ""}`,
      plazasSinCubrirRepartidas: devolucion.repartido ? { monto: devolucion.repartido.monto, personas: devolucion.repartido.personas, lugares: devolucion.repartido.lugares } : null,
      saldoAFavor: devolucion.devuelto,
      saldoAFavorPendiente: devolucion.pendiente === true,
      saldoAFavorDesde: devolucion.disponibleDesde ?? null,
      job,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || "Error del servidor" });
  }
});

// @route   POST /api/jobs/:id/request-pause-approval
// @desc    Solicita al trabajador asignado que apruebe la pausa
// @access  Private (job owner only)
router.post("/:id/request-pause-approval", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const job = await Job.findByPk(req.params.id, {
      include: [
        { model: User, as: 'client', attributes: ['id', 'name'] },
      ]
    });

    if (!job) { res.status(404).json({ success: false, message: "Trabajo no encontrado" }); return; }
    if (job.clientId !== req.user.id) { res.status(403).json({ success: false, message: "Sin permiso" }); return; }
    if (job.status !== "open") { res.status(400).json({ success: false, message: "Solo trabajos abiertos" }); return; }

    const workers = job.selectedWorkers && Array.isArray(job.selectedWorkers) ? job.selectedWorkers : [];
    if (workers.length === 0) { res.status(400).json({ success: false, message: "No hay trabajadores asignados" }); return; }

    // Notify each assigned worker
    const { Notification } = await import('../models/sql/Notification.model.js');
    for (const workerId of workers) {
      await Notification.create({
        userId: workerId,
        type: 'pause_approval_request',
        title: 'Solicitud de pausa',
        message: `El cliente solicita pausar "${job.title}". Respondé para confirmar o rechazar.`,
        metadata: { jobId: job.id, clientId: req.user.id, action: 'pause_approval_request' },
      });
    }

    res.json({ success: true, message: `Solicitud enviada a ${workers.length} trabajador(es).` });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// @route   PATCH /api/jobs/:id/resume
// @desc    Reanudar una publicación de trabajo pausada
// @access  Private (only job owner)
router.patch("/:id/resume", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const job = await Job.findByPk(req.params.id);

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
        message: "No tienes permiso para reanudar este trabajo",
      });
      return;
    }

    // Verificar que el job esté pausado
    if (job.status !== "paused") {
      res.status(400).json({
        success: false,
        message: "Solo puedes reanudar trabajos pausados",
      });
      return;
    }

    // Con la hora de inicio ya pasada no se puede contratar (services/contratacion.ts): volver a publicarla así la dejaría otra vez sin poder
    // recibir a nadie. Primero se actualiza la fecha (regla del dueño, 2026-12-09; ver jobs/pausaSinPostulados.ts).
    if (laHoraDeInicioYaPaso(job.startDate)) {
      res.status(409).json({
        success: false,
        code: "FECHA_DE_INICIO_PASADA",
        message: "La fecha de inicio ya pasó: actualizá la fecha de la publicación antes de volver a publicarla.",
      });
      return;
    }

    // «Publicar» de nuevo. Si la pausó un administrador, o se editó mientras estaba pausada (se limpia `reviewedAt` al editar), o estaba en
    // revisión cuando se pausó, vuelve a pasar por la revisión de un administrador (cuando ese módulo está encendido): no se salta la
    // revisión editando una publicación pausada.
    const { moduloActivo } = await import("../services/moduleFlags.js");
    const { MODULO_APROBACION_DE_PUBLICACIONES } = await import("../../shared/constants/modulos.js");
    // D-M05 (dueño, 2026-12-12): sin cambios, ya publicada (moderada una vez) y con la fecha vigente vuelve publicada; si no, a revisión. shared/jobs/reactivarPublicacion.ts
    const requiereRevision = reactivarRequiereRevision({
      moduloDeAprobacionActivo: await moduloActivo(MODULO_APROBACION_DE_PUBLICACIONES, true),
      pausadaPorAdmin: !!(job as any).pausedByAdmin,
      conCambiosSinRevisar: job.previousStatus === "pending_approval",
      // Al pausar se guarda el estado de antes (abierta o en revisión); editarla en pausa lo pasa a 'pending_approval'.
      yaPublicada: job.previousStatus === "open",
      inicio: job.startDate,
    });
    job.status = requiereRevision ? "pending_approval" : "open";
    (job as any).pausedByAdmin = false;
    job.previousStatus = null as any;
    (job as any).pausedAt = null;
    // Se limpia la marca de pausa por inactividad y arranca de nuevo el
    // contador: si no, el cron la volveria a pausar en la proxima corrida.
    (job as any).pausedForInactivityAt = null;
    (job as any).resumedAt = new Date();
    await job.save();

    // Notificar actualizacion en tiempo real
    socketService.notifyJobStatusChanged(job.toJSON(), 'paused');
    if (requiereRevision) socketService.notifyNewJob(job.toJSON());

    res.json({
      success: true,
      message: requiereRevision
        ? "Publicación enviada: un administrador la revisa y, apenas la apruebe, queda visible."
        : "Publicación publicada nuevamente",
      requiresApproval: requiereRevision,
      job,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   PATCH /api/jobs/:id/cancel  (también POST: mobile lo llama así)
// @desc    Cancelar una publicación de trabajo
// @access  Private (only job owner)
//
// Mobile llamaba POST y acá solo existía PATCH: cancelar desde el celular
// devolvía 404 y nadie lo había probado. Se aceptan los dos.
const cancelarPublicacion = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const job = await Job.findByPk(req.params.id);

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
        message: "No tienes permiso para cancelar este trabajo",
      });
      return;
    }

    const isPendingApproval = job.status === "pending_approval";

    // Verificar que el job esté en un estado cancelable
    if (job.status !== "open" && job.status !== "paused" && job.status !== "pending_approval") {
      res.status(400).json({
        success: false,
        message: "Solo puedes cancelar trabajos publicados, pausados o pendientes de aprobación",
      });
      return;
    }

    const { reason } = req.body;
    /**
     * Por dónde quiere el cliente su plata: 'saldo' (queda en la app, se usa
     * sin costo) o 'devolucion' (sale por Mercado Pago al medio con que pagó,
     * descontando lo que corresponda). Cualquier otra cosa es 'saldo': ante un
     * valor que no se entiende, el camino que no depende de un tercero.
     */
    const salida: 'saldo' | 'devolucion' = req.body?.salida === 'devolucion' ? 'devolucion' : 'saldo';
    const { Notification } = await import('../models/sql/Notification.model.js');

    /**
     * Todavía esperando aprobación: NO se cancela sola. Sale de la cola de
     * "aprobar" y entra a la de "cancelar", que revisa un admin. Es el único
     * caso donde la comisión se devuelve (T&C 9.1), y por eso pasa por una
     * persona: automático, publicar-y-cancelar sería probar tarjetas gratis.
     */
    if (isPendingApproval) {
      if ((job as any).cancellationRequestedAt) {
        res.status(400).json({ success: false, message: "Ya pediste cancelar esta publicación. Un administrador la está revisando." });
        return;
      }
      (job as any).cancellationRequestedAt = new Date();
      job.cancellationReason = reason || null;
      // La elección se guarda ahora, no cuando el admin aprueba: entre las dos
      // cosas pueden pasar días y el cliente no vuelve a estar para elegir.
      (job as any).cancellationRefundPreference = salida;
      await job.save();
      cacheService.delPattern('jobs:*');

      const admins = await User.findAll({ where: { ...DONDE_ES_ADMIN }, attributes: ['id'] });
      for (const a of admins) {
        await Notification.create({
          recipientId: a.id,
          type: 'info',
          category: 'admin',
          title: 'Pedido de cancelación antes de aprobar',
          message:
            `El cliente pidió cancelar "${job.title}" mientras esperaba aprobación y eligió ` +
            `${salida === 'devolucion' ? 'que se le devuelva al medio con que pagó' : 'que quede como saldo a favor'}. ` +
            `Si aprobás la cancelación: precio y comisión vuelven (T&C 9.1); si la plata sale de la plataforma se retiene media comisión. El costo de procesamiento no vuelve.`,
          relatedModel: 'Job',
          relatedId: job.id,
          actionText: 'Revisar',
          sentVia: ['in_app'],
        } as any);
      }
      socketService.notifyJobStatusChanged(job.toJSON(), job.status);

      res.json({
        success: true,
        message:
          "Tu pedido de cancelación quedó en revisión. Cuando un administrador lo apruebe vas a poder elegir si el dinero queda como saldo a favor o se devuelve al medio con que pagaste. El costo de procesamiento del pago no vuelve: la pasarela ya lo cobró.",
        pendingReview: true,
        job,
      });
      return;
    }

    // Tiempo restante hasta el inicio del trabajo (define el reembolso aplicable)
    const now = new Date();
    const startDate = new Date(job.startDate);
    const hoursUntilStart = (startDate.getTime() - now.getTime()) / (1000 * 60 * 60);
    const previousStatus = job.status;

    // Cancelar el trabajo
    job.status = "cancelled";
    job.cancellationReason = reason || null;
    job.cancelledAt = new Date();
    job.cancelledById = req.user.id;
    job.cancelledByRole = 'owner'; // Cancelled by job owner
    await job.save();

    cacheService.delPattern('jobs:*');
    socketService.notifyJobStatusChanged(job.toJSON(), previousStatus);
    socketService.getIO().emit("jobs:refresh", {
      action: "cancelled",
      jobId: job.id,
      job: job.toJSON(),
      cancelledBy: 'owner'
    });

    // La liquidación (T&C 9.2 / 9.3) vive en services/jobCancellation.ts,
    // compartida con el rechazo y la cancelación aprobada por admin.
    const { liquidarCancelacionDePublicacion, mensajeDeCancelacion } = await import('../services/jobCancellation.js');
    const { avisosParaElUsuario } = await import('../services/controlesDeDinero.js');
    const r = await liquidarCancelacionDePublicacion(job, {
      aprobada: true,
      horasHastaInicio: hoursUntilStart,
      actor: { id: String(req.user.id), tipo: 'cliente' },
      motivo: reason || null,
      salida,
    });
    const { liq } = r;

    res.json({
      success: true,
      // Si pidió devolución y salió por MP, el mensaje es otro: la plata no
      // está en su saldo, está volviendo a su tarjeta.
      message:
        !r.plataMovida && liq.aCliente > 0
          ? `Se canceló "${job.title}". Todavía no pudimos acreditar tu dinero: administración lo está revisando y te avisamos apenas esté.`
          : r.salida === 'devolucion'
            ? `Se canceló "${job.title}" y se devolvieron $${r.devueltoPorMp.toLocaleString('es-AR')} al medio con que pagaste. Según el banco puede tardar unos días.`
            : mensajeDeCancelacion(liq, job.title, r.pendienteHasta),
      plataMovida: r.plataMovida,
      // Si el pago original sigue en Mercado Pago, lo que le toca queda a favor PENDIENTE (no es saldo, no se usa ni se retira) hasta esta fecha.
      pendienteHasta: r.pendienteHasta,
      saldoAFavorPendiente: r.pendienteHasta ? liq.aCliente : 0,
      refundTotal: liq.retieneApp === 0,
      salida: r.salida,
      devueltoPorMp: r.devueltoPorMp,
      // Lo que no se pudo hacer, si algo falló. El cliente tiene que saber que
      // administración lo está mirando, no descubrirlo por un saldo que no llega.
      // Para el cliente: qué le pasó a SU plata, en palabras. Los números y el código técnico van a administración, no a esta respuesta.
      problemas: avisosParaElUsuario(r.problemas).map((a) => a.mensaje),
      avisos: avisosParaElUsuario(r.problemas),
      refund: {
        toClient: liq.aCliente,
        toWorker: liq.aTrabajador,
        commissionWithheld: liq.retieneApp,
        // El procesamiento del pago: ya se fue a la pasarela, no vuelve.
        processingNotRefunded: liq.procesamientoNoVuelve,
        // Lo que se descuenta solo si retira el saldo a su banco.
        onWithdrawal: liq.alRetirar,
        rule: liq.regla,
      },
      job,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
};

router.patch("/:id/cancel", protect, cancelarPublicacion);
router.post("/:id/cancel", protect, cancelarPublicacion);

// Error handler for multer
router.use((error: any, req: Request, res: Response, next: any) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        success: false,
        message: 'El archivo es demasiado grande. Máximo 10MB por archivo.'
      });
    }
    if (error.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({
        success: false,
        message: 'Demasiados archivos. Máximo 5 imágenes.'
      });
    }
    return res.status(400).json({
      success: false,
      message: error.message
    });
  }
  if (error.message === 'Solo se permiten archivos de imagen') {
    return res.status(400).json({
      success: false,
      message: error.message
    });
  }
  next(error);
});

// @route   GET /api/jobs/:id/worker-allocations
// @desc    Get worker payment allocations for a job
// @access  Private
router.get("/:id/worker-allocations", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const job = await Job.findByPk(req.params.id, {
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

    // Only client can view allocations
    if (job.clientId !== req.user.id) {
      res.status(403).json({
        success: false,
        message: "Solo el cliente puede ver las asignaciones de pago",
      });
      return;
    }

    const jobPrice = typeof job.price === 'string' ? parseFloat(job.price) : Number(job.price);
    const allocatedTotal = typeof job.allocatedTotal === 'string'
      ? parseFloat(job.allocatedTotal)
      : (job.allocatedTotal || 0);

    // Get worker details for each allocation
    const allocationList = job.workerAllocations || [];
    const workerIds = allocationList.map((a: any) => a.workerId).filter(Boolean);
    const workerUsers = workerIds.length > 0
      ? await User.findAll({ where: { id: workerIds }, attributes: ['id', 'name', 'email', 'avatar'] })
      : [];
    const workerMap = Object.fromEntries(workerUsers.map(u => [u.id, u.toJSON()]));
    const allocationsWithDetails = allocationList.map((allocation: any) => ({
      ...allocation,
      worker: workerMap[allocation.workerId] || null,
    }));

    res.json({
      success: true,
      job: {
        id: job.id,
        title: job.title,
        totalBudget: jobPrice,
        allocatedTotal,
        remainingBudget: jobPrice - allocatedTotal,
        maxWorkers: job.maxWorkers,
        currentWorkers: job.selectedWorkers?.length || 0,
      },
      allocations: allocationsWithDetails,
    });
  } catch (error: any) {
    console.error('❌ Error getting worker allocations:', error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// Cambiar lo que cobra cada persona elegida, o quitarla, por acá modificaba lo acordado sin que nadie aceptara (y ninguna pantalla lo ofrecía). El presupuesto se
// cambia con «Cambiar presupuesto» (pide la aceptación) y quien no va a trabajar sale cancelando su contrato.
const asignacionesCerradas = (_req: AuthRequest, res: Response): void => {
  res.status(410).json({ success: false, code: 'USAR_CAMBIAR_PRESUPUESTO', message: 'Los montos se cambian con «Cambiar presupuesto» (la otra parte lo tiene que aceptar) y para quitar a alguien se cancela su contrato.' });
};
router.put("/:id/worker-allocations", protect, asignacionesCerradas);

router.delete("/:id/workers/:workerId", protect, asignacionesCerradas);

// El cambio de precio con postulados ya no se «aprueba entre todos»: las postulaciones se quitan y, con alguien elegido, se le pide a esa persona (ver «PRESUPUESTO» arriba).
const caminoCerradoDelPrecio = (_req: AuthRequest, res: Response): void => {
  res.status(410).json({ success: false, code: 'USAR_CAMBIAR_PRESUPUESTO', message: 'El presupuesto se cambia desde el trabajo, con «Cambiar presupuesto». Actualizá la página.' });
};
router.post("/:id/accept-price-decrease", protect, caminoCerradoDelPrecio);
router.post("/:id/reject-price-decrease", protect, caminoCerradoDelPrecio);
router.get("/:id/pending-price-decrease", protect, caminoCerradoDelPrecio);
router.delete("/:id/cancel-price-decrease", protect, caminoCerradoDelPrecio);

router.use("/:jobId/tasks", tasksRoutes);

// Single job .ics download
router.get("/:id/calendar.ics", optionalAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const job = isValidUUID(req.params.id) ? await Job.findByPk(req.params.id) : null;
    // Un trabajo que todavía no es público (borrador, sin pagar, en revisión, cancelado) solo lo exporta quien lo publicó o el equipo (antes lo bajaba cualquiera con el id).
    const esPublico = !!job && ['open', 'in_progress', 'completed'].includes(String(job.status));
    const esDeQuienMira = !!job && !!req.user && (String(job.clientId) === String(req.user.id) || !!(req.user as any).adminRole);
    if (!job || (!esPublico && !esDeQuienMira)) {
      res.status(404).json({ success: false, message: 'Trabajo no encontrado' });
      return;
    }

    const now = formatIcsDate(new Date());
    const start = formatIcsDate(new Date(job.startDate));
    const end = formatIcsDate(new Date(job.endDate || job.startDate));
    const desc = escapeIcsText([job.description || '', `Precio: $${(job.price || 0).toLocaleString('es-AR')} ARS`].filter(Boolean).join('\n'));

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//DOAPP//Job Calendar//ES',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:job-${job.id}@doapp.com`,
      `DTSTAMP:${now}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      `SUMMARY:${escapeIcsText(job.title)}`,
      `DESCRIPTION:${desc}`,
      job.location ? `LOCATION:${escapeIcsText(job.location)}` : '',
      'STATUS:CONFIRMED',
      'BEGIN:VALARM',
      'TRIGGER:-PT1H',
      'ACTION:DISPLAY',
      'DESCRIPTION:Recordatorio de trabajo',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ].filter(Boolean).join('\r\n');

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="doapp-job-${job.id}.ics"`);
    res.send(ics);
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
 
