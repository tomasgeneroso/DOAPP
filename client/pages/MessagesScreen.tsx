import { useEffect, useState, useRef } from "react";
import { aceptaCotizacion } from "../../shared/jobs/precioDelLugar";
import { getImageUrl } from '@/utils/imageUrl';
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useAlturaDisponible } from "../hooks/useAlturaDisponible";
import { useTranslation } from "react-i18next";
import { useAuth } from "../hooks/useAuth";
import { useSocket, useEventoEnVivo, useRecargaJuntada } from "../hooks/useSocket";
import { SkeletonConversationItem, SkeletonMessage } from "../components/ui/Skeleton";
import { SystemMessageCard } from "../components/chat/SystemMessageCard";
import SelectorDeEmojis from "../components/chat/SelectorDeEmojis";
import QuoteMessage from "../components/chat/QuoteMessage";
import {
  MessageCircle,
  User as UserIcon,
  Search,
  MoreVertical,
  Briefcase,
  Send,
  Smile,
  Paperclip,
  ArrowLeft,
  Phone,
  Video,
  PenSquare,
  X,
  MapPin,
  DollarSign,
  ExternalLink,
  Loader2,
  ClipboardList,
  Users,
  ChevronDown,
  ChevronUp,
  FileText,
} from "lucide-react";
import { mezclarMensajes } from "../utils/mensajesDelChat";
import { presentacionDelRemitente } from "../../shared/chat/remitente";
import { esPedidoDeComprobante } from "../../shared/chat/pedidoDeArchivo";
import PedidoDeComprobante from "../components/chat/PedidoDeComprobante";
import { PestanasDeChats, ExplicacionDeCerrados, AvisoDeChatCerrado, type ChatCerrado } from "../components/chat/ChatsCerrados";
import TextoConEnlaces from "../components/chat/TextoConEnlaces";
import InsigniaDelTrabajo from "../components/chat/InsigniaDelTrabajo";
import ProponerPrecioEnElChat from "../components/chat/ProponerPrecioEnElChat";
import TrabajosDeLaOtraPersona from "../components/chat/TrabajosDeLaOtraPersona";
import AvisosDelContratoEnElChat from "../components/chat/AvisosDelContratoEnElChat";
import SugerenciasDePresentacion from "../components/chat/SugerenciasDePresentacion";

interface Conversation {
  id?: string;
  participants: Array<{
    id?: string;
    name: string;
    avatar?: string;
  }>;
  lastMessage?: string;
  lastMessageAt?: string;
  jobId?: {
    id?: string;
    title: string;
  };
  job?: {
    title: string;
  };
  contractId?: string;
  cerrado?: ChatCerrado | null;
  contract?: {
    id: string;
    status: string;
    jobId?: string;
    job?: {
      title: string;
    };
  };
  type: string;
  unreadCount: Record<string, number>;
}

interface Message {
  id?: string;
  sender: {
    id?: string;
    name: string;
    avatar?: string;
  };
  message: string;
  type?: "text" | "image" | "file" | "system";
  metadata?: {
    jobId?: string;
    action?: string;
    [key: string]: any;
  };
  createdAt: string;
}

// Helper to get ID from object (supports both PostgreSQL and MongoDB format)
const getId = (obj: { id?: string } | null | undefined): string => {
  return obj?.id || '';
};

/** El trabajo de la conversación: la lista lo manda como texto (`jobId`), el contrato lo trae adentro y alguna respuesta vieja lo mandaba como objeto. */
const idDelTrabajoDeLaConversacion = (conv: Conversation | null): string | null => {
  if (!conv) return null;
  const crudo: unknown = conv.jobId;
  if (typeof crudo === 'string' && crudo) return crudo;
  if (crudo && typeof crudo === 'object' && (crudo as { id?: string }).id) return String((crudo as { id?: string }).id);
  return conv.contract?.jobId || null;
};

export default function MessagesScreen() {
  const { id: conversationIdParam } = useParams();
  const navigate = useNavigate();
  const { user, token } = useAuth();
  const { t } = useTranslation();
  // El chat ocupa lo que queda de la ventana, no `h-screen` debajo de la cabecera (informe UX 2026-12-05, hallazgo 9).
  const { ref: refDelChat, alto: altoDelChat } = useAlturaDisponible<HTMLDivElement>();
  const {
    joinConversation,
    leaveConversation,
    messages: socketMessages,
    isConnected,
    getTypingUsers,
    isUserOnline,
    markConversationAsRead,
  } = useSocket();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversation, setActiveConversation] = useState<Conversation | null>(null);
  const [newMessage, setNewMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [localMessages, setLocalMessages] = useState<Message[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [errorDeEnvio, setErrorDeEnvio] = useState("");
  // Paneles que se abren debajo de la cabecera de la conversación.
  const [mostrarPrecio, setMostrarPrecio] = useState(false);
  const [mostrarTrabajos, setMostrarTrabajos] = useState(false);
  // Una conversación que no está en la lista (todavía sin mensajes, o más vieja que las 100 de la lista) se pide sola por su id.
  const conversacionSuelta = useRef<string | null>(null);
  const [conversacionNoDisponible, setConversacionNoDisponible] = useState(false);
  const [parametros, setParametros] = useSearchParams();
  const verChats = parametros.get("tab") === "cerrados" ? "cerrados" : "abiertos";

  // Inline job attachment in active chat
  const [showInlineJobPicker, setShowInlineJobPicker] = useState(false);
  const [inlineJobs, setInlineJobs] = useState<Array<{ id: string; title: string; price: number; location?: string; category?: string; status: string; clientId: string }>>([]);
  const [loadingInlineJobs, setLoadingInlineJobs] = useState(false);
  const [inlineSelectedJob, setInlineSelectedJob] = useState<any>(null);

  // New message modal state
  const [showNewMessageModal, setShowNewMessageModal] = useState(false);
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [searchedUsers, setSearchedUsers] = useState<Array<{ id: string; name: string; avatar?: string; username?: string }>>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [selectedUser, setSelectedUser] = useState<{ id: string; name: string; avatar?: string; username?: string } | null>(null);
  const [availableJobs, setAvailableJobs] = useState<Array<{ id: string; title: string; price: number; location?: string; category?: string; status: string; clientId: string }>>([]);
  const [selectedJob, setSelectedJob] = useState<any>(null);
  const [newConversationMessage, setNewConversationMessage] = useState("");
  const [creatingConversation, setCreatingConversation] = useState(false);
  const [showJobPicker, setShowJobPicker] = useState(false);
  const [loadingJobs, setLoadingJobs] = useState(false);
  const userSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Combine socket messages with local messages (socket messages take priority for new ones)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const messages = [
    ...localMessages,
    ...(socketMessages as unknown as Message[]).filter(sm => {
      const smConvId = (sm as any).conversationId;
      // Only include socket messages that belong to the current conversation
      if (smConvId && conversationIdParam && smConvId !== conversationIdParam) return false;
      return !localMessages.find(lm => getId(lm) === getId(sm as any));
    }),
  ];

  useEffect(() => {
    fetchConversations();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Handle conversation selection when ID param changes
  useEffect(() => {
    if (!conversationIdParam) {
      conversacionSuelta.current = null;
      setConversacionNoDisponible(false);
      setActiveConversation(null);
      setLocalMessages([]);
      return;
    }
    const conv = conversations.find((c) => getId(c) === conversationIdParam);
    if (conv) {
      conversacionSuelta.current = null;
      setConversacionNoDisponible(false);
      setActiveConversation(conv);
      return;
    }
    // La lista todavía no llegó, o esta conversación no está en ella: se pide sola (una vez por conversación).
    if (loading || conversacionSuelta.current === conversationIdParam || !token) return;
    conversacionSuelta.current = conversationIdParam;
    setConversacionNoDisponible(false);
    setActiveConversation((actual) => (actual && getId(actual) === conversationIdParam ? actual : null));
    fetch(`/api/chat/conversations/${encodeURIComponent(conversationIdParam)}`, { headers: { Authorization: `Bearer ${token}` }, credentials: "include" })
      .then((r) => r.json())
      .then((datos) => {
        if (conversacionSuelta.current !== conversationIdParam) return;
        if (datos.success && datos.data) setActiveConversation(datos.data as Conversation);
        else setConversacionNoDisponible(true);
      })
      .catch(() => {
        if (conversacionSuelta.current === conversationIdParam) setConversacionNoDisponible(true);
      });
  }, [conversationIdParam, conversations, loading, token]);

  // Al pasar a otra conversación, los paneles abiertos y el error de envío de la anterior se cierran.
  useEffect(() => {
    setMostrarPrecio(false);
    setMostrarTrabajos(false);
    setErrorDeEnvio("");
  }, [conversationIdParam]);

  // Handle fetching messages and socket connection when conversation changes
  useEffect(() => {
    if (!conversationIdParam || conversationIdParam.trim() === '') return;

    ultimoVisto.current = null; // otra conversación: la primera carga baja hasta el final
    // Fetch messages for this conversation
    fetchMessages(conversationIdParam);

    // Join socket room and mark conversation as read
    if (isConnected) {
      joinConversation(conversationIdParam);
      markConversationAsRead(conversationIdParam);
    }

    // Update local unread count (using functional update to avoid dependency)
    const userId = user?.id || "";
    if (userId) {
      setConversations(prev => prev.map(c => {
        if (getId(c) === conversationIdParam && c.unreadCount?.[userId] > 0) {
          return {
            ...c,
            unreadCount: { ...c.unreadCount, [userId]: 0 }
          };
        }
        return c;
      }));
    }

    return () => {
      leaveConversation(conversationIdParam);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationIdParam, isConnected]);

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Si la postulación, el trabajo o el contrato cambian (o vuelve la conexión), la conversación abierta se vuelve a pedir en silencio.
  const refrescarMensajes = useRecargaJuntada(() => { if (conversationIdParam) void fetchMessages(conversationIdParam, true); });
  useEventoEnVivo(['proposal:updated', 'job:updated', 'contract:updated', 'chat:actualizado', 'socket:reconectado'], refrescarMensajes);
  // Respaldo sin conexión en vivo: se mira cada 5 s (y cada 20 s con conexión).
  useEffect(() => {
    if (!conversationIdParam) return;
    const cada = setInterval(() => { if (document.visibilityState !== "hidden") void fetchMessages(conversationIdParam, true); }, isConnected ? 20000 : 5000);
    return () => clearInterval(cada);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationIdParam, isConnected, token]);

  // Un mensaje nuevo (de una persona o del sistema: contrato, pago, trabajo), una conversación nueva o la conexión que vuelve: la lista se actualiza sola.
  const recargarConversaciones = useRecargaJuntada(() => fetchConversations());
  useEventoEnVivo(['chat:actualizado', 'socket:reconectado'], recargarConversaciones);

  // Menú de los tres puntos de la lista: actualizar y marcar todo como leído.
  const [menuAbierto, setMenuAbierto] = useState(false);
  const menuDeLaLista = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuAbierto) return;
    const afuera = (e: PointerEvent) => {
      if (!menuDeLaLista.current?.contains(e.target as Node)) setMenuAbierto(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuAbierto(false);
    };
    document.addEventListener('pointerdown', afuera);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', afuera);
      document.removeEventListener('keydown', escape);
    };
  }, [menuAbierto]);
  const marcarTodasComoLeidas = () => {
    setMenuAbierto(false);
    const yo = user?.id || '';
    conversations.forEach((c) => {
      if ((c.unreadCount?.[yo] || 0) > 0) markConversationAsRead(getId(c));
    });
    setConversations((prev) => prev.map((c) => ({ ...c, unreadCount: { ...c.unreadCount, [yo]: 0 } })));
  };

  const fetchConversations = async () => {
    try {
      const response = await fetch("/api/chat/conversations?limit=100", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await response.json();
      if (data.success) {
        setConversations(data.data || []);
      }
    } catch (error) {
      console.error("Error fetching conversations:", error);
    } finally {
      setLoading(false);
    }
  };

  const fetchMessages = async (convId: string, enSilencio = false) => {
    if (!token || !convId || convId.trim() === '') return;

    if (!enSilencio) setLoadingMessages(true);
    try {
      const response = await fetch(`/api/chat/conversations/${convId}/messages`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await response.json();
      if (data.success) {
        setLocalMessages(data.data || []);
      }
    } catch (error) {
      console.error("Error fetching messages:", error);
    } finally {
      setLoadingMessages(false);
    }
  };

  // Search users for new conversation
  const searchUsers = async (query: string) => {
    if (query.length < 2) {
      setSearchedUsers([]);
      return;
    }
    setSearchingUsers(true);
    try {
      const response = await fetch(`/api/users/search?q=${encodeURIComponent(query)}&limit=10`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (data.success) {
        const userId = user?.id;
        setSearchedUsers((data.users || []).filter((u: any) => u.id !== userId));
      }
    } catch (error) {
      console.error("Error searching users:", error);
    } finally {
      setSearchingUsers(false);
    }
  };

  // Debounced user search
  const handleUserSearchChange = (value: string) => {
    setUserSearchQuery(value);
    if (userSearchTimerRef.current) clearTimeout(userSearchTimerRef.current);
    userSearchTimerRef.current = setTimeout(() => searchUsers(value), 400);
  };

  // Fetch open jobs (own + all open)
  const fetchAvailableJobs = async () => {
    setLoadingJobs(true);
    try {
      const response = await fetch(`/api/jobs?status=open&limit=50`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (data.success) {
        setAvailableJobs(data.jobs || []);
      }
    } catch (error) {
      console.error("Error fetching jobs:", error);
    } finally {
      setLoadingJobs(false);
    }
  };

  // Select user and show job picker
  const handleSelectUser = (selectedUser: any) => {
    setSelectedUser(selectedUser);
    setUserSearchQuery("");
    setSearchedUsers([]);
    fetchAvailableJobs();
  };

  // Create new conversation
  const handleCreateConversation = async () => {
    if (!selectedUser) return;
    if (!newConversationMessage.trim() && !selectedJob) return;

    setCreatingConversation(true);
    try {
      const body: any = {
        participantId: selectedUser.id,
      };
      if (selectedJob) body.jobId = selectedJob.id;
      if (newConversationMessage.trim()) body.message = newConversationMessage.trim();

      const response = await fetch("/api/chat/conversations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (data.success && data.data) {
        const convId = data.data.id;
        setShowNewMessageModal(false);
        setSelectedUser(null);
        setSelectedJob(null);
        setNewConversationMessage("");
        setShowJobPicker(false);
        await fetchConversations();
        navigate(`/messages/${convId}`);
      }
    } catch (error) {
      console.error("Error creating conversation:", error);
    } finally {
      setCreatingConversation(false);
    }
  };

  // Fetch jobs for inline attachment
  const fetchInlineJobs = async () => {
    setLoadingInlineJobs(true);
    try {
      const response = await fetch(`/api/jobs?status=open&limit=50`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (data.success) {
        setInlineJobs(data.jobs || []);
      }
    } catch (error) {
      console.error("Error fetching jobs:", error);
    } finally {
      setLoadingInlineJobs(false);
    }
  };

  const toggleInlineJobPicker = () => {
    if (!showInlineJobPicker) {
      fetchInlineJobs();
    }
    setShowInlineJobPicker(!showInlineJobPicker);
  };

  /**
   * El envío va por la API, que contesta: así se sabe si el mensaje quedó guardado. Antes esta pantalla lo mandaba solo por la conexión en vivo, que no contesta:
   * si estaba caída o el servidor lo rechazaba, el cuadro se vaciaba y el mensaje no salía nunca (reporte del dueño, 2026-11-27).
   */
  const handleSendMessageWithJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!newMessage.trim() && !inlineSelectedJob) || sending || !activeConversation) return;

    setSending(true);
    try {
      const body: any = {};
      if (newMessage.trim()) body.content = newMessage.trim();
      if (inlineSelectedJob) body.jobId = inlineSelectedJob.id;

      const response = await fetch(`/api/chat/conversations/${getId(activeConversation)}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        credentials: "include",
        body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data.message || "No pudimos enviar tu mensaje. Probá de nuevo.");
      // Se muestra enseguida (y si también llega en vivo, no se repite).
      setLocalMessages(prev => mezclarMensajes(prev, (data.messages || [data.message]) as Message[]));
      setNewMessage("");
      setInlineSelectedJob(null);
      setShowInlineJobPicker(false);
      setErrorDeEnvio("");
    } catch (error: any) {
      // El texto queda en el cuadro para reintentar, y se dice por qué.
      setErrorDeEnvio(error?.message === "Failed to fetch" ? "No pudimos conectar con DOAPP. Revisá tu conexión y probá de nuevo." : error?.message || "No pudimos enviar tu mensaje. Probá de nuevo.");
    } finally {
      setSending(false);
    }
  };

  const closeNewMessageModal = () => {
    setShowNewMessageModal(false);
    setSelectedUser(null);
    setSelectedJob(null);
    setNewConversationMessage("");
    setUserSearchQuery("");
    setSearchedUsers([]);
    setShowJobPicker(false);
  };

  const handleSelectConversation = (conversation: Conversation) => {
    navigate(`/messages/${getId(conversation)}`);
  };

  // Baja la lista de mensajes (no toda la página) solo cuando llegó un mensaje nuevo y se estaba mirando el final, o lo escribió la persona.
  const ultimoVisto = useRef<string | null>(null);
  const scrollToBottom = () => {
    const ultimo = messages[messages.length - 1];
    const clave = ultimo ? String((ultimo as any).id) : null;
    const primeraVez = ultimoVisto.current === null;
    const hayNuevo = clave !== ultimoVisto.current;
    ultimoVisto.current = clave;
    if (!ultimo || !hayNuevo) return;
    const lista = messagesEndRef.current?.closest('.overflow-y-auto') as HTMLElement | null;
    if (!lista) return;
    const alFinal = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 160;
    const esMio = String(((ultimo as any).sender as any)?.id ?? (ultimo as any).sender) === String(user?.id);
    if (primeraVez || alFinal || esMio) lista.scrollTo({ top: lista.scrollHeight, behavior: primeraVez ? 'auto' : 'smooth' });
  };

  const getOtherParticipant = (participants: Conversation["participants"]) => {
    const userId = user?.id;
    return participants.find((p) => getId(p) !== userId);
  };

  const formatTime = (dateString?: string) => {
    if (!dateString) return "";
    const date = new Date(dateString);
    return date.toLocaleTimeString("es-AR", {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const formatMessageDate = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));

    if (days === 0) {
      return "Hoy";
    } else if (days === 1) {
      return "Ayer";
    } else if (days < 7) {
      return date.toLocaleDateString("es-AR", { weekday: "long" });
    } else {
      return date.toLocaleDateString("es-AR", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    }
  };

  const cleanPreview = (msg?: string): string => {
    if (!msg) return "Sin mensajes";
    if (msg.includes('||')) {
      const parts = msg.split('||');
      return parts[1] || parts[0];
    }
    return msg;
  };

  const cantidadDeCerrados = conversations.filter((c) => c.cerrado).length;
  const filteredConversations = conversations.filter((conv) => {
    if (Boolean(conv.cerrado) !== (verChats === "cerrados")) return false;
    const other = getOtherParticipant(conv.participants);
    const jobTitle = conv.job?.title || conv.jobId?.title || conv.contract?.job?.title || '';
    return (
      other?.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      jobTitle.toLowerCase().includes(searchQuery.toLowerCase())
    );
  });

  const chatCerrado = activeConversation ? (conversations.find((c) => getId(c) === getId(activeConversation))?.cerrado ?? activeConversation.cerrado ?? null) : null;

  const otherParticipant = activeConversation
    ? getOtherParticipant(activeConversation.participants)
    : null;
  const trabajoDeLaConversacion = idDelTrabajoDeLaConversacion(activeConversation);
  const contratoDeLaConversacion = activeConversation?.contractId || activeConversation?.contract?.id || null;
  const esChatDeEquipo = (activeConversation?.participants?.length || 0) > 2;

  if (loading) {
    return (
      <div ref={refDelChat} style={altoDelChat ? { height: altoDelChat } : undefined} className="h-[calc(100dvh-4rem)] bg-slate-100 dark:bg-slate-900 flex overflow-hidden">
        {/* Conversations List Skeleton */}
        <div className="w-full md:w-[380px] bg-white dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 flex flex-col">
          <div className="p-4 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
            <div className="h-7 w-32 bg-slate-200 dark:bg-slate-700 rounded animate-pulse mb-4"></div>
            <div className="h-10 w-full bg-slate-200 dark:bg-slate-700 rounded-lg animate-pulse"></div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {[...Array(8)].map((_, i) => (
              <SkeletonConversationItem key={i} />
            ))}
          </div>
        </div>

        {/* Messages Panel Skeleton (desktop only) */}
        <div className="hidden md:flex flex-1 flex-col bg-white dark:bg-slate-800">
          <div className="p-4 border-b border-slate-200 dark:border-slate-700">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 bg-slate-200 dark:bg-slate-700 rounded-full animate-pulse"></div>
              <div className="flex-1 space-y-2">
                <div className="h-5 w-32 bg-slate-200 dark:bg-slate-700 rounded animate-pulse"></div>
                <div className="h-3 w-24 bg-slate-200 dark:bg-slate-700 rounded animate-pulse"></div>
              </div>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            {[...Array(5)].map((_, i) => (
              <SkeletonMessage key={i} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <Helmet>
        <title>{t('chat.title')} - Do</title>
      </Helmet>

      <div ref={refDelChat} style={altoDelChat ? { height: altoDelChat } : undefined} className="h-[calc(100dvh-4rem)] bg-slate-100 dark:bg-slate-900 flex overflow-hidden">
        {/* Left Panel - Conversations List */}
        <div className={`${activeConversation ? 'hidden md:flex' : 'flex'} w-full md:w-[380px] bg-white dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 flex-col`}>
          {/* Header */}
          <div className="p-4 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between mb-4">
              <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
                {t('chat.title')}
              </h1>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowNewMessageModal(true)}
                  className="p-2 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full transition-colors"
                  title={t('chat.newMessage')}
                  aria-label={t('chat.newMessage')}
                >
                  <PenSquare className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                </button>
                <div className="relative" ref={menuDeLaLista}>
                  <button
                    type="button"
                    onClick={() => setMenuAbierto((v) => !v)}
                    aria-label="Más opciones"
                    aria-expanded={menuAbierto}
                    aria-haspopup="true"
                    className="p-2 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full transition-colors"
                  >
                    <MoreVertical className="h-5 w-5 text-slate-600 dark:text-slate-400" />
                  </button>
                  {menuAbierto && (
                    <div role="menu" className="absolute right-0 z-30 mt-1 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-xl dark:border-slate-600 dark:bg-slate-800">
                      <button type="button" role="menuitem" onClick={() => { setMenuAbierto(false); void fetchConversations(); }} className="block w-full px-4 py-2 text-left text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-700">
                        Actualizar la lista
                      </button>
                      <button type="button" role="menuitem" onClick={marcarTodasComoLeidas} className="block w-full px-4 py-2 text-left text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-700">
                        Marcar todas como leídas
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="mb-3">
              <PestanasDeChats cerrados={cantidadDeCerrados} ver={verChats} alCambiar={(v) => setParametros(v === "cerrados" ? { tab: "cerrados" } : {}, { replace: true })} />
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder={t('common.search')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 bg-slate-100 dark:bg-slate-700 border-none rounded-lg text-sm text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>

          {/* Conversations List */}
          <div className="flex-1 overflow-y-auto">
            {verChats === "cerrados" && <ExplicacionDeCerrados />}
            {filteredConversations.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full px-4 text-center">
                <MessageCircle className="h-16 w-16 text-slate-300 dark:text-slate-600 mb-4" />
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-2">
                  {searchQuery ? t('common.noResults', 'No results') : verChats === "cerrados" ? "Cuando un trabajo en equipo termine, su chat aparece acá" : t('chat.noConversations')}
                </h3>
                <p className="text-slate-600 dark:text-slate-400 text-sm mb-4">
                  {searchQuery
                    ? t('chat.noConversationsFound', 'No conversations found matching that criteria')
                    : t('chat.noConversationsDesc')}
                </p>
                {!searchQuery && (
                  <a
                    href="/"
                    className="inline-flex items-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg font-medium transition-colors text-sm"
                  >
                    <Briefcase className="w-4 h-4" />
                    {t('chat.exploreJobs')}
                  </a>
                )}
              </div>
            ) : (
              filteredConversations.map((conversation) => {
                const other = getOtherParticipant(conversation.participants);
                const userId = user?.id || "";
                const unreadCount = conversation.unreadCount?.[userId] || 0;
                const isActive = getId(activeConversation) === getId(conversation);
                const jobTitle = conversation.job?.title || conversation.jobId?.title || conversation.contract?.job?.title;
                // Un chat de equipo (más de dos personas): se llama como el trabajo y se distingue con un tono violeta suave
                const esGrupo = (conversation.participants?.length || 0) > 2;

                return (
                  <button
                    key={getId(conversation)}
                    onClick={() => handleSelectConversation(conversation)}
                    className={`w-full p-3 flex items-center gap-3 transition-colors border-l-2 ${
                      isActive
                        ? esGrupo
                          ? "bg-violet-100/70 dark:bg-violet-900/25 border-violet-500 hover:bg-violet-100 dark:hover:bg-violet-900/35"
                          : "bg-sky-50 dark:bg-sky-900/20 border-sky-500 hover:bg-sky-100 dark:hover:bg-sky-900/30"
                        : esGrupo
                          ? "bg-violet-50/60 dark:bg-violet-900/10 border-violet-300 dark:border-violet-700 hover:bg-violet-50 dark:hover:bg-violet-900/20"
                        : unreadCount > 0
                          ? "bg-sky-50/40 dark:bg-sky-900/10 border-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/20"
                          : "border-transparent hover:bg-slate-50 dark:hover:bg-slate-700"
                    }`}
                  >
                    {/* Avatar */}
                    <div className="relative flex-shrink-0">
                      {esGrupo ? (
                        <div className="h-12 w-12 rounded-full bg-violet-100 dark:bg-violet-900/50 flex items-center justify-center" title="Chat del equipo">
                          <Users className="h-6 w-6 text-violet-600 dark:text-violet-300" />
                        </div>
                      ) : other?.avatar ? (
                        <img
                          src={getImageUrl(other.avatar)}
                          alt={other.name}
                          className="h-12 w-12 rounded-full object-cover"
                        />
                      ) : (
                        <div className="h-12 w-12 rounded-full bg-sky-100 dark:bg-sky-900 flex items-center justify-center">
                          <UserIcon className="h-6 w-6 text-sky-600 dark:text-sky-400" />
                        </div>
                      )}
                      {isUserOnline(getId(other)) && (
                        <span className="absolute bottom-0 right-0 h-3 w-3 bg-green-500 border-2 border-white dark:border-slate-800 rounded-full"></span>
                      )}
                    </div>

                    {/* Content */}
                    <div className="flex-1 min-w-0 text-left">
                      <div className="flex items-center justify-between mb-1">
                        <h3 className={`${unreadCount > 0 ? 'font-bold' : 'font-semibold'} text-slate-900 dark:text-white truncate`}>
                          {esGrupo ? (jobTitle ? `Equipo · ${jobTitle}` : "Chat del equipo") : other?.name || "Usuario desconocido"}
                        </h3>
                        {conversation.lastMessageAt && (
                          <span className="text-xs text-slate-500 dark:text-slate-400 flex-shrink-0 ml-2">
                            {formatTime(conversation.lastMessageAt)}
                          </span>
                        )}
                      </div>

                      {esGrupo ? (
                        <p className="text-xs text-violet-600 dark:text-violet-300 mb-1 truncate flex items-center gap-1">
                          <Users className="h-3 w-3" />
                          {conversation.participants.length} participantes
                        </p>
                      ) : (
                        jobTitle && (
                          <p className="text-xs text-sky-600 dark:text-sky-400 mb-1 truncate flex items-center gap-1">
                            <Briefcase className="h-3 w-3" />
                            {jobTitle}
                          </p>
                        )
                      )}

                      <div className="flex items-center justify-between">
                        <p className={`text-sm truncate ${unreadCount > 0 ? 'font-medium text-slate-800 dark:text-slate-200' : 'text-slate-500 dark:text-slate-400'}`}>
                          {cleanPreview(conversation.lastMessage)}
                        </p>
                        {unreadCount > 0 && (
                          <span className="flex-shrink-0 ml-2 bg-sky-600 text-white text-xs font-bold rounded-full h-5 min-w-[20px] px-1.5 flex items-center justify-center">
                            {unreadCount > 99 ? "99+" : unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Panel - Chat */}
        <div className={`${activeConversation ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col bg-slate-50 dark:bg-slate-900`}>
          {activeConversation && otherParticipant ? (
            <>
              {/* Chat Header */}
              <div className="p-4 bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
                <div className="flex min-w-0 flex-1 basis-[12rem] items-center gap-3">
                  <button
                    type="button"
                    onClick={() => navigate("/messages")}
                    aria-label={t('chat.backToConversations', 'Volver a conversaciones')}
                    className="md:hidden p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full"
                  >
                    <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                  </button>

                  {(activeConversation.participants?.length || 0) > 2 ? (
                    <div className="h-10 w-10 rounded-full bg-violet-100 dark:bg-violet-900/50 flex items-center justify-center">
                      <Users className="h-5 w-5 text-violet-600 dark:text-violet-300" />
                    </div>
                  ) : otherParticipant?.avatar ? (
                    <img
                      src={getImageUrl(otherParticipant.avatar)}
                      alt={otherParticipant.name}
                      className="h-10 w-10 rounded-full object-cover"
                    />
                  ) : (
                    <div className="h-10 w-10 rounded-full bg-sky-100 dark:bg-sky-900 flex items-center justify-center">
                      <UserIcon className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                    </div>
                  )}

                  <div className="min-w-0">
                    {(activeConversation.participants?.length || 0) > 2 ? (
                      <>
                        <h2 className="font-semibold text-slate-900 dark:text-white">
                          Equipo · {activeConversation.job?.title || activeConversation.jobId?.title || activeConversation.contract?.job?.title || "Chat del equipo"}
                        </h2>
                        <p className="text-xs text-violet-600 dark:text-violet-300">
                          {activeConversation.participants.map((p) => p.name).join(", ")}
                        </p>
                      </>
                    ) : (
                      <>
                        <h2 className="font-semibold text-slate-900 dark:text-white">
                          {otherParticipant.name}
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {isUserOnline(getId(otherParticipant)) ? "En línea" : "Desconectado"}
                        </p>
                      </>
                    )}
                    {(trabajoDeLaConversacion || contratoDeLaConversacion) && (
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <InsigniaDelTrabajo jobId={trabajoDeLaConversacion} />
                        {contratoDeLaConversacion && (
                          <Link
                            to={`/contracts/${contratoDeLaConversacion}`}
                            data-testid="ver-contrato-del-chat"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline dark:text-sky-300"
                          >
                            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                            Ver contrato
                          </Link>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 sm:gap-2">
                  {!chatCerrado && (<>
                  {/* Cotizar / Facturar — mismo estilo que el resto de la cabecera. No, si el trabajo del chat no acepta contraofertas. */}
                  {aceptaCotizacion((activeConversation as any)?.job) && (
                  <button
                    onClick={() => {
                      const recipientId = getId(otherParticipant);
                      const params = new URLSearchParams({ recipientId, conversationId: conversationIdParam || '' });
                      if (activeConversation?.jobId) {
                        const jid = typeof activeConversation.jobId === 'object' ? (activeConversation.jobId as any).id || '' : activeConversation.jobId;
                        if (jid) params.set('jobId', jid);
                      }
                      navigate(`/quotes/new?${params.toString()}`);
                    }}
                    className="flex items-center gap-2 px-3 sm:px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white font-semibold rounded-lg transition-colors"
                    title="Cotizar: generá una factura/presupuesto formal para este trabajo"
                  >
                    <ClipboardList className="h-5 w-5" />
                    <span className="hidden sm:inline">Cotizar / Facturar</span>
                  </button>
                  )}

                  {/* Proponer precio: abre el panel acá mismo. No, si el trabajo del chat no acepta contraofertas (decisión del dueño, 2026-12-17). */}
                  {aceptaCotizacion((activeConversation as any)?.job) && (
                  <button
                    type="button"
                    onClick={() => { setMostrarPrecio((v) => !v); setMostrarTrabajos(false); }}
                    aria-pressed={mostrarPrecio}
                    className={`flex items-center gap-2 px-3 sm:px-4 py-2 font-semibold rounded-lg transition-colors ${
                      mostrarPrecio
                        ? "bg-amber-500 text-white"
                        : "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-900/50"
                    }`}
                    title="Proponer cambio de precio"
                    data-testid="proponer-precio"
                  >
                    <DollarSign className="h-5 w-5" />
                    <span className="hidden sm:inline">Proponer precio</span>
                  </button>
                  )}

                  </>)}

                  {/* Los trabajos abiertos de la otra persona (solo en un chat de dos) */}
                  {!esChatDeEquipo && (
                    <button
                      type="button"
                      onClick={() => { setMostrarTrabajos((v) => !v); setMostrarPrecio(false); }}
                      aria-pressed={mostrarTrabajos}
                      className="flex items-center gap-1 p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors"
                      title={`Ver los trabajos de ${otherParticipant.name}`}
                      aria-label={`Ver los trabajos de ${otherParticipant.name}`}
                      data-testid="ver-trabajos-de-la-otra-persona"
                    >
                      <Briefcase className="h-5 w-5 text-slate-600 dark:text-slate-400" aria-hidden="true" />
                      {mostrarTrabajos ? <ChevronUp className="h-4 w-4 text-slate-400" aria-hidden="true" /> : <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />}
                    </button>
                  )}

                  {/* Ver Perfil */}
                  <button
                    onClick={() => navigate(`/profile/${getId(otherParticipant)}`)}
                    className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors"
                    title="Ver perfil"
                  >
                    <UserIcon className="h-5 w-5 text-slate-600 dark:text-slate-400" />
                  </button>
                </div>
              </div>

              {mostrarPrecio && !chatCerrado && (
                <ProponerPrecioEnElChat
                  trabajoId={trabajoDeLaConversacion}
                  alCerrar={() => setMostrarPrecio(false)}
                  alEnviar={(conversacionDeLaPropuesta) => {
                    setMostrarPrecio(false);
                    // La propuesta queda en la conversación con quien publicó ese trabajo: si es otra, se va para allá.
                    if (conversacionDeLaPropuesta && conversacionDeLaPropuesta !== conversationIdParam) navigate(`/messages/${conversacionDeLaPropuesta}`);
                    else if (conversationIdParam) void fetchMessages(conversationIdParam, true);
                  }}
                />
              )}

              {mostrarTrabajos && !esChatDeEquipo && (
                <TrabajosDeLaOtraPersona personaId={getId(otherParticipant)} nombre={otherParticipant.name} />
              )}

              {/* Messages Area */}
              <div
                className="flex-1 overflow-y-auto p-4 bg-[url('/chat-bg.png')] bg-repeat"
                style={{ backgroundImage: "none" }}
              >
                <div className="max-w-4xl mx-auto space-y-4">
                  <AvisosDelContratoEnElChat contractId={contratoDeLaConversacion} />
                  {messages.map((message, index) => {
                    const currentUserId = user?.id;
                    const isCurrentUser = getId(message.sender) === currentUserId;
                    const msgText = String((message as any).message || (message as any).content || '');
                    const showDate =
                      index === 0 ||
                      formatMessageDate(messages[index - 1].createdAt) !==
                        formatMessageDate(message.createdAt);

                    const dateSeparator = showDate ? (
                      <div className="flex justify-center my-4">
                        <span className="px-3 py-1 bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-400 text-xs rounded-lg shadow-sm">
                          {formatMessageDate(message.createdAt)}
                        </span>
                      </div>
                    ) : null;

                    // Quote message card
                    if ((message as any).metadata?.action === 'quote') {
                      return (
                        <div key={getId(message) || index}>
                          {dateSeparator}
                          <QuoteMessage
                            message={message as any}
                            onRefresh={() => fetchMessages(conversationIdParam!)}
                            token={token}
                          />
                        </div>
                      );
                    }

                    // System message (proposal, job_application, etc.)
                    const isSystemMessage =
                      message.type === 'system' ||
                      msgText.includes('||') ||
                      (message as any).metadata?.action === 'job_application' ||
                      (message as any).metadata?.action === 'direct_contract_proposal' ||
                      (message as any).metadata?.action === 'job_attachment';

                    if (isSystemMessage) {
                      return (
                        <div key={getId(message) || index}>
                          {dateSeparator}
                          <SystemMessageCard
                            message={message as any}
                            currentUserId={currentUserId}
                            onRefresh={() => fetchMessages(conversationIdParam!)}
                            token={token}
                          />
                        </div>
                      );
                    }

                    // Regular text message
                    return (
                      <div key={getId(message) || index}>
                        {dateSeparator}
                        <div className={`flex ${isCurrentUser ? "justify-end" : "justify-start"}`}>
                          <div className={`max-w-[70%] px-4 py-2 rounded-2xl shadow-sm ${
                            isCurrentUser
                              ? "bg-sky-500 text-white"
                              : presentacionDelRemitente(message.sender as any).esEquipo
                                ? "bg-sky-50 dark:bg-sky-900/30 text-slate-900 dark:text-white border-2 border-sky-300 dark:border-sky-600 ring-2 ring-sky-200/60 dark:ring-sky-800/40"
                                : "bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700"
                          }`}>
                            {(() => {
                              const quien = presentacionDelRemitente(message.sender as any);
                              return quien.esEquipo && !isCurrentUser ? (
                                <p className="text-sm font-medium mb-0.5 flex flex-wrap items-center gap-1 text-sky-600 dark:text-sky-400" data-testid="mensaje-del-equipo">
                                  <span aria-hidden>🛡️</span>
                                  {quien.nombre}
                                  <span className="rounded-full bg-sky-600 px-2 py-0.5 text-[11px] font-semibold text-white">{quien.etiqueta}</span>
                                </p>
                              ) : (
                                <p className="text-sm font-medium mb-0.5 opacity-70">{message.sender?.name}</p>
                              );
                            })()}
                            <p className="text-sm whitespace-pre-wrap break-words"><TextoConEnlaces texto={msgText} /></p>
                            {!isCurrentUser && esPedidoDeComprobante((message as any).metadata) && <PedidoDeComprobante paymentId={String((message as any).metadata.paymentId)} />}
                            <span className={`text-xs mt-1 block text-right ${isCurrentUser ? "text-sky-100" : "text-slate-500 dark:text-slate-400"}`}>
                              {formatTime(message.createdAt)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>
              </div>

              {chatCerrado ? <AvisoDeChatCerrado cerrado={chatCerrado} /> : (<>
              {/* Textos para romper el hielo cuando todavía no hay mensajes */}
              {messages.length === 0 && !loadingMessages && <SugerenciasDePresentacion alElegir={setNewMessage} />}

              {/* Inline Job Picker */}
              {showInlineJobPicker && (
                <div className="border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-400">{t('chat.attachJob')}</p>
                    <button onClick={() => { setShowInlineJobPicker(false); setInlineSelectedJob(null); }} className="p-1 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full">
                      <X className="h-3.5 w-3.5 text-slate-400" />
                    </button>
                  </div>
                  {loadingInlineJobs ? (
                    <div className="flex justify-center py-3">
                      <Loader2 className="h-5 w-5 animate-spin text-sky-500" />
                    </div>
                  ) : (
                    <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">
                      {inlineJobs.length > 0 ? inlineJobs.map((job) => (
                        <button
                          key={job.id}
                          onClick={() => { setInlineSelectedJob(job); setShowInlineJobPicker(false); }}
                          className={`w-full text-left p-2.5 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors border-b border-slate-100 dark:border-slate-700 last:border-b-0 ${inlineSelectedJob?.id === job.id ? 'bg-sky-50 dark:bg-sky-900/20' : ''}`}
                        >
                          <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{job.title}</p>
                          <p className="text-xs text-slate-500 mt-0.5">${Number(job.price).toLocaleString('es-AR')}{job.location && ` · ${job.location}`}</p>
                        </button>
                      )) : (
                        <p className="text-sm text-slate-500 text-center py-3">Los trabajos nuevos aparecen acá: volvé en un rato</p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Inline Selected Job Preview */}
              {inlineSelectedJob && !showInlineJobPicker && (
                <div className="border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2">
                  <div className="flex items-center gap-2 p-2 bg-sky-50 dark:bg-sky-900/20 rounded-lg">
                    <Briefcase className="h-4 w-4 text-sky-500 flex-shrink-0" />
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate flex-1">{inlineSelectedJob.title}</p>
                    <button onClick={() => setInlineSelectedJob(null)} className="p-0.5 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-full">
                      <X className="h-3.5 w-3.5 text-slate-400" />
                    </button>
                  </div>
                </div>
              )}

              {errorDeEnvio && (
                <p role="alert" data-testid="error-de-envio" className="animate-fadeIn border-t border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-900/20 dark:text-red-200">{errorDeEnvio}</p>
              )}

              {/* Message Input */}
              <div className="p-4 bg-white dark:bg-slate-800 border-t border-slate-200 dark:border-slate-700">
                <form onSubmit={handleSendMessageWithJob} className="flex items-center gap-2">
                  <SelectorDeEmojis alElegir={(e) => setNewMessage((m) => m + e)} />

                  <button
                    type="button"
                    onClick={toggleInlineJobPicker}
                    className={`p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors ${showInlineJobPicker || inlineSelectedJob ? 'text-sky-500' : ''}`}
                    title="Adjuntar trabajo"
                    aria-label="Adjuntar trabajo"
                    aria-pressed={showInlineJobPicker}
                  >
                    <Briefcase className="h-5 w-5 text-current" aria-hidden="true" />
                  </button>

                  <input
                    type="text"
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    placeholder={t('chat.typePlaceholder')}
                    aria-label={t('chat.messageLabel', 'Mensaje')}
                    className="flex-1 min-w-0 px-4 py-2 bg-slate-100 dark:bg-slate-700 border-none rounded-lg text-sm text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />

                  <button
                    type="submit"
                    disabled={(!newMessage.trim() && !inlineSelectedJob) || sending}
                    aria-label={t('chat.sendMessage', 'Enviar mensaje')}
                    title={t('chat.sendMessage', 'Enviar mensaje')}
                    className="p-2 bg-sky-500 hover:bg-sky-600 disabled:bg-slate-300 dark:disabled:bg-slate-600 text-white rounded-full transition-colors disabled:cursor-not-allowed"
                  >
                    <Send className="h-5 w-5" aria-hidden="true" />
                  </button>
                </form>
              </div>
              </>)}
            </>
          ) : conversationIdParam && conversacionNoDisponible ? (
            <div className="flex-1 flex flex-col items-center justify-center px-4 text-center" data-testid="conversacion-no-disponible">
              <MessageCircle className="h-24 w-24 text-slate-300 dark:text-slate-600 mb-4" />
              <h2 className="text-2xl font-semibold text-slate-900 dark:text-white mb-2">No encontramos esta conversación</h2>
              <p className="text-slate-600 dark:text-slate-400 max-w-md mb-4">Puede que el enlace esté incompleto o que no seas parte de ella. Elegí una de tu lista.</p>
              <button type="button" onClick={() => navigate("/messages")} className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg font-medium transition-colors text-sm">
                Ir a mis mensajes
              </button>
            </div>
          ) : (
            // Empty State
            <div className="flex-1 flex flex-col items-center justify-center px-4 text-center">
              <MessageCircle className="h-24 w-24 text-slate-300 dark:text-slate-600 mb-4" />
              <h2 className="text-2xl font-semibold text-slate-900 dark:text-white mb-2">
                {t('chat.selectUser')}
              </h2>
              <p className="text-slate-600 dark:text-slate-400 max-w-md">
                {t('chat.selectConversationHint', 'Elige una conversación de la lista para empezar a chatear')}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* New Message Modal */}
      {showNewMessageModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={closeNewMessageModal}>
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-lg max-h-[80vh] flex flex-col shadow-xl" onClick={(e) => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-slate-700">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{t('chat.newMessage')}</h2>
              <button onClick={closeNewMessageModal} className="p-1 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full">
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* Step 1: User Search */}
              {!selectedUser ? (
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                    {t('chat.searchUsers')}
                  </label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      value={userSearchQuery}
                      onChange={(e) => handleUserSearchChange(e.target.value)}
                      placeholder={t('chat.searchUserPlaceholder', 'Buscar por nombre o @usuario...')}
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-100 dark:bg-slate-700 border-none rounded-lg text-sm text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                      autoFocus
                    />
                  </div>

                  {/* Search Results */}
                  {searchingUsers ? (
                    <div className="flex justify-center py-6">
                      <Loader2 className="h-6 w-6 animate-spin text-sky-500" />
                    </div>
                  ) : searchedUsers.length > 0 ? (
                    <div className="mt-2 max-h-60 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">
                      {searchedUsers.map((u) => (
                        <button
                          key={u.id}
                          onClick={() => handleSelectUser(u)}
                          className="w-full flex items-center gap-3 p-3 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                        >
                          {u.avatar ? (
                            <img src={getImageUrl(u.avatar)} alt={u.name} className="h-10 w-10 rounded-full object-cover" />
                          ) : (
                            <div className="h-10 w-10 rounded-full bg-sky-100 dark:bg-sky-900 flex items-center justify-center">
                              <UserIcon className="h-5 w-5 text-sky-600" />
                            </div>
                          )}
                          <div className="text-left">
                            <p className="text-sm font-medium text-slate-900 dark:text-white">{u.name}</p>
                            {u.username && <p className="text-xs text-slate-500">@{u.username}</p>}
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : userSearchQuery.length >= 2 ? (
                    <p className="text-sm text-slate-500 text-center py-4">No se encontraron usuarios</p>
                  ) : null}
                </div>
              ) : (
                <>
                  {/* Selected User */}
                  <div className="flex items-center gap-3 p-3 bg-sky-50 dark:bg-sky-900/20 rounded-lg">
                    {selectedUser.avatar ? (
                      <img src={getImageUrl(selectedUser.avatar)} alt={selectedUser.name} className="h-10 w-10 rounded-full object-cover" />
                    ) : (
                      <div className="h-10 w-10 rounded-full bg-sky-100 dark:bg-sky-900 flex items-center justify-center">
                        <UserIcon className="h-5 w-5 text-sky-600" />
                      </div>
                    )}
                    <div className="flex-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-white">{selectedUser.name}</p>
                      {selectedUser.username && <p className="text-xs text-slate-500">@{selectedUser.username}</p>}
                    </div>
                    <button onClick={() => { setSelectedUser(null); setSelectedJob(null); }} className="p-1 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-full">
                      <X className="h-4 w-4 text-slate-500" />
                    </button>
                  </div>

                  {/* Job Attachment */}
                  {selectedJob ? (
                    <div className="p-3 bg-slate-50 dark:bg-slate-700/50 rounded-lg border border-slate-200 dark:border-slate-600">
                      <div className="flex items-start justify-between">
                        <div className="flex-1 min-w-0">
                          <p className="text-xs text-sky-600 dark:text-sky-400 font-medium mb-1 flex items-center gap-1">
                            <Briefcase className="h-3 w-3" /> Trabajo adjunto
                          </p>
                          <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{selectedJob.title}</p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            ${Number(selectedJob.price).toLocaleString('es-AR')}
                            {selectedJob.location && ` · ${selectedJob.location}`}
                          </p>
                        </div>
                        <button onClick={() => setSelectedJob(null)} className="p-1 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-full ml-2">
                          <X className="h-4 w-4 text-slate-500" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => setShowJobPicker(!showJobPicker)}
                      className="flex items-center gap-2 px-3 py-2 text-sm text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/20 rounded-lg transition-colors w-full"
                    >
                      <Briefcase className="h-4 w-4" />
                      {t('chat.attachJob')}
                    </button>
                  )}

                  {/* Job Picker */}
                  {showJobPicker && !selectedJob && (
                    <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">
                      {loadingJobs ? (
                        <div className="flex justify-center py-4">
                          <Loader2 className="h-5 w-5 animate-spin text-sky-500" />
                        </div>
                      ) : availableJobs.length > 0 ? (
                        availableJobs.map((job) => (
                          <button
                            key={job.id}
                            onClick={() => { setSelectedJob(job); setShowJobPicker(false); }}
                            className="w-full text-left p-3 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors border-b border-slate-100 dark:border-slate-700 last:border-b-0"
                          >
                            <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{job.title}</p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              ${Number(job.price).toLocaleString('es-AR')}
                              {job.location && ` · ${job.location}`}
                              {job.category && ` · ${job.category}`}
                            </p>
                          </button>
                        ))
                      ) : (
                        <p className="text-sm text-slate-500 text-center py-4">Los trabajos nuevos aparecen acá: volvé en un rato</p>
                      )}
                    </div>
                  )}

                  {/* Message Input */}
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                      {t('chat.message')} {!selectedJob && <span className="text-slate-400">(requerido)</span>}
                    </label>
                    <textarea
                      value={newConversationMessage}
                      onChange={(e) => setNewConversationMessage(e.target.value)}
                      placeholder={t('chat.messagePlaceholder', 'Escribí tu mensaje...')}
                      rows={3}
                      className="w-full px-4 py-2.5 bg-slate-100 dark:bg-slate-700 border-none rounded-lg text-sm text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 resize-none"
                    />
                  </div>
                </>
              )}
            </div>

            {/* Modal Footer */}
            {selectedUser && (
              <div className="p-4 border-t border-slate-200 dark:border-slate-700">
                <button
                  onClick={handleCreateConversation}
                  disabled={creatingConversation || (!newConversationMessage.trim() && !selectedJob)}
                  className="w-full py-2.5 bg-sky-500 hover:bg-sky-600 disabled:bg-slate-300 dark:disabled:bg-slate-600 text-white rounded-lg font-medium transition-colors disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {creatingConversation ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <>
                      <Send className="h-4 w-4" />
                      {t('chat.sendMessage')}
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
