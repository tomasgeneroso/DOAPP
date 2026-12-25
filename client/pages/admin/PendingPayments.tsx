import React, { useState, useEffect, useRef } from "react";
import { useCambiosDeAdministracion } from "@/hooks/useSocket";
import { Link, useSearchParams } from "react-router-dom";
import RefundModal from '../../components/admin/RefundModal';
import DevolucionesDelPago from '../../components/admin/DevolucionesDelPago';
import ReembolsoPorTransferenciaModal from '../../components/admin/ReembolsoPorTransferenciaModal';
import PedidosDeReembolso from '../../components/admin/PedidosDeReembolso';
import { getImageUrl } from "@/utils/imageUrl";
import IdBadge from "@/components/admin/IdBadge";
import PaymentProcessTimeline from "@/components/admin/PaymentProcessTimeline";
import SaldoDelPagoTarjeta from "@/components/admin/SaldoDelPagoTarjeta";
import { TONOS, tonoDe, COLOR_DE_CONTRATO, COLOR_DE_PAGO } from "./PanelGeneralDePublicaciones";
import { rotuloDelEstadoDeUnPago, elPagoRepiteElEstadoFinal } from '../../../shared/admin/resumenDePublicacion';
import { IntentosAnteriores, IntentosSinPagar, type PagoSinPagar } from "@/components/admin/IntentosDePago";
import { rotuloDelMetodo } from "../../../shared/pagos/detalleDelPagoDeLaPublicacion";
import { nombreDelTipoDePago } from "../../../shared/pagos/tiposDePago";
import type { CambioDeMonto as CambioDeMontoDelPago } from "../../../shared/pagos/cambioDeMonto";
import CambioDeMonto from "../../components/payments/detalle/CambioDeMonto";
import ImagenProtegida from "../../components/ui/ImagenProtegida";
import Pestanas from "../../components/ui/Pestanas";
import {
  CheckCircle,
  XCircle,
  Eye,
  Search,
  FileText,
  Loader2,
  DollarSign,
  Users,
  CreditCard,
  RefreshCw,
  Undo2,
  Upload,
  Receipt,
  Banknote,
  Clock,
  History,
  ExternalLink,
  ArrowDownCircle,
  Ban,
  RotateCcw,
  FileImage,
  MessageSquare,
  X,
  Briefcase,
} from "lucide-react";
import { diaArgentino } from '../../../shared/fechas/zonaArgentina';
import { useAuth } from '../../hooks/useAuth';
import { puedeModerarPublicaciones, SIN_PERMISO_PARA_MODERAR } from '../../../shared/admin/rolesDeModeracion';

interface CompletedPayment {
  contractId: string;
  rowNumber: number;
  jobId: string;
  jobTitle: string;
  clientName: string;
  clientEmail: string;
  workerName: string;
  workerEmail: string;
  bankName: string;
  cbu: string;
  grossAmount: number;
  commission: number;
  netAmount: number;
  paymentProofUrl?: string;
  paymentAdminNotes?: string;
  processedBy: string;
  processedByEmail?: string;
  processedAt: string;
  completedAt: string;
}

interface CompletedSummary {
  totalPayments: number;
  totalGrossAmount: number;
  totalCommission: number;
  totalNetPaid: number;
}

export default function PendingPayments() {
  // H-07: aprobar o rechazar una publicación es de quien modera; los demás roles ven el estado sin el botón.
  const { user: quienMira } = useAuth();
  const puedeModerar = puedeModerarPublicaciones((quienMira as { adminRole?: string } | null)?.adminRole);
  // Main tab state: "app" = Pagos a la App, "workers" = Pagos a Trabajadores
  // Si se llega desde otra pantalla con `?tab=` se abre esa pestaña (por ejemplo desde «Transacciones financieras»).
  const [activeTab, setActiveTab] = useState<"app" | "workers" | "refunds">(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    return t === "workers" || t === "refunds" ? t : "app";
  });
  const [refunds, setRefunds] = useState<any[]>([]);
  const [refundsLoading, setRefundsLoading] = useState(false);
  const [timelinePayment, setTimelinePayment] = useState<any | null>(null);
  const [urlParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState(urlParams.get("search") || "");

  // Generic matcher: search across every field of a payment row (name, email, id, amount, ...)
  const matchesQuery = (item: any): boolean => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    try {
      return JSON.stringify(item).toLowerCase().includes(q);
    } catch {
      return true;
    }
  };

  // Sub-filter state for each tab
  // Con `?search=<id>` (se llega desde otra pantalla a UN pago) se busca en TODOS los estados: en «Pendiente» no aparecería un pago que ya está verificado o devuelto.
  const [appSubFilter, setAppSubFilter] = useState<"all" | "pending" | "verified" | "escrow" | "disputed" | "rejected" | "devueltos">(() => (new URLSearchParams(window.location.search).get("search") ? "all" : "pending"));
  // Con `?sub=` se abre directamente esa sub-pestaña. Se llega así desde el expediente de una publicación,
  // a UN contrato: el pago a quien ya se le pagó vive en «Pagados» y en «Pendiente» no aparecería, igual que
  // pasaba en la pestaña de pagos a la app antes de que `?search=` abriera todos los estados.

  // Pedirle a quien trabajó que cargue dónde cobrar.
  // Pago que el servidor frenó porque el cliente todavía puede reclamar: se puede adelantar con un motivo escrito (queda en la auditoría).

  // Completed payments state
  const [completedPayments, setCompletedPayments] = useState<CompletedPayment[]>([]);
  const [completedSummary, setCompletedSummary] = useState<CompletedSummary | null>(null);
  const [completedLoading, setCompletedLoading] = useState(false);

  // Verification payments state (client → platform payments pending admin approval)
  const [verificationPayments, setVerificationPayments] = useState<any[]>([]);
  // Los intentos que nunca se pagaron: el servidor los manda aparte y acá van plegados.
  const [sinPagar, setSinPagar] = useState<PagoSinPagar[]>([]);
  const [verificationLoading, setVerificationLoading] = useState(false);
  const [approvingPaymentId, setApprovingPaymentId] = useState<string | null>(null);
  /** Pago abierto en el modal de devolución. Null = cerrado. */
  const [pagoADevolver, setPagoADevolver] = useState<any>(null);
  /** Pago por transferencia abierto en el modal de reembolso (al saldo o al banco). Null = cerrado. */
  const [pagoAReembolsar, setPagoAReembolsar] = useState<any>(null);
  /** Pedidos de reembolso de clientes sin resolver (el contador de la pestaña «Devoluciones»). */
  const [pedidosDeReembolsoPendientes, setPedidosDeReembolsoPendientes] = useState(0);
  const [rejectingPaymentId, setRejectingPaymentId] = useState<string | null>(null);

  // Reject modal state
  const [rejectModalPaymentId, setRejectModalPaymentId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectFile, setRejectFile] = useState<File | null>(null);
  const [rejectUploading, setRejectUploading] = useState(false);
  const [rejectPayer, setRejectPayer] = useState<{ id?: string; name?: string } | null>(null);
  const [rejectSendMessage, setRejectSendMessage] = useState(true);

  // Approve modal state (mandatory proof upload)
  const [approveModalPaymentId, setApproveModalPaymentId] = useState<string | null>(null);
  const [approveFile, setApproveFile] = useState<File | null>(null);
  /** El pago que se está verificando trae un comprobante del cliente esperando: se puede verificar ese sin subir otro. */
  const [hayComprobanteDelCliente, setHayComprobanteDelCliente] = useState(false);
  // Si lo que se aprueba es una modificación del monto, la ventana lo dice (dueño, 2026-12-23).
  const [cambioEnLaAprobacion, setCambioEnLaAprobacion] = useState<CambioDeMontoDelPago | null>(null);
  const [approveReference, setApproveReference] = useState("");
  const [refCheck, setRefCheck] = useState<{ duplicate: boolean; matches: any[] } | null>(null);
  const [approveAmount, setApproveAmount] = useState("");
  const [approveDate, setApproveDate] = useState("");
  const [approveSenderBank, setApproveSenderBank] = useState("");
  const [approveNotes, setApproveNotes] = useState("");
  const [approveUploading, setApproveUploading] = useState(false);

  // Liquidation form state

  // Advanced Filters
  const [completedPeriod, setCompletedPeriod] = useState("monthly");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [minAmount, setMinAmount] = useState("");
  const [maxAmount, setMaxAmount] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Proof viewer modal (in-page image/PDF + message the payer)
  const [proofViewer, setProofViewer] = useState<{ url: string; title: string; userId?: string; userName?: string; paymentId?: string } | null>(null);
  const [proofImgError, setProofImgError] = useState(false);
  // Subir un comprobante a cualquier pago (sin aprobarlo): lo sube el equipo y queda como «comprobante de verificación».
  const [subirComprobanteA, setSubirComprobanteA] = useState<any | null>(null);
  const [comprobanteArchivo, setComprobanteArchivo] = useState<File | null>(null);
  const [comprobanteReferencia, setComprobanteReferencia] = useState("");
  const [comprobanteNota, setComprobanteNota] = useState("");
  const [comprobanteSubiendo, setComprobanteSubiendo] = useState(false);
  const [comprobanteMensaje, setComprobanteMensaje] = useState<{ ok: boolean; texto: string } | null>(null);
  const [proofChatConvId, setProofChatConvId] = useState<string | null>(null);
  const [proofChatInput, setProofChatInput] = useState('');
  const [proofChatSending, setProofChatSending] = useState(false);
  // Pedir el comprobante CON el cuadro para adjuntarlo en el chat (lo valida el servidor).
  const [proofChatConCuadro, setProofChatConCuadro] = useState(false);
  const [proofChatMsg, setProofChatMsg] = useState<string | null>(null);
  // Notas de comprobante de pago (evidence attached by admins)
  const [proofNotes, setProofNotes] = useState<any[]>([]);
  const [proofReceipts, setProofReceipts] = useState<any[]>([]);
  const [noteCaption, setNoteCaption] = useState('');
  const [noteUploading, setNoteUploading] = useState(false);
  const [noteMsg, setNoteMsg] = useState<string | null>(null);
  const [chatAttachments, setChatAttachments] = useState<{ url: string; type: string; fileName?: string }[]>([]);

  // Sorting
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  const loadCompletedPayments = async () => {
    try {
      setCompletedLoading(true);
      const token = localStorage.getItem("token");
      const response = await fetch(
        `/api/admin/pending-payments/completed/list?period=${completedPeriod}&sortBy=paymentProcessedAt&sortOrder=${sortOrder}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      const data = await response.json();
      if (data.success) {
        setCompletedPayments(data.data || []);
        setCompletedSummary(data.summary || null);
      }
    } catch (error) {
      console.error("Error loading completed payments:", error);
    } finally {
      setCompletedLoading(false);
    }
  };

  // La pestaña de «Pagos a la App» que está abierta AHORA (se actualiza en cada render): lo que llega de otra no se muestra.
  const filtroAbiertoRef = useRef(appSubFilter);
  filtroAbiertoRef.current = appSubFilter;

  const loadVerificationPayments = async () => {
    const filtroUsado = appSubFilter;
    try {
      setVerificationLoading(true);
      const token = localStorage.getItem("token");

      // Build query params based on sub-filter
      const params = new URLSearchParams();
      if (appSubFilter === "all") {
        params.append("status", "all");
      } else if (appSubFilter === "pending") {
        // "Pendiente" = todo lo que todavia no fue resuelto. El servidor lo
        // define excluyendo los estados resueltos, no enumerando los pendientes:
        // asi ningun pago queda sin pestaña. Se manda explicito en vez de omitir
        // el parametro para que el pedido diga lo que quiere.
        params.append("status", "unverified");
      } else if (appSubFilter === "verified") {
        params.append("status", "verified");
      } else if (appSubFilter === "escrow") {
        params.append("status", "held_escrow");
      } else if (appSubFilter === "disputed") {
        params.append("status", "disputed");
      } else if (appSubFilter === "rejected") {
        params.append("status", "rejected");
      } else if (appSubFilter === "devueltos") {
        // Pagos con algo devuelto: cada uno trae sus devoluciones con la regla usada, el monto, el medio y el comprobante.
        params.append("status", "devueltos");
      }
      // The search goes to the server. Filtering the loaded page in the
      // browser meant a match outside the first 50 rows of the active
      // filter simply did not exist.
      if (searchQuery.trim()) params.append("search", searchQuery.trim());
      if (dateFrom) params.append("dateFrom", dateFrom);
      if (dateTo) params.append("dateTo", dateTo);
      if (minAmount) params.append("minAmount", minAmount);
      if (maxAmount) params.append("maxAmount", maxAmount);
      params.append("sortBy", sortBy);
      params.append("sortOrder", sortOrder);

      const response = await fetch(
        `/api/admin/payments/pending?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      const data = await response.json();
      // Una respuesta de una pestaña que ya no es la abierta no pisa la lista (un pedido con el filtro viejo que llega tarde mostraba los «pendientes» donde el
      // administrador acababa de abrir «Verificado»).
      if (data.success && filtroUsado === filtroAbiertoRef.current) {
        setVerificationPayments(data.data || []);
        setSinPagar(data.sinPagar || []);
      }
    } catch (error) {
      console.error("Error loading verification payments:", error);
    } finally {
      setVerificationLoading(false);
    }
  };

  const abrirSubirComprobante = (payment: any) => {
    setSubirComprobanteA(payment);
    setComprobanteArchivo(null);
    setComprobanteReferencia("");
    setComprobanteNota("");
    setComprobanteMensaje(null);
  };

  const subirComprobanteDeAdministracion = async () => {
    if (!subirComprobanteA || !comprobanteArchivo || comprobanteSubiendo) return;
    setComprobanteSubiendo(true);
    setComprobanteMensaje(null);
    try {
      const token = localStorage.getItem("token");
      const fd = new FormData();
      fd.append("file", comprobanteArchivo);
      const subida = await (await fetch("/api/admin/payments/upload-proof", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd })).json();
      if (!subida.success || !subida.url) {
        setComprobanteMensaje({ ok: false, texto: subida.message || "No se pudo subir el archivo." });
        return;
      }
      const guardado = await (
        await fetch(`/api/admin/payments/${subirComprobanteA.id}/admin-proof`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ fileUrl: subida.url, fileName: subida.originalName || comprobanteArchivo.name, fileSize: subida.size || comprobanteArchivo.size, bankReference: comprobanteReferencia, notes: comprobanteNota }),
        })
      ).json();
      if (!guardado.success) {
        setComprobanteMensaje({ ok: false, texto: guardado.message || "No se pudo guardar el comprobante." });
        return;
      }
      setComprobanteMensaje({ ok: true, texto: guardado.proof?.comprobanteDuplicado ? "Comprobante guardado. ⚠️ Ese número de operación ya figura en otro pago." : "Comprobante guardado ✓" });
      await reloadActive();
    } catch {
      setComprobanteMensaje({ ok: false, texto: "Error de red al subir el comprobante." });
    } finally {
      setComprobanteSubiendo(false);
    }
  };

  // Open the proof in an in-page modal (and prepare a chat with the payer)
  const openProofViewer = async (url: string, title: string, userId?: string, userName?: string, paymentId?: string) => {
    setProofViewer({ url: getImageUrl(url), title, userId, userName, paymentId });
    setProofImgError(false);
    setProofChatConvId(null);
    setProofChatInput('');
    setProofChatConCuadro(false);
    setProofChatMsg(null);
    setProofNotes([]);
    setProofReceipts([]);
    setNoteCaption('');
    setChatAttachments([]);
    if (paymentId) loadProofNotes(paymentId);
    if (userId) {
      try {
        const token = localStorage.getItem("token");
        const res = await fetch('/api/chat/conversations/find-or-create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ participantId: userId }),
        });
        const data = await res.json();
        const conv = data.conversation || data.data;
        if (data.success && conv) {
          const cid = conv.id;
          setProofChatConvId(cid);
          loadChatAttachments(cid);
        }
      } catch { /* chat is best-effort */ }
    }
  };

  // --- Notas de comprobante de pago ---
  const loadProofNotes = async (paymentId: string) => {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`/api/admin/payments/${paymentId}/proofs`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.success) {
        setProofNotes(data.notes || []);
        setProofReceipts(data.receipts || []);
      }
    } catch { /* best-effort */ }
  };

  const postProofNote = async (paymentId: string, fileUrl: string, fileName: string, fileSize: number, caption: string) => {
    const token = localStorage.getItem("token");
    const res = await fetch(`/api/admin/payments/${paymentId}/proof-notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ fileUrl, fileName, fileSize, caption }),
    });
    return res.json();
  };

  const addProofNoteFromFile = async (file: File) => {
    if (!proofViewer?.paymentId) { setNoteMsg('No hay un pago asociado a esta nota.'); return; }
    if (noteUploading) return;
    setNoteUploading(true);
    setNoteMsg(null);
    try {
      const token = localStorage.getItem("token");
      const fd = new FormData();
      fd.append('file', file);
      const up = await fetch('/api/admin/payments/upload-proof', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
      const upData = await up.json();
      if (!upData.success || !upData.url) {
        setNoteMsg(upData.message || 'No se pudo subir el archivo.');
      } else {
        const noteRes = await postProofNote(proofViewer.paymentId, upData.url, upData.originalName || file.name, upData.size || file.size, noteCaption);
        if (noteRes?.success) {
          setNoteCaption('');
          setNoteMsg('Nota agregada ✓');
          await loadProofNotes(proofViewer.paymentId);
        } else {
          setNoteMsg(noteRes?.message || 'No se pudo guardar la nota.');
        }
      }
    } catch (e: any) {
      setNoteMsg('Error de red al agregar la nota.');
    }
    setNoteUploading(false);
  };

  const addProofNoteTextOnly = async () => {
    if (!proofViewer?.paymentId) { setNoteMsg('No hay un pago asociado a esta nota.'); return; }
    if (!noteCaption.trim()) { setNoteMsg('Escribí un pie para guardar la nota.'); return; }
    if (noteUploading) return;
    setNoteUploading(true);
    setNoteMsg(null);
    try {
      const noteRes = await postProofNote(proofViewer.paymentId, '', '', 0, noteCaption);
      if (noteRes?.success) {
        setNoteCaption('');
        setNoteMsg('Nota agregada ✓');
        await loadProofNotes(proofViewer.paymentId);
      } else {
        setNoteMsg(noteRes?.message || 'No se pudo guardar la nota.');
      }
    } catch {
      setNoteMsg('Error de red al agregar la nota.');
    }
    setNoteUploading(false);
  };

  const addProofNoteFromUrl = async (fileUrl: string, fileName?: string) => {
    if (!proofViewer?.paymentId) { setNoteMsg('No hay un pago asociado a esta nota.'); return; }
    if (noteUploading) return;
    setNoteUploading(true);
    setNoteMsg(null);
    try {
      const noteRes = await postProofNote(proofViewer.paymentId, fileUrl, fileName || fileUrl.split('/').pop() || 'adjunto', 0, noteCaption);
      if (noteRes?.success) {
        setNoteCaption('');
        setNoteMsg('Nota agregada ✓');
        await loadProofNotes(proofViewer.paymentId);
      } else {
        setNoteMsg(noteRes?.message || 'No se pudo guardar la nota.');
      }
    } catch {
      setNoteMsg('Error de red al agregar la nota.');
    }
    setNoteUploading(false);
  };

  const loadChatAttachments = async (convId: string) => {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`/api/chat/conversations/${convId}/messages?limit=40`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      const msgs: any[] = data.messages || data.data || [];
      const atts: { url: string; type: string; fileName?: string }[] = [];
      for (const m of msgs) {
        const u = m.fileUrl || m.metadata?.fileUrl;
        if (u && (m.type === 'image' || m.type === 'file' || /\.(png|jpe?g|pdf|webp)$/i.test(u))) {
          atts.push({ url: u, type: /\.pdf$/i.test(u) ? 'pdf' : 'image', fileName: m.fileName });
        }
      }
      setChatAttachments(atts);
    } catch { /* best-effort */ }
  };

  const sendProofMessage = async () => {
    if (!proofChatConvId || !proofChatInput.trim() || proofChatSending) return;
    setProofChatSending(true);
    setProofChatMsg(null);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`/api/chat/conversations/${proofChatConvId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          content: proofChatInput.trim(),
          type: 'text',
          // El servidor valida que el pago sea de esa persona y que todavía admita un comprobante, y recién ahí agrega el cuadro al mensaje.
          ...(proofChatConCuadro && proofViewer?.paymentId ? { pedidoDeComprobante: { paymentId: proofViewer.paymentId } } : {}),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setProofChatInput('');
        setProofChatConCuadro(false);
        setProofChatMsg(proofChatConCuadro ? 'Mensaje enviado con el cuadro para subir el comprobante ✓' : 'Mensaje enviado ✓');
      } else {
        setProofChatMsg((typeof data.message === 'string' && data.message) || 'No se pudo enviar el mensaje');
      }
    } catch {
      setProofChatMsg('Error de red al enviar el mensaje');
    }
    setProofChatSending(false);
  };

  // Abrir modal de aprobación (Step 1: requiere comprobante + datos)
  const handleApproveVerificationPayment = (paymentId: string, payment?: any) => {
    setApproveModalPaymentId(paymentId);
    setApproveFile(null);
    setHayComprobanteDelCliente(!!payment?.proofs?.some((p: any) => p?.fileUrl && (!p.status || p.status === "pending")));
    setCambioEnLaAprobacion(payment?.cambioDeMonto ?? null);
    setRefCheck(null);
    // Auto-fill with the information we already have from the client's uploaded proof
    const proof = payment?.proofs?.[0] || {};
    setApproveReference(proof.binanceTransactionId || proof.transferReference || "");
    setApproveAmount(
      payment?.amount != null ? String(payment.amount)
      : proof.transferAmount != null ? String(proof.transferAmount)
      : ""
    );
    setApproveDate(proof.uploadedAt ? diaArgentino(proof.uploadedAt) : "");
    setApproveSenderBank(proof.senderBankName || "");
    setApproveNotes("");
  };

  // Aprobar o rechazar la PUBLICACIÓN de un pago ya cobrado (pedido del dueño, 2026-11-19: el pago de Mercado Pago entra solo como «verificado» y lo que queda esperando es la
  // publicación; antes había que ir a otra pantalla). Usa el mismo endpoint que «Publicaciones» (`PUT /admin/jobs/:id/status`): rechazar pide un motivo de 10 letras o más.
  const [publicacionEnCurso, setPublicacionEnCurso] = useState<string | null>(null);
  const resolverPublicacion = async (jobId: string, titulo: string, aprobar: boolean) => {
    let motivo = '';
    if (aprobar) {
      if (!confirm(`¿Aprobar la publicación «${titulo}»? Pasa a estar visible para que se postulen.`)) return;
    } else {
      motivo = (prompt(`¿Por qué rechazás «${titulo}»? (mínimo 10 letras; se lo mostramos al cliente)`) || '').trim();
      if (!motivo) return;
      if (motivo.length < 10) { alert('Escribí un motivo de al menos 10 letras.'); return; }
    }
    try {
      setPublicacionEnCurso(jobId);
      const res = await fetch(`/api/admin/jobs/${jobId}/status`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: aprobar ? 'approved' : 'rejected', ...(aprobar ? {} : { rejectedReason: motivo }) }),
      });
      const data = await res.json();
      if (data.success) {
        alert((aprobar ? '✅ Publicación aprobada.' : '✅ Publicación rechazada.') + (data.avisoAlAdmin ? `\n\n⚠️ ${data.avisoAlAdmin}` : ''));
        loadVerificationPayments();
      } else {
        alert(data.message || 'No se pudo resolver la publicación');
      }
    } catch (error: any) {
      alert(error?.message || 'No se pudo resolver la publicación');
    } finally {
      setPublicacionEnCurso(null);
    }
  };

  // Confirmar aprobación desde modal
  const handleConfirmApprove = async () => {
    if (!approveModalPaymentId) return;
    if (!approveFile && !hayComprobanteDelCliente) {
      alert("Debes subir el comprobante de pago");
      return;
    }
    if (!approveReference.trim()) {
      alert("Debes ingresar el número de referencia / ID de transacción");
      return;
    }
    if (!approveAmount.trim()) {
      alert("Debes ingresar el monto recibido");
      return;
    }
    if (!approveDate.trim()) {
      alert("Debes ingresar la fecha de la transferencia");
      return;
    }

    try {
      setApproveUploading(true);
      const token = localStorage.getItem("token");

      // 1. Upload proof file (solo si el equipo adjunta el suyo; si no, se verifica el del cliente)
      let uploadData: any = null;
      if (approveFile) {
        const formData = new FormData();
        formData.append("file", approveFile);
        const uploadResponse = await fetch("/api/admin/payments/upload-proof", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });
        uploadData = await uploadResponse.json();
        if (!uploadData.success) {
          throw new Error(uploadData.message || "Error al subir comprobante");
        }
      }

      // 2. Approve payment with proof data
      const response = await fetch(`/api/admin/payments/${approveModalPaymentId}/approve`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          proofUrl: uploadData?.url,
          bankReference: approveReference,
          transferAmount: approveAmount,
          transferDate: approveDate,
          senderBankName: approveSenderBank,
          notes: approveNotes || "Comprobante verificado por admin",
        }),
      });

      const data = await response.json();
      if (data.success) {
        // El pago queda «Verificado» solo si es de un contrato (falta verificar la garantía). Uno de publicación o de membresía queda «Completado»:
        // no tiene garantía que verificar, y antes la pantalla igual saltaba a «Verificado» (vacía) y decía que estaba ahí.
        const quedoVerificado = data.newStatus === 'verified';
        const duplicado = data.comprobanteDuplicado
          ? `\n\n⚠️ Comprobante duplicado: el número de operación «${data.comprobanteDuplicado.referencia}» ya figuraba en ${data.comprobanteDuplicado.otrosPagos.length === 1 ? 'otro pago' : `${data.comprobanteDuplicado.otrosPagos.length} pagos`}. Se aprobó igual, pero quedó marcado.`
          : '';
        alert(
          (quedoVerificado
            ? "✅ Comprobante verificado. El pago salió de 'Pendiente' y ahora aparece en la pestaña 'Verificado' (siguiente paso: verificar el escrow)."
            : "✅ Comprobante verificado. Este pago no tiene garantía que verificar: quedó 'Completado' (lo ves en la pestaña 'Todos'). Ya no figura en 'Pendiente'.") + duplicado + (data.avisoAlAdmin ? `\n\n⚠️ ${data.avisoAlAdmin}` : '')
        );
        setApproveModalPaymentId(null);
        // Va a la pestaña donde quedó el pago; si ya estaba en esa, el efecto de la pestaña no se dispara y la lista se recarga a mano.
        const destino = quedoVerificado ? "verified" : "all";
        if (destino === appSubFilter) loadVerificationPayments();
        else setAppSubFilter(destino);
      } else {
        alert(data.message || "Error al aprobar el pago");
      }
    } catch (error: any) {
      console.error("Error approving payment:", error);
      alert(error.message || "Error al aprobar el pago");
    } finally {
      setApproveUploading(false);
    }
  };

  // Verificar Escrow (Step 2: mover a escrow después de verificar comprobante)
  const handleVerifyEscrow = async (paymentId: string) => {
    if (!confirm("¿Confirmas que el dinero está en la cuenta de la plataforma y se puede poner en escrow? El contrato podrá continuar.")) return;

    try {
      setApprovingPaymentId(paymentId);
      const token = localStorage.getItem("token");
      const response = await fetch(`/api/admin/payments/${paymentId}/verify-escrow`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          notes: "Escrow verificado por admin",
        }),
      });

      const data = await response.json();
      if (data.success) {
        alert("✅ Escrow verificado. El pago está asegurado y el contrato puede continuar.");
        loadVerificationPayments();
      } else {
        alert(data.message || "Error al verificar escrow");
      }
    } catch (error) {
      console.error("Error verifying escrow:", error);
      alert("Error al verificar escrow");
    } finally {
      setApprovingPaymentId(null);
    }
  };

  // Una cotización pagada que avanzó sin contrato: se crea su contrato y el pago queda en su garantía (spec 009, T9: ruta propia).
  const handleConcretarCotizacion = async (paymentId: string) => {
    if (!confirm("¿Crear el contrato de esta cotización pagada? El pago queda en su garantía hasta que el trabajo termine.")) return;
    try {
      setApprovingPaymentId(paymentId);
      const token = localStorage.getItem("token");
      const response = await fetch(`/api/admin/payments/${paymentId}/concretar-cotizacion`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      });
      const data = await response.json();
      alert(data.success ? `✅ ${data.message}` : data.message || "No se pudo crear el contrato");
      if (data.success) loadVerificationPayments();
    } catch {
      alert("No se pudo crear el contrato");
    } finally {
      setApprovingPaymentId(null);
    }
  };

  // Abrir modal de rechazo
  const handleRejectVerificationPayment = (paymentId: string, payment?: any) => {
    setRejectModalPaymentId(paymentId);
    setRejectReason("");
    setRejectFile(null);
    setRejectSendMessage(true);
    setRejectPayer(payment?.payer ? { id: payment.payer.id, name: payment.payer.name } : null);
  };

  // Send a chat message to a user (find-or-create conversation, then post).
  const sendChatMessageTo = async (userId: string, content: string) => {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch('/api/chat/conversations/find-or-create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ participantId: userId }),
      });
      const data = await res.json();
      const conv = data.conversation || data.data;
      const convId = conv?.id;
      if (!convId) return;
      await fetch(`/api/chat/conversations/${convId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ content, type: 'text' }),
      });
    } catch { /* best-effort */ }
  };

  // Confirmar rechazo desde modal
  const handleConfirmReject = async () => {
    if (!rejectModalPaymentId) return;
    if (!rejectReason.trim()) {
      alert("Debes ingresar un motivo de rechazo");
      return;
    }

    try {
      setRejectUploading(true);
      const token = localStorage.getItem("token");

      // Si hay archivo, primero subirlo
      let attachmentUrl = null;
      if (rejectFile) {
        const formData = new FormData();
        formData.append("file", rejectFile);
        formData.append("type", "rejection_evidence");

        // Spec 009, T9 cerró la subida de «Pagos a trabajadores»: el adjunto del rechazo va por la del pago, que contesta igual (`file` → `url`).
        const uploadResponse = await fetch("/api/admin/payments/upload-proof", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });

        const uploadData = await uploadResponse.json();
        if (uploadData.success && uploadData.url) {
          // La ruta devuelve `url` (antes se leía `fileUrl`, que no existe: el adjunto del rechazo nunca se guardaba).
          attachmentUrl = uploadData.url;
        } else {
          throw new Error(uploadData.message || "No se pudo subir el adjunto del rechazo");
        }
      }

      // Rechazar el pago
      const enviarRechazo = (reconoceQueMercadoPagoYaCobro: boolean) =>
        fetch(`/api/admin/payments/${rejectModalPaymentId}/reject`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            reason: rejectReason,
            notes: attachmentUrl ? `Adjunto: ${attachmentUrl}` : undefined,
            ...(reconoceQueMercadoPagoYaCobro ? { reconoceQueMercadoPagoYaCobro: true } : {}),
          }),
        });

      let data = await (await enviarRechazo(false)).json();
      // Mercado Pago ya cobró este pago: rechazarlo en DOAPP no devuelve la plata. Solo se hace si quien rechaza lo reconoce, y queda anotado.
      if (!data.success && data.code === 'MERCADOPAGO_YA_COBRO' && confirm(`${data.message}\n\n¿Rechazarlo igual? Después vas a tener que devolverle la plata al cliente (reembolso).`)) {
        data = await (await enviarRechazo(true)).json();
      }
      if (data.success) {
        // Rechazar + mensaje en un paso: avisar al usuario por chat con el motivo
        if (rejectSendMessage && rejectPayer?.id) {
          await sendChatMessageTo(
            rejectPayer.id,
            `Rechazamos el comprobante de tu pago. Motivo: ${rejectReason.trim()}. Por favor revisá e intentá nuevamente subiendo un comprobante válido de la transferencia (que se vean monto, fecha y número de operación).`
          );
        }
        alert("✅ Pago rechazado." + (rejectSendMessage && rejectPayer?.id ? " Se envió un mensaje al usuario con el motivo." : ""));
        setRejectModalPaymentId(null);
        setRejectReason("");
        setRejectFile(null);
        setRejectPayer(null);
        loadVerificationPayments();
      } else {
        alert(data.message || "Error al rechazar el pago");
      }
    } catch (error: any) {
      console.error("Error rejecting payment:", error);
      alert(error?.message || "Error al rechazar el pago");
    } finally {
      setRejectUploading(false);
    }
  };

  // Cancelar rechazo de pago
  const handleCancelReject = async (paymentId: string) => {
    if (!confirm("¿Cancelar el rechazo de este pago? El pago volverá a 'Pendiente de Verificación' para ser revisado nuevamente.")) return;

    try {
      setApprovingPaymentId(paymentId);
      const token = localStorage.getItem("token");
      const response = await fetch(`/api/admin/payments/${paymentId}/cancel-reject`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ notes: "Rechazo cancelado por admin" }),
      });

      const data = await response.json();
      if (data.success) {
        alert("✅ Rechazo cancelado. El pago volvió a 'Pendiente de Verificación'.");
        loadVerificationPayments();
      } else {
        alert(data.message || "Error al cancelar el rechazo");
      }
    } catch (error) {
      console.error("Error canceling reject:", error);
      alert("Error al cancelar el rechazo");
    } finally {
      setApprovingPaymentId(null);
    }
  };

  // Duplicate operation-number detection (keyed on the reference, not the amount).
  // Re-query when the search term settles, so the server does the filtering.
  // No corre al montar: la carga inicial ya la hace el efecto de pestañas, y este pedido llegaba con el filtro del primer render, tarde, encima de la pestaña elegida.
  const buscadorYaMontado = useRef(false);
  useEffect(() => {
    if (!buscadorYaMontado.current) {
      buscadorYaMontado.current = true;
      return;
    }
    const t = setTimeout(() => { loadVerificationPayments(); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  useEffect(() => {
    const ref = approveReference.trim();
    if (!approveModalPaymentId || ref.length < 4) {
      setRefCheck(null);
      return;
    }
    const handle = setTimeout(async () => {
      try {
        const token = localStorage.getItem("token");
        const res = await fetch(`/api/admin/payments/check-reference?reference=${encodeURIComponent(ref)}&excludePaymentId=${approveModalPaymentId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (data.success) setRefCheck({ duplicate: data.duplicate, matches: data.matches || [] });
      } catch { /* best-effort */ }
    }, 500);
    return () => clearTimeout(handle);
  }, [approveReference, approveModalPaymentId]);

  const loadRefunds = async () => {
    setRefundsLoading(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`/api/admin/payments/refunds?limit=100`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.success) setRefunds(data.data?.refunds || []);
    } catch { /* best-effort */ }
    setRefundsLoading(false);
  };

  const reloadActive = () => {
    if (activeTab === "app") {
      loadVerificationPayments();
    } else if (activeTab === "refunds") {
      loadRefunds();
    } else {
      loadCompletedPayments();
    }
  };

  // Un pago que llega (Mercado Pago, transferencia), cambia de estado o se devuelve, aunque lo mueva otra persona o un cron: la pestaña abierta se recarga sola.
  // También cuando cambia el TRABAJO: la situación de cada pago («falta pagar al trabajador», «esperando pago»…) se calcula con el trabajo, su contrato y sus pagos.
  useCambiosDeAdministracion(['payment', 'contract', 'job', 'withdrawal'], () => reloadActive());

  // El contador de pedidos de reembolso se ve aunque la pestaña «Devoluciones» esté cerrada: un pedido nuevo del cliente no puede pasar desapercibido.
  const contarPedidosDeReembolso = async () => {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`/api/admin/refund-requests?status=pending`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.success) setPedidosDeReembolsoPendientes(Number(data.data?.pendientes) || 0);
    } catch { /* best-effort */ }
  };
  useEffect(() => { void contarPedidosDeReembolso(); }, []);
  useCambiosDeAdministracion(['refund'], () => void contarPedidosDeReembolso());

  // Immediate reload on tab / sub-filter / sort / period changes.
  useEffect(() => {
    reloadActive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedPeriod, sortBy, sortOrder, activeTab, appSubFilter]);

  // Debounced reload for the amount/date filters — typing a min/max amount no
  // longer refetches (and collapses the panel) on every keystroke.
  const didMountFilters = useRef(false);
  useEffect(() => {
    if (!didMountFilters.current) {
      didMountFilters.current = true;
      return;
    }
    const t = setTimeout(reloadActive, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateFrom, dateTo, minAmount, maxAmount]);

  // Advanced filters are shared UI, but shouldn't leak from one tab into the
  // other — reset them when switching between "app" and "workers".
  const didMountTab = useRef(false);
  useEffect(() => {
    if (!didMountTab.current) {
      didMountTab.current = true;
      return;
    }
    setDateFrom("");
    setDateTo("");
    setMinAmount("");
    setMaxAmount("");
  }, [activeTab]);

  // Helper for sortable column headers
  const handleSort = (field: string) => {
    if (sortBy === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortBy(field);
      setSortOrder("desc");
    }
  };

  const SortableHeader = ({ field, children, className = "" }: { field: string; children: React.ReactNode; className?: string }) => (
    <th
      className={`px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-600 transition select-none ${className}`}
      onClick={() => handleSort(field)}
    >
      <div className="flex items-center gap-1">
        {children}
        {sortBy === field && (
          <span className="text-sky-500">
            {sortOrder === "asc" ? "↑" : "↓"}
          </span>
        )}
      </div>
    </th>
  );

  // Initial loading state check - only show spinner if first load
  const isInitialLoading = (activeTab === "app" && verificationLoading && verificationPayments.length === 0) ||
                           (activeTab === "workers" && completedLoading && completedPayments.length === 0);

  if (isInitialLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-12 w-12 animate-spin text-sky-500" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex justify-between items-start">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Gestión de Pagos</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-2">
            Lo que los clientes le pagan a la plataforma y las devoluciones. Los cobros de los trabajadores van a su saldo y salen por «Retiros».
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => {
              if (activeTab === "app") loadVerificationPayments();
              else if (activeTab === "refunds") loadRefunds();
              else loadCompletedPayments();
            }}
            className="flex items-center gap-2 px-4 py-2 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 transition"
          >
            <RefreshCw className="h-4 w-4" />
            Actualizar
          </button>
        </div>
      </div>

      {/* Main Tabs */}
      <Pestanas
        ariaLabel="Secciones de pagos"
        valor={activeTab}
        onCambiar={setActiveTab}
        opciones={[
          { id: "app" as const, texto: "Pagos a la App", icono: <DollarSign className="h-5 w-5" />, insignia: verificationPayments.length > 0 && appSubFilter === "pending" ? verificationPayments.length : undefined },
          { id: "workers" as const, texto: "Pagados a trabajadores (historial)", icono: <Users className="h-5 w-5" /> },
          {
            id: "refunds" as const,
            texto: "Devoluciones",
            icono: <ArrowDownCircle className="h-5 w-5" />,
            insignia: pedidosDeReembolsoPendientes > 0 ? `${pedidosDeReembolsoPendientes} ${pedidosDeReembolsoPendientes === 1 ? 'pedido' : 'pedidos'}` : refunds.length > 0 ? refunds.length : undefined,
          },
        ]}
      />

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Buscar por nombre, email, ID, monto..."
          className="w-full pl-9 pr-9 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-sky-500 focus:border-transparent"
        />
        {searchQuery && (
          <button
            onClick={() => setSearchQuery("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
          >
            <XCircle className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Sub-filters for active tab */}
      {activeTab === "app" && (
        <Pestanas
          ariaLabel="Estado de los pagos a la app"
          valor={appSubFilter}
          onCambiar={setAppSubFilter}
          opciones={[
            { id: "all" as const, texto: "Todos", icono: <FileText className="h-3.5 w-3.5" /> },
            { id: "pending" as const, texto: "Pendiente Verificación", icono: <Clock className="h-3.5 w-3.5" /> },
            { id: "verified" as const, texto: "Verificado", icono: <CheckCircle className="h-3.5 w-3.5" /> },
            { id: "escrow" as const, texto: "En Escrow", icono: <DollarSign className="h-3.5 w-3.5" /> },
            { id: "disputed" as const, texto: "En Disputa", icono: <XCircle className="h-3.5 w-3.5" /> },
            { id: "rejected" as const, texto: "Rechazados", icono: <Ban className="h-3.5 w-3.5" /> },
            { id: "devueltos" as const, texto: "Devueltos", icono: <Undo2 className="h-3.5 w-3.5" /> },
          ]}
        />
      )}


      {/* Advanced Filters - Collapsible (controlled so a re-fetch/re-render
          triggered while typing an amount doesn't collapse it) */}
      <details
        open={filtersOpen}
        onToggle={(e) => setFiltersOpen((e.target as HTMLDetailsElement).open)}
        className="bg-white dark:bg-gray-800 rounded-lg shadow"
      >
        <summary className="px-4 py-3 cursor-pointer text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 rounded-lg flex items-center gap-2">
          <FileText className="h-4 w-4" />
          Filtros Avanzados
        </summary>
        <div className="px-4 pb-4 pt-2 border-t border-gray-200 dark:border-gray-700">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Date From */}
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                Desde
              </label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full px-3 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-sm text-gray-900 dark:text-white"
              />
            </div>
            {/* Date To */}
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                Hasta
              </label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full px-3 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-sm text-gray-900 dark:text-white"
              />
            </div>
            {/* Min Amount */}
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                Monto Mínimo
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">$</span>
                <input
                  type="number"
                  value={minAmount}
                  onChange={(e) => setMinAmount(e.target.value)}
                  placeholder="0"
                  className="w-full pl-7 pr-3 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-sm text-gray-900 dark:text-white"
                />
              </div>
            </div>
            {/* Max Amount */}
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                Monto Máximo
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">$</span>
                <input
                  type="number"
                  value={maxAmount}
                  onChange={(e) => setMaxAmount(e.target.value)}
                  placeholder="∞"
                  className="w-full pl-7 pr-3 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-sm text-gray-900 dark:text-white"
                />
              </div>
            </div>
          </div>
          {/* Clear filters button */}
          {(dateFrom || dateTo || minAmount || maxAmount) && (
            <div className="mt-3 flex justify-end">
              <button
                onClick={() => {
                  setDateFrom("");
                  setDateTo("");
                  setMinAmount("");
                  setMaxAmount("");
                }}
                className="text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300"
              >
                Limpiar filtros
              </button>
            </div>
          )}
        </div>
      </details>

      {/* App Payments Tab Content (Pagos a la App) */}
      {activeTab === "app" && (
        <>
          {verificationLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-12 w-12 animate-spin text-sky-500" />
            </div>
          ) : (
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-gray-700">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Tipo
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Pagador
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Trabajador
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Concepto
                      </th>
                      <SortableHeader field="amount">Comisión</SortableHeader>
                      <SortableHeader field="amount">Total Esperado</SortableHeader>
                      <SortableHeader field="status">Estado Contrato</SortableHeader>
                      <SortableHeader field="createdAt">Fecha</SortableHeader>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Comprobante
                      </th>
                      {appSubFilter === "rejected" && (
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                          Motivo Rechazo
                        </th>
                      )}
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Acciones
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                    {verificationPayments.length === 0 ? (
                      <tr>
                        <td colSpan={appSubFilter === "rejected" ? 11 : 10} className="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                          {appSubFilter === "pending" && "No hay pagos pendientes de verificación"}
                          {appSubFilter === "verified" && "No hay pagos verificados pendientes de escrow"}
                          {appSubFilter === "escrow" && "No hay pagos en escrow pendientes de confirmación"}
                          {appSubFilter === "disputed" && "No hay pagos en disputa"}
                          {appSubFilter === "rejected" && "No hay pagos rechazados"}
                          {appSubFilter === "devueltos" && "No hay pagos con devoluciones"}
                        </td>
                      </tr>
                    ) : (
                      verificationPayments.filter(matchesQuery).map((payment: any) => {
                        // Obtener datos del contrato
                        const contractPrice = payment.contract?.price ? parseFloat(payment.contract.price) : 0;
                        const contractCommission = payment.contract?.commission ? parseFloat(payment.contract.commission) : 0;

                        // Comisión real, nunca inventada.
                        //
                        // Antes: contractCommission || platformFee || precio * 0.10.
                        // Dos problemas. El 10% no existe en ningún plan (son 8/3/1%), y
                        // con || un cero legítimo es falso: durante la beta la comisión ES
                        // cero, así que esta pantalla mostraba un 10% fabricado sobre pagos
                        // que no cobraron nada. Se usa ?? y, si no hay dato, se muestra 0
                        // en lugar de estimar: un número inventado en una pantalla de
                        // administración de pagos es peor que un cero.
                        const commission =
                          payment.contract?.commission != null ? contractCommission
                          : payment.platformFee != null ? Number(payment.platformFee)
                          : 0;

                        // Con contrato: el precio del contrato es para el trabajador y el total suma la comisión. Sin contrato (publicación, aumento del
                        // presupuesto…) el monto del pago YA es el total cobrado. `amount` llega como texto: antes se sumaba como texto («$76.6860»).
                        const montoDelPago = Number(payment.amount) || 0;
                        const workerAmount = contractPrice ? Number(contractPrice) : payment.cambioDeMonto?.diferencia ?? Math.max(montoDelPago - commission, 0);
                        const totalExpected = contractPrice ? Number(contractPrice) + commission : montoDelPago;

                        const contractStatus = payment.contract?.status;
                        const clientConfirmed = payment.contract?.clientConfirmed;
                        const doerConfirmed = payment.contract?.doerConfirmed;

                        // Porcentaje de comisión
                        const commissionPercentage = payment.platformFeePercentage != null && !contractPrice
                          ? Number(payment.platformFeePercentage).toFixed(1)
                          : workerAmount > 0 ? ((commission / workerAmount) * 100).toFixed(1) : '0';

                        return (
                        <React.Fragment key={payment.id}>
                        <tr className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                          <td className="px-4 py-4">
                            <div className="flex items-center gap-2">
                              {payment.pagadoConSaldo ? (
                                <span
                                  className="px-2 py-1 text-xs font-medium rounded bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300"
                                  data-testid="metodo-saldo"
                                  title="Saldo de DOAPP: se pagó con el saldo que la persona tenía, sin comprobante ni pasarela."
                                >
                                  Saldo
                                </span>
                              ) : payment.isMercadoPago ? (
                                <span className="px-2 py-1 text-xs font-medium rounded bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
                                  MercadoPago
                                </span>
                              ) : (
                                <span className="px-2 py-1 text-xs font-medium rounded bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300">
                                  Transferencia
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <div className="text-sm text-gray-900 dark:text-white">
                              {payment.payer?.name || 'N/A'}
                            </div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">
                              {payment.payer?.email || 'N/A'}
                            </div>
                            <IdBadge id={payment.id} />
                          </td>
                          <td className="px-4 py-4">
                            <div className="text-sm text-gray-900 dark:text-white">
                              {payment.recipient?.name || payment.contract?.doer?.name || 'N/A'}
                            </div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">
                              {payment.recipient?.email || payment.contract?.doer?.email || 'N/A'}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <div className="text-sm font-medium text-gray-900 dark:text-white">
                              {payment.displayInfo?.title || payment.contract?.job?.title || 'Pago'}
                            </div>
                            <div className="text-xs text-gray-500 dark:text-gray-400" data-testid="tipo-del-pago">
                              {nombreDelTipoDePago(payment.paymentType)}
                            </div>
                            {/* Si es por una modificación del monto: de cuánto a cuánto y por qué. Se aprueba igual que antes. */}
                            {payment.cambioDeMonto && <CambioDeMonto cambio={payment.cambioDeMonto} compacto />}
                          </td>
                          <td className="px-4 py-4">
                            <div className="text-sm font-medium text-purple-600 dark:text-purple-400">
                              ${commission?.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">
                              {commissionPercentage}%
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <div className="text-sm font-bold text-green-600 dark:text-green-400">
                              ${totalExpected?.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">
                              Trabajador: ${workerAmount?.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <div className="space-y-1">
                              {/* Situación de punta a punta: la misma cuenta que el panel de Publicaciones (trabajo + contrato + pagos). */}
                              {payment.situacion ? (
                                <>
                                  <span
                                    data-testid="situacion-del-pago"
                                    className={`inline-block px-2 py-0.5 text-xs font-semibold rounded-full ${TONOS[tonoDe(payment.situacion.estadoFinal.clave)]}`}
                                  >
                                    {payment.situacion.estadoFinal.rotulo}
                                  </span>
                                  <div className="flex flex-wrap gap-1 pt-0.5">
                                    <span className={`px-1.5 py-0.5 text-[11px] font-medium rounded-full ${COLOR_DE_CONTRATO[payment.situacion.contrato.clave] ?? TONOS.espera}`}>
                                      Contrato: {payment.situacion.contrato.rotulo}
                                    </span>
                                    {!elPagoRepiteElEstadoFinal(payment.situacion.estadoFinal.clave, payment.situacion.pago.clave) && <span className={`px-1.5 py-0.5 text-[11px] font-medium rounded-full ${COLOR_DE_PAGO[payment.situacion.pago.clave] ?? TONOS.espera}`}>
                                      {payment.situacion.pago.rotulo}
                                    </span>}
                                  </div>
                                  {payment.situacion.alerta && (
                                    <div className="text-[11px] text-rose-600 dark:text-rose-400">⚠️ {payment.situacion.alerta}</div>
                                  )}
                                  {/* Y en qué paso está ESTE pago (por verificar, en garantía, listo para pagar…): la lista es de pagos. */}
                                  <div className="text-[11px] text-gray-500 dark:text-gray-400" data-testid="paso-de-este-pago">Este pago: {rotuloDelEstadoDeUnPago(payment.status).rotulo}</div>
                                </>
                              ) : (
                                // Un pago que no es de un trabajo (membresía…): dice en qué paso está, no «Pendiente» a secas.
                                <span
                                  data-testid="situacion-del-pago"
                                  className={`inline-block px-2 py-0.5 text-xs font-semibold rounded-full ${TONOS[rotuloDelEstadoDeUnPago(payment.status).tono]}`}
                                >
                                  {rotuloDelEstadoDeUnPago(payment.status).rotulo}
                                </span>
                              )}
                              {/* Confirmaciones de trabajo */}
                              <div className="flex items-center gap-1 text-xs mt-1">
                                {clientConfirmed ? (
                                  <CheckCircle className="h-3 w-3 text-green-500" />
                                ) : (
                                  <XCircle className="h-3 w-3 text-gray-400" />
                                )}
                                <span className="text-gray-600 dark:text-gray-400">Cliente</span>
                                {doerConfirmed ? (
                                  <CheckCircle className="h-3 w-3 text-green-500 ml-2" />
                                ) : (
                                  <XCircle className="h-3 w-3 text-gray-400 ml-2" />
                                )}
                                <span className="text-gray-600 dark:text-gray-400">Trabajador</span>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <div className="text-sm text-gray-900 dark:text-white">
                              {new Date(payment.createdAt).toLocaleDateString("es-AR")}
                            </div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">
                              {new Date(payment.createdAt).toLocaleTimeString("es-AR", { hour: '2-digit', minute: '2-digit' })}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            {(payment.proofs && payment.proofs.length > 0) || (payment.adminProofs && payment.adminProofs.length > 0) ? (
                              <div className="flex flex-col items-start gap-1">
                                <button
                                  onClick={() => {
                                    // El recibo del cliente primero; si no subió ninguno, el comprobante que cargó la administración al verificar.
                                    const recibo = payment.proofs?.[0] ?? payment.adminProofs?.[0];
                                    openProofViewer(
                                      recibo.fileUrl,
                                      `Comprobante · ${recibo.clientName || payment.payer?.name || ''}`,
                                      recibo.clientId || payment.payer?.id,
                                      recibo.clientName || payment.payer?.name,
                                      payment.id,
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 text-sm text-sky-600 hover:text-sky-700 dark:text-sky-400"
                                >
                                  <Receipt className="h-4 w-4" />
                                  Ver
                                  {(!payment.proofs || payment.proofs.length === 0) && <span className="text-xs text-gray-500 dark:text-gray-400">(de administración)</span>}
                                </button>
                                {payment.comprobanteDuplicado && (
                                  <span
                                    className="inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 dark:border-red-700 dark:bg-red-900/20 dark:text-red-300"
                                    title={`El número de operación «${payment.comprobanteDuplicado.referencia}» también figura en ${payment.comprobanteDuplicado.otrosPagos.length === 1 ? 'otro pago' : `${payment.comprobanteDuplicado.otrosPagos.length} pagos más`}: ${payment.comprobanteDuplicado.otrosPagos.slice(0, 3).map((o: { paymentId: string; estado: string | null }) => `${o.paymentId.slice(0, 8)}${o.estado ? ` (${o.estado})` : ''}`).join(', ')}`}
                                  >
                                    ⚠️ Comprobante duplicado
                                  </span>
                                )}
                              </div>
                            ) : payment.pagadoConSaldo ? (
                              <SaldoDelPagoTarjeta saldo={payment.saldoDelPago} />
                            ) : payment.isMercadoPago ? (
                              <span className="text-xs text-blue-500 dark:text-blue-400">
                                MercadoPago
                              </span>
                            ) : (
                              <span className="text-xs text-gray-400">Sin comprobante</span>
                            )}
                          </td>
                          {appSubFilter === "rejected" && (
                            <td className="px-4 py-4">
                              {payment.adminNotes ? (
                                <div className="max-w-xs">
                                  <div className="text-sm text-red-600 dark:text-red-400">
                                    {/* Extraer razón de rechazo de adminNotes */}
                                    {payment.adminNotes.includes('[Rechazado]')
                                      ? payment.adminNotes.replace('[Rechazado] ', '').split('\n')[0]
                                      : payment.adminNotes}
                                  </div>
                                  {/* Mostrar si hay adjunto */}
                                  {payment.adminNotes.includes('Adjunto:') && (
                                    <a
                                      href={(() => { const adjunto = payment.adminNotes.match(/Adjunto: (\S+)/)?.[1]; return adjunto ? getImageUrl(adjunto) : '#'; })()}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-xs text-sky-600 hover:text-sky-700 dark:text-sky-400 mt-1"
                                    >
                                      <FileImage className="h-3 w-3" />
                                      Ver evidencia
                                    </a>
                                  )}
                                </div>
                              ) : (
                                <span className="text-xs text-gray-400">Sin motivo registrado</span>
                              )}
                            </td>
                          )}
                          <td className="px-4 py-4">
                            <div className="flex flex-wrap items-center gap-1.5 max-w-[9.5rem]">
                              {/* Ir al trabajo y al contrato de este pago (el de una publicación solo tiene trabajo; una cotización pagada sin vincular, trabajo y contrato «sin vincular»). */}
                              {payment.enlaces?.trabajo?.id && (
                                <Link
                                  to={`/jobs/${payment.enlaces.trabajo.id}`}
                                  className="p-1.5 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded"
                                  title={`Ver el trabajo${payment.enlaces.trabajo.title ? `: ${payment.enlaces.trabajo.title}` : ''}`}
                                  aria-label="Ver el trabajo"
                                >
                                  <Briefcase className="h-4 w-4" />
                                </Link>
                              )}
                              {payment.enlaces?.contrato?.id && (
                                <>
                                  <Link
                                    to={`/contracts/${payment.enlaces.contrato.id}`}
                                    className="p-1.5 text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/20 rounded"
                                    title="Ver el contrato"
                                    aria-label="Ver el contrato"
                                  >
                                    <Eye className="h-4 w-4" />
                                  </Link>
                                  <Link
                                    to={`/admin/contracts?search=${payment.enlaces.contrato.id}`}
                                    className={`p-1.5 rounded ${payment.enlaces.contrato.sinVincular ? 'text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'}`}
                                    title={payment.enlaces.contrato.sinVincular ? 'Este pago no está vinculado al contrato: abrilo en Gestión de contratos para vincularlo' : 'Abrir en Gestión de contratos'}
                                    aria-label={payment.enlaces.contrato.sinVincular ? 'Pago sin vincular: abrir en Gestión de contratos' : 'Abrir en Gestión de contratos'}
                                  >
                                    <FileText className="h-4 w-4" />
                                  </Link>
                                </>
                              )}
                              {/* Timeline / proceso del pago */}
                              <button
                                onClick={() => setTimelinePayment(payment)}
                                className="p-1.5 text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/20 rounded"
                                title="Ver proceso / timeline"
                              >
                                <History className="h-4 w-4" />
                              </button>
                              {/* Subir un comprobante a este pago (sin aprobarlo): queda a la vista junto al del cliente. */}
                              <button
                                onClick={() => abrirSubirComprobante(payment)}
                                className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 rounded"
                                title="Subir un comprobante a este pago"
                                aria-label="Subir un comprobante a este pago"
                                data-testid="subir-comprobante"
                              >
                                <Upload className="h-4 w-4" />
                              </button>
                              {/* Show approve/reject buttons for pending payments */}
                              {/* En cualquier vista (no solo «Pendientes»): un pago que se puede aprobar (pendiente, en proceso o en verificación) siempre muestra sus botones. */}
                              {(appSubFilter === "pending" || ["pending", "processing", "pending_verification"].includes(String(payment.status))) && (
                                <>
                                  <button
                                    onClick={() => handleApproveVerificationPayment(payment.id, payment)}
                                    disabled={approvingPaymentId === payment.id}
                                    className="p-1.5 text-green-600 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/20 rounded disabled:opacity-50"
                                    title="Verificar comprobante"
                                  >
                                    {approvingPaymentId === payment.id ? (
                                      <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                      <CheckCircle className="h-4 w-4" />
                                    )}
                                  </button>
                                  <button
                                    onClick={() => handleRejectVerificationPayment(payment.id, payment)}
                                    disabled={rejectingPaymentId === payment.id}
                                    className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded disabled:opacity-50"
                                    title="Rechazar pago"
                                  >
                                    {rejectingPaymentId === payment.id ? (
                                      <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                      <XCircle className="h-4 w-4" />
                                    )}
                                  </button>
                                </>
                              )}
                              {/* El pago ya está cobrado y lo que espera es la PUBLICACIÓN: se aprueba o rechaza desde acá. */}
                              {!puedeModerar && payment.situacion?.estadoFinal?.clave === 'esperando_aprobacion' && (
                                <span className="text-xs text-slate-500 dark:text-slate-400" data-testid="sin-permiso-para-moderar">{SIN_PERMISO_PARA_MODERAR}</span>
                              )}
                              {puedeModerar && payment.situacion?.estadoFinal?.clave === 'esperando_aprobacion' && (payment.situacion.trabajoId || payment.enlaces?.trabajo?.id) && (
                                <>
                                  <button
                                    onClick={() => resolverPublicacion(String(payment.situacion.trabajoId || payment.enlaces.trabajo.id), payment.enlaces?.trabajo?.title || payment.displayInfo?.title || 'esta publicación', true)}
                                    disabled={publicacionEnCurso === String(payment.situacion.trabajoId || payment.enlaces?.trabajo?.id)}
                                    className="px-2.5 py-1.5 text-xs font-semibold bg-green-600 hover:bg-green-700 text-white rounded-lg disabled:opacity-50 flex items-center gap-1"
                                    title="Aprobar la publicación: queda visible para que se postulen"
                                    data-testid="aprobar-publicacion"
                                  >
                                    <CheckCircle className="h-4 w-4" />
                                    Aprobar publicación
                                  </button>
                                  <button
                                    onClick={() => resolverPublicacion(String(payment.situacion.trabajoId || payment.enlaces.trabajo.id), payment.enlaces?.trabajo?.title || payment.displayInfo?.title || 'esta publicación', false)}
                                    disabled={publicacionEnCurso === String(payment.situacion.trabajoId || payment.enlaces?.trabajo?.id)}
                                    className="px-2.5 py-1.5 text-xs font-semibold border border-red-300 dark:border-red-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg disabled:opacity-50 flex items-center gap-1"
                                    title="Rechazar la publicación (pide un motivo)"
                                    data-testid="rechazar-publicacion"
                                  >
                                    <XCircle className="h-4 w-4" />
                                    Rechazar publicación
                                  </button>
                                </>
                              )}
                              {/* Show verify escrow button for verified payments */}
                              {String(payment.status) === "verified" && (
                                <button
                                  onClick={() => handleVerifyEscrow(payment.id)}
                                  disabled={approvingPaymentId === payment.id}
                                  className="px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-50 flex items-center gap-1"
                                  title={payment.paymentType === 'budget_increase' && !payment.contractId ? 'Completar el aumento del presupuesto (no lleva garantía)' : 'Pasar el pago a la garantía'}
                                  data-testid="verificar-escrow"
                                >
                                  {approvingPaymentId === payment.id ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : (
                                    <>
                                      <DollarSign className="h-4 w-4" />
                                      {payment.paymentType === 'budget_increase' && !payment.contractId ? 'Completar' : 'Pasar a garantía'}
                                    </>
                                  )}
                                </button>
                              )}
                              {/* La plata queda en garantía hasta que el trabajo termina: el botón aparece con el contrato completado. */}
                              {String(payment.status) === "held_escrow" && String((payment as any).contract?.status) !== "completed" && (
                                <span className="text-xs text-gray-500 dark:text-gray-400" data-testid="garantia-hasta-terminar">
                                  En garantía hasta que el trabajo termine
                                </span>
                              )}
                              {/* Una cotización pagada que avanzó sin contrato: crea su contrato y deja el pago en su garantía. */}
                              {!payment.contractId && (payment as any).metadata?.tipo === "aceptacion_cotizacion" && ["held_escrow", "confirmed_for_payout"].includes(String(payment.status)) && (
                                <button
                                  onClick={() => handleConcretarCotizacion(payment.id)}
                                  disabled={approvingPaymentId === payment.id}
                                  className="px-3 py-1.5 text-sm bg-amber-600 hover:bg-amber-700 text-white rounded-lg disabled:opacity-50"
                                  title="La cotización se pagó pero no tiene contrato: lo crea y deja el pago en su garantía"
                                  data-testid="crear-contrato-de-la-cotizacion"
                                >
                                  Crear el contrato
                                </button>
                              )}
                              {/* Devolver dinero. Aparece en cualquier pago que
                                  ya se cobró y no está cerrado: una devolución
                                  puede hacer falta en cualquier momento del
                                  ciclo, no sólo al final. */}
                              {payment.mercadopagoPaymentId &&
                                payment.status !== 'refunded' &&
                                payment.status !== 'pending' && (
                                  <button
                                    onClick={() => setPagoADevolver(payment)}
                                    className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg flex items-center gap-1"
                                    title="Devolver dinero al cliente"
                                  >
                                    <Undo2 className="h-4 w-4" />
                                    Devolver
                                  </button>
                                )}
                              {/* Reembolsar un pago por TRANSFERENCIA: al saldo del cliente o a su banco (con el comprobante). El servidor decide si se puede
                                  (publicación o contrato en marcha, ya devuelto, pago propio) y lo explica. */}
                              {!payment.mercadopagoPaymentId &&
                                payment.paymentMethod === 'Transferencia Bancaria' &&
                                ['completed', 'approved', 'verified', 'held_escrow', 'confirmed_for_payout'].includes(payment.status) && (
                                  <button
                                    onClick={() => setPagoAReembolsar(payment)}
                                    className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg flex items-center gap-1"
                                    title="Devolver el dinero al cliente: a su saldo o a su banco"
                                  >
                                    <Undo2 className="h-4 w-4" />
                                    Reembolsar
                                  </button>
                                )}
                              {/* Show cancel reject button for rejected payments */}
                              {appSubFilter === "rejected" && (
                                <button
                                  onClick={() => handleCancelReject(payment.id)}
                                  disabled={approvingPaymentId === payment.id}
                                  className="px-3 py-1.5 text-sm bg-amber-600 hover:bg-amber-700 text-white rounded-lg disabled:opacity-50 flex items-center gap-1"
                                  title="Cancelar rechazo y volver a pendiente de verificación"
                                >
                                  {approvingPaymentId === payment.id ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : (
                                    <>
                                      <RotateCcw className="h-4 w-4" />
                                      Cancelar Rechazo
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {/* «Devueltos»: cada devolución con su regla (a tiempo o no, comisión descontada o no), el monto, el medio y el comprobante. */}
                        {appSubFilter === "devueltos" && Array.isArray(payment.devoluciones) && payment.devoluciones.length > 0 && (
                          <tr className="bg-sky-50/50 dark:bg-sky-900/10">
                            <td colSpan={10} className="px-4 pb-3 pt-1">
                              <DevolucionesDelPago devoluciones={payment.devoluciones} />
                            </td>
                          </tr>
                        )}
                        {/* Los intentos de pago anteriores de esta operación (se tocó «Pagar» y no se completó): van debajo del pago, del más nuevo al más viejo, solo como rastro. */}
                        {Array.isArray(payment.intentos) && payment.intentos.length > 0 && (
                          <tr className="bg-gray-50/70 dark:bg-gray-900/30" data-testid="intentos-de-pago">
                            <td colSpan={appSubFilter === "rejected" ? 11 : 10} className="px-4 pb-3 pt-1">
                              <IntentosAnteriores intentos={payment.intentos} renderId={(idDelIntento) => <IdBadge id={idDelIntento} />} />
                            </td>
                          </tr>
                        )}
                        </React.Fragment>
                      );})
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {appSubFilter === "pending" && (
            <IntentosSinPagar
              pagos={sinPagar}
              onAbrir={(idDelPago) => {
                setSearchQuery(idDelPago);
                setAppSubFilter("all");
              }}
            />
          )}
        </>
      )}

      {/* Spec 009, T10: lo que se les pagó a mano a los trabajadores antes de 009. Historial de solo lectura: los cobros nuevos van al saldo y salen por «Retiros». */}
      {activeTab === "workers" && (
        <>
          {/* Filters for Completed */}
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Período
                </label>
                <select
                  value={completedPeriod}
                  onChange={(e) => setCompletedPeriod(e.target.value)}
                  className="w-full px-4 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 text-gray-900 dark:text-white"
                >
                  <option value="daily">Hoy</option>
                  <option value="weekly">Esta Semana</option>
                  <option value="monthly">Este Mes</option>
                  <option value="all">Todo el historial</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Orden
                </label>
                <select
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as "asc" | "desc")}
                  className="w-full px-4 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 text-gray-900 dark:text-white"
                >
                  <option value="desc">Más reciente</option>
                  <option value="asc">Más antiguo</option>
                </select>
              </div>
            </div>
          </div>

          {/* Completed Summary Stats */}
          {completedSummary && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-green-100 dark:bg-green-900/30 rounded-lg">
                    <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400" />
                  </div>
                  <div>
                    <div className="text-sm text-gray-600 dark:text-gray-400">Pagos Realizados</div>
                    <div className="text-2xl font-bold text-gray-900 dark:text-white">
                      {completedSummary.totalPayments}
                    </div>
                  </div>
                </div>
              </div>
              <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
                    <DollarSign className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                  </div>
                  <div>
                    <div className="text-sm text-gray-600 dark:text-gray-400">Total Bruto</div>
                    <div className="text-2xl font-bold text-gray-900 dark:text-white">
                      ${completedSummary.totalGrossAmount.toLocaleString('es-AR')}
                    </div>
                  </div>
                </div>
              </div>
              <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-purple-100 dark:bg-purple-900/30 rounded-lg">
                    <CreditCard className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                  </div>
                  <div>
                    <div className="text-sm text-gray-600 dark:text-gray-400">Comisiones</div>
                    <div className="text-2xl font-bold text-gray-900 dark:text-white">
                      ${completedSummary.totalCommission.toLocaleString('es-AR')}
                    </div>
                  </div>
                </div>
              </div>
              <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-emerald-100 dark:bg-emerald-900/30 rounded-lg">
                    <Banknote className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <div>
                    <div className="text-sm text-gray-600 dark:text-gray-400">Total Pagado</div>
                    <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                      ${completedSummary.totalNetPaid.toLocaleString('es-AR')}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Completed Payments Table */}
          {completedLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-12 w-12 animate-spin text-sky-500" />
            </div>
          ) : (
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-gray-700">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        #
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Trabajo
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Trabajador
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Banco / CBU
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Monto
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Procesado por
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Fecha Pago
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Comprobante
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                    {completedPayments.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                          No hay pagos completados en este período
                        </td>
                      </tr>
                    ) : (
                      completedPayments.filter(matchesQuery).map((payment) => (
                        <tr key={payment.contractId} className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                          <td className="px-4 py-4 text-sm font-medium text-gray-900 dark:text-white">
                            {payment.rowNumber}
                          </td>
                          <td className="px-4 py-4">
                            <div className="text-sm font-medium text-gray-900 dark:text-white">
                              {payment.jobTitle}
                            </div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">
                              {payment.clientName}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <div className="text-sm text-gray-900 dark:text-white">
                              {payment.workerName}
                            </div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">
                              {payment.workerEmail}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <div className="text-xs text-gray-900 dark:text-white">
                              {payment.bankName}
                            </div>
                            <div className="text-xs text-gray-500 dark:text-gray-400 font-mono">
                              {payment.cbu !== 'N/A' ? `…${payment.cbu.slice(-4)}` : 'N/A'}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <div className="text-sm font-medium text-green-600 dark:text-green-400">
                              ${payment.netAmount.toLocaleString('es-AR')}
                            </div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">
                              Com: ${payment.commission.toLocaleString('es-AR')}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <div className="text-sm text-gray-900 dark:text-white">
                              {payment.processedBy}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <div className="text-sm text-gray-900 dark:text-white">
                              {payment.processedAt ? new Date(payment.processedAt).toLocaleDateString("es-AR") : '-'}
                            </div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">
                              {payment.processedAt ? new Date(payment.processedAt).toLocaleTimeString("es-AR", { hour: '2-digit', minute: '2-digit' }) : ''}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            {payment.paymentProofUrl ? (
                              <a
                                href={getImageUrl(payment.paymentProofUrl)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-sm text-sky-600 hover:text-sky-700 dark:text-sky-400"
                              >
                                <ExternalLink className="h-4 w-4" />
                                Ver
                              </a>
                            ) : (
                              <span className="text-xs text-gray-400">Sin comprobante</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Devoluciones (refunds) */}
      {activeTab === "refunds" && (
        <div className="space-y-3">
          {/* Lo que pidieron los clientes sobre pagos por transferencia: se aprueba o se rechaza acá. */}
          <PedidosDeReembolso onContar={setPedidosDeReembolsoPendientes} />

          <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/20 p-3 text-emerald-800 dark:text-emerald-200">
            <p className="font-semibold text-sm mb-1">Mecánica de devolución</p>
            <p className="text-xs leading-relaxed">
              Las devoluciones se acreditan como <strong>saldo</strong> en el balance del usuario (no vuelven a la tarjeta).
              Origen típico: <strong>cancelación de una publicación</strong>. Reglas: aún no aprobada → precio + comisión;
              una vez aprobada, la comisión no se devuelve; con menos de 2h y trabajador asignado → mitad al dueño y mitad
              al trabajador; sin trabajador → precio total. El usuario puede <strong>retirar</strong> ese saldo (aparece en Retiros).
            </p>
          </div>

          <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-x-auto">
            {refundsLoading ? (
              <div className="p-8 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-emerald-500" /></div>
            ) : refunds.filter(matchesQuery).length === 0 ? (
              <div className="p-8 text-center text-gray-500 dark:text-gray-400 text-sm">No hay devoluciones.</div>
            ) : (
              <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700 text-sm">
                <thead className="bg-gray-50 dark:bg-gray-900">
                  <tr>
                    {['Fecha', 'Usuario', 'Monto', 'Motivo', 'Estado', 'Conexiones'].map((h) => (
                      <th key={h} className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                  {refunds.filter(matchesQuery).map((r) => {
                    const reasonLabels: Record<string, string> = {
                      job_cancelled_pending_approval: 'Cancelación (antes de aprobar)',
                      job_cancelled_late: 'Cancelación tardía (<2h)',
                      job_cancelled_late_no_worker: 'Cancelación <2h sin trabajador',
                      job_cancelled: 'Cancelación',
                    };
                    return (
                      <tr key={r.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                        <td className="px-4 py-3 whitespace-nowrap text-gray-600 dark:text-gray-300">{new Date(r.createdAt).toLocaleString('es-AR')}</td>
                        <td className="px-4 py-3">
                          <div className="text-gray-900 dark:text-white">{r.user?.name || '—'}</div>
                          <div className="text-xs text-gray-500 dark:text-gray-400">{r.user?.email || ''}</div>
                          <IdBadge id={r.id} />
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap font-semibold text-emerald-600 dark:text-emerald-400">+${Number(r.amount).toLocaleString('es-AR')} ARS</td>
                        <td className="px-4 py-3 max-w-xs">
                          <div className="text-gray-700 dark:text-gray-300 truncate" title={r.description || ''}>
                            {r.description || reasonLabels[r.reason] || r.reason || 'Devolución'}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded-full text-xs bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 cursor-help" title="Devolución acreditada al saldo del usuario. Queda disponible para retirar.">
                            Acreditada al saldo
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-2 text-xs">
                            {r.jobId && (
                              <Link to={`/jobs/${r.jobId}`} className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline">
                                <ExternalLink className="h-3 w-3" /> Publicación
                              </Link>
                            )}
                            {r.user && (
                              <Link to={`/admin/financial-transactions?search=${encodeURIComponent(r.user.email || r.user.name || '')}`} className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline">
                                <ExternalLink className="h-3 w-3" /> Transacciones
                              </Link>
                            )}
                            {r.user && (
                              <Link to={`/admin/withdrawals?search=${encodeURIComponent(r.user.email || r.user.name || '')}`} className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 hover:underline">
                                <ExternalLink className="h-3 w-3" /> Retiros
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Payment process timeline */}
      {timelinePayment && (
        <PaymentProcessTimeline
          payment={verificationPayments.find((p: any) => p.id === timelinePayment.id) ?? timelinePayment}
          busy={approvingPaymentId === timelinePayment.id}
          onVerify={(p) => { setTimelinePayment(null); handleApproveVerificationPayment(p.id, p); }}
          onEscrow={(id) => { setTimelinePayment(null); handleVerifyEscrow(id); }}
          onReject={(p) => { setTimelinePayment(null); handleRejectVerificationPayment(p.id, p); }}
          onViewProof={(p, c) => { setTimelinePayment(null); openProofViewer((c ?? p.proofs?.[0] ?? p.adminProofs?.[0])?.fileUrl || '',`Comprobante · ${p.payer?.name || ''}`, p.payer?.id, p.payer?.name, p.id); }}
          onClose={() => setTimelinePayment(null)}
        />
      )}

      {/* Reject Payment Modal */}
      {/* Approve Payment Modal - Mandatory proof upload */}
      {approveModalPaymentId && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-lg max-w-lg w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6">
              <div className="flex justify-between items-start mb-4">
                <div>
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                    <CheckCircle className="h-5 w-5 text-green-500" />
                    Verificación Comprobante de pago
                  </h2>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                    Confirmá que el pago fue efectivamente recibido en la cuenta. Los datos se
                    autocompletan con lo que envió el usuario — revisalos antes de aprobar.
                  </p>
                </div>
                <button
                  onClick={() => setApproveModalPaymentId(null)}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                >
                  <X className="h-6 w-6" />
                </button>
              </div>

              <div className="space-y-4">
                {cambioEnLaAprobacion && <CambioDeMonto cambio={cambioEnLaAprobacion} />}
                {/* Comprobante */}
                {hayComprobanteDelCliente && (
                  <p data-testid="se-verifica-el-del-cliente" className="rounded-lg border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-900/20 p-3 text-sm text-sky-900 dark:text-sky-200">
                    El cliente ya subió su comprobante: al verificar queda aprobado ese. Adjuntar otro archivo acá es opcional (por ejemplo, la captura de tu banco).
                  </p>
                )}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    <Upload className="inline h-4 w-4 mr-1" />
                    Comprobante de pago <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={(e) => setApproveFile(e.target.files?.[0] || null)}
                    className="block w-full text-sm text-gray-500 dark:text-gray-400
                      file:mr-4 file:py-2 file:px-4
                      file:rounded-lg file:border-0
                      file:text-sm file:font-medium
                      file:bg-green-100 file:text-green-700
                      dark:file:bg-green-900/30 dark:file:text-green-300
                      hover:file:bg-green-200 dark:hover:file:bg-green-900/50"
                  />
                  {approveFile && (
                    <p className="text-xs text-green-600 dark:text-green-400 mt-1">
                      ✓ {approveFile.name}
                    </p>
                  )}
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                    Formatos: JPG, PNG, PDF. Máx 10MB.
                  </p>
                </div>

                {/* Referencia */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Número de referencia / ID de transacción <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={approveReference}
                    onChange={(e) => setApproveReference(e.target.value)}
                    placeholder="Ej: TRX-123456789"
                    className={`w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:border-transparent ${
                      refCheck?.duplicate ? 'border-red-500 focus:ring-red-500' : 'border-gray-300 dark:border-gray-600 focus:ring-green-500'
                    }`}
                  />
                  {refCheck?.duplicate && (
                    <div className="mt-2 rounded-lg border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-900/20 p-2 text-xs text-red-700 dark:text-red-300">
                      <p className="font-semibold">⚠️ Este N° de operación ya fue usado en otro pago.</p>
                      <ul className="mt-1 space-y-0.5">
                        {refCheck.matches.slice(0, 3).map((m) => (
                          <li key={m.proofId}>
                            {m.payerName || 'Usuario'} · ${Number(m.amount || 0).toLocaleString('es-AR')} · {new Date(m.uploadedAt).toLocaleDateString('es-AR')} ({m.status})
                          </li>
                        ))}
                      </ul>
                      <p className="mt-1 italic">Verificá que no se esté reutilizando un mismo comprobante para dos trabajos distintos. Si es correcto, podés aprobarlo igual: queda marcado como «Comprobante duplicado» para que se vea después.</p>
                    </div>
                  )}
                </div>

                {/* Monto y Banco */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Monto recibido (ARS) <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="number"
                      value={approveAmount}
                      onChange={(e) => setApproveAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-green-500 focus:border-transparent"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Fecha de transferencia <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="date"
                      value={approveDate}
                      onChange={(e) => setApproveDate(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-green-500 focus:border-transparent"
                    />
                  </div>
                </div>

                {/* Banco origen */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Banco de origen (opcional)
                  </label>
                  <input
                    type="text"
                    value={approveSenderBank}
                    onChange={(e) => setApproveSenderBank(e.target.value)}
                    placeholder="Ej: Banco Galicia, Mercado Pago..."
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-green-500 focus:border-transparent"
                  />
                </div>

                {/* Notas */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Notas de comprobante de pago (opcional)
                  </label>
                  <textarea
                    value={approveNotes}
                    onChange={(e) => setApproveNotes(e.target.value)}
                    placeholder="Ej: el usuario adjuntó una imagen que no corresponde a una transferencia recibida; se solicitó reenvío del comprobante..."
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-green-500 focus:border-transparent"
                    rows={2}
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 mt-6 pt-4 border-t border-gray-200 dark:border-gray-700">
                <button
                  onClick={() => setApproveModalPaymentId(null)}
                  disabled={approveUploading}
                  className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleConfirmApprove}
                  disabled={approveUploading || (!approveFile && !hayComprobanteDelCliente) || !approveReference.trim() || !approveAmount.trim() || !approveDate.trim()}
                  className="px-4 py-2 text-white bg-green-600 hover:bg-green-700 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  {approveUploading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Verificando...
                    </>
                  ) : (
                    <>
                      <CheckCircle className="h-4 w-4" />
                      Verificar Comprobante
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {rejectModalPaymentId && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-lg max-w-lg w-full">
            <div className="p-6">
              <div className="flex justify-between items-start mb-4">
                <div>
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                    <Ban className="h-5 w-5 text-red-500" />
                    Rechazar Pago
                  </h2>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                    Ingresa el motivo del rechazo
                  </p>
                </div>
                <button
                  onClick={() => {
                    setRejectModalPaymentId(null);
                    setRejectReason("");
                    setRejectFile(null);
                  }}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                >
                  <X className="h-6 w-6" />
                </button>
              </div>

              <div className="space-y-4">
                {/* Razón del rechazo */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    <MessageSquare className="inline h-4 w-4 mr-1" />
                    Motivo del rechazo *
                  </label>
                  <textarea
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Ej: El comprobante no corresponde al monto indicado..."
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-red-500 focus:border-transparent"
                    rows={4}
                  />
                </div>

                {/* Rechazar + mensaje en un paso */}
                {rejectPayer?.id && (
                  <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rejectSendMessage}
                      onChange={(e) => setRejectSendMessage(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      Enviar un mensaje a <strong>{rejectPayer.name || 'el usuario'}</strong> con el motivo del rechazo (pidiendo que reenvíe el comprobante).
                    </span>
                  </label>
                )}

                {/* Adjuntar archivo */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    <FileImage className="inline h-4 w-4 mr-1" />
                    Adjuntar evidencia (opcional)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      onChange={(e) => setRejectFile(e.target.files?.[0] || null)}
                      className="block w-full text-sm text-gray-500 dark:text-gray-400
                        file:mr-4 file:py-2 file:px-4
                        file:rounded-lg file:border-0
                        file:text-sm file:font-medium
                        file:bg-gray-100 file:text-gray-700
                        dark:file:bg-gray-700 dark:file:text-gray-300
                        hover:file:bg-gray-200 dark:hover:file:bg-gray-600"
                    />
                  </div>
                  {rejectFile && (
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                      Archivo seleccionado: {rejectFile.name}
                    </p>
                  )}
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                    Formatos: JPG, PNG, PDF. Máx 10MB.
                  </p>
                </div>
              </div>

              {/* Botones */}
              <div className="flex justify-end gap-3 mt-6 pt-4 border-t border-gray-200 dark:border-gray-700">
                <button
                  onClick={() => {
                    setRejectModalPaymentId(null);
                    setRejectReason("");
                    setRejectFile(null);
                  }}
                  className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg"
                  disabled={rejectUploading}
                >
                  Cancelar
                </button>
                <button
                  onClick={handleConfirmReject}
                  disabled={rejectUploading || !rejectReason.trim()}
                  className="px-4 py-2 text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  {rejectUploading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Rechazando...
                    </>
                  ) : (
                    <>
                      <Ban className="h-4 w-4" />
                      Confirmar Rechazo
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Subir un comprobante a un pago */}
      {subirComprobanteA && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => !comprobanteSubiendo && setSubirComprobanteA(null)} data-testid="modal-subir-comprobante">
          <div role="dialog" aria-modal="true" aria-label="Subir un comprobante" className="w-full max-w-md rounded-xl bg-white p-5 shadow-2xl dark:bg-gray-800" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <h3 className="font-semibold text-gray-900 dark:text-white">Subir un comprobante</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Pago {String(subirComprobanteA.id).slice(-8).toUpperCase()} · {subirComprobanteA.payer?.name || "—"} · ${Number(subirComprobanteA.amount || 0).toLocaleString("es-AR", { minimumFractionDigits: 2 })}
                </p>
              </div>
              <button onClick={() => setSubirComprobanteA(null)} disabled={comprobanteSubiendo} aria-label="Cerrar" className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
                <XCircle className="h-5 w-5" />
              </button>
            </div>
            <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300" htmlFor="comprobante-archivo">Archivo (imagen o PDF)</label>
            <input
              id="comprobante-archivo"
              type="file"
              accept="image/*,.pdf"
              onChange={(e) => setComprobanteArchivo(e.target.files?.[0] ?? null)}
              className="mb-3 block w-full text-sm text-gray-700 file:mr-3 file:rounded-lg file:border-0 file:bg-sky-600 file:px-3 file:py-1.5 file:text-white dark:text-gray-200"
            />
            <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300" htmlFor="comprobante-referencia">N° de operación (opcional)</label>
            <input
              id="comprobante-referencia"
              type="text"
              value={comprobanteReferencia}
              onChange={(e) => setComprobanteReferencia(e.target.value)}
              className="mb-3 w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
            />
            <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300" htmlFor="comprobante-nota">Nota (opcional)</label>
            <textarea
              id="comprobante-nota"
              value={comprobanteNota}
              onChange={(e) => setComprobanteNota(e.target.value)}
              rows={2}
              className="mb-3 w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
            />
            <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">Subir un comprobante no aprueba ni rechaza el pago: queda guardado junto al del cliente.</p>
            {comprobanteMensaje && (
              <p role="status" className={`mb-3 text-sm ${comprobanteMensaje.ok ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400"}`} data-testid="mensaje-comprobante">{comprobanteMensaje.texto}</p>
            )}
            <div className="flex justify-end gap-2">
              <button onClick={() => setSubirComprobanteA(null)} disabled={comprobanteSubiendo} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700">
                {comprobanteMensaje?.ok ? "Cerrar" : "Cancelar"}
              </button>
              <button
                onClick={subirComprobanteDeAdministracion}
                disabled={!comprobanteArchivo || comprobanteSubiendo || comprobanteMensaje?.ok === true}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
                data-testid="guardar-comprobante"
              >
                {comprobanteSubiendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                Guardar comprobante
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Proof viewer modal (in-page) */}
      {proofViewer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setProofViewer(null)}>
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-2xl max-h-[calc(100vh-2rem)] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700 shrink-0">
              <h3 className="font-semibold text-gray-900 dark:text-white truncate">{proofViewer.title}</h3>
              <button onClick={() => setProofViewer(null)} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 shrink-0 ml-2">
                <XCircle className="h-5 w-5" />
              </button>
            </div>
            <div className="p-4 flex-1 min-h-0 overflow-y-auto">
              {/* Comprobantes: del cliente + de verificación (admin), cada uno etiquetado */}
              {(proofReceipts.length > 0
                ? proofReceipts
                : [{ id: 'main', kind: 'client_receipt', fileUrl: proofViewer.url, fileType: proofViewer.url.toLowerCase().includes('.pdf') ? 'pdf' : 'img', caption: null }]
              ).map((r: any) => {
                const isPdf = r.fileType === 'pdf' || (r.fileUrl || '').toLowerCase().includes('.pdf');
                const url = getImageUrl(r.fileUrl);
                const label = r.kind === 'admin_verification' ? 'Comprobante de verificación (admin)' : 'Comprobante del cliente';
                const labelClass = r.kind === 'admin_verification'
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                  : 'bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300';
                return (
                  <div key={r.id} className="mb-4">
                    <div className="flex items-center justify-between mb-1">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded ${labelClass}`}>{label}</span>
                      <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1">Abrir en pestaña nueva <ExternalLink className="h-3 w-3" /></a>
                    </div>
                    {(r.bankReference || r.senderName || r.senderDocument || r.transferDate) && (
                      <dl className="mb-2 grid grid-cols-[auto,1fr] gap-x-3 gap-y-0.5 rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-900/40">
                        {r.bankReference && (<><dt className="text-slate-500 dark:text-slate-400">N° de operación</dt><dd className="font-medium text-slate-800 dark:text-slate-100 break-all">{r.bankReference}</dd></>)}
                        {r.senderName && (<><dt className="text-slate-500 dark:text-slate-400">Transfirió</dt><dd className="font-medium text-slate-800 dark:text-slate-100">{r.senderName}</dd></>)}
                        {r.senderDocument && (<><dt className="text-slate-500 dark:text-slate-400">Documento</dt><dd className="font-medium text-slate-800 dark:text-slate-100">{r.senderDocument}</dd></>)}
                        {r.senderBankName && (<><dt className="text-slate-500 dark:text-slate-400">Banco de origen</dt><dd className="font-medium text-slate-800 dark:text-slate-100">{r.senderBankName}</dd></>)}
                        {r.transferDate && (<><dt className="text-slate-500 dark:text-slate-400">Fecha</dt><dd className="font-medium text-slate-800 dark:text-slate-100">{String(r.transferDate).slice(0, 10).split('-').reverse().join('/')}</dd></>)}
                        {r.transferAmount != null && (<><dt className="text-slate-500 dark:text-slate-400">Monto declarado</dt><dd className="font-medium tabular-nums text-slate-800 dark:text-slate-100">${Number(r.transferAmount).toLocaleString('es-AR', { minimumFractionDigits: 2 })}</dd></>)}
                      </dl>
                    )}
                    {isPdf ? (
                      <a href={url} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 py-8 text-sky-600 dark:text-sky-400 hover:underline border border-gray-200 dark:border-gray-700 rounded-lg">
                        <FileText className="h-6 w-6" /> Abrir PDF del comprobante
                      </a>
                    ) : (
                      <ImagenProtegida src={url} alt={label} testid="comprobante-imagen" className="w-full rounded-lg object-contain max-h-[50vh] bg-gray-100 dark:bg-gray-900" />
                    )}
                    {r.caption && <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 whitespace-pre-line">{r.caption}</p>}
                  </div>
                );
              })}

              {proofViewer.paymentId && (
                <div className="mb-2">
                  <Link
                    to={`/admin/financial-transactions?search=${proofViewer.paymentId}`}
                    className="inline-flex items-center gap-1 text-xs text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Ver transacción
                  </Link>
                </div>
              )}

              {/* Notas de comprobante de pago */}
              {proofViewer.paymentId && (
                <div className="mt-4 border-t border-gray-200 dark:border-gray-700 pt-3">
                  <p className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-2">
                    Notas de comprobante de pago {proofNotes.length > 0 && `(${proofNotes.length})`}
                  </p>

                  {proofNotes.length > 0 ? (
                    <div className="space-y-2 mb-3">
                      {proofNotes.map((n) => {
                        const isPdf = n.fileType === 'pdf' || (n.fileUrl || '').toLowerCase().endsWith('.pdf');
                        return (
                          <div key={n.id} className="flex gap-3 p-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/40">
                            {n.fileUrl ? (
                              <a href={getImageUrl(n.fileUrl)} target="_blank" rel="noopener noreferrer" className="shrink-0">
                                {isPdf ? (
                                  <div className="w-14 h-14 flex items-center justify-center bg-red-100 dark:bg-red-900/30 rounded"><FileText className="h-6 w-6 text-red-500" /></div>
                                ) : (
                                  <ImagenProtegida src={getImageUrl(n.fileUrl)} alt="nota" className="w-14 h-14 object-cover rounded" />
                                )}
                              </a>
                            ) : (
                              <div className="w-14 h-14 flex items-center justify-center bg-gray-200 dark:bg-gray-700 rounded shrink-0"><FileText className="h-5 w-5 text-gray-400" /></div>
                            )}
                            <div className="min-w-0 flex-1">
                              {n.caption && <p className="text-xs text-gray-700 dark:text-gray-300 break-words">{n.caption}</p>}
                              <p className="text-[11px] text-gray-400 mt-0.5">
                                #{n.sequence ?? '?'} · {n.uploadedBy?.name || (n.uploadedByRole === 'admin' ? 'Admin' : 'Usuario')} · {new Date(n.uploadedAt).toLocaleString('es-AR')}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-gray-400 dark:text-gray-500 italic mb-3">Sin notas todavía.</p>
                  )}

                  <input
                    type="text"
                    value={noteCaption}
                    onChange={(e) => setNoteCaption(e.target.value)}
                    placeholder="Pie de la nota (ej: el usuario mandó otra imagen que no es un comprobante)"
                    className="w-full text-sm px-3 py-2 mb-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={addProofNoteTextOnly}
                      disabled={noteUploading || !noteCaption.trim()}
                      className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {noteUploading ? 'Guardando…' : 'Guardar nota'}
                    </button>
                    <label className={`inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300 cursor-pointer hover:bg-sky-50 dark:hover:bg-sky-900/20 ${noteUploading ? 'opacity-50 pointer-events-none' : ''}`}>
                      <Upload className="h-3.5 w-3.5" /> Adjuntar archivo
                      <input type="file" accept="image/*,.pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) addProofNoteFromFile(f); e.currentTarget.value = ''; }} />
                    </label>
                  </div>
                  {noteMsg && (
                    <p className={`text-xs mt-1 ${noteMsg.includes('✓') ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>{noteMsg}</p>
                  )}

                  {chatAttachments.length > 0 && (
                    <div className="mt-3">
                      <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Adjuntos enviados en el chat — agregalos como nota:</p>
                      <div className="flex flex-wrap gap-2">
                        {chatAttachments.map((a, i) => (
                          <div key={i} className="w-16">
                            <a href={getImageUrl(a.url)} target="_blank" rel="noopener noreferrer">
                              {a.type === 'pdf' ? (
                                <div className="w-14 h-14 flex items-center justify-center bg-red-100 dark:bg-red-900/30 rounded"><FileText className="h-6 w-6 text-red-500" /></div>
                              ) : (
                                <img src={getImageUrl(a.url)} alt="adjunto" className="w-14 h-14 object-cover rounded border border-gray-200 dark:border-gray-700" />
                              )}
                            </a>
                            <button
                              onClick={() => addProofNoteFromUrl(a.url, a.fileName)}
                              disabled={noteUploading}
                              className="mt-1 w-14 text-[10px] px-1 py-0.5 rounded bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-50"
                            >
                              + nota
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            {proofViewer.userId && (
              <div className="p-4 border-t border-gray-200 dark:border-gray-700 shrink-0">
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">
                  Enviar mensaje a {proofViewer.userName || 'el cliente'} (ej: pedir otra foto del comprobante)
                </p>
                {/* Predefined quick replies */}
                <div className="flex flex-wrap gap-2 mb-2">
                  <button
                    type="button"
                    onClick={() => { setProofChatConCuadro(!!proofViewer.paymentId); setProofChatInput('Hola, no pudimos validar el comprobante que enviaste. ¿Podés volver a subir el comprobante de la transferencia? Asegurate de que se vean claramente el monto, la fecha y el número de operación. ¡Gracias!'); }}
                    className="text-xs px-2.5 py-1 rounded-full border border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-900/20 transition-colors"
                  >
                    📄 Pedir reenvío del comprobante
                  </button>
                  <button
                    type="button"
                    onClick={() => setProofChatInput('Hola, no detectamos la acreditación de tu pago en nuestra cuenta. Por favor verificá que la transferencia se haya realizado correctamente y que no haya sido rechazada o rebotada. Si ya la hiciste, esperá unos minutos y avisanos.')}
                    className="text-xs px-2.5 py-1 rounded-full border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors"
                  >
                    ⚠️ No detectamos tu pago
                  </button>
                </div>
                {proofViewer.paymentId && (
                  <label className="mb-2 flex items-start gap-2 text-xs text-gray-600 dark:text-gray-300">
                    <input type="checkbox" checked={proofChatConCuadro} onChange={(e) => setProofChatConCuadro(e.target.checked)} className="mt-0.5" data-testid="incluir-cuadro-de-comprobante" />
                    <span>Incluir en el mensaje un cuadro para que suba el comprobante desde el chat (va directo a este pago)</span>
                  </label>
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={proofChatInput}
                    onChange={(e) => setProofChatInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); sendProofMessage(); } }}
                    placeholder="Escribí un mensaje..."
                    className="flex-1 text-sm px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-1 focus:ring-sky-500"
                  />
                  <button
                    onClick={sendProofMessage}
                    disabled={proofChatSending || !proofChatConvId || !proofChatInput.trim()}
                    className="px-4 py-2 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium"
                  >
                    {proofChatSending ? '...' : 'Enviar'}
                  </button>
                </div>
                {!proofChatConvId && <p className="text-xs text-amber-500 mt-1">Iniciando conversación…</p>}
                {proofChatMsg && <p className="text-xs mt-1 text-gray-500 dark:text-gray-400">{proofChatMsg}</p>}
              </div>
            )}
          </div>
        </div>
      )}

      <RefundModal
        abierto={!!pagoADevolver}
        pago={
          pagoADevolver && {
            id: pagoADevolver.id,
            amount: pagoADevolver.amount,
            currency: pagoADevolver.currency,
            refundedAmount: pagoADevolver.refundedAmount,
            payerName: pagoADevolver.payer?.name || pagoADevolver.payerName,
            description: pagoADevolver.description,
          }
        }
        onCerrar={() => setPagoADevolver(null)}
        // Se recargan las dos listas: el pago cambió de estado y de monto
        // devuelto, y dejarlo con los datos viejos invita a devolver dos veces.
        onListo={() => {
          loadVerificationPayments();
        }}
      />

      <ReembolsoPorTransferenciaModal
        abierto={!!pagoAReembolsar}
        pago={
          pagoAReembolsar && {
            id: pagoAReembolsar.id,
            amount: Number(pagoAReembolsar.amount) || 0,
            refundedAmount: Number(pagoAReembolsar.refundedAmount) || 0,
            payerName: pagoAReembolsar.payer?.name || pagoAReembolsar.payerName,
            description: pagoAReembolsar.description,
          }
        }
        onCerrar={() => setPagoAReembolsar(null)}
        onListo={() => {
          loadVerificationPayments();
          loadRefunds();
        }}
      />
    </div>
  );
}
