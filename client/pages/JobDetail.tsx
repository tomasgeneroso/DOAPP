import { rotuloDeEstadoDePublicacion } from "../../shared/jobs/rotuloDeEstadoDePublicacion";
import { codigoDelTrabajo } from "../../shared/chat/avisosDelContrato";
import DetalleDeCotizacion from "../components/proposals/DetalleDeCotizacion";
import ImagenDelTrabajo from "@/components/jobs/ImagenDelTrabajo";
import AvatarConInicial from "@/components/ui/AvatarConInicial";
import CarruselDeFotos from "../components/jobDetail/CarruselDeFotos";
import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useNavigate, Link, useLocation, useSearchParams } from "react-router-dom";
import ContractDetail from "./ContractDetail";
import { Helmet } from "react-helmet-async";
import { useTranslation } from "react-i18next";
import { useAuth } from "../hooks/useAuth";
import { useSocket, useEventoEnVivo, useCambiosDeAdministracion } from "../hooks/useSocket";
import SituacionDeLaOperacion from "../components/SituacionDeLaOperacion";
import {
  ArrowLeft,
  Calendar,
  Clock,
  MapPin,
  MessageSquare,
  MessageCircle,
  Star,
  User,
  DollarSign,
  Loader2,
  Pause,
  Play,
  XCircle,
  Edit,
  Trash2,
  Users,
  CheckCircle,
  ExternalLink,
  AlertTriangle,
  Bell,
  Key,
  Copy,
  Check,
  ChevronDown,
  Briefcase,
  Flag,
  Share2,
  MoreVertical,
  Headphones,
  ClipboardList,
  Upload,
} from "lucide-react";
import type { Job } from "@/types";
import { getClientInfo } from "@/lib/utils";
import MultipleRatings from "../components/user/MultipleRatings";
import { getCategoryById } from "../../shared/constants/categories";
import { POLITICAS } from "../../shared/constants/policies";
import LiquidacionDelPago from "../components/LiquidacionDelPago";
import type { LiquidacionDelContrato } from "../../shared/pagos/liquidacion";
import { aceptaCotizacion, esContraoferta, precioDeUnLugar } from "../../shared/jobs/precioDelLugar";
import { contratoAceptadoPorLasDosPartes } from "../../shared/contratos/aceptacion";
import { textoDeLaPublicacionSiEmpiezaConMenos, textoParaQuienSePostula, equipoEnFormacion, textoDelRepartoAplicado, textoDelPagoDelEquipo, textoSiNoSeCubreElEquipo, TEXTO_PARA_PAGAR_DISTINTO, textoDeTuParte } from "../../shared/jobs/plazasSinCubrir";
import { avisoDeCancelacion } from "../../shared/jobs/avisoDeCancelacion";
import { sePuedeDarPorTerminado, AVISO_DE_CONTRATO_FALTANTE } from "../../shared/jobs/coherenciaDeEstados";
import { SuspendedNotice, CancellationMark } from "../components/CancellationLadder";
import { mostrarRating } from "../../shared/rating/display";
import LocationCircleMap from "../components/map/LocationCircleMap";
import JobTasks from "../components/jobs/JobTasks";
import CambiosDelTrabajo from "../components/jobs/CambiosDelTrabajo";
import TrabajadoresSugeridos from "../components/jobs/TrabajadoresSugeridos";
import { getImageUrl } from "../utils/imageUrl";
import { analytics } from "../utils/analytics";
import { parseArgentineNumber, formatBudgetInput } from "../utils/numberFormat";
import ConfirmationSuccessModal from "../components/jobDetail/ConfirmationSuccessModal";
import { requestPostWorkRatingCheck } from "../utils/postWorkRating";
import ErrorModal from "../components/jobDetail/ErrorModal";
import ContractRedirectModal from "../components/jobDetail/ContractRedirectModal";
import PauseApprovalModal from "../components/jobDetail/PauseApprovalModal";
import CancelJobModal from "../components/jobDetail/CancelJobModal";
import CancelacionResultadoModal, { type ResultadoDeCancelacion } from "../components/jobDetail/CancelacionResultadoModal";
import DeleteJobModal from "../components/jobDetail/DeleteJobModal";
import ChangeBudgetModal from "../components/jobDetail/ChangeBudgetModal";
import SelectWorkerConfirmModal from "../components/jobDetail/SelectWorkerConfirmModal";
import BudgetPaymentConfirmModal from "../components/jobDetail/BudgetPaymentConfirmModal";
import ConfirmModal from "../components/ui/ConfirmModal";
import PagarConSaldoDelTrabajo from "../components/pagos/PagarConSaldoDelTrabajo";
import useDialog from "../hooks/useDialog";
import useImageViewer from "../hooks/useImageViewer";
import JobActionsMenu from "../components/jobDetail/JobActionsMenu";
import ClientDropdownMenu from "../components/jobDetail/ClientDropdownMenu";
import CotizacionesDelTrabajo from "../components/jobDetail/CotizacionesDelTrabajo";
import AdminJobDetailsPanel from "../components/jobDetail/AdminJobDetailsPanel";
import { rutaAnterior } from "../utils/rutaAnterior";
import Transicion from "../components/ui/Transicion";
import DetallesDelPago from "../components/jobs/DetallesDelPago";
import FiltrosDePostulaciones from "../components/jobs/FiltrosDePostulaciones";
import { filtrarPostulaciones, profesionesDe, type FiltrosDePostulaciones as FiltrosPost } from "../../shared/jobs/filtrosDePostulaciones";
import { precioParaMostrar } from "../../shared/jobs/modalidadDePrecio";
import ComprobantesDelPagoEquipo from "../components/jobs/ComprobantesDelPagoEquipo";
import EstadoDeConfirmaciones from "../components/contracts/EstadoDeConfirmaciones";
import CodigoDeEmparejamiento from "../components/contracts/CodigoDeEmparejamiento";
import HuboProblemas, { AvisoDeProblemaAbierto, type ProblemaAbierto } from "../components/contracts/HuboProblemas";
import RecordatorioDeConfirmacion from "../components/contracts/RecordatorioDeConfirmacion";
import AvisoSaldoAFavor from "../components/proposals/AvisoSaldoAFavor";
import { OfertaDeCompartir, useTrabajosCompartidos } from "../components/jobs/TrabajosCompartidos";
import Etiqueta from "../components/Etiqueta";
import { bloqueoDelPresupuesto } from "../../shared/jobs/cambioDePresupuesto";
import { yaSeDaPorIniciado, laHoraDeInicioYaPaso, MOTIVO_DE_POSTULACION_FUERA_DE_HORA, confirmacionDelFin } from "../../shared/contratos/inicioYFinDelContrato";
import CambioDePresupuestoEnCurso from "../components/jobs/CambioDePresupuestoEnCurso";
import { useToast } from "../components/ui/Toast";
import { DestinoDelTrabajo } from "../components/jobs/DireccionDeDestino";

export default function JobDetail() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  // H-06 (informes del 12 y 13/12): un estado sin rótulo propio no se muestra en crudo («suspended»). Lo usan la insignia del encabezado y
  // «Estado del trabajo»; antes cada una tenía su propia cadena y se corrigió solo una.
  const rotuloDelEstadoDelTrabajo = (trabajo: Job): string =>
    rotuloDeEstadoDePublicacion(trabajo as any, i18n.language);
  const { user, token } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [job, setJob] = useState<Job | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [confirmarEmpezar, setConfirmarEmpezar] = useState(false);
  const [empezando, setEmpezando] = useState(false);
  const isAdmin = !!(user as any)?.adminRole;
  const [adminPayment, setAdminPayment] = useState<any>(null);
  // «Detalles del pago» de MI publicación (lo ve quien publicó el trabajo; el equipo usa adminPayment, que además trae el comprobante).
  const [detallePago, setDetallePago] = useState<any>(null);
  const lastPathRef = useRef(location.pathname);
  const [applying, setApplying] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saldoAFavor, setSaldoAFavor] = useState(0);
  const [saldoAFavorDesde, setSaldoAFavorDesde] = useState<string | null>(null);
  const [showCancelModal, setShowCancelModal] = useState(false);
  // Qué pasó con el dinero al cancelar, cuando hay algo que explicar (devolución a revisión, un aviso). Si no hay nada, se sigue de largo.
  const [resultadoCancelacion, setResultadoCancelacion] = useState<ResultadoDeCancelacion | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [proposals, setProposals] = useState<any[]>([]);
  // Spec 008 (T15): filtros de la lista de postulaciones, solo en la pantalla.
  const [filtrosPost, setFiltrosPost] = useState<FiltrosPost>({});
  const [loadingProposals, setLoadingProposals] = useState(false);
  const [selectingWorker, setSelectingWorker] = useState<string | null>(null);
  const [messagingProposal, setMessagingProposal] = useState<string | null>(
    null,
  );
  const [showSelectConfirmModal, setShowSelectConfirmModal] = useState(false);
  const [selectedProposal, setSelectedProposal] = useState<any>(null);
  const [newProposalAlert, setNewProposalAlert] = useState<string | null>(null);
  const [cancellationReason, setCancellationReason] = useState("");
  const [showBudgetModal, setShowBudgetModal] = useState(false);
  const [showActionsMenu, setShowActionsMenu] = useState(false);
  const [newBudget, setNewBudget] = useState("");
  const [budgetReason, setBudgetReason] = useState("");
  const aviso = useToast();
  // Sube cada vez que se pide o aplica un cambio, para que la tarjeta del pedido se vuelva a leer.
  const [versionDelCambio, setVersionDelCambio] = useState(0);
  const [changingBudget, setChangingBudget] = useState(false);
  const [showClientMenu, setShowClientMenu] = useState(false);
  const [showPauseApprovalModal, setShowPauseApprovalModal] = useState(false);
  const [requestingPauseApproval, setRequestingPauseApproval] = useState(false);
  const proposalsSectionRef = useRef<HTMLDivElement | null>(null);

  // Modal de confirmación de pago por aumento de presupuesto
  const [showPaymentConfirmModal, setShowPaymentConfirmModal] = useState(false);
  const [paymentBreakdown, setPaymentBreakdown] = useState<{
    message: string;
    oldPrice: number;
    newPrice: number;
    priceDifference: number;
    commission: number;
    commissionRate: number;
    total: number;
    amountRequired: number;
  } | null>(null);

  // Modal de redirección a contrato
  const [showContractRedirectModal, setShowContractRedirectModal] =
    useState(false);
  const [contractRedirectUrl, setContractRedirectUrl] = useState<string>("");
  const [contractRedirectMessage, setContractRedirectMessage] =
    useState<string>("");

  // Contract data for pairing code and confirmation (for worker view)
  // Cuándo se libera el dinero del contrato y desde cuándo lo puede retirar el trabajador («Detalles de pago»).
  const [liquidacion, setLiquidacion] = useState<LiquidacionDelContrato | null>(null);
  const [contractData, setContractData] = useState<{
    id: string;
    pairingCode?: string;
    pairingExpiry?: string;
    doerId?: string;
    clientId?: string;
    status?: string;
    clientConfirmed?: boolean;
    doerConfirmed?: boolean;
    price?: number;
    commission?: number;
    totalPrice?: number;
    /** «Hubo problemas durante el trabajo» abierto en este contrato (el pago no se libera solo). */
    problemaAbierto?: ProblemaAbierto | null;
    /** El reclamo de este contrato. */
    disputeId?: string | null;
  } | null>(null);

  // El servidor contestó que este trabajo no tiene ningún contrato (distinto de «todavía no llegó» y de «no se pudo preguntar»).
  const [contratoInexistente, setContratoInexistente] = useState(false);
  // QA-006-08: en qué está la consulta de los contratos. Mientras carga no se dice que los lugares están libres ni que falló; el error, solo si falla.
  type CargaDeContratos = "sin_pedir" | "cargando" | "listo" | "error";
  const [cargaDelContrato, setCargaDelContrato] = useState<CargaDeContratos>("sin_pedir");
  const [cargaDelEquipo, setCargaDelEquipo] = useState<CargaDeContratos>("sin_pedir");

  // All contracts for team jobs (to check if all workers confirmed)
  const [allContractsData, setAllContractsData] = useState<{
    contracts: Array<{
      id: string;
      doerId: string;
      doerName: string;
      doerAvatar?: string;
      clientConfirmed: boolean;
      doerConfirmed: boolean;
      /** Cuándo confirmó cada parte. */
      clientConfirmedAt?: string | null;
      doerConfirmedAt?: string | null;
      status: string;
      /** Lo que cobra este trabajador (su parte del presupuesto). */
      price?: number;
      /** Hay un aviso de «hubo problemas» abierto en este contrato. */
      problemaAbierto?: boolean;
      /** El reclamo de este contrato (cada trabajador tiene el suyo). */
      disputeId?: string | null;
      /** Código de emparejamiento de este contrato (solo para las partes). */
      pairingCode?: string | null;
      pairingExpiry?: string | null;
    }>;
    totalContracts: number;
    allClientConfirmed: boolean;
    allDoerConfirmed: boolean;
    allCompleted: boolean;
  } | null>(null);

  const [confirmingWork, setConfirmingWork] = useState(false);
  const compartidos = useTrabajosCompartidos(token);
  const [showConfirmationSuccessModal, setShowConfirmationSuccessModal] =
    useState(false);
  // Encuesta post-trabajo pendiente tras completarse el contrato
  const [postWorkPending, setPostWorkPending] = useState(false);
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [copiedPairingCode, setCopiedPairingCode] = useState(false);
  const [copiedJobCode, setCopiedJobCode] = useState(false);
  const [hasApplied, setHasApplied] = useState(false);
  // Quien publicó la invitó a postularse (pedido del dueño, 2026-12-10): solo se avisa, no obliga a nada.
  const [fueInvitada, setFueInvitada] = useState(false);
  const [myProposalId, setMyProposalId] = useState<string | null>(null);
  const [myProposalStatus, setMyProposalStatus] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [confirmWithdrawOpen, setConfirmWithdrawOpen] = useState(false);
  const { notify, dialog } = useDialog();
  const { openImage, viewer } = useImageViewer();
  const [checkingApplication, setCheckingApplication] = useState(false);
  const [loadingChat, setLoadingChat] = useState(false);

  const {
    registerNewProposalHandler,
    registerJobUpdateHandler,
    registerJobsRefreshHandler,
    registerContractUpdateHandler,
  } = useSocket();

  // Refresca solo los contratos (sin recargar toda la página): confirmaciones de finalización, estado, código.
  const [pollKey, setPollKey] = useState(0);
  // Lo último que el contrato de la tarjeta «Estado del contrato» dijo y esta pantalla ya fue a buscar (para no pedirlo dos veces por la misma diferencia).
  const diferenciaYaPedida = useRef("");

  // Handle contract updates (for real-time confirmation updates)
  const handleContractUpdate = useCallback(
    (data: any) => {
      // Cualquier novedad de un contrato de ESTE trabajo vuelve a pedir los contratos (el panel de equipo no se actualizaba).
      if (data?.contract?.jobId === id || data?.jobId === id) setPollKey((k) => k + 1);
      if (
        contractData &&
        (data.contractId === contractData.id ||
          data.contract?.id === contractData.id ||
          data.contract?.jobId === id)
      ) {
        if (data.contract) {
          setContractData((prev) =>
            prev
              ? {
                  ...prev,
                  clientConfirmed:
                    data.contract.clientConfirmed ?? prev.clientConfirmed,
                  doerConfirmed:
                    data.contract.doerConfirmed ?? prev.doerConfirmed,
                  status: data.contract.status ?? prev.status,
                }
              : null,
          );
        }
        // Also refresh job data if contract status changed
        if (
          data.contract?.status === "completed" ||
          data.action === "confirmed"
        ) {
          setRefreshKey((prev) => prev + 1);
        }
      }
    },
    [contractData, id],
  );

  // Handle new proposal notification
  const handleNewProposal = useCallback(
    (data: any) => {
      if (data.proposal?.jobId === id || data.proposal?.job?.id === id) {
        setNewProposalAlert(
          t("jobs.newApplication", "New application from {{name}}", {
            name:
              data.proposal?.freelancer?.name || t("common.aUser", "a user"),
          }),
        );
        // Add to proposals list
        setProposals((prev) => {
          if (prev.some((p) => p.id === data.proposal.id)) return prev;
          return [data.proposal, ...prev];
        });
        // Auto-hide after 5 seconds
        setTimeout(() => setNewProposalAlert(null), 5000);
      }
    },
    [id, t],
  );

  // Handle job updates
  const handleJobUpdate = useCallback(
    (data: any) => {
      if (data.jobId === id || data.job?.id === id) {
        if (data.job && typeof data.job === "object") {
          setJob((prev) => (prev ? { ...prev, ...data.job } : data.job));
        } else if (data.selectedWorkers !== undefined || data.status !== undefined) {
          // Partial update (e.g. auto-selection from cron) — merge fields directly
          setJob((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              ...(data.selectedWorkers !== undefined && { selectedWorkers: data.selectedWorkers }),
              ...(data.status !== undefined && { status: data.status }),
            };
          });
        }
      }
    },
    [id],
  );

  // Handle jobs refresh (general refresh signal)
  const handleJobsRefresh = useCallback(
    (data?: any) => {
      // If the refresh is for this specific job or a general refresh, refetch
      if (
        !data ||
        data.jobId === id ||
        data.job?.id === id ||
        data.action === "updated"
      ) {
        setRefreshKey((prev) => prev + 1);
      }
    },
    [id],
  );

  // Register socket handlers
  useEffect(() => {
    const bajas = [
      registerNewProposalHandler(handleNewProposal),
      registerJobUpdateHandler(handleJobUpdate),
      registerJobsRefreshHandler(handleJobsRefresh),
      registerContractUpdateHandler(handleContractUpdate),
    ];
    return () => bajas.forEach((baja) => baja());
  }, [
    registerNewProposalHandler,
    registerJobUpdateHandler,
    registerJobsRefreshHandler,
    registerContractUpdateHandler,
    handleNewProposal,
    handleJobUpdate,
    handleJobsRefresh,
    handleContractUpdate,
  ]);

  // Volvió la conexión después de un corte: se pide todo de nuevo.
  useEventoEnVivo('socket:reconectado', () => {
    setRefreshKey((prev) => prev + 1);
    setPollKey((k) => k + 1);
  });

  // Un pago que cambia (la publicación se verificó, le pagaron al trabajador) cambia lo que dice la situación del trabajo.
  useEventoEnVivo('payment:updated', () => {
    setRefreshKey((prev) => prev + 1);
  });

  // Alguien se postula, retira su postulación o es elegido: la pantalla del trabajo (de quien publicó y de quienes se postularon) muestra el estado de ahora,
  // «1 de 2 elegidos» incluido, sin recargar.
  useEventoEnVivo('proposal:updated', (datos?: { jobId?: string }) => {
    if (datos?.jobId && String(datos.jobId) !== String(id)) return;
    setRefreshKey((prev) => prev + 1);
    setPollKey((k) => k + 1);
  });

  // El equipo que mira la publicación la ve cambiar sola: postulaciones, contratos y pagos de este trabajo (regla del dueño: todo el panel en vivo).
  useCambiosDeAdministracion(['job', 'contract', 'payment'], () => {
    if (!isAdmin) return;
    setRefreshKey((prev) => prev + 1);
    setPollKey((k) => k + 1);
  });

  const trabajoYaCargado = useRef<string | null>(null);

  // Fetch job data
  const fetchJob = useCallback(async () => {
    if (!id) return;
    try {
      // Solo la primera carga de cada trabajo tapa la pantalla con el círculo; las recargas en vivo (alguien se postuló, se pagó…) actualizan sin parpadeo.
      const primeraCarga = trabajoYaCargado.current !== id;
      if (primeraCarga) setLoading(true);
      const response = await fetch(`/api/jobs/${id}`);
      const data = await response.json();
      if (data.success) {
        trabajoYaCargado.current = id;
        setJob(data.job);
        // Track job view (una vez por trabajo: las recargas en vivo no son una vista nueva)
        if (primeraCarga) {
          analytics.jobView(id, {
            category: data.job.category,
            price: data.job.price,
            location: data.job.location?.city || data.job.location?.province,
          });
        }
      } else {
        setError(
          data.message || t("jobs.couldNotLoad", "Could not load the job"),
        );
      }
    } catch (err) {
      setError(t("jobs.errorLoading", "Error loading the job"));
      console.error("Error fetching job:", err);
    } finally {
      setLoading(false);
    }
  }, [id, t]);

  useEffect(() => {
    fetchJob();
  }, [fetchJob, refreshKey]);

  // Refetch when navigating back from edit page
  useEffect(() => {
    // Check if we navigated back from edit page
    const currentPath = location.pathname;
    const wasOnEditPage = lastPathRef.current?.includes("/edit");
    const isNowOnDetailPage = currentPath === `/jobs/${id}`;

    if (wasOnEditPage && isNowOnDetailPage) {
      // Force a refetch
      setRefreshKey((prev) => prev + 1);
    }

    lastPathRef.current = currentPath;
  }, [location.pathname, id]);

  // Scroll to proposals section when navigating from chat "Ver todos los aplicantes"
  useEffect(() => {
    if ((location.state as any)?.scrollTo === 'proposals' && proposalsSectionRef.current) {
      setTimeout(() => {
        proposalsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 600);
    }
  }, [location.state, job]);

  // Fetch proposals if user is the job owner
  useEffect(() => {
    const fetchProposals = async () => {
      if (!job || !user || !token) return;

      // Check if user is the job owner
      const clientId =
        typeof job.client === "string"
          ? job.client
          : job.client?.id;
      const userId = user?.id;

      if (clientId !== userId) return;
      // Cargar propuestas si el trabajo está abierto o in_progress (para ver historial de postulaciones)
      if (job.status !== "open" && job.status !== "in_progress") return;

      setLoadingProposals(true);
      try {
        const response = await fetch(
          `/api/proposals/job/${job.id}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        );
        const data = await response.json();
        if (data.success) {
          setProposals(data.proposals || []);
        }
      } catch (err) {
        console.error("Error fetching proposals:", err);
      } finally {
        setLoadingProposals(false);
      }
    };

    fetchProposals();
  }, [job, user, token]);

  // Admin: fetch publication payment + proof details to show on the publication view
  useEffect(() => {
    const fetchAdminPayment = async () => {
      if (!id || !token || !isAdmin) return;
      try {
        const res = await fetch(`/api/admin/jobs/${id}/payment`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.success) setAdminPayment(data.data);
      } catch {
        /* silent: admin panel is best-effort */
      }
    };
    fetchAdminPayment();
  }, [id, token, isAdmin, refreshKey]);

  // Quien publicó el trabajo ve sus propios «Detalles del pago» (cuándo se aprobó el pago y el trabajo, y si fue automático o por un administrador).
  const idDeQuienPublico = (job as any)?.client?.id ?? (job as any)?.clientId ?? (typeof (job as any)?.client === "string" ? (job as any).client : undefined);
  const esQuienPublico = !!user?.id && !!idDeQuienPublico && String(idDeQuienPublico) === String(user.id);
  useEffect(() => {
    // También si quien publicó es del equipo: sin la clave de panel la vista de administración no responde y se quedaba sin ningún detalle.
    if (!id || !token || !esQuienPublico) return;
    let vivo = true;
    fetch(`/api/jobs/${id}/payment-details`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (vivo && d?.success) setDetallePago(d.data?.detalle ?? null); })
      .catch(() => { /* el panel es un extra: si falla, no se muestra */ });
    return () => { vivo = false; };
  }, [id, token, isAdmin, esQuienPublico, refreshKey, job?.status]);

  // Check if current user has already applied to this job
  useEffect(() => {
    const checkIfApplied = async () => {
      if (!job || !user || !token) return;

      // Only check for non-owners
      const clientId =
        typeof job.client === "string"
          ? job.client
          : job.client?.id;
      const userId = user?.id;
      if (clientId === userId) return;

      setCheckingApplication(true);
      try {
        const response = await fetch(
          `/api/proposals/check/${job.id}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        );
        const data = await response.json();
        if (data.success) {
          setHasApplied(data.hasApplied || false);
          setMyProposalId(data.proposalId || null);
          setMyProposalStatus(data.proposalStatus || null);
          setFueInvitada(Boolean(data.invitada));
        }
      } catch (err) {
        console.error("Error checking application status:", err);
      } finally {
        setCheckingApplication(false);
      }
    };

    checkIfApplied();
  }, [job, user, token]);

  // Fetch all contracts for team jobs - extracted as callback for reuse
  const fetchAllContracts = useCallback(async () => {
    if (!job || !token) return;
    // Jobs without contracts yet. «open» NO va acá: un equipo sigue abierto mientras se eligen los demás lugares y
    // ya tiene contratos; saltear la consulta dejaba «Equipo completo» con «Lugar 1 · libre» y «Lugar 2 · libre»
    // (informe UX 2026-12-05, hallazgo 15). Lo que decide es si hay trabajadores elegidos (abajo).
    const jobStatusWithoutContract = [
      "draft",
      "pending_payment",
      "pending_approval",
    ];
    if (jobStatusWithoutContract.includes(job.status)) return;
    // Only fetch for team jobs that have selected workers
    if (!job.maxWorkers || job.maxWorkers <= 1) return;
    // Only fetch if there are selected workers (contracts exist)
    if (!job.selectedWorkers || job.selectedWorkers.length === 0) return;

    setCargaDelEquipo((c) => (c === "listo" ? c : "cargando"));
    try {
      const response = await fetch(
        `/api/contracts/all-by-job/${job.id}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );
      const data = await response.json();
      if (data.success) {
        setAllContractsData({
          contracts: data.contracts,
          totalContracts: data.totalContracts,
          allClientConfirmed: data.allClientConfirmed,
          allDoerConfirmed: data.allDoerConfirmed,
          allCompleted: data.allCompleted,
        });
        setCargaDelEquipo("listo");
      } else {
        setCargaDelEquipo((c) => (c === "listo" ? c : "error"));
      }
    } catch (err) {
      console.error("Error fetching all contracts:", err);
      setCargaDelEquipo((c) => (c === "listo" ? c : "error"));
    }
  }, [job, token]);

  // Fetch contract data for selected worker OR client (to show pairing code and confirmation)
  useEffect(() => {
    const fetchContractData = async () => {
      if (!job || !user || !token) return;
      const jobDoerId =
        job.doerId || (typeof job.doer === "object" ? job.doer?.id : job.doer);
      const jobClientId =
        typeof job.client === "object"
          ? job.client?.id
          : job.client;
      const userId = user?.id;

      // Additional check: Jobs in certain statuses don't have contracts yet
      const jobStatusWithoutContract = [
        "draft",
        "pending_payment",
        "pending_approval",
        "paused",
        "cancelled",
      ];
      if (jobStatusWithoutContract.includes(job.status)) {
        return; // No contract exists yet for this job
      }

      // Fetch if current user is either the selected worker OR the client
      // Also try to fetch for 'open' and 'in_progress' jobs - the backend will return 404 if no contract exists
      const isDoer = jobDoerId && jobDoerId === userId;
      const isClient = jobClientId && jobClientId === userId;
      const isSelectedWorker = job.selectedWorkers?.includes(userId as string);

      // Always try to fetch for client or if user might be a worker (let backend decide)
      if (!isDoer && !isClient && !isSelectedWorker) {
        // Even if not in selectedWorkers, try to fetch - user might have a contract from a proposal
        // that wasn't reflected in selectedWorkers (data sync issue)
        if (job.status !== "open" && job.status !== "in_progress") {
          return;
        }
      }

      setCargaDelContrato((c) => (c === "listo" ? c : "cargando"));
      try {
        // Fetch contract by job ID
        const response = await fetch(
          `/api/contracts/by-job/${job.id}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        );
        const data = await response.json();
        setContratoInexistente(response.status === 404);
        // 404 es una respuesta («no hay contrato tuyo»), no un fallo.
        setCargaDelContrato(response.ok || response.status === 404 ? "listo" : "error");
        if (data.success && data.contract) {
          setLiquidacion(data.liquidacion ?? null);
          setContractData({
            id: data.contract.id,
            pairingCode: data.contract.pairingCode,
            pairingExpiry: data.contract.pairingExpiry,
            doerId: data.contract.doerId,
            clientId: data.contract.clientId,
            status: data.contract.status,
            clientConfirmed: data.contract.clientConfirmed,
            doerConfirmed: data.contract.doerConfirmed,
            price: data.contract.price,
            commission: data.contract.commission,
            totalPrice: data.contract.totalPrice,
            problemaAbierto: data.problemaAbierto ?? null,
            disputeId: data.contract.disputeId ?? null,
          });
        }
      } catch (err) {
        console.error("Error fetching contract data:", err);
        setCargaDelContrato((c) => (c === "listo" ? c : "error"));
      }
    };

    fetchContractData();
    fetchAllContracts();
  }, [job, user, token, fetchAllContracts, pollKey]);

  // Mientras el trabajo está en marcha y la pestaña está a la vista, se vuelven a pedir los contratos cada 20 s: así la confirmación del otro
  // aparece sin recargar aunque no llegue el aviso en vivo.
  useEffect(() => {
    if (!job || !["open", "in_progress"].includes(job.status)) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") setPollKey((k) => k + 1);
    }, 20_000);
    return () => window.clearInterval(id);
  }, [job?.status]);

  const handleCopyPairingCode = () => {
    if (contractData?.pairingCode) {
      navigator.clipboard.writeText(contractData.pairingCode);
      setCopiedPairingCode(true);
      setTimeout(() => setCopiedPairingCode(false), 3000);
    }
  };


  const handleCopyJobCode = () => {
    if (job?.id) {
      const code = codigoDelTrabajo(job.id);
      navigator.clipboard.writeText(code);
      setCopiedJobCode(true);
      setTimeout(() => setCopiedJobCode(false), 3000);
    }
  };

  // Handle confirming work completion
  const handleConfirmWork = async () => {
    if (!contractData?.id || !token) return;

    setConfirmingWork(true);
    try {
      const response = await fetch(
        `/api/contracts/${contractData.id}/confirm`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
        },
      );
      const data = await response.json();
      if (data.success) {
        // Update local contract data
        setContractData((prev) =>
          prev
            ? {
                ...prev,
                clientConfirmed:
                  data.contract?.clientConfirmed ?? prev.clientConfirmed,
                doerConfirmed:
                  data.contract?.doerConfirmed ?? prev.doerConfirmed,
                status: data.contract?.status ?? prev.status,
              }
            : null,
        );
        // Se vuelven a pedir los contratos SIEMPRE (no solo en equipos): las demás tarjetas del contrato (la de «Estado del contrato», «Seguimiento»)
        // se actualizan con esa señal y no se quedan en «Esperando confirmación» con esta ya en «Completado».
        fetchAllContracts();
        setPollKey((k) => k + 1);
        // Show success modal instead of navigating
        setShowConfirmationSuccessModal(true);
        // Contrato completado → queda pendiente la puntuación post-trabajo
        if (data.contract?.status === "completed") {
          setPostWorkPending(true);
        }
      } else {
        setErrorMessage(
          data.message || t("jobs.errorConfirming", "Error confirming the job"),
        );
        setShowErrorModal(true);
      }
    } catch (err) {
      console.error("Error confirming work:", err);
      setErrorMessage(t("jobs.errorConfirming", "Error confirming the job"));
      setShowErrorModal(true);
    } finally {
      setConfirmingWork(false);
    }
  };

  // Trabajo de varios trabajadores: quien contrató confirma el trabajo de CADA uno desde «Trabajadores del proyecto» (cada trabajador tiene su contrato).
  const [confirmandoContratoId, setConfirmandoContratoId] = useState<string | null>(null);
  // Qué dice el aviso de «confirmado»: de QUIÉN es el trabajo que se confirmó (pedido del dueño, 2026-11-22: «debe indicarse que se confirmó el trabajo realizado por el trabajador en cuestión»).
  // Chat personal con una persona (sin relación con el trabajo): «Chatear con Ana» y «Enviar mensaje» al cliente cuando el trabajo ya no está abierto.
  const [chateandoCon, setChateandoCon] = useState<string | null>(null);
  const abrirChatDirecto = async (personaId: string) => {
    if (!token || !personaId || chateandoCon) return;
    setChateandoCon(personaId);
    try {
      const respuesta = await fetch("/api/chat/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ participantId: personaId }),
      });
      const datos = await respuesta.json().catch(() => ({}));
      if (datos?.success && datos.data?.id) navigate(`/messages/${datos.data.id}`);
      else {
        setErrorMessage(datos?.message || t("chat.couldNotStart", "No se pudo abrir el chat"));
        setShowErrorModal(true);
      }
    } catch {
      setErrorMessage(t("chat.errorStarting", "No se pudo abrir el chat"));
      setShowErrorModal(true);
    } finally {
      setChateandoCon(null);
    }
  };
  const [textoDeConfirmacion, setTextoDeConfirmacion] = useState<{ titulo?: string; detalle?: string }>({});
  const textoDeConfirmar = (nombre: string, completado: boolean, comoCliente: boolean) => {
    if (!comoCliente) {
      return {
        titulo: "Avisaste que terminaste el trabajo",
        detalle: completado ? "El cliente ya lo había aceptado: el contrato quedó terminado y tu cobro sigue su camino." : "Cuando el cliente lo acepte, el contrato se termina y tu cobro sigue su camino.",
      };
    }
    const quien = nombre || "este trabajador";
    return {
      titulo: `Confirmaste el trabajo de ${quien}`,
      detalle: completado ? `Con tu confirmación el contrato de ${quien} quedó terminado y su pago sigue su camino.` : `Ya figura como aceptado el trabajo de ${quien}. Cuando ${quien} avise que terminó, el contrato se termina.`,
    };
  };
  // «Confirmar que todo el trabajo terminó» (pedido del dueño, 2026-11-21): confirma, uno por uno, los contratos en marcha que quien contrató todavía no confirmó.
  // Qué contrato se ve en el «Seguimiento del contrato» (con varios trabajadores); `?contrato=` lo deja elegido al venir de un enlace al contrato. Los hooks van acá, antes de los `return` tempranos.
  const [parametrosDeLaDireccion] = useSearchParams();
  const [contratoElegido, setContratoElegido] = useState<string | null>(parametrosDeLaDireccion.get("contrato"));
  // Con la tarjeta del trabajador ya abierta, tocarla otra vez la cierra (y viceversa): el contrato se pliega sin perder a quién se eligió.
  const [contratoPlegado, setContratoPlegado] = useState(false);
  const [confirmarTodosAbierto, setConfirmarTodosAbierto] = useState(false);
  const [confirmandoTodos, setConfirmandoTodos] = useState(false);
  const handleConfirmarTodos = async () => {
    if (!token || confirmandoTodos) return;
    const pendientes = (allContractsData?.contracts || []).filter((c) => ["in_progress", "awaiting_confirmation"].includes(String(c.status)) && !c.clientConfirmed);
    setConfirmandoTodos(true);
    let fallo: string | null = null;
    try {
      for (const c of pendientes) {
        const response = await fetch(`/api/contracts/${c.id}/confirm`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` } });
        const data = await response.json().catch(() => ({}));
        if (!data.success) { fallo = `${c.doerName || "Un trabajador"}: ${data.message || "no se pudo confirmar"}`; break; }
        if (data.contract?.status === "completed") setPostWorkPending(true);
      }
    } catch {
      fallo = t("jobs.errorConfirming", "Error confirming the job");
    } finally {
      setConfirmandoTodos(false);
      setConfirmarTodosAbierto(false);
      fetchAllContracts();
      setPollKey((k) => k + 1);
    }
    if (fallo) { setErrorMessage(fallo); setShowErrorModal(true); } else {
      const nombres = pendientes.map((c) => c.doerName).filter(Boolean);
      setTextoDeConfirmacion({
        titulo: pendientes.length > 1 ? `Confirmaste el trabajo de ${pendientes.length} trabajadores` : `Confirmaste el trabajo de ${nombres[0] || "este trabajador"}`,
        detalle: nombres.length > 1 ? `Trabajo confirmado: ${nombres.join(", ")}.` : "Su pago sigue su camino.",
      });
      setShowConfirmationSuccessModal(true);
    }
  };

  const handleConfirmarContratoDe = async (contratoId: string, nombre?: string) => {
    if (!token || confirmandoContratoId) return;
    setConfirmandoContratoId(contratoId);
    try {
      const response = await fetch(`/api/contracts/${contratoId}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (data.success) {
        fetchAllContracts();
        setPollKey((k) => k + 1);
        if (data.contract?.status === "completed") setPostWorkPending(true);
        setTextoDeConfirmacion(textoDeConfirmar(nombre || "", data.contract?.status === "completed", true));
        setShowConfirmationSuccessModal(true);
      } else {
        setErrorMessage(data.message || t("jobs.errorConfirming", "Error confirming the job"));
        setShowErrorModal(true);
        fetchAllContracts();
      }
    } catch (err) {
      console.error("Error confirming contract:", err);
      setErrorMessage(t("jobs.errorConfirming", "Error confirming the job"));
      setShowErrorModal(true);
    } finally {
      setConfirmandoContratoId(null);
    }
  };

  // Handle opening chat with worker/client from contract
  const handleOpenChat = async (contratoDelChat?: unknown) => {
    const idDelContrato = typeof contratoDelChat === "string" ? contratoDelChat : contractData?.id;
    if (!idDelContrato || !token || loadingChat) return;

    setLoadingChat(true);
    try {
      const response = await fetch(
        `/api/chat/contract/${idDelContrato}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );
      const data = await response.json();
      if (data.success && data.data?.id) {
        navigate(`/messages/${data.data.id}`);
      } else {
        setErrorMessage(t("chat.couldNotOpen", "Could not open chat"));
        setShowErrorModal(true);
      }
    } catch (err) {
      console.error("Error opening chat:", err);
      setErrorMessage(
        t("chat.errorOpening", "Error opening chat. Please try again."),
      );
      setShowErrorModal(true);
    } finally {
      setLoadingChat(false);
    }
  };

  const handleApply = () => {
    if (!user) {
      navigate("/login", { state: { from: `/jobs/${id}` } });
      return;
    }

    navigate(`/jobs/${id}/apply`);
  };

  // Withdraw an application straight from the job view (previously only possible from chat)
  const handleWithdrawApplication = async () => {
    if (!myProposalId || withdrawing) return;
    setWithdrawing(true);
    try {
      const res = await fetch(`/api/proposals/${myProposalId}/withdraw`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (data.success) {
        setHasApplied(false);
        setMyProposalId(null);
        setMyProposalStatus(null);
      } else {
        setError(data.message || t("jobs.errorWithdrawing", "No se pudo cancelar la postulación"));
      }
    } catch (err: any) {
      setError(t("jobs.errorWithdrawing", "No se pudo cancelar la postulación"));
    } finally {
      setWithdrawing(false);
      setConfirmWithdrawOpen(false);
    }
  };

  const handleSendMessage = async () => {
    if (!user || !job) {
      navigate("/login", { state: { from: `/jobs/${id}` } });
      return;
    }

    // Con el trabajo ya en marcha, terminado o cancelado no hay nada que negociar (y el servidor decía «ya no está disponible para aplicar»): es un chat personal con quien publicó.
    if (job.status !== "open") {
      const destino = String((job as any).clientId ?? clientInfo?.id ?? "");
      if (destino) {
        setSendingMessage(true);
        try {
          await abrirChatDirecto(destino);
        } finally {
          setSendingMessage(false);
        }
        return;
      }
    }

    setSendingMessage(true);
    setError(null);

    try {
      // Create or find conversation
      const response = await fetch("/api/proposals/start-negotiation", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          jobId: job.id,
        }),
      });

      const data = await response.json();

      if (data.success) {
        // Navigate to chat without job context (normal chat)
        navigate(`/messages/${data.conversationId}`);
      } else {
        setError(
          data.message ||
            t("chat.couldNotStart", "Could not start conversation"),
        );
      }
    } catch (err: any) {
      setError(
        err.message || t("chat.errorStarting", "Error starting conversation"),
      );
    } finally {
      setSendingMessage(false);
    }
  };

  // Send message to a specific proposal's freelancer
  const handleMessageProposal = async (proposal: any) => {
    if (!user || !job || !token) {
      navigate("/login", { state: { from: `/jobs/${id}` } });
      return;
    }

    const freelancerId = proposal.freelancer?.id || proposal.freelancerId;
    if (!freelancerId) {
      setError(
        t(
          "jobs.couldNotIdentifyFreelancer",
          "Could not identify the freelancer",
        ),
      );
      return;
    }

    setMessagingProposal(proposal.id);
    setError(null);

    try {
      // Create or find conversation with the freelancer, linked to this job
      const response = await fetch("/api/chat/conversations/find-or-create", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          participantId: freelancerId,
          jobId: job.id,
          proposalId: proposal.id,
        }),
      });

      const data = await response.json();

      if (data.success) {
        // Navigate to chat with job context
        navigate(`/messages/${data.conversation.id}`);
      } else {
        setError(
          data.message ||
            t("chat.couldNotStart", "Could not start conversation"),
        );
      }
    } catch (err: any) {
      setError(
        err.message || t("chat.errorStarting", "Error starting conversation"),
      );
    } finally {
      setMessagingProposal(null);
    }
  };

  /** Empezar con los trabajadores ya confirmados: se cierran las vacantes que faltan. */
  const handleEmpezarConLosElegidos = async () => {
    if (!job || !token) return;
    setEmpezando(true);
    try {
      const r = await fetch(`/api/jobs/${job.id}/start-with-current`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      const d = await r.json();
      setConfirmarEmpezar(false);
      if (d.success) {
        notify(d.message, "success");
        setRefreshKey((k) => k + 1);
      } else {
        setError(d.message || "No se pudo empezar el trabajo");
      }
    } catch {
      setError("No se pudo empezar el trabajo");
    } finally {
      setEmpezando(false);
    }
  };

  const handlePauseJob = async () => {
    if (!job || !token) return;

    setActionLoading(true);
    setError(null);

    try {
      const response = await fetch(`/api/jobs/${job.id}/pause`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        credentials: "include",
      });

      const data = await response.json();

      if (data.success) {
        // Refresh job data
        const jobResponse = await fetch(`/api/jobs/${id}`);
        const jobData = await jobResponse.json();
        if (jobData.success) {
          setJob(jobData.job);
        }
      } else if (data.requiresWorkerApproval) {
        setShowPauseApprovalModal(true);
      } else {
        setError(
          data.message || t("jobs.errorPausing", "Error pausing the listing"),
        );
      }
    } catch (err: any) {
      setError(
        err.message || t("jobs.errorPausing", "Error pausing the listing"),
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleRequestPauseApproval = async () => {
    if (!job || !token) return;
    setRequestingPauseApproval(true);
    try {
      const response = await fetch(`/api/jobs/${job.id}/request-pause-approval`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      setShowPauseApprovalModal(false);
      if (data.success) {
        setError(null);
        notify(t("jobs.pauseApprovalSent", "Se envió la solicitud de pausa al trabajador. Esperá su respuesta."), 'success');
      } else {
        setError(data.message || "Error al enviar solicitud");
      }
    } catch {
      setError("Error al enviar solicitud de pausa");
    } finally {
      setRequestingPauseApproval(false);
    }
  };

  const handleResumeJob = async () => {
    if (!job || !token) return;

    setActionLoading(true);
    setError(null);

    try {
      const response = await fetch(`/api/jobs/${job.id}/resume`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        credentials: "include",
      });

      const data = await response.json();

      if (data.success) {
        if (data.requiresApproval) notify(data.message, "success");
        // Refresh job data
        const jobResponse = await fetch(`/api/jobs/${id}`);
        const jobData = await jobResponse.json();
        if (jobData.success) {
          setJob(jobData.job);
        }
      } else {
        setError(
          data.message || t("jobs.errorResuming", "Error resuming the listing"),
        );
      }
    } catch (err: any) {
      setError(
        err.message || t("jobs.errorResuming", "Error resuming the listing"),
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelJob = async (salida: "saldo" | "devolucion" = "saldo") => {
    if (!job || !token) return;

    setActionLoading(true);
    setError(null);

    try {
      const response = await fetch(`/api/jobs/${job.id}/cancel`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        credentials: "include",
        body: JSON.stringify({
          reason: cancellationReason.trim() || null,
          // Por dónde eligió el cliente que vuelva su plata.
          salida,
        }),
      });

      const data = await response.json();

      if (data.success) {
        setShowCancelModal(false);
        setCancellationReason("");
        /**
         * El servidor puede haber cancelado pero no haber podido mover la
         * plata (la devolución de Mercado Pago falló, por ejemplo). Eso vuelve
         * en `problemas`: se muestra y NO se navega, porque irse al dashboard
         * dejaría al cliente esperando un dinero que nadie le va a mandar solo.
         */
        if ((Array.isArray(data.avisos) && data.avisos.length > 0) || data.plataMovida === false || data.pendienteHasta) {
          setResultadoCancelacion({
            titulo: job.title,
            salida: data.salida,
            plataMovida: data.plataMovida,
            devueltoPorMp: data.devueltoPorMp,
            pendienteHasta: data.pendienteHasta,
            refund: data.refund,
            avisos: Array.isArray(data.avisos) ? data.avisos : [],
          });
          return;
        }
        // Sin problemas: de vuelta a donde estaba (por ejemplo «Mis trabajos»). El detalle de la liquidación le llega
        // igual como notificación, así que no hace falta frenarlo con un modal.
        navigate(rutaAnterior("/my-jobs", (r) => r.startsWith(`/jobs/${job.id}`)), { replace: true });
      } else {
        setError(
          data.message ||
            t("jobs.errorCancelling", "Error cancelling the listing"),
        );
        setShowCancelModal(false);
      }
    } catch (err: any) {
      setError(
        err.message ||
          t("jobs.errorCancelling", "Error cancelling the listing"),
      );
      setShowCancelModal(false);
    } finally {
      setActionLoading(false);
    }
  };

  const handleEditJob = () => {
    if (!job) return;
    // Navigate to edit page
    navigate(`/jobs/${job.id}/edit`);
  };

  const handleDeleteJob = async () => {
    if (!job || !token) return;

    setDeleting(true);
    setError(null);

    try {
      const response = await fetch(`/api/jobs/${job.id}`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        credentials: "include",
      });

      const data = await response.json();

      if (data.success) {
        setShowDeleteModal(false);
        // De vuelta a donde estaba (por ejemplo «Mis trabajos»), no al tablero.
        navigate(rutaAnterior("/my-jobs", (r) => r.startsWith(`/jobs/${job.id}`)), { replace: true });
      } else {
        setError(
          data.message || t("jobs.errorDeleting", "Error deleting the job"),
        );
        setShowDeleteModal(false);
      }
    } catch (err: any) {
      setError(
        err.message || t("jobs.errorDeleting", "Error deleting the job"),
      );
      setShowDeleteModal(false);
    } finally {
      setDeleting(false);
    }
  };

  const handleChangeBudget = async () => {
    if (!job || !token) return;

    // Parsear el número en formato argentino
    const parsedBudget = parseArgentineNumber(newBudget);

    // Validaciones
    if (!newBudget || parsedBudget <= 0) {
      setError(t("jobs.budgetMustBePositive", "Budget must be greater than 0"));
      return;
    }

    if (!budgetReason || budgetReason.trim().length < 10) {
      setError(
        t("jobs.reasonMinLength", "Reason must be at least 10 characters"),
      );
      return;
    }

    setChangingBudget(true);
    setError(null);

    try {
      const response = await fetch(`/api/jobs/${job.id}/budget`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        credentials: "include",
        body: JSON.stringify({
          newPrice: parsedBudget,
          reason: budgetReason.trim(),
          // El modal ya le mostró lo que va a pasar y tocó «Aceptar».
          aceptaEfectos: true,
        }),
      });

      const data = await response.json();

      // Si requiere pago (status 402), mostrar modal de confirmación
      if (response.status === 402 && data.requiresPayment) {
        const { amountRequired, breakdown } = data;

        // Mostrar modal con detalles del pago requerido
        setPaymentBreakdown({
          message: data.message,
          oldPrice: breakdown.oldPrice,
          newPrice: breakdown.newPrice,
          priceDifference: breakdown.priceDifference,
          commission: breakdown.commission,
          commissionRate: breakdown.commissionRate,
          total: breakdown.total,
          amountRequired,
        });
        setShowPaymentConfirmModal(true);
        setShowBudgetModal(false);
        return;
      }

      // Si el trabajo tiene contrato en progreso, mostrar modal de redirección
      if (
        response.status === 400 &&
        data.redirectTo &&
        data.redirectTo.includes("contracts")
      ) {
        setContractRedirectMessage(data.message);
        setContractRedirectUrl(data.redirectTo);
        setShowContractRedirectModal(true);
        setShowBudgetModal(false);
        return;
      }

      if (data.success) {
        setShowBudgetModal(false);
        setNewBudget("");
        setBudgetReason("");
        if (data.message) aviso.success(data.esperandoRespuesta ? "Pedido enviado" : "Presupuesto", data.message);
        setVersionDelCambio((n) => n + 1);
        // Refresh job + proposals so price change is reflected everywhere
        const [jobResponse, proposalsResponse] = await Promise.all([
          fetch(`/api/jobs/${id}`),
          token ? fetch(`/api/proposals/job/${id}`, { headers: { Authorization: `Bearer ${token}` } }) : Promise.resolve(null),
        ]);
        const jobData = await jobResponse.json();
        if (jobData.success) {
          setJob(jobData.job);
        }
        if (proposalsResponse) {
          const proposalsData = await proposalsResponse.json();
          if (proposalsData.success) setProposals(proposalsData.proposals || []);
        }
      } else {
        setError(
          data.message ||
            t("jobs.errorChangingBudget", "Error changing the budget"),
        );
      }
    } catch (err: any) {
      setError(
        err.message ||
          t("jobs.errorChangingBudget", "Error changing the budget"),
      );
    } finally {
      setChangingBudget(false);
    }
  };

  const handleSelectWorker = async (proposal: any) => {
    if (!job || !token) return;

    setSelectingWorker(proposal.id);
    setError(null);

    // Trae el trabajo y las postulaciones de nuevo (con sesión), para que la ficha muestre el estado real.
    const recargarYVerSiQuedoElegido = async (): Promise<boolean> => {
      try {
        const [jobResponse, proposalsResponse] = await Promise.all([
          fetch(`/api/jobs/${id}`),
          fetch(`/api/proposals/job/${id}`, { headers: { Authorization: `Bearer ${token}` } }),
        ]);
        const jobData = await jobResponse.json().catch(() => null);
        const proposalsData = await proposalsResponse.json().catch(() => null);
        if (jobData?.success) setJob(jobData.job);
        if (proposalsData?.success) setProposals(proposalsData.proposals || []);
        const elegidos: string[] = (jobData?.job?.selectedWorkers || []).map(String);
        return elegidos.includes(String(proposal.freelancerId ?? proposal.freelancer?.id ?? ""));
      } catch {
        return false;
      }
    };

    try {
      const response = await fetch(`/api/proposals/${proposal.id}/approve`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        credentials: "include",
      });

      const data = await response.json().catch(() => ({ success: false }));

      if (data.success) {
        setSaldoAFavor(Number(data.saldoAFavor) || 0);
        setSaldoAFavorDesde(data.saldoAFavorDesde || null);
        setShowSelectConfirmModal(false);
        setSelectedProposal(null);
        await recargarYVerSiQuedoElegido();
        setPollKey((k) => k + 1);
        aviso.success("Trabajador elegido", data.contractId ? "Se creó el contrato. Lo ves en esta ficha y en «Mis Contratos»." : "Quedó elegido.");
        return;
      }

      // La oferta supera lo pagado: no es un error, falta pagar la diferencia. Antes se mostraba como error y la ventana de
      // «Confirmar selección» quedaba abierta sin avanzar (QA de staging, 2026-12-21). Se lleva a la cotización con la ventana de pago abierta.
      if (response.status === 402 && data.requierePago) {
        setShowSelectConfirmModal(false);
        setSelectedProposal(null);
        navigate(`/proposals/${proposal.id}`, { state: { liquidacion: data.liquidacion } });
        return;
      }

      // Si falla, es un error (regla del dueño, 2026-12-09: «si falla no debería responder éxito»). Se muestra como aviso, sin
      // reemplazar la ficha por una pantalla de error, y la ficha se recarga para que muestre lo que de verdad quedó guardado.
      await recargarYVerSiQuedoElegido();
      aviso.error("No se pudo elegir", data.message || t("jobs.errorSelectingWorker", "Error selecting worker"));
    } catch (err: any) {
      await recargarYVerSiQuedoElegido();
      aviso.error("No se pudo elegir", err?.message || t("jobs.errorSelectingWorker", "Error selecting worker"));
    } finally {
      setSelectingWorker(null);
    }
  };

  const openSelectConfirmModal = (proposal: any) => {
    setSelectedProposal(proposal);
    setShowSelectConfirmModal(true);
  };

  // Calculate time until auto-selection
  const getTimeUntilAutoSelect = () => {
    if (!job?.startDate) return null;
    const startDate = new Date(job.startDate);
    const autoSelectDate = new Date(startDate.getTime() - 24 * 60 * 60 * 1000); // 24h before
    const now = new Date();
    const diff = autoSelectDate.getTime() - now.getTime();

    if (diff <= 0) return t("jobs.deadlinePassed", "Deadline has passed");

    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

    if (hours > 24) {
      const days = Math.floor(hours / 24);
      return t("jobs.daysRemaining", "{{count}} days remaining", {
        count: days,
      });
    }
    return t("jobs.timeRemaining", "{{hours}}h {{minutes}}m remaining", {
      hours,
      minutes,
    });
  };

  const horasHastaInicio = () => {
    if (!job?.startDate) return null;
    return (new Date(job.startDate).getTime() - Date.now()) / (1000 * 60 * 60);
  };

  /**
   * Se puede cancelar hasta que el trabajo empieza. Antes esta función devolvía
   * false a menos de 24 h del inicio y la pantalla escondía el botón, mientras
   * el servidor y los términos (9.3) permiten la cancelación tardía con la
   * mitad para el trabajador. La web decía "no podés", el resto de la app decía
   * "podés pero te cuesta". Ahora dice lo mismo que los términos.
   */
  const canCancelJob = () => {
    if (!job) return false;
    if (job.status === "pending_approval") return true;
    const h = horasHastaInicio();
    return h !== null && h > 0;
  };

  /** Menos de CANCELACION_CLIENTE_HORAS_ANTES: la cancelación es tardía. */
  const esCancelacionTardia = () => {
    if (!job || job.status === "pending_approval") return false;
    const h = horasHastaInicio();
    return h !== null && h > 0 && h <= POLITICAS.CANCELACION_CLIENTE_HORAS_ANTES;
  };

  // Check if pause is allowed (more than 24h before start)
  const canPauseJob = () => {
    if (!job?.startDate) return false;
    const startDate = new Date(job.startDate);
    const now = new Date();
    const hoursUntilStart =
      (startDate.getTime() - now.getTime()) / (1000 * 60 * 60);
    return hoursUntilStart > 24;
  };

  // Cuánto falta para que la cancelación pase a ser tardía (mitad al trabajador).
  const getTimeUntilCancelDeadline = () => {
    if (!job?.startDate) return null;
    const startDate = new Date(job.startDate);
    const cancelDeadline = new Date(
      startDate.getTime() - POLITICAS.CANCELACION_CLIENTE_HORAS_ANTES * 60 * 60 * 1000,
    );
    const now = new Date();
    const diff = cancelDeadline.getTime() - now.getTime();

    if (diff <= 0) return null;

    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

    if (hours > 24) {
      const days = Math.floor(hours / 24);
      return `${days} ${t("jobs.actions.daysToCancel", "days to cancel")}`;
    }
    return `${hours}h ${minutes}m ${t("jobs.actions.toCancel", "to cancel")}`;
  };

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="h-12 w-12 animate-spin text-sky-500" />
      </div>
    );
  }

  if (error || !job) {
    return (
      <div className="container mx-auto px-4 py-12">
        <div className="text-center">
          <p className="text-red-600 mb-4">
            {error || t("jobs.notFound", "Job not found")}
          </p>
          <Link to="/" className="text-sky-600 hover:text-sky-700 font-medium">
            {t("common.backToHome", "Back to home")}
          </Link>
        </div>
      </div>
    );
  }

  
  const clientInfo = getClientInfo(job.client);
  const clientId = clientInfo?.id;
  const userId = user?.id;
  const isOwnJob = user && clientId === userId;

  /**
   * El contrato de un trabajador para mostrar quién terminó, quién aceptó y si hay reclamo. Sale de la lista del equipo; si el trabajo tiene un solo contrato, del propio.
   * Solo lo ven las partes (el público no ve confirmaciones ni reclamos). Quien contrató ve el contrato de cada uno; cada trabajador, el suyo.
   */
  const contratoDeTrabajador = (workerId?: string | null) => {
    if (!workerId) return null;
    const delEquipo = allContractsData?.contracts?.find((c) => String(c.doerId) === String(workerId));
    if (delEquipo) return { id: delEquipo.id, doerId: delEquipo.doerId, terminoElTrabajador: !!delEquipo.doerConfirmed, acepto: !!delEquipo.clientConfirmed, disputeId: delEquipo.disputeId ?? null };
    if (contractData && String(contractData.doerId) === String(workerId)) return { id: contractData.id, doerId: contractData.doerId, terminoElTrabajador: !!contractData.doerConfirmed, acepto: !!contractData.clientConfirmed, disputeId: contractData.disputeId ?? null };
    return null;
  };
  const veLasConfirmaciones = () => Boolean(isOwnJob || isWorkerOnJob);

  /**
   * «Seguimiento del contrato»: el contrato vive dentro de la vista del trabajo (pedido del dueño, 2026-11-22). Con varios trabajadores, quien contrató elige de quién ve el seguimiento
   * (y puede confirmar el trabajo de cada uno); cada trabajador ve el suyo.
   */
  const contratosParaElSeguimiento: Array<{ id: string; nombre: string; doerConfirmed: boolean; clientConfirmed: boolean; status: string }> =
    allContractsData && allContractsData.totalContracts > 1
      ? allContractsData.contracts
          .filter((c) => isOwnJob || String(c.doerId) === String(userId))
          .map((c) => ({ id: c.id, nombre: c.doerName, doerConfirmed: !!c.doerConfirmed, clientConfirmed: !!c.clientConfirmed, status: c.status }))
      : contractData
        ? [{ id: contractData.id, nombre: "", doerConfirmed: !!contractData.doerConfirmed, clientConfirmed: !!contractData.clientConfirmed, status: String(contractData.status) }]
        : [];
  const contratoDelSeguimiento = contratosParaElSeguimiento.find((c) => c.id === contratoElegido) ?? contratosParaElSeguimiento[0] ?? null;
  /** «Confirmar que todo el trabajo terminó»: se ofrece donde se ve el equipo, mientras haya trabajadores en marcha que quien contrató todavía no confirmó. */
  const renderConfirmarTodo = () => {
    if (!allContractsData || !allContractsData.contracts.some((c) => ["in_progress", "awaiting_confirmation"].includes(String(c.status)) && !c.clientConfirmed)) return null;
    return (
          <div className="mt-3 rounded-lg border border-green-200 bg-green-50 p-3 dark:border-green-800 dark:bg-green-900/20" data-testid="confirmar-todo-el-trabajo">
            {!confirmarTodosAbierto ? (
              <button type="button" onClick={() => setConfirmarTodosAbierto(true)} className="inline-flex items-center gap-2 rounded-xl bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700" data-testid="confirmar-todo-el-trabajo-boton">
                <CheckCircle className="h-4 w-4" />
                Confirmar que todo el trabajo terminó
              </button>
            ) : (
              <div>
                <p className="text-sm text-green-900 dark:text-green-100">
                  Vas a confirmar el trabajo de <strong>todos</strong> los trabajadores que todavía no confirmaste ({allContractsData.contracts.filter((c) => ["in_progress", "awaiting_confirmation"].includes(String(c.status)) && !c.clientConfirmed).length}). Si alguno no terminó, confirmá solo a los que sí desde su tarjeta.
                </p>
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={handleConfirmarTodos} disabled={confirmandoTodos} className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-60" data-testid="confirmar-todo-el-trabajo-si">
                    {confirmandoTodos ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />}
                    Sí, confirmar todos
                  </button>
                  <button type="button" onClick={() => setConfirmarTodosAbierto(false)} disabled={confirmandoTodos} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-800 dark:border-slate-600 dark:bg-slate-700 dark:text-white">Todavía no</button>
                </div>
              </div>
            )}
          </div>
    );
  };
  const puedeAbrirElContrato = (doerId?: string | null) => Boolean(isOwnJob || (doerId && String(doerId) === String(userId)));
  const isDraft = job.status === "draft" || job.status === "pending_payment";
  // Un contrato que todavía no empezó (pendiente, listo o aceptado) no puede estar «terminado» aunque ya haya pasado la hora de fin: empieza solo a la
  // hora de inicio (server/services/cicloDelContrato.ts). Si no empezó es porque falta algo (el pago acreditado o resolver un pedido abierto), y eso
  // es lo que se le dice, no «¡Trabajo finalizado!» junto a «el contrato está pendiente».
  const contratoSinEmpezar = !!contractData && ["pending", "ready", "accepted"].includes(String(contractData.status));
  const trabajoYaTermino = sePuedeDarPorTerminado(job.endDate, contractData);
  // «Ya pasó» cuenta la espera de INICIO_AUTOMATICO_MINUTOS (10): durante esos minutos el contrato todavía no tiene por qué haber empezado, y no se le muestra a nadie
  // un cartel de que algo anda mal (`shared/contratos/inicioYFinDelContrato.ts`).
  const horaDeInicioPaso = !!job.startDate && yaSeDaPorIniciado(job.startDate);
  // Publicado, con los lugares cubiertos y el contrato todavía sin empezar.
  const cubiertoYPorEmpezar = job.status === "open" && contratoSinEmpezar && (job.selectedWorkers?.length ?? 0) >= (job.maxWorkers || 1);

  // Check if current user is a worker on this job
  const isWorkerOnJob =
    user &&
    userId &&
    (job.doerId === userId ||
      (job.selectedWorkers && job.selectedWorkers.includes(userId)) ||
      contractData?.doerId === userId);

  // Tiene a alguien anotado y no tiene contrato: no está «en progreso» ni se puede confirmar. Se dice tal cual, a las dos partes.
  const faltaElContrato = Boolean(
    contratoInexistente &&
      !contractData &&
      (isOwnJob || isWorkerOnJob) &&
      ["open", "in_progress"].includes(String(job.status)) &&
      (job.doerId || (job.selectedWorkers?.length ?? 0) > 0),
  );

  // Una sola sección para todo lo del contrato: quién terminó, quién aceptó, reclamos, confirmar el trabajo de cada uno y el contrato mismo (pedido del dueño, 2026-11-22: «Confirmaciones de finalización,
  // Trabajadores del proyecto y Seguimiento del contrato hacen lo mismo, dejar uno solo»). Si no se puede armar (equipo de DOAPP, contratos sin cargar) quedan las tarjetas de antes.
  const seguimientoUnico = Boolean((isOwnJob || isWorkerOnJob) && contratoDelSeguimiento);
  const hayVariosTrabajadores = Boolean(allContractsData && allContractsData.totalContracts > 1);
  const renderContratoEmbebido = () =>
    contratoDelSeguimiento ? (
      <ContractDetail
        key={contratoDelSeguimiento.id}
        embebido
        contratoId={contratoDelSeguimiento.id}
        // Lo que esta pantalla sabe del contrato: si cambia (confirmó otro botón, llegó una novedad, vino el sondeo), la tarjeta lo vuelve a pedir.
        firma={`${pollKey}|${refreshKey}|${job?.status ?? ""}|${contratoDelSeguimiento.status}|${contratoDelSeguimiento.doerConfirmed}|${contratoDelSeguimiento.clientConfirmed}`}
        // Y al revés: si la tarjeta ve algo distinto de lo que esta pantalla muestra, esta pantalla también se actualiza (una sola vez por diferencia).
        alVer={(visto) => {
          if (visto.id !== contratoDelSeguimiento.id) return;
          if (
            visto.status === contratoDelSeguimiento.status &&
            visto.doerConfirmed === contratoDelSeguimiento.doerConfirmed &&
            visto.clientConfirmed === contratoDelSeguimiento.clientConfirmed
          ) {
            diferenciaYaPedida.current = "";
            return;
          }
          const diferencia = `${visto.id}|${visto.status}|${visto.doerConfirmed}|${visto.clientConfirmed}`;
          if (diferenciaYaPedida.current === diferencia) return;
          diferenciaYaPedida.current = diferencia;
          fetchAllContracts();
          setPollKey((k) => k + 1);
        }}
        alConfirmar={({ completado }) => {
          setTextoDeConfirmacion(textoDeConfirmar(contratoDelSeguimiento.nombre, completado, Boolean(isOwnJob)));
          setShowConfirmationSuccessModal(true);
          if (completado) setPostWorkPending(true);
          fetchAllContracts();
          setPollKey((k) => k + 1);
        }}
      />
    ) : null;
  const etiquetaDelContrato = (estado: string, confirmaciones?: { clientConfirmed?: boolean; doerConfirmed?: boolean }) =>
    // Con las dos confirmaciones el contrato está terminado: no se dice «esperando confirmación» de lo que ya se confirmó.
    confirmaciones?.clientConfirmed && confirmaciones?.doerConfirmed && ["in_progress", "awaiting_confirmation"].includes(estado)
      ? "Contrato terminado"
      : ({ completed: "Contrato terminado", in_progress: "En marcha", awaiting_confirmation: "Esperando confirmación", cancelled: "Cancelado", accepted: "Aceptado", pending: "Pendiente", ready: "Listo" } as Record<string, string>)[estado] || estado;

  return (
    <>
      <Helmet>
        <title>{job.title} - DoApp</title>
        <meta name="description" content={job.summary} />
      </Helmet>
      <div className="container mx-auto px-4 py-8">
        <AvisoSaldoAFavor monto={saldoAFavor} pendienteHasta={saldoAFavorDesde} className="mb-4" />
        {/* Back Button - Only visible on mobile */}
        <div className="mb-6 md:hidden">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-gray-900"
          >
            <ArrowLeft className="h-4 w-4" />
            {t("jobs.backToJobs", "Back to jobs")}
          </Link>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          {/* Main Content */}
          <div className="space-y-6 lg:col-span-2">
            {/* Arriba de todo: si hay un cambio de presupuesto en curso, quien publicó y quien fue elegido lo ven y lo resuelven acá. */}
            {user && (
              <CambioDePresupuestoEnCurso
                jobId={String(job.id)}
                version={versionDelCambio}
                alCambiar={() => {
                  void fetch(`/api/jobs/${id}`).then((r) => r.json()).then((d) => d?.success && setJob(d.job)).catch(() => undefined);
                  fetchAllContracts();
                  setPollKey((k) => k + 1);
                }}
              />
            )}
            {/* Header Card */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-6 shadow-sm">
              <div className="mb-4 flex items-start justify-between">
                <div className="flex-1">
                  <h1 className="mb-2 text-2xl font-bold text-slate-900 dark:text-white sm:text-3xl">
                    {job.title}
                  </h1>
                  <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600 dark:text-slate-300">
                    {/* Job Code - Prominent */}
                    <button
                      onClick={handleCopyJobCode}
                      className="inline-flex items-center gap-2 rounded-lg bg-sky-100 dark:bg-sky-900/40 px-3 py-1.5 text-sm font-mono font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-200 dark:hover:bg-sky-900/60 transition-colors border border-sky-200 dark:border-sky-700"
                      title={t("jobs.copyJobCode", "Copy job code")}
                    >
                      <Key className="h-4 w-4" />#
                      {codigoDelTrabajo(job.id)}
                      {copiedJobCode ? (
                        <Check className="h-4 w-4 text-green-500" />
                      ) : (
                        <Copy className="h-4 w-4 opacity-60" />
                      )}
                    </button>
                    {/* En qué está de punta a punta (solo para quien publicó el trabajo): el mismo estado que ve el equipo. */}
                    <SituacionDeLaOperacion situacion={(job as any).situacion} />
                    {/* Quien publicó pagó por transferencia o Binance y todavía falta el comprobante (o el equipo le escribió): botón para subirlo */}
                    {(job as any).payment?.requiresProof && (
                      <Link
                        to={`/payments/${(job as any).payment.id}/comprobante`}
                        data-testid="subir-comprobante-de-la-publicacion"
                        className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-200 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-200"
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        {(job as any).payment.proofSubmitted ? "Cambiar el comprobante" : "Subir el comprobante de pago"}
                      </Link>
                    )}
                    {/* Status Badge - Visible para todos */}
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${
                        job.status === "completed"
                          ? "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300 border border-green-200 dark:border-green-700"
                          : job.status === "in_progress"
                            ? "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 border border-blue-200 dark:border-blue-700"
                            : job.status === "open"
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700"
                              : job.status === "pending_approval"
                                ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-200 dark:border-amber-700"
                                : job.status === "pending_payment"
                                  ? "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300 border border-orange-200 dark:border-orange-700"
                                  : job.status === "paused"
                                    ? "bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-600"
                                    : job.status === "cancelled"
                                      ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 border border-red-200 dark:border-red-700"
                                      : "bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-600"
                      }`}
                    >
                      {job.status === "completed" && (
                        <CheckCircle className="h-3.5 w-3.5" />
                      )}
                      {job.status === "in_progress" && (
                        <Clock className="h-3.5 w-3.5" />
                      )}
                      {job.status === "open" && (
                        <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                      )}
                      {job.status === "pending_approval" && (
                        <Clock className="h-3.5 w-3.5" />
                      )}
                      {job.status === "pending_payment" && (
                        <DollarSign className="h-3.5 w-3.5" />
                      )}
                      {job.status === "paused" && (
                        <Pause className="h-3.5 w-3.5" />
                      )}
                      {job.status === "cancelled" && (
                        <XCircle className="h-3.5 w-3.5" />
                      )}
                      {faltaElContrato
                        ? AVISO_DE_CONTRATO_FALTANTE.corto
                        : job.status === "completed"
                        ? t("status.completed", "Completed")
                        : job.status === "in_progress"
                          ? contratoSinEmpezar
                            ? t("status.notStarted", "Not started yet")
                            : contractData?.status === "awaiting_confirmation"
                              ? t("status.awaitingConfirmation", "Awaiting confirmation")
                              : t("status.inProgress", "In Progress")
                          : job.status === "open"
                            ? cubiertoYPorEmpezar
                              ? t("status.toStart", "Por empezar")
                              : t("status.open", "Open")
                            : job.status === "pending_approval"
                              ? t("status.pending", "Pending")
                              : job.status === "pending_payment"
                                ? t("status.pendingPayment", "Payment Pending")
                                : job.status === "paused"
                                  ? rotuloDeEstadoDePublicacion(job as any, i18n.language)
                                  : job.status === "cancelled"
                                    ? t("status.cancelled", "Cancelled")
                                    : job.status === "draft"
                                      ? t("status.draft", "Draft")
                                      : rotuloDelEstadoDelTrabajo(job)}
                    </span>
                    <div className="flex items-center gap-1">
                      <MapPin className="h-4 w-4" />
                      <span>
                        {[
                          job.addressStreet,
                          job.neighborhood,
                          job.postalCode ? `CP ${job.postalCode}` : null,
                          job.location,
                          "Argentina",
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-700 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                      <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                      {mostrarRating(clientInfo?.rating, clientInfo?.reviewsCount).texto}
                    </span>
                  </div>
                </div>
                <div className="rounded-full bg-gradient-to-r from-sky-500 to-sky-600 px-4 py-2 text-xl font-bold text-white shadow-lg shadow-sky-500/30" data-testid="precio-del-trabajo">
                  {precioParaMostrar(job as any)}
                </div>
              </div>

              {/* Un trabajo con cotización: las cotizaciones ligadas y el precio acordado (visibles solo para el cliente y para quien cotizó). */}
              {user && job?.id && <CotizacionesDelTrabajo jobId={String(job.id)} />}

              <div className="my-4 h-px bg-slate-200 dark:bg-slate-700"></div>

              {/* Time Info */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-100 dark:bg-sky-900/30 text-sky-600">
                    <Calendar className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {t("jobs.startDate", "Start date")}
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
                      {new Date(job.startDate).toLocaleDateString("es-AR")}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-100 dark:bg-sky-900/30 text-sky-600">
                    <Clock className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {t("jobs.startTime", "Start time")}
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
                      {new Date(job.startDate).toLocaleTimeString("es-AR", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                </div>
                {job?.endDateFlexible ? (
                  <div className="col-span-2 flex items-center gap-3 rounded-xl border border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-100 dark:bg-amber-900/30 text-amber-600">
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
                        {t("jobs.endDate", "End date")}
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-amber-700 dark:text-amber-300">
                        {t("jobs.toBeDecided", "To be decided")}
                      </p>
                      <p className="text-xs text-amber-600 dark:text-amber-400">
                        {t(
                          "jobs.clientHasNotSetEndDate",
                          "The client has not yet set the end date",
                        )}
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-100 dark:bg-sky-900/30 text-sky-600">
                        <Calendar className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          {t("jobs.endDate", "End date")}
                        </p>
                        <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
                          {job.endDate
                            ? new Date(job.endDate).toLocaleDateString("es-AR")
                            : t("jobs.toBeDecided", "To be decided")}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-100 dark:bg-sky-900/30 text-sky-600">
                        <Clock className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          {t("jobs.endTime", "End time")}
                        </p>
                        <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
                          {job.endDate
                            ? new Date(job.endDate).toLocaleTimeString(
                                "es-AR",
                                {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                },
                              )
                            : "--:--"}
                        </p>
                      </div>
                    </div>
                  </>
                )}
                {/* El destino va con la fecha y la hora, en la misma tarjeta de arriba (pedido del dueño, 2026-12-05). */}
                <DestinoDelTrabajo destino={(job as any).destination} comoMosaico />
              </div>

              {/* Las fotos del pedido, arriba y a la vista: antes quedaban al final de la página y parecía que no se habían subido. */}
              {Array.isArray((job as any).images) && (job as any).images.length > 0 && (
                <div className="mt-4" data-testid="fotos-arriba-del-trabajo">
                  <CarruselDeFotos
                    fotos={(job as any).images}
                    titulo={job.title}
                    pies={(job as any).imageCaptions}
                    encabezado={t("jobs.photos", "Fotos del trabajo")}
                    avisarSiNoCargan={!!isOwnJob}
                    editarHref={`/jobs/${job.id}/edit`}
                    alAbrir={(url, alt) => openImage(url, alt)}
                  />
                </div>
              )}
              {/* Sin fotos: la ilustración del rubro, para que el trabajo no quede sin imagen. A quien lo publicó se le dice que puede subir las suyas. */}
              {!(Array.isArray((job as any).images) && (job as any).images.length > 0) && (
                <div className="mt-4" data-testid="ilustracion-del-trabajo">
                  <ImagenDelTrabajo trabajo={job as any} prioridad className="aspect-[16/7] w-full rounded-xl" />
                  {isOwnJob && (
                    <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                      {t("jobs.sinFotosIlustracion", "No subiste fotos: se muestra la ilustración del rubro.")}{" "}
                      <Link to={`/jobs/${job.id}/edit`} className="font-semibold text-sky-700 underline dark:text-sky-400">
                        {t("jobs.agregarFotos", "Agregar fotos")}
                      </Link>
                    </p>
                  )}
                </div>
              )}

              {/* Workers Required Info */}
              {(job.maxWorkers || 1) > 1 && (
                <div className="mt-4 rounded-xl border border-purple-200 dark:border-purple-700 bg-purple-50 dark:bg-purple-900/20 p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Users className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                      <span className="font-medium text-purple-800 dark:text-purple-300">
                        {t("jobs.teamJob", "Team job")}
                      </span>
                    </div>
                    <span className="text-sm text-purple-600 dark:text-purple-400">
                      {job.selectedWorkers?.length || 0} / {job.maxWorkers}{" "}
                      {t("jobs.workers", "workers")} seleccionados
                      {isOwnJob && proposals.length > 0 ? ` · ${proposals.length} postulación${proposals.length === 1 ? "" : "es"}` : ""}
                    </span>
                  </div>
                  <div className="mt-2">
                    <div className="h-2 bg-purple-200 dark:bg-purple-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-purple-600 dark:bg-purple-400 rounded-full transition-all duration-300"
                        style={{
                          width: `${((job.selectedWorkers?.length || 0) / (job.maxWorkers || 1)) * 100}%`,
                        }}
                      />
                    </div>
                  </div>
                  {(job.selectedWorkers?.length || 0) <
                    (job.maxWorkers || 1) && (
                    <p className="mt-2 text-sm text-purple-600 dark:text-purple-400">
                      {t(
                        "jobs.workersToSelect",
                        "{{count}} worker(s) to select",
                        {
                          count:
                            (job.maxWorkers || 1) -
                            (job.selectedWorkers?.length || 0),
                        },
                      )}
                    </p>
                  )}
                  {/* Spec 008 (D10): mientras se arma el equipo, el pago total, el reparto en partes iguales y qué pasa con los lugares sin cubrir. */}
                  {equipoEnFormacion(job.status) ? (
                    <div className="mt-2 space-y-1 text-xs text-purple-700 dark:text-purple-300" data-testid="reparto-del-equipo">
                      <p className="font-semibold">{textoDelPagoDelEquipo(job as any)}</p>
                      <p>
                        {(job as any).partialStartAllowed === false
                          ? textoSiNoSeCubreElEquipo(job.maxWorkers || 1)
                          : `Puede empezar igual con menos de ${job.maxWorkers} trabajadores si el dueño lo confirma. ${textoDeLaPublicacionSiEmpiezaConMenos(job.maxWorkers || 1)}`}
                      </p>
                      <p>{TEXTO_PARA_PAGAR_DISTINTO}</p>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-purple-700 dark:text-purple-300">
                      {/* QA-006-07: con el equipo ya cerrado se cuenta lo pactado en los contratos, no la regla vigente (no se recalcula un contrato cerrado). */}
                      {allContractsData
                        ? textoDelRepartoAplicado({
                            lugares: job.maxWorkers || 1,
                            presupuesto: Number(job.price) || 0,
                            montos: allContractsData.contracts.filter((x) => !["cancelled", "rejected"].includes(String(x.status))).map((x) => Number(x.price) || 0),
                          })
                        : null}
                    </p>
                  )}
                  {isOwnJob &&
                    job.status === "open" &&
                    (job as any).partialStartAllowed !== false &&
                    (job.selectedWorkers?.length || 0) >= 1 &&
                    (job.selectedWorkers?.length || 0) < (job.maxWorkers || 1) &&
                    !!allContractsData?.contracts?.some((c) => contratoAceptadoPorLasDosPartes(c as any)) && (
                      <button
                        type="button"
                        onClick={() => setConfirmarEmpezar(true)}
                        className="mt-3 inline-flex items-center gap-2 rounded-lg bg-purple-600 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-700"
                      >
                        <Play className="h-4 w-4" />
                        Empezar con {job.selectedWorkers?.length} de {job.maxWorkers}
                      </button>
                    )}
                  {(job.selectedWorkers?.length || 0) >=
                    (job.maxWorkers || 1) && (
                    <p className="mt-2 text-sm text-green-600 dark:text-green-400 flex items-center gap-1">
                      <CheckCircle className="h-4 w-4" />
                      {t("jobs.teamComplete", "Team complete")}
                    </p>
                  )}
                </div>
              )}

              <Transicion mostrar={faltaElContrato}>
                {faltaElContrato && (
                  <div role="alert" className="mt-4 rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-100" data-testid="falta-el-contrato">
                    <p className="font-semibold">{AVISO_DE_CONTRATO_FALTANTE.titulo}</p>
                    <p className="mt-1">{AVISO_DE_CONTRATO_FALTANTE.detalle}</p>
                    <Link to={`/tickets/new?type=job&jobId=${job.id}&jobTitle=${encodeURIComponent(job.title)}`} className="mt-2 inline-block font-semibold underline">
                      Escribir a soporte
                    </Link>
                  </div>
                )}
              </Transicion>

              {/* Contract/Job Info Section - VISTA COMPLETA - Siempre visible para dueño o trabajador */}
              {(isOwnJob || isWorkerOnJob) && (
                <div className="mt-4 space-y-4">
                  <div className="rounded-xl border-2 border-sky-200 dark:border-sky-700 bg-gradient-to-br from-sky-50 to-blue-50 dark:from-sky-900/20 dark:to-blue-900/20 p-4">
                    <div className="flex items-center gap-2 mb-4">
                      <Briefcase className="h-6 w-6 text-sky-600 dark:text-sky-400" />
                      <h2 className="text-xl font-bold text-sky-800 dark:text-sky-300">
                        {contractData
                          ? t("jobs.contractInfo", "Contract Information")
                          : t("jobs.jobInfo", "Job Information")}
                      </h2>
                    </div>

                    {/* {t('jobs.detail.parties')} + {t('jobs.detail.paymentDetails')} + Fechas */}
                    <details open className="group mb-4">
                      <summary className="mb-3 flex cursor-pointer list-none items-center justify-between rounded-lg bg-white/60 px-4 py-2 text-sm font-semibold text-sky-800 hover:bg-white dark:bg-slate-800/60 dark:text-sky-200 dark:hover:bg-slate-800 [&::-webkit-details-marker]:hidden">
                        <span>{contractData ? "Detalles del contrato" : "Detalles del trabajo"}</span>
                        <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden />
                      </summary>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      {/* Partes */}
                      <div className="bg-white dark:bg-slate-800 rounded-lg p-4">
                        <div className="flex items-center gap-2 mb-3">
                          <Users className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                          <h3 className="font-semibold text-gray-900 dark:text-white">
                            {contractData ? t("jobs.detail.parties") : "Partes"}
                          </h3>
                        </div>
                        <div className="space-y-2">
                          <div>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                              {t("common.client", "Client")}
                            </p>
                            <Link
                              to={`/profile/${getClientInfo(job?.client)?.id || ""}`}
                              className="font-medium text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 hover:underline"
                            >
                              {getClientInfo(job?.client)?.name ||
                                t("common.client", "Client")}
                            </Link>
                            {/* Quien contrató: si aceptó el fin del trabajo (de uno solo, o de cuántos trabajadores) */}
                            {veLasConfirmaciones() && contractData && !(allContractsData && allContractsData.totalContracts > 1) && (
                              <EstadoDeConfirmaciones className="mt-1.5" mostrar="cliente" terminoElTrabajador={!!contractData.doerConfirmed} acepto={!!contractData.clientConfirmed} />
                            )}
                            {veLasConfirmaciones() && allContractsData && allContractsData.totalContracts > 1 && (
                              <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400" data-testid="cliente-acepto-n-de-n">
                                Aceptó el trabajo de {allContractsData.contracts.filter((c) => c.clientConfirmed).length} de {allContractsData.totalContracts} trabajadores
                              </p>
                            )}
                          </div>
                          <div>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                              {t("common.worker", "Worker")}
                            </p>
                            {job.doer ? (
                              <Link
                                to={`/profile/${typeof job.doer === "string" ? job.doer : job.doer.id}`}
                                className="font-medium text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 hover:underline"
                              >
                                {typeof job.doer === "string"
                                  ? t("profile.viewProfile", "View profile")
                                  : job.doer.name}
                              </Link>
                            ) : contractData?.doerId ? (
                              <Link
                                to={`/profile/${contractData.doerId}`}
                                className="font-medium text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 hover:underline"
                              >
                                {allContractsData?.contracts?.find(
                                  (c) => c.doerId === contractData.doerId,
                                )?.doerName ||
                                  t("profile.viewProfile", "View profile")}
                              </Link>
                            ) : (
                              <p className="font-medium text-gray-900 dark:text-white">
                                {t("jobs.detail.pendingAssignment")}
                              </p>
                            )}
                            {/* Un trabajador: si terminó y si hay reclamo */}
                            {veLasConfirmaciones() && contractData && !(allContractsData && allContractsData.totalContracts > 1) && (
                              <EstadoDeConfirmaciones className="mt-1.5" mostrar="trabajador" terminoElTrabajador={!!contractData.doerConfirmed} acepto={!!contractData.clientConfirmed} disputeId={contractData.disputeId} />
                            )}
                            {/* Varios: cada trabajador con lo suyo */}
                            {veLasConfirmaciones() && allContractsData && allContractsData.totalContracts > 1 && (
                              <ul className="mt-2 space-y-2" data-testid="partes-del-equipo">
                                {allContractsData.contracts.map((c) => (
                                  <li key={c.id} className="rounded-lg bg-slate-50 p-2 dark:bg-slate-700/40">
                                    <p className="text-sm font-medium text-gray-900 dark:text-white">{c.doerName}</p>
                                    <EstadoDeConfirmaciones className="mt-1" mostrar="trabajador" terminoElTrabajador={!!c.doerConfirmed} acepto={!!c.clientConfirmed} disputeId={c.disputeId} />
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* {t('jobs.detail.paymentDetails')} */}
                      <div className="bg-white dark:bg-slate-800 rounded-lg p-4">
                        <div className="flex items-center gap-2 mb-3">
                          <DollarSign className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                          <h3 className="font-semibold text-gray-900 dark:text-white">
                            {t("jobs.detail.paymentDetails")}
                          </h3>
                        </div>
                        <div className="space-y-2">
                          <div className="flex justify-between">
                            <span className="text-sm text-gray-600 dark:text-gray-400">
                              {(job.maxWorkers || 1) > 1 ? "Total del trabajo" : t("common.price", "Price")}:
                            </span>
                            <span className="font-semibold text-gray-900 dark:text-white">
                              {`$${Number(
                                // En un equipo el total es el del trabajo; el contrato de cada uno se ve en su fila.
                                (job.maxWorkers || 1) > 1 ? (job.price || 0) : (contractData?.price || job.price || 0),
                              ).toLocaleString("es-AR", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}`}
                            </span>
                          </div>
                          {/* Trabajo para varios: lo que cobra cada uno y los lugares sin cubrir (por ejemplo 2.500 + 2.500, o 5.000 + 0). */}
                          {(job.maxWorkers || 1) > 1 && (job.selectedWorkers?.length ?? 0) > 0 && !allContractsData && cargaDelEquipo !== "error" && (
                            <p className="rounded-lg bg-slate-50 dark:bg-slate-700/40 p-2 text-sm text-slate-500 animate-pulse" data-testid="reparto-cargando">Cargando los contratos del equipo…</p>
                          )}
                          {(job.maxWorkers || 1) > 1 && (job.selectedWorkers?.length ?? 0) > 0 && !allContractsData && cargaDelEquipo === "error" && (
                            <p className="rounded-lg bg-amber-50 dark:bg-amber-900/20 p-2 text-sm text-amber-900 dark:text-amber-100" data-testid="reparto-no-cargo">No pudimos cargar los contratos del equipo, así que no mostramos los lugares. Probá de nuevo con «Reintentar».</p>
                          )}
                          {(job.maxWorkers || 1) > 1 && ((job.selectedWorkers?.length ?? 0) === 0 || !!allContractsData) && (
                            <div className="rounded-lg bg-slate-50 dark:bg-slate-700/40 p-2 text-sm">
                              {Array.from({ length: job.maxWorkers || 1 }, (_, i) => {
                                // Los lugares salen de los contratos vigentes (uno cancelado ya no ocupa un lugar).
                                const vigentes = (allContractsData?.contracts || []).filter((x) => !["cancelled", "rejected"].includes(String(x.status)));
                                const c = vigentes[i];
                                // Sin trabajador elegido el lugar muestra su parte AUTOMÁTICA (el total en partes iguales), no $0 (pedido del dueño, 2026-11-21).
                                const automatico = precioDeUnLugar(job as any);
                                return (
                                  <div key={i} className="flex justify-between gap-3 py-0.5" data-testid="reparto-por-lugar">
                                    <span className="min-w-0 text-gray-600 dark:text-gray-400">
                                      Lugar {i + 1}{c ? ` · ${c.doerName}` : " · libre"}
                                      {!c && (
                                        <span className="block text-xs text-slate-500 dark:text-slate-400">
                                          {equipoEnFormacion(job.status) ? "todavía sin trabajador elegido · monto automático" : "no se cubrió · sin contrato"}
                                        </span>
                                      )}
                                    </span>
                                    <span className={`shrink-0 font-semibold ${c ? "text-gray-900 dark:text-white" : "text-slate-500 dark:text-slate-400"}`}>
                                      ${Number(c ? c.price || 0 : automatico).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                );
                              })}
                              {(() => {
                                const vigentes = (allContractsData?.contracts || []).filter((x) => !["cancelled", "rejected"].includes(String(x.status)));
                                if (vigentes.length === 0) return null;
                                const suma = vigentes.reduce((acc, x) => acc + (Number(x.price) || 0), 0);
                                return (
                                  <div className="mt-1 flex justify-between gap-3 border-t border-slate-200 pt-1 dark:border-slate-600" data-testid="reparto-suma-contratos">
                                    <span className="text-gray-600 dark:text-gray-400">Suma de {vigentes.length} {vigentes.length === 1 ? "contrato" : "contratos"}</span>
                                    <span className="shrink-0 font-semibold text-gray-900 dark:text-white">${suma.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                  </div>
                                );
                              })()}
                              <p className="mt-1 border-t border-slate-200 pt-1 text-xs text-slate-500 dark:border-slate-600 dark:text-slate-400" data-testid="reparto-automatico-ayuda">
                                {equipoEnFormacion(job.status)
                                  ? `El total se reparte en partes iguales entre los ${job.maxWorkers} lugares. Si un trabajador se postula con otro monto, se muestra el suyo.`
                                  : "Lo que muestra cada lugar es lo pactado en su contrato."}
                              </p>
                            </div>
                          )}
                          {contractData && Number(contractData.commission) > 0 && (
                            <div className="flex justify-between">
                              <span className="text-sm text-gray-600 dark:text-gray-400">
                                {t("common.commission", "Commission")}:
                              </span>
                              <span className="font-semibold text-gray-900 dark:text-white">
                                $
                                {Number(contractData.commission).toLocaleString(
                                  "es-AR",
                                  {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  },
                                )}
                              </span>
                            </div>
                          )}
                          {contractData?.totalPrice && (
                            <div className="flex justify-between border-t dark:border-gray-700 pt-2">
                              <span className="font-semibold text-gray-900 dark:text-white">
                                {t("common.total", "Total")}:
                              </span>
                              <span className="font-bold text-sky-600 dark:text-sky-400">
                                $
                                {Number(contractData.totalPrice).toLocaleString(
                                  "es-AR",
                                  {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  },
                                )}
                              </span>
                            </div>
                          )}
                          {contractData && (
                            <div className="mt-2 text-xs text-green-600 dark:text-green-400 flex items-center gap-1">
                              <CheckCircle className="h-3 w-3" />
                              {t(
                                "jobs.protectedWithEscrow",
                                "Protected with Escrow",
                              )}
                            </div>
                          )}
                          {contractData && <LiquidacionDelPago liquidacion={liquidacion} rol={isWorkerOnJob ? "trabajador" : isOwnJob ? "cliente" : "otro"} />}
                        </div>
                      </div>

                      {/* Fechas */}
                      <div className="bg-white dark:bg-slate-800 rounded-lg p-4">
                        <div className="flex items-center gap-2 mb-3">
                          <Calendar className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                          <h3 className="font-semibold text-gray-900 dark:text-white">
                            {t("jobs.detail.dates")}
                          </h3>
                        </div>
                        <div className="space-y-2">
                          <div>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                              {t("common.start", "Start")}:
                            </p>
                            <p className="font-medium text-gray-900 dark:text-white">
                              {job.startDate
                                ? new Date(job.startDate).toLocaleDateString(
                                    "es-AR",
                                    {
                                      day: "numeric",
                                      month: "long",
                                      year: "numeric",
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    },
                                  )
                                : "N/A"}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                              {t("common.end", "End")}:
                            </p>
                            <p className="font-medium text-gray-900 dark:text-white">
                              {job.endDate
                                ? new Date(job.endDate).toLocaleDateString(
                                    "es-AR",
                                    {
                                      day: "numeric",
                                      month: "long",
                                      year: "numeric",
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    },
                                  )
                                : job.endDateFlexible
                                  ? t("common.flexible", "Flexible")
                                  : "N/A"}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                    </details>

                    {/* Estado del Contrato/Trabajo */}
                    <div className="bg-white dark:bg-slate-800 rounded-lg p-4 mb-4">
                      <div className="flex items-center gap-2 mb-3">
                        <Clock className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                        <h3 className="font-semibold text-gray-900 dark:text-white">
                          {contractData
                            ? t("jobs.contractStatus", "Contract Status")
                            : t("jobs.jobStatus", "Job Status")}
                        </h3>
                      </div>
                      <div className="flex items-center gap-3">
                        <span
                          className={`px-4 py-2 rounded-full font-bold ${
                            contractData
                              ? contractData.status === "completed"
                                ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400"
                                : contractData.status === "in_progress"
                                  ? "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400"
                                  : contractData.status ===
                                      "awaiting_confirmation"
                                    ? "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400"
                                    : contractData.status === "accepted"
                                      ? "bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-400"
                                      : "bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300"
                              : job.status === "completed"
                                ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400"
                                : job.status === "in_progress"
                                  ? "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400"
                                  : job.status === "open"
                                    ? "bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-400"
                                    : job.status === "pending_approval"
                                      ? "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400"
                                      : job.status === "paused"
                                        ? "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400"
                                        : job.status === "cancelled"
                                          ? "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400"
                                          : "bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300"
                          }`}
                        >
                          {faltaElContrato
                            ? AVISO_DE_CONTRATO_FALTANTE.corto
                            : contractData
                            ? contractData.status === "completed"
                              ? t("status.completed", "Completed")
                              : contractData.status === "in_progress"
                                ? t("status.inProgress", "In progress")
                                : contractData.status ===
                                    "awaiting_confirmation"
                                  ? t(
                                      "status.awaitingConfirmation",
                                      "Awaiting confirmation",
                                    )
                                  : contratoSinEmpezar
                                    ? t("status.toStart", "Por empezar")
                                    : contractData.status
                            : job.status === "completed"
                              ? t("status.completed", "Completed")
                              : job.status === "in_progress"
                                ? t("status.inProgress", "In progress")
                                : job.status === "open"
                                  ? t("status.open", "Open")
                                  : job.status === "pending_approval"
                                    ? t(
                                        "status.pendingApproval",
                                        "Pending approval",
                                      )
                                    : job.status === "pending_payment"
                                      ? t(
                                          "status.pendingPayment",
                                          "Payment pending",
                                        )
                                      : job.status === "paused"
                                        ? rotuloDeEstadoDePublicacion(job as any, i18n.language)
                                        : job.status === "cancelled"
                                          ? t("status.cancelled", "Cancelled")
                                          : job.status === "draft"
                                            ? t("status.draft", "Draft")
                                            : rotuloDelEstadoDelTrabajo(job)}
                        </span>
                      </div>
                    </div>

                    {/* Código de emparejamiento: lo ven todas las partes (pedido del dueño, 2026-11-22). El trabajador de un solo contrato ya lo ve abajo, en su tarjeta. */}
                    {(isOwnJob || isWorkerOnJob) && (() => {
                      const vigente = (estado?: string) => ["pending", "ready", "accepted", "in_progress", "awaiting_confirmation"].includes(String(estado));
                      const rol = isOwnJob ? "cliente" : "trabajador";
                      const delEquipo = allContractsData && allContractsData.totalContracts > 1
                        ? allContractsData.contracts.filter((c) => c.pairingCode && vigente(c.status))
                        : [];
                      if (delEquipo.length > 0) {
                        return (
                          <div className="mb-4 space-y-3" data-testid="codigos-del-equipo">
                            {delEquipo.map((c) => (
                              <CodigoDeEmparejamiento key={c.id} codigo={c.pairingCode} vence={c.pairingExpiry} rol={rol} nombreDelTrabajador={c.doerName} />
                            ))}
                          </div>
                        );
                      }
                      if (isOwnJob && contractData?.pairingCode && vigente(contractData.status)) {
                        return <CodigoDeEmparejamiento className="mb-4" codigo={contractData.pairingCode} vence={contractData.pairingExpiry} rol="cliente" />;
                      }
                      return null;
                    })()}

                    {/* Confirmaciones - Solo mostrar si hay contrato. Quien ve «Seguimiento del contrato» (abajo) no ve esto también: era lo mismo dos veces. */}
                    {seguimientoUnico ? null : contractData ? (
                      <div className="bg-white dark:bg-slate-800 rounded-lg p-4">
                        <p className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">
                          {t(
                            "jobs.completionConfirmations",
                            "Completion Confirmations",
                          )}
                        </p>
                        {allContractsData &&
                        allContractsData.totalContracts > 1 ? (
                          <div className="space-y-2">
                            {allContractsData.contracts.map((c) => (
                              <div
                                key={c.id}
                                className="flex items-center justify-between p-2 bg-gray-50 dark:bg-gray-700/50 rounded"
                              >
                                <span
                                  className={`flex items-center gap-2 font-medium ${c.doerConfirmed && c.clientConfirmed ? "text-green-600" : c.doerConfirmed || c.clientConfirmed ? "text-amber-600" : "text-slate-400"}`}
                                >
                                  {c.doerConfirmed && c.clientConfirmed ? (
                                    <CheckCircle className="h-5 w-5" />
                                  ) : (
                                    <Clock className="h-5 w-5" />
                                  )}
                                  {c.doerName}
                                  {c.disputeId && (
                                    <Link to={`/disputes/${c.disputeId}`} className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-300" data-testid="en-reclamo-de-este-trabajador">
                                      En reclamo · Ver
                                    </Link>
                                  )}
                                </span>
                                <div className="flex items-center gap-3">
                                  <span
                                    className={`flex items-center gap-1 text-sm ${c.doerConfirmed ? "text-green-600" : "text-slate-400"}`}
                                  >
                                    {c.doerConfirmed ? (
                                      <CheckCircle className="h-4 w-4" />
                                    ) : (
                                      <Clock className="h-4 w-4" />
                                    )}
                                    {t("common.worker", "Worker")}
                                  </span>
                                  <span
                                    className={`flex items-center gap-1 text-sm ${c.clientConfirmed ? "text-green-600" : "text-slate-400"}`}
                                  >
                                    {c.clientConfirmed ? (
                                      <CheckCircle className="h-4 w-4" />
                                    ) : (
                                      <Clock className="h-4 w-4" />
                                    )}
                                    {t("common.client", "Client")}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-3">
                            <div
                              className={`p-3 rounded-lg ${contractData.doerConfirmed ? "bg-green-50 dark:bg-green-900/20 border-2 border-green-300" : "bg-gray-50 dark:bg-gray-700/50"}`}
                            >
                              <div className="flex items-center gap-2">
                                {contractData.doerConfirmed ? (
                                  <CheckCircle className="h-5 w-5 text-green-600" />
                                ) : (
                                  <Clock className="h-5 w-5 text-gray-400" />
                                )}
                                <div>
                                  <p className="text-xs text-gray-500 dark:text-gray-400">
                                    {t("common.worker", "Worker")}
                                  </p>
                                  <p
                                    className={`font-semibold ${contractData.doerConfirmed ? "text-green-700 dark:text-green-400" : "text-gray-600"}`}
                                  >
                                    {contractData.doerConfirmed
                                      ? t("status.confirmed", "Confirmed")
                                      : t("status.pending", "Pending")}
                                  </p>
                                </div>
                              </div>
                            </div>
                            <div
                              className={`p-3 rounded-lg ${contractData.clientConfirmed ? "bg-green-50 dark:bg-green-900/20 border-2 border-green-300" : "bg-gray-50 dark:bg-gray-700/50"}`}
                            >
                              <div className="flex items-center gap-2">
                                {contractData.clientConfirmed ? (
                                  <CheckCircle className="h-5 w-5 text-green-600" />
                                ) : (
                                  <Clock className="h-5 w-5 text-gray-400" />
                                )}
                                <div>
                                  <p className="text-xs text-gray-500 dark:text-gray-400">
                                    {t("common.client", "Client")}
                                  </p>
                                  <p
                                    className={`font-semibold ${contractData.clientConfirmed ? "text-green-700 dark:text-green-400" : "text-gray-600"}`}
                                  >
                                    {contractData.clientConfirmed
                                      ? t("status.confirmed", "Confirmed")
                                      : t("status.pending", "Pending")}
                                  </p>
                                </div>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Botón de Confirmar - Habilitado 5 minutos antes del fin del trabajo hasta que se confirme. Sigue visible para la parte que falta cuando la otra ya
                            confirmó (el contrato pasa a «esperando confirmación»): antes desaparecía justo para quien tenía que cerrarlo. */}
                        {(contractData.status === "in_progress" || contractData.status === "awaiting_confirmation") &&
                          job.endDate &&
                          (() => {
                            // Quien contrató puede confirmar en cuanto el trabajador avisó que terminó (o el contrato ya espera confirmación), sin esperar a los 5 minutos antes del fin
                            // (pedido del dueño, 2026-11-21: no aparecía el botón del cliente en la vista del trabajo).
                            if (isOwnJob && (contractData.doerConfirmed || contractData.status === "awaiting_confirmation")) return true;
                            const now = new Date();
                            const endDate = new Date(job.endDate);
                            const fiveMinutesBefore = new Date(
                              endDate.getTime() - 5 * 60 * 1000,
                            );
                            return now >= fiveMinutesBefore;
                          })() && (
                            <div className="mt-4">
                              {((isOwnJob && !contractData.clientConfirmed) ||
                                (isWorkerOnJob &&
                                  !contractData.doerConfirmed)) && (
                                <button
                                  onClick={handleConfirmWork}
                                  disabled={confirmingWork}
                                  className="w-full bg-green-600 hover:bg-green-700 disabled:bg-green-400 text-white font-bold py-3 px-4 rounded-lg transition-colors flex items-center justify-center gap-2 text-lg"
                                >
                                  {confirmingWork ? (
                                    <>
                                      <Loader2 className="h-5 w-5 animate-spin" />
                                      {t("common.confirming", "Confirming...")}
                                    </>
                                  ) : (
                                    <>
                                      <CheckCircle className="h-6 w-6" />
                                      {t(
                                        "jobs.confirmCompletion",
                                        "Confirm Job Completion",
                                      )}
                                    </>
                                  )}
                                </button>
                              )}
                              {isOwnJob &&
                                contractData.clientConfirmed &&
                                !contractData.doerConfirmed && (
                                  <div className="bg-sky-50 dark:bg-sky-900/20 border-2 border-sky-300 dark:border-sky-700 rounded-lg p-4 text-center">
                                    <p className="text-sky-700 dark:text-sky-300 font-semibold">
                                      {t(
                                        "jobs.confirmedWaitingWorker",
                                        "You have confirmed. Waiting for worker confirmation...",
                                      )}
                                    </p>
                                  </div>
                                )}
                              {isWorkerOnJob &&
                                contractData.doerConfirmed &&
                                !contractData.clientConfirmed && (
                                  <div className="bg-sky-50 dark:bg-sky-900/20 border-2 border-sky-300 dark:border-sky-700 rounded-lg p-4 text-center">
                                    <p className="text-sky-700 dark:text-sky-300 font-semibold">
                                      {t(
                                        "jobs.confirmedWaitingClient",
                                        "You have confirmed. Waiting for client confirmation...",
                                      )}
                                    </p>
                                  </div>
                                )}
                            </div>
                          )}

                        {/* Summary message */}
                        {contractData.clientConfirmed &&
                        contractData.doerConfirmed ? (
                          <div className="mt-4 text-sm text-green-700 dark:text-green-300 bg-green-100 dark:bg-green-900/30 border-2 border-green-500 rounded-lg p-3 text-center font-bold">
                            {t(
                              "jobs.bothConfirmedPaymentsReleased",
                              "Both parties confirmed - Contract completed - Payments will be released",
                            )}
                          </div>
                        ) : (
                          contractData.status === "awaiting_confirmation" && (
                            <div className="mt-4 text-sm text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-900/30 border-2 border-amber-500 rounded-lg p-3 text-center font-semibold">
                              {t(
                                "jobs.awaitingConfirmationFrom",
                                "Awaiting confirmation from {{party}}",
                                {
                                  party:
                                    !contractData.clientConfirmed &&
                                    !contractData.doerConfirmed
                                      ? t("jobs.bothParties", "both parties")
                                      : !contractData.clientConfirmed
                                        ? t("common.client", "client")
                                        : t("common.worker", "worker"),
                                },
                              )}
                            </div>
                          )
                        )}

                        {/* Botones de acción: Chat y Reportar Problema */}
                        <div className="mt-4 flex flex-wrap gap-2.5">
                          <button
                            onClick={handleOpenChat}
                            disabled={loadingChat}
                            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-sky-500/25 hover:from-sky-400 hover:to-blue-500 hover:shadow-sky-500/35 transition-all duration-200 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <MessageCircle className="h-4 w-4" />
                            {loadingChat
                              ? t("common.loading", "Loading...")
                              : (() => {
                                  // «Chat con Ana»: se ve con quién se habla antes de tocar el botón
                                  const otra = isOwnJob
                                    ? allContractsData?.contracts?.find((c) => c.id === contractData.id)?.doerName ||
                                      (typeof job.doer === "object" ? (job.doer as any)?.name : "")
                                    : typeof job.client === "object"
                                      ? (job.client as any)?.name
                                      : "";
                                  return otra ? `Chat con ${otra}` : t("common.chat", "Chat");
                                })()}
                          </button>
                          {[
                            "in_progress",
                            "completed",
                            "awaiting_confirmation",
                          ].includes(contractData.status || "") && (
                            <button
                              onClick={() =>
                                navigate(
                                  `/disputes/new?contractId=${contractData.id}`,
                                )
                              }
                              className="inline-flex items-center gap-2 rounded-xl border border-red-200 dark:border-red-800/60 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 hover:border-red-300 dark:hover:border-red-700 transition-all duration-200 active:scale-95"
                            >
                              <Flag className="h-4 w-4" />
                              {t("jobs.reportProblem", "Report Problem")}
                            </button>
                          )}
                          <Link
                            to={`/contracts/${contractData.id}`}
                            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 hover:border-slate-300 dark:hover:border-slate-600 transition-all duration-200 active:scale-95"
                          >
                            <ExternalLink className="h-4 w-4" />
                            {t("jobs.viewContract", "View Contract")}
                          </Link>
                        </div>
                      </div>
                    ) : allContractsData && allContractsData.totalContracts > 0 ? (
                      // Hay contratos del equipo aunque ninguno sea «el mío»: se ve quién terminó el trabajo y quién tiene un reclamo (pedido del dueño, 2026-11-21).
                      <div className="bg-white dark:bg-slate-800 rounded-lg p-4" data-testid="confirmaciones-del-equipo">
                        <p className="mb-3 text-sm font-semibold text-gray-700 dark:text-gray-300">{t("jobs.completionConfirmations", "Completion Confirmations")}</p>
                        <div className="space-y-2">
                          {allContractsData.contracts.map((c) => (
                            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-gray-50 p-2 dark:bg-gray-700/50">
                              <span className="flex items-center gap-2 font-medium text-gray-900 dark:text-white">
                                {c.doerName}
                                {c.disputeId && (
                                  <Link to={`/disputes/${c.disputeId}`} className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-300" data-testid="en-reclamo-de-este-trabajador">
                                    En reclamo · Ver
                                  </Link>
                                )}
                              </span>
                              <span className="flex items-center gap-3 text-sm">
                                <span className={c.doerConfirmed ? "text-green-600" : "text-slate-400"}>{c.doerConfirmed ? "✓" : "…"} {t("common.worker", "Worker")}</span>
                                <span className={c.clientConfirmed ? "text-green-600" : "text-slate-400"}>{c.clientConfirmed ? "✓" : "…"} {t("common.client", "Client")}</span>
                              </span>
                            </div>
                          ))}
                        </div>
                        {isOwnJob && renderConfirmarTodo()}
                      </div>
                    ) : faltaElContrato ? null : job.selectedWorkers && job.selectedWorkers.length > 0 && ["in_progress", "completed"].includes(String(job.status)) &&
                      (cargaDelContrato === "cargando" || cargaDelEquipo === "cargando" || ((isOwnJob || isWorkerOnJob) && cargaDelContrato === "sin_pedir" && cargaDelEquipo === "sin_pedir")) ? (
                      <div className="rounded-lg bg-white dark:bg-slate-800 p-4 text-sm text-slate-500 animate-pulse" data-testid="contrato-cargando">Cargando el contrato…</div>
                    ) : job.selectedWorkers && job.selectedWorkers.length > 0 && ["in_progress", "completed"].includes(String(job.status)) ? (
                      // Ya hay trabajadores elegidos y el trabajo está en curso (o terminado): decir «va a aparecer cuando haya un trabajador» era falso. Se dice lo que pasa y se puede reintentar.
                      <div className="rounded-lg bg-amber-50 p-4 dark:bg-amber-900/20" data-testid="contrato-no-cargo">
                        <p className="text-sm text-amber-900 dark:text-amber-100">
                          No pudimos cargar el contrato de este trabajo, aunque ya hay trabajadores elegidos. Probá de nuevo; si sigue así, escribinos desde «Escribir a soporte».
                        </p>
                        <button type="button" onClick={() => { fetchAllContracts(); setPollKey((k) => k + 1); }} className="mt-2 rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-amber-700" data-testid="reintentar-contrato">
                          Reintentar
                        </button>
                      </div>
                    ) : (
                      <div className="bg-white dark:bg-slate-800 rounded-lg p-4">
                        <p className="text-sm text-gray-500 dark:text-gray-400 text-center">
                          {t("jobs.detail.noActiveContract")}
                        </p>
                      </div>
                    )}

                    {/* Trabajadores del Proyecto - Solo si hay múltiples contratos */}
                    {!seguimientoUnico && allContractsData &&
                      allContractsData.totalContracts > 1 && (
                        <div className="bg-white dark:bg-slate-800 rounded-lg p-4 mt-4">
                          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                            <Users className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                            {t("jobs.projectWorkers", "Project Workers")} (
                            {allContractsData.totalContracts})
                          </h3>
                          <div className="space-y-3">
                            {allContractsData.contracts.map((c) => (
                              <div
                                key={c.id}
                                className={`p-4 rounded-lg border-2 ${
                                  c.clientConfirmed && c.doerConfirmed
                                    ? "bg-green-50 dark:bg-green-900/20 border-green-300 dark:border-green-700"
                                    : c.status === "cancelled"
                                      ? "bg-red-50 dark:bg-red-900/20 border-red-300 dark:border-red-700"
                                      : "bg-gray-50 dark:bg-gray-700/50 border-gray-200 dark:border-gray-600"
                                }`}
                              >
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-3">
                                    {c.doerAvatar ? (
                                      <img
                                        src={getImageUrl(c.doerAvatar)}
                                        alt={c.doerName}
                                        className="w-10 h-10 rounded-full object-cover"
                                      />
                                    ) : (
                                      <div className="w-10 h-10 rounded-full bg-sky-100 dark:bg-sky-900/30 flex items-center justify-center">
                                        <User className="w-5 h-5 text-sky-600 dark:text-sky-400" />
                                      </div>
                                    )}
                                    <div>
                                      <p className="font-medium text-gray-900 dark:text-white">
                                        {c.doerName ||
                                          t("common.worker", "Worker")}
                                      </p>
                                      <span
                                        className={`text-xs px-2 py-0.5 rounded-full ${
                                          c.status === "completed"
                                            ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                                            : c.status === "in_progress"
                                              ? "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"
                                              : c.status ===
                                                  "awaiting_confirmation"
                                                ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
                                                : c.status === "cancelled"
                                                  ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                                                  : "bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300"
                                        }`}
                                      >
                                        {c.status === "completed"
                                          ? t("status.completed", "Completed")
                                          : c.status === "in_progress"
                                            ? t(
                                                "status.inProgress",
                                                "In progress",
                                              )
                                            : c.status ===
                                                "awaiting_confirmation"
                                              ? t(
                                                  "status.awaitingConfirmation",
                                                  "Awaiting confirmation",
                                                )
                                              : c.status === "cancelled"
                                                ? t(
                                                    "status.cancelled",
                                                    "Cancelled",
                                                  )
                                                : c.status === "accepted"
                                                  ? t(
                                                      "status.accepted",
                                                      "Accepted",
                                                    )
                                                  : c.status}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-4">
                                    <div className="text-right">
                                      <div className="flex items-center gap-1 text-sm">
                                        {c.doerConfirmed ? (
                                          <CheckCircle className="h-4 w-4 text-green-600" />
                                        ) : (
                                          <Clock className="h-4 w-4 text-yellow-500" />
                                        )}
                                        <span className="text-gray-600 dark:text-gray-400">
                                          {t("common.worker", "Worker")}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-1 text-sm mt-1">
                                        {c.clientConfirmed ? (
                                          <CheckCircle className="h-4 w-4 text-green-600" />
                                        ) : (
                                          <Clock className="h-4 w-4 text-yellow-500" />
                                        )}
                                        <span className="text-gray-600 dark:text-gray-400">
                                          {t("common.client", "Client")}{" "}
                                          {isOwnJob
                                            ? t("common.you", "(you)")
                                            : ""}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                                {/* El reclamo de ESTE contrato, para las dos partes: cada trabajador tiene el suyo (pedido del dueño, 2026-11-21). */}
                                {c.disputeId && (
                                  <div className="mt-3" data-testid="reclamo-de-este-trabajador">
                                    <Link to={`/disputes/${c.disputeId}`} className="inline-flex items-center gap-2 rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/20">
                                      <AlertTriangle className="h-3.5 w-3.5" />
                                      Ver el reclamo de {c.doerName || "este trabajador"}
                                    </Link>
                                  </div>
                                )}
                                {/* Quien contrató: confirma el trabajo de ESTE trabajador o avisa que hubo problemas. */}
                                {isOwnJob && ["in_progress", "awaiting_confirmation"].includes(String(c.status)) && (
                                  <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="acciones-del-cliente-por-trabajador">
                                    {!c.clientConfirmed && (
                                      <button
                                        type="button"
                                        onClick={() => handleConfirmarContratoDe(String(c.id))}
                                        disabled={confirmandoContratoId === String(c.id)}
                                        className="inline-flex items-center gap-2 rounded-xl bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-60"
                                        data-testid="confirmar-trabajo-de-este-trabajador"
                                      >
                                        {confirmandoContratoId === String(c.id) ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />}
                                        Confirmar el trabajo de {c.doerName || "este trabajador"}
                                      </button>
                                    )}
                                    {c.doerConfirmed && !c.clientConfirmed && (
                                      <span className="text-xs text-green-700 dark:text-green-300">El trabajador ya avisó que terminó.</span>
                                    )}
                                    <HuboProblemas contractId={String(c.id)} problema={c.problemaAbierto === true} className="!px-3 !py-2" />
                                    <Link to={`/contracts/${c.id}`} className="text-xs font-medium text-sky-600 hover:underline dark:text-sky-400">Ver contrato →</Link>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                          {/* Resumen */}
                          <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700">
                            <div className="flex justify-between text-sm">
                              <span className="text-gray-600 dark:text-gray-400">
                                {t(
                                  "jobs.workerConfirmations",
                                  "Worker confirmations",
                                )}
                                :
                              </span>
                              <span className="font-medium text-gray-900 dark:text-white">
                                {
                                  allContractsData.contracts.filter(
                                    (c) => c.doerConfirmed,
                                  ).length
                                }{" "}
                                / {allContractsData.totalContracts}
                              </span>
                            </div>
                            <div className="flex justify-between text-sm mt-1">
                              <span className="text-gray-600 dark:text-gray-400">
                                {isOwnJob
                                  ? t(
                                      "jobs.yourConfirmations",
                                      "Your confirmations (client)",
                                    )
                                  : t(
                                      "jobs.clientConfirmations",
                                      "Client confirmations",
                                    )}
                                :
                              </span>
                              <span className="font-medium text-gray-900 dark:text-white">
                                {
                                  allContractsData.contracts.filter(
                                    (c) => c.clientConfirmed,
                                  ).length
                                }{" "}
                                / {allContractsData.totalContracts}
                              </span>
                            </div>
                            {isOwnJob && renderConfirmarTodo()}
                            {allContractsData.allCompleted && (
                              <div className="mt-3 bg-green-100 dark:bg-green-900/30 rounded-lg p-3 text-center">
                                <p className="text-green-700 dark:text-green-300 font-medium">
                                  {t(
                                    "jobs.allContractsCompleted",
                                    "All contracts have been completed",
                                  )}
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                  </div>
                </div>
              )}
            </div>

            {/* Seguimiento del contrato: lo que antes estaba en la vista del contrato (control diario, fotos de entrega, reclamar tareas, emergencia, compartir, confirmar, cambios y pagos). */}
            {seguimientoUnico && contratoDelSeguimiento && (
              <section id="seguimiento-del-contrato" className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 sm:p-6" data-testid="seguimiento-del-contrato">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
                    <ClipboardList className="h-5 w-5 text-sky-500" aria-hidden="true" />
                    {hayVariosTrabajadores && allContractsData ? `Trabajadores y seguimiento del contrato (${allContractsData.totalContracts})` : "Seguimiento del contrato"}
                  </h2>
                  <button
                    type="button"
                    onClick={() => handleOpenChat(contratoDelSeguimiento.id)}
                    disabled={loadingChat}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:from-sky-400 hover:to-blue-500 disabled:opacity-50"
                    data-testid="chat-del-contrato"
                  >
                    <MessageCircle className="h-4 w-4" aria-hidden="true" />
                    {loadingChat ? t("common.loading", "Loading...") : (() => { const otra = isOwnJob ? contratoDelSeguimiento.nombre : clientInfo?.name; return otra ? `Chat con ${otra}` : t("common.chat", "Chat"); })()}
                  </button>
                </div>

                {hayVariosTrabajadores && allContractsData ? (
                  <div className="mb-5" data-testid="equipo-del-trabajo">
                    <ul className="space-y-2">
                      {allContractsData.contracts.map((c) => {
                        const elegido = contratoDelSeguimiento.id === c.id;
                        const puede = puedeAbrirElContrato(c.doerId);
                        const enMarcha = ["in_progress", "awaiting_confirmation"].includes(String(c.status));
                        return (
                          <li
                            key={c.id}
                            aria-current={elegido ? "true" : undefined}
                            // Un click en cualquier parte de la tarjeta abre el contrato de esa persona; con el contrato abierto, otro click lo cierra (pedido del dueño, 2026-11-23).
                            // Los botones, enlaces y campos de adentro (y el contrato mismo) hacen lo suyo y no abren ni cierran.
                            onClick={
                              puede
                                ? (ev) => {
                                    if ((ev.target as HTMLElement).closest('a,button,input,textarea,select,label,[data-testid="informacion-del-contrato"]')) return;
                                    if (elegido) setContratoPlegado((p) => !p);
                                    else {
                                      setContratoElegido(c.id);
                                      setContratoPlegado(false);
                                    }
                                  }
                                : undefined
                            }
                            className={`rounded-xl border p-3 transition-colors ${puede ? "cursor-pointer hover:border-sky-300 dark:hover:border-sky-600" : ""} ${elegido ? "border-sky-400 bg-sky-50/70 dark:border-sky-500 dark:bg-sky-900/20" : c.status === "cancelled" ? "border-red-200 bg-red-50/60 dark:border-red-800 dark:bg-red-900/10" : "border-slate-200 dark:border-slate-700"}`}
                            data-testid="trabajador-del-equipo"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="flex min-w-0 items-center gap-3">
                                <AvatarConInicial src={c.doerAvatar ? getImageUrl(c.doerAvatar) : null} nombre={c.doerName} className="h-10 w-10 shrink-0 rounded-full" />
                                <div className="min-w-0">
                                  <Link to={`/profile/${c.doerId}`} className="block truncate font-medium text-slate-900 hover:underline dark:text-white">
                                    {c.doerName || t("common.worker", "Worker")}
                                  </Link>
                                  <span className="text-xs text-slate-500 dark:text-slate-400">{etiquetaDelContrato(String(c.status), c)}</span>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <EstadoDeConfirmaciones terminoElTrabajador={!!c.doerConfirmed} acepto={!!c.clientConfirmed} terminoEl={c.doerConfirmedAt} aceptoEl={c.clientConfirmedAt} disputeId={c.disputeId ?? null} />
                                {isOwnJob && (
                                  <button
                                    type="button"
                                    onClick={() => abrirChatDirecto(String(c.doerId))}
                                    disabled={chateandoCon === String(c.doerId)}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
                                    data-testid="chatear-con-el-trabajador"
                                  >
                                    {chateandoCon === String(c.doerId) ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />}
                                    Chatear con {c.doerName || "el trabajador"}
                                  </button>
                                )}
                                {puede && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (elegido) setContratoPlegado((p) => !p);
                                      else {
                                        setContratoElegido(c.id);
                                        setContratoPlegado(false);
                                      }
                                    }}
                                    aria-expanded={elegido && !contratoPlegado}
                                    className="rounded-lg border border-sky-300 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50 dark:border-sky-700 dark:text-sky-300 dark:hover:bg-sky-900/30"
                                    data-testid="elegir-contrato"
                                  >
                                    {elegido && !contratoPlegado ? "Cerrar contrato" : "Ver su contrato"}
                                  </button>
                                )}
                              </div>
                            </div>
                            {/* Con el contrato ya terminado, «Hubo problemas» lleva al reclamo (se puede abrir hasta 7 días después de terminar). */}
                            {isOwnJob && String(c.status) === "completed" && !c.disputeId && (
                              <div className="mt-3" data-testid="hubo-problemas-despues-de-terminar">
                                <Link
                                  to={`/disputes/new?contractId=${c.id}`}
                                  className="inline-flex items-center gap-2 rounded-xl border border-red-300 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/20"
                                  title="El contrato ya terminó: si algo no salió bien, se abre un reclamo (hasta 7 días después de terminado)."
                                >
                                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                                  Hubo problemas durante el trabajo
                                </Link>
                              </div>
                            )}
                            {isOwnJob && enMarcha && (
                              <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="acciones-del-cliente-por-trabajador">
                                {!c.clientConfirmed && (
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmarContratoDe(String(c.id), c.doerName)}
                                    disabled={confirmandoContratoId === String(c.id)}
                                    className="inline-flex items-center gap-2 rounded-xl bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-60"
                                    data-testid="confirmar-trabajo-de-este-trabajador"
                                  >
                                    {confirmandoContratoId === String(c.id) ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />}
                                    Confirmar el trabajo de {c.doerName || "este trabajador"}
                                  </button>
                                )}
                                {c.doerConfirmed && !c.clientConfirmed && <span className="text-xs text-green-700 dark:text-green-300">El trabajador ya avisó que terminó.</span>}
                                <HuboProblemas contractId={String(c.id)} problema={c.problemaAbierto === true} className="!px-3 !py-2" />
                              </div>
                            )}
                            {/* Información del contrato: se abre en la tarjeta del trabajador que se tocó (pedido del dueño, 2026-11-23). */}
                            {elegido && !contratoPlegado && (
                              <div className="mt-4 border-t border-slate-200 pt-4 dark:border-slate-700" data-testid="informacion-del-contrato">
                                <h3 className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-300">{isOwnJob ? `Información del contrato de ${c.doerName || "este trabajador"}` : "Información de tu contrato"}</h3>
                                {renderContratoEmbebido()}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-slate-600 dark:text-slate-300" data-testid="resumen-del-equipo">
                      <span>Terminaron el trabajo: <strong>{allContractsData.contracts.filter((c) => c.doerConfirmed).length} / {allContractsData.totalContracts}</strong></span>
                      <span>{isOwnJob ? "Aceptaste el trabajo de" : "El cliente aceptó el trabajo de"}: <strong>{allContractsData.contracts.filter((c) => c.clientConfirmed).length} / {allContractsData.totalContracts}</strong></span>
                    </div>
                    {isOwnJob && renderConfirmarTodo()}
                    {allContractsData.allCompleted && (
                      <div className="mt-3 rounded-lg bg-green-100 p-3 text-center text-sm font-medium text-green-700 dark:bg-green-900/30 dark:text-green-300">
                        {t("jobs.allContractsCompleted", "All contracts have been completed")}
                      </div>
                    )}
                  </div>
                ) : (
                  contractData && <EstadoDeConfirmaciones className="mb-4" terminoElTrabajador={!!contractData.doerConfirmed} acepto={!!contractData.clientConfirmed} terminoEl={(contractData as any).doerConfirmedAt} aceptoEl={(contractData as any).clientConfirmedAt} disputeId={contractData.disputeId ?? null} />
                )}
                {!hayVariosTrabajadores && renderContratoEmbebido()}
              </section>
            )}

            {/* Detalles del pago: plegable. Lo ve el equipo (con el comprobante y los enlaces) y quien publicó el trabajo. */}
            {((isAdmin && adminPayment?.detalle) || detallePago) && (
              <DetallesDelPago detalle={(isAdmin && adminPayment?.detalle) || detallePago} paraEquipo={Boolean(isAdmin && adminPayment?.detalle)}>
                {isAdmin && adminPayment && (
                  <>
                {/* Comprobantes: los del cliente y los del equipo (cada uno dice de quién es) y «Agregar comprobante». */}
                {adminPayment.payment?.id ? (
                  <ComprobantesDelPagoEquipo paymentId={String(adminPayment.payment.id)} pagadoConSaldo={Boolean(adminPayment.detalle?.pagadoConSaldo)} />
                ) : (
                  <p className="mt-4 text-sm text-slate-500 dark:text-slate-400 italic">{t('jobs.adminPayment.noProof', 'Sin comprobante adjunto.')}</p>
                )}

                {/* Navigation */}
                <div className="mt-4 flex flex-wrap gap-2">
                  {adminPayment.payment?.id && (
                    <Link to={`/admin/financial-transactions?search=${adminPayment.payment.id}`} className="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors">
                      <ExternalLink className="h-4 w-4" /> {t('jobs.adminPayment.viewTransaction', 'Ver transacción')}
                    </Link>
                  )}
                  <Link to={`/admin/jobs?search=${adminPayment.jobId}`} className="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/30 transition-colors">
                    <Briefcase className="h-4 w-4" /> {t('jobs.adminPayment.viewInJobManagement', 'Ver en gestión de publicaciones')}
                  </Link>
                  {adminPayment.payment?.id && (adminPayment.payment?.status === 'pending_verification' || !adminPayment.publicationPaid) && (
                    <Link to={`/admin/pending-payments?search=${adminPayment.payment.id}`} className="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors">
                      <Clock className="h-4 w-4" /> {t('jobs.adminPayment.viewInPendingPayments', 'Ver en pagos pendientes')}
                    </Link>
                  )}
                </div>
                  </>
                )}
              </DetallesDelPago>
            )}

            {/* Trabajo eliminado: no se borra, y solo el equipo lo puede abrir (pedido del dueño, 2026-11-23). */}
            {(job as any).deletedAt && user?.adminRole && (
              <div className="rounded-2xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-200" data-testid="aviso-trabajo-eliminado">
                <strong>Trabajo eliminado.</strong> Su dueño lo eliminó el {new Date((job as any).deletedAt).toLocaleString("es-AR")}. Queda guardado y solo el equipo lo ve; para borrarlo de verdad usá «Eliminar definitivamente» en la lista de publicaciones.
              </div>
            )}

            {/* Description */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-6 shadow-sm">
              <h2 className="mb-4 text-xl font-bold text-slate-900 dark:text-white">
                {t("jobs.description", "Job Description")}
              </h2>
              <p className="whitespace-pre-line leading-relaxed text-slate-600 dark:text-slate-300">
                {job.description}
              </p>
              {Array.isArray((job as any).tags) && (job as any).tags.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2" data-testid="etiquetas-del-trabajo">
                  {((job as any).tags as string[]).map((tag) => <Etiqueta key={tag} etiqueta={tag} />)}
                </div>
              )}
            </div>

            {/* Pedidos de cambio del trabajo con alguien elegido (el pedido que espera respuesta y su cronología): solo para quien contrató y las personas elegidas */}
            {(isOwnJob || isWorkerOnJob) && job.status !== "draft" && <CambiosDelTrabajo jobId={job.id} alCambiar={() => void fetchJob()} />}

            {/* Job Tasks - visible to owner and workers */}
            {(isOwnJob || isWorkerOnJob) &&
              job.status !== "cancelled" &&
              job.status !== "draft" && (
                <JobTasks
                  jobId={job.id}
                  isOwner={!!isOwnJob}
                  isWorker={!!isWorkerOnJob}
                  jobStatus={job.status}
                  clientConfirmed={
                    contractData?.clientConfirmed ||
                    (allContractsData?.allClientConfirmed ?? false)
                  }
                  contratoId={[contractData?.id, ...(allContractsData?.contracts ?? []).map((c) => c.id)].filter(Boolean).join(",") || null}
                />
              )}

            {/* Location Map */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-6 shadow-sm">
              <LocationCircleMap location={job.location} latitude={(job as any).latitude} longitude={(job as any).longitude} destino={(job as any).destination} />
            </div>
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            {/* Client Info */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-6 shadow-sm">
              <h2 className="mb-4 text-lg font-bold text-slate-900 dark:text-white">
                {t("jobs.detail.publishedBy")}
              </h2>
              <div className="relative">
                <button
                  onClick={() => setShowClientMenu(!showClientMenu)}
                  className="flex items-center gap-3 w-full text-left hover:bg-slate-50 dark:hover:bg-slate-700/50 rounded-xl p-2 -m-2 transition-colors"
                >
                  <AvatarConInicial src={clientInfo?.avatar ? getImageUrl(clientInfo?.avatar) : null} nombre={clientInfo?.name} className="h-12 w-12 rounded-full" />
                  <div className="flex-1">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {clientInfo?.name || t("common.user", "User")}
                    </p>
                    <div className="flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
                      <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                      <span>
                        {(Number(clientInfo?.rating) || 0).toFixed(1)} (
                        {clientInfo?.reviewsCount || 0} reviews)
                      </span>
                    </div>
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 text-slate-400 transition-transform ${showClientMenu ? "rotate-180" : ""}`}
                  />
                </button>

                {/* Dropdown Menu */}
                <ClientDropdownMenu
                  open={showClientMenu}
                  clientId={clientInfo?.id}
                  onClose={() => setShowClientMenu(false)}
                />
              </div>
              <div className="my-4 h-px bg-slate-200 dark:bg-slate-700"></div>

              {/* Multiple Ratings Display */}
              {job.client && typeof job.client !== "string" && (
                <div className="mb-4">
                  <MultipleRatings user={job.client as any} />
                </div>
              )}

              <div className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
                {(job.client as any)?.createdAt && (
                  <div className="flex items-center gap-2">
                    <User className="h-4 w-4" />
                    <span>{t("profile.memberSince", "Miembro desde")} {new Date((job.client as any).createdAt).toLocaleDateString("es-AR", { month: "long", year: "numeric" })}</span>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <DollarSign className="h-4 w-4" />
                  <span>
                    {clientInfo?.completedJobs || 0}{" "}
                    {t("jobs.completedJobs", "completed jobs")}
                  </span>
                </div>
              </div>
              {user && !isOwnJob && (
                <button
                  onClick={handleSendMessage}
                  disabled={sendingMessage}
                  className="mt-4 w-full gap-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-white transition-colors hover:bg-slate-200 dark:hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {sendingMessage ? (
                    <>
                      <Loader2 className="inline h-4 w-4 mr-2 animate-spin" />
                      {t("chat.opening", "Opening chat...")}
                    </>
                  ) : (
                    <>
                      <MessageSquare className="inline h-4 w-4 mr-2" />
                      {t("chat.sendMessage", "Send message")}
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Admin Details Panel */}
            {user?.adminRole && <AdminJobDetailsPanel job={job} clientInfo={clientInfo} />}

            {/* Worker(s) Info - Public view of who is doing/did the work.
                Quien ve «Trabajadores del proyecto» (el dueño y los trabajadores de un trabajo de varios) no ve esta tarjeta también: era la misma lista dos veces. */}
            {!((isOwnJob || isWorkerOnJob) && allContractsData && allContractsData.totalContracts > 1) &&
              ((job.doer && typeof job.doer === "object") ||
              (job.selectedWorkersData &&
                job.selectedWorkersData.length > 0)) && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-6 shadow-sm">
                <h2 className="mb-4 text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Briefcase className="h-5 w-5 text-sky-500" />
                  {job.status === "completed"
                    ? t("jobs.doneBy", "Done by")
                    : t("jobs.workingOnProject", "Working on this project")}
                </h2>

                {/* Single worker (doer) */}
                {job.doer &&
                  typeof job.doer === "object" &&
                  !job.selectedWorkersData?.length && (
                    <Link
                      to={`/profile/${job.doer.id}`}
                      className="flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-700/50 rounded-xl p-2 -m-2 transition-colors"
                    >
                      <AvatarConInicial src={job.doer.avatar ? getImageUrl(job.doer.avatar) : null} nombre={job.doer.name} className="h-12 w-12 rounded-full" />
                      <div className="flex-1">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {job.doer.name || t("common.worker", "Worker")}
                        </p>
                        <div className="flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
                          <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                          <span>
                            {(Number(job.doer.rating) || 0).toFixed(1)} (
                            {job.doer.reviewsCount || 0} reviews)
                          </span>
                        </div>
                      </div>
                      <ExternalLink className="h-4 w-4 text-slate-400" />
                    </Link>
                  )}
                {veLasConfirmaciones() && job.doer && typeof job.doer === "object" && !job.selectedWorkersData?.length && contratoDeTrabajador(job.doer.id) && (() => {
                  const dt = contratoDeTrabajador(job.doer.id)!;
                  return <EstadoDeConfirmaciones className="mt-3" terminoElTrabajador={dt.terminoElTrabajador} acepto={dt.acepto} disputeId={dt.disputeId} contractId={puedeAbrirElContrato(dt.doerId) ? dt.id : null} />;
                })()}

                {/* Multiple workers (team job) */}
                {job.selectedWorkersData &&
                  job.selectedWorkersData.length > 0 && (
                    <div className="space-y-3">
                      {job.selectedWorkersData.map((worker: any) => {
                        const delTrabajador = veLasConfirmaciones() ? contratoDeTrabajador(worker.id) : null;
                        return (
                        <div key={worker.id}>
                        <Link
                          to={`/profile/${worker.id}`}
                          className="flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-700/50 rounded-xl p-2 -m-2 transition-colors"
                        >
                          <AvatarConInicial src={worker.avatar ? getImageUrl(worker.avatar) : null} nombre={worker.name} className="h-10 w-10 rounded-full" />
                          <div className="flex-1">
                            <p className="font-medium text-slate-900 dark:text-white text-sm">
                              {worker.name || t("common.worker", "Worker")}
                            </p>
                            <div className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                              <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                              <span>{(Number(worker.rating) || 0).toFixed(1)}</span>
                            </div>
                          </div>
                          <ExternalLink className="h-4 w-4 text-slate-400" />
                        </Link>
                        {delTrabajador && (
                          <EstadoDeConfirmaciones className="mt-2" terminoElTrabajador={delTrabajador.terminoElTrabajador} acepto={delTrabajador.acepto} disputeId={delTrabajador.disputeId} contractId={puedeAbrirElContrato(delTrabajador.doerId) ? delTrabajador.id : null} />
                        )}
                        </div>
                        );
                      })}
                    </div>
                  )}

                {/* Matrícula del worker — visible solo para el dueño del job */}
                {isOwnJob && job.doer && typeof job.doer === 'object' && job.doer.profession && (() => {
                  const REGULATED = ['gasista','electricista','plomero','maestro_mayor_obras','instalador_aire'];
                  const isReg = REGULATED.includes(job.doer.profession);
                  return (
                    <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide mb-2">{t('jobs.professionalData', 'Datos profesionales')}</p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700 dark:text-slate-300">
                        <span><span className="font-medium">{t('jobs.profession', 'Profesión')}:</span> {job.doer.profession.replace(/_/g,' ')}</span>
                        {isReg && job.doer.licenseNumber && (
                          <span><span className="font-medium">{t('jobs.license', 'Matrícula')}:</span> {job.doer.licenseNumber}</span>
                        )}
                        {isReg && job.doer.licenseCategory && (
                          <span><span className="font-medium">{t('jobs.category', 'Categoría')}:</span> {job.doer.licenseCategory}</span>
                        )}
                        {isReg && job.doer.licenseCertNumber && (
                          <span><span className="font-medium">{t('jobs.certNumber', 'Cert. N°')}:</span> {job.doer.licenseCertNumber}</span>
                        )}
                        {isReg && job.doer.licenseDocumentUrl && (
                          <a href={job.doer.licenseDocumentUrl} target="_blank" rel="noreferrer"
                            className="text-sky-600 dark:text-sky-400 hover:underline font-medium">
                            {t('jobs.viewDocument', 'Ver documento')}
                          </a>
                        )}
                        {isReg && job.doer.licenseDocumentBackUrl && (
                          <a href={job.doer.licenseDocumentBackUrl} target="_blank" rel="noreferrer"
                            className="text-sky-600 dark:text-sky-400 hover:underline font-medium">
                            {t('jobs.viewDocumentBack', 'Ver reverso')}
                          </a>
                        )}
                        {job.doer.licenseVerified && (
                          // Declared, not verified — DOAPP does not check licences
                          // against any official registry yet (see Terms 4.4).
                          <span
                            className="text-amber-600 dark:text-amber-400 font-semibold"
                            title={t('jobs.licenseDeclaredHint', 'El trabajador declaró su matrícula y presentó documentación. DOAPP todavía no la verifica contra los registros oficiales.')}
                          >
                            {t('jobs.licenseDeclared', 'Matrícula declarada')}
                          </span>
                        )}
                      </div>
                      {/* Scope of verification, stated where the hiring decision
                          actually happens — not only buried in the Terms. */}
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 bg-amber-50/60 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800 rounded-lg px-2.5 py-2">
                        {t('jobs.licenseDisclaimer', 'DOAPP verifica la identidad de los trabajadores, pero por el momento no verifica matrículas ni seguros. Estos datos fueron declarados por el trabajador. Si la tarea lo requiere, confirmalos ante el registro oficial correspondiente.')}
                      </p>
                    </div>
                  );
                })()}

                {/* Job status indicator */}
                <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-700">
                  <div
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium ${
                      faltaElContrato
                        ? "bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300"
                        : job.status === "completed"
                        ? "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300"
                        : job.status === "in_progress" && contractData?.status === "awaiting_confirmation"
                          ? "bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300"
                          : job.status === "in_progress" && !(contratoSinEmpezar && horaDeInicioPaso)
                            ? "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300"
                            : "bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300"
                    }`}
                  >
                    {faltaElContrato ? (
                      <>
                        <AlertTriangle className="h-4 w-4" />
                        {AVISO_DE_CONTRATO_FALTANTE.corto}
                      </>
                    ) : job.status === "completed" ? (
                      <>
                        <CheckCircle className="h-4 w-4" />
                        {t("jobs.jobCompleted", "Job completed")}
                      </>
                    ) : job.status === "in_progress" && contractData?.status === "awaiting_confirmation" ? (
                      <>
                        <CheckCircle className="h-4 w-4" />
                        {t("jobs.pillAwaitingConfirmation", "Terminó: falta confirmar")}
                      </>
                    ) : job.status === "in_progress" && contratoSinEmpezar && horaDeInicioPaso ? (
                      <>
                        <Clock className="h-4 w-4" />
                        {t("jobs.pillNotStarted", "Todavía no empezó")}
                      </>
                    ) : job.status === "in_progress" ? (
                      <>
                        <Clock className="h-4 w-4" />
                        {t("status.inProgress", "In progress")}
                      </>
                    ) : (
                      <>
                        <Clock className="h-4 w-4" />
                        {t("jobs.workerAssigned", "Worker assigned")}
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Action Buttons - Only show if positions still available */}
            {!isOwnJob &&
              job.status === "open" &&
              job.doerId !== userId &&
              // For team jobs: show if there are still positions available and user is not already selected
              // For single worker jobs: show if no worker assigned yet
              (job.maxWorkers && job.maxWorkers > 1
                ? (job.selectedWorkers?.length || 0) < job.maxWorkers &&
                  !job.selectedWorkers?.includes(userId || "")
                : !job.doerId) && (
                <div className="space-y-3">
                  <Transicion mostrar={fueInvitada && !hasApplied}>
                    {fueInvitada && !hasApplied && (
                      <p role="note" data-testid="te-invitaron-a-postularte" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-100">
                        <strong>Te invitaron a postularte a este trabajo.</strong> Mirá los detalles y, si te interesa, mandá tu postulación: la invitación no te obliga a nada ni te elige.
                      </p>
                    )}
                  </Transicion>
                  {/* Antes de postularse: es un trabajo de varios trabajadores, el total se reparte y se aclara si puede empezar con menos. */}
                  {!hasApplied && (job.maxWorkers || 1) > 1 && (
                    <p role="note" className="rounded-xl border border-purple-200 bg-purple-50 p-3 text-sm text-purple-900 dark:border-purple-700 dark:bg-purple-900/20 dark:text-purple-100" data-testid="aviso-previo-varios-lugares">
                      Este trabajo es para <strong>{job.maxWorkers} trabajadores</strong> ({job.selectedWorkers?.length || 0} de {job.maxWorkers} elegidos).{" "}
                      {`El total de $${Number(job.price).toLocaleString("es-AR")} se divide entre ellos: cada uno cobra $${precioDeUnLugar(job as any).toLocaleString("es-AR")}. `}
                      {(job as any).partialStartAllowed === false
                        ? `Necesita los ${job.maxWorkers} trabajadores: no empieza hasta cubrir todos los lugares.`
                        : `Puede empezar con menos de ${job.maxWorkers} si el cliente lo confirma. ${textoParaQuienSePostula(job.maxWorkers || 1)}`}{" "}
                      <span data-testid="tu-parte-en-la-ficha">{textoDeTuParte(job as any)}</span>
                    </p>
                  )}
                  {hasApplied ? (
                    <div className="space-y-2">
                      <div className="w-full rounded-xl bg-gradient-to-r from-green-500 to-green-600 px-6 py-3 text-center shadow-lg shadow-green-500/30">
                        <div className="flex items-center justify-center gap-2 text-lg font-semibold text-white">
                          <CheckCircle className="h-5 w-5" />
                          <span>
                            {t(
                              "jobs.alreadyApplied",
                              "You already applied to this job!",
                            )}
                          </span>
                        </div>
                        <p className="text-sm text-green-100 mt-1">
                          {t(
                            "jobs.clientWillReview",
                            "The client will review your proposal soon",
                          )}
                        </p>
                      </div>
                      {/* Cotizar después de postularse: para cualquier cuenta (una sola cuenta para todo), solo si el trabajo acepta contraofertas. */}
                      {aceptaCotizacion(job as any) && (
                        <button
                          onClick={() => {
                            const clientId = typeof job.client === 'object' ? (job.client?.id || job.client?.id) : job.postedBy;
                            navigate(`/quotes/new?recipientId=${clientId}&jobId=${job.id || job.id}`);
                          }}
                          className="w-full flex items-center justify-center gap-2 rounded-xl bg-sky-600 hover:bg-sky-700 px-6 py-3 text-base font-semibold text-white transition-all"
                        >
                          <ClipboardList className="h-5 w-5" />
                          {t("jobs.sendQuote", "Enviar cotización")}
                        </button>
                      )}
                      {myProposalId && myProposalStatus === 'pending' && (
                        <button
                          onClick={() => setConfirmWithdrawOpen(true)}
                          disabled={withdrawing}
                          className="w-full flex items-center justify-center gap-2 rounded-xl border-2 border-red-300 dark:border-red-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 px-6 py-3 text-base font-semibold transition-all disabled:opacity-50"
                        >
                          <XCircle className="h-5 w-5" />
                          {withdrawing
                            ? t("jobs.withdrawing", "Cancelando...")
                            : t("jobs.withdrawApplication", "Cancelar postulación")}
                        </button>
                      )}
                    </div>
                  ) : (user as any)?.suspendedFromApplyingUntil &&
                    new Date((user as any).suspendedFromApplyingUntil) > new Date() ? (
                    // Suspendido por la escalera de cancelaciones: se entera acá,
                    // no con un 403 después de escribir la propuesta.
                    <SuspendedNotice until={(user as any).suspendedFromApplyingUntil} />
                  ) : laHoraDeInicioYaPaso(job.startDate) ? (
                    // Pasada la hora de inicio no se puede contratar: no se ofrece postularse y se dice qué sigue
                    // (informe UX 2026-12-05, hallazgo 17). El servidor lo frena igual.
                    <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200" data-testid="postulacion-fuera-de-hora">
                      {MOTIVO_DE_POSTULACION_FUERA_DE_HORA}
                    </div>
                  ) : (
                    <button
                      onClick={handleApply}
                      disabled={applying || checkingApplication}
                      className="w-full gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-sky-600 px-6 py-3 text-lg font-semibold text-white shadow-lg shadow-sky-500/30 transition-all hover:from-sky-600 hover:to-sky-700 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {applying || checkingApplication ? (
                        <>
                          <Loader2 className="inline h-5 w-5 mr-2 animate-spin" />
                          {checkingApplication
                            ? t("common.verifying", "Verifying...")
                            : t("jobs.applying", "Applying...")}
                        </>
                      ) : user ? (
                        t("jobs.applyToJob", "Apply to job")
                      ) : (
                        t("jobs.loginToApply", "Log in to apply")
                      )}
                    </button>
                  )}
                  {(job as any).allowCounterOffers === false && (
                    <p className="mt-2 text-xs text-center text-amber-600 dark:text-amber-400">
                      {t('jobs.noCounterOffersWarning', '⚠️ Este trabajo no acepta contraofertas: te postulás al precio publicado.')}
                    </p>
                  )}
                  {error && (
                    <p className="text-sm text-red-600 text-center">{error}</p>
                  )}
                </div>
              )}

            {!isOwnJob && job.status === "pending_approval" && (
              <div className="rounded-2xl border border-yellow-300 dark:border-yellow-600 bg-yellow-50 dark:bg-yellow-900/30 p-4">
                <p className="text-sm font-medium text-yellow-700 dark:text-yellow-300">
                  {t(
                    "jobs.pendingApprovalMessage",
                    "This job is pending approval",
                  )}
                </p>
              </div>
            )}

            {isOwnJob && job.status === "pending_approval" && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-yellow-300 dark:border-yellow-600 bg-yellow-50 dark:bg-yellow-900/30 p-4">
                  <p className="text-sm font-medium text-yellow-700 dark:text-yellow-300 mb-2">
                    {t(
                      "jobs.pendingAdminApproval",
                      "Your job is pending admin approval",
                    )}
                  </p>
                  <p className="text-xs text-yellow-600 dark:text-yellow-400">
                    {t(
                      "jobs.canCancelForRefund",
                      "You can cancel now and get a refund of the price (without commission).",
                    )}
                  </p>
                </div>

                {/* Antes de cancelar: pausar y editar. Al pausar aparecen «Publicar» y «Cancelar». */}
                <div className="flex gap-2">
                  <button
                    onClick={handlePauseJob}
                    disabled={actionLoading}
                    className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-60"
                  >
                    {actionLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Pause className="h-4 w-4" />}
                    Pausar
                  </button>
                  <button
                    onClick={handleEditJob}
                    disabled={actionLoading}
                    className="flex-1 flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-60"
                  >
                    <Edit className="h-4 w-4" />
                    Editar
                  </button>
                </div>

                <Transicion mostrar={!!error}>
                {error && (
                  <div className="rounded-2xl border border-red-300 dark:border-red-600 bg-red-50 dark:bg-red-900/30 p-4">
                    <p className="text-sm font-medium text-red-700 dark:text-red-300">
                      {error}
                    </p>
                  </div>
                )}
                </Transicion>
              </div>
            )}

            {/* Trabajador asignado - verificar si ya inició, terminó o no */}
            {!isOwnJob &&
              job.status === "open" &&
              (job.doerId ||
                (job.selectedWorkers && job.selectedWorkers.length > 0)) && (
                <div className="space-y-4">
                  {/* Check if current user is the selected worker */}
                  {job.doerId === userId ||
                  contractData?.doerId === userId ||
                  (userId && job.selectedWorkers?.includes(userId)) ? (
                    // Check if end date has passed (job finished)
                    job.endDate && trabajoYaTermino ? (
                      // Job has finished - show celebration message and confirm button
                      <div className="rounded-2xl border-2 border-emerald-400 dark:border-emerald-500 bg-gradient-to-br from-emerald-50 to-green-50 dark:from-emerald-900/30 dark:to-green-900/30 p-5">
                        <div className="flex items-center gap-3 mb-3">
                          <div className="p-2 bg-emerald-100 dark:bg-emerald-800/50 rounded-full">
                            <CheckCircle className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
                          </div>
                          <div>
                            <p className="text-lg font-bold text-emerald-700 dark:text-emerald-300">
                              {t(
                                "jobs.congratsJobFinished",
                                "Congratulations! Job finished",
                              )}
                            </p>
                            <p className="text-sm text-emerald-600 dark:text-emerald-400">
                              {t("jobs.jobFinishedOn", "El trabajo finalizó el")}{" "}
                              {new Date(job.endDate).toLocaleDateString(
                                "es-AR",
                                {
                                  day: "numeric",
                                  month: "long",
                                  year: "numeric",
                                },
                              )}
                            </p>
                          </div>
                        </div>
                        <p className="text-sm text-emerald-700 dark:text-emerald-300 mb-4">
                          {t(
                            "jobs.confirmNowRequested",
                            "Ahora solo resta confirmar que el trabajo fue finalizado correctamente para proceder con los pagos.",
                          )}
                        </p>

                        {/* Confirmation status - Team jobs show all workers */}
                        {allContractsData &&
                        allContractsData.totalContracts > 1 ? (
                          <div className="bg-white dark:bg-slate-800/50 rounded-xl p-4 mb-4">
                            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                              {t("jobs.confirmationStatusTitle", "Estado de confirmaciones")} (
                              {
                                allContractsData.contracts.filter(
                                  (c) => c.doerConfirmed,
                                ).length
                              }
                              /{allContractsData.totalContracts} {t("jobs.workers", "trabajadores")}):
                            </p>
                            <div className="space-y-2">
                              {allContractsData.contracts.map((c) => (
                                <div
                                  key={c.id}
                                  className="flex items-center justify-between text-sm"
                                >
                                  <span
                                    className={`flex items-center gap-1 ${c.doerConfirmed ? "text-green-600" : "text-slate-400"}`}
                                  >
                                    {c.doerConfirmed ? (
                                      <CheckCircle className="h-4 w-4" />
                                    ) : (
                                      <Clock className="h-4 w-4" />
                                    )}
                                    {c.doerName}
                                  </span>
                                  <Link
                                    to={`/contracts/${c.id}`}
                                    className="text-xs text-sky-600 hover:text-sky-700 dark:text-sky-400 dark:hover:text-sky-300 font-medium"
                                  >
                                    {t("jobs.viewDetails", "Ver →")}
                                  </Link>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : (
                          contractData && (
                            <div className="bg-white dark:bg-slate-800/50 rounded-xl p-4 mb-4">
                              <div className="flex items-center justify-between mb-2">
                                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                  {t(
                                    "jobs.confirmationStatus",
                                    "Confirmation status",
                                  )}
                                  :
                                </p>
                                <Link
                                  to={`/contracts/${contractData.id}`}
                                  className="text-xs text-sky-600 hover:text-sky-700 dark:text-sky-400 dark:hover:text-sky-300 font-medium"
                                >
                                  {t("jobs.viewContract", "Ver contrato →")}
                                </Link>
                              </div>
                              <div className="flex items-center gap-4 text-sm">
                                <span
                                  className={`flex items-center gap-1 ${contractData.doerConfirmed ? "text-green-600" : "text-slate-400"}`}
                                >
                                  {contractData.doerConfirmed ? (
                                    <CheckCircle className="h-4 w-4" />
                                  ) : (
                                    <Clock className="h-4 w-4" />
                                  )}
                                  {t("jobs.yourConfirmation", "Tu confirmación")}
                                </span>
                                <span
                                  className={`flex items-center gap-1 ${contractData.clientConfirmed ? "text-green-600" : "text-slate-400"}`}
                                >
                                  {contractData.clientConfirmed ? (
                                    <CheckCircle className="h-4 w-4" />
                                  ) : (
                                    <Clock className="h-4 w-4" />
                                  )}
                                  {t("jobs.clientConfirmation", "Confirmación del cliente")}
                                </span>
                              </div>
                            </div>
                          )
                        )}

                        {/* Trabajador: recordatorio de confirmar. Quien contrató: «Hubo problemas durante el trabajo». */}
                        {isWorkerOnJob && contractData && !contractData.doerConfirmed && ["in_progress", "awaiting_confirmation"].includes(String(contractData.status)) && <RecordatorioDeConfirmacion className="mb-3" />}
                        {isWorkerOnJob && contractData?.problemaAbierto && ["in_progress", "awaiting_confirmation"].includes(String(contractData.status)) && <AvisoDeProblemaAbierto problema={contractData.problemaAbierto} soyQuienContrato={false} className="mb-3" />}
                        {isOwnJob && contractData && ["in_progress", "awaiting_confirmation"].includes(String(contractData.status)) && <HuboProblemas contractId={String(contractData.id)} problema={contractData.problemaAbierto || null} className="mb-3" />}

                        <div className="flex flex-wrap items-center gap-3">
                          {contractData && !contractData.doerConfirmed && (
                            <button
                              onClick={handleConfirmWork}
                              disabled={confirmingWork}
                              className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-xl shadow-lg shadow-emerald-200 dark:shadow-none transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              {confirmingWork ? (
                                <>
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                  {t("jobs.confirming", "Confirmando...")}
                                </>
                              ) : (
                                <>
                                  <CheckCircle className="h-4 w-4" />
                                  {confirmacionDelFin({ soyQuienTrabaja: true, laOtraParteConfirmo: !!contractData?.clientConfirmed }).boton}
                                </>
                              )}
                            </button>
                          )}
                          {contractData?.doerConfirmed &&
                            !(
                              allContractsData?.allCompleted ??
                              contractData?.clientConfirmed
                            ) && (
                              <div className="px-4 py-2 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 rounded-xl text-sm">
                                {allContractsData &&
                                allContractsData.totalContracts > 1
                                  ? `${t("jobs.waitingConfirmations", "Esperando confirmaciones")} (${allContractsData.contracts.filter((c) => c.doerConfirmed && c.clientConfirmed).length}/${allContractsData.totalContracts} ${t("common.completed", "completos")})...`
                                  : t(
                                      "jobs.waitingClientConfirmation",
                                      "Waiting for client confirmation...",
                                    )}
                              </div>
                            )}
                          {(allContractsData?.allCompleted ??
                            (contractData?.doerConfirmed &&
                              contractData?.clientConfirmed)) && (
                            <div className="px-4 py-2 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 rounded-xl text-sm font-medium">
                              ✅ {t(
                                "jobs.allConfirmedPaymentsWillBeReleased",
                                "Todos confirmaron - Los pagos serán liberados a los trabajadores",
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    ) : faltaElContrato ? null : new Date(job.startDate) <= new Date() ? (
                      // Job has started but not finished - show "in progress" message
                      <div className="rounded-2xl border border-green-300 dark:border-green-600 bg-green-50 dark:bg-green-900/30 p-4">
                        <div className="flex items-center gap-2 mb-2">
                          <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400" />
                          <p className="text-sm font-semibold text-green-700 dark:text-green-300">
                            🔧 {t("jobs.jobInProgress", "Trabajo en marcha")}
                          </p>
                        </div>
                        {job.endDate && (
                          <>
                            <p className="text-sm text-green-600 dark:text-green-400 mt-2">
                              {t("jobs.jobWillEndOn", "El trabajo terminará el")}{" "}
                              {new Date(job.endDate).toLocaleDateString(
                                "es-AR",
                                {
                                  day: "numeric",
                                  month: "long",
                                  year: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                },
                              )}
                            </p>
                            <div className="mt-3 p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-lg">
                              <div className="flex items-start gap-2">
                                <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
                                <p className="text-sm text-amber-700 dark:text-amber-300">
                                  {t(
                                    "jobs.confirmButtonWillEnable",
                                    "The confirm completion button will be enabled when the job end time arrives for both parties.",
                                  )}
                                </p>
                              </div>
                            </div>
                          </>
                        )}
                        <div className="flex flex-wrap items-center gap-3 mt-3">
                          <Link
                            to="/my-jobs?tab=applied&view=calendar"
                            className="inline-flex items-center gap-2 px-3 py-1.5 bg-green-100 dark:bg-green-800/50 text-green-700 dark:text-green-300 text-sm font-medium rounded-lg hover:bg-green-200 dark:hover:bg-green-700/50 transition-colors"
                          >
                            <Calendar className="h-4 w-4" />
                            {t("jobs.viewInCalendar", "Ver en Calendario")}
                          </Link>
                        </div>
                      </div>
                    ) : (
                      // Job hasn't started yet - show "selected" message
                      <div className="rounded-2xl border border-blue-300 dark:border-blue-600 bg-blue-50 dark:bg-blue-900/30 p-4">
                        <div className="flex items-center gap-2 mb-2">
                          <CheckCircle className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                          <p className="text-sm font-semibold text-blue-700 dark:text-blue-300">
                            {t(
                              "jobs.youWereSelected",
                              "You were selected for this job!",
                            )}
                          </p>
                        </div>
                        <p className="text-sm text-blue-600 dark:text-blue-400 mt-2">
                          {t("jobs.jobWillStartOn", "El trabajo iniciará el")}{" "}
                          {new Date(job.startDate).toLocaleDateString("es-AR", {
                            day: "numeric",
                            month: "long",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                        <div className="flex flex-wrap items-center gap-3 mt-3">
                          <Link
                            to="/my-jobs?tab=applied&view=calendar"
                            className="inline-flex items-center gap-2 px-3 py-1.5 bg-blue-100 dark:bg-blue-800/50 text-blue-700 dark:text-blue-300 text-sm font-medium rounded-lg hover:bg-blue-200 dark:hover:bg-blue-700/50 transition-colors"
                          >
                            <Calendar className="h-4 w-4" />
                            {t("jobs.viewInCalendar", "Ver en Calendario")}
                          </Link>
                        </div>
                      </div>
                    )
                  ) : (job.selectedWorkers?.length || 0) >=
                    (job.maxWorkers || 1) ? (
                    // Solo mostrar "ya tiene profesional" si TODOS los puestos están ocupados
                    <div className="rounded-2xl border border-blue-300 dark:border-blue-600 bg-blue-50 dark:bg-blue-900/30 p-4">
                      <p className="text-sm font-medium text-blue-700 dark:text-blue-300">
                        {job.maxWorkers === 1
                          ? t(
                              "jobs.hasAssignedProfessional",
                              "This job already has an assigned professional",
                            )
                          : t(
                              "jobs.hasAllProfessionals",
                              "This job already has all {{count}} professionals assigned",
                              { count: job.maxWorkers },
                            )}
                      </p>
                      <p className="text-xs text-blue-600 dark:text-blue-400 mt-1">
                        {t('jobs.willStartOnShort', 'Iniciará el')}{" "}
                        {new Date(job.startDate).toLocaleDateString("es-AR", {
                          day: "numeric",
                          month: "long",
                        })}
                      </p>
                    </div>
                  ) : null}
                </div>
              )}

            {!isOwnJob &&
              job.status === "in_progress" &&
              (job.doerId ||
                (job.selectedWorkers && job.selectedWorkers.length > 0)) && (
                <div className="space-y-4">
                  {/* Check if current user is one of the selected workers */}
                  {contractData?.doerId === userId ||
                  job.doerId === userId ||
                  (userId && job.selectedWorkers?.includes(userId)) ? (
                    <>
                      {/* Check if job has finished (endDate passed) */}
                      {job.endDate && trabajoYaTermino ? (
                        // Job has finished - show celebration message and confirm button
                        <div className="rounded-2xl border-2 border-emerald-400 dark:border-emerald-500 bg-gradient-to-br from-emerald-50 to-green-50 dark:from-emerald-900/30 dark:to-green-900/30 p-5">
                          <div className="flex items-center gap-3 mb-3">
                            <div className="p-2 bg-emerald-100 dark:bg-emerald-800/50 rounded-full">
                              <CheckCircle className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
                            </div>
                            <div>
                              <p className="text-lg font-bold text-emerald-700 dark:text-emerald-300">
                                {t(
                                  "jobs.congratsJobFinished",
                                  "Congratulations! Job finished",
                                )}
                              </p>
                              <p className="text-sm text-emerald-600 dark:text-emerald-400">
                                {t("jobs.jobFinishedOn", "El trabajo finalizó el")}{" "}
                                {new Date(job.endDate).toLocaleDateString(
                                  "es-AR",
                                  {
                                    day: "numeric",
                                    month: "long",
                                    year: "numeric",
                                  },
                                )}
                              </p>
                            </div>
                          </div>
                          <p className="text-sm text-emerald-700 dark:text-emerald-300 mb-4">
                            {t(
                              "jobs.confirmToRelease",
                              "Now just confirm that the job was completed correctly to proceed with payments.",
                            )}
                          </p>

                          {/* Confirmation status - Team jobs show all workers */}
                          {allContractsData &&
                          allContractsData.totalContracts > 1 ? (
                            <div className="bg-white dark:bg-slate-800/50 rounded-xl p-4 mb-4">
                              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                                Estado de confirmaciones (
                                {
                                  allContractsData.contracts.filter(
                                    (c) => c.doerConfirmed,
                                  ).length
                                }
                                /{allContractsData.totalContracts}{" "}
                                trabajadores):
                              </p>
                              <div className="space-y-2">
                                {allContractsData.contracts.map((c) => (
                                  <div
                                    key={c.id}
                                    className="flex items-center justify-between text-sm"
                                  >
                                    <span
                                      className={`flex items-center gap-1 ${c.doerConfirmed ? "text-green-600" : "text-slate-400"}`}
                                    >
                                      {c.doerConfirmed ? (
                                        <CheckCircle className="h-4 w-4" />
                                      ) : (
                                        <Clock className="h-4 w-4" />
                                      )}
                                      {c.doerName}
                                    </span>
                                    <Link
                                      to={`/contracts/${c.id}`}
                                      className="text-xs text-sky-600 hover:text-sky-700 dark:text-sky-400 dark:hover:text-sky-300 font-medium"
                                    >
                                      Ver →
                                    </Link>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ) : (
                            contractData && (
                              <div className="bg-white dark:bg-slate-800/50 rounded-xl p-4 mb-4">
                                <div className="flex items-center justify-between mb-2">
                                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                    {t(
                                      "jobs.confirmationStatus",
                                      "Confirmation status",
                                    )}
                                    :
                                  </p>
                                  <Link
                                    to={`/contracts/${contractData.id}`}
                                    className="text-xs text-sky-600 hover:text-sky-700 dark:text-sky-400 dark:hover:text-sky-300 font-medium"
                                  >
                                    {t("jobs.viewContract", "Ver contrato →")}
                                  </Link>
                                </div>
                                <div className="flex items-center gap-4 text-sm">
                                  <span
                                    className={`flex items-center gap-1 ${contractData.doerConfirmed ? "text-green-600" : "text-slate-400"}`}
                                  >
                                    {contractData.doerConfirmed ? (
                                      <CheckCircle className="h-4 w-4" />
                                    ) : (
                                      <Clock className="h-4 w-4" />
                                    )}
                                    {t(
                                      "jobs.yourConfirmation",
                                      "Your confirmation",
                                    )}
                                  </span>
                                  <span
                                    className={`flex items-center gap-1 ${contractData.clientConfirmed ? "text-green-600" : "text-slate-400"}`}
                                  >
                                    {contractData.clientConfirmed ? (
                                      <CheckCircle className="h-4 w-4" />
                                    ) : (
                                      <Clock className="h-4 w-4" />
                                    )}
                                    {t(
                                      "jobs.clientConfirmation",
                                      "Client confirmation",
                                    )}
                                  </span>
                                </div>
                              </div>
                            )
                          )}

                          <div className="flex flex-wrap items-center gap-3">
                            {contractData && !contractData.doerConfirmed && (
                              <button
                                onClick={handleConfirmWork}
                                disabled={confirmingWork}
                                className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-xl shadow-lg shadow-emerald-200 dark:shadow-none transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                              >
                                {confirmingWork ? (
                                  <>
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                    Confirmando...
                                  </>
                                ) : (
                                  <>
                                    <CheckCircle className="h-4 w-4" />
                                    {confirmacionDelFin({ soyQuienTrabaja: true, laOtraParteConfirmo: !!contractData?.clientConfirmed }).boton}
                                  </>
                                )}
                              </button>
                            )}
                            {contractData?.doerConfirmed &&
                              !(
                                allContractsData?.allCompleted ??
                                contractData?.clientConfirmed
                              ) && (
                                <div className="px-4 py-2 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 rounded-xl text-sm">
                                  {allContractsData &&
                                  allContractsData.totalContracts > 1
                                    ? `Esperando confirmaciones (${allContractsData.contracts.filter((c) => c.doerConfirmed && c.clientConfirmed).length}/${allContractsData.totalContracts} completos)...`
                                    : t(
                                        "jobs.waitingClientConfirmation",
                                        "Waiting for client confirmation...",
                                      )}
                                </div>
                              )}
                            {(allContractsData?.allCompleted ??
                              (contractData?.doerConfirmed &&
                                contractData?.clientConfirmed)) && (
                              <div className="px-4 py-2 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 rounded-xl text-sm font-medium">
                                {t(
                                  "jobs.allConfirmedPaymentsReleased",
                                  "All confirmed - Payments will be released to workers",
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      ) : faltaElContrato ? null : (
                        // Job is still in progress
                        <div className="rounded-2xl border border-green-300 dark:border-green-600 bg-green-50 dark:bg-green-900/30 p-4">
                          <div className="flex items-center gap-2 mb-2">
                            <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400" />
                            <p className="text-sm font-semibold text-green-700 dark:text-green-300">
                              {t("jobs.workInProgress", "Work in progress")}
                            </p>
                          </div>
                          {job.endDate && (
                            <>
                              <p className="text-sm text-green-600 dark:text-green-400 mt-2">
                                {t("jobs.jobWillEndOn", "El trabajo terminará el")}{" "}
                                {new Date(job.endDate).toLocaleDateString(
                                  "es-AR",
                                  {
                                    day: "numeric",
                                    month: "long",
                                    year: "numeric",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  },
                                )}
                              </p>
                              <div className="mt-3 p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-lg">
                                <div className="flex items-start gap-2">
                                  <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
                                  <p className="text-sm text-amber-700 dark:text-amber-300">
                                    {t(
                                      "jobs.confirmButtonWillEnable",
                                      "The confirm completion button will be enabled when the job end time arrives for both parties.",
                                    )}
                                  </p>
                                </div>
                              </div>
                            </>
                          )}
                          <div className="flex flex-wrap items-center gap-3 mt-3">
                            <Link
                              to="/my-jobs?tab=applied&view=calendar"
                              className="inline-flex items-center gap-2 px-3 py-1.5 bg-green-100 dark:bg-green-800/50 text-green-700 dark:text-green-300 text-sm font-medium rounded-lg hover:bg-green-200 dark:hover:bg-green-700/50 transition-colors"
                            >
                              <Calendar className="h-4 w-4" />
                              {t("jobs.viewInCalendar", "View in Calendar")}
                            </Link>
                          </div>
                        </div>
                      )}

                      {/* Pairing Code Display for Worker - only show if job not finished */}
                      {contractData?.pairingCode &&
                        !(
                          job.endDate && new Date(job.endDate) <= new Date()
                        ) && (
                          <div className="bg-gradient-to-r from-purple-50 to-indigo-50 dark:from-purple-900/20 dark:to-indigo-900/20 rounded-2xl p-5 border-2 border-purple-200 dark:border-purple-700 shadow-md">
                            <div className="flex items-start gap-4">
                              <div className="p-3 bg-purple-100 dark:bg-purple-900/50 rounded-lg">
                                <Key className="h-6 w-6 text-purple-600 dark:text-purple-400" />
                              </div>
                              <div className="flex-1">
                                <h4 className="font-bold text-purple-900 dark:text-purple-100 text-lg mb-1">
                                  {t("jobs.pairingCode", "Pairing Code")}
                                </h4>
                                <p className="text-sm text-purple-700 dark:text-purple-300 mb-3">
                                  {t(
                                    "jobs.showCodeToClient",
                                    "Show this code to the client when you arrive at the work location",
                                  )}
                                </p>
                                <div className="flex items-center gap-3">
                                  <div className="flex-1 bg-white dark:bg-slate-800 rounded-lg p-3 border-2 border-purple-300 dark:border-purple-600">
                                    <p className="text-2xl font-mono font-bold text-purple-700 dark:text-purple-300 text-center tracking-widest">
                                      {contractData?.pairingCode}
                                    </p>
                                  </div>
                                  <button
                                    onClick={handleCopyPairingCode}
                                    className="p-3 bg-purple-100 dark:bg-purple-900/50 hover:bg-purple-200 dark:hover:bg-purple-800/50 rounded-lg transition-colors"
                                    title={t("common.copyCode", "Copy code")}
                                  >
                                    {copiedPairingCode ? (
                                      <Check className="h-5 w-5 text-green-600 dark:text-green-400" />
                                    ) : (
                                      <Copy className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                                    )}
                                  </button>
                                </div>
                                {copiedPairingCode && (
                                  <p className="text-sm text-green-600 dark:text-green-400 mt-2">
                                    {t("common.codeCopied", "Code copied!")}
                                  </p>
                                )}
                                {contractData?.pairingExpiry && (
                                  <p className="text-xs text-purple-600 dark:text-purple-400 mt-2">
                                    {t("common.expires", "Expires")}:{" "}
                                    {new Date(
                                      contractData?.pairingExpiry,
                                    ).toLocaleString("es-AR")}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                    </>
                  ) : (job.selectedWorkers?.length || 0) >=
                    (job.maxWorkers || 1) ? (
                    // Solo mostrar mensaje si todos los puestos están ocupados
                    <div className="rounded-2xl border border-blue-300 dark:border-blue-600 bg-blue-50 dark:bg-blue-900/30 p-4">
                      <p className="text-sm font-medium text-blue-700 dark:text-blue-300">
                        🔧 Este trabajo ya tiene{" "}
                        {job.maxWorkers === 1
                          ? "un profesional asignado"
                          : `los ${job.maxWorkers} profesionales asignados`}
                      </p>
                    </div>
                  ) : null}
                </div>
              )}

            {!isOwnJob &&
              (job.status === "completed" ||
                job.status === "cancelled" ||
                job.status === "paused" ||
                job.status === "suspended") && (
                <div
                  className={`rounded-2xl border p-4 ${
                    job.status === "cancelled"
                      ? "border-red-300 dark:border-red-600 bg-red-50 dark:bg-red-900/30"
                      : job.status === "paused"
                        ? job.pendingNewPrice
                          ? "border-blue-300 dark:border-blue-600 bg-blue-50 dark:bg-blue-900/30"
                          : "border-amber-300 dark:border-amber-600 bg-amber-50 dark:bg-amber-900/30"
                        : job.status === "suspended"
                          ? "border-orange-300 dark:border-orange-600 bg-orange-50 dark:bg-orange-900/30"
                          : "border-green-300 dark:border-green-600 bg-green-50 dark:bg-green-900/30"
                  }`}
                >
                  <p
                    className={`text-sm font-medium ${
                      job.status === "cancelled"
                        ? "text-red-700 dark:text-red-300"
                        : job.status === "paused"
                          ? job.pendingNewPrice
                            ? "text-blue-700 dark:text-blue-300"
                            : "text-amber-700 dark:text-amber-300"
                          : job.status === "suspended"
                            ? "text-orange-700 dark:text-orange-300"
                            : "text-green-700 dark:text-green-300"
                    }`}
                  >
                    {job.status === "cancelled" &&
                      t("jobs.listingCancelled", "This listing was cancelled")}
                    {job.status === "completed" && (
                      <>
                        {t("jobs.jobWasCompleted", "This job was completed")}
                        {job.category && (
                          <span className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-sky-100 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300">
                            {getCategoryById(job.category)?.icon}{" "}
                            {getCategoryById(job.category)?.label ||
                              job.category}
                          </span>
                        )}
                      </>
                    )}
                    {job.status === "paused" &&
                      (job.pendingNewPrice
                        ? t(
                            "jobs.updatingBudget",
                            "This job is updating its budget",
                          )
                        : t("jobs.jobPaused", "This job is paused"))}
                    {job.status === "suspended" &&
                      t(
                        "jobs.jobSuspendedNoEndDate",
                        "This job is suspended due to missing end date",
                      )}
                  </p>
                  {job.status === "cancelled" && job.cancellationReason && (
                    <div className="mt-3 p-3 bg-red-100 dark:bg-red-950/50 rounded-lg border border-red-200 dark:border-red-800">
                      <p className="text-xs text-red-600 dark:text-red-400 font-medium mb-1">
                        {t("jobs.cancellationReason", "Cancellation reason")}:
                      </p>
                      <p className="text-sm text-red-700 dark:text-red-200">
                        {job.cancellationReason}
                      </p>
                    </div>
                  )}
                  {job.status === "cancelled" && job.cancelledAt && (
                    <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                      Cancelado el{" "}
                      {new Date(job.cancelledAt).toLocaleDateString("es-AR", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                    </p>
                  )}
                  {/* Compartir el trabajo terminado: primero se verifica si ya lo compartió */}
                  {job.status === "completed" && isWorkerOnJob && (
                    <OfertaDeCompartir jobId={String(job.id)} compartidos={compartidos} className="mt-4" />
                  )}
                </div>
              )}

            {isOwnJob && isDraft && (
              <div className="space-y-3">
                {/* Una reprogramación se puede pagar con el saldo vinculado a esta publicación, sin salir de acá */}
                {job.status === "pending_payment" && (
                  <PagarConSaldoDelTrabajo
                    token={token}
                    jobId={String(job.id)}
                    precio={Number(job.price) || 0}
                    alPagar={(mensaje) => {
                      notify(mensaje, "success");
                      setRefreshKey((k) => k + 1);
                    }}
                  />
                )}
                <button
                  onClick={() => navigate(`/jobs/${job.id}/payment`)}
                  className="w-full gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 px-6 py-3 text-lg font-semibold text-white shadow-lg shadow-orange-500/30 transition-all hover:from-orange-600 hover:to-orange-700"
                >
                  {t("jobs.payAndPublish", "Pay and Publish")}
                </button>
                <div className="rounded-2xl border border-yellow-600 bg-yellow-900/30 p-4">
                  <p className="text-sm font-medium text-yellow-300">
                    {t(
                      "jobs.draftPayToPublish",
                      "This job is a draft. Complete the payment to publish it.",
                    )}
                  </p>
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={handleEditJob}
                    className="flex-1 flex items-center justify-center gap-2 rounded-xl border border-sky-600 bg-transparent px-4 py-2 text-sm font-semibold text-sky-400 transition-colors hover:bg-sky-900/30"
                  >
                    <Edit className="h-4 w-4" />
                    {t("common.edit", "Edit")}
                  </button>
                  <button
                    onClick={() => setShowDeleteModal(true)}
                    className="flex items-center justify-center gap-2 rounded-xl border border-red-600 bg-transparent px-4 py-2 text-sm font-semibold text-red-400 transition-colors hover:bg-red-900/30"
                  >
                    <Trash2 className="h-4 w-4" />
                    {t("common.delete", "Delete")}
                  </button>
                </div>
              </div>
            )}

            {isOwnJob &&
              !isDraft &&
              (job.status === "open" ||
                (job.status === "in_progress" && !job.doerId)) &&
              /* Solo mostrar postulados si aún hay vacantes disponibles */
              (job.selectedWorkers?.length || 0) < (job.maxWorkers || 1) && (
                <div className="space-y-4" ref={proposalsSectionRef}>
                  {/* New proposal real-time alert */}
                  {newProposalAlert && (
                    <div className="bg-green-900/30 border border-green-600 rounded-xl p-4 flex items-center gap-3 animate-pulse">
                      <Bell className="h-5 w-5 text-green-400" />
                      <span className="text-green-300 font-medium">
                        {newProposalAlert}
                      </span>
                      <button
                        onClick={() => setNewProposalAlert(null)}
                        className="ml-auto text-green-400 hover:text-green-200"
                      >
                        ✕
                      </button>
                    </div>
                  )}

                  {/* Postulados Section */}
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                        <Users className="h-5 w-5 text-sky-500 dark:text-sky-400" />
                        {t("jobs.applicants", "Applicants")} ({proposals.length}
                        )
                      </h3>
                      {proposals.length > 0 && (
                        <div className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400">
                          <AlertTriangle className="h-4 w-4" />
                          <span>{getTimeUntilAutoSelect()}</span>
                        </div>
                      )}
                    </div>

                    {loadingProposals ? (
                      <div className="flex items-center justify-center py-8">
                        <Loader2 className="h-6 w-6 animate-spin text-sky-500 dark:text-sky-400" />
                      </div>
                    ) : proposals.length === 0 ? (
                      <div className="text-center py-6">
                        <Users className="h-10 w-10 text-slate-400 dark:text-slate-500 mx-auto mb-2" />
                        <p className="text-slate-500 dark:text-slate-400 text-sm">
                          {t("jobs.detail.noApplicants")}
                        </p>
                        <p className="text-slate-400 dark:text-slate-500 text-xs mt-1">
                          {t("jobs.detail.applicantsWillAppear")}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {/* Auto-selection warning */}
                        <div className="rounded-lg border border-amber-300 dark:border-amber-600/50 bg-amber-50 dark:bg-amber-900/20 p-3">
                          <p className="text-xs text-amber-700 dark:text-amber-300">
                            <AlertTriangle className="inline h-3 w-3 mr-1" />
                            {t(
                              "jobs.autoSelectWarning",
                              "If you don't select a worker 24h before the start, the first applicant will be automatically assigned.",
                            )}
                          </p>
                        </div>

                        {/* Consejos antes de seleccionar trabajador */}
                        <div className="rounded-lg border border-sky-200 dark:border-sky-700/50 bg-sky-50 dark:bg-sky-900/20 p-3">
                          <p className="text-xs font-semibold text-sky-800 dark:text-sky-200 mb-1 flex items-center gap-1.5">
                            <span>💡</span> {t("jobs.detail.beforeSelectTitle", "Consejos antes de seleccionar trabajador")}
                          </p>
                          <ul className="space-y-1 text-xs text-sky-700 dark:text-sky-300">
                            <li className="flex items-start gap-1.5"><span className="mt-0.5">⭐</span><span>{t("jobs.detail.beforeSelectReviewProfile", "Revisá el perfil y las reseñas del trabajador antes de seleccionarlo.")}</span></li>
                          </ul>
                        </div>

                        {/* Spec 008 (T15): filtrar postulados y ofertas por puntaje, profesión y precio. */}
                        {proposals.length > 1 && (
                          <FiltrosDePostulaciones
                            filtros={filtrosPost}
                            alCambiar={setFiltrosPost}
                            profesiones={profesionesDe(proposals)}
                            mostrando={filtrarPostulaciones(proposals, job as any, filtrosPost).length}
                            total={proposals.length}
                          />
                        )}
                        {proposals.length > 1 && filtrarPostulaciones(proposals, job as any, filtrosPost).length === 0 && (
                          <p className="py-4 text-center text-sm text-slate-500 dark:text-slate-400" data-testid="filtros-sin-resultados">Nadie cumple estos filtros.</p>
                        )}

                        {filtrarPostulaciones(proposals, job as any, filtrosPost).map((proposal: any) => {
                          // Contraoferta = precio distinto del publicado PARA ESE LUGAR (en un trabajo de 2 lugares, pedir la mitad no lo es). Se calcula acá y no solo con la marca guardada: las anteriores quedaron mal marcadas.
                          const isOffer = proposal.proposedPrice !== undefined && proposal.proposedPrice !== null ? esContraoferta(job, proposal.proposedPrice) : !!proposal.isCounterOffer;
                          return (
                          <div
                            key={proposal.id}
                            data-testid="tarjeta-de-postulacion"
                            className={`rounded-xl border p-4 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors ${
                              isOffer
                                ? "border-orange-300 dark:border-orange-600 bg-orange-50 dark:bg-orange-900/20"
                                : "border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-700/50"
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              {/* Avatar - Clickeable */}
                              <Link
                                to={`/profile/${proposal.freelancer?.id || proposal.freelancerId}`}
                                className="shrink-0"
                              >
                                <AvatarConInicial src={proposal.freelancer?.avatar ? getImageUrl(proposal.freelancer?.avatar) : null} nombre={proposal.freelancer?.name} className="h-12 w-12 rounded-full ring-2 ring-slate-300 dark:ring-slate-600 hover:ring-sky-500 transition-colors" />
                              </Link>

                              {/* Info */}
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <Link
                                    to={`/profile/${proposal.freelancer?.id || proposal.freelancerId}`}
                                    className="font-semibold text-slate-900 dark:text-white hover:text-sky-500 dark:hover:text-sky-400 transition-colors"
                                  >
                                    {proposal.freelancer?.name ||
                                      t("common.user", "User")}
                                  </Link>
                                  <ExternalLink className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                                  {/* Job Code Badge */}
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-100 dark:bg-sky-900/40 text-xs font-mono font-bold text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-700">
                                    <Key className="h-3 w-3" />#
                                    {codigoDelTrabajo(job.id)}
                                  </span>
                                  {/* Marca de cancelaciones (T&C 9.4): justo donde el cliente elige */}
                                  <CancellationMark until={(proposal.freelancer as any)?.cancellationMarkUntil} compact />
                                </div>
                                <div className="flex items-center gap-3 text-sm text-slate-500 dark:text-slate-400 mt-1">
                                  <span className="flex items-center gap-1">
                                    <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                                    {mostrarRating(proposal.freelancer?.rating, proposal.freelancer?.reviewsCount).texto}
                                  </span>
                                  <span>•</span>
                                  <span>
                                    {proposal.freelancer?.completedJobs || 0}{" "}
                                    {t("common.jobs", "jobs")}
                                  </span>
                                  {/* Profesión y matrícula del postulante */}
                                  {proposal.freelancer?.profession && (
                                    <>
                                      <span>•</span>
                                      <span className="text-sky-600 dark:text-sky-400 font-medium">
                                        {proposal.freelancer.profession.replace(/_/g, ' ')}
                                      </span>
                                      {proposal.freelancer.licenseNumber && (
                                        <span className="text-xs bg-sky-100 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300 px-1.5 py-0.5 rounded font-mono">
                                          Mat. {proposal.freelancer.licenseNumber}
                                        </span>
                                      )}
                                      {proposal.freelancer.licenseVerified && (
                                        // A bare green ✓ read as "DOAPP verified this".
                                        // It is only a declaration until the official
                                        // registry check exists (see Terms 4.4).
                                        <span
                                          className="text-xs text-amber-600 dark:text-amber-400 font-medium"
                                          title={t('jobs.licenseDeclaredHint', 'El trabajador declaró su matrícula y presentó documentación. DOAPP todavía no la verifica contra los registros oficiales.')}
                                        >
                                          {t('jobs.licenseDeclaredShort', 'declarada')}
                                        </span>
                                      )}
                                    </>
                                  )}
                                </div>

                                {/* Monto propuesto */}
                                <div className="mt-3 flex items-center gap-2 flex-wrap">
                                  <div
                                    className={`px-5 py-3 rounded-xl text-lg font-bold flex items-center gap-1.5 ${
                                      isOffer
                                        ? "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border-2 border-amber-400 dark:border-amber-600"
                                        : "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 border-2 border-green-400 dark:border-green-600"
                                    }`}
                                  >
                                    <DollarSign className="inline h-5 w-5" />
                                    {(proposal.proposedPrice || job.price)?.toLocaleString("es-AR")}{" "}
                                    ARS
                                  </div>
                                  {isOffer && (
                                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500 text-white">
                                      {t("jobs.counterOffer", "Contraoferta")}
                                    </span>
                                  )}
                                  {!isOffer && (
                                    <span className="text-xs text-slate-500 dark:text-slate-400">
                                      {(job.maxWorkers || 1) > 1 ? `precio publicado para un lugar (el total se reparte entre ${job.maxWorkers})` : ""}
                                    </span>
                                  )}
                                  {!isOffer && proposal.proposedPrice === job.price && (
                                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-green-500 text-white">
                                      {t("jobs.acceptedOriginalPrice", "Precio original")}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Action Buttons */}
                              <div className="shrink-0 flex items-center gap-2">
                                {/* Message Button */}
                                <button
                                  onClick={() =>
                                    handleMessageProposal(proposal)
                                  }
                                  disabled={messagingProposal === proposal.id}
                                  className="flex items-center gap-1 px-3 py-2 bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50"
                                  title={t("chat.sendMessage")}
                                >
                                  {messagingProposal === proposal.id ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : (
                                    <MessageSquare className="h-4 w-4" />
                                  )}
                                </button>

                                {/* Select / Aceptar Button */}
                                {proposal.status === "pending" ? (
                                  <button
                                    onClick={() => openSelectConfirmModal(proposal)}
                                    disabled={selectingWorker === proposal.id}
                                    className={`flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white rounded-lg transition-colors disabled:opacity-50 ${isOffer ? "bg-amber-500 hover:bg-amber-600" : "bg-green-600 hover:bg-green-700"}`}
                                  >
                                    {selectingWorker === proposal.id ? (
                                      <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                      <>
                                        <CheckCircle className="h-4 w-4" />
                                        {isOffer
                                          ? t("common.accept", "Aceptar")
                                          : t("common.select", "Seleccionar")}
                                      </>
                                    )}
                                  </button>
                                ) : proposal.status === "approved" ? (
                                  <span className="flex items-center gap-1 px-3 py-2 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 text-sm font-medium rounded-lg border border-green-300 dark:border-green-600">
                                    <CheckCircle className="h-4 w-4" />
                                    {t("status.selected", "Selected")}
                                  </span>
                                ) : proposal.status === "rejected" ? (
                                  <span className="flex items-center gap-1 px-3 py-2 bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 text-sm font-medium rounded-lg border border-red-300 dark:border-red-600">
                                    {t("status.rejected", "Rejected")}
                                  </span>
                                ) : null}
                              </div>
                            </div>

                            {/* Cover Letter Preview */}
                            {proposal.coverLetter && (
                              <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 line-clamp-2">
                                "{proposal.coverLetter}"
                              </p>
                            )}

                            {/* Quote badge if worker applied with quote */}
                            {proposal.quote && (
                              <div className="mt-3 flex items-center gap-2 flex-wrap">
                                <Link
                                  to={`/quotes/${proposal.quote.id}`}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-900/30 border border-sky-200 dark:border-sky-700 text-sm font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 transition-colors"
                                >
                                  <ClipboardList className="h-4 w-4" />
                                  {t('jobs.viewQuoteNumber', 'Ver cotización #{{number}}', { number: proposal.quote.quoteNumber })}
                                  <span className="text-sky-600 dark:text-sky-400 font-semibold">
                                    · ${Number(proposal.quote.total).toLocaleString('es-AR')} ARS
                                  </span>
                                </Link>
                              </div>
                            )}
                            {proposal.quote && <DetalleDeCotizacion cotizacion={proposal.quote} />}

                            {/* View Full Proposal Link for Counter-offers */}
                            {proposal.isCounterOffer && (
                              <Link
                                to={`/proposals/${proposal.id}`}
                                className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-orange-600 dark:text-orange-400 hover:text-orange-700 dark:hover:text-orange-300"
                              >
                                {t(
                                  "jobs.viewCounterOfferDetail",
                                  "View counter-offer detail",
                                )}
                                <ExternalLink className="h-3.5 w-3.5" />
                              </Link>
                            )}
                          </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Personas que podrían hacer el trabajo, para invitarlas a postularse (pedido del dueño, 2026-12-10). Solo con el trabajo abierto y lugares libres. */}
                  <TrabajadoresSugeridos jobId={String(job.id)} />

                  <Transicion mostrar={!!error}>
                  {error && (
                    <div className="rounded-2xl border border-red-600 bg-red-900/30 p-4">
                      <p className="text-sm font-medium text-red-300">
                        {error}
                      </p>
                    </div>
                  )}
                  </Transicion>

                  <div className="rounded-2xl border border-sky-300 dark:border-sky-600 bg-white dark:bg-sky-900/30 p-4">
                    <p className="text-sm font-medium text-sky-700 dark:text-sky-300">
                      ✅ {t("jobs.actions.publishedReceiving")}
                    </p>
                  </div>
                </div>
              )}
            {/* Las acciones de quien publicó (presupuesto, pausar, cancelar, soporte) NO dependen de que queden lugares libres: estaban dentro del bloque de
                postulantes y desaparecían al elegir a alguien (2026-11-28). Lo que no se puede en un estado se muestra apagado con el motivo. */}
            {isOwnJob && !isDraft && !["completed", "cancelled"].includes(job.status) && (
              <div className="relative">
                <button
                  onClick={() => setShowActionsMenu(!showActionsMenu)}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-slate-700 hover:bg-slate-600 dark:bg-slate-600 dark:hover:bg-slate-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors"
                >
                  <MoreVertical className="h-4 w-4" />
                  {t("jobs.actions.actions")}
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${showActionsMenu ? "rotate-180" : ""}`}
                  />
                </button>

                <JobActionsMenu
                  open={showActionsMenu}
                  loading={actionLoading}
                  canPause={canPauseJob() && job.status === "open"}
                  canCancel={canCancelJob()}
                  onChangeBudget={() => setShowBudgetModal(true)}
                  motivoSinCambioDePresupuesto={bloqueoDelPresupuesto({ status: job.status, publicationPaid: (job as any).publicationPaid, startDate: job.startDate, hayAlguienElegido: ((job as any).selectedWorkers?.length ?? 0) > 0 || Boolean((job as any).doer) })?.mensaje ?? null}
                  onPause={handlePauseJob}
                  onCancel={() => setShowCancelModal(true)}
                  onContactSupport={() =>
                    navigate(
                      `/tickets/new?type=job&jobId=${job.id}&jobTitle=${encodeURIComponent(job.title)}`,
                    )
                  }
                  onClose={() => setShowActionsMenu(false)}
                />

                {/* Aviso de cancelación: tardía (mitad al trabajador) o cuánto falta para que lo sea */}
                {/* QA-006-03: el aviso sale de la misma regla que liquida (elegidos, hora y plata retenida), no solo de la hora. */}
                {esCancelacionTardia() ? (
                  <div data-testid="aviso-de-cancelacion" className="mt-3 rounded-xl border border-amber-300 dark:border-amber-600/50 bg-amber-50 dark:bg-amber-900/20 p-3">
                    <p className="text-xs text-amber-800 dark:text-amber-200">
                      <AlertTriangle className="inline h-3 w-3 mr-1" />
                      {avisoDeCancelacion({
                        elegidos: Array.isArray(job.selectedWorkers) ? job.selectedWorkers.length : 0,
                        lugares: Number((job as any).maxWorkers) || 1,
                        horasHastaInicio: horasHastaInicio(),
                        hayPlataRetenida: Boolean((job as any).publicationPaid) && Number(job.price) > 0,
                      })}
                    </p>
                  </div>
                ) : (
                  getTimeUntilCancelDeadline() && (
                    <div className="mt-3 rounded-xl border border-amber-300 dark:border-amber-600/50 bg-amber-50 dark:bg-amber-900/20 p-3">
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        <Clock className="inline h-3 w-3 mr-1" />
                        {t("jobs.actions.timeToCancel")}{" "}
                        <span className="font-semibold">
                          {getTimeUntilCancelDeadline()}
                        </span>
                      </p>
                    </div>
                  )
                )}
              </div>
            )}

            {isOwnJob && !isDraft && job.status === "paused" && (
              <div className="space-y-4">
                {/* Check if paused due to pending budget increase payment */}
                {job.pendingNewPrice ? (
                  <div className="rounded-2xl border border-blue-300 dark:border-blue-600 bg-blue-50 dark:bg-blue-900/30 p-4">
                    <p className="text-sm font-medium text-blue-700 dark:text-blue-300 mb-3">
                      {t(
                        "jobs.waitingPaymentVerification",
                        "Waiting for payment verification",
                      )}
                    </p>
                    <div className="space-y-2 text-xs text-blue-600 dark:text-blue-400">
                      <p>
                        {(job as any).aumentoPendiente?.estado === "pagado_en_revision" && (job as any).aumentoPendiente?.horasDeEspera
                          ? `Recibimos tu pago del aumento. Un administrador lo revisa; si no lo revisa en ${(job as any).aumentoPendiente.horasDeEspera} horas, se aprueba solo porque tu pago ya está confirmado. No hace falta que pagues de nuevo.`
                          : t(
                              "jobs.paymentProofBeingVerified",
                              "Your payment proof for the budget increase is being verified by our team.",
                            )}
                      </p>
                      <div className="mt-3 p-3 bg-blue-100 dark:bg-blue-900/50 rounded-lg">
                        <p className="font-medium">
                          {t("jobs.currentPrice", "Current price")}: $
                          {Number(job.price).toLocaleString("es-AR")} ARS
                        </p>
                        <p className="font-medium">
                          {t("jobs.pendingNewPrice", "Pending new price")}: $
                          {Number(job.pendingNewPrice).toLocaleString("es-AR")}{" "}
                          ARS
                        </p>
                      </div>
                      <p className="mt-2">
                        {t(
                          "jobs.budgetWillUpdateOnApproval",
                          "Once approved, the budget will update automatically and your job will be reactivated.",
                        )}
                      </p>
                      {(job as any).aumentoPendiente?.estado !== "pagado_en_revision" && (
                        <p className="text-blue-500 dark:text-blue-300">
                          {t(
                            "jobs.estimatedTime",
                            "Estimated time: 24-48 business hours (transfer) or 5-15 minutes (Binance)",
                          )}
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="rounded-2xl border border-amber-300 dark:border-amber-600 bg-amber-50 dark:bg-amber-900/30 p-4">
                      <p className="text-sm font-medium text-amber-700 dark:text-amber-300 mb-3">
                        {t("jobs.listingPaused", "This listing is paused")}
                      </p>
                      <p className="text-xs text-amber-600 dark:text-amber-400">
                        {laHoraDeInicioYaPaso(job.startDate) && !(job as any).pausedByAdmin
                          ? "Llegó la fecha de inicio que propusiste y la publicación quedó pausada. Actualizá la fecha para volver a publicarla: el pago de la publicación sigue con ella."
                          : (job as any).pausedByAdmin
                          ? `La pausó un administrador${(job as any).rejectedReason ? `. Motivo: ${(job as any).rejectedReason}` : ""}. Editala si hace falta y volvé a publicarla: un administrador la revisa antes de que se vea.`
                          : "Editala si hace falta y volvé a publicarla, o cancelala. Si la editás, un administrador la revisa antes de que se vea."}
                      </p>
                    </div>

                    {/* Action Buttons for paused */}
                    <div className="flex gap-2">
                      {/* Con la fecha de inicio pasada no se puede volver a publicar sin cambiarla (el servidor lo frena): el paso es editar. */}
                      {!laHoraDeInicioYaPaso(job.startDate) && (
                      <button
                        onClick={handleResumeJob}
                        disabled={actionLoading}
                        className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-green-600 hover:bg-green-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50"
                      >
                        {actionLoading ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <>
                            <Play className="h-4 w-4" />
                            Publicar
                          </>
                        )}
                      </button>
                      )}
                      <button
                        onClick={handleEditJob}
                        disabled={actionLoading}
                        data-testid={laHoraDeInicioYaPaso(job.startDate) ? "actualizar-la-fecha" : undefined}
                        className={laHoraDeInicioYaPaso(job.startDate)
                          ? "flex-1 flex items-center justify-center gap-2 rounded-xl bg-green-600 hover:bg-green-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50"
                          : "flex-1 flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-60"}
                      >
                        <Edit className="h-4 w-4" />
                        {laHoraDeInicioYaPaso(job.startDate) ? "Actualizar la fecha" : "Editar"}
                      </button>
                      <button
                        onClick={() => setShowCancelModal(true)}
                        disabled={actionLoading || !canCancelJob()}
                        title={
                          esCancelacionTardia()
                            ? t(
                                "jobs.cantCancel24h",
                                "Cancelación tardía: si hay trabajador, la mitad del precio va para él",
                              )
                            : ""
                        }
                        className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-red-600 hover:bg-red-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <XCircle className="h-4 w-4" />
                        {t("common.cancel", "Cancel")}
                      </button>
                    </div>
                  </>
                )}

                <Transicion mostrar={!!error}>
                {error && (
                  <div className="rounded-2xl border border-red-300 dark:border-red-600 bg-red-50 dark:bg-red-900/30 p-4">
                    <p className="text-sm font-medium text-red-700 dark:text-red-300">
                      {error}
                    </p>
                  </div>
                )}
                </Transicion>
              </div>
            )}

            {/* Client view - llegó la hora de inicio y el contrato todavía no empezó */}
            {isOwnJob &&
              !isDraft &&
              contratoSinEmpezar &&
              horaDeInicioPaso &&
              (job.status === "open" || job.status === "in_progress") && (
                <div role="note" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-100">
                  <p className="font-semibold">{t("jobs.contractNotStartedTitle", "El contrato todavía no empezó")}</p>
                  <p className="mt-1">
                    {t(
                      "jobs.contractNotStartedBody",
                      "Ya pasó la hora de inicio. Empieza solo cuando el pago está acreditado y no hay un pedido de cambio o de cancelación abierto: ahí queda en progreso sin que nadie tenga que aprobarlo.",
                    )}{" "}
                    {contractData && (
                      <Link to={`/contracts/${contractData.id}/summary`} className="font-semibold underline">
                        {t("jobs.viewContract", "Ver contrato →")}
                      </Link>
                    )}
                  </p>
                </div>
              )}

            {/* Client view - Job finished, needs confirmation */}
            {isOwnJob &&
              !isDraft &&
              (job.doerId ||
                (job.selectedWorkers && job.selectedWorkers.length > 0)) &&
              job.endDate &&
              trabajoYaTermino &&
              (job.status === "open" || job.status === "in_progress") &&
              contractData &&
              !contractData.clientConfirmed && (
                <div className="rounded-2xl border-2 border-emerald-400 dark:border-emerald-500 bg-gradient-to-br from-emerald-50 to-green-50 dark:from-emerald-900/30 dark:to-green-900/30 p-5">
                  <div className="flex items-center gap-3 mb-3">
                    <div className="p-2 bg-emerald-100 dark:bg-emerald-800/50 rounded-full">
                      <CheckCircle className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <div>
                      <p className="text-lg font-bold text-emerald-700 dark:text-emerald-300">
                        {t("jobs.jobFinished", "Job finished!")}
                      </p>
                      <p className="text-sm text-emerald-600 dark:text-emerald-400">
                        {t("jobs.jobFinishedOn", "El trabajo finalizó el")}{" "}
                        {new Date(job.endDate).toLocaleDateString("es-AR", {
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        })}
                      </p>
                    </div>
                  </div>
                  <p className="text-sm text-emerald-700 dark:text-emerald-300 mb-4">
                    {t(
                      "jobs.confirmForWorkerPayment",
                      "Confirm that the job was completed correctly to proceed with payments to the worker.",
                    )}
                    {" "}
                    {t("jobs.autoConfirmNote", "Si nadie confirma, se da por terminado solo a las {{horas}} horas de la hora de fin y se libera el pago.", { horas: POLITICAS.AUTO_CONFIRMACION_HORAS })}
                  </p>

                  {/* Confirmation status */}
                  <div className="bg-white dark:bg-slate-800/50 rounded-xl p-4 mb-4">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                      {t("jobs.confirmationStatus", "Confirmation status")}:
                    </p>
                    <div className="flex items-center gap-4 text-sm">
                      <span
                        className={`flex items-center gap-1 ${contractData.clientConfirmed ? "text-green-600" : "text-slate-400"}`}
                      >
                        {contractData.clientConfirmed ? (
                          <CheckCircle className="h-4 w-4" />
                        ) : (
                          <Clock className="h-4 w-4" />
                        )}
                        {t("jobs.yourConfirmation", "Tu confirmación")}
                      </span>
                      <span
                        className={`flex items-center gap-1 ${contractData.doerConfirmed ? "text-green-600" : "text-slate-400"}`}
                      >
                        {contractData.doerConfirmed ? (
                          <CheckCircle className="h-4 w-4" />
                        ) : (
                          <Clock className="h-4 w-4" />
                        )}
                        {t("jobs.workerConfirmation", "Worker confirmation")}
                      </span>
                    </div>
                  </div>

                  {!["in_progress", "awaiting_confirmation"].includes(String(contractData.status)) && (
                    <div role="note" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-100">
                      {({
                        pending: "El contrato todavía no empezó: arranca solo a la hora de inicio, con el pago acreditado.",
                        ready: "El contrato todavía no empezó: arranca solo a la hora de inicio, con el pago acreditado.",
                        accepted: "El contrato todavía no empezó: arranca solo a la hora de inicio, con el pago acreditado.",
                      } as Record<string, string>)[String(contractData.status)] || `El contrato está en estado «${contractData.status}».`}{" "}
                      Por eso todavía no se puede confirmar.{" "}
                      <Link to={`/contracts/${contractData.id}/summary`} className="font-semibold underline">Ver contrato →</Link>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      onClick={handleConfirmWork}
                      disabled={confirmingWork || !["in_progress", "awaiting_confirmation"].includes(String(contractData.status))}
                      className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-xl shadow-lg shadow-emerald-200 dark:shadow-none transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {confirmingWork ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          {t("jobs.confirming", "Confirmando...")}
                        </>
                      ) : (
                        <>
                          <CheckCircle className="h-4 w-4" />
                          {confirmacionDelFin({ soyQuienTrabaja: false, laOtraParteConfirmo: !!contractData?.doerConfirmed }).boton}
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

            {/* Client view - Waiting for worker confirmation */}
            {isOwnJob &&
              !isDraft &&
              (job.doerId ||
                (job.selectedWorkers && job.selectedWorkers.length > 0)) &&
              job.endDate &&
              new Date(job.endDate) <= new Date() &&
              (job.status === "open" || job.status === "in_progress") &&
              contractData &&
              contractData.clientConfirmed &&
              !(
                allContractsData?.allCompleted ?? contractData.doerConfirmed
              ) && (
                <div className="rounded-2xl border border-amber-300 dark:border-amber-600 bg-amber-50 dark:bg-amber-900/30 p-5">
                  <div className="flex items-center gap-3 mb-3">
                    <div className="p-2 bg-amber-100 dark:bg-amber-800/50 rounded-full">
                      <Clock className="h-6 w-6 text-amber-600 dark:text-amber-400" />
                    </div>
                    <div>
                      <p className="text-lg font-bold text-amber-700 dark:text-amber-300">
                        {allContractsData && allContractsData.totalContracts > 1
                          ? `Esperando confirmaciones (${allContractsData.contracts.filter((c) => c.doerConfirmed && c.clientConfirmed).length}/${allContractsData.totalContracts})`
                          : t(
                              "jobs.waitingWorkerConfirmation",
                              "Waiting for worker confirmation",
                            )}
                      </p>
                    </div>
                  </div>
                  {allContractsData && allContractsData.totalContracts > 1 ? (
                    <div className="space-y-2 mb-3">
                      {allContractsData.contracts.map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center justify-between text-sm"
                        >
                          <span
                            className={`flex items-center gap-1 ${c.doerConfirmed ? "text-green-600" : "text-amber-600"}`}
                          >
                            {c.doerConfirmed ? (
                              <CheckCircle className="h-4 w-4" />
                            ) : (
                              <Clock className="h-4 w-4" />
                            )}
                            {c.doerName}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    contractData && (
                      <p className="text-sm text-amber-700 dark:text-amber-300">
                        {t(
                          "jobs.youConfirmedWaitingWorker",
                          "You confirmed that the work was done. We are waiting for the worker to also confirm to proceed with payments.",
                        )}
                      </p>
                    )
                  )}
                </div>
              )}

            {/* Client view - All confirmed */}
            {isOwnJob &&
              !isDraft &&
              (job.doerId ||
                (job.selectedWorkers && job.selectedWorkers.length > 0)) &&
              job.endDate &&
              new Date(job.endDate) <= new Date() &&
              (job.status === "open" || job.status === "in_progress") &&
              (allContractsData?.allCompleted ??
                (contractData &&
                  contractData.clientConfirmed &&
                  contractData.doerConfirmed)) && (
                <div className="rounded-2xl border-2 border-green-400 dark:border-green-500 bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-900/30 dark:to-emerald-900/30 p-5">
                  <div className="flex items-center gap-3 mb-3">
                    <div className="p-2 bg-green-100 dark:bg-green-800/50 rounded-full">
                      <CheckCircle className="h-6 w-6 text-green-600 dark:text-green-400" />
                    </div>
                    <div>
                      <p className="text-lg font-bold text-green-700 dark:text-green-300">
                        {t("jobs.jobCompleted", "Job completed!")}
                      </p>
                    </div>
                  </div>
                  <p className="text-sm text-green-700 dark:text-green-300">
                    ✅{" "}
                    {allContractsData && allContractsData.totalContracts > 1
                      ? t(
                          "jobs.allWorkersClientConfirmed",
                          "All {{count}} workers and client confirmed - Payments will be released",
                          { count: allContractsData.totalContracts },
                        )
                      : t(
                          "jobs.bothConfirmedPaymentReleased",
                          "Both confirmed - Payment will be released to the worker",
                        )}
                  </p>
                </div>
              )}

            {isOwnJob && !isDraft && job.status === "cancelled" && (
              <div className="space-y-4">
                {/* Check if cancelled due to no applicants */}
                {job.cancellationReason?.includes(
                  "Ningún trabajador se postuló",
                ) ? (
                  <div className="rounded-2xl border border-blue-400 dark:border-blue-600 bg-blue-50 dark:bg-blue-900/30 p-5">
                    <div className="flex items-start gap-3 mb-4">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-800">
                        <Users className="h-5 w-5 text-blue-600 dark:text-blue-300" />
                      </div>
                      <div>
                        <h3 className="font-semibold text-blue-800 dark:text-blue-200">
                          {t(
                            "jobs.noWorkersApplied",
                            "Sorry, no workers applied",
                          )}
                        </h3>
                        <p className="text-sm text-blue-600 dark:text-blue-300 mt-1">
                          {t(
                            "jobs.jobExpiredNoApplications",
                            "Your job expired before receiving applications.",
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="bg-blue-100 dark:bg-blue-950/50 rounded-lg p-4 mb-4">
                      <p className="text-sm font-medium text-blue-800 dark:text-blue-200 mb-2">
                        {t(
                          "jobs.wouldYouReschedule",
                          "Would you like to reschedule it?",
                        )}
                      </p>
                      <ul className="text-sm text-blue-700 dark:text-blue-300 space-y-1">
                        <li>
                          •{" "}
                          {t(
                            "jobs.updateDates",
                            "Update dates to a more convenient time",
                          )}
                        </li>
                        <li>
                          •{" "}
                          {t(
                            "jobs.adjustBudget",
                            "Consider adjusting the budget",
                          )}
                        </li>
                        <li>
                          •{" "}
                          {t(
                            "jobs.addMoreDetails",
                            "Add more details to the description",
                          )}
                        </li>
                      </ul>
                    </div>

                    {job.cancelledAt && (
                      <p className="text-xs text-blue-500 dark:text-blue-400 mb-4">
                        Expirado el{" "}
                        {new Date(job.cancelledAt).toLocaleDateString("es-AR", {
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    )}

                    {/* Action buttons */}
                    <div className="flex gap-3">
                      <button
                        onClick={handleEditJob}
                        className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 font-semibold text-white transition-colors hover:bg-blue-700"
                      >
                        <Calendar className="h-4 w-4" />
                        {t("jobs.reschedule", "Reschedule")}
                      </button>
                      <button
                        onClick={() => setShowDeleteModal(true)}
                        className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-transparent px-4 py-3 font-semibold text-slate-600 dark:text-slate-300 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Trash2 className="h-4 w-4" />
                        {t("common.cancel", "Cancel")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="rounded-2xl border border-red-600 bg-red-900/30 p-4">
                      <p className="text-sm font-medium text-red-300 mb-2">
                        {t(
                          "jobs.listingCancelled",
                          "This listing was cancelled",
                        )}
                      </p>
                      {(job.cancellationReason || job.rejectedReason) && (
                        <div className="mt-3 p-3 bg-red-950/50 rounded-lg border border-red-800">
                          <p className="text-xs text-red-400 font-medium mb-1">
                            {t("common.reason", "Reason")}:
                          </p>
                          <p className="text-sm text-red-200">
                            {job.cancellationReason || job.rejectedReason}
                          </p>
                        </div>
                      )}
                      {job.cancelledAt && (
                        <p className="text-xs text-red-400 mt-2">
                          Cancelado el{" "}
                          {new Date(job.cancelledAt).toLocaleDateString(
                            "es-AR",
                            {
                              day: "numeric",
                              month: "long",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            },
                          )}
                        </p>
                      )}
                    </div>

                    {/* Buttons to edit and delete */}
                    <div className="flex gap-3">
                      <button
                        onClick={handleEditJob}
                        className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-3 font-semibold text-white transition-colors hover:bg-sky-700"
                      >
                        <Edit className="h-4 w-4" />
                        {t("jobs.editAndResubmit", "Edit and Resubmit")}
                      </button>
                      <button
                        onClick={() => setShowDeleteModal(true)}
                        className="flex items-center justify-center gap-2 rounded-xl border border-red-600 bg-transparent px-4 py-3 font-semibold text-red-400 transition-colors hover:bg-red-900/30"
                      >
                        <Trash2 className="h-4 w-4" />
                        {t("common.delete", "Delete")}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Suspended job - needs end date */}
            {isOwnJob && job.status === "suspended" && (
              <div className="rounded-2xl border-2 border-orange-400 dark:border-orange-600 bg-orange-50 dark:bg-orange-900/30 p-5">
                <div className="flex items-start gap-3 mb-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-100 dark:bg-orange-800">
                    <AlertTriangle className="h-5 w-5 text-orange-600 dark:text-orange-300" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-orange-800 dark:text-orange-200">
                      {t("jobs.jobSuspended", "Job suspended")}
                    </h3>
                    <p className="text-sm text-orange-600 dark:text-orange-300 mt-1">
                      {t(
                        "jobs.suspendedNoEndDate",
                        "Your job is suspended because you did not set an end date before 24 hours prior to the start.",
                      )}
                    </p>
                  </div>
                </div>

                <div className="bg-orange-100 dark:bg-orange-950/50 rounded-lg p-4 mb-4">
                  <p className="text-sm font-medium text-orange-800 dark:text-orange-200 mb-2">
                    {t("jobs.toReactivateJob", "To reactivate your job:")}
                  </p>
                  <ul className="text-sm text-orange-700 dark:text-orange-300 space-y-1">
                    <li>
                      •{" "}
                      {t(
                        "jobs.editAndSetEndDate",
                        "Edit the job and set an end date",
                      )}
                    </li>
                    <li>
                      •{" "}
                      {t(
                        "jobs.willReactivateAutomatically",
                        "The job will reactivate automatically",
                      )}
                    </li>
                  </ul>
                </div>

                <button
                  onClick={handleEditJob}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-3 font-semibold text-white transition-colors hover:bg-orange-700"
                >
                  <Edit className="h-4 w-4" />
                  {t("jobs.elegirFechaNueva", "Elegir una fecha u hora nueva")}
                </button>
              </div>
            )}

            {/* Trabajadores del Proyecto - Similar to ContractDetail */}
            {/* Con más de un trabajador esta lista ya está arriba, con la confirmación de cada uno: no se repite acá (pedido del dueño, 2026-11-21). */}
            {isOwnJob &&
              allContractsData &&
              allContractsData.contracts &&
              allContractsData.contracts.length > 0 &&
              !(allContractsData.totalContracts > 1) && (
                <div className="rounded-2xl border border-slate-700 bg-slate-800 overflow-hidden">
                  <div className="bg-slate-900/50 px-4 py-3 border-b border-slate-700">
                    <h3 className="font-semibold text-white flex items-center gap-2">
                      <Users className="h-5 w-5 text-sky-400" />
                      {t("jobs.projectWorkers", "Project Workers")} (
                      {allContractsData.contracts.length})
                    </h3>
                  </div>
                  <div className="divide-y divide-slate-700">
                    {allContractsData.contracts.map((contract) => (
                      <div
                        key={contract.id}
                        className="p-4 hover:bg-slate-700/30 transition-colors"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <AvatarConInicial src={contract.doerAvatar ? getImageUrl(contract.doerAvatar) : null} nombre={contract.doerName} className="h-10 w-10 rounded-full" />
                            <div>
                              <p className="font-medium text-white">
                                {contract.doerName}
                              </p>
                              <span
                                className={`text-xs px-2 py-0.5 rounded-full ${
                                  contract.status === "completed"
                                    ? "bg-green-500/20 text-green-400"
                                    : contract.status === "in_progress"
                                      ? "bg-blue-500/20 text-blue-400"
                                      : contract.status ===
                                          "awaiting_confirmation"
                                        ? "bg-amber-500/20 text-amber-400"
                                        : "bg-slate-500/20 text-slate-400"
                                }`}
                              >
                                {contract.status === "completed"
                                  ? t("status.completed", "Completed")
                                  : contract.status === "in_progress"
                                    ? t("status.inProgress", "In progress")
                                    : contract.status ===
                                        "awaiting_confirmation"
                                      ? t(
                                          "status.awaitingConfirmation",
                                          "Awaiting confirmation",
                                        )
                                      : contract.status}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-4">
                            <div className="text-right text-xs">
                              <div className="flex items-center gap-1">
                                {contract.doerConfirmed ? (
                                  <CheckCircle className="h-4 w-4 text-green-500" />
                                ) : (
                                  <Clock className="h-4 w-4 text-slate-400" />
                                )}
                                <span
                                  className={
                                    contract.doerConfirmed
                                      ? "text-green-400"
                                      : "text-slate-400"
                                  }
                                >
                                  {t("common.worker", "Worker")}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 mt-1">
                                {contract.clientConfirmed ? (
                                  <CheckCircle className="h-4 w-4 text-green-500" />
                                ) : (
                                  <Clock className="h-4 w-4 text-slate-400" />
                                )}
                                <span
                                  className={
                                    contract.clientConfirmed
                                      ? "text-green-400"
                                      : "text-slate-400"
                                  }
                                >
                                  {t("common.client", "Client")}{" "}
                                  {t("common.you", "(you)")}
                                </span>
                              </div>
                            </div>
                            <Link
                              to={`/contracts/${contract.id}`}
                              className="text-xs text-sky-400 hover:text-sky-300 font-medium"
                            >
                              Ver →
                            </Link>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  {/* Summary */}
                  <div className="bg-slate-900/50 px-4 py-3 border-t border-slate-700">
                    <div className="flex justify-between text-xs text-slate-400">
                      <span>
                        {t("jobs.confirmedByWorkers", "Confirmed by workers")}:
                      </span>
                      <span className="font-medium text-white">
                        {
                          allContractsData.contracts.filter(
                            (c) => c.doerConfirmed,
                          ).length
                        }{" "}
                        / {allContractsData.contracts.length}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-400 mt-1">
                      <span>
                        {t(
                          "jobs.confirmedByYouClient",
                          "Confirmed by you (client)",
                        )}
                        :
                      </span>
                      <span className="font-medium text-white">
                        {
                          allContractsData.contracts.filter(
                            (c) => c.clientConfirmed,
                          ).length
                        }{" "}
                        / {allContractsData.contracts.length}
                      </span>
                    </div>
                  </div>
                </div>
              )}

            {/* Single worker contract info - when not team job */}
            {isOwnJob &&
              contractData &&
              (!allContractsData || allContractsData.contracts.length <= 1) && (
                <div className="rounded-2xl border border-slate-700 bg-slate-800 overflow-hidden">
                  <div className="bg-slate-900/50 px-4 py-3 border-b border-slate-700">
                    <h3 className="font-semibold text-white flex items-center gap-2">
                      <Users className="h-5 w-5 text-sky-400" />
                      {t("jobs.jobContract", "Job Contract")}
                    </h3>
                  </div>
                  <div className="p-4">
                    {/* Contract status */}
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-sm text-slate-400">
                        {t("jobs.contractStatusLabel", "Estado")}:
                      </span>
                      <span
                        className={`text-sm px-3 py-1 rounded-full font-medium ${
                          contractData.status === "completed"
                            ? "bg-green-500/20 text-green-400"
                            : contractData.status === "in_progress"
                              ? "bg-blue-500/20 text-blue-400"
                              : contractData.status === "awaiting_confirmation"
                                ? "bg-amber-500/20 text-amber-400"
                                : "bg-slate-500/20 text-slate-400"
                        }`}
                      >
                        {contractData.status === "completed"
                          ? t("status.completed", "Completed")
                          : contractData.status === "in_progress"
                            ? t("status.inProgress", "In progress")
                            : contractData.status === "awaiting_confirmation"
                              ? t(
                                  "status.awaitingConfirmation",
                                  "Awaiting confirmation",
                                )
                              : contratoSinEmpezar
                                ? t("status.toStart", "Por empezar")
                                : contractData.status}
                      </span>
                    </div>

                    {/* Price details */}
                    {contractData.price && (
                      <div className="space-y-2 mb-4 p-3 bg-slate-900/50 rounded-lg">
                        <div className="flex justify-between text-sm">
                          <span className="text-slate-400">
                            {t("common.price", "Price")}:
                          </span>
                          <span className="text-white font-medium">
                            $
                            {Number(contractData.price || 0).toLocaleString(
                              "es-AR",
                              { minimumFractionDigits: 2 },
                            )}
                          </span>
                        </div>
                        {Number(contractData.commission) > 0 && (
                          <div className="flex justify-between text-sm">
                            <span className="text-slate-400">
                              {t("common.commission", "Commission")}:
                            </span>
                            <span className="text-white">
                              $
                              {Number(
                                contractData.commission || 0,
                              ).toLocaleString("es-AR", {
                                minimumFractionDigits: 2,
                              })}
                            </span>
                          </div>
                        )}
                        {contractData.totalPrice && (
                          <div className="flex justify-between text-sm pt-2 border-t border-slate-700">
                            <span className="text-slate-400 font-medium">
                              {t("common.total", "Total")}:
                            </span>
                            <span className="text-sky-400 font-bold">
                              $
                              {Number(
                                contractData.totalPrice || 0,
                              ).toLocaleString("es-AR", {
                                minimumFractionDigits: 2,
                              })}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Confirmation status */}
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-slate-400 mb-2">
                        {t("jobs.confirmationStatus", "Confirmation status")}:
                      </p>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          {contractData.doerConfirmed ? (
                            <CheckCircle className="h-4 w-4 text-green-500" />
                          ) : (
                            <Clock className="h-4 w-4 text-slate-400" />
                          )}
                          <span
                            className={`text-sm ${contractData.doerConfirmed ? "text-green-400" : "text-slate-400"}`}
                          >
                            {t("common.worker", "Worker")}:{" "}
                            {contractData.doerConfirmed
                              ? t("status.confirmed", "Confirmed")
                              : t("status.pending", "Pending")}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          {contractData.clientConfirmed ? (
                            <CheckCircle className="h-4 w-4 text-green-500" />
                          ) : (
                            <Clock className="h-4 w-4 text-slate-400" />
                          )}
                          <span
                            className={`text-sm ${contractData.clientConfirmed ? "text-green-400" : "text-slate-400"}`}
                          >
                            {t("common.client", "Client")}{" "}
                            {t("common.you", "(you)")}:{" "}
                            {contractData.clientConfirmed
                              ? t("status.confirmed", "Confirmed")
                              : t("status.pending", "Pending")}
                          </span>
                        </div>
                      </div>
                    </div>
                    {/* Sin «Ver contrato completo» (pedido del dueño, 2026-12-07: «es irrelevante»): el contrato ya está entero dentro de esta página. */}
                  </div>
                </div>
              )}

            {/* Tips */}
            <div className="rounded-2xl border border-sky-300 dark:border-sky-600 bg-sky-50 dark:bg-sky-900/30 p-4">
              <h3 className="mb-2 font-semibold text-sky-700 dark:text-sky-300">
                💡 {t("jobs.detail.tip", "Tip")}
              </h3>
              <p className="text-sm text-sky-600 dark:text-sky-200">
                {t(
                  "jobs.detail.tipText",
                  "Read the description carefully and make sure you have the necessary tools before applying.",
                )}
              </p>
            </div>
          </div>
        </div>

        {/* Pause Approval Request Modal */}
        <PauseApprovalModal
          open={showPauseApprovalModal}
          loading={requestingPauseApproval}
          onConfirm={handleRequestPauseApproval}
          onClose={() => setShowPauseApprovalModal(false)}
        />

        <CancelacionResultadoModal
          resultado={resultadoCancelacion}
          onClose={() => {
            setResultadoCancelacion(null);
            if (job) navigate(rutaAnterior("/my-jobs", (r) => r.startsWith(`/jobs/${job.id}`)), { replace: true });
          }}
        />
        <CancelJobModal
          open={showCancelModal}
          timeRemaining={getTimeUntilCancelDeadline()}
          tardia={esCancelacionTardia()}
          hayTrabajador={Array.isArray(job.selectedWorkers) && job.selectedWorkers.length > 0}
          trabajadores={Array.isArray(job.selectedWorkers) ? job.selectedWorkers.length : 0}
          lugares={Number((job as any).maxWorkers) || 1}
          reason={cancellationReason}
          onReasonChange={setCancellationReason}
          publicationAmount={job.publicationAmount}
          loading={actionLoading}
          onConfirm={handleCancelJob}
          onClose={() => {
            setShowCancelModal(false);
            setCancellationReason("");
          }}
        />

        <DeleteJobModal
          open={showDeleteModal}
          loading={deleting}
          onConfirm={handleDeleteJob}
          onClose={() => setShowDeleteModal(false)}
        />

        <ConfirmModal
          open={confirmarEmpezar}
          tone="success"
          title="Empezar con los trabajadores confirmados"
          message={`Vas a empezar con ${job?.selectedWorkers?.length || 0} de ${job?.maxWorkers || 0} trabajadores. Se cierran las vacantes que faltan y las postulaciones pendientes quedan rechazadas. ¿Seguimos?`}
          confirmLabel="Empezar"
          loading={empezando}
          onConfirm={() => void handleEmpezarConLosElegidos()}
          onClose={() => setConfirmarEmpezar(false)}
        />
        <ConfirmModal
          open={confirmWithdrawOpen}
          tone="danger"
          loading={withdrawing}
          title={t("jobs.withdrawApplication", "Cancelar postulación")}
          message={t(
            "jobs.confirmWithdrawApplication",
            "¿Seguro que querés cancelar tu postulación a este trabajo? Vas a poder volver a postularte mientras siga abierto.",
          )}
          confirmLabel={t("jobs.yesWithdraw", "Sí, cancelar postulación")}
          onConfirm={handleWithdrawApplication}
          onClose={() => setConfirmWithdrawOpen(false)}
        />

        {dialog}
        {viewer}

        <ChangeBudgetModal
          open={showBudgetModal}
          jobId={String(job.id)}
          currentPrice={Number(job.price || 0)}
          newBudget={newBudget}
          onNewBudgetChange={setNewBudget}
          reason={budgetReason}
          onReasonChange={setBudgetReason}
          error={error}
          loading={changingBudget}
          onConfirm={handleChangeBudget}
          onClose={() => {
            setShowBudgetModal(false);
            setNewBudget("");
            setBudgetReason("");
            setError(null);
          }}
        />

        {/* Select Worker Confirmation Modal */}
        <SelectWorkerConfirmModal
          open={showSelectConfirmModal}
          proposal={selectedProposal}
          job={job}
          loading={selectingWorker !== null}
          onConfirm={() => handleSelectWorker(selectedProposal)}
          onClose={() => {
            setShowSelectConfirmModal(false);
            setSelectedProposal(null);
          }}
        />

        <BudgetPaymentConfirmModal
          open={showPaymentConfirmModal}
          breakdown={paymentBreakdown}
          onGoToPayment={() => {
            if (job && paymentBreakdown) {
              window.location.href = `/jobs/${job.id || (job as any).id}/payment?amount=${paymentBreakdown.amountRequired}&reason=budget_increase&oldPrice=${paymentBreakdown.oldPrice}&newPrice=${paymentBreakdown.newPrice}`;
            }
          }}
          onClose={() => {
            setShowPaymentConfirmModal(false);
            setPaymentBreakdown(null);
          }}
        />

        <ContractRedirectModal
          open={showContractRedirectModal}
          message={contractRedirectMessage}
          redirectUrl={contractRedirectUrl}
          onClose={() => {
            setShowContractRedirectModal(false);
            setContractRedirectUrl("");
            setContractRedirectMessage("");
          }}
        />

        {/* Confirmation Success Modal */}
        <ConfirmationSuccessModal
          open={showConfirmationSuccessModal}
          titulo={textoDeConfirmacion.titulo}
          detalle={textoDeConfirmacion.detalle}
          onClose={() => {
            setShowConfirmationSuccessModal(false);
            setTextoDeConfirmacion({});
            // La puntuación post-trabajo es obligatoria: la pide el portero
            if (postWorkPending) {
              setPostWorkPending(false);
              requestPostWorkRatingCheck();
            }
          }}
        />

        <ErrorModal
          open={showErrorModal}
          message={errorMessage}
          onClose={() => {
            setShowErrorModal(false);
            setErrorMessage("");
          }}
        />
      </div>
    </>
  );
}
