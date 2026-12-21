import { rotuloDeEstadoDePublicacion, sePuedeReanudarDesdeModeracion } from "../../../shared/jobs/rotuloDeEstadoDePublicacion";
import { precioParaMostrar } from "../../../shared/jobs/modalidadDePrecio";
import type { RegistroDeMercadoPago } from "../../../shared/pagos/detalleDelPagoDeLaPublicacion";
import { seApruebaConComprobante, sePuedeRegistrarLaTransferencia } from "../../../shared/pagos/aprobacionConComprobante";
import { useState, useEffect, useCallback, useRef } from "react";
import { Helmet } from "react-helmet-async";
import EliminarTrabajoDefinitivamente from "../../components/admin/EliminarTrabajoDefinitivamente";
import { useTranslation } from "react-i18next";
import { Briefcase, CheckCircle, XCircle, Clock, Eye, Search, ArrowUpDown, ArrowUp, ArrowDown, Image as ImageIcon, FileText, Download, Bell, Pause, Play, Ban, Plus, UserCheck, UserX, ExternalLink, Banknote } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import { puedeModerarPublicaciones, SIN_PERMISO_PARA_MODERAR } from "../../../shared/admin/rolesDeModeracion";
import IdBadge from "../../components/admin/IdBadge";
import { statusDescription, jobStatusDescriptions } from "../../utils/statusDescriptions";
import { getImageUrl } from "@/utils/imageUrl";

// Safe date formatter — never throws on null/undefined/invalid dates
const safeDate = (value: any, opts?: Intl.DateTimeFormatOptions): string => {
  if (!value) return '-';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('es-AR', opts);
};
const safeDateTime = (value: any): string => {
  if (!value) return '-';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '-';
  return `${d.toLocaleDateString('es-AR')} ${d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}`;
};
import { useSocket, useCambiosDeAdministracion } from "../../hooks/useSocket";

interface PaymentProof {
  id: string;
  fileUrl: string;
  fileType: 'pdf' | 'png' | 'jpeg' | 'jpg';
  fileName: string;
  status: 'pending' | 'approved' | 'rejected';
  uploadedAt: string;
}

interface Job {
  id: string;
  title: string;
  /** Cuándo lo eliminó su dueño: un trabajo eliminado no se borra, el equipo lo ve siempre. */
  deletedAt?: string | null;
  description?: string;
  summary?: string;
  category: string;
  price?: number;
  budget?: number;
  currency?: string;
  status: string;
  client?: {
    id: string;
    name: string;
    email: string;
    avatar?: string;
  };
  images?: string[];
  paymentProof?: PaymentProof;
  publicationPaid?: boolean;
  publicationPaymentId?: string;
  /** El cliente pidió cancelarla: no se registra ni se aprueba un pago. */
  cancellationRequestedAt?: string | null;
  createdAt: string;
  startDate?: string;
  endDate?: string;
  /** Fechas de antes de la última reprogramación. */
  rescheduledFrom?: { startDate?: string; endDate?: string; at?: string } | null;
  pausedByAdmin?: boolean;
  rejectedReason?: string;
  cancellationReason?: string;
  cancelledAt?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  permanentlyCancelled?: boolean;
  reviewer?: {
    id: string;
    name: string;
    email: string;
  };
  /** Registro de la operación de Mercado Pago: hace de comprobante cuando el cliente no subió uno (spec 008, D9). */
  registroMp?: RegistroDeMercadoPago | null;
  /** Medio y estado del pago de la publicación: con transferencia o Binance sin aprobar, «Aprobar» pide el comprobante (spec 008, T18e). */
  pagoDeLaPublicacion?: { medio: string; estado: string } | null;
  // Budget increase fields
  pendingNewPrice?: number;
  pendingPaymentAmount?: number;
  priceChangeReason?: string;
}

interface JobStats {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  /** Publicadas al pagar por Mercado Pago que ningún administrador revisó (spec 008, D14). */
  sinRevisar?: number;
}

type SortField = 'title' | 'category' | 'budget' | 'status' | 'date' | 'user';
type SortDirection = 'asc' | 'desc' | null;

export default function AdminJobManager() {
  // H-07: quien no modera (Soporte, Marketing, DPO) no ve botones que el servidor le rechaza.
  const { user: quienMira } = useAuth();
  const puedeModerar = puedeModerarPublicaciones((quienMira as { adminRole?: string } | null)?.adminRole);
  const { t, i18n } = useTranslation();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [stats, setStats] = useState<JobStats>({ total: 0, pending: 0, approved: 0, rejected: 0 });
  const [loading, setLoading] = useState(true);
  const [urlSearchParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState(urlSearchParams.get("search") || "");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>(null);
  const [selectedProof, setSelectedProof] = useState<(PaymentProof & { paymentId?: string; paid?: boolean }) | null>(null);
  // «Aprobar con comprobante» (spec 008, T18e): el del cliente, o uno que sube el administrador en el mismo paso.
  const [aprobarConComprobante, setAprobarConComprobante] = useState<Job | null>(null);
  const [archivoDelAdmin, setArchivoDelAdmin] = useState<File | null>(null);
  const [referenciaDelComprobante, setReferenciaDelComprobante] = useState("");
  const [aprobandoConComprobante, setAprobandoConComprobante] = useState(false);
  /**
   * Caso 7 del QA: la publicación no tiene ningún pago (el cliente transfirió sin avisar). La misma ventana registra la transferencia con el
   * costo que calcula el servidor y la aprueba con el comprobante, que es obligatorio.
   */
  const [registrarTransferencia, setRegistrarTransferencia] = useState(false);
  const [costoARegistrar, setCostoARegistrar] = useState<{ precio: number; comision: number; procesamiento: number; iva: number; total: number } | null>(null);
  const [errorDelCosto, setErrorDelCosto] = useState<string | null>(null);
  const [rejectModal, setRejectModal] = useState<{ jobId: string; jobTitle: string } | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [newJobAlert, setNewJobAlert] = useState<string | null>(null);
  const [actionModal, setActionModal] = useState<{ jobId: string; jobTitle: string; action: 'pause' | 'cancel'; clientId?: string; clientName?: string } | null>(null);
  const [actionReason, setActionReason] = useState("");
  // Optional chat with the client from the pause/cancel modal
  const [actionChatConvId, setActionChatConvId] = useState<string | null>(null);
  const [actionChatInput, setActionChatInput] = useState("");
  const [actionChatSending, setActionChatSending] = useState(false);
  const [actionChatMsg, setActionChatMsg] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [reviewerLoading, setReviewerLoading] = useState<string | null>(null);
  const [permanentCancel, setPermanentCancel] = useState(false);

  const { registerAdminJobCreatedHandler, registerAdminJobUpdatedHandler, isConnected } = useSocket();

  // Handle real-time job creation
  const handleNewJob = useCallback((data: any) => {
    setNewJobAlert(`Nuevo trabajo: ${data.job?.title || 'Sin título'}`);
    // Add job to the list if matching current filter
    if (data.job) {
      setJobs(prev => {
        // Check if job already exists
        if (prev.some(j => j.id === data.job.id)) return prev;
        return [data.job, ...prev];
      });
      setStats(prev => ({
        ...prev,
        total: prev.total + 1,
        pending: data.job.status === 'pending' || data.job.status === 'pending_approval' ? prev.pending + 1 : prev.pending,
        approved: data.job.status === 'open' ? prev.approved + 1 : prev.approved
      }));
    }
    // Auto-hide alert after 5 seconds
    setTimeout(() => setNewJobAlert(null), 5000);
  }, []);

  // Handle real-time job updates
  const handleJobUpdated = useCallback((data: any) => {
    if (data.job) {
      setJobs(prev => {
        const exists = prev.some(j => j.id === data.job.id);
        if (exists) {
          // Update existing job
          return prev.map(j => j.id === data.job.id ? { ...j, ...data.job } : j);
        } else {
          // Add new job if not in list
          return [data.job, ...prev];
        }
      });
    }
  }, []);

  // Register socket handlers
  useEffect(() => {
    const bajas = [registerAdminJobCreatedHandler(handleNewJob), registerAdminJobUpdatedHandler(handleJobUpdated)];
    return () => bajas.forEach((baja) => baja());
  }, [registerAdminJobCreatedHandler, registerAdminJobUpdatedHandler, handleNewJob, handleJobUpdated]);

  useEffect(() => {
    fetchJobs({ conEspera: true });
    fetchStats();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  // Una publicación que se paga, se aprueba o se cancela (la cambie quien la cambie): la lista y los números se recargan solos.
  useCambiosDeAdministracion(['job'], () => {
    fetchJobs();
    fetchStats();
  });

  /**
   * Trae la lista. La espera (la pantalla entera reemplazada por la ruedita) es solo al entrar o al cambiar el filtro: las recargas por un cambio
   * en vivo o después de una acción van por detrás. Antes cada publicación que cambiaba en cualquier lado borraba la pantalla un instante y se
   * llevaba lo que el administrador tenía abierto (la ventana de aprobar con el archivo elegido, el motivo de un rechazo a medio escribir).
   * Si llegan dos respuestas fuera de orden, gana la del último pedido.
   */
  const ultimoPedidoDeLista = useRef(0);
  const fetchJobs = async ({ conEspera = false }: { conEspera?: boolean } = {}) => {
    const pedido = ++ultimoPedidoDeLista.current;
    try {
      if (conEspera) setLoading(true);
      const token = localStorage.getItem("token");
      const params = new URLSearchParams();

      if (statusFilter !== "all") params.append("status", statusFilter);

      const response = await fetch(`/api/admin/jobs?${params}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json();
      if (data.success && pedido === ultimoPedidoDeLista.current) {
        setJobs(data.data || data.jobs || []);
      }
    } catch (error) {
      console.error("Error fetching jobs:", error);
    } finally {
      if (pedido === ultimoPedidoDeLista.current) setLoading(false);
    }
  };

  const fetchStats = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch("/api/admin/jobs/stats", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json();
      if (data.success) {
        setStats(data.data);
      }
    } catch (error) {
      console.error("Error fetching stats:", error);
    }
  };

  const updateJobStatus = async (jobId: string, status: 'approved' | 'rejected', reason?: string) => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`/api/admin/jobs/${jobId}/status`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status, rejectedReason: reason }),
      });

      const data = await response.json();
      if (data.success) {
        // Refrescar la lista
        fetchJobs();
        fetchStats();
        alert(`Publicación ${status === 'approved' ? 'aprobada' : 'rechazada'} exitosamente${data.avisoAlAdmin ? `\n\n⚠️ ${data.avisoAlAdmin}` : ''}`);
      } else {
        alert(`Error: ${data.message}`);
      }
    } catch (error) {
      console.error("Error updating job status:", error);
      alert("Error al actualizar el estado");
    }
  };

  // «Marcar revisada» (spec 008, D14): sin desmarcar. Si «no está bien», se pausa o se rechaza con las acciones de siempre.
  const handleMarcarRevisada = async (jobId: string) => {
    setReviewerLoading(jobId);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`/api/admin/jobs/${jobId}/mark-reviewed`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) {
        setJobs(prev => prev.map(j => j.id === jobId ? {
          ...j,
          reviewedBy: data.reviewedBy,
          reviewedAt: data.reviewedAt,
          reviewer: data.reviewer ?? j.reviewer,
        } : j));
        if (!data.yaEstabaRevisada) setStats(prev => ({ ...prev, sinRevisar: Math.max(0, (prev.sinRevisar ?? 1) - 1) }));
        if (statusFilter === 'sin_revisar') setJobs(prev => prev.filter(j => j.id !== jobId));
      } else {
        alert(data.message || 'No se pudo marcar revisada');
      }
    } catch {
      alert('No se pudo marcar revisada');
    } finally {
      setReviewerLoading(null);
    }
  };

  const handleApprove = (jobId: string) => {
    const job = jobs.find((j) => j.id === jobId);
    // Sin el pago aprobado, aprobar la publicación es aprobar su comprobante: eso la publica (spec 008, T18e).
    if (job && seApruebaConComprobante(job.publicationPaid, job.pagoDeLaPublicacion)) {
      setArchivoDelAdmin(null);
      setReferenciaDelComprobante("");
      setAprobarConComprobante(job);
      return;
    }
    if (confirm("¿Estás seguro de aprobar esta publicación?")) {
      updateJobStatus(jobId, 'approved');
    }
  };

  const abrirRegistrarTransferencia = async (job: Job) => {
    setArchivoDelAdmin(null);
    setReferenciaDelComprobante("");
    setCostoARegistrar(null);
    setErrorDelCosto(null);
    setRegistrarTransferencia(true);
    setAprobarConComprobante(job);
    try {
      const token = localStorage.getItem("token");
      const r = await fetch(`/api/admin/jobs/${job.id}/transferencia`, { headers: { Authorization: `Bearer ${token}` } });
      const d = await r.json();
      if (!d.success) throw new Error(d.message || "No se pudo calcular el costo");
      setCostoARegistrar(d.data);
    } catch (e: any) {
      setErrorDelCosto(e?.message || "No se pudo calcular el costo");
    }
  };

  const cerrarVentanaDelComprobante = () => {
    setAprobarConComprobante(null);
    setRegistrarTransferencia(false);
  };

  const pesosConCentavos = (n: number) => `$${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  /** Comprobante pendiente del cliente, si hay: es el que se aprueba cuando el administrador no sube uno propio. */
  const comprobantePendienteDelCliente = (job: Job) => (job.paymentProof?.status === 'pending' ? job.paymentProof : null);

  const confirmarAprobacionConComprobante = async () => {
    const job = aprobarConComprobante;
    if (!job) return;
    if (!registrarTransferencia && !job.publicationPaymentId) return;
    const delCliente = registrarTransferencia ? null : comprobantePendienteDelCliente(job);
    if (!archivoDelAdmin && !delCliente) {
      alert("Subí el comprobante: el cliente todavía no subió uno.");
      return;
    }
    setAprobandoConComprobante(true);
    try {
      const token = localStorage.getItem("token");
      let idDelPago = job.publicationPaymentId;
      // Sin pago: primero se registra la transferencia (el servidor calcula el monto) y después se aprueba con el comprobante.
      if (registrarTransferencia) {
        const registro = await fetch(`/api/admin/jobs/${job.id}/transferencia`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: "{}" });
        const datosDelRegistro = await registro.json();
        if (!datosDelRegistro.success) throw new Error(datosDelRegistro.message || "No se pudo registrar la transferencia");
        idDelPago = datosDelRegistro.data.paymentId;
        // Si algo falla de acá en adelante, el pago ya quedó registrado: la fila pasa a «Aprobar con comprobante».
        setRegistrarTransferencia(false);
        setAprobarConComprobante({ ...job, publicationPaymentId: idDelPago, pagoDeLaPublicacion: { medio: "bank_transfer", estado: "pending_verification" } });
      }
      let proofUrl: string | undefined;
      if (archivoDelAdmin) {
        const formData = new FormData();
        formData.append("file", archivoDelAdmin);
        const subida = await fetch("/api/admin/payments/upload-proof", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: formData });
        const datosDeLaSubida = await subida.json();
        if (!datosDeLaSubida.success) throw new Error(datosDeLaSubida.message || "No se pudo subir el comprobante");
        proofUrl = datosDeLaSubida.url;
      }
      const respuesta = await fetch(`/api/admin/payments/${idDelPago}/approve`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(proofUrl ? { proofUrl } : { proofId: delCliente?.id }),
          bankReference: referenciaDelComprobante.trim() || undefined,
          notes: proofUrl ? "Comprobante subido por el equipo al aprobar la publicación" : "Comprobante del cliente aprobado desde Publicaciones",
        }),
      });
      const datos = await respuesta.json();
      if (!datos.success) throw new Error(datos.message || "No se pudo aprobar");
      cerrarVentanaDelComprobante();
      fetchJobs();
      fetchStats();
      const duplicado = datos.comprobanteDuplicado
        ? `\n\n⚠️ Comprobante duplicado: el número de operación «${datos.comprobanteDuplicado.referencia}» ya figuraba en otro pago. Se aprobó igual, pero quedó marcado.`
        : "";
      alert(`Comprobante aprobado: la publicación quedó publicada.${duplicado}${datos.avisoAlAdmin ? `\n\n⚠️ ${datos.avisoAlAdmin}` : ""}`);
    } catch (error: any) {
      fetchJobs();
      alert(error?.message || "No se pudo aprobar");
    } finally {
      setAprobandoConComprobante(false);
    }
  };

  const handleReject = (jobId: string, jobTitle: string) => {
    setRejectReason("");
    setRejectModal({ jobId, jobTitle });
  };

  const confirmReject = () => {
    if (rejectModal) {
      if (rejectReason.trim().length < 10) return;
      updateJobStatus(rejectModal.jobId, 'rejected', rejectReason.trim());
      setRejectModal(null);
      setRejectReason("");
    }
  };

  // Ejecutar acción sobre una publicación (pausar/reanudar/cancelar)
  const executeJobAction = async (jobId: string, action: 'pause' | 'resume' | 'cancel', reason?: string, permanent?: boolean) => {
    try {
      setActionLoading(true);
      const token = localStorage.getItem("token");
      const response = await fetch(`/api/admin/jobs/${jobId}/action`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action, reason, permanent }),
      });

      const data = await response.json();
      if (data.success) {
        fetchJobs();
        fetchStats();
        alert(data.message);
      } else {
        alert(`Error: ${data.message}`);
      }
    } catch (error) {
      console.error("Error executing job action:", error);
      alert("Error al ejecutar la acción");
    } finally {
      setActionLoading(false);
    }
  };

  const initActionChat = async (client?: { id?: string; name?: string }) => {
    setActionChatConvId(null);
    setActionChatInput("");
    setActionChatMsg(null);
    if (!client?.id) return;
    try {
      const token = localStorage.getItem("token");
      const res = await fetch('/api/chat/conversations/find-or-create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ participantId: client.id }),
      });
      const data = await res.json();
      const conv = data.conversation || data.data;
      if (data.success && conv) setActionChatConvId(conv.id);
    } catch { /* chat is best-effort */ }
  };

  const sendActionMessage = async () => {
    if (!actionChatConvId || !actionChatInput.trim() || actionChatSending) return;
    setActionChatSending(true);
    setActionChatMsg(null);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`/api/chat/conversations/${actionChatConvId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ content: actionChatInput.trim(), type: 'text' }),
      });
      const data = await res.json();
      if (data.success) { setActionChatInput(""); setActionChatMsg("Mensaje enviado ✓"); }
      else setActionChatMsg((typeof data.message === 'string' && data.message) || "No se pudo enviar el mensaje");
    } catch { setActionChatMsg("Error de red al enviar el mensaje"); }
    setActionChatSending(false);
  };

  const handlePause = (jobId: string, jobTitle: string, client?: { id?: string; name?: string }) => {
    setActionReason("");
    setActionModal({ jobId, jobTitle, action: 'pause', clientId: client?.id, clientName: client?.name });
    initActionChat(client);
  };

  const handleResume = async (jobId: string) => {
    if (confirm("¿Estás seguro de reanudar esta publicación?")) {
      await executeJobAction(jobId, 'resume');
    }
  };

  const handleCancel = (jobId: string, jobTitle: string, client?: { id?: string; name?: string }) => {
    setActionReason("");
    setPermanentCancel(false);
    setActionModal({ jobId, jobTitle, action: 'cancel', clientId: client?.id, clientName: client?.name });
    initActionChat(client);
  };

  const confirmAction = async () => {
    if (actionModal) {
      if (actionModal.action === 'cancel' && !actionReason.trim()) {
        alert("Debe proporcionar una razón para cancelar");
        return;
      }
      await executeJobAction(
        actionModal.jobId,
        actionModal.action,
        actionReason || undefined,
        actionModal.action === 'cancel' ? permanentCancel : undefined
      );
      setActionModal(null);
      setActionReason("");
      setPermanentCancel(false);
    }
  };

  const handleSort = (field: SortField) => {
    let newDirection: SortDirection = 'asc';

    if (sortField === field) {
      if (sortDirection === 'asc') {
        newDirection = 'desc';
      } else if (sortDirection === 'desc') {
        newDirection = null;
      }
    }

    setSortField(newDirection === null ? null : field);
    setSortDirection(newDirection);
  };

  const getSortedAndFilteredJobs = () => {
    const result = jobs.filter((job) => {
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        searchQuery === "" ||
        job.id.toLowerCase().includes(q) ||
        job.title.toLowerCase().includes(q) ||
        (job.description || '').toLowerCase().includes(q) ||
        (job.client?.id || '').toLowerCase().includes(q) ||
        (job.client?.name || '').toLowerCase().includes(q) ||
        (job.client?.email || '').toLowerCase().includes(q);

      return matchesSearch;
    });

    if (sortField && sortDirection) {
      result.sort((a, b) => {
        let comparison = 0;

        switch (sortField) {
          case 'title':
            comparison = a.title.localeCompare(b.title, 'es');
            break;
          case 'category':
            comparison = (a.category || '').localeCompare(b.category || '', 'es');
            break;
          case 'budget':
            comparison = (a.price || a.budget || 0) - (b.price || b.budget || 0);
            break;
          case 'status':
            comparison = a.status.localeCompare(b.status);
            break;
          case 'date':
            comparison = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
            break;
          case 'user':
            comparison = (a.client?.name || '').localeCompare(b.client?.name || '', 'es');
            break;
        }

        return sortDirection === 'asc' ? comparison : -comparison;
      });
    }

    return result;
  };

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-4 h-4 opacity-40" />;
    }
    return sortDirection === 'asc'
      ? <ArrowUp className="w-4 h-4" />
      : <ArrowDown className="w-4 h-4" />;
  };

  const getStatusBadge = (status: string) => {
    const badges: Record<string, string> = {
      draft: "bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-300",
      pending: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300",
      pending_payment: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300",
      pending_approval: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300",
      paused: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
      suspended: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
      open: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
      approved: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
      rejected: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
      in_progress: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
      completed: "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300",
      cancelled: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
    };
    return badges[status] || badges.pending;
  };


  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-sky-500"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Helmet>
        <title>Gestión de Publicaciones - Admin | DoApp</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      {!puedeModerar && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300" data-testid="sin-permiso-para-moderar">
          {SIN_PERMISO_PARA_MODERAR}
        </p>
      )}
      {/* Real-time connection indicator */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Gestión de Publicaciones</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-2">
            Administra y modera todas las publicaciones de trabajo
          </p>
        </div>
        <div className="flex items-center gap-4">
          <Link
            to="/my-jobs"
            className="flex items-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg transition shadow-md hover:shadow-lg"
          >
            <Plus className="h-5 w-5" />
            Crear Publicación
          </Link>
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`}></div>
            <span className="text-xs text-gray-500 dark:text-gray-400">
              {isConnected ? 'Tiempo real activo' : 'Desconectado'}
            </span>
          </div>
        </div>
      </div>

      {/* New job alert */}
      {newJobAlert && (
        <div className="bg-green-50 dark:bg-green-900/30 border border-green-200 dark:border-green-800 rounded-lg p-4 flex items-center gap-3 animate-pulse">
          <Bell className="h-5 w-5 text-green-600 dark:text-green-400" />
          <span className="text-green-800 dark:text-green-200 font-medium">{newJobAlert}</span>
          <button
            onClick={() => setNewJobAlert(null)}
            className="ml-auto text-green-600 dark:text-green-400 hover:text-green-800 dark:hover:text-green-200"
          >
            ✕
          </button>
        </div>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
        <div
          className={`bg-white dark:bg-gray-800 rounded-lg shadow p-6 cursor-pointer hover:shadow-lg transform hover:scale-105 transition-all duration-200 ${statusFilter === 'all' ? 'ring-2 ring-sky-500' : ''}`}
          onClick={() => setStatusFilter('all')}
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-600 dark:text-gray-400">Total Publicaciones</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white">{stats.total}</p>
            </div>
            <Briefcase className="h-8 w-8 text-gray-400" />
          </div>
        </div>

        <div
          className={`bg-white dark:bg-gray-800 rounded-lg shadow p-6 cursor-pointer hover:shadow-lg transform hover:scale-105 transition-all duration-200 hover:bg-yellow-50 dark:hover:bg-yellow-900/10 ${statusFilter === 'pending_approval' ? 'ring-2 ring-yellow-500' : ''}`}
          onClick={() => setStatusFilter('pending_approval')}
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-600 dark:text-gray-400">Pendientes</p>
              <p className="text-2xl font-bold text-yellow-600">{stats.pending}</p>
            </div>
            <Clock className="h-8 w-8 text-yellow-500 transition-transform group-hover:rotate-12" />
          </div>
        </div>

        <div
          data-testid="tarjeta-sin-revisar"
          className={`bg-white dark:bg-gray-800 rounded-lg shadow p-6 cursor-pointer hover:shadow-lg transform hover:scale-105 transition-all duration-200 hover:bg-sky-50 dark:hover:bg-sky-900/10 ${statusFilter === 'sin_revisar' ? 'ring-2 ring-sky-500' : ''}`}
          onClick={() => setStatusFilter('sin_revisar')}
          title="Publicadas al pagar por Mercado Pago que nadie revisó todavía"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-600 dark:text-gray-400">Sin revisar</p>
              <p className="text-2xl font-bold text-sky-600">{stats.sinRevisar ?? 0}</p>
            </div>
            <UserX className="h-8 w-8 text-sky-500" />
          </div>
        </div>

        <div
          className={`bg-white dark:bg-gray-800 rounded-lg shadow p-6 cursor-pointer hover:shadow-lg transform hover:scale-105 transition-all duration-200 hover:bg-green-50 dark:hover:bg-green-900/10 ${statusFilter === 'open' ? 'ring-2 ring-green-500' : ''}`}
          onClick={() => setStatusFilter('open')}
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-600 dark:text-gray-400">Aprobadas</p>
              <p className="text-2xl font-bold text-green-600">{stats.approved}</p>
            </div>
            <CheckCircle className="h-8 w-8 text-green-500 transition-transform group-hover:rotate-12" />
          </div>
        </div>

        <div
          className={`bg-white dark:bg-gray-800 rounded-lg shadow p-6 cursor-pointer hover:shadow-lg transform hover:scale-105 transition-all duration-200 hover:bg-red-50 dark:hover:bg-red-900/10 ${statusFilter === 'cancelled' ? 'ring-2 ring-red-500' : ''}`}
          onClick={() => setStatusFilter('cancelled')}
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-600 dark:text-gray-400">Rechazadas</p>
              <p className="text-2xl font-bold text-red-600">{stats.rejected}</p>
            </div>
            <XCircle className="h-8 w-8 text-red-500 transition-transform group-hover:rotate-12" />
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
            <input
              type="text"
              placeholder="Buscar por ID, título, descripción o usuario..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 text-gray-900 dark:text-white"
            />
          </div>

          {/* Status Filter */}
          <div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-4 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 text-gray-900 dark:text-white"
            >
              <option value="all">Todos los estados</option>
              <option value="sin_revisar">Publicadas sin revisar</option>
              <option value="pending_approval">Pendiente de aprobación</option>
              <option value="pending_payment">Pendiente Pago</option>
              <option value="suspended">Pausada: falta la fecha de fin</option>
              <option value="open">Abierto (Aprobado)</option>
              <option value="cancelled">Cancelado (Rechazado)</option>
              <option value="in_progress">En Progreso</option>
              <option value="completed">Completado</option>
              <option value="draft">Borrador</option>
              <option value="deleted">Eliminados por su dueño</option>
            </select>
          </div>
        </div>
      </div>

      {/* Jobs Table */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 dark:bg-gray-900">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  ID
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort('title')}
                    className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
                  >
                    Título
                    <SortIcon field="title" />
                  </button>
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort('category')}
                    className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
                  >
                    Categoría
                    <SortIcon field="category" />
                  </button>
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort('user')}
                    className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
                  >
                    Usuario
                    <SortIcon field="user" />
                  </button>
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort('budget')}
                    className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
                  >
                    Presupuesto
                    <SortIcon field="budget" />
                  </button>
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Comprobante
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort('status')}
                    className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
                  >
                    Estado
                    <SortIcon field="status" />
                  </button>
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Razón
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Revisado por
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort('date')}
                    className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
                  >
                    Fecha
                    <SortIcon field="date" />
                  </button>
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {getSortedAndFilteredJobs().length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-6 py-8 text-center text-gray-500 dark:text-gray-400">
                    No se encontraron publicaciones
                  </td>
                </tr>
              ) : (
                getSortedAndFilteredJobs().map((job) => (
                  <tr key={job.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                    <td className="px-6 py-4">
                      <div className="text-xs font-mono text-gray-600 dark:text-gray-400" title={job.id}>
                        {job.id.slice(-8).toUpperCase()}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-sm">
                        <a href={`/jobs/${job.id}`} target="_blank" rel="noopener noreferrer" className="font-medium text-sky-600 dark:text-sky-400 hover:underline">{job.title}</a>
                        <p className="text-gray-500 dark:text-gray-400 truncate max-w-xs">{job.description}</p>
                        <IdBadge id={job.id} />
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                      {job.category}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center">
                        {job.client?.avatar && (
                          <img src={getImageUrl(job.client.avatar)} alt="" className="h-8 w-8 rounded-full mr-2" />
                        )}
                        <div>
                          <a
                            href={`/admin/users?search=${encodeURIComponent(job.client?.name || '')}`}
                            className="text-sm font-medium text-sky-600 dark:text-sky-400 hover:underline"
                          >
                            {job.client?.name || 'N/A'}
                          </a>
                          <p className="text-xs text-gray-500 dark:text-gray-400">{job.client?.email || '-'}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                      <div>
                        {`${job.currency || 'ARS'} ${precioParaMostrar({ price: job.price || job.budget })}`}
                        {job.pendingNewPrice && (
                          <div className="text-xs text-blue-600 dark:text-blue-400 mt-1">
                            <span className="animate-pulse">⏳</span> Nuevo: ${job.pendingNewPrice.toLocaleString()}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      {job.paymentProof ? (
                        <div className="flex flex-col gap-1">
                          <button
                            onClick={() => setSelectedProof({ ...job.paymentProof!, paymentId: job.publicationPaymentId, paid: job.publicationPaid })}
                            className="flex items-center gap-1 text-sm text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
                          >
                            {job.paymentProof.fileType === 'pdf' ? (
                              <FileText className="w-4 h-4" />
                            ) : (
                              <ImageIcon className="w-4 h-4" />
                            )}
                            Ver
                            <span className={`ml-1 px-1.5 py-0.5 text-xs rounded ${
                              job.paymentProof.status === 'approved' ? 'bg-green-100 text-green-700' :
                              job.paymentProof.status === 'rejected' ? 'bg-red-100 text-red-700' :
                              'bg-yellow-100 text-yellow-700'
                            }`}>
                              {job.paymentProof.status === 'approved' ? 'Aprobado' :
                               job.paymentProof.status === 'rejected' ? 'Rechazado' : 'Pendiente'}
                            </span>
                          </button>
                          <span className="text-xs text-gray-500 dark:text-gray-400">
                            {safeDate(job.paymentProof.uploadedAt)}
                          </span>
                        </div>
                      ) : job.registroMp ? (
                        <div className="flex flex-col gap-0.5 text-xs" data-testid="registro-mp-en-la-fila" title={job.registroMp.controles.join(' · ')}>
                          <span className="inline-flex items-center gap-1 font-medium text-sky-700 dark:text-sky-300">
                            <CheckCircle className="w-3.5 h-3.5" /> Mercado Pago
                          </span>
                          <span className="text-gray-600 dark:text-gray-300">Op. {job.registroMp.operacion}</span>
                          {job.registroMp.tarjeta && <span className="text-gray-500 dark:text-gray-400">{job.registroMp.tarjeta}</span>}
                          {job.registroMp.fecha && <span className="text-gray-500 dark:text-gray-400">{safeDate(job.registroMp.fecha)}</span>}
                        </div>
                      ) : (
                        <span className="text-sm text-gray-400">Sin comprobante</span>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {job.deletedAt ? (
                        <div data-testid="trabajo-eliminado">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300 cursor-help" title="El dueño lo eliminó: queda guardado y se ve acá siempre. Solo se borra de verdad desde este panel, con su nombre y un motivo.">
                            Eliminado · {safeDate(job.deletedAt, { day: '2-digit', month: '2-digit', year: '2-digit' })}
                          </span>
                          <div>
                            <EliminarTrabajoDefinitivamente trabajoId={job.id} titulo={job.title} token={localStorage.getItem("token")} alBorrar={() => { fetchJobs(); fetchStats(); }} />
                          </div>
                        </div>
                      ) : (['draft', 'pending', 'pending_payment', 'pending_approval'].includes(job.status) && !job.publicationPaid && !job.paymentProof) ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300 cursor-help" title="Esperando pago: la publicación no fue abonada ni tiene comprobante subido todavía.">
                          Esperando pago
                        </span>
                      ) : (
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium cursor-help ${getStatusBadge(job.status)}`} title={statusDescription(jobStatusDescriptions, job.status)}>
                          {rotuloDeEstadoDePublicacion(job as any, i18n.language)}
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600 dark:text-gray-400 max-w-xs">
                      {job.pendingNewPrice && job.priceChangeReason ? (
                        <span className="text-blue-600 dark:text-blue-400 text-xs">
                          <strong>Aumento:</strong> {job.priceChangeReason}
                        </span>
                      ) : (job.status === 'cancelled' || job.status === 'rejected' || job.status === 'suspended' || job.status === 'paused') && (job.cancellationReason || job.rejectedReason) ? (
                        <div className="text-xs">
                          <span className={job.status === 'suspended' || job.status === 'paused' ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400'}>
                            <span className="font-semibold">
                              {job.status === 'cancelled' ? 'Cancelada' : job.status === 'rejected' ? 'Rechazada' : 'Pausada'}:
                            </span>{' '}
                            {job.cancellationReason || job.rejectedReason}
                            {job.permanentlyCancelled && (
                              <span className="ml-1 text-red-800 dark:text-red-200 font-bold">⛔ DEFINITIVA</span>
                            )}
                          </span>
                          {job.reviewer && (
                            <span className="block text-gray-400 mt-0.5">
                              por {job.reviewer.name}{job.reviewedAt ? ` · ${safeDate(job.reviewedAt, { day: '2-digit', month: '2-digit', year: '2-digit' })}` : ''}
                            </span>
                          )}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex flex-col gap-1">
                        {job.reviewer && (
                          <div className="text-xs">
                            <p className="font-semibold text-gray-900 dark:text-white">{job.reviewer.name}</p>
                            <p className="text-gray-400">{safeDate(job.reviewedAt, { day: '2-digit', month: '2-digit', year: '2-digit' })}</p>
                          </div>
                        )}
                        {!job.reviewedAt && !job.deletedAt && ['open', 'in_progress'].includes(job.status) && (
                          puedeModerar ? (
                            <button
                              onClick={() => handleMarcarRevisada(job.id)}
                              disabled={reviewerLoading === job.id}
                              title="La miré y está bien. Si no lo está, pausala o rechazala."
                              data-testid="marcar-revisada"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors disabled:opacity-50 bg-sky-100 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300 hover:bg-green-100 dark:hover:bg-green-900/30 hover:text-green-700 dark:hover:text-green-300"
                            >
                              {reviewerLoading === job.id ? (
                                <span className="w-3 h-3 border border-current border-t-transparent rounded-full animate-spin" />
                              ) : (
                                <><UserCheck className="w-3 h-3" /> Marcar revisada</>
                              )}
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs text-sky-700 dark:text-sky-300"><UserX className="w-3 h-3" /> Sin revisar</span>
                          )
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                      <div>{safeDate(job.createdAt)}</div>
                      <div className="text-xs">{safeDateTime(job.createdAt).split(' ').slice(1).join(' ')}</div>
                      {job.startDate && (
                        <div className="mt-1 text-xs text-gray-700 dark:text-gray-300" title="Fecha para la que está la publicación">
                          Para: <strong>{safeDateTime(job.startDate)}</strong>
                          {job.endDate ? <> → {safeDate(job.endDate)}</> : null}
                        </div>
                      )}
                      {job.rescheduledFrom && (job.rescheduledFrom.startDate || job.rescheduledFrom.endDate) && (
                        <div className="mt-0.5 text-xs text-amber-600 dark:text-amber-400" title="Reprogramada: así estaba antes">
                          Reprogramada · antes: {job.rescheduledFrom.startDate ? safeDateTime(job.rescheduledFrom.startDate) : '—'}
                          {job.rescheduledFrom.endDate ? <> → {safeDate(job.rescheduledFrom.endDate)}</> : null}
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm">
                      <div className="flex items-center gap-2">
                        <Link
                          to={`/jobs/${job.id}`}
                          className="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 transform hover:scale-110 transition-all duration-150"
                          target="_blank"
                          title="Ver detalle"
                        >
                          <Eye className="w-4 h-4" />
                        </Link>
                        {/* El expediente: quién la creó, revisó o canceló, el pago que la respalda y la plata que movió, en un solo lugar */}
                        <Link
                          to={`/admin/jobs/${job.id}/expediente`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-900 dark:text-sky-300 dark:hover:text-sky-100"
                          title="Expediente: quién hizo qué, el pago y la plata de esta publicación"
                        >
                          <FileText className="w-4 h-4" />
                          Expediente
                        </Link>

                        {/* Aprobar/Rechazar para pendientes. Una transferencia o Binance esperando el comprobante también se aprueba: el equipo lo sube. */}
                        {puedeModerar && (job.status === 'pending' || job.status === 'pending_approval' || (job.status === 'pending_payment' && seApruebaConComprobante(job.publicationPaid, job.pagoDeLaPublicacion))) && (
                          <>
                            <button
                              onClick={() => handleApprove(job.id)}
                              className="text-green-600 hover:text-green-800 dark:text-green-400 dark:hover:text-green-300 transform hover:scale-110 transition-all duration-150"
                              title={seApruebaConComprobante(job.publicationPaid, job.pagoDeLaPublicacion) ? "Aprobar con comprobante" : "Aprobar"}
                              data-testid="aprobar-publicacion"
                              disabled={actionLoading}
                            >
                              <CheckCircle className="w-5 h-5" />
                            </button>
                            <button
                              onClick={() => handleReject(job.id, job.title)}
                              className="text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300 transform hover:scale-110 transition-all duration-150"
                              title={t('common.reject', 'Reject')}
                              disabled={actionLoading}
                            >
                              <XCircle className="w-5 h-5" />
                            </button>
                          </>
                        )}

                        {/* Caso 7 del QA: espera el pago y no tiene ninguno por aprobar (transfirió sin avisar). */}
                        {puedeModerar && sePuedeRegistrarLaTransferencia(job, job.pagoDeLaPublicacion) && (
                          <button
                            onClick={() => abrirRegistrarTransferencia(job)}
                            className="text-emerald-700 hover:text-emerald-900 dark:text-emerald-300 dark:hover:text-emerald-100 transform hover:scale-110 transition-all duration-150"
                            title="Registrar transferencia con comprobante"
                            aria-label="Registrar transferencia con comprobante"
                            data-testid="registrar-transferencia"
                            disabled={actionLoading}
                          >
                            <Banknote className="w-5 h-5" />
                          </button>
                        )}

                        {/* Pausar: cualquier publicación activa/pendiente (no terminal ni ya pausada) */}
                        {puedeModerar && !['cancelled', 'completed', 'paused', 'suspended', 'rejected', 'draft'].includes(job.status) && (
                          <button
                            onClick={() => handlePause(job.id, job.title, job.client)}
                            className="text-amber-600 hover:text-amber-800 dark:text-amber-400 dark:hover:text-amber-300 transform hover:scale-110 transition-all duration-150"
                            title={t('common.pause', 'Pause')}
                            disabled={actionLoading}
                          >
                            <Pause className="w-5 h-5" />
                          </button>
                        )}

                        {/* Reanudar para publicaciones pausadas */}
                        {puedeModerar && sePuedeReanudarDesdeModeracion(job as any) && !job.pendingNewPrice && (
                          <button
                            onClick={() => handleResume(job.id)}
                            className="text-green-600 hover:text-green-800 dark:text-green-400 dark:hover:text-green-300 transform hover:scale-110 transition-all duration-150"
                            title={t('common.resume', 'Resume')}
                            disabled={actionLoading}
                          >
                            <Play className="w-5 h-5" />
                          </button>
                        )}

                        {/* Cancelar para publicaciones no canceladas */}
                        {puedeModerar && job.status !== 'cancelled' && job.status !== 'completed' && (
                          <button
                            onClick={() => handleCancel(job.id, job.title, job.client)}
                            className="text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300 transform hover:scale-110 transition-all duration-150"
                            title={t('common.cancel', 'Cancel')}
                            disabled={actionLoading}
                          >
                            <Ban className="w-5 h-5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Payment Proof Modal */}
      {selectedProof && (
        // z-[60]: también se abre desde «Aprobar con comprobante», y tiene que quedar encima de esa ventana.
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60]" onClick={() => setSelectedProof(null)}>
          <div className="bg-white dark:bg-gray-800 rounded-lg p-4 max-w-4xl max-h-[90vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-4">
              <div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.jobs.paymentProof', 'Payment Proof')}</h3>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {selectedProof.fileName} • {t('admin.jobs.uploadedOn', 'Uploaded on')} {safeDate(selectedProof.uploadedAt)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {selectedProof.paid && selectedProof.paymentId && (
                  <Link
                    to={`/admin/financial-transactions?search=${selectedProof.paymentId}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm text-sky-600 hover:text-white hover:bg-sky-600 dark:text-sky-400 border border-sky-300 dark:border-sky-700 rounded-lg transition-colors"
                    title={t('admin.jobs.viewPaymentInTransactions', 'Ver pago en transacciones')}
                  >
                    <ExternalLink className="w-4 h-4" />
                    {t('admin.jobs.viewTransaction', 'Ver transacción')}
                  </Link>
                )}
                <a
                  href={getImageUrl(selectedProof.fileUrl)}
                  download={selectedProof.fileName}
                  className="p-2 text-gray-500 hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400 transition-colors"
                  title={t('common.download', 'Download')}
                >
                  <Download className="w-5 h-5" />
                </a>
                <button
                  onClick={() => setSelectedProof(null)}
                  className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                >
                  <XCircle className="w-6 h-6" />
                </button>
              </div>
            </div>

            {/* Mostrar imagen o PDF */}
            {selectedProof.fileType === 'pdf' ? (
              <div className="w-full">
                <iframe
                  src={getImageUrl(selectedProof.fileUrl)}
                  className="w-full h-[70vh] rounded border border-gray-200 dark:border-gray-700"
                  title="Comprobante PDF"
                />
                <a
                  href={getImageUrl(selectedProof.fileUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                >
                  <FileText className="w-4 h-4" />
                  Abrir PDF en nueva pestaña
                </a>
              </div>
            ) : (
              <img
                src={getImageUrl(selectedProof.fileUrl)}
                alt="Comprobante de pago"
                className="w-full h-auto rounded shadow-md"
              />
            )}
          </div>
        </div>
      )}

      {/* Aprobar con comprobante (spec 008, T18e) */}
      {aprobarConComprobante && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50" onClick={() => !aprobandoConComprobante && cerrarVentanaDelComprobante()}>
          <div
            role="dialog"
            aria-labelledby="titulo-aprobar-con-comprobante"
            data-testid="aprobar-con-comprobante"
            className="bg-white dark:bg-gray-800 rounded-lg p-6 w-full max-w-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="titulo-aprobar-con-comprobante" className="text-lg font-semibold text-gray-900 dark:text-white">
              {registrarTransferencia ? 'Registrar transferencia' : 'Aprobar con comprobante'}
            </h3>
            {registrarTransferencia ? (
              <>
                <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
                  «{aprobarConComprobante.title}» no tiene ningún pago: el cliente no avisó que transfirió. Registrá la transferencia con el
                  comprobante y queda publicada. En la historia de la publicación queda que la registraste vos.
                </p>
                <div className="mt-4 rounded border border-gray-200 dark:border-gray-700 p-3 text-sm" data-testid="costo-a-registrar">
                  {errorDelCosto ? (
                    <p className="text-red-600 dark:text-red-400">{errorDelCosto}</p>
                  ) : !costoARegistrar ? (
                    <p className="text-gray-500 dark:text-gray-400">Calculando el costo…</p>
                  ) : (
                    <dl className="space-y-1">
                      <div className="flex justify-between"><dt className="text-gray-600 dark:text-gray-300">Trabajo</dt><dd className="tabular-nums text-gray-900 dark:text-white">{pesosConCentavos(costoARegistrar.precio)}</dd></div>
                      <div className="flex justify-between"><dt className="text-gray-600 dark:text-gray-300">Comisión de DOAPP</dt><dd className="tabular-nums text-gray-900 dark:text-white">{pesosConCentavos(costoARegistrar.comision)}</dd></div>
                      <div className="flex justify-between"><dt className="text-gray-600 dark:text-gray-300">Costo de procesamiento del pago</dt><dd className="tabular-nums text-gray-900 dark:text-white">{pesosConCentavos(costoARegistrar.procesamiento)}</dd></div>
                      <div className="flex justify-between"><dt className="text-gray-600 dark:text-gray-300">IVA</dt><dd className="tabular-nums text-gray-900 dark:text-white">{pesosConCentavos(costoARegistrar.iva)}</dd></div>
                      <div className="flex justify-between border-t border-gray-200 dark:border-gray-700 pt-1 font-semibold"><dt className="text-gray-900 dark:text-white">Total que tuvo que transferir</dt><dd className="tabular-nums text-gray-900 dark:text-white" data-testid="total-a-registrar">{pesosConCentavos(costoARegistrar.total)}</dd></div>
                    </dl>
                  )}
                </div>
                <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">Fijate que el comprobante diga este total antes de registrarla.</p>
              </>
            ) : (
              <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
                «{aprobarConComprobante.title}» se pagó por {aprobarConComprobante.pagoDeLaPublicacion?.medio === 'binance' ? 'Binance' : 'transferencia'}.
                Aprobar el comprobante la publica. En la historia de la publicación queda quién lo aprobó y, si lo subís vos, quién lo subió.
              </p>
            )}

            {registrarTransferencia ? null : comprobantePendienteDelCliente(aprobarConComprobante) ? (
              <div className="mt-4 flex items-center justify-between rounded border border-gray-200 dark:border-gray-700 p-3 text-sm">
                <span className="text-gray-700 dark:text-gray-200">El cliente subió un comprobante.</span>
                <button
                  type="button"
                  className="text-blue-600 hover:text-blue-800 dark:text-blue-400"
                  onClick={() => setSelectedProof({ ...comprobantePendienteDelCliente(aprobarConComprobante)!, paymentId: aprobarConComprobante.publicationPaymentId, paid: false })}
                >
                  Ver comprobante
                </button>
              </div>
            ) : (
              <p className="mt-4 rounded bg-amber-50 dark:bg-amber-900/20 p-3 text-sm text-amber-800 dark:text-amber-200">
                El cliente todavía no subió un comprobante. Si te lo mandó por otro lado, subilo acá.
              </p>
            )}

            <label className="mt-4 block text-sm font-medium text-gray-700 dark:text-gray-200" htmlFor="archivo-del-comprobante">
              {comprobantePendienteDelCliente(aprobarConComprobante) ? 'Subir otro comprobante (opcional)' : 'Comprobante'}
            </label>
            <input
              id="archivo-del-comprobante"
              data-testid="archivo-del-comprobante"
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              className="mt-1 block w-full text-sm text-gray-700 dark:text-gray-200"
              onChange={(e) => setArchivoDelAdmin(e.target.files?.[0] ?? null)}
            />

            <label className="mt-4 block text-sm font-medium text-gray-700 dark:text-gray-200" htmlFor="referencia-del-comprobante">
              Número de operación (opcional)
            </label>
            <input
              id="referencia-del-comprobante"
              type="text"
              value={referenciaDelComprobante}
              onChange={(e) => setReferenciaDelComprobante(e.target.value)}
              className="mt-1 w-full rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm text-gray-900 dark:text-white"
            />

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={cerrarVentanaDelComprobante}
                disabled={aprobandoConComprobante}
                className="px-4 py-2 text-sm text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 rounded-lg"
              >
                Volver
              </button>
              <button
                type="button"
                onClick={confirmarAprobacionConComprobante}
                disabled={aprobandoConComprobante || (registrarTransferencia
                  ? !archivoDelAdmin || !costoARegistrar
                  : !archivoDelAdmin && !comprobantePendienteDelCliente(aprobarConComprobante))}
                className="px-4 py-2 text-sm text-white bg-green-600 hover:bg-green-700 disabled:opacity-50 rounded-lg"
              >
                {aprobandoConComprobante ? 'Aprobando…' : registrarTransferencia ? 'Registrar y publicar' : 'Aprobar y publicar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50" onClick={() => setRejectModal(null)}>
          <div className="bg-white dark:bg-gray-800 rounded-lg p-6 max-w-md w-full mx-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">Rechazar Publicación</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
              {rejectModal.jobTitle}
            </p>

            <div className="mb-4">
              <label htmlFor="reject-reason" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Motivo del rechazo *
              </label>
              <p id="reject-reason-help" className="text-xs text-gray-500 dark:text-gray-400 mb-1.5">
                El cliente lo lee tal cual en la notificación. La publicación queda cancelada y lo que pagó vuelve como saldo a favor.
              </p>
              <textarea
                id="reject-reason"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value.slice(0, 300))}
                placeholder="Ej: La descripción no dice qué hay que hacer ni dónde. Volvé a publicar con la dirección aproximada y las tareas."
                rows={3}
                required
                aria-describedby="reject-reason-help"
                className="w-full px-3 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 text-gray-900 dark:text-white"
                maxLength={300}
              />
              <p className="text-xs text-gray-400 mt-1 text-right">
                {rejectReason.trim().length < 10 ? `mínimo 10 caracteres · ` : ''}{rejectReason.length}/300
              </p>
            </div>

            <div className="flex justify-end gap-3">
              <button
                onClick={() => setRejectModal(null)}
                className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={confirmReject}
                disabled={rejectReason.trim().length < 10}
                className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Rechazar y devolver saldo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Action Modal (Pause/Cancel) */}
      {actionModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50" onClick={() => setActionModal(null)}>
          <div className="bg-white dark:bg-gray-800 rounded-lg p-6 max-w-md w-full mx-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
              {actionModal.action === 'pause' ? 'Pausar Publicación' : 'Cancelar Publicación'}
            </h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
              {actionModal.jobTitle}
            </p>

            {actionModal.action === 'pause' && (
              <div className="mb-4 p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-lg">
                <p className="text-sm text-amber-800 dark:text-amber-300">
                  <strong>⏸️ Pausar:</strong> La publicación quedará inactiva temporalmente. El usuario será notificado y podrá ver la razón.
                </p>
              </div>
            )}

            {actionModal.action === 'cancel' && (
              <div className="mb-4 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-700 rounded-lg">
                <p className="text-sm text-red-800 dark:text-red-300">
                  <strong>⚠️ Cancelar:</strong> La publicación se cancelará. El usuario será notificado.
                </p>
              </div>
            )}

            {actionModal.action === 'cancel' && (
              <div className="mb-4">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={permanentCancel}
                    onChange={(e) => setPermanentCancel(e.target.checked)}
                    className="w-4 h-4 text-red-600 bg-gray-100 border-gray-300 rounded focus:ring-red-500 dark:focus:ring-red-600 dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600"
                  />
                  <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                    Cancelar definitivamente (el usuario no podrá editar ni reenviar)
                  </span>
                </label>
                {permanentCancel && (
                  <div className="mt-2 p-2 bg-red-100 dark:bg-red-900/30 border border-red-300 dark:border-red-700 rounded text-xs text-red-700 dark:text-red-300">
                    <strong>⛔ Atención:</strong> Esta acción es irreversible. El usuario no podrá editar ni reenviar esta publicación para aprobación.
                  </div>
                )}
              </div>
            )}

            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Razón {actionModal.action === 'cancel' ? '(requerida)' : '(opcional)'}
              </label>
              <textarea
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value.slice(0, 200))}
                placeholder={actionModal.action === 'pause'
                  ? "Ej: Contenido pendiente de revisión, información incompleta..."
                  : "Ej: Viola términos de servicio, información fraudulenta..."}
                className="w-full px-3 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-sky-500 text-gray-900 dark:text-white"
                rows={3}
                maxLength={200}
              />
              <p className="text-xs text-gray-400 mt-1 text-right">
                {actionReason.length}/200 caracteres
              </p>
            </div>

            {actionModal.clientId && (
              <div className="mb-4 border-t border-gray-200 dark:border-gray-700 pt-3">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Mensaje al cliente {actionModal.clientName ? `(${actionModal.clientName})` : ''} <span className="text-gray-400 font-normal">— opcional</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={actionChatInput}
                    onChange={(e) => setActionChatInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); sendActionMessage(); } }}
                    placeholder="Ej: Necesitamos que corrijas la información..."
                    className="flex-1 text-sm px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-1 focus:ring-sky-500"
                  />
                  <button
                    type="button"
                    onClick={sendActionMessage}
                    disabled={actionChatSending || !actionChatConvId || !actionChatInput.trim()}
                    className="px-3 py-2 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium"
                  >
                    {actionChatSending ? '...' : 'Enviar'}
                  </button>
                </div>
                {!actionChatConvId && <p className="text-xs text-amber-500 mt-1">Iniciando conversación…</p>}
                {actionChatMsg && <p className="text-xs mt-1 text-gray-500 dark:text-gray-400">{actionChatMsg}</p>}
              </div>
            )}

            <div className="flex justify-end gap-3">
              <button
                onClick={() => setActionModal(null)}
                disabled={actionLoading}
                className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                onClick={confirmAction}
                disabled={actionLoading || (actionModal.action === 'cancel' && !actionReason.trim())}
                className={`px-4 py-2 text-white rounded-lg transition-colors disabled:opacity-50 ${
                  actionModal.action === 'pause'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {actionLoading ? 'Procesando...' : actionModal.action === 'pause' ? 'Pausar Publicación' : 'Cancelar Publicación'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
