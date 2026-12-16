// PRIMERO: la hora de Argentina, antes de que cualquier otro módulo cuente con el reloj.
import "./config/horaArgentina.js";
import express, { Express } from "express";
import { createServer } from "http";
import { createServer as createHttpsServer } from "https";
import fs from "fs";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { protegerArchivosPrivados } from "./middleware/archivosPrivados.js";
import { archivoPorConsulta } from "./middleware/archivoPorConsulta.js";
import archivoEnlaceRoutes from "./routes/archivoEnlace.js";
import { acotarPaginacion } from "./middleware/paginacion.js";
import session from "express-session";
import createMemoryStore from "memorystore";
import path from "path";
import { fileURLToPath } from "url";
import { config } from "./config/env.js";
import { initDatabase, sequelize } from "./config/database.js";
import { activarRlsSiLaBaseEstaLista } from "./db/contextoRls.js";
import { TABLAS as TABLAS_CON_RLS } from "./db/rls.cjs";
import { errorHandler } from "./middleware/errorHandler.js";
import { respuestasDeError } from "./middleware/respuestasDeError.js";
import { crearVerificadorDeOrigen } from "./middleware/corsOrigen.js";
import passport from "./config/passport.js";
import SocketService, { setSocketServiceInstance } from "./services/socket.js";
import { registrarAvisoDelMuro } from "./services/avisoDelMuro.js";
import { registrarAvisosEnVivo } from "./services/avisosEnVivo.js";
import { instalarAvisosPorCambios } from "./services/avisosPorCambios.js";
import {
  xssProtection,
  preventDirectoryTraversal,
  apiLimiter,
  authLimiter,
  strictLimiter,
} from "./middleware/security.js";
import { wafMiddleware } from "./middleware/waf.js";
import { redirigirDominiosAlternativos } from "./middleware/dominioCanonico.js";
import { cabecerasDeSeguridad, cabecerasDeArchivoSubido, OPCIONES_DE_CORS, opcionesDeHelmet } from "./middleware/cabecerasDeSeguridad.js";
// TEMPORARILY DISABLED - DEBUGGING
// import { startEscalateExpiredChangeRequestsJob } from "./jobs/escalateExpiredChangeRequests.js";
import { startAutoSelectWorkerJob } from "./jobs/autoSelectWorker.js";
import { refreshDiditWorkflowConfig } from "./services/didit.js";
import { startBlogDraftGenerationJob } from "./jobs/generateBlogDrafts.js";
import { startAutoCancelExpiredJobsJob } from "./jobs/autoCancelExpiredJobs.js";
import { startJobReminderJob } from "./jobs/jobReminders.js";
import { startSuspendFlexibleEndDateJob } from "./jobs/suspendFlexibleEndDateJobs.js";
import { startPauseStaleJobs } from "./jobs/pauseStaleJobs.js";
import { startReconciliation } from "./services/reconciliation.js";
import { startAuditoriaNocturna } from "./jobs/auditoriaNocturna.js";
import { startDisputeSilenceJob } from "./jobs/disputeSilence.js";
import { startReclamoDirectoJob } from "./services/reclamoDirecto.js";
import { startResetReferralDiscountsJob } from "./jobs/resetReferralDiscounts.js";
import { startVencerElProDeLanzamientoJob } from "./jobs/vencerElProDeLanzamiento.js";
import { startVencimientoDeAvisos } from "./services/publicidadPagada.js";
import { startCampanasDeCorreoJob } from "./jobs/campanasDeCorreo.js";
import { startAutoConfirmContractsJob } from "./jobs/autoConfirmContracts.js";
import { startCicloDelContratoJob } from "./jobs/cicloDelContrato.js";
import { startVencerOrdenesDePagoJob } from "./jobs/vencerOrdenesDePago.js";
import { startDevolucionDePresupuestoJob } from "./jobs/devolucionDePresupuesto.js";
import { startChatsDelEquipoJob } from "./jobs/chatsDelEquipo.js";
import { startAprobarAumentosDePrecioJob } from "./jobs/aprobarAumentosDePrecio.js";
import { startConfirmationReminderJob } from "./jobs/sendConfirmationReminders.js";
import { startLicenseExpiryReminderJob } from "./jobs/licenseExpiryReminders.js";
import { startMonotributoRecategorizationReminderJob } from "./jobs/monotributoRecategorizationReminders.js";

// Rutas
import authRoutes from "./routes/auth.js";
import jobsRoutes from "./routes/jobs.js";
import sugerenciasRoutes from "./routes/sugerencias.js";
import contractsRoutes from "./routes/contracts.js";
import usersRoutes from "./routes/users.js";

// Admin routes
import adminUsersRoutes from "./routes/admin/users.js";
import adminSecurityRoutes from "./routes/admin/security.js";
import adminContractsRoutes from "./routes/admin/contracts.js";
import adminTicketsRoutes from "./routes/admin/tickets.js";
import adminAnalyticsRoutes from "./routes/admin/analytics.js";
import adminTwoFactorRoutes from "./routes/admin/twoFactor.js";
import adminDisputesRoutes from "./routes/admin/disputes.js";
import adminRolesRoutes from "./routes/admin/roles.js";
import adminJobsRoutes from "./routes/admin/jobs.js";
import adminBlacklistRoutes from "./routes/admin/blacklist.js";
import adminBannedIdentitiesRoutes from "./routes/admin/bannedIdentities.js";
import adminUserDataRoutes from "./routes/admin/userData.js";
import adminPadronesRoutes from "./routes/admin/padrones.js";
import adminPlatformRoutes from "./routes/admin/platform.js";
import adminStagingRoutes from "./routes/admin/staging.js";
import { esStaging } from "./services/deployInfo.js";
import adminContentAgentRoutes from "./routes/admin/contentAgent.js";
import adminArcaRoutes from "./routes/admin/arca.js";
import adminFlaggedMessagesRoutes from "./routes/admin/flaggedMessages.js";
import wellKnownRoutes, { markdownNegotiation, securityTxtEnLaRaiz } from "./routes/wellKnown.js";
import { agentLinkHeaders } from "./middleware/agentDiscovery.js";
import adminModulesRoutes from "./routes/admin/modules.js";
import adminHubsRoutes from "./routes/admin/hubs.js";

// Payment routes
import paymentsRoutes from "./routes/payments.js";
import paymentOrderRoutes from "./routes/paymentOrders.js";

// Matching routes
import matchingRoutes from "./routes/matching.js";

// Negotiation routes

// Review routes
import reviewsRoutes from "./routes/reviews.js";

// Ticket routes
import ticketsRoutes from "./routes/tickets.js";

// Config routes
import configRoutes from "./routes/config.js";

// Profile routes (unified showcase)
import profileRoutes from "./routes/profile.js";

// Chat routes
import chatRoutes from "./routes/chat.js";

// Notification routes
import notificationsRoutes from "./routes/notifications.js";

// Search routes
import searchRoutes from "./routes/search.js";

// Portfolio routes
import portfolioRoutes from "./routes/portfolio.js";

// Dispute routes
import disputesRoutes from "./routes/disputes.js";

// Proposal routes
import proposalsRoutes from "./routes/proposals.js";

// Quote routes
import quotesRoutes from "./routes/quotes.js";

// Referral routes
import referralsRoutes from "./routes/referrals.js";
import invitacionesRoutes from "./routes/invitaciones.js";
import adminInfluencerInvitesRoutes from "./routes/admin/influencerInvites.js";

// Membership routes
import membershipRoutes from "./routes/membership.js";

// Contract Change Request routes
import contractChangeRequestsRoutes from "./routes/contractChangeRequests.js";

// Webhook routes
import webhooksRoutes from "./routes/webhooks.js";

// Advertisement routes
import advertisementsRoutes from "./routes/advertisements.js";
import profilePromotionRoutes from "./routes/profilePromotion.js";
import adminAdvertisementsRoutes from "./routes/admin/advertisements.js";

// Contact routes
import contactRoutes from "./routes/contact.js";
import adminContactRoutes from "./routes/admin/contact.js";

// Blog routes
import blogsRoutes from "./routes/blogs.js";
import adminBlogsRoutes from "./routes/admin/blogs.js";

// Analytics routes
import analyticsDisputesRoutes from "./routes/analytics/disputes.js";

// Balance routes
import balanceRoutes from "./routes/balance.js";

// Post routes
import postsRoutes from "./routes/posts.js";

// Calendar routes
import calendarRoutes from "./routes/calendar.js";

// Company Balance routes (owner only)
import companyBalanceRoutes from "./routes/admin/companyBalance.js";
import adminBusinessPlanRoutes from "./routes/admin/businessPlan.js";

// Marketing routes (owner, super_admin, admin)
import marketingRoutes from "./routes/admin/marketing.js";

// Family Codes routes (owner only)
import familyCodesRoutes from "./routes/admin/familyCodes.js";
import correosAdminRoutes from "./routes/admin/correos.js";
import bajaDeCorreosRoutes from "./routes/bajaDeCorreos.js";
import appAndroidRoutes from "./routes/appAndroid.js";
import actividadRoutes from "./routes/actividad.js";
import encuestaRoutes from "./routes/encuesta.js";
import { limpiarRegalosViejos, reenviarRegalosPendientes } from "./services/encuesta.js";
import { fallaDeTarea as fallaDeTareaDeLaEncuesta } from "./services/avisarFalla.js";
import momentosRoutes from "./routes/momentos.js";
import { startAvisoSinPostulacionesJob } from "./jobs/avisoSinPostulaciones.js";
import { startAvisoPublicacionSinPagarJob } from "./jobs/avisoPublicacionSinPagar.js";
import { startAvisoPuntuacionPendienteJob } from "./jobs/avisoPuntuacionPendiente.js";
import adminMetricasRoutes from "./routes/admin/metricas.js";
import adminEncuestaRoutes from "./routes/admin/encuesta.js";
import claveDePanelRoutes from "./routes/claveDePanel.js";
import saludRoutes from "./routes/salud.js";
import geoRespaldoRoutes from "./routes/geoRespaldo.js";
import { startChequeosDeSalud } from "./jobs/chequeosDeSalud.js";
import { avisosAlDuenoActivos } from "./services/avisosAlDuenoActivos.js";
import { borrarUsoViejo } from "./services/registroDeUso.js";

// Promoter routes
import promoterRoutes from "./routes/promoter.js";

// User Analytics routes (Super PRO)
import userAnalyticsRoutes from "./routes/userAnalytics.js";

// Performance monitoring
import adminPerformanceRoutes from "./routes/admin/performance.js";
import { performanceMiddleware } from "./services/performanceMonitor.js";

// Pending payments report
import adminPendingPaymentsRoutes from "./routes/admin/pendingPayments.js";

// ESM __dirname equivalent
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Inicializar Express
const app: Express = express();

// RFC 8288 Link headers on every response. Mounted here so no route
// registered further down can answer without them.
app.use(agentLinkHeaders);

// Trust proxy (behind Nginx/Cloudflare)
app.set('trust proxy', 1);

// Un solo dominio: doapparg.site (y www) solo redirigen a doapparg.com (ver middleware/dominioCanonico.ts).
app.use(redirigirDominiosAlternativos());

// Conectar a PostgreSQL
await initDatabase();

// Row Level Security (dinero, datos personales, chats, tickets, disputas, contratos, propuestas, cotizaciones y notificaciones). Va DESPUÉS del arranque del esquema (el rol de la app no tiene permiso de DDL) y se enciende con
// RLS_ACTIVO=true; con la variable apagada la app se comporta como siempre y apagarla es el rollback.
if (process.env.RLS_ACTIVO === 'true') {
  if (await activarRlsSiLaBaseEstaLista(sequelize)) {
    console.log(`🛡️  RLS activo en ${Object.keys(TABLAS_CON_RLS).length} tablas: cada usuario solo ve sus propias filas (dinero, datos personales, chats, tickets, disputas, contratos, propuestas, cotizaciones y notificaciones)`);
  }
}

/**
 * Números que se editan desde el panel: tasas de pasarela, alícuotas de IIBB
 * y las fechas de las fases. Se cargan una vez acá porque las cuentas de
 * dinero son síncronas y no pueden ir a la base en cada operación.
 *
 * Si algo falla se sigue con lo que diga el .env, que es exactamente el
 * comportamiento que había antes de que esto existiera: un problema leyendo
 * una configuración no puede impedir que el servidor arranque.
 */
try {
  const { cargarAjustesFiscales } = await import('./services/fiscalSettings.js');
  const { cargarFechasDeFase } = await import('./services/platformPhase.js');
  const { cargarDatosDeCobro } = await import('./services/datosDeCobro.js');
  // Verificación con Didit: es un módulo del panel (`identity:didit`); se carga acá y se refresca sola.
  const { cargarVerificacionDelPanel, iniciarRefrescoDeLaVerificacion } = await import('./services/verificacionDelPanel.js');
  await Promise.all([cargarAjustesFiscales(), cargarFechasDeFase(), cargarDatosDeCobro(), cargarVerificacionDelPanel().catch(() => null)]);
  iniciarRefrescoDeLaVerificacion();
} catch (e: any) {
  console.warn('[arranque] no se pudieron cargar los ajustes del panel, se usa el entorno:', e?.message);
}

// Middleware de seguridad
// Cabeceras de seguridad (HSTS 1 año, X-Frame-Options, Referrer-Policy, nosniff) + Permissions-Policy y CSP de la API.
// Las del sitio (HTML) las pone nginx/Cloudflare: ver nginx/seguridad.conf.
app.use(helmet(opcionesDeHelmet()));
app.use(cabecerasDeSeguridad);

// CORS
app.use(
  cors({
    // Los orígenes adicionales (staging) salen de CORS_ORIGINS. Los localhost
    // ya no se listan: sólo se permiten en desarrollo, donde entra cualquiera.
    origin: crearVerificadorDeOrigen({
      clientUrl: config.clientUrl,
      corsOrigins: config.corsOrigins,
      esDesarrollo: config.nodeEnv === 'development',
    }),
    // Métodos y cabeceras fijos (antes se devolvían las que pidiera el navegador): ver middleware/cabecerasDeSeguridad.ts.
    ...OPCIONES_DE_CORS,
  })
);

// Health check - must be BEFORE WAF so CI/monitoring can always reach it
app.get("/api/health", (_req, res) => {
  res.json({
    success: true,
    message: "Servidor funcionando correctamente",
    timestamp: new Date().toISOString(),
  });
});

/**
 * Qué instancia es ésta. Público a propósito, y acotado a propósito.
 *
 * La barra de staging tiene que aparecer para cualquiera que entre a
 * staging.doapparg.com —un tester que no sabe en qué copia está probando
 * reporta bugs contra el servidor equivocado— así que esto no puede pedir
 * sesión. En producción devuelve el entorno y nada más: el commit exacto que
 * está expuesto no es información que necesite un visitante.
 */
app.get("/api/deploy/info", async (_req, res) => {
  try {
    const { infoDeDespliegue } = await import("./services/deployInfo.js");
    res.json({ success: true, data: await infoDeDespliegue() });
  } catch {
    // Que esto falle no puede romper una pantalla: sin respuesta, la barra
    // simplemente no se dibuja.
    res.json({ success: true, data: { entorno: "produccion" } });
  }
});

// WAF - Web Application Firewall (aplicar temprano para bloquear ataques)
app.use(wafMiddleware);

// Performance monitoring middleware (must be early to capture all requests)
app.use(performanceMiddleware());

// Body parser
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));
// Express 5: un pedido sin cuerpo (PUT /proposals/:id/approve, POST /auth/logout…) deja `req.body` en undefined, y `const { x } = req.body` revienta
// con un 500. Con cuerpo vacío, las rutas ven `{}` como siempre.
app.use((req, _res, next) => {
  if (req.body === undefined) req.body = {};
  next();
});

// Cookie parser
app.use(cookieParser());

// Toda respuesta de error lleva un `message` legible y deja una línea en el log (ver middleware/respuestasDeError.ts).
// Va antes de las rutas para alcanzarlas todas, también las que se agreguen.
app.use(respuestasDeError);

// Las cabeceras de seguridad las ponen helmet y cabecerasDeSeguridad (arriba): un segundo juego acá las pisaba
// (X-Frame-Options DENY contra SAMEORIGIN, Permissions-Policy sin cámara ni ubicación).
// Note: sanitizeMongoInput removed - not needed for PostgreSQL
app.use(xssProtection);
app.use(preventDirectoryTraversal);

// Express session (requerido para Passport OAuth).
// Use `memorystore` instead of the default express-session MemoryStore: it prunes
// expired entries (no memory leak — fixes the production warning at the root) while
// staying in-process and dependency-free (no DB table / startup latency). Sessions
// here are only used for the Passport OAuth handshake; the app itself uses JWT.
const SessionStore = createMemoryStore(session);
app.use(
  session({
    store: new SessionStore({
      checkPeriod: 24 * 60 * 60 * 1000, // prune expired entries every 24h
    }),
    secret: config.jwtSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: config.isProduction,
      maxAge: 24 * 60 * 60 * 1000, // 24 horas
      httpOnly: true,
      sameSite: "strict",
    },
  })
);

// Inicializar Passport
app.use(passport.initialize());
app.use(passport.session());

// Rate limiting for all API routes
app.use("/api", apiLimiter);
// Tope a ?limit= / ?page= / ?offset= de todas las consultas GET (middleware/paginacion.ts).
app.use("/api", acotarPaginacion);

// Servir archivos estáticos (documentos legales)
app.use("/.well-known", wellKnownRoutes);
// RFC 9116 dice /.well-known/security.txt, pero muchos escaneres -- el de
// Cloudflare incluido -- miran la raiz primero. Mismo contenido, dos rutas.
app.get("/security.txt", securityTxtEnLaRaiz);
app.use(markdownNegotiation);
app.use("/legal", express.static(path.join(__dirname, "../public/legal")));

// Servir archivos subidos con CORS headers
const uploadsCors = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  res.setHeader("Access-Control-Allow-Origin", config.clientUrl);
  res.setHeader("Access-Control-Allow-Methods", "GET");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  next();
};
// Los archivos se GUARDAN en `process.cwd()/uploads` (middleware/upload.ts, routes/jobs.ts) pero antes solo se servían desde `<código>/../uploads`: si
// PM2 arrancaba la app desde otra carpeta no coincidían y TODAS las fotos nuevas daban 404. Se sirven desde las dos (la segunda solo si la primera no
// tiene el archivo).
// `setHeaders`: lo que no es imagen, video o PDF se descarga y nunca se abre en la página (middleware/cabecerasDeSeguridad.ts).
const uploadsStatic = express.static(path.join(__dirname, "../uploads"), { setHeaders: cabecerasDeArchivoSubido });
const uploadsStaticDelProceso = express.static(path.join(process.cwd(), "uploads"), { setHeaders: cabecerasDeArchivoSubido });
// Las carpetas privadas (DNI, selfie, matrícula, seguro, comprobantes de pago, facturas, recibos) sólo las ve su
// dueño o un administrador; el resto (avatares, fotos de trabajos, blog, portfolio) sigue siendo público.
app.use("/uploads", uploadsCors, protegerArchivosPrivados, uploadsStatic, uploadsStaticDelProceso);
// Also under /api/uploads so images load through nginx's /api proxy (nginx often
// doesn't proxy /uploads). getImageUrl() points here.
app.use("/api/uploads", uploadsCors, protegerArchivosPrivados, uploadsStatic, uploadsStaticDelProceso);
// La dirección con la que la web y la app piden las imágenes: /api/archivo?ruta=avatars/foto.png. Las de arriba terminan en .png/.jpg y el nginx del servidor
// atiende por su cuenta CUALQUIER dirección que termine así (con o sin /api, en staging y en producción: responde su propio 404 y Cloudflare lo guarda 4 horas),
// así que una foto recién subida no se veía aunque estuviera guardada. Acá la extensión va en la consulta, no en la dirección, y llega siempre a esta aplicación.
// Pasa por las mismas carpetas privadas y las mismas reglas que /uploads.
// En un router aparte: la dirección se reescribe y los pasos siguientes tienen que seguir viéndola (con varios pasos en un mismo app.use la reescritura los salteaba).
const archivoPorConsultaRouter = express.Router();
archivoPorConsultaRouter.use(uploadsCors, archivoPorConsulta, protegerArchivosPrivados, uploadsStatic, uploadsStaticDelProceso);
// El enlace firmado a un archivo privado (routes/archivoEnlace.ts) va ANTES: si no, '/api/archivo/enlace' lo atiende el router de archivos.
app.use("/api/archivo/enlace", archivoEnlaceRoutes);
app.use("/api/archivo", archivoPorConsultaRouter);

// Feature Flags
import { features } from './featureFlags.js';

// API Routes (core - always enabled)
app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/users", usersRoutes);
// Sugerencias e invitaciones primero: `/api/jobs/sugeridos` no puede caer en `/:id` del router de trabajos.
app.use("/api/jobs", sugerenciasRoutes);
app.use("/api/jobs", jobsRoutes);
app.use("/api/contracts", contractsRoutes);
app.use("/api/payments", paymentsRoutes);
// Pedidos de reembolso de pagos por transferencia (lado del cliente; el equipo los resuelve en /api/admin/refund-requests).
app.use("/api/refund-requests", (await import('./routes/refundRequests.js')).default);
// Ordenes de pago del modo sin proteccion (pago al terminar).
app.use("/api/payment-orders", paymentOrderRoutes);
app.use("/api/matching", matchingRoutes);
// La negociación por contrato cambiaba el precio y las fechas acordadas sin las comprobaciones de dinero, y ninguna pantalla la usaba (2026-11-27).
app.use("/api/negotiation", (_req, res) => {
  res.status(410).json({ success: false, code: 'USAR_CAMBIAR_PRESUPUESTO', message: 'Los cambios de precio se piden desde el trabajo, con «Cambiar presupuesto».' });
});
app.use("/api/search", searchRoutes);
app.use("/api/webhooks", webhooksRoutes);
app.use("/api/contact", contactRoutes);
app.use("/api/contract-change-requests", contractChangeRequestsRoutes);
app.use("/api/user-analytics", userAnalyticsRoutes);

// API Routes (feature-flagged)
if (features.tickets) app.use("/api/tickets", ticketsRoutes);
if (features.reviews) app.use("/api/reviews", reviewsRoutes);
if (features.chat) app.use("/api/chat", chatRoutes);
if (features.inAppNotifications) app.use("/api/notifications", notificationsRoutes);
if (features.portfolio) app.use("/api/portfolio", portfolioRoutes);
if (features.disputes) app.use("/api/disputes", disputesRoutes);
if (features.proposals) app.use("/api/proposals", proposalsRoutes);
app.use("/api/quotes", quotesRoutes);
if (features.referrals) app.use("/api/referrals", referralsRoutes);
app.use("/api/invitaciones", invitacionesRoutes);
if (features.membership) app.use("/api/membership", membershipRoutes);
if (features.advertisements) app.use("/api/advertisements", advertisementsRoutes);
app.use("/api/profile-promotion", profilePromotionRoutes);
if (features.blog) app.use("/api/blogs", blogsRoutes);
if (features.balance) app.use("/api/balance", balanceRoutes);
if (features.blog) app.use("/api/posts", postsRoutes);
if (features.advertisements) app.use("/api/promoter", promoterRoutes);

// Feature flags endpoint (public)
app.get("/api/features", (_req, res) => {
  res.json({ success: true, features });
});

// Config routes (public: modules, feature flags, etc.)
app.use("/api/config", configRoutes);

// Profile routes (unified showcase)
app.use("/api/profile", profileRoutes);

// Calendar routes (Google Calendar integration)
app.use("/api/calendar", calendarRoutes);

// MercadoPago OAuth routes - DISABLED (requires marketplace account)
// app.use("/api/mercadopago", (await import('./routes/mercadopagoOAuth.js')).default);

// Admin Routes
app.use("/api/admin/users", adminUsersRoutes);
app.use("/api/admin/security", adminSecurityRoutes);
app.use("/api/admin/contracts", adminContractsRoutes);
app.use("/api/admin/tickets", adminTicketsRoutes);
app.use("/api/admin/analytics", adminAnalyticsRoutes);
app.use("/api/admin/2fa", adminTwoFactorRoutes);
app.use("/api/admin/disputes", adminDisputesRoutes);
app.use("/api/admin/roles", adminRolesRoutes);
app.use("/api/admin/jobs", adminJobsRoutes);
app.use("/api/admin/blacklist", adminBlacklistRoutes);
app.use("/api/admin/banned-identities", adminBannedIdentitiesRoutes);
app.use("/api/admin/user-data", adminUserDataRoutes);
app.use("/api/admin/padrones", adminPadronesRoutes);
app.use("/api/admin/platform", adminPlatformRoutes);

/**
 * El botón de promover existe sólo en staging.
 *
 * Podría montarse siempre y rechazar adentro —el router lo hace igual, por si
 * acaso—, pero una ruta que ejecuta un deploy en el servidor es la clase de
 * superficie que conviene que directamente no exista donde no se usa. En
 * producción esto es un 404, no un 403.
 */
if (esStaging()) {
  app.use("/api/admin/staging", adminStagingRoutes);
  console.log("🧪 Instancia de STAGING: /api/admin/staging habilitado");
}
app.use("/api/admin/content-agent", adminContentAgentRoutes);
app.use("/api/admin/arca", adminArcaRoutes);
app.use("/api/admin/flagged-messages", adminFlaggedMessagesRoutes);
app.use("/api/admin/advertisements", adminAdvertisementsRoutes);
app.use("/api/admin/contact", adminContactRoutes);
app.use("/api/admin/blogs", adminBlogsRoutes);
app.use("/api/admin/withdrawals", (await import('./routes/admin/withdrawals.js')).default);
app.use("/api/admin/payments", (await import('./routes/admin/payments.js')).default);
app.use("/api/admin/refund-requests", (await import('./routes/admin/refundRequests.js')).default);
app.use("/api/admin/audit-logs", (await import('./routes/admin/auditLogs.js')).default);
app.use("/api/admin/search", (await import('./routes/admin/search.js')).default);
app.use("/api/admin/company-balance", companyBalanceRoutes);
app.use("/api/admin/marketing", marketingRoutes);
app.use("/api/admin/family-codes", familyCodesRoutes);
app.use("/api/admin/correos", correosAdminRoutes);
// Baja de los correos del módulo de correos: pública, con token (el enlace del pie de cada correo).
app.use("/api/correos", bajaDeCorreosRoutes);
// Descarga de la app para Android como APK (pública, sin sesión): el archivo lo deja el workflow android-apk.yml en APK_DIR.
app.use("/api/app", appAndroidRoutes);
app.use("/api/actividad", actividadRoutes);
// Encuesta de mercado (pública) y canje de su regalo (con sesión): ver services/encuesta.ts.
app.use("/api/encuesta", encuestaRoutes);
app.use("/api/momentos", momentosRoutes);
app.use("/api/admin/metricas", adminMetricasRoutes);
app.use("/api/admin/encuesta", adminEncuestaRoutes);
app.use("/api/clave-de-panel", claveDePanelRoutes);
app.use("/api/salud", saludRoutes);
// Tercer buscador de direcciones (LocationIQ): solo lo usan la web y la app cuando Photon está caído.
app.use("/api/geo/respaldo", geoRespaldoRoutes);
app.use("/api/admin/influencer-invites", adminInfluencerInvitesRoutes);
app.use("/api/admin/business-plan", adminBusinessPlanRoutes);
app.use("/api/admin/modules", adminModulesRoutes);
app.use("/api/admin/hubs", adminHubsRoutes);
app.use("/api/admin/performance", adminPerformanceRoutes);
app.use("/api/admin/pending-payments", adminPendingPaymentsRoutes);

// Analytics Routes
app.use("/api/analytics/disputes", analyticsDisputesRoutes);

// Error handler (debe ser el último middleware)
app.use(errorHandler);

// Puerto
const PORT = config.port;

// Crear servidor HTTP - en producción Nginx/Cloudflare maneja HTTPS
const httpServer = createServer(app);
const isHttps = false;

// Inicializar Socket.io
const socketService = new SocketService(httpServer);
setSocketServiceInstance(socketService); // Register for global access via getIO()
// Cada cambio de un trabajo (el hook del modelo) avisa en vivo a las pantallas abiertas que el muro cambió: una publicación aparece o desaparece al instante.
registrarAvisoDelMuro(() => socketService.getIO().emit('jobs:refresh', { action: 'updated' }));
// Cada cambio de un contrato, pago, saldo, retiro, mensaje o notificación avisa en vivo a las personas involucradas, lo cambie una ruta, un cron o un webhook.
registrarAvisosEnVivo({
  aUsuario: (usuarioId, evento, datos) => socketService.broadcastToUser(usuarioId, evento, datos),
  aSala: (sala, evento, datos) => socketService.emitToRoom(sala, evento, datos),
});
instalarAvisosPorCambios();
console.log("🔌 Socket.io initialized");

// Export socket service for use in other modules
export { socketService };

// Initialize escrow automation
// TEMPORARILY DISABLED - DEBUGGING
// import escrowAutomation from "./services/escrowAutomation.js";
// escrowAutomation.initialize();

// Initialize contract change requests escalation cron job
// TEMPORARILY DISABLED - DEBUGGING
// startEscalateExpiredChangeRequestsJob();

// Initialize auto-select worker job (24h before job start)

// Read the Didit workflow's own retry limit so the manual-upload threshold
// tracks it instead of being a hardcoded number that happens to match.
// Fire-and-forget: on failure everything falls back to the default.
refreshDiditWorkflowConfig();

// Content agent: three blog drafts a week, all awaiting admin approval.
startBlogDraftGenerationJob();
startAutoSelectWorkerJob();

// Initialize auto-cancel expired jobs job (jobs with past dates)
startAutoCancelExpiredJobsJob();

// Initialize job reminder notifications (12h, 6h, 2h before start)
startJobReminderJob();

// Initialize suspend jobs with flexible end date (24h before start without end date)
startSuspendFlexibleEndDateJob();
startPauseStaleJobs();
// Conciliación diaria: el único control que encuentra lo que los demás no vieron.
startReconciliation();
// Auditoría de saldos todas las noches (3 AM): avisa a administración si algo no cierra.
startAuditoriaNocturna();
// El silencio pierde: quien no responde una disputa en 7 dias, la pierde.
startDisputeSilenceJob();
startReclamoDirectoJob();

// Initialize reset referral discounts (daily at midnight)
startResetReferralDiscountsJob();
startVencerElProDeLanzamientoJob();
startVencimientoDeAvisos();
startCampanasDeCorreoJob();
startAvisoSinPostulacionesJob();
startAvisoPublicacionSinPagarJob();
startAvisoPuntuacionPendienteJob();
// El registro de uso se guarda 13 meses: lo más viejo se borra una vez por día.
setInterval(() => { void borrarUsoViejo().catch((e) => console.error('Limpieza del registro de uso:', e?.message)); }, 24 * 60 * 60 * 1000);
// Regalo de la encuesta: cada hora se reintentan los correos que no salieron; el correo de lo canjeado o vencido y el registro viejo se borran a los 5 minutos de arrancar y cada 6 horas
// (Política de privacidad, 1.6: un temporizador de 24 h se reinicia con cada deploy y la promesa de borrar no puede depender de eso; la limpieza es idempotente).
setInterval(() => { void reenviarRegalosPendientes().catch((e) => fallaDeTareaDeLaEncuesta('regalo-de-la-encuesta', 'Reenvío de los regalos de la encuesta', e)); }, 60 * 60 * 1000);
const limpiezaDeLaEncuesta = () => { void limpiarRegalosViejos().catch((e) => fallaDeTareaDeLaEncuesta('regalo-de-la-encuesta', 'Limpieza de los regalos de la encuesta', e)); };
setTimeout(limpiezaDeLaEncuesta, 5 * 60 * 1000);
setInterval(limpiezaDeLaEncuesta, 6 * 60 * 60 * 1000);

// Initialize auto-confirm contracts (every 5 minutes - 2 hours timeout)
startAutoConfirmContractsJob();

// Los contratos empiezan solos a la hora de inicio y pasan a esperar confirmación al llegar la hora de fin y se dan por terminados 24 h después si nadie confirma (ver services/cicloDelContrato.ts)
startCicloDelContratoJob();
// Chequeos de cada parte de DOAPP: avisan por correo si algo deja de andar (solo en el servidor).
startChequeosDeSalud();
if (avisosAlDuenoActivos()) void import('./services/avisoAlDueno.js').then((x) => x.recordarALosDuenos()).catch(() => undefined);
startVencerOrdenesDePagoJob();
startDevolucionDePresupuestoJob();
startChatsDelEquipoJob();
startAprobarAumentosDePrecioJob();

// Initialize confirmation reminders (when job ends, remind both parties to confirm)
startConfirmationReminderJob();

// Initialize license-expiry reminders (daily 09:00, remind SUPER PRO users to renew their matrícula)
startLicenseExpiryReminderJob();
// Initialize monotributo recategorization reminders (Jan 10 / Jul 10, SUPER PRO monotributistas)
startMonotributoRecategorizationReminderJob();

// Manejo de errores del servidor
httpServer.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`\n❌ Error: El puerto ${PORT} ya está en uso`);
    console.log('\n💡 Soluciones:');
    console.log('   1. Ejecuta: npm run kill-ports');
    console.log(`   2. O manualmente: netstat -ano | findstr :${PORT}`);
    console.log(`   3. Luego: taskkill //F //PID <PID>\n`);
    process.exit(1);
  } else if (error.code === 'EACCES') {
    console.error(`\n❌ Error: No tienes permisos para usar el puerto ${PORT}`);
    console.log('💡 Intenta usar un puerto diferente (> 1024)\n');
    process.exit(1);
  } else {
    console.error('\n❌ Error al iniciar el servidor:', error);
    process.exit(1);
  }
});

// Errores que se escapan de todo (una promesa sin atrapar, una excepción fuera de una ruta): quedan en el registro con una etiqueta que se busca fácil.
// Una promesa sin atrapar se anota y la app sigue; una excepción sin atrapar deja la app en un estado dudoso: se anota y se reinicia (PM2 la levanta).
// En el servidor, además, llega un correo. Antes de reiniciar se le da hasta 8 segundos para salir.
const avisarDelError = async (reinicia: boolean, error: unknown): Promise<void> => {
  if (!avisosAlDuenoActivos()) return;
  const { avisarAlDuenoPorCorreo } = await import('./services/avisoAlDueno.js');
  await avisarAlDuenoPorCorreo({
    clave: reinicia ? 'proceso:se-reinicio' : 'proceso:promesa',
    asunto: reinicia ? 'El servidor se reinició por un error' : 'El servidor atrapó un error que nadie manejaba',
    quePaso: reinicia
      ? 'Un error dejó al servidor en un estado dudoso: se cerró y PM2 lo vuelve a levantar. Mientras tanto DOAPP no responde unos segundos.'
      : 'Algo falló fuera de un pedido y nadie lo había previsto. El servidor sigue andando, pero lo que estaba haciendo puede haber quedado a medias.',
    queHacer: 'En el servidor: pm2 status y pm2 logs doapp --lines 200 --nostream | grep "SIN ATRAPAR" -A 15.',
    detalle: error instanceof Error ? error.message : String(error),
  });
};
process.on('unhandledRejection', (motivo) => {
  console.error('[PROMESA SIN ATRAPAR]', motivo instanceof Error ? motivo.stack || motivo.message : motivo);
  void avisarDelError(false, motivo).catch(() => undefined);
});
process.on('uncaughtException', (error) => {
  console.error('[EXCEPCIÓN SIN ATRAPAR]', error?.stack || error);
  void Promise.race([avisarDelError(true, error), new Promise((listo) => setTimeout(listo, 8_000))])
    .catch(() => undefined)
    .finally(() => process.exit(1));
});

// Iniciar servidor
httpServer.listen(PORT, () => {
  const protocol = isHttps ? 'https' : 'http';
  const wsProtocol = isHttps ? 'wss' : 'ws';
  const serverUrl = `${protocol}://localhost:${PORT}`;

  console.log(`\n🚀 Servidor corriendo en modo ${config.nodeEnv}`);
  console.log(`📍 URL: ${serverUrl}`);
  console.log(`📡 API: ${serverUrl}/api`);
  console.log(`💬 WebSocket: ${wsProtocol}://localhost:${PORT}`);
  console.log(`📄 Legal: ${serverUrl}/legal`);

  // Mostrar credenciales de desarrollo
  if (config.nodeEnv === 'development') {
    console.log('\n📧 Login credentials:');
    console.log('\n👑 Admin:');
    console.log('   Owner: admin@doapp.com / password123');
    console.log('   Super Admin: superadmin@doapp.com / password123');
    console.log('   Moderator: moderator@doapp.com / password123');
    console.log('   Support: support@doapp.com / password123');
    console.log('\n👥 Regular users:');
    console.log('   Client 1: maria@example.com / password123');
    console.log('   Client 2: ana@example.com / password123');
    console.log('   Doer 1: carlos@example.com / password123');
    console.log('   Doer 2: juan@example.com / password123');
    console.log('   Both (Client & Doer): laura@example.com / password123\n');
  }
});

export default app;
