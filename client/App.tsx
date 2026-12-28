import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";
import { rutaDeBusquedaDePerfiles } from "./utils/buscarPerfiles";
import { LimpiarDireccion } from './utils/datosDeLaDireccion';
import { AuthProvider } from "./hooks/useAuth";
import { HelmetProvider } from "react-helmet-async";
import { ToastProvider } from "./components/ui/Toast";
import RedDeErrores from "./components/RedDeErrores";
import { GoogleAnalytics } from "./components/GoogleAnalytics";
import BannerDeCookies from "./components/BannerDeCookies";
import { SeoDeRuta } from "./components/SeoDeRuta";
import { RastreadorDeRuta } from "./utils/rutaAnterior";
import { OnboardingProvider } from "./hooks/useOnboarding";
import OnboardingTooltip from "./components/onboarding/OnboardingTooltip";
import FirstContractGuide from "./components/FirstContractGuide";
import { GuiaPasoAPasoProvider } from "./components/guias/GuiaPasoAPaso";
import StagingBar from "./components/StagingBar";
import { useEffect, lazy, Suspense } from "react";
import { setupFetchInterceptor } from "./utils/fetchWithAuth";
import ErrorBoundary from "./components/ErrorBoundary";
import { features } from "../shared/featureFlags";
import ProtectedRoute from "./components/app/ProtectedRoute";
import Layout from "./components/app/Layout";

// Landing kept eager to avoid a loading flash on first paint
import Index from "./pages/Index";

// All other pages are code-split (React.lazy) — each becomes its own chunk,
// so the initial bundle no longer ships all ~90 screens at once.
const LoginScreen = lazy(() => import("./pages/LoginScreen"));
const VerifyEmailPage = lazy(() => import("./pages/VerifyEmailPage"));
const AuthCallback = lazy(() => import("./pages/AuthCallback"));
const CreateContractScreen = lazy(() => import("./pages/CreateContractScreen"));
const JobDetail = lazy(() => import("./pages/JobDetail"));
const JobApplicationSummary = lazy(() => import("./pages/JobApplicationSummary"));
const ContractDetail = lazy(() => import("./pages/ContratoEnElTrabajo"));
const ContractSummary = lazy(() => import("./pages/ContractSummary"));
const ContractChangeRequestDetail = lazy(() => import("./pages/ContractChangeRequestDetail"));
const ContractRequestChange = lazy(() => import("./pages/ContractRequestChange"));
const ContractsScreen = lazy(() => import("./pages/ContractsScreen"));
const MyJobsScreen = lazy(() => import("./pages/MyJobsScreen"));
const DetalleDelPagoScreen = lazy(() => import("./pages/DetalleDelPagoScreen"));
const PaymentsScreen = lazy(() => import("./pages/PaymentsScreen"));
const SubirComprobante = lazy(() => import("./pages/SubirComprobante"));
const JobPayment = lazy(() => import("./pages/JobPayment"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const EarningsDetail = lazy(() => import("./pages/dashboard/EarningsDetail"));
const ExpensesDetail = lazy(() => import("./pages/dashboard/ExpensesDetail"));
const ActiveContractsDetail = lazy(() => import("./pages/dashboard/ActiveContractsDetail"));
const ProposalsDetail = lazy(() => import("./pages/dashboard/ProposalsDetail"));
const ProposalsScreen = lazy(() => import("./pages/ProposalsScreen"));
const ProposalDetail = lazy(() => import("./pages/ProposalDetail"));
const MessagesScreen = lazy(() => import("./pages/MessagesScreen"));
const UserSettings = lazy(() => import("./pages/UserSettings"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const CopiarCodigo = lazy(() => import("./pages/CopiarCodigo"));
const ContactPage = lazy(() => import("./pages/ContactPage"));
const ReferralsScreen = lazy(() => import("./pages/ReferralsScreen"));
const BlogsScreen = lazy(() => import("./pages/BlogsScreen"));
const BlogDetailScreen = lazy(() => import("./pages/BlogDetailScreen"));
const CreateBlogScreen = lazy(() => import("./pages/CreateBlogScreen"));
const PostDetail = lazy(() => import("./pages/PostDetail"));
const CreateTicket = lazy(() => import("./pages/CreateTicket"));
const TicketDetail = lazy(() => import("./pages/TicketDetail"));
const CreateDispute = lazy(() => import("./pages/CreateDispute"));
const DisputeDetail = lazy(() => import("./pages/DisputeDetail"));
const HelpPage = lazy(() => import("./pages/HelpPage"));
const CreatePortfolioPost = lazy(() => import("./pages/CreatePortfolioPost"));
const EtiquetaPage = lazy(() => import("./pages/EtiquetaPage"));
const PortfolioItemDetail = lazy(() => import("./pages/PortfolioItemDetail"));
const ProUsageDashboard = lazy(() => import("./pages/ProUsageDashboard"));
const FinancePanel = lazy(() => import("./pages/FinancePanel"));
const BalancePage = lazy(() => import("./pages/BalancePage"));
const WithdrawalRequestPage = lazy(() => import("./pages/WithdrawalRequestPage"));
const MembershipCheckout = lazy(() => import("./pages/MembershipCheckout"));
const TermsAndConditions = lazy(() => import("./pages/legal/TermsAndConditions"));
const PrivacyPolicy = lazy(() => import("./pages/legal/PrivacyPolicy"));
const CookiesPolicy = lazy(() => import("./pages/legal/CookiesPolicy"));
const AccessibilityPage = lazy(() => import("./pages/legal/AccessibilityPage"));
const DisputeResolution = lazy(() => import("./pages/legal/DisputeResolution"));
const DataDeletionStatus = lazy(() => import("./pages/legal/DataDeletionStatus"));
const PaymentSuccess = lazy(() => import("./pages/PaymentSuccess"));
const PagoDesdeApp = lazy(() => import("./pages/PagoDesdeApp"));
const IngresoDesdeApp = lazy(() => import("./pages/IngresoDesdeApp"));
const PaymentCancel = lazy(() => import("./pages/PaymentCancel"));
const MembershipPaymentSuccess = lazy(() => import("./pages/MembershipPaymentSuccess"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const BannedUserScreen = lazy(() => import("./pages/BannedUserScreen"));
const AceptarTerminos = lazy(() => import("./pages/legal/AceptarTerminos"));

// Admin pages (lazy — only loaded for admin users)
const AdminLayout = lazy(() => import("./pages/admin/AdminLayout"));
const PuertaDelPanel = lazy(() => import("./components/admin/ClaveDePanel"));
const AdminDashboard = lazy(() => import("./pages/admin/Dashboard"));
const AdminUsers = lazy(() => import("./pages/admin/Users"));
const AdminUserData = lazy(() => import("./pages/admin/UserData"));
const AdminPadron = lazy(() => import("./pages/admin/Padron"));
const AdminPlatformPhase = lazy(() => import("./pages/admin/PlatformPhase"));
const AdminPlatformPhaseReset = lazy(() => import("./pages/admin/PlatformPhaseReset"));
const AdminContentAgent = lazy(() => import("./pages/admin/ContentAgent"));
const AdminRoles = lazy(() => import("./pages/admin/RoleManagement"));
const AdminRolePermissions = lazy(() => import("./pages/admin/RolePermissions"));
const AdminAnalytics = lazy(() => import("./pages/admin/Analytics"));
const AdminMetricas = lazy(() => import("./pages/admin/Metricas"));
const AdminEncuesta = lazy(() => import("./pages/admin/AdminEncuesta"));
const MiResumen = lazy(() => import("./pages/MiResumen"));
const AdminAnalyticsUsers = lazy(() => import("./pages/admin/AnalyticsUsers"));
const AdminAnalyticsContracts = lazy(() => import("./pages/admin/AnalyticsContracts"));
const AdminAnalyticsTickets = lazy(() => import("./pages/admin/AnalyticsTickets"));
const AdminAnalyticsUserActivity = lazy(() => import("./pages/admin/AnalyticsUserActivity"));
const AdminAnalyticsUserActivityDetail = lazy(() => import("./pages/admin/AnalyticsUserActivityDetail"));
const AdminSettings = lazy(() => import("./pages/admin/Settings"));
const AdminContracts = lazy(() => import("./pages/admin/Contracts"));
const AdminTickets = lazy(() => import("./pages/admin/Tickets"));
const AdminTicketDetail = lazy(() => import("./pages/admin/TicketDetail"));
const AdminCreateTicket = lazy(() => import("./pages/admin/CreateTicket"));
const AdminDisputeManager = lazy(() => import("./pages/admin/AdminDisputeManager"));
const AdminCreateDispute = lazy(() => import("./pages/admin/CreateDispute"));
const AdminDisputeDetail = lazy(() => import("./pages/admin/AdminDisputeDetail"));
const AdminWithdrawalManager = lazy(() => import("./pages/admin/AdminWithdrawalManager"));
const FinancialTransactions = lazy(() => import("./pages/admin/FinancialTransactions"));
const AuditLogs = lazy(() => import("./pages/admin/AuditLogs"));
const PendingPayments = lazy(() => import("./pages/admin/PendingPayments"));
// «Publicaciones»: un solo lugar con tres vistas (general, para atender y moderación). Ver pages/admin/AdminPublicaciones.tsx.
const AdminPublicaciones = lazy(() => import("./pages/admin/AdminPublicaciones"));
const AdminCancelacionesDeContrato = lazy(() => import("./pages/admin/CancelacionesDeContrato"));
const AdminMensajesDeContacto = lazy(() => import("./pages/admin/MensajesDeContacto"));
const AdminResenasDenunciadas = lazy(() => import("./pages/admin/ResenasDenunciadas"));
const AdminListaNegra = lazy(() => import("./pages/admin/ListaNegra"));
const AdminPublicidad = lazy(() => import("./pages/admin/Publicidad"));
const AdvertisementManager = lazy(() => import("./pages/AdvertisementManager"));
const AdminChargebacks = lazy(() => import("./pages/admin/Chargebacks"));
const AdminUsuariosMarcados = lazy(() => import("./pages/admin/UsuariosMarcados"));
/** La página `/profesionales` ya no existe (2026-12-10): los perfiles se buscan en el buscador del inicio. La dirección vieja (y los enlaces que ya se compartieron) llevan ahí con el rubro. */
function RedirigirAPerfiles() {
  const [parametros] = useSearchParams();
  return <Navigate to={rutaDeBusquedaDePerfiles(parametros.get("rubro"))} replace />;
}
/** Hay UN solo chat en la web: `/messages` (2026-12-10; antes había otro, `/chat/:id`). Los enlaces viejos (correos, avisos, historial) siguen llevando a la misma conversación, con su consulta. */
function RedirigirAlChat() {
  const { id } = useParams<{ id: string }>();
  const { search, hash } = useLocation();
  return <Navigate to={`/messages/${encodeURIComponent(id || "")}${search}${hash}`} replace />;
}
/** El historial de un usuario ahora es una pestaña de su ficha; la dirección vieja sigue llevando ahí. */
function RedirigirHistorial() {
  const { userId } = useParams<{ userId: string }>();
  return <Navigate to={`/admin/users/${userId}?tab=historial`} replace />;
}
const AdminAyuda = lazy(() => import("./pages/admin/Ayuda"));
const AdminIdentidades = lazy(() => import("./pages/admin/Identidades"));
const AdminFichaUsuario = lazy(() => import("./pages/admin/FichaUsuario"));
const AdminExpedienteDePublicacion = lazy(() => import("./pages/admin/ExpedienteDePublicacion"));
const AdminAuditoriaSaldos = lazy(() => import("./pages/admin/AuditoriaSaldos"));
const AdminBlogManager = lazy(() => import("./pages/admin/BlogManager"));
const AdminCodigosDeAcceso = lazy(() => import("./pages/admin/CodigosDeAcceso"));
const InvitacionPage = lazy(() => import("./pages/InvitacionPage"));
const AdminBusinessPlan = lazy(() => import("./pages/admin/BusinessPlan"));
const AdminPerformanceMonitor = lazy(() => import("./pages/admin/PerformanceMonitor"));
const AdminSearch = lazy(() => import("./pages/admin/AdminSearch"));
const DatabaseDiagram = lazy(() => import("./pages/admin/DatabaseDiagram"));
const SecurityPanel = lazy(() => import("./pages/admin/SecurityPanel"));
const ModulesManager = lazy(() => import("./pages/admin/ModulesManager"));
const CorreosMasivos = lazy(() => import("./pages/admin/CorreosMasivos"));
const BajaDeCorreos = lazy(() => import("./pages/BajaDeCorreos"));
const Encuesta = lazy(() => import("./pages/Encuesta"));
const Regalo = lazy(() => import("./pages/Regalo"));
const AdminUnitEconomics = lazy(() => import("./pages/admin/UnitEconomics"));
const Analisis = lazy(() => import("./pages/Analisis"));
const ModerationHub = lazy(() => import("./pages/admin/ModerationHub"));
const FinancialHub = lazy(() => import("./pages/admin/FinancialHub"));
const GrowthHub = lazy(() => import("./pages/admin/GrowthHub"));
const EditJobScreen = lazy(() => import("./pages/EditJobScreen"));
const NotificationsScreen = lazy(() => import("./pages/NotificationsScreen"));
const CompleteRegistration = lazy(() => import("./pages/CompleteRegistration"));
const NotFound = lazy(() => import("./pages/NotFound"));
const KycCallback = lazy(() => import("./pages/KycCallback"));
const SiteMap = lazy(() => import("./pages/SiteMap"));
const QuoteForm = lazy(() => import("./pages/QuoteForm"));
const QuoteDetail = lazy(() => import("./pages/QuoteDetail"));
const AnalyticsReference = lazy(() => import("./pages/AnalyticsReference"));

export default function App() {
  // Setup fetch interceptor for automatic token handling
  useEffect(() => {
    setupFetchInterceptor();
  }, []);

  return (
    <ErrorBoundary>
      <HelmetProvider>
        <AuthProvider>
          <ToastProvider>
            <RedDeErrores />
            {/*
              Sin `future`: en react-router 7 los dos flags que había acá
              (v7_relativeSplatPath y v7_startTransition) son el comportamiento
              por defecto, así que quitarlos no cambia nada. Estaban activados
              desde la 6, que es lo que hacía este salto de versión casi directo.
            */}
            <BrowserRouter>
              <GoogleAnalytics />
              <BannerDeCookies />
              <SeoDeRuta />
              <RastreadorDeRuta />
              <OnboardingProvider>
              <GuiaPasoAPasoProvider>
              <LimpiarDireccion />
                <OnboardingTooltip />
                <FirstContractGuide />
                {/*
                  Fuera del <Routes>: la franja de staging tiene que verse en
                  todas las pantallas, incluidas las que no son rutas del
                  Layout. En producción no dibuja nada.
                */}
                <StagingBar />
                <Suspense fallback={
                  <div className="min-h-screen flex items-center justify-center">
                    <div className="h-10 w-10 animate-spin rounded-full border-4 border-sky-500 border-t-transparent" />
                  </div>
                }>
                <Routes>
            {/*
              Los números del negocio, sin el panel de admin.
              Para el rol "analista", que colabora proyectando el presupuesto
              y no tiene por qué ver usuarios, pagos ni documentación. El
              owner también entra, y además lo tiene adentro del panel.
              La pantalla verifica el rol por su cuenta y redirige si no va.
            */}
            <Route path="/analisis" element={<Analisis />} />
            <Route element={<Layout />}>
              <Route path="/" element={<Index />} />
              <Route path="/jobs/:id" element={<JobDetail />} />
              {/* Pública: muestra precios y, con sesión, mis avisos. */}
              {features.advertisements && <Route path="/publicidad" element={<AdvertisementManager />} />}
              <Route
                path="/jobs/:id/edit"
                element={
                  <ProtectedRoute>
                    <EditJobScreen />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/jobs/:id/apply"
                element={
                  <ProtectedRoute>
                    <JobApplicationSummary />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/jobs/:id/payment"
                element={
                  <ProtectedRoute>
                    <JobPayment />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/my-jobs"
                element={
                  <ProtectedRoute>
                    <MyJobsScreen />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/contracts"
                element={
                  <ProtectedRoute>
                    <ContractsScreen />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/contracts/create"
                element={
                  <ProtectedRoute>
                    <CreateContractScreen />
                  </ProtectedRoute>
                }
              />
              {/* Legacy alias: some links pointed to /create-job (route never existed → blank page) */}
              <Route path="/create-job" element={<Navigate to="/contracts/create" replace />} />
              <Route
                path="/contracts/:id/summary"
                element={
                  <ProtectedRoute>
                    <ContractSummary />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/contracts/:id"
                element={
                  <ProtectedRoute>
                    <ContractDetail />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/contracts/:id/request-changes"
                element={
                  <ProtectedRoute>
                    <ContractRequestChange />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/contracts/:contractId/change-requests/:id"
                element={
                  <ProtectedRoute>
                    <ContractChangeRequestDetail />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/proposals"
                element={
                  <ProtectedRoute>
                    <ProposalsScreen />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/proposals/:id"
                element={
                  <ProtectedRoute>
                    <ProposalDetail />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/messages"
                element={
                  <ProtectedRoute>
                    <MessagesScreen />
                  </ProtectedRoute>
                }
              />
              {/* La pestaña Portfolio sobraba (pedido del dueño, 2026-11-27): lo hecho se ve en el perfil y en «Mis trabajos» → Realizados. */}
              <Route path="/portfolio" element={<Navigate to="/my-jobs?tab=realizados" replace />} />
              <Route
                path="/mi-resumen"
                element={
                  <ProtectedRoute>
                    <MiResumen />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/portfolio/create"
                element={
                  <ProtectedRoute>
                    <CreatePortfolioPost />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/portfolio/:id"
                element={<PortfolioItemDetail />}
              />
              {/* Directorio de perfiles: se busca por nombre, rubro, perfil, puntuación y ubicación */}
              <Route path="/profesionales" element={<RedirigirAPerfiles />} />
              {/* Profile routes - username takes precedence */}
              <Route path="/u/:username" element={<ProfilePage />} />
              <Route path="/profile/:userId" element={<ProfilePage />} />
              <Route
                path="/pro/usage"
                element={
                  <ProtectedRoute>
                    <ProUsageDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/pro/finanzas"
                element={
                  <ProtectedRoute>
                    <FinancePanel />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/messages/:id"
                element={
                  <ProtectedRoute>
                    <MessagesScreen />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/payments"
                element={
                  <ProtectedRoute>
                    <PaymentsScreen />
                  </ProtectedRoute>
                }
              />
              {/* Subir (o volver a subir) el comprobante de un pago por transferencia o Binance: desde Mis trabajos, desde la notificación y desde el aviso del equipo */}
              <Route
                path="/payments/:paymentId/comprobante"
                element={
                  <ProtectedRoute>
                    <SubirComprobante />
                  </ProtectedRoute>
                }
              />
              {/* «Mis pagos» → tocar un pago: su detalle */}
              <Route
                path="/payments/:paymentId"
                element={
                  <ProtectedRoute>
                    <DetalleDelPagoScreen />
                  </ProtectedRoute>
                }
              />
              <Route path="/payment/success" element={<PaymentSuccess />} />
              {/* Pública (sin sesión): a donde vuelve Mercado Pago cuando se pagó desde la app del celular */}
              <Route path="/payment/app-return" element={<PagoDesdeApp />} />
              {/* Pública: a donde llega quien entró con Google/X desde la app del celular (le abre la app con un código de un solo uso) */}
              <Route path="/auth/app-return" element={<IngresoDesdeApp />} />
              <Route path="/invitacion/:codigo" element={<InvitacionPage />} />
              <Route path="/payment/cancel" element={<PaymentCancel />} />
              {/* «/membership» a secas daba 404: lleva a la pantalla de planes. */}
              <Route path="/membership" element={<Navigate to="/membership/pricing" replace />} />
              <Route
                path="/membership/pricing"
                element={
                  <ProtectedRoute>
                    <MembershipCheckout />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/membership/checkout"
                element={
                  <ProtectedRoute>
                    <MembershipCheckout />
                  </ProtectedRoute>
                }
              />
              <Route path="/membership/payment-success" element={<MembershipPaymentSuccess />} />
              <Route path="/membership/payment/success" element={<MembershipPaymentSuccess />} />
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute>
                    <Dashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dashboard/earnings"
                element={
                  <ProtectedRoute>
                    <EarningsDetail />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dashboard/expenses"
                element={
                  <ProtectedRoute>
                    <ExpensesDetail />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dashboard/active-contracts"
                element={
                  <ProtectedRoute>
                    <ActiveContractsDetail />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dashboard/proposals"
                element={
                  <ProtectedRoute>
                    <ProposalsDetail />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings"
                element={
                  <ProtectedRoute>
                    <UserSettings />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/notifications"
                element={
                  <ProtectedRoute>
                    <NotificationsScreen />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/referrals"
                element={
                  <ProtectedRoute>
                    <ReferralsScreen />
                  </ProtectedRoute>
                }
              />
              <Route path="/chat" element={<Navigate to="/messages" replace />} />
              <Route path="/chat/:id" element={<RedirigirAlChat />} />
              <Route
                path="/quotes/new"
                element={
                  <ProtectedRoute>
                    <QuoteForm />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/quotes/:id/edit"
                element={
                  <ProtectedRoute>
                    <QuoteForm />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/quotes/:id"
                element={
                  <ProtectedRoute>
                    <QuoteDetail />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/balance"
                element={
                  <ProtectedRoute>
                    <BalancePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/withdrawals"
                element={
                  <ProtectedRoute>
                    <WithdrawalRequestPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/membership/checkout"
                element={
                  <ProtectedRoute>
                    <MembershipCheckout />
                  </ProtectedRoute>
                }
              />
              {features.blog && <Route path="/blog" element={<BlogsScreen />} />}
              {features.blog && <Route path="/blog/create" element={<CreateBlogScreen />} />}
              {features.blog && <Route path="/blog/:slug" element={<BlogDetailScreen />} />}
              <Route path="/posts/:id" element={<PostDetail />} />
              <Route path="/etiquetas/:etiqueta" element={<EtiquetaPage />} />
              {features.sitemap && <Route path="/sitemap" element={<SiteMap />} />}
              <Route path="/analytics-reference" element={<AnalyticsReference />} />
              <Route path="/tickets/new" element={<CreateTicket />} />
              <Route
                path="/tickets/:id"
                element={
                  <ProtectedRoute>
                    <TicketDetail />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/my-disputes"
                element={<Navigate to="/help" replace />}
              />
              <Route
                path="/disputes"
                element={<Navigate to="/help" replace />}
              />
              <Route
                path="/disputes/create"
                element={
                  <ProtectedRoute>
                    <CreateDispute />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/disputes/new"
                element={
                  <ProtectedRoute>
                    <CreateDispute />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/disputes/:id"
                element={
                  <ProtectedRoute>
                    <DisputeDetail />
                  </ProtectedRoute>
                }
              />
              <Route path="/help" element={<HelpPage />} />
              <Route path="/legal/terminos-y-condiciones" element={<TermsAndConditions />} />
              <Route path="/legal/privacidad" element={<PrivacyPolicy />} />
              <Route path="/legal/cookies" element={<CookiesPolicy />} />
              <Route path="/legal/disputas" element={<DisputeResolution />} />
              {/* /legal/terms se repartió desde la compra de PRO y daba 404 (informe UX 2026-12-05). */}
              <Route path="/legal/terms" element={<Navigate to="/legal/terminos-y-condiciones#s8p1" replace />} />
              <Route path="/accessibility" element={<AccessibilityPage />} />
              <Route path="/accesibilidad" element={<Navigate to="/accessibility" replace />} />
            </Route>
            <Route path="/login" element={<LoginScreen />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            <Route path="/register" element={<LoginScreen />} />
            <Route path="/banned" element={<BannedUserScreen />} />
            <Route path="/aceptar-terminos" element={<AceptarTerminos />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/data-deletion" element={<DataDeletionStatus />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/copiar-codigo" element={<CopiarCodigo />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            <Route path="/kyc/callback" element={<KycCallback />} />
            {/* Darse de baja de los correos (enlace del pie de cada correo): pública, con token. */}
            <Route path="/baja-de-correos/:token" element={<BajaDeCorreos />} />
            {/* Encuesta de mercado (pública y anónima) y canje de su regalo (el correo del regalo lleva a /regalo/<código>). */}
            <Route path="/encuesta" element={<Encuesta />} />
            <Route path="/regalo" element={<Regalo />} />
            <Route path="/regalo/:codigo" element={<Regalo />} />
            <Route
              path="/complete-registration"
              element={
                <ProtectedRoute>
                  <CompleteRegistration />
                </ProtectedRoute>
              }
            />

            {/* Admin Routes */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute>
                  <PuertaDelPanel>
                    <AdminLayout />
                  </PuertaDelPanel>
                </ProtectedRoute>
              }
            >
              <Route index element={<AdminDashboard />} />
              <Route path="users" element={<AdminUsers />} />
              <Route path="users/:userId" element={<AdminFichaUsuario />} />
              <Route path="identidades" element={<AdminIdentidades />} />
              {/* Direcciones viejas: los avisos del servidor y los favoritos siguen llegando a la pestaña que corresponde. */}
              <Route path="banned-identities" element={<AdminIdentidades inicial="baneadas" />} />
              <Route path="user-data" element={<AdminUserData />} />
              <Route path="padrones/jobs" element={<AdminPadron entity="jobs" title="Padrón de trabajos" columns={[
                { key: 'title', label: 'Título' },
                { key: 'category', label: 'Categoría' },
                { key: 'status', label: 'Estado' },
                { key: 'price', label: 'Precio', type: 'money' },
                { key: 'maxWorkers', label: 'Cupos' },
                { key: 'client', label: 'Cliente' },
                { key: 'startDate', label: 'Inicio', type: 'date' },
                { key: 'createdAt', label: 'Creado', type: 'date' },
              ]} />} />
              <Route path="padrones/contracts" element={<AdminPadron entity="contracts" title="Padrón de contratos" searchable={false} columns={[
                { key: 'id', label: 'Contrato', type: 'id' },
                { key: 'jobTitle', label: 'Trabajo' },
                { key: 'status', label: 'Estado' },
                { key: 'price', label: 'Precio', type: 'money' },
                { key: 'escrowStatus', label: 'Escrow' },
                { key: 'client', label: 'Cliente' },
                { key: 'doer', label: 'Doer' },
                { key: 'allocatedAmount', label: 'Asignado', type: 'money' },
                { key: 'createdAt', label: 'Creado', type: 'date' },
              ]} />} />
              <Route path="padrones/disputes" element={<AdminPadron entity="disputes" title="Padrón de disputas" searchable={false} columns={[
                { key: 'id', label: 'Disputa', type: 'id' },
                { key: 'category', label: 'Categoría' },
                { key: 'status', label: 'Estado' },
                { key: 'reason', label: 'Motivo' },
                { key: 'resolution', label: 'Resolución' },
                { key: 'contractId', label: 'Contrato', type: 'id' },
                { key: 'createdAt', label: 'Creado', type: 'date' },
              ]} />} />
              <Route path="padrones/payments" element={<AdminPadron entity="payments" title="Padrón de pagos" searchable={false} columns={[
                { key: 'paymentType', label: 'Tipo de pago' },
                { key: 'status', label: 'Estado' },
                { key: 'amount', label: 'Monto', type: 'money' },
                { key: 'currency', label: 'Moneda' },
                { key: 'platformFee', label: 'Comisión plataforma', type: 'money' },
                { key: 'workerPaymentAmount', label: 'Pago al trabajador', type: 'money' },
                { key: 'payer', label: 'Pagador' },
                { key: 'recipient', label: 'Receptor' },
                { key: 'contractId', label: 'Contrato', type: 'id' },
                { key: 'createdAt', label: 'Creado', type: 'date' },
              ]} />} />
              <Route path="padrones/withdrawals" element={<AdminPadron entity="withdrawals" title="Padrón de retiros" searchable={false} columns={[
                { key: 'status', label: 'Estado' },
                { key: 'amount', label: 'Monto', type: 'money' },
                { key: 'alias', label: 'Alias' },
                { key: 'user', label: 'Usuario' },
                { key: 'adminNotes', label: 'Notas admin' },
                { key: 'createdAt', label: 'Creado', type: 'date' },
              ]} />} />
              <Route path="padrones/reviews" element={<AdminPadron entity="reviews" title="Padrón de reseñas" searchable={false} columns={[
                { key: 'rating', label: 'Rating' },
                { key: 'comment', label: 'Comentario' },
                { key: 'reviewer', label: 'Autor' },
                { key: 'reviewed', label: 'Reseñado' },
                { key: 'contractId', label: 'Contrato', type: 'id' },
                { key: 'createdAt', label: 'Creado', type: 'date' },
              ]} />} />
              <Route path="padrones/tickets" element={<AdminPadron entity="tickets" title="Padrón de tickets" searchable={false} columns={[
                { key: 'ticketNumber', label: 'Nº' },
                { key: 'subject', label: 'Asunto' },
                { key: 'category', label: 'Categoría' },
                { key: 'priority', label: 'Prioridad' },
                { key: 'status', label: 'Estado' },
                { key: 'creator', label: 'Creado por' },
                { key: 'createdAt', label: 'Creado', type: 'date' },
              ]} />} />
              <Route path="padrones/licenses" element={<AdminPadron entity="licenses" title="Padrón de matrículas" columns={[
                { key: 'name', label: 'Profesional' },
                { key: 'email', label: 'Email' },
                { key: 'profession', label: 'Profesión' },
                { key: 'licenseNumber', label: 'Nº matrícula' },
                { key: 'licenseCategory', label: 'Categoría' },
                { key: 'licenseStatus', label: 'Estado matrícula' },
                { key: 'hasLicenseDoc', label: 'Documento', type: 'bool' },
                { key: 'licenseVerifiedByName', label: 'Verificada por' },
                { key: 'licenseVerifiedAt', label: 'Fecha verif.', type: 'date' },
                { key: 'insuranceStatus', label: 'Seguro' },
                { key: 'insuranceExpiresAt', label: 'Vence seguro', type: 'date' },
                { key: 'dniVerified', label: 'Identidad', type: 'bool' },
                { key: 'createdAt', label: 'Registrado', type: 'date' },
              ]} />} />
              <Route path="padrones/insurances" element={<AdminPadron entity="insurances" title="Padrón de seguros" columns={[
                { key: 'name', label: 'Profesional' },
                { key: 'email', label: 'Email' },
                { key: 'profession', label: 'Profesión' },
                { key: 'insuranceStatus', label: 'Estado seguro' },
                { key: 'hasInsuranceDoc', label: 'Póliza', type: 'bool' },
                { key: 'insuranceVerifiedByName', label: 'Verificado por' },
                { key: 'insuranceVerifiedAt', label: 'Fecha verif.', type: 'date' },
                { key: 'insuranceExpiresAt', label: 'Vencimiento', type: 'date' },
                { key: 'expiryState', label: 'Vigencia' },
                { key: 'licenseStatus', label: 'Matrícula' },
                { key: 'createdAt', label: 'Registrado', type: 'date' },
              ]}
              rowTone={(r) => r.expiryState === 'vencido' ? 'danger' : String(r.expiryState || '').startsWith('vence en') ? 'warning' : null}
              legend={[
                { tone: 'danger', label: 'Seguro vencido' },
                { tone: 'warning', label: 'Vence en 30 días o menos' },
              ]}
              statusOptions={[
                { value: 'vencido', label: 'Vencidos' },
                { value: 'por_vencer', label: 'Vencen en 30 días o menos' },
                { value: 'aprobada', label: 'Aprobados' },
                { value: 'pendiente', label: 'Pendientes de revisión' },
                { value: 'rechazada', label: 'Rechazados' },
                { value: 'falta seguro', label: 'Sin póliza cargada' },
              ]} />} />
              <Route path="platform" element={<AdminPlatformPhase />} />
              <Route path="platform/reset" element={<AdminPlatformPhaseReset />} />
              <Route path="content-agent" element={<AdminContentAgent />} />
              <Route path="roles" element={<AdminRoles />} />
              <Route path="role-permissions" element={<AdminRolePermissions />} />
              <Route path="analytics" element={<AdminAnalytics />} />
              <Route path="metricas" element={<AdminMetricas />} />
              <Route path="encuesta" element={<AdminEncuesta />} />
              <Route path="analytics/users" element={<AdminAnalyticsUsers />} />
              <Route path="analytics/contracts" element={<AdminAnalyticsContracts />} />
              <Route path="analytics/tickets" element={<AdminAnalyticsTickets />} />
              <Route path="analytics/user-activity" element={<AdminAnalyticsUserActivity />} />
              <Route path="analytics/user/:userId" element={<AdminAnalyticsUserActivityDetail />} />
              <Route path="settings" element={<AdminSettings />} />
              <Route path="contracts" element={<AdminContracts />} />
              {/* La pantalla para crear un contrato a mano nunca funcionó: un contrato nace al aceptar una postulación. */}
              <Route path="contracts/create" element={<Navigate to="/admin/contracts" replace />} />
              <Route path="contracts/cancelaciones" element={<AdminCancelacionesDeContrato />} />
              <Route path="disputes" element={<AdminDisputeManager />} />
              <Route path="disputes/create" element={<AdminCreateDispute />} />
              <Route path="disputes/:id" element={<AdminDisputeDetail />} />
              <Route path="withdrawals" element={<AdminWithdrawalManager />} />
              <Route path="pending-payments" element={<PendingPayments />} />
              <Route path="financial-transactions" element={<FinancialTransactions />} />
              <Route path="audit-logs" element={<AuditLogs />} />
              {/* Legacy/hub links without a dedicated page → redirect to where that
                  info actually lives (nothing was deleted, only relocated). */}
              <Route path="payments" element={<Navigate to="/admin/pending-payments" replace />} />
              <Route path="payments/*" element={<Navigate to="/admin/pending-payments" replace />} />
              <Route path="company-balance" element={<Navigate to="/admin/financial-transactions" replace />} />
              <Route path="marketing" element={<Navigate to="/admin/analytics" replace />} />
              <Route path="blogs" element={<Navigate to="/blog" replace />} />
              <Route path="tickets" element={<AdminTickets />} />
              <Route path="blog" element={<AdminBlogManager />} />
              <Route path="tickets/create" element={<AdminCreateTicket />} />
              <Route path="tickets/:id" element={<AdminTicketDetail />} />
              <Route path="jobs" element={<AdminPublicaciones />} />
              <Route path="jobs/board" element={<Navigate to="/admin/jobs?vista=atender" replace />} />
              <Route path="jobs/:jobId/expediente" element={<AdminExpedienteDePublicacion />} />
              <Route path="chargebacks" element={<AdminChargebacks />} />
              <Route path="mensajes-de-contacto" element={<AdminMensajesDeContacto />} />
              <Route path="resenas" element={<AdminResenasDenunciadas />} />
              <Route path="lista-negra" element={<AdminListaNegra />} />
              <Route path="publicidad" element={<AdminPublicidad />} />
              <Route path="usuarios-marcados" element={<AdminUsuariosMarcados />} />
              <Route path="identidad-a-revisar" element={<AdminIdentidades inicial="revisar" />} />
              <Route path="historial/:userId" element={<RedirigirHistorial />} />
              <Route path="ayuda" element={<AdminAyuda />} />
              <Route path="manual" element={<AdminAyuda inicial="manual" />} />
              <Route path="guia-de-errores" element={<AdminAyuda inicial="errores" />} />
              <Route path="circuitos" element={<AdminAyuda inicial="circuitos" />} />
              <Route path="auditoria-saldos" element={<AdminAuditoriaSaldos />} />
              {/* Códigos de familia e invitaciones de influencers: una sola pantalla con dos pestañas. Las direcciones viejas abren la pestaña que corresponde. */}
              <Route path="codigos" element={<AdminCodigosDeAcceso />} />
              <Route path="family-codes" element={<AdminCodigosDeAcceso inicial="familia" />} />
              <Route path="influencer-invites" element={<AdminCodigosDeAcceso inicial="influencers" />} />
              <Route path="business-plan" element={<AdminBusinessPlan />} />
              {/* La proyección dice "si pasa X, cuánto gano"; esto dice si el
                  negocio cierra. Dos preguntas, dos pantallas. */}
              <Route path="unit-economics" element={<AdminUnitEconomics />} />
              <Route path="performance" element={<AdminPerformanceMonitor />} />
              <Route path="search" element={<AdminSearch />} />
              <Route path="database" element={<DatabaseDiagram />} />
              <Route path="security" element={<SecurityPanel />} />
              <Route path="modules" element={<ModulesManager />} />
              <Route path="correos" element={<CorreosMasivos />} />
              <Route path="hubs/moderation" element={<ModerationHub />} />
              <Route path="hubs/financial" element={<FinancialHub />} />
              <Route path="hubs/growth" element={<GrowthHub />} />
            </Route>
            {/* Cualquier dirección que no sea de ninguna pantalla: antes quedaba una página vacía, sin salida. */}
            <Route path="*" element={<NotFound />} />
                </Routes>
                </Suspense>
              </GuiaPasoAPasoProvider>
              </OnboardingProvider>
            </BrowserRouter>
          </ToastProvider>
        </AuthProvider>
      </HelmetProvider>
    </ErrorBoundary>
  );
}
