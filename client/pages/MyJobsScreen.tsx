import { rotuloDeEstadoDePublicacion } from "../../shared/jobs/rotuloDeEstadoDePublicacion";
import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import ImagenDelTrabajo from "@/components/jobs/ImagenDelTrabajo";
import { confirmacionDelFin } from "../../shared/contratos/inicioYFinDelContrato";
import InfoIcono from "../components/ui/InfoIcono";
import { Link, useSearchParams, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../hooks/useAuth";
import { useSocket, useEventoEnVivo, useRecargaJuntada } from "../hooks/useSocket";
import {
  Briefcase,
  Calendar,
  AlertCircle,
  CheckCircle,
  Clock,
  FileText,
  Upload,
  Eye,
  EyeOff,
  MapPin,
  Tag,
  Wifi,
  WifiOff,
  Send,
  CalendarDays,
  List,
  Trophy,
  AlertTriangle,
  Share2,
  Loader2,
  Plus,
  Trash2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
} from "lucide-react";
import JobsCalendar from "../components/jobs/JobsCalendar";
import { requestPostWorkRatingCheck } from "../utils/postWorkRating";
import { estadoDePublicacion } from "../../shared/jobs/estadoDePublicacion";
import SituacionDeLaOperacion from "../components/SituacionDeLaOperacion";
import ConfirmModal from "../components/ui/ConfirmModal";
import Pestanas from "../components/ui/Pestanas";
import { ofreceServicios } from "../../shared/cuenta/capacidades";
import { OfertaDeCompartir, TrabajosRealizados, useTrabajosCompartidos, type TrabajoRealizado } from "../components/jobs/TrabajosCompartidos";
import { relojArgentino, instanteDelReloj } from '../../shared/fechas/zonaArgentina';
import { borrarBorrador, haceCuanto, leerBorrador } from "../utils/borradorDeTrabajo";
import { contarMisTrabajos, estaPendienteDePago as pendienteDePago, grupoDeMiTrabajo, type GrupoDeMiTrabajo } from "../../shared/jobs/gruposDeMisTrabajos";
import { precioParaMostrar } from '../../shared/jobs/modalidadDePrecio';

interface Job {
  id: string;
  title: string;
  description: string;
  price: number;
  status: string;
  category: string;
  location: string;
  tags: string[];
  createdAt: string;
  startDate: string;
  endDate?: string;
  singleDelivery?: boolean;
  payment?: {
    id: string;
    status: string;
    paymentMethod: string;
    requiresProof?: boolean;
    proofSubmitted?: boolean;
  };
  proposalCount: number;
}

interface ContractInfo {
  id: string;
  clientConfirmed: boolean;
  doerConfirmed: boolean;
  status: string;
}

interface Proposal {
  id: string;
  status: string;
  proposedPrice: number;
  coverLetter: string;
  createdAt: string;
  job: {
    id: string;
    title: string;
    description: string;
    price: number;
    status: string;
    category: string;
    location: string;
    startDate: string;
    endDate?: string;
  };
}

interface AvailabilitySlot {
  day: number;
  start: string;
  end: string;
}

const DAY_NAMES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DAY_NAMES_FULL = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const ICS_DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

// En el reloj del calendario argentino: quien exporte esto a Google Calendar lo pasa a instante con instanteDelReloj.
function getNextDayOfWeek(dayOfWeek: number): Date {
  const today = relojArgentino(new Date());
  today.setHours(0, 0, 0, 0);
  const diff = (dayOfWeek - today.getDay() + 7) % 7 || 7;
  const next = new Date(today);
  next.setDate(today.getDate() + diff);
  return next;
}

function buildAvailabilityGoogleCalUrl(slot: AvailabilitySlot): string | null {
  const timeRe = /^\d{2}:\d{2}$/;
  if (!timeRe.test(slot.start) || !timeRe.test(slot.end)) return null;
  const refDate = getNextDayOfWeek(slot.day);
  const [startH, startM] = slot.start.split(':').map(Number);
  const [endH, endM] = slot.end.split(':').map(Number);
  if ([startH, startM, endH, endM].some(n => isNaN(n))) return null;
  const dtStart = new Date(refDate);
  dtStart.setHours(startH, startM, 0, 0);
  const dtEnd = new Date(refDate);
  dtEnd.setHours(endH, endM, 0, 0);
  const fmt = (d: Date) => instanteDelReloj(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `Disponible (${DAY_NAMES_FULL[slot.day]} ${slot.start}-${slot.end})`,
    dates: `${fmt(dtStart)}/${fmt(dtEnd)}`,
    details: 'Horario de disponibilidad - DOAPP',
    recur: `RRULE:FREQ=WEEKLY;BYDAY=${ICS_DAY_CODES[slot.day]}`,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

type MainTab = "published" | "applied" | "done";
type ViewMode = "list" | "calendar";

export default function MyJobsScreen() {
  const { t, i18n } = useTranslation();
  const { user, token, refreshUser } = useAuth();
  const { isConnected, registerJobUpdateHandler, registerMyJobsRefreshHandler, registerJobsRefreshHandler, registerNewProposalHandler } = useSocket();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingProposals, setLoadingProposals] = useState(true);
  const [mainTab, setMainTab] = useState<MainTab>(() => {
    const tabParam = searchParams.get("tab");
    // Quien ofrece sus servicios arranca en sus postulaciones; el resto, en sus publicaciones (se puede cambiar de pestaña).
    if (tabParam === "applied") return "applied";
    if (tabParam === "published") return "published";
    if (tabParam === "realizados") return "done";
    return ofreceServicios(user?.role) ? "applied" : "published";
  });
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const viewParam = searchParams.get("view");
    return viewParam === "calendar" ? "calendar" : "list";
  });
  const [filter, setFilter] = useState<"all" | GrupoDeMiTrabajo>("all");
  // El trabajo a medio crear (el que el inicio ofrece «Continuar») vive en este navegador, no en el servidor: antes «Borradores» decía 0 mientras el inicio lo ofrecía
  // (pedido del dueño, 2026-12-05). Se cuenta y se muestra acá con el mismo origen que el inicio (utils/borradorDeTrabajo.ts), y se vuelve a leer al volver a la pestaña.
  const [borradorLocal, setBorradorLocal] = useState(() => (user?.id ? leerBorrador(String(user.id)) : null));
  useEffect(() => {
    const releer = () => setBorradorLocal(user?.id ? leerBorrador(String(user.id)) : null);
    releer();
    window.addEventListener("focus", releer);
    window.addEventListener("storage", releer);
    return () => {
      window.removeEventListener("focus", releer);
      window.removeEventListener("storage", releer);
    };
  }, [user?.id]);
  const descartarBorradorLocal = () => {
    if (user?.id) borrarBorrador(String(user.id));
    setBorradorLocal(null);
  };
  // Una cuenta de «trabajador» que publicó algo y todavía no se postuló a nada arranca viendo lo que publicó, no una lista vacía de postulaciones.
  useEffect(() => {
    if (loading || loadingProposals || searchParams.get("tab")) return;
    if (mainTab === "applied" && proposals.length === 0 && jobs.length > 0) setMainTab("published");
    // Solo al terminar de cargar: después la persona elige la pestaña que quiera.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, loadingProposals]);

  // Eliminar un trabajo desde su tarjeta (solo los que no tienen plata de por medio: sin pagar o ya cancelados).
  const [trabajoAEliminar, setTrabajoAEliminar] = useState<Job | null>(null);
  // «Ver papelera de trabajos»: lo que eliminé en los últimos 30 días (no se borra: queda guardado; después deja de verse para mí).
  const [verPapelera, setVerPapelera] = useState(false);
  const [papelera, setPapelera] = useState<Array<{ id: string; title: string; price: number; status?: string; eliminadoEl: string; dejaDeVerseEl: string }> | null>(null);
  const [recuperando, setRecuperando] = useState<string | null>(null);
  const [avisoDeLaPapelera, setAvisoDeLaPapelera] = useState<{ texto: string; error?: boolean } | null>(null);
  const [cargandoPapelera, setCargandoPapelera] = useState(false);
  const alternarPapelera = async () => {
    const abrir = !verPapelera;
    setVerPapelera(abrir);
    if (!abrir || papelera) return;
    setCargandoPapelera(true);
    try {
      const r = await fetch("/api/jobs/my-jobs/papelera", { credentials: "include", headers: { Authorization: `Bearer ${token}` } });
      const d = await r.json().catch(() => ({}));
      setPapelera(Array.isArray(d.jobs) ? d.jobs : []);
    } catch {
      setPapelera([]);
    } finally {
      setCargandoPapelera(false);
    }
  };
  const [eliminando, setEliminando] = useState(false);
  const [errorAlEliminar, setErrorAlEliminar] = useState<string | null>(null);
  const [proposalFilter, setProposalFilter] = useState<"all" | "pending" | "approved" | "rejected" | "completed" | "disputed">("all");
  const [confirmingJobId, setConfirmingJobId] = useState<string | null>(null);
  const [confirmingProposalJobId, setConfirmingProposalJobId] = useState<string | null>(null);
  const [showConfirmationSuccessModal, setShowConfirmationSuccessModal] = useState(false);
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [jobContracts, setJobContracts] = useState<Record<string, ContractInfo>>({});
  const [proposalContracts, setProposalContracts] = useState<Record<string, ContractInfo>>({});
  // Encuesta post-trabajo pendiente tras completarse el contrato
  const [postWorkPending, setPostWorkPending] = useState(false);

  // Availability state
  const [showAvailability, setShowAvailability] = useState(false);
  const [availabilitySlots, setAvailabilitySlots] = useState<AvailabilitySlot[]>([]);
  const [isAvailabilityPublic, setIsAvailabilityPublic] = useState(false);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [savingAvailability, setSavingAvailability] = useState(false);
  const [showAvailabilitySuccessModal, setShowAvailabilitySuccessModal] = useState(false);
  const availabilityDirty = useRef(false);
  const availabilitySlotsRef = useRef<AvailabilitySlot[]>([]);
  const isAvailabilityPublicRef = useRef(false);
  const availabilityLocallyModified = useRef(false);

  const fetchMyJobs = useCallback(async () => {
    // La ruedita de pantalla entera es solo para la primera carga (el estado arranca en «cargando»). Las recargas (la reconexión del aviso en vivo,
    // un trabajo o un pago que cambia) se hacen por detrás: antes cada una tapaba la pantalla y al entrar «se actualizaba 3 veces» (dueño, 2026-12-23).
    try {
      const response = await fetch("/api/jobs/my-jobs", {
        credentials: "include",
      });
      const data = await response.json();

      if (data.success) {
        setJobs(data.jobs || []);
      }
    } catch (error) {
      console.error("❌ Error fetching my jobs:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchMyProposals = useCallback(async () => {
    if (!token) return;
    try {
      const response = await fetch("/api/proposals?type=sent", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await response.json();

      if (data.success) {
        setProposals(data.proposals || []);
      }
    } catch (error) {
      console.error("❌ Error fetching proposals:", error);
    } finally {
      setLoadingProposals(false);
    }
  }, [token]);

  // Fetch contract info for jobs that need confirmation
  const fetchJobContract = useCallback(async (jobId: string) => {
    if (!token) return;
    try {
      const response = await fetch(`/api/contracts/by-job/${jobId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (data.success && data.contract) {
        setJobContracts(prev => ({
          ...prev,
          [jobId]: {
            id: data.contract.id,
            clientConfirmed: data.contract.clientConfirmed,
            doerConfirmed: data.contract.doerConfirmed,
            status: data.contract.status,
          }
        }));
      }
    } catch (error) {
      console.error(`Error fetching contract for job ${jobId}:`, error);
    }
  }, [token]);

  // Handle confirm work for client (owner of job)
  const handleConfirmWork = async (jobId: string) => {
    const contract = jobContracts[jobId];
    if (!contract || !token) return;

    setConfirmingJobId(jobId);
    try {
      const response = await fetch(`/api/contracts/${contract.id}/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await response.json();
      if (data.success) {
        setJobContracts(prev => ({
          ...prev,
          [jobId]: {
            ...prev[jobId],
            clientConfirmed: data.contract?.clientConfirmed ?? prev[jobId]?.clientConfirmed,
            doerConfirmed: data.contract?.doerConfirmed ?? prev[jobId]?.doerConfirmed,
            status: data.contract?.status ?? prev[jobId]?.status,
          }
        }));
        // Show success modal
        setShowConfirmationSuccessModal(true);
        // Refresh jobs list if contract completed
        if (data.contract?.status === 'completed') {
          fetchMyJobs();
          // Al completarse queda pendiente la puntuación post-trabajo
          setPostWorkPending(true);
        }
      } else {
        setErrorMessage(data.message || 'Error al confirmar el trabajo');
        setShowErrorModal(true);
      }
    } catch (error) {
      console.error('Error confirming work:', error);
      setErrorMessage('Error al confirmar el trabajo');
      setShowErrorModal(true);
    } finally {
      setConfirmingJobId(null);
    }
  };

  // Fetch contracts for jobs that have ended and need confirmation
  useEffect(() => {
    const now = new Date();
    jobs.forEach(job => {
      if (job.endDate && new Date(job.endDate) <= now &&
          job.status === 'in_progress' &&
          !jobContracts[job.id]) {
        fetchJobContract(job.id);
      }
    });
  }, [jobs, jobContracts, fetchJobContract]);

  // Fetch contract info for proposals that need confirmation (worker side)
  const fetchProposalContract = useCallback(async (jobId: string) => {
    if (!token) return;
    try {
      const response = await fetch(`/api/contracts/by-job/${jobId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (data.success && data.contract) {
        setProposalContracts(prev => ({
          ...prev,
          [jobId]: {
            id: data.contract.id,
            clientConfirmed: data.contract.clientConfirmed,
            doerConfirmed: data.contract.doerConfirmed,
            status: data.contract.status,
          }
        }));
      }
    } catch (error) {
      console.error(`Error fetching contract for proposal job ${jobId}:`, error);
    }
  }, [token]);

  // Handle confirm work for worker (from proposals)
  const handleConfirmProposalWork = async (jobId: string) => {
    const contract = proposalContracts[jobId];
    if (!contract || !token) return;

    setConfirmingProposalJobId(jobId);
    try {
      const response = await fetch(`/api/contracts/${contract.id}/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await response.json();
      if (data.success) {
        setProposalContracts(prev => ({
          ...prev,
          [jobId]: {
            ...prev[jobId],
            clientConfirmed: data.contract?.clientConfirmed ?? prev[jobId]?.clientConfirmed,
            doerConfirmed: data.contract?.doerConfirmed ?? prev[jobId]?.doerConfirmed,
            status: data.contract?.status ?? prev[jobId]?.status,
          }
        }));
        // Show success modal
        setShowConfirmationSuccessModal(true);
        // Refresh proposals list if contract completed
        if (data.contract?.status === 'completed') {
          fetchMyProposals();
          // Al completarse queda pendiente la puntuación post-trabajo
          setPostWorkPending(true);
        }
      } else {
        setErrorMessage(data.message || 'Error al confirmar el trabajo');
        setShowErrorModal(true);
      }
    } catch (error) {
      console.error('Error confirming work:', error);
      setErrorMessage('Error al confirmar el trabajo');
      setShowErrorModal(true);
    } finally {
      setConfirmingProposalJobId(null);
    }
  };

  // Fetch contracts for approved proposals that have ended and need confirmation
  useEffect(() => {
    const now = new Date();
    proposals.forEach(proposal => {
      if (proposal.status === 'approved' && proposal.job &&
          proposal.job.endDate && new Date(proposal.job.endDate) <= now &&
          (proposal.job.status === 'open' || proposal.job.status === 'in_progress') &&
          !proposalContracts[proposal.job.id]) {
        fetchProposalContract(proposal.job.id);
      }
    });
  }, [proposals, proposalContracts, fetchProposalContract]);

  useEffect(() => {
    fetchMyJobs();
  }, [fetchMyJobs]);

  useEffect(() => {
    fetchMyProposals();
  }, [fetchMyProposals]);

  // On mount: refresh user to get fresh data from server
  useEffect(() => {
    refreshUser().catch(() => {});
    return () => { availabilityLocallyModified.current = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync from user context (always, unless user has made local changes)
  useEffect(() => {
    if (user && !availabilityLocallyModified.current) {
      const slots = user.availabilitySchedule?.slots || [];
      const isPublic = user.isAvailabilityPublic || false;
      setAvailabilitySlots(slots);
      setIsAvailabilityPublic(isPublic);
      availabilitySlotsRef.current = slots;
      isAvailabilityPublicRef.current = isPublic;
    }
  }, [user]);

  const getSlotsForDay = (day: number) => availabilitySlots.filter((s) => s.day === day);

  // Save to server and update auth context
  const saveToServer = useCallback(async (slots: AvailabilitySlot[], isPublic: boolean) => {
    setSavingAvailability(true);
    try {
      const response = await fetch('/api/auth/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        credentials: 'include',
        body: JSON.stringify({
          availabilitySchedule: { timezone: 'America/Argentina/Buenos_Aires', slots, exceptions: [] },
          isAvailabilityPublic: isPublic,
        }),
      });
      const data = await response.json();
      if (!data.success) {
        setErrorMessage(data.message || 'Error al guardar disponibilidad');
        setShowErrorModal(true);
      }
    } catch {
      setErrorMessage('Error de conexión al guardar disponibilidad');
      setShowErrorModal(true);
    } finally {
      setSavingAvailability(false);
    }
  }, [token]);

  const addSlot = (day: number) => {
    availabilityLocallyModified.current = true;
    const next = [...availabilitySlotsRef.current, { day, start: '09:00', end: '18:00' }];
    availabilitySlotsRef.current = next;
    setAvailabilitySlots(next);
    saveToServer(next, isAvailabilityPublicRef.current);
  };

  const removeSlot = (day: number, index: number) => {
    availabilityLocallyModified.current = true;
    const dayIndexes: number[] = [];
    availabilitySlotsRef.current.forEach((s, i) => { if (s.day === day) dayIndexes.push(i); });
    const globalIndex = dayIndexes[index];
    const next = availabilitySlotsRef.current.filter((_, i) => i !== globalIndex);
    availabilitySlotsRef.current = next;
    setAvailabilitySlots(next);
    saveToServer(next, isAvailabilityPublicRef.current);
  };

  const updateSlotTime = (day: number, slotIndex: number, field: 'start' | 'end', value: string) => {
    availabilityLocallyModified.current = true;
    availabilityDirty.current = true;
    const filtered = value.replace(/[^0-9:]/g, '').slice(0, 5);
    const dayIndexes: number[] = [];
    availabilitySlotsRef.current.forEach((s, i) => { if (s.day === day) dayIndexes.push(i); });
    const globalIndex = dayIndexes[slotIndex];
    const next = availabilitySlotsRef.current.map((s, i) => (i === globalIndex ? { ...s, [field]: filtered } : s));
    availabilitySlotsRef.current = next;
    setAvailabilitySlots(next);
  };

  const toggleAvailabilityPublic = () => {
    availabilityLocallyModified.current = true;
    const nextPublic = !isAvailabilityPublicRef.current;
    isAvailabilityPublicRef.current = nextPublic;
    setIsAvailabilityPublic(nextPublic);
    saveToServer(availabilitySlotsRef.current, nextPublic);
  };

  // Calendar context menu callbacks
  const handleCalendarAddAvailability = useCallback((day: number, start: string, end: string) => {
    availabilityLocallyModified.current = true;
    const next = [...availabilitySlotsRef.current, { day, start, end }];
    availabilitySlotsRef.current = next;
    setAvailabilitySlots(next);
    saveToServer(next, isAvailabilityPublicRef.current);
  }, [saveToServer]);

  const handleCalendarRemoveAvailability = useCallback((day: number, globalIndex: number) => {
    availabilityLocallyModified.current = true;
    const next = availabilitySlotsRef.current.filter((_, i) => i !== globalIndex);
    availabilitySlotsRef.current = next;
    setAvailabilitySlots(next);
    saveToServer(next, isAvailabilityPublicRef.current);
  }, [saveToServer]);

  // Debounced save only for time input changes
  useEffect(() => {
    if (!availabilityDirty.current) return;
    const timer = setTimeout(() => {
      availabilityDirty.current = false;
      saveToServer(availabilitySlotsRef.current, isAvailabilityPublicRef.current);
    }, 800);
    return () => clearTimeout(timer);
  }, [availabilitySlots, saveToServer]);

  // Un trabajo, una propuesta o un contrato mío que cambia (o volver la conexión) recarga las dos listas, una sola vez aunque lleguen varios avisos juntos.
  const recargarMisTrabajos = useRecargaJuntada(() => {
    fetchMyJobs();
    fetchMyProposals();
  });
  useEventoEnVivo(
    ['job:updated', 'myjobs:refresh', 'jobs:refresh', 'proposal:new', 'proposal:updated', 'contract:updated', 'payment:updated', 'socket:reconectado'],
    recargarMisTrabajos,
  );

  const getStatusColor = (status: string) => {
    switch (status) {
      case "published":
      case "open":
        return "bg-green-100 text-green-800 dark:bg-green-900/20 dark:text-green-400";
      case "draft":
        return "bg-slate-100 text-slate-800 dark:bg-slate-900/20 dark:text-slate-400";
      case "pending_payment":
        return "bg-amber-100 text-amber-800 dark:bg-amber-900/20 dark:text-amber-400";
      case "pending_approval":
        return "bg-orange-100 text-orange-800 dark:bg-orange-900/20 dark:text-orange-400";
      case "completed":
        return "bg-blue-100 text-blue-800 dark:bg-blue-900/20 dark:text-blue-400";
      case "cancelled":
        return "bg-red-100 text-red-800 dark:bg-red-900/20 dark:text-red-400";
      case "in_progress":
        return "bg-sky-100 text-sky-800 dark:bg-sky-900/20 dark:text-sky-400";
      case "disputed":
        return "bg-orange-100 text-orange-800 dark:bg-orange-900/20 dark:text-orange-400";
      default:
        return "bg-slate-100 text-slate-800 dark:bg-slate-900/20 dark:text-slate-400";
    }
  };

  const getStatusLabel = (status: string) => {
    const labels: Record<string, string> = {
      published: t('jobs.status.published', 'Publicado'),
      open: t('jobs.status.open', 'Abierto'),
      draft: t('jobs.status.draft', 'Borrador'),
      pending_payment: t('jobs.status.pending_payment', 'Pendiente de Pago'),
      pending_approval: t('jobs.status.pending_approval', 'Pendiente de Aprobación'),
      completed: t('jobs.status.completed', 'Completado'),
      cancelled: t('jobs.status.cancelled', 'Cancelado'),
      suspended: t('jobs.status.suspended', 'Pausada: falta la fecha de fin'),
      in_progress: t('jobs.status.in_progress', 'En Progreso'),
      pending: t('jobs.status.pending', 'Pendiente'),
      approved: t('jobs.status.approved', 'Aprobada'),
      rejected: t('jobs.status.rejected', 'Rechazada'),
      disputed: t('jobs.status.disputed', 'En Disputa'),
    };
    return labels[status] || status;
  };

  const getProposalStatusColor = (status: string) => {
    switch (status) {
      case "pending":
        return "bg-amber-100 text-amber-800 dark:bg-amber-900/20 dark:text-amber-400";
      case "approved":
        return "bg-green-100 text-green-800 dark:bg-green-900/20 dark:text-green-400";
      case "rejected":
        return "bg-red-100 text-red-800 dark:bg-red-900/20 dark:text-red-400";
      default:
        return "bg-slate-100 text-slate-800 dark:bg-slate-900/20 dark:text-slate-400";
    }
  };

  const getPaymentStatusBadge = (job: Job) => {
    if (!job.payment) return null;

    const { status, requiresProof, proofSubmitted } = job.payment;

    if (status === "pending" && requiresProof && !proofSubmitted) {
      return (
        <div className="flex items-center gap-2 px-3 py-1 bg-amber-100 dark:bg-amber-900/20 text-amber-800 dark:text-amber-400 rounded-full text-xs font-medium">
          <Upload className="h-3 w-3" />
          <span>{t('jobs.uploadProof', 'Subir Comprobante')}</span>
        </div>
      );
    }

    if (status === "pending" && requiresProof && proofSubmitted) {
      return (
        <div className="flex items-center gap-2 px-3 py-1 bg-sky-100 dark:bg-sky-900/20 text-sky-800 dark:text-sky-400 rounded-full text-xs font-medium">
          <Clock className="h-3 w-3" />
          <span>{t('jobs.paymentInReview', 'Pago en Revisión')}</span>
        </div>
      );
    }

    if (status === "approved" || status === "completed") {
      return (
        <div className="flex items-center gap-2 px-3 py-1 bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400 rounded-full text-xs font-medium">
          <CheckCircle className="h-3 w-3" />
          <span>{t('jobs.paymentApproved', 'Pago Aprobado')}</span>
        </div>
      );
    }

    if (status === "pending") {
      return (
        <div className="flex items-center gap-2 px-3 py-1 bg-amber-100 dark:bg-amber-900/20 text-amber-800 dark:text-amber-400 rounded-full text-xs font-medium">
          <AlertCircle className="h-3 w-3" />
          <span>{t('jobs.paymentPending', 'Pago Pendiente')}</span>
        </div>
      );
    }

    return null;
  };

  /** El trabajo ya empezó, terminó o se canceló: el estado que importa es el de punta a punta, no el de la publicación. */
  const estadoAvanzado = (status: string) => ['in_progress', 'completed', 'cancelled'].includes(status);
  /** Un trabajo creado pero sin pagar (estado «draft» sin publicación pagada) está PENDIENTE DE PAGO: «Borrador» confundía. */
  const estaPendienteDePago = (job: Job) => pendienteDePago(job as any);
  /** Los que se pueden eliminar sin tocar plata: sin pagar o ya cancelados. El resto se cancela (con sus reglas de devolución). */
  const sePuedeEliminar = (job: Job) => job.status === "cancelled" || (["draft", "pending_payment"].includes(job.status) && !(job as any).publicationPaid);

  const eliminarTrabajo = async () => {
    if (!trabajoAEliminar) return;
    setEliminando(true);
    setErrorAlEliminar(null);
    try {
      const res = await fetch(`/api/jobs/${trabajoAEliminar.id}`, { method: "DELETE", credentials: "include", headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (!res.ok || data.success === false) {
        setErrorAlEliminar(data.message || "No se pudo eliminar el trabajo.");
      } else {
        setJobs((prev) => prev.filter((j) => j.id !== trabajoAEliminar.id));
        setPapelera(null); // la próxima vez que se abra la papelera se vuelve a pedir: ahora está ahí
        setTrabajoAEliminar(null);
      }
    } catch (e: any) {
      setErrorAlEliminar(e?.message || "No se pudo eliminar el trabajo.");
    } finally {
      setEliminando(false);
    }
  };

  /** Cómo estaba al eliminarlo: así vuelve. */
  const comoEstaba = (status?: string) => ({ draft: 'Borrador sin pagar', pending_payment: 'Pendiente de pago', cancelled: 'Cancelado', rejected: 'Rechazado' } as Record<string, string>)[String(status)] || status || '';

  const recuperarTrabajo = async (id: string) => {
    setRecuperando(id);
    setAvisoDeLaPapelera(null);
    try {
      const r = await fetch(`/api/jobs/${id}/restore`, { method: "POST", credentials: "include", headers: { Authorization: `Bearer ${token}` } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.message || "No se pudo recuperar el trabajo.");
      setPapelera((p) => (p ? p.filter((x) => x.id !== id) : p));
      setAvisoDeLaPapelera({ texto: `«${d.job.title}» volvió a tu lista, como estaba.` });
      await fetchMyJobs();
    } catch (e: any) {
      setAvisoDeLaPapelera({ texto: e?.message || "No se pudo recuperar el trabajo.", error: true });
    } finally {
      setRecuperando(null);
    }
  };

  const getFilteredJobs = () => {
    // El mismo grupo que cuentan las tarjetas (shared/jobs/gruposDeMisTrabajos.ts): lo que dice la tarjeta es lo que muestra la lista.
    return jobs.filter((job) => filter === "all" || grupoDeMiTrabajo(job as any) === filter);
  };

  const getFilteredProposals = () => {
    return proposals.filter((proposal) => {
      if (!proposal.job) return false; // Skip proposals with null job
      if (proposalFilter === "pending") return proposal.status === "pending";
      if (proposalFilter === "approved") return proposal.status === "approved";
      if (proposalFilter === "rejected") return proposal.status === "rejected";
      if (proposalFilter === "completed") return proposal.job.status === "completed";
      if (proposalFilter === "disputed") return proposal.job.status === "disputed";
      return true;
    });
  };

  // Trabajos terminados en que participó (cada uno una sola vez). Salen de sus CONTRATOS terminados: un trabajo que llegó sin postulación (contrato directo, cargado por
  // el equipo) también cuenta. Se suman las publicaciones propias terminadas.
  const [contratosTerminados, setContratosTerminados] = useState<any[]>([]);
  useEffect(() => {
    if (!token) return;
    let vigente = true;
    fetch("/api/contracts?status=completed&limit=100", { credentials: "include", headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((d) => { if (vigente && d?.success) setContratosTerminados(d.contracts || []); })
      .catch(() => { /* quedan las publicaciones y postulaciones ya cargadas */ });
    return () => { vigente = false; };
  }, [token, jobs, proposals]);
  const realizados: TrabajoRealizado[] = (() => {
    const porId = new Map<string, TrabajoRealizado>();
    for (const c of contratosTerminados) if (c.job?.id && !porId.has(String(c.job.id))) porId.set(String(c.job.id), { id: String(c.job.id), titulo: c.job.title, como: String(c.doerId) === String(user?.id) ? "trabajaste" : "contrataste" });
    for (const p of proposals) if (p.status === "approved" && p.job?.status === "completed" && !porId.has(String(p.job.id))) porId.set(String(p.job.id), { id: String(p.job.id), titulo: p.job.title, como: "trabajaste" });
    for (const j of jobs) if (j.status === "completed" && !porId.has(String(j.id))) porId.set(String(j.id), { id: String(j.id), titulo: j.title, como: "contrataste" });
    return [...porId.values()];
  })();
  const compartidos = useTrabajosCompartidos(token);

  const filteredJobs = getFilteredJobs();
  const filteredProposals = getFilteredProposals();

  // Cada trabajo cae en UN grupo (shared/jobs/gruposDeMisTrabajos.ts): las tarjetas suman el total.
  const grupos = contarMisTrabajos(jobs as any[]);
  const publishedCount = grupos.published;
  const pendingPaymentCount = grupos.pending_payment;
  const cancelledCount = grupos.cancelled;
  const pendingApprovalCount = grupos.pending_approval;
  const inProgressCount = grupos.in_progress;
  const pausedCount = grupos.paused;
  // Los borradores del servidor MÁS el que está a medio completar en este navegador (el mismo que ofrece el inicio).
  const draftCount = grupos.draft + (borradorLocal ? 1 : 0);
  const mostrarBorradorLocal = !!borradorLocal && (filter === "all" || filter === "draft");
  const completedJobsCount = grupos.completed;
  const disputedJobsCount = grupos.disputed;

  // Count proposals by status
  const pendingProposalsCount = proposals.filter(p => p.status === "pending").length;
  const approvedProposalsCount = proposals.filter(p => p.status === "approved").length;
  const rejectedProposalsCount = proposals.filter(p => p.status === "rejected").length;
  const completedProposalsCount = proposals.filter(p => p.job?.status === "completed").length;
  const disputedProposalsCount = proposals.filter(p => p.job?.status === "disputed").length;

  // Transform data for calendar - memoized to prevent unnecessary re-renders
  const calendarJobs = useMemo(() => mainTab === "published"
    ? filteredJobs.map(job => ({
        id: job.id,
        title: job.title,
        description: job.description,
        price: job.price,
        category: job.category,
        location: job.location,
        startDate: job.startDate || job.createdAt,
        endDate: job.endDate,
        status: job.status,
      }))
    : filteredProposals.map(p => ({
        id: p.job.id,
        title: p.job.title,
        description: p.job.description,
        price: p.proposedPrice || p.job.price,
        category: p.job.category,
        location: p.job.location,
        startDate: p.job.startDate,
        endDate: p.job.endDate,
        status: p.job.status,
        proposalStatus: p.status,
      })),
  [filteredJobs, filteredProposals, mainTab]);

  if (loading && loadingProposals) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-sky-500 mx-auto"></div>
          <p className="mt-4 text-slate-600 dark:text-slate-400">{t('common.loading', 'Cargando...')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900">
      <div className="container mx-auto px-4 py-8">
        {/* Header */}
        <div className="mb-8 flex items-start justify-between">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 dark:text-white">
              {t('jobs.myJobs', 'Agenda Do')}
              <InfoIcono ayuda="Mis trabajos" className="ml-2" />
            </h1>
            <p className="mt-2 text-slate-600 dark:text-slate-400">
              {t('jobs.myJobsSubtitle', 'Administra tus trabajos publicados y postulaciones')}
            </p>
          </div>
          <div className="flex items-center gap-4">
            {/* View mode toggle */}
            <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
              <button
                onClick={() => setViewMode("list")}
                className={`p-2 ${viewMode === "list" ? 'bg-sky-500 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'}`}
                title={t('jobs.listView')}
              >
                <List className="h-5 w-5" />
              </button>
              <button
                onClick={() => setViewMode("calendar")}
                data-guia="vista-calendario"
                className={`p-2 border-l border-slate-200 dark:border-slate-700 ${viewMode === "calendar" ? 'bg-sky-500 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'}`}
                title={t('jobs.calendarView')}
              >
                <CalendarDays className="h-5 w-5" />
              </button>
            </div>

            {/* Connection status */}
            <div className="flex items-center gap-2 text-sm">
              {isConnected ? (
                <>
                  <Wifi className="h-4 w-4 text-green-500" />
                  <span className="text-green-600 dark:text-green-400">{t('common.realTime', 'Tiempo real')}</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-4 w-4 text-slate-400" />
                  <span className="text-slate-500">{t('common.disconnected', 'Sin conexión')}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Availability Schedule */}
        <div className="mb-6 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
          <button
            onClick={() => setShowAvailability(!showAvailability)}
            className="w-full flex items-center justify-between px-5 py-4 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
          >
            <div className="flex items-center gap-3">
              <Clock className="h-5 w-5 text-sky-500" />
              <span className="font-semibold text-slate-900 dark:text-white">{t('jobs.availability', 'Disponibilidad')}</span>
              <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full ${isAvailabilityPublic ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400'}`}>
                {isAvailabilityPublic ? <><Eye className="h-3 w-3" /> {t('jobs.public', 'Pública')}</> : <><EyeOff className="h-3 w-3" /> {t('jobs.private', 'Privada')}</>}
              </span>
            </div>
            {showAvailability ? <ChevronUp className="h-5 w-5 text-slate-400" /> : <ChevronDown className="h-5 w-5 text-slate-400" />}
          </button>

          {showAvailability && (
            <div className="px-5 pb-5 border-t border-slate-100 dark:border-slate-700">
              {/* Public toggle */}
              <div className="flex items-center justify-between py-3">
                <span className="text-sm text-slate-600 dark:text-slate-400">{t('jobs.visibleOnProfile', 'Visible en tu perfil público')}</span>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isAvailabilityPublic}
                    onChange={toggleAvailabilityPublic}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-sky-300 dark:peer-focus:ring-sky-800 rounded-full peer dark:bg-slate-600 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-sky-500"></div>
                </label>
              </div>

              {/* Day selector */}
              <div className="flex gap-2 mb-4">
                {DAY_NAMES.map((name, index) => {
                  const hasSlots = getSlotsForDay(index).length > 0;
                  const isSelected = selectedDay === index;
                  return (
                    <button
                      key={index}
                      onClick={() => setSelectedDay(isSelected ? null : index)}
                      className={`flex-1 py-2 text-xs font-medium rounded-lg border transition-colors ${
                        isSelected
                          ? 'bg-sky-500 text-white border-sky-500'
                          : hasSlots
                          ? 'bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-900/20 dark:text-sky-400 dark:border-sky-700'
                          : 'bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-700 dark:text-slate-400 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-600'
                      }`}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>

              {/* Slots for selected day */}
              {selectedDay !== null && (
                <div className="mb-4">
                  <div className="flex items-center justify-between mb-3">
                    <span className="font-medium text-slate-900 dark:text-white">{DAY_NAMES_FULL[selectedDay]}</span>
                    <button
                      onClick={() => addSlot(selectedDay)}
                      className="flex items-center gap-1 text-xs font-medium text-sky-600 hover:text-sky-700 bg-sky-50 dark:bg-sky-900/20 px-3 py-1.5 rounded-lg transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t('jobs.addSchedule', 'Agregar horario')}
                    </button>
                  </div>

                  {getSlotsForDay(selectedDay).length === 0 ? (
                    <p className="text-sm text-slate-400 dark:text-slate-500 text-center py-3">{t('jobs.noSchedules', 'Sin horarios configurados')}</p>
                  ) : (
                    <div className="space-y-2">
                      {getSlotsForDay(selectedDay).map((slot, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={slot.start}
                            onChange={(e) => updateSlotTime(selectedDay, i, 'start', e.target.value)}
                            placeholder="09:00"
                            maxLength={5}
                            className="w-24 text-center px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 focus:border-transparent"
                          />
                          <span className="text-slate-400 text-sm">a</span>
                          <input
                            type="text"
                            value={slot.end}
                            onChange={(e) => updateSlotTime(selectedDay, i, 'end', e.target.value)}
                            placeholder="18:00"
                            maxLength={5}
                            className="w-24 text-center px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 focus:border-transparent"
                          />
                          {buildAvailabilityGoogleCalUrl(slot) ? (
                          <a
                            href={buildAvailabilityGoogleCalUrl(slot)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-2 text-sky-500 hover:bg-sky-50 dark:hover:bg-sky-900/20 rounded-lg transition-colors"
                            title={t('jobs.addToGoogleCalendar')}
                          >
                            <ExternalLink className="h-4 w-4" />
                          </a>
                          ) : (
                          <span className="p-2 text-slate-300 dark:text-slate-600 cursor-default">
                            <ExternalLink className="h-4 w-4" />
                          </span>
                          )}
                          <button
                            onClick={() => removeSlot(selectedDay, i)}
                            className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Auto-save indicator */}
              {savingAvailability && (
                <div className="flex items-center justify-center gap-2 py-2 text-slate-500 dark:text-slate-400 text-sm">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t('common.saving', 'Guardando...')}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Main Tabs: las dos son para todas las cuentas (una sola cuenta para todo, shared/cuenta/capacidades.ts) */}
        <div className="mb-6 flex items-center gap-2">
        <Pestanas
          className="flex-1"
          tamano="grande"
          ariaLabel="Mis publicaciones, mis postulaciones y mis trabajos realizados"
          valor={mainTab}
          onCambiar={setMainTab}
          opciones={[
            { id: "published" as const, texto: t('jobs.myPublications', 'Mis Publicaciones'), icono: <Briefcase className="h-5 w-5" />, insignia: jobs.length },
            { id: "applied" as const, texto: t('jobs.myApplications', 'Mis Postulaciones'), icono: <Send className="h-5 w-5" />, insignia: proposals.length },
            { id: "done" as const, texto: 'Realizados', icono: <CheckCircle className="h-5 w-5" />, insignia: realizados.length },
          ]}
        />
        <InfoIcono ayuda={mainTab === "published" ? "Mis publicaciones" : mainTab === "applied" ? "Mis aplicaciones" : "Trabajos realizados"} />
        </div>

        {/* Realizados: separados en los que ya compartió en su perfil y los que no */}
        {mainTab === "done" && <TrabajosRealizados trabajos={realizados} compartidos={compartidos} inicial={searchParams.get("compartidos") === "si" ? "si" : "no"} />}

        {/* Calendar View */}
        {viewMode === "calendar" && mainTab !== "done" && (
          <JobsCalendar
            jobs={calendarJobs}
            title={mainTab === "published" ? t('jobs.calendarPublished') : t('jobs.calendarApplied')}
            availabilitySlots={availabilitySlots}
            onAddAvailability={handleCalendarAddAvailability}
            onRemoveAvailability={handleCalendarRemoveAvailability}
          />
        )}

        {/* List View - Published Jobs */}
        {viewMode === "list" && mainTab === "published" && (
          <>
            {/* Stats Cards — clickable filters */}
            <div className="grid grid-cols-2 md:grid-cols-5 xl:grid-cols-10 gap-4 mb-6">
              {[
                { key: "all" as const, label: t('common.total', 'Total'), count: jobs.length + (borradorLocal ? 1 : 0), icon: <Briefcase className="h-8 w-8 text-slate-400" />, activeColor: "border-sky-500 bg-sky-50 dark:bg-sky-900/20 ring-2 ring-sky-400/20" },
                { key: "in_progress" as const, label: t('jobs.filter.inProgress', 'En curso'), count: inProgressCount, icon: <Clock className="h-8 w-8 text-sky-500" />, numColor: "text-sky-600", activeColor: "border-sky-500 bg-sky-50 dark:bg-sky-900/20 ring-2 ring-sky-400/20" },
                { key: "paused" as const, label: t('jobs.filter.paused', 'Pausados'), count: pausedCount, icon: <AlertCircle className="h-8 w-8 text-slate-400" />, numColor: "text-slate-600", activeColor: "border-slate-500 bg-slate-100 dark:bg-slate-700/50 ring-2 ring-slate-400/20" },
                { key: "published" as const, label: t('jobs.filter.published', 'Publicados'), count: publishedCount, icon: <CheckCircle className="h-8 w-8 text-green-500" />, numColor: "text-green-600", activeColor: "border-green-500 bg-green-50 dark:bg-green-900/20 ring-2 ring-green-400/20" },
                { key: "completed" as const, label: t('jobs.filter.completed', 'Completados'), count: completedJobsCount, icon: <Trophy className="h-8 w-8 text-blue-500" />, numColor: "text-blue-600", activeColor: "border-blue-500 bg-blue-50 dark:bg-blue-900/20 ring-2 ring-blue-400/20" },
                { key: "disputed" as const, label: t('jobs.filter.disputed', 'En Disputa'), count: disputedJobsCount, icon: <AlertTriangle className="h-8 w-8 text-orange-500" />, numColor: "text-orange-600", activeColor: "border-orange-500 bg-orange-50 dark:bg-orange-900/20 ring-2 ring-orange-400/20" },
                { key: "pending_payment" as const, label: t('jobs.filter.pendingPayment', 'Pago Pendiente'), count: pendingPaymentCount, icon: <AlertCircle className="h-8 w-8 text-amber-500" />, numColor: "text-amber-600", activeColor: "border-amber-500 bg-amber-50 dark:bg-amber-900/20 ring-2 ring-amber-400/20" },
                { key: "pending_approval" as const, label: t('jobs.filter.pendingApproval', 'Pendiente de aprobación'), count: pendingApprovalCount, icon: <Clock className="h-8 w-8 text-orange-400" />, numColor: "text-orange-600", activeColor: "border-orange-500 bg-orange-50 dark:bg-orange-900/20 ring-2 ring-orange-400/20" },
                { key: "cancelled" as const, label: t('jobs.filter.cancelled', 'Cancelados'), count: cancelledCount, icon: <AlertCircle className="h-8 w-8 text-red-400" />, numColor: "text-red-600", activeColor: "border-red-500 bg-red-50 dark:bg-red-900/20 ring-2 ring-red-400/20" },
                { key: "draft" as const, label: t('jobs.filter.drafts', 'Borradores'), count: draftCount, icon: <FileText className="h-8 w-8 text-slate-400" />, numColor: "text-slate-600", activeColor: "border-slate-500 bg-slate-100 dark:bg-slate-700/50 ring-2 ring-slate-400/20" },
              ].map(({ key, label, count, icon, numColor, activeColor }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`w-full text-left rounded-xl border p-4 transition-all duration-200 cursor-pointer ${
                    filter === key
                      ? activeColor
                      : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-slate-600 dark:text-slate-400">{label}</p>
                      <p className={`text-2xl font-bold ${numColor ?? (filter === key ? 'text-sky-600 dark:text-sky-400' : 'text-slate-900 dark:text-white')}`}>{count}</p>
                    </div>
                    {icon}
                  </div>
                </button>
              ))}
            </div>

            {/* La papelera es un enlace, no otra tarjeta: lo eliminado queda guardado y se ve 30 días. */}
            <div className="-mt-2 mb-4 flex justify-end">
              <button type="button" onClick={alternarPapelera} aria-expanded={verPapelera} className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800 hover:underline dark:text-slate-400 dark:hover:text-slate-200" data-testid="ver-papelera">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                {verPapelera ? "Ocultar la papelera de trabajos" : "Ver papelera de trabajos"}
              </button>
            </div>
            {verPapelera && (
              <div className="mb-6 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800" data-testid="papelera-de-trabajos">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Papelera de trabajos</h2>
                <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">Los trabajos que eliminaste quedan guardados y se ven acá 30 días; después dejan de verse para vos.</p>
                {avisoDeLaPapelera && (
                  <p role="status" className={`animate-fadeIn mb-3 rounded-lg px-3 py-2 text-sm ${avisoDeLaPapelera.error ? "bg-red-50 text-red-800 dark:bg-red-900/20 dark:text-red-200" : "bg-green-50 text-green-800 dark:bg-green-900/20 dark:text-green-200"}`}>{avisoDeLaPapelera.texto}</p>
                )}
                {cargandoPapelera ? (
                  <Loader2 className="h-5 w-5 animate-spin text-sky-500" aria-label="Cargando" />
                ) : !papelera || papelera.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400" data-testid="papelera-vacia">No hay trabajos eliminados.</p>
                ) : (
                  <ul className="divide-y divide-slate-200 dark:divide-slate-700">
                    {papelera.map((p) => {
                      const quedan = Math.max(0, Math.ceil((new Date(p.dejaDeVerseEl).getTime() - Date.now()) / 86_400_000));
                      return (
                        <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid="trabajo-en-la-papelera">
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-900 dark:text-white">{p.title}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">{comoEstaba(p.status) && <span className="font-medium">Estaba: {comoEstaba(p.status)} · </span>}Eliminado el {new Date(p.eliminadoEl).toLocaleDateString("es-AR")} · deja de verse en {quedan} {quedan === 1 ? "día" : "días"}</p>
                          </div>
                          <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">${Number(p.price).toLocaleString("es-AR")}</span>
                          <button type="button" onClick={() => recuperarTrabajo(p.id)} disabled={recuperando === p.id} className="rounded-lg border border-sky-600 px-3 py-1.5 text-sm font-semibold text-sky-700 hover:bg-sky-50 disabled:opacity-60 dark:text-sky-300 dark:hover:bg-sky-900/20" data-testid="recuperar-trabajo">
                            {recuperando === p.id ? "Recuperando…" : "Recuperar"}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {mostrarBorradorLocal && borradorLocal && (
              <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-100" data-testid="borrador-a-medio-completar">
                <FileText className="h-5 w-5 flex-shrink-0 opacity-70" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{borradorLocal.title.trim() || "Trabajo sin título"}</p>
                  <p className="text-xs opacity-80">Borrador sin publicar · guardado {haceCuanto(borradorLocal.guardadoEl)} en este navegador</p>
                </div>
                <Link to="/contracts/create" className="rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-amber-700">Continuar</Link>
                <button type="button" onClick={descartarBorradorLocal} className="text-sm underline underline-offset-2 opacity-80 hover:opacity-100">Descartar</button>
              </div>
            )}

            {/* Jobs List */}
            {filteredJobs.length === 0 && mostrarBorradorLocal ? null : filteredJobs.length === 0 ? (
              <div className="text-center py-12 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                <Briefcase className="h-12 w-12 text-slate-400 mx-auto mb-4" />
                <p className="text-slate-600 dark:text-slate-400">
                  {t('jobs.noJobs', 'Tus trabajos van a aparecer acá')}
                </p>
                <Link
                  to="/contracts/create"
                  className="mt-4 inline-block px-6 py-2 bg-sky-500 hover:bg-sky-600 text-white font-medium rounded-lg transition-colors"
                >
                  {t('jobs.publishJob', 'Publicar Trabajo')}
                </Link>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredJobs.map((job) => (
                  <div
                    key={job.id}
                    className="block bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-6 hover:shadow-lg transition-shadow"
                  >
                    <div className="flex items-start justify-between mb-4">
                      <div className="flex-1">
                        <div className="flex items-start gap-3 mb-2">
                          <ImagenDelTrabajo trabajo={job} className="h-14 w-20 shrink-0 rounded-lg" />
                          <Link
                            to={`/jobs/${job.id}`}
                            className="text-lg font-bold text-slate-900 dark:text-white hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
                          >
                            {job.title}
                          </Link>
                        </div>
                        <p className="text-sm text-slate-600 dark:text-slate-400 mb-3 line-clamp-2">
                          {job.description}
                        </p>
                        {(() => {
                          // Qué significa el estado y qué sigue: por qué no está en el muro, si hay algo para hacer o solo esperar.
                          const estado = estadoDePublicacion(job);
                          if (!estado.explicacion) return null;
                          const colores = { atencion: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-300', espera: 'border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800 dark:bg-orange-900/20 dark:text-orange-300', bien: 'border-green-200 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-900/20 dark:text-green-300', info: 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-900/20 dark:text-sky-300', cierre: 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300' } as const;
                          return (
                            <div className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm animate-fadeIn ${colores[estado.tono]}`}>
                              <span><strong>{estado.etiqueta}.</strong> {estado.explicacion}</span>
                              {estado.accion && (
                                <Link to={estado.accion.ruta} className="font-semibold underline underline-offset-2">{estado.accion.texto}</Link>
                              )}
                            </div>
                          );
                        })()}
                        <div className="flex flex-wrap items-center gap-2">
                          {/* Cada etiqueta en su momento (pedido del dueño, 2026-11-22): con el trabajo en curso o terminado, el estado de punta a punta (la etiqueta de abajo) reemplaza a «Completado»
                              y a «Pago aprobado», que juntos hacían pensar que el trabajador ya cobró. «Pago aprobado» (el de la publicación) solo se ve antes de que el trabajo empiece. */}
                          {!(estadoAvanzado(job.status) && (job as any).situacion) && (
                            <span className={`px-3 py-1 rounded-full text-xs font-medium ${getStatusColor(job.status === "draft" && estaPendienteDePago(job) ? "pending_payment" : job.status)}`}>
                              {job.status === "draft" && estaPendienteDePago(job) ? t('jobs.status.pending_payment', 'Pendiente de Pago') : rotuloDeEstadoDePublicacion(job, i18n.language)}
                            </span>
                          )}
                          {/* En qué está de punta a punta (el mismo estado que ve el equipo): solo cuando ya hay algo más que contar que «publicado / en revisión». */}
                          {estadoAvanzado(job.status) && <SituacionDeLaOperacion situacion={(job as any).situacion} />}
                          {!estadoAvanzado(job.status) && getPaymentStatusBadge(job)}
                          {/* Tipo de entrega */}
                          {job.singleDelivery === false ? (
                            <span className="px-3 py-1 rounded-full text-xs font-medium bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300">
                              {t('contracts.deliveryTypes.byTasks')}
                            </span>
                          ) : (
                            <span className="px-3 py-1 rounded-full text-xs font-medium bg-sky-100 dark:bg-sky-900/20 text-sky-700 dark:text-sky-300">
                              {t('contracts.deliveryTypes.singleDelivery')}
                            </span>
                          )}
                          {job.category && (
                            <div className="flex items-center gap-1 px-3 py-1 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-400 rounded-full text-xs">
                              <Tag className="h-3 w-3" />
                              <span>{job.category}</span>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="text-right ml-4">
                        <p className="text-2xl font-bold text-sky-600">
                          {precioParaMostrar(job as any)}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{t('common.price', 'Precio')}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-6 text-sm text-slate-600 dark:text-slate-400 mb-4">
                      {job.location && (
                        <div className="flex items-center gap-1">
                          <MapPin className="h-4 w-4" />
                          <span>{job.location}</span>
                        </div>
                      )}
                      {job.startDate && (
                        <div className="flex items-center gap-1">
                          <Calendar className="h-4 w-4" />
                          <span>{new Date(job.startDate).toLocaleDateString("es-AR")}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-1">
                        <FileText className="h-4 w-4" />
                        <span>{job.proposalCount} {t('jobs.proposals', 'propuestas')}</span>
                      </div>
                    </div>

                    {/* Tags */}
                    {job.tags && job.tags.length > 0 && (
                      <div className="flex flex-wrap gap-2 mb-4">
                        {job.tags.map((tag, index) => (
                          <span
                            key={index}
                            className="px-2 py-1 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs rounded"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Action Buttons */}
                    <div className="flex items-center gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                      <Link
                        to={`/jobs/${job.id}`}
                        className="flex items-center gap-2 px-4 py-2 bg-sky-500 hover:bg-sky-600 text-white font-medium rounded-lg transition-colors text-sm"
                      >
                        <Eye className="h-4 w-4" />
                        {t('common.viewDetails', 'Ver Detalles')}
                      </Link>

                      <div className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium ${
                        job.proposalCount > 0
                          ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 border border-green-300 dark:border-green-600'
                          : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-400'
                      }`}>
                        <FileText className="h-4 w-4" />
                        <span>{job.proposalCount} {job.proposalCount === 1 ? t('jobs.applicant', 'postulado') : t('jobs.applicants', 'postulados')}</span>
                      </div>

                      {sePuedeEliminar(job) && (
                        <button
                          type="button"
                          onClick={() => { setErrorAlEliminar(null); setTrabajoAEliminar(job); }}
                          className="ml-auto flex items-center gap-2 rounded-lg border border-red-300 px-3 py-2 text-sm font-medium text-red-600 transition-colors hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/20"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                          Eliminar
                        </button>
                      )}

                      {job.payment?.requiresProof && !job.payment?.proofSubmitted && (
                        <Link
                          to={job.payment?.id ? `/payments/${job.payment.id}/comprobante` : `/jobs/${job.id}/payment`}
                          className="flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white font-medium rounded-lg transition-colors text-sm"
                        >
                          <Upload className="h-4 w-4" />
                          {t('jobs.uploadProof', 'Subir Comprobante')}
                        </Link>
                      )}

                      {/* Confirm button for jobs that have ended */}
                      {job.endDate && new Date(job.endDate) <= new Date() &&
                        (job.status === 'open' || job.status === 'in_progress') &&
                        jobContracts[job.id] && !jobContracts[job.id].clientConfirmed && (
                        <button
                          onClick={() => handleConfirmWork(job.id)}
                          disabled={confirmingJobId === job.id}
                          className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white font-medium rounded-lg transition-colors text-sm disabled:opacity-50"
                        >
                          {confirmingJobId === job.id ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              {t('common.confirming', 'Confirmando...')}
                            </>
                          ) : (
                            <>
                              <CheckCircle className="h-4 w-4" />
                              {confirmacionDelFin({ soyQuienTrabaja: false, laOtraParteConfirmo: !!jobContracts[job.id]?.doerConfirmed }).boton}
                            </>
                          )}
                        </button>
                      )}

                      {/* Waiting for worker confirmation */}
                      {job.endDate && new Date(job.endDate) <= new Date() &&
                        (job.status === 'open' || job.status === 'in_progress') &&
                        jobContracts[job.id] && jobContracts[job.id].clientConfirmed && !jobContracts[job.id].doerConfirmed && (
                        <div className="flex items-center gap-2 px-3 py-2 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 rounded-lg text-sm">
                          <Clock className="h-4 w-4" />
                          {t('jobs.waitingWorkerConfirmation', 'Esperando confirmación del trabajador')}
                        </div>
                      )}

                      {job.status === "completed" && <OfertaDeCompartir jobId={String(job.id)} compartidos={compartidos} />}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* List View - Proposals */}
        {viewMode === "list" && mainTab === "applied" && (
          <>
            {/* Stats Cards — clickable filters */}
            <div className="grid grid-cols-2 md:grid-cols-6 gap-4 mb-6">
              {[
                { key: "all" as const, label: t('common.total', 'Total'), count: proposals.length, icon: <Send className="h-8 w-8 text-slate-400" />, activeColor: "border-sky-500 bg-sky-50 dark:bg-sky-900/20 ring-2 ring-sky-400/20" },
                { key: "pending" as const, label: t('jobs.filter.pending', 'Pendientes'), count: pendingProposalsCount, icon: <Clock className="h-8 w-8 text-amber-500" />, numColor: "text-amber-600", activeColor: "border-amber-500 bg-amber-50 dark:bg-amber-900/20 ring-2 ring-amber-400/20" },
                { key: "approved" as const, label: t('jobs.filter.approved', 'Aprobadas'), count: approvedProposalsCount, icon: <CheckCircle className="h-8 w-8 text-green-500" />, numColor: "text-green-600", activeColor: "border-green-500 bg-green-50 dark:bg-green-900/20 ring-2 ring-green-400/20" },
                { key: "completed" as const, label: t('jobs.filter.completed', 'Completados'), count: completedProposalsCount, icon: <Trophy className="h-8 w-8 text-blue-500" />, numColor: "text-blue-600", activeColor: "border-blue-500 bg-blue-50 dark:bg-blue-900/20 ring-2 ring-blue-400/20" },
                { key: "disputed" as const, label: t('jobs.filter.disputed', 'En Disputa'), count: disputedProposalsCount, icon: <AlertTriangle className="h-8 w-8 text-orange-500" />, numColor: "text-orange-600", activeColor: "border-orange-500 bg-orange-50 dark:bg-orange-900/20 ring-2 ring-orange-400/20" },
                { key: "rejected" as const, label: t('jobs.filter.rejected', 'Rechazadas'), count: rejectedProposalsCount, icon: <AlertCircle className="h-8 w-8 text-red-500" />, numColor: "text-red-600", activeColor: "border-red-500 bg-red-50 dark:bg-red-900/20 ring-2 ring-red-400/20" },
              ].map(({ key, label, count, icon, numColor, activeColor }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setProposalFilter(key)}
                  className={`w-full text-left rounded-xl border p-4 transition-all duration-200 cursor-pointer ${
                    proposalFilter === key
                      ? activeColor
                      : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-slate-600 dark:text-slate-400">{label}</p>
                      <p className={`text-2xl font-bold ${numColor ?? (proposalFilter === key ? 'text-sky-600 dark:text-sky-400' : 'text-slate-900 dark:text-white')}`}>{count}</p>
                    </div>
                    {icon}
                  </div>
                </button>
              ))}
            </div>

            {/* Proposals List */}
            {loadingProposals ? (
              <div className="text-center py-12 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sky-500 mx-auto"></div>
                <p className="mt-4 text-slate-600 dark:text-slate-400">{t('jobs.loadingApplications', 'Cargando postulaciones...')}</p>
              </div>
            ) : filteredProposals.length === 0 ? (
              <div className="text-center py-12 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                <Send className="h-12 w-12 text-slate-400 mx-auto mb-4" />
                <p className="text-slate-600 dark:text-slate-400">
                  {t('jobs.noApplications', 'Cuando te postules a un trabajo, lo vas a ver acá')}
                </p>
                <Link
                  to="/"
                  className="mt-4 inline-block px-6 py-2 bg-sky-500 hover:bg-sky-600 text-white font-medium rounded-lg transition-colors"
                >
                  {t('jobs.exploreJobs', 'Explorar Trabajos')}
                </Link>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredProposals.map((proposal) => (
                  <div
                    key={proposal.id}
                    className="block bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-6 hover:shadow-lg transition-shadow"
                  >
                    <div className="flex items-start justify-between mb-4">
                      <div className="flex-1">
                        <div className="flex items-start gap-3 mb-2">
                          <ImagenDelTrabajo trabajo={proposal.job} className="h-14 w-20 shrink-0 rounded-lg" />
                          <Link
                            to={`/jobs/${proposal.job.id}`}
                            className="text-lg font-bold text-slate-900 dark:text-white hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
                          >
                            {proposal.job.title}
                          </Link>
                        </div>
                        <p className="text-sm text-slate-600 dark:text-slate-400 mb-3 line-clamp-2">
                          {proposal.job.description}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          {/* Con el trabajo ya terminado, «Propuesta aprobada» no aporta: lo que importa es que el trabajo se completó (pedido del dueño, 2026-11-23). */}
                          {proposal.job.status !== 'completed' && (
                            <span className={`px-3 py-1 rounded-full text-xs font-medium ${getProposalStatusColor(proposal.status)}`} data-testid="estado-de-la-propuesta">
                              {t('jobs.proposal', 'Propuesta')} {getStatusLabel(proposal.status)}
                            </span>
                          )}
                          <span className={`px-3 py-1 rounded-full text-xs font-medium ${getStatusColor(proposal.job.status)}`}>
                            {t('jobs.job', 'Trabajo')} {rotuloDeEstadoDePublicacion(proposal.job, i18n.language)}
                          </span>
                          {proposal.job.category && (
                            <div className="flex items-center gap-1 px-3 py-1 bg-sky-100 dark:bg-sky-900/20 text-sky-800 dark:text-sky-400 rounded-full text-xs">
                              <Tag className="h-3 w-3" />
                              <span>{proposal.job.category}</span>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="text-right ml-4">
                        <p className="text-2xl font-bold text-sky-600">
                          ${proposal.proposedPrice.toLocaleString()} ARS
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{t('proposals.yourOffer', 'Tu oferta')}</p>
                        {proposal.proposedPrice !== proposal.job.price && (
                          <p className="text-xs text-slate-400 line-through">
                            ${proposal.job.price.toLocaleString()} original
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-6 text-sm text-slate-600 dark:text-slate-400 mb-4">
                      {proposal.job.location && (
                        <div className="flex items-center gap-1">
                          <MapPin className="h-4 w-4" />
                          <span>{proposal.job.location}</span>
                        </div>
                      )}
                      {proposal.job.startDate && (
                        <div className="flex items-center gap-1">
                          <Calendar className="h-4 w-4" />
                          <span>{t('jobs.start', 'Inicio')}: {new Date(proposal.job.startDate).toLocaleDateString("es-AR")}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-1">
                        <Clock className="h-4 w-4" />
                        <span>{t('proposals.sent', 'Enviada')}: {new Date(proposal.createdAt).toLocaleDateString("es-AR")}</span>
                      </div>
                    </div>

                    {/* Cover Letter Preview */}
                    {proposal.coverLetter && (
                      <div className="mb-4 p-3 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">{t('proposals.yourMessage', 'Tu mensaje')}:</p>
                        <p className="text-sm text-slate-700 dark:text-slate-300 line-clamp-2">
                          {proposal.coverLetter}
                        </p>
                      </div>
                    )}

                    {/* Action Buttons */}
                    <div className="flex items-center gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                      <Link
                        to={`/jobs/${proposal.job.id}`}
                        className="flex items-center gap-2 px-4 py-2 bg-sky-500 hover:bg-sky-600 text-white font-medium rounded-lg transition-colors text-sm"
                      >
                        <Eye className="h-4 w-4" />
                        {t('jobs.viewJob', 'Ver Trabajo')}
                      </Link>
                      <button
                        onClick={() => setViewMode("calendar")}
                        className="flex items-center gap-2 px-4 py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 font-medium rounded-lg transition-colors text-sm"
                      >
                        <CalendarDays className="h-4 w-4" />
                        {t('jobs.viewCalendar', 'Ver en Calendario')}
                      </button>

                      {/* Confirm button for workers - proposals that have ended */}
                      {proposal.status === 'approved' &&
                        proposal.job.endDate && new Date(proposal.job.endDate) <= new Date() &&
                        (proposal.job.status === 'open' || proposal.job.status === 'in_progress') &&
                        proposalContracts[proposal.job.id] && !proposalContracts[proposal.job.id].doerConfirmed && (
                        <button
                          onClick={() => handleConfirmProposalWork(proposal.job.id)}
                          disabled={confirmingProposalJobId === proposal.job.id}
                          className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white font-medium rounded-lg transition-colors text-sm disabled:opacity-50"
                        >
                          {confirmingProposalJobId === proposal.job.id ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              {t('common.confirming', 'Confirmando...')}
                            </>
                          ) : (
                            <>
                              <CheckCircle className="h-4 w-4" />
                              {confirmacionDelFin({ soyQuienTrabaja: true, laOtraParteConfirmo: !!proposalContracts[proposal.job.id]?.clientConfirmed }).boton}
                            </>
                          )}
                        </button>
                      )}

                      {/* Waiting for client confirmation */}
                      {proposal.status === 'approved' &&
                        proposal.job.endDate && new Date(proposal.job.endDate) <= new Date() &&
                        (proposal.job.status === 'open' || proposal.job.status === 'in_progress') &&
                        proposalContracts[proposal.job.id] && proposalContracts[proposal.job.id].doerConfirmed && !proposalContracts[proposal.job.id].clientConfirmed && (
                        <div className="flex items-center gap-2 px-3 py-2 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 rounded-lg text-sm">
                          <Clock className="h-4 w-4" />
                          {t('jobs.waitingClientConfirmation', 'Esperando confirmación del cliente')}
                        </div>
                      )}

                      {proposal.job.status === "completed" && proposal.status === "approved" && <OfertaDeCompartir jobId={String(proposal.job.id)} compartidos={compartidos} />}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Confirmation Success Modal */}
      {showConfirmationSuccessModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-green-600 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex flex-col items-center text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-green-500/20 mb-4">
                <CheckCircle className="h-10 w-10 text-green-500" />
              </div>
              <h3 className="text-2xl font-bold text-white mb-2">
                {t('jobs.confirmSuccess', '¡Gracias por confirmar el trabajo!')}
              </h3>
              <p className="text-slate-300">
                {t('jobs.confirmSuccessDesc', 'Gracias por confiar en DoApp, nosotros nos encargamos de que el pago llegue a destino.')}
              </p>
            </div>

            <div className="flex justify-center">
              <button
                onClick={() => {
                  setShowConfirmationSuccessModal(false);
                  // La puntuación post-trabajo es obligatoria: la pide el portero
                  if (postWorkPending) {
                    setPostWorkPending(false);
                    requestPostWorkRatingCheck();
                  }
                }}
                className="rounded-xl bg-gradient-to-r from-green-500 to-green-600 px-8 py-3 font-semibold text-white shadow-lg transition-all hover:from-green-600 hover:to-green-700"
              >
                {t('common.understood', 'Entendido')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Availability Saved Modal */}
      {showAvailabilitySuccessModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-sky-600 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex flex-col items-center text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-sky-500/20 mb-4">
                <CheckCircle className="h-10 w-10 text-sky-500" />
              </div>
              <h3 className="text-2xl font-bold text-white mb-2">
                {t('jobs.availabilitySaved', 'Disponibilidad guardada')}
              </h3>
              <p className="text-slate-300">
                {t('jobs.availabilitySavedDesc', 'Tu agenda de disponibilidad se actualizó correctamente.')}
              </p>
            </div>

            <div className="flex justify-center">
              <button
                onClick={() => setShowAvailabilitySuccessModal(false)}
                className="rounded-xl bg-gradient-to-r from-sky-500 to-sky-600 px-8 py-3 font-semibold text-white shadow-lg transition-all hover:from-sky-600 hover:to-sky-700"
              >
                {t('common.understood', 'Entendido')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Error Modal */}
      {showErrorModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-red-600 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex flex-col items-center text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-red-500/20 mb-4">
                <AlertCircle className="h-10 w-10 text-red-500" />
              </div>
              <h3 className="text-2xl font-bold text-white mb-2">
                Error
              </h3>
              <p className="text-slate-300">
                {errorMessage}
              </p>
            </div>

            <div className="flex justify-center">
              <button
                onClick={() => {
                  setShowErrorModal(false);
                  setErrorMessage("");
                }}
                className="rounded-xl bg-gradient-to-r from-red-500 to-red-600 px-8 py-3 font-semibold text-white shadow-lg transition-all hover:from-red-600 hover:to-red-700"
              >
                {t('common.understood', 'Entendido')}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!trabajoAEliminar}
        tone="danger"
        loading={eliminando}
        title="Eliminar el trabajo"
        confirmLabel="Eliminar"
        message={
          <>
            <p>
              ¿Querés eliminar <strong>{trabajoAEliminar?.title}</strong>? Queda guardado 30 días en «Ver papelera de trabajos» y después deja de verse para vos.
            </p>
            {errorAlEliminar && <p role="alert" className="mt-2 text-red-400">{errorAlEliminar}</p>}
          </>
        }
        onConfirm={eliminarTrabajo}
        onClose={() => setTrabajoAEliminar(null)}
      />
    </div>
  );
}
