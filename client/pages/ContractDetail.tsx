import { useEffect, useState, useCallback, useRef } from "react";
import { getImageUrl } from '@/utils/imageUrl';
import { useParams, useNavigate, Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/useAuth";
import { useSocket, useEventoEnVivo } from "@/hooks/useSocket";
import SituacionDeLaOperacion from "@/components/SituacionDeLaOperacion";
import { api } from "@/lib/api";
import { paymentApi, Payment } from "@/lib/paymentApi";
import ContractExtensionRequest from "@/components/contracts/ContractExtensionRequest";
import SolicitudesDeCambioCard from "@/components/contracts/SolicitudesDeCambioCard";
import ContractExtensionApproval from "@/components/contracts/ContractExtensionApproval";
import TaskClaimModal from "@/components/contracts/TaskClaimModal";
import TaskClaimResponse from "@/components/contracts/TaskClaimResponse";
import TaskEvidenceUploadModal from "@/components/contracts/TaskEvidenceUploadModal";
import DailyLogPanel from "@/components/contracts/DailyLogPanel";
import FotosDeEntrega, { SelectorDeFotos, subirFotosDeEntrega } from "@/components/contracts/FotosDeEntrega";
import EmergencyButton from "@/components/contracts/EmergencyButton";
import ContractReviewsPanel from "@/components/contracts/ContractReviewsPanel";
import CompartirContrato from "@/components/contracts/CompartirContrato";
import TrabajadorNoDisponible from "@/components/contracts/TrabajadorNoDisponible";
import ConfirmModal from "@/components/ui/ConfirmModal";
import { requestPostWorkRatingCheck } from "@/utils/postWorkRating";
import {
  ArrowLeft,
  Calendar,
  DollarSign,
  User,
  Users,
  Clock,
  CheckCircle,
  AlertCircle,
  MessageCircle,
  Flag,
  Key,
  Copy,
  Wifi,
  WifiOff,
  ClipboardList,
  Camera,
  Briefcase,
  LifeBuoy,
} from "lucide-react";
import { rutaParaReportar } from "../../shared/tickets/reportes";
import { usePermissions } from "@/hooks/usePermissions";
import OrdenDePago from "@/components/pagos/OrdenDePago";
import BotonReclamo from "@/components/pagos/BotonReclamo";
import AvisoDeRetornoDePago from "@/components/pagos/AvisoDeRetornoDePago";
import LiquidacionDelPago from "@/components/LiquidacionDelPago";
import HuboProblemas, { AvisoDeProblemaAbierto } from "@/components/contracts/HuboProblemas";
import EstadoDeConfirmaciones from "@/components/contracts/EstadoDeConfirmaciones";
import CodigoDeEmparejamiento from "@/components/contracts/CodigoDeEmparejamiento";
import RecordatorioDeConfirmacion from "@/components/contracts/RecordatorioDeConfirmacion";
import AntesYDespues from "../components/momentos/AntesYDespues";
import { ConsultaAbiertaDelContrato } from "../components/OfertasYaHechas";
import { instanteDeLoEscrito, valorDelCampoLocal } from "../../shared/fechas/horaLocal";
import CambioDePresupuestoEnCurso from "../components/jobs/CambioDePresupuestoEnCurso";
import { textoDeAceptacion } from "../../shared/contratos/aceptacion";
import { sePuedeDarPorTerminado } from "../../shared/jobs/coherenciaDeEstados";
import { textoDeLaPartePorPlazasSinCubrir } from "../../shared/jobs/plazasSinCubrir";
import { AVISO_DEL_COBRO_PARA_QUIEN_TRABAJA } from "../../shared/pagos/cobroEnEspera";
import { AVISO_DEL_INICIO_PARA_QUIEN_CONTRATA, AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA, AVISO_DE_EMPEZAR_ANTES, AVISO_DE_FINALIZAR_ANTES, DESCRIPCION_DEL_EMPAREJAMIENTO, MINUTOS_DE_ESPERA_PARA_EMPEZAR, sePuedeEmpezarAntes, terminaAntesDeLaHora, textoDeTerminar, confirmacionDelFin } from "../../shared/contratos/inicioYFinDelContrato";

/**
 * El contrato. Con `embebido` vive DENTRO de la vista del trabajo (pedido del dueño, 2026-11-22): no repite lo que el trabajo ya muestra (título, partes, detalles del pago, fechas)
 * y deja lo que se hace en el contrato: control diario, fotos de entrega, reclamar tareas, emergencia, compartir, confirmar, cambios y pagos.
 */
export default function ContractDetail({ embebido = false, contratoId, alConfirmar, firma, alVer }: {
  embebido?: boolean;
  contratoId?: string;
  /** Dentro de la vista del trabajo: ella dice QUÉ se confirmó y pide la puntuación. */
  alConfirmar?: (info: { completado: boolean }) => void;
  /**
   * Señal de la vista del trabajo: cuando CAMBIA (alguien confirmó desde otro botón de la pantalla, llegó una novedad, el sondeo vio otra cosa), el contrato se vuelve a pedir.
   * Sin esto la tarjeta «Estado del contrato» quedaba en «Esperando confirmación» con el resto de la pantalla ya en «Completado» (pedido del dueño, 2026-12-05).
   */
  firma?: string;
  /** Lo que ESTE contrato dice cada vez que se carga: la vista del trabajo lo compara con lo suyo y, si no coincide, también se actualiza. */
  alVer?: (estado: { id: string; status: string; clientConfirmed: boolean; doerConfirmed: boolean }) => void;
} = {}) {
  const { id: idDeLaRuta } = useParams<{ id: string }>();
  const id = contratoId ?? idDeLaRuta;
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isConnected, registerContractUpdateHandler } = useSocket();
  const { hasPermission, PERMISSIONS } = usePermissions();
  const [contract, setContract] = useState<any>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingChat, setLoadingChat] = useState(false);
  const [pairingCode, setPairingCode] = useState("");
  const [loadingPairing, setLoadingPairing] = useState(false);
  const [pairingMessage, setPairingMessage] = useState("");
  const [pairingFailed, setPairingFailed] = useState(false);

  // Single dialog slot replacing native confirm()/alert().
  // `acknowledge: true` renders it as a plain OK notice.
  const [dialog, setDialog] = useState<{
    tone: 'danger' | 'warning' | 'info' | 'success';
    title: string;
    message: string;
    confirmLabel?: string;
    onConfirm?: () => void;
    acknowledge?: boolean;
  } | null>(null);
  const notify = (message: string, tone: 'danger' | 'success' = 'danger') =>
    setDialog({ tone, title: t(tone === 'success' ? 'common.important' : 'common.attention', tone === 'success' ? 'Listo' : 'Atención'), message, acknowledge: true });
  const [showExtensionForm, setShowExtensionForm] = useState(false);
  const [showTaskClaimModal, setShowTaskClaimModal] = useState(false);
  const [showEvidenceModal, setShowEvidenceModal] = useState(false);
  const [allContracts, setAllContracts] = useState<any[]>([]);
  const [loadingAllContracts, setLoadingAllContracts] = useState(false);
  // La función vive en una referencia para que cambiarla no vuelva a pedir el contrato.
  const alVerRef = useRef(alVer);
  alVerRef.current = alVer;

  const loadContract = useCallback(async () => {
    try {
      const response = await api.get(`/contracts/${id}`);
      // API returns { success: true, contract: {...} }
      const cargado = response.contract || response;
      setContract(cargado);
      if (cargado?.id) {
        alVerRef.current?.({ id: String(cargado.id), status: String(cargado.status), clientConfirmed: !!cargado.clientConfirmed, doerConfirmed: !!cargado.doerConfirmed });
      }
    } catch (error) {
      console.error("Error loading contract:", error);
    } finally {
      setLoading(false);
    }
  }, [id]);

  const loadPayments = useCallback(async () => {
    try {
      const result = await paymentApi.getContractPayments(id!);
      setPayments(result);
    } catch (error) {
      console.error("Error loading payments:", error);
    }
  }, [id]);

  // Load all contracts for multi-worker jobs
  const loadAllContracts = useCallback(async (jobId: string) => {
    if (!jobId) return;
    setLoadingAllContracts(true);
    try {
      const response = await api.get(`/contracts/all-by-job/${jobId}`);
      // API returns { success: true, contracts: [...] } directly (not response.data)
      if (response.success && response.contracts) {
        setAllContracts(response.contracts);
      }
    } catch (error) {
      console.error("Error loading all contracts:", error);
    } finally {
      setLoadingAllContracts(false);
    }
  }, []);

  useEffect(() => {
    if (id) {
      loadContract();
      loadPayments();
    }
  }, [id, loadContract, loadPayments]);

  // La vista del trabajo avisa que algo cambió (otra tarjeta confirmó, llegó una novedad, el sondeo vio otra cosa): se vuelve a pedir.
  // La primera vez no cuenta: el contrato ya se pidió al montar.
  const firmaAnterior = useRef(firma);
  useEffect(() => {
    if (firma === undefined || firma === firmaAnterior.current) return;
    firmaAnterior.current = firma;
    if (id) {
      loadContract();
      loadPayments();
    }
  }, [firma, id, loadContract, loadPayments]);

  // Load all contracts when contract is loaded (for multi-worker jobs)
  useEffect(() => {
    if (contract?.jobId || contract?.job) {
      // Handle both Sequelize (job relation) and raw ID formats
      const jobId = contract.job?.id || (typeof contract.jobId === 'object' ? contract.jobId.id || contract.jobId.id : contract.jobId);
      if (jobId) {
        loadAllContracts(jobId);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contract?.jobId, loadAllContracts]);

  // Register socket handler for real-time contract updates
  useEffect(() => {
    const handler = (data: any) => {
      // Only reload if this is the same contract
      if (data.contractId === id) {
        loadContract();
        loadPayments();
      }
    };
    return registerContractUpdateHandler(handler);
  }, [id, loadContract, loadPayments, registerContractUpdateHandler]);

  // Volvió la conexión después de un corte: se vuelve a pedir el contrato y sus pagos.
  useEventoEnVivo('socket:reconectado', () => {
    loadContract();
    loadPayments();
  });

  // Un pago o el trabajo que cambian (por ejemplo: le pagaron al trabajador) cambian lo que dice la situación.
  useEventoEnVivo(['payment:updated', 'job:updated'], () => {
    loadContract();
    loadPayments();
  });

  const handleReleaseEscrow = (paymentId: string) => {
    setDialog({
      tone: 'warning',
      title: t('contracts.releasePayment', 'Liberar pago'),
      message: t('contracts.confirmReleaseEscrow', 'Are you sure you want to release the escrow payment?'),
      onConfirm: () => doReleaseEscrow(paymentId),
    });
  };

  const doReleaseEscrow = async (paymentId: string) => {
    try {
      await paymentApi.releaseEscrow(paymentId);
      setDialog(null);
      notify(t('contracts.paymentReleasedSuccess', 'Payment released successfully'), 'success');
      loadPayments();
      loadContract();
    } catch (error: any) {
      notify(`Error: ${error.message}`);
    }
  };

  const handleOpenChat = async () => {
    if (!id || loadingChat) return;

    setLoadingChat(true);
    try {
      const response = await api.get(`/chat/contract/${id}`);
      if (response.success && response.data?.id) {
        // Navigate to chat with conversation ID
        navigate(`/messages/${response.data.id}`);
      }
    } catch (error) {
      console.error("Error opening chat:", error);
      notify(t('contracts.errorOpeningChat', 'Error opening chat. Please try again.'));
    } finally {
      setLoadingChat(false);
    }
  };

  const [acceptingContract, setAcceptingContract] = useState(false);
  // Cuando administración aprueba el contrato ("ready"), las dos partes lo aceptan; recién ahí pasa a "accepted".
  const handleAcceptContract = async () => {
    if (!id || acceptingContract) return;
    setAcceptingContract(true);
    try {
      const response = await api.put(`/contracts/${id}/accept`);
      if (response.success) {
        notify(response.message || t('contracts.contractAcceptedNotice', 'Aceptaste el contrato.'), 'success');
        loadContract();
      }
    } catch (error: any) {
      notify(error.message || t('contracts.errorAcceptingContract', 'No se pudo aceptar el contrato.'));
    } finally {
      setAcceptingContract(false);
    }
  };

  const handleGeneratePairingCode = async () => {
    if (!id) return;

    setLoadingPairing(true);
    setPairingMessage("");
    try {
      const response = await api.post(`/contracts/${id}/generate-pairing`);
      if (response.success) {
        setPairingMessage(t('contracts.pairingCodeGenerated', 'Code generated successfully'));
        loadContract(); // Reload to get the new code
      }
    } catch (error: any) {
      setPairingMessage(error.message || t('contracts.errorGeneratingCode', 'Error generating code'));
    } finally {
      setLoadingPairing(false);
    }
  };

  /** Lo que dice el indicador de quien no escribió el código: «Pendiente» solo mientras el contrato todavía puede emparejarse. */
  const estadoSinEmparejar = (estado?: string) =>
    ['pending', 'ready', 'accepted'].includes(String(estado))
      ? t('contracts.pending', 'Pendiente')
      : 'Sin código (el trabajo empezó solo)';

  const handleConfirmPairing = async () => {
    if (!id || !pairingCode) return;

    setLoadingPairing(true);
    setPairingMessage("");
    try {
      const response = await api.post(`/contracts/${id}/confirm-pairing`, {
        code: pairingCode.toUpperCase()
      });
      if (response.success) {
        // Con el contrato ya iniciado el servidor no registra nada: decir «¡Código confirmado!» dejaba los dos indicadores en
        // «Pendiente» sin explicación (informe UX 2026-12-05, hallazgo 20). Se dice lo que de verdad pasó.
        if ((response as any).alreadyStarted) {
          setPairingMessage('El trabajo ya está en curso: empezó solo a la hora pactada, así que el código no hacía falta y no se registró como emparejamiento.');
        } else {
          setPairingMessage((response as any).message || t('contracts.pairingCodeConfirmed', 'Code confirmed successfully!'));
        }
        setPairingCode("");
        loadContract();
      }
    } catch (error: any) {
      const msg = error.message || t('contracts.errorConfirmingCode', 'Error confirming code');
      setPairingMessage(msg);
      if (msg.toLowerCase().includes('incorrecto') || msg.toLowerCase().includes('expirado')) {
        setPairingFailed(true);
      }
    } finally {
      setLoadingPairing(false);
    }
  };

  const handleForceStartPairing = () => {
    if (!id) return;
    setDialog({
      tone: 'warning',
      title: 'Empezar el trabajo',
      message: '¿Confirmás que estás en el lugar y querés empezar el trabajo? Se registra tu presencia y el trabajo empieza cuando la otra parte también confirme. La hora de fin pactada no cambia.',
      onConfirm: doForceStartPairing,
    });
  };

  const doForceStartPairing = async () => {
    setDialog(null);
    setLoadingPairing(true);
    setPairingMessage('');
    try {
      const response = await api.post(`/contracts/${id}/force-start-pairing`);
      if (response.success) {
        setPairingMessage(response.message);
        setPairingFailed(false);
        loadContract();
      }
    } catch (error: any) {
      setPairingMessage(error.message || 'Error al iniciar');
    } finally {
      setLoadingPairing(false);
    }
  };

  const handleCopyCode = () => {
    if (contract?.pairingCode) {
      navigator.clipboard.writeText(contract.pairingCode);
      setPairingMessage(t('contracts.codeCopied', 'Code copied to clipboard'));
      setTimeout(() => setPairingMessage(""), 3000);
    }
  };

  // Handle work confirmation
  const [confirmingWork, setConfirmingWork] = useState(false);
  const [showConfirmationSuccessModal, setShowConfirmationSuccessModal] = useState(false);
  // Confirmation hour proposal state
  const [showHoursForm, setShowHoursForm] = useState(false);
  const [proposedStart, setProposedStart] = useState('');
  const [proposedEnd, setProposedEnd] = useState('');
  const [confirmationNotes, setConfirmationNotes] = useState('');
  // Fotos de cómo quedó el trabajo, que se ofrecen al tocar «terminé» (opcional; se suben antes de confirmar).
  const [fotosAlTerminar, setFotosAlTerminar] = useState<File[]>([]);
  // Rejection state
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');

  const handleProposeHours = async () => {
    if (!id || !proposedStart || !proposedEnd) {
      notify(t('contracts.mustIndicateStartEnd', 'You must indicate start and end times'));
      return;
    }
    if (new Date(proposedEnd) <= new Date(proposedStart)) {
      notify(t('contracts.endMustBeAfterStart', 'End time must be after start time'));
      return;
    }

    setConfirmingWork(true);
    try {
      // Las fotos van primero: la otra parte las ve cuando le llega el aviso de que terminó. Si no se pueden subir, no se confirma y se puede reintentar.
      if (fotosAlTerminar.length > 0) {
        try {
          await subirFotosDeEntrega(id, fotosAlTerminar);
          setFotosAlTerminar([]);
        } catch (errorDeFotos: any) {
          notify(errorDeFotos?.message || t('contracts.fotosDeEntrega.error', 'No se pudieron subir las fotos. Probá de nuevo o confirmá sin fotos.'));
          setConfirmingWork(false);
          return;
        }
      }
      const response = await api.post(`/contracts/${id}/confirm`, {
        proposedStartTime: instanteDeLoEscrito(proposedStart),
        proposedEndTime: instanteDeLoEscrito(proposedEnd),
        notes: confirmationNotes || undefined,
      });
      if (response.success) {
        setShowHoursForm(false);
        if (alConfirmar) {
          alConfirmar({ completado: response.contract?.status === 'completed' });
        } else {
          setShowConfirmationSuccessModal(true);
          if (response.contract?.status === 'completed') {
            // La puntuación post-trabajo es obligatoria: la pide el portero
            requestPostWorkRatingCheck();
          }
        }
        loadContract();
      }
    } catch (error: any) {
      notify(error.message || t('contracts.errorConfirming', 'Error confirming'));
    } finally {
      setConfirmingWork(false);
    }
  };

  const handleConfirmCompletion = () => {
    if (!id) return;
    const textos = confirmacionDelFin({ soyQuienTrabaja: !!isDoer, laOtraParteConfirmo: isDoer ? !!contract?.clientConfirmed : !!contract?.doerConfirmed });
    const monto = Number(contract?.price) || 0;
    setDialog({
      tone: 'success',
      title: textos.titulo,
      message: `${t('contracts.confirmHoursCorrect', 'Do you confirm that the reported hours are correct and the work was completed?')} ${textos.efecto}${!isDoer && contract?.doerConfirmed && monto > 0 ? ` Monto que se libera: $${monto.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.` : ''}`,
      confirmLabel: textos.boton,
      onConfirm: doConfirmCompletion,
    });
  };

  const doConfirmCompletion = async () => {
    setDialog(null);
    setConfirmingWork(true);
    try {
      const response = await api.post(`/contracts/${id}/confirm`);
      if (response.success) {
        if (alConfirmar) {
          alConfirmar({ completado: response.contract?.status === 'completed' });
        } else {
          setShowConfirmationSuccessModal(true);
          if (response.contract?.status === 'completed') {
            // La puntuación post-trabajo es obligatoria: la pide el portero
            requestPostWorkRatingCheck();
          }
        }
        loadContract();
        if (contract?.job?.id || contract?.jobId) {
          const jobId = contract.job?.id || contract.jobId;
          if (jobId) loadAllContracts(jobId);
        }
      }
    } catch (error: any) {
      notify(error.message || t('contracts.errorConfirmingCompletion', 'Error confirming work completion'));
    } finally {
      setConfirmingWork(false);
    }
  };

  const handleRejectConfirmation = async () => {
    if (!id || !rejectionReason.trim()) {
      notify(t('contracts.mustProvideRejectionReason', 'You must provide a rejection reason'));
      return;
    }

    setConfirmingWork(true);
    try {
      const response = await api.post(`/contracts/${id}/reject-confirmation`, {
        reason: rejectionReason.trim(),
      });
      if (response.success) {
        setShowRejectModal(false);
        notify(t('contracts.confirmationRejectedDisputeCreated', 'Confirmation rejected. A dispute has been created automatically.'), 'success');
        loadContract();
      }
    } catch (error: any) {
      notify(error.message || t('contracts.errorRejecting', 'Error rejecting'));
    } finally {
      setConfirmingWork(false);
    }
  };

  const getTimeUntilStart = () => {
    if (!contract?.startDate) return null;
    const now = new Date();
    const startDate = new Date(contract.startDate);
    const hoursUntilStart = (startDate.getTime() - now.getTime()) / (1000 * 60 * 60);
    return hoursUntilStart;
  };

  const canGeneratePairingCode = () => {
    if (!contract) return false;
    const hoursUntilStart = getTimeUntilStart();
    return (
      contract.status === 'accepted' &&
      contract.termsAcceptedByClient &&
      contract.termsAcceptedByDoer &&
      hoursUntilStart !== null &&
      hoursUntilStart <= 24 &&
      hoursUntilStart > -MINUTOS_DE_ESPERA_PARA_EMPEZAR / 60 &&
      !contract.pairingCode
    );
  };

  const shouldShowPairingSection = () => {
    if (!contract) return false;

    // Show if both parties accepted and:
    // 1. We're within 24 hours before start (for generation)
    // 2. OR a code has been generated (show until contract ends)
    const hoursUntilStart = getTimeUntilStart();
    const bothAccepted = contract.termsAcceptedByClient && contract.termsAcceptedByDoer;

    if (!bothAccepted) return false;

    // If code already exists, show it until contract is completed/cancelled
    if (contract.pairingCode) {
      return ['accepted', 'in_progress'].includes(contract.status);
    }

    // If no code yet, only show if within 24 hours before start
    // (sigue valiendo durante los minutos de espera después de la hora de inicio: dentro de ese tiempo todavía se pueden emparejar)
    return (
      contract.status === 'accepted' &&
      hoursUntilStart !== null &&
      hoursUntilStart <= 24 &&
      hoursUntilStart > -MINUTOS_DE_ESPERA_PARA_EMPEZAR / 60
    );
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "completed":
        return "bg-green-100 text-green-800";
      case "in_progress":
        return "bg-blue-100 text-blue-800";
      case "accepted":
        return "bg-sky-100 text-sky-800";
      case "pending":
        return "bg-yellow-100 text-yellow-800";
      case "cancelled":
      case "rejected":
        return "bg-red-100 text-red-800";
      default:
        return "bg-gray-100 text-gray-800";
    }
  };

  const getPaymentStatusColor = (status: string) => {
    switch (status) {
      case "completed":
        return "bg-green-100 text-green-800";
      case "escrow":
      case "held":
      case "held_escrow":
        return "bg-yellow-100 text-yellow-800";
      case "pending":
        return "bg-blue-100 text-blue-800";
      case "pending_payout":
      case "released": // Legacy - treat as pending_payout
        return "bg-orange-100 text-orange-800";
      case "refunded":
        return "bg-red-100 text-red-800";
      default:
        return "bg-gray-100 text-gray-800";
    }
  };

  // El estado se guarda en inglés; a la persona se le muestra con el texto de `contracts.status.*`.
  const getStatusLabel = (status: string) => t(`contracts.status.${status}`, status);

  const getPaymentStatusLabel = (status: string) => {
    const labels: Record<string, { key: string; fallback: string }> = {
      pending: { key: 'contracts.paymentStatus.pending', fallback: 'Pending' },
      held_escrow: { key: 'contracts.paymentStatus.heldEscrow', fallback: 'In Escrow' },
      escrow: { key: 'contracts.paymentStatus.escrow', fallback: 'In Escrow' },
      pending_payout: { key: 'contracts.paymentStatus.pendingPayout', fallback: 'Payment in progress' },
      held: { key: 'contracts.paymentStatus.held', fallback: 'In escrow' },
      released: { key: 'contracts.paymentStatus.released', fallback: 'Released' },
      completed: { key: 'contracts.paymentStatus.completed', fallback: 'Paid' },
      refunded: { key: 'contracts.paymentStatus.refunded', fallback: 'Refunded' },
    };
    const entry = labels[status];
    return entry ? t(entry.key, entry.fallback) : status;
  };

  if (loading) {
    return (
      <div className={embebido ? 'flex items-center justify-center py-10' : 'flex items-center justify-center min-h-screen'}>
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-sky-600"></div>
      </div>
    );
  }

  if (!contract) {
    if (embebido) return <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400" data-testid="contrato-embebido-no-cargo">No pudimos cargar el contrato. Actualizá la pantalla para volver a intentarlo.</p>;
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-gray-900">{t('contracts.notFound', 'Contract not found')}</h2>
          <button
            onClick={() => navigate("/")}
            className="mt-4 text-sky-600 hover:text-sky-700"
          >
            {t('common.backToHome', 'Back to home')}
          </button>
        </div>
      </div>
    );
  }

  // Handle both Sequelize (client/doer relations) and raw ID formats
  const isClient = (contract.client?.id || contract.clientId) === (user?.id);
  const isDoer = (contract.doer?.id || contract.doerId) === (user?.id);
  // Embebido en el trabajo, el botón de confirmar de ARRIBA aparece recién con la hora de fin (quien contrató) o 5 minutos antes (quien trabaja): hasta
  // entonces el de esta tarjeta es el único. Esconderlo siempre dejaba a quien contrató sin botón al «Finalizar antes» (lo encontró el recorrido F22).
  const botonDeConfirmarYaEstaArriba = embebido && (isClient
    ? sePuedeDarPorTerminado(contract.endDate, contract)
    : isDoer && !!contract.endDate && Date.now() >= new Date(contract.endDate).getTime() - 5 * 60_000);
  const escrowPayment = payments.find((p) => p.status === "held_escrow");
  // Antes de la hora de fin el botón de terminar se llama «Finalizar antes» (regla del dueño, 2026-12-05): las dos partes confirman y no se mueve nada más.
  const puedeEmpezarAntesElTrabajo =
    (isClient || isDoer) && contract.status === 'accepted' && !!(contract.termsAcceptedByClient && contract.termsAcceptedByDoer) && !!contract.startDate && sePuedeEmpezarAntes(contract.startDate);
  const finalizaAntes = terminaAntesDeLaHora((contract as { job?: { endDateFlexible?: boolean } }).job?.endDateFlexible ? null : contract.endDate);

  // Debug log to help troubleshoot
  console.log('📊 Contract Data:', {
    status: contract.status,
    endDate: contract.endDate,
    hasClient: !!contract.client,
    hasDoer: !!contract.doer,
    clientName: contract.client?.name,
    doerName: contract.doer?.name,
    price: contract.price,
    isClient,
    isDoer,
    clientConfirmed: contract.clientConfirmed,
    doerConfirmed: contract.doerConfirmed,
  });

  return (
    <>
      {!embebido && (
        <Helmet>
          <title>{t('contracts.titlePage', 'Contract')} - {contract.title || t('contracts.detail', 'Detail')} - Do</title>
        </Helmet>
      )}

      <div className={embebido ? '' : 'min-h-screen bg-gray-50 dark:bg-slate-900 py-8'} data-testid={embebido ? 'contrato-embebido' : undefined}>
        <div className={embebido ? '' : 'max-w-6xl mx-auto px-4 sm:px-6 lg:px-8'}>
          {/* Back Button - Only visible on mobile */}
          <button
            onClick={() => navigate(-1)}
            className={`flex items-center gap-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-6 md:hidden ${embebido ? 'hidden' : ''}`}
          >
            <ArrowLeft className="h-5 w-5" />
            {t('common.back', 'Back')}
          </button>

          {/* Un cambio de presupuesto pendiente se responde también desde el contrato (dentro del trabajo lo muestra el trabajo). */}
          {!embebido && user && (
            <CambioDePresupuestoEnCurso jobId={String(contract.job?.id || (typeof contract.jobId === 'object' ? contract.jobId?.id : contract.jobId) || '')} alCambiar={loadContract} className="mb-6" />
          )}

          {/* Al volver de pagar en Mercado Pago (?pago=ok): confirma, espera y avisa qué sigue. */}
          <AvisoDeRetornoDePago
            confirmado={["pending_verification", "held_escrow", "held", "escrow", "pending_payout", "released", "completed"].includes(contract.paymentStatus)}
            onActualizar={loadContract}
            textoConfirmado={
              contract.paymentMode === "on_completion"
                ? "El pago de la orden quedó confirmado."
                : "Tu pago quedó registrado y está pendiente de que un administrador lo verifique; te avisamos apenas pase a garantía."
            }
          />

          {/* Header */}
          <div className={embebido ? 'mb-6' : 'bg-white dark:bg-slate-800 rounded-lg shadow p-6 mb-6'}>
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className={embebido ? 'hidden' : 'min-w-0'}>
                <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white mb-2 break-words">
                  {contract.job?.title || contract.jobId?.title || t('contracts.contract', 'Contract')}
                </h1>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-gray-600 dark:text-gray-400">
                  {/* Una sola etiqueta para el estado: la situación en palabras. El estado crudo del contrato queda solo si no vino la situación (decía «Pendiente» al lado de «Por empezar»). */}
                  {!(contract as any).situacion && (
                    <span
                      className={`px-3 py-1 rounded-full font-medium ${getStatusColor(
                        contract.status
                      )}`}
                    >
                      {getStatusLabel(contract.status)}
                    </span>
                  )}
                  <SituacionDeLaOperacion situacion={(contract as any).situacion} conExplicacion />
                  <span
                    className={`px-3 py-1 rounded-full font-medium ${getPaymentStatusColor(
                      contract.paymentStatus
                    )}`}
                  >
                    {t('contracts.payment', 'Payment')}: {getPaymentStatusLabel(contract.paymentStatus)}
                  </span>
                  {isConnected ? (
                    <span className="flex items-center gap-1 text-green-600">
                      <Wifi className="h-4 w-4" />
                      <span className="text-xs">{t('contracts.realtime', 'Real-time')}</span>
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-gray-400">
                      <WifiOff className="h-4 w-4" />
                      <span className="text-xs">{t('contracts.offline', 'Offline')}</span>
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link
                  to={`/jobs/${contract.job?.id || contract.jobId?.id || contract.jobId}`}
                  className={`${embebido ? 'hidden' : 'flex'} items-center gap-2 px-6 py-3 bg-sky-600 text-white rounded-lg hover:bg-sky-700 dark:bg-sky-700 dark:hover:bg-sky-600 transition font-semibold shadow-sm`}
                  title={t('contracts.viewAssociatedJob', 'View the job associated with this contract')}
                >
                  <Briefcase className="h-5 w-5" />
                  {t('contracts.viewJob', 'View Job')}
                </Link>
                <button
                  onClick={handleOpenChat}
                  disabled={loadingChat}
                  className="flex items-center gap-2 px-6 py-3 bg-white dark:bg-slate-800 border-2 border-sky-600 text-sky-600 dark:text-sky-400 rounded-lg hover:bg-sky-50 dark:hover:bg-slate-700 transition font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                  title={t('contracts.openChatTooltip', 'Open chat to communicate with the other party of the contract')}
                >
                  <MessageCircle className="h-5 w-5" />
                  {loadingChat ? t('common.loading', 'Loading...') : t('contracts.chat', 'Chat')}
                </button>
                {hasPermission(PERMISSIONS.DISPUTE_CREATE) && ['in_progress', 'completed', 'awaiting_confirmation'].includes(contract?.status || '') && (
                  /*
                    El botón se apaga solo cuando el contrato es de los que se
                    pagan al terminar y todavía no hay pago confirmado. En los
                    contratos con protección se comporta como siempre.
                  */
                  <BotonReclamo
                    contrato={contract}
                    esCliente={isClient}
                    onReclamar={() => navigate(`/disputes/new?contractId=${id}`)}
                    onIrAPagar={() => {
                      document
                        .getElementById('orden-de-pago')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }}
                  />
                )}
              </div>
            </div>
          </div>

          {/*
            Soporte: SIEMPRE se puede reportar un problema o dejar una sugerencia, sea cual sea el estado del contrato (pendiente, cancelado, rechazado, en
            disputa, terminado...). El reclamo con intervención de DOAPP es otra cosa y depende del estado y del pago; esto no depende de nada.
          */}
          <div className="mb-6 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm dark:border-slate-700 dark:bg-slate-800">
            <span className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
              <LifeBuoy className="h-4 w-4" aria-hidden="true" />
              ¿Algo no anda bien, o tenés una idea?
            </span>
            <Link
              to={rutaParaReportar({ sobre: 'contrato', contratoId: contract.id, trabajoId: contract.job?.id || contract.jobId?.id || contract.jobId, nombre: contract.job?.title || contract.jobId?.title })}
              className="font-semibold text-sky-600 hover:underline dark:text-sky-400"
            >
              Escribir a soporte sobre este contrato
            </Link>
            <ConsultaAbiertaDelContrato contractId={String(contract.id)} token={localStorage.getItem("token")} />
            {(isClient ? contract.doer?.id : contract.client?.id) && (
              <Link
                to={rutaParaReportar({ sobre: 'usuario', usuarioId: isClient ? contract.doer?.id : contract.client?.id, contratoId: contract.id, nombre: isClient ? contract.doer?.name : contract.client?.name })}
                className="font-semibold text-sky-600 hover:underline dark:text-sky-400"
              >
                Reportar a {(isClient ? contract.doer?.name : contract.client?.name) || 'la otra persona'}
              </Link>
            )}
          </div>

          {/*
            Pago al terminar. El propio panel decide si dibujarse: consulta el
            modo del contrato y no aparece en los que tienen protección, que
            son la enorme mayoría.
          */}
          <div id="orden-de-pago">
            <OrdenDePago
              contractId={contract.id}
              estadoDelContrato={contract.status}
              esCliente={isClient}
              className="mb-6"
            />
          </div>

          {/* Contract Details */}
          <div className={`grid grid-cols-1 gap-6 mb-6 ${embebido ? '' : 'md:grid-cols-2'}`}>
            <div className={`bg-white dark:bg-slate-800 rounded-lg shadow p-6 border-2 border-green-500 ${embebido ? 'hidden' : ''}`}>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <User className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                {t('contracts.contractParties', 'Contract Parties')}
              </h2>
              <div className="space-y-3">
                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400">{t('contracts.client', 'Client')}</p>
                  {contract.client?.id ? (
                    <Link
                      to={`/profile/${contract.client.id}`}
                      className="font-medium text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 hover:underline"
                    >
                      {contract.client.name}
                    </Link>
                  ) : (
                    <p className="font-medium text-gray-900 dark:text-white">
                      {contract.client?.name || "N/A"}
                    </p>
                  )}
                  {/* Si aceptó el fin del trabajo (lo ven las dos partes; pedido del dueño, 2026-11-21) */}
                  {(isClient || isDoer) && (
                    <EstadoDeConfirmaciones className="mt-1.5" mostrar="cliente" terminoElTrabajador={!!contract.doerConfirmed} acepto={!!contract.clientConfirmed} />
                  )}
                </div>
                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400">{t('contracts.provider', 'Provider')}</p>
                  {contract.doer?.id ? (
                    <Link
                      to={`/profile/${contract.doer.id}`}
                      className="font-medium text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 hover:underline"
                    >
                      {contract.doer.name}
                    </Link>
                  ) : (
                    <p className="font-medium text-gray-900 dark:text-white">
                      {contract.doer?.name || "N/A"}
                    </p>
                  )}
                  {/* Si terminó el trabajo y si hay un reclamo */}
                  {(isClient || isDoer) && (
                    <EstadoDeConfirmaciones className="mt-1.5" mostrar="trabajador" terminoElTrabajador={!!contract.doerConfirmed} acepto={!!contract.clientConfirmed} disputeId={(contract as any).disputeId} />
                  )}
                </div>
              </div>
            </div>

            <div className={`bg-white dark:bg-slate-800 rounded-lg shadow p-6 border-2 border-green-500 ${embebido ? 'hidden' : ''}`}>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <DollarSign className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                {t('contracts.paymentDetails', 'Payment Details')}
              </h2>
              <div className="space-y-3">
                <div className="flex justify-between">
                  <span className="text-gray-600 dark:text-gray-400">{t('contracts.price', 'Price')}:</span>
                  <span className="font-semibold text-gray-900 dark:text-white">${Number(contract.price || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                {(() => {
                  // El trabajo empezó con menos personas: el presupuesto de las plazas vacías se repartió y el precio de partida cambió (regla del 2026-12-10).
                  const historia = (contract as any).priceModificationHistory;
                  const reparto = Array.isArray(historia) ? [...historia].reverse().find((x: any) => String(x?.reason || '').startsWith('plazas_sin_cubrir')) : null;
                  return reparto ? (
                    <p className="text-xs text-slate-600 dark:text-slate-300" data-testid="parte-por-plazas-sin-cubrir">
                      {textoDeLaPartePorPlazasSinCubrir(Number(reparto.previousPrice) || 0, Number(reparto.newPrice) || 0)}
                    </p>
                  ) : null;
                })()}
                <div className="flex justify-between">
                  <span className="text-gray-600 dark:text-gray-400">{t('contracts.commission', 'Commission')}:</span>
                  <span className="font-semibold text-gray-900 dark:text-white">${Number(contract.commission || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between border-t dark:border-gray-700 pt-2">
                  <span className="font-semibold text-gray-900 dark:text-white">{t('contracts.total', 'Total')}:</span>
                  <span className="font-bold text-sky-600 dark:text-sky-400">
                    ${Number(contract.totalPrice || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
                {contract.escrowEnabled && (
                  <div className="bg-blue-50 dark:bg-blue-900/30 rounded p-2 text-sm text-blue-800 dark:text-blue-300">
                    {t('contracts.protectedWithEscrow', 'Protected with Escrow')}
                  </div>
                )}
                <LiquidacionDelPago liquidacion={(contract as any).liquidacion} rol={isDoer ? 'trabajador' : isClient ? 'cliente' : 'otro'} />
                {/* Tipo de contrato */}
                <div className="flex justify-between border-t dark:border-gray-700 pt-2">
                  <span className="text-gray-600 dark:text-gray-400">{t('contracts.deliveryType', 'Tipo de entrega')}:</span>
                  {contract.job?.singleDelivery !== false ? (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300">
                      {t('contracts.singleDelivery', 'Entrega única')}
                    </span>
                  ) : (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300">
                      {t('contracts.byTasks', 'Por tareas')}
                    </span>
                  )}
                </div>
                {/* Tareas requeridas si es por tareas */}
                {contract.job?.singleDelivery === false && contract.job?.completionRequirements?.length > 0 && (
                  <div className="border-t dark:border-gray-700 pt-2">
                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-1">{t('contracts.tasksToComplete', 'Tareas a completar')}:</p>
                    <ul className="space-y-1">
                      {contract.job.completionRequirements.map((req: string, i: number) => (
                        <li key={i} className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
                          <span className="w-5 h-5 rounded-full bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 text-xs flex items-center justify-center font-bold shrink-0">
                            {i + 1}
                          </span>
                          {req}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            <div className={`bg-white dark:bg-slate-800 rounded-lg shadow p-6 border-2 border-green-500 ${embebido ? 'hidden' : ''}`}>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <Calendar className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                {t('contracts.dates', 'Dates')}
              </h2>
              <div className="space-y-3">
                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400">{t('contracts.startDate', 'Start')}:</p>
                  <p className="font-medium text-gray-900 dark:text-white">
                    {new Date(contract.startDate).toLocaleDateString()}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400">{t('contracts.endDate', 'End')}:</p>
                  <p className="font-medium text-gray-900 dark:text-white">
                    {new Date(contract.endDate).toLocaleDateString()}
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-800 rounded-lg shadow p-6 border-2 border-green-500">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <Clock className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                {t('contracts.contractStatus', 'Contract Status')}
              </h2>
              <div className="space-y-4">
                {/* Estado general del contrato */}
                <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{t('contracts.statusLabel', 'Status')}:</span>
                    <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                      contract.status === 'completed' ? 'bg-green-100 text-green-800' :
                      contract.status === 'in_progress' ? 'bg-blue-100 text-blue-800' :
                      contract.status === 'awaiting_confirmation' ? 'bg-yellow-100 text-yellow-800' :
                      contract.status === 'cancelled' ? 'bg-red-100 text-red-800' :
                      'bg-gray-100 text-gray-800'
                    }`}>
                      {contract.status === 'completed' ? t('contracts.statusCompleted', 'COMPLETED') :
                       contract.status === 'in_progress' ? t('contracts.statusInProgress', 'IN PROGRESS') :
                       contract.status === 'awaiting_confirmation' ? t('contracts.statusAwaitingConfirmation', 'AWAITING CONFIRMATION') :
                       contract.status === 'cancelled' ? t('contracts.statusCancelled', 'CANCELLED') :
                       ['pending', 'ready', 'accepted'].includes(String(contract.status)) ? t('contracts.statusNotStarted', 'POR EMPEZAR') :
                       contract.status === 'disputed' ? t('contracts.statusDisputed', 'EN DISPUTA') :
                       contract.status?.toUpperCase()}
                    </span>
                  </div>
                </div>

                {(isClient || isDoer) && (contract as any).aceptacion && (
                  <p className="text-sm text-slate-700 dark:text-slate-200" data-testid="quien-acepto">
                    {textoDeAceptacion((contract as any).aceptacion, isClient ? 'quien_publico' : 'quien_trabaja')}
                  </p>
                )}

                {/* Aceptación de términos: se aceptan al contratar (el cliente al elegir al trabajador, el trabajador al postularse). */}
                {(() => {
                  // Un contrato que ya empezó o terminó no puede tener los términos sin aceptar: se aceptaron al contratar, aunque el dato viejo no lo diga.
                  const empezo = !['pending', 'ready'].includes(String(contract.status));
                  const clienteAcepto = !!contract.termsAcceptedByClient || empezo;
                  const trabajadorAcepto = !!contract.termsAcceptedByDoer || empezo;
                  const fila = (acepto: boolean, quien: string, cuando: string) => (
                    <div className="flex items-center gap-2">
                      {acepto ? <CheckCircle className="h-5 w-5 text-green-600" /> : <AlertCircle className="h-5 w-5 text-yellow-600" />}
                      <span className="text-sm">{quien}: {acepto ? cuando : t('contracts.pending', 'Pendiente')}</span>
                    </div>
                  );
                  return (
                    <div className="border-t pt-3" data-testid="aceptacion-de-terminos">
                      <p className="text-xs text-gray-500 mb-2 font-medium">{t('contracts.termsAcceptance', 'Aceptación de términos')}</p>
                      <div className="space-y-2">
                        {fila(clienteAcepto, t('contracts.client', 'Cliente'), t('contracts.acceptedOnHiring', 'Aceptó al contratar'))}
                        {fila(trabajadorAcepto, t('contracts.worker', 'Trabajador'), t('contracts.acceptedOnApplying', 'Aceptó al postularse'))}
                      </div>
                      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                        {t('contracts.termsHow', 'Los términos se aceptan al contratar: el cliente al elegir al trabajador y el trabajador al postularse. Eso incluye que las fotos del trabajo se publiquen en DOAPP (Términos, punto 6.8); quien trabajó puede mostrarlas en su perfil. El contrato empieza solo a la hora de inicio, con el pago acreditado: no hace falta que un administrador lo apruebe ni un paso aparte.')}
                      </p>
                      {contract.status === 'ready' && ((isClient && !contract.termsAcceptedByClient) || (isDoer && !contract.termsAcceptedByDoer)) && (
                        <div className="mt-3">
                          <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                            {t('contracts.acceptHint', 'Este contrato es de los anteriores al cambio y todavía tiene la aceptación pendiente. Aceptalo para dejarlo en regla.')}
                          </p>
                          <p className="text-xs text-gray-500 dark:text-gray-400 mb-2" data-testid="aviso-del-inicio">
                            {isDoer ? AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA : AVISO_DEL_INICIO_PARA_QUIEN_CONTRATA}
                          </p>
                          {isDoer && (
                            <p className="text-xs text-gray-500 dark:text-gray-400 mb-2" data-testid="aviso-del-cobro">
                              {AVISO_DEL_COBRO_PARA_QUIEN_TRABAJA}
                            </p>
                          )}
                          <button
                            onClick={handleAcceptContract}
                            disabled={acceptingContract}
                            className="w-full px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {acceptingContract ? t('contracts.accepting', 'Aceptando...') : t('contracts.acceptContract', 'Aceptar el contrato')}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* El código de emparejamiento lo ven las dos partes (pedido del dueño, 2026-11-22) */}
                {!embebido && (isClient || isDoer) && contract.pairingCode && ['pending', 'ready', 'accepted', 'in_progress', 'awaiting_confirmation'].includes(String(contract.status)) && (
                  <div className="border-t pt-3">
                    <CodigoDeEmparejamiento codigo={contract.pairingCode} vence={(contract as any).pairingExpiry} rol={isDoer ? 'trabajador' : 'cliente'} />
                  </div>
                )}

                {/* Verificación de Código de Emparejamiento */}
                {!embebido && contract.pairingCode && (
                  <div className="border-t pt-3">
                    <p className="text-xs text-gray-500 mb-2 font-medium flex items-center gap-1">
                      <Key className="h-3.5 w-3.5" />
                      {t('contracts.pairingCode', 'Código de emparejamiento')}
                    </p>
                    {contract.clientConfirmedPairing && contract.doerConfirmedPairing ? (
                      <div className="flex items-center gap-2 px-3 py-2 bg-green-50 dark:bg-green-900/20 rounded-lg border border-green-200 dark:border-green-800">
                        <CheckCircle className="h-4 w-4 text-green-600 dark:text-green-400 shrink-0" />
                        <span className="text-xs font-semibold text-green-800 dark:text-green-300">{t('contracts.pairingVerified', 'Código verificado — ambas partes confirmaron')}</span>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          {contract.clientConfirmedPairing
                            ? <CheckCircle className="h-4 w-4 text-green-500" />
                            : <AlertCircle className="h-4 w-4 text-amber-500" />}
                          <span className="text-xs text-gray-600 dark:text-gray-400">
                            {contract.client?.name || t('contracts.client', 'Cliente')}: {contract.clientConfirmedPairing ? t('contracts.confirmed', 'Confirmado') : estadoSinEmparejar(contract.status)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {contract.doerConfirmedPairing
                            ? <CheckCircle className="h-4 w-4 text-green-500" />
                            : <AlertCircle className="h-4 w-4 text-amber-500" />}
                          <span className="text-xs text-gray-600 dark:text-gray-400">
                            {contract.doer?.name || t('contracts.worker', 'Trabajador')}: {contract.doerConfirmedPairing ? t('contracts.confirmed', 'Confirmado') : estadoSinEmparejar(contract.status)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* El reclamo de este contrato, para las dos partes (pedido del dueño, 2026-11-21). */}
                {(contract as any).disputeId && (
                  <div className="border-t pt-3" data-testid="ver-el-reclamo-del-contrato">
                    <Link to={`/disputes/${(contract as any).disputeId}`} className="inline-flex items-center gap-2 rounded-xl border-2 border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/20">
                      <AlertCircle className="h-4 w-4" />
                      Ver el reclamo de este contrato
                    </Link>
                  </div>
                )}

                {/* Verificación de Trabajo */}
                {['in_progress', 'awaiting_confirmation', 'completed'].includes(contract.status) && (
                  <div className="border-t pt-3">
                    <p className="text-xs text-gray-500 mb-2 font-medium">{t('contracts.workVerification', 'Work Verification')}</p>

                    {/* Siempre mostrar horario original */}
                    <div className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-3 mb-3">
                      <p className="text-xs text-gray-500 dark:text-gray-400 mb-1 font-medium">{t('contracts.originalSchedule', 'Original contract schedule')}</p>
                      <div className="flex gap-4 text-sm">
                        <span>{t('contracts.start', 'Start')}: {new Date(contract.startDate).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                        <span>{t('contracts.end', 'End')}: {new Date(contract.endDate).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    </div>

                    {/* El trabajador: recordatorio de tocar «Completé el trabajo» (si no, se confirma solo a las 24 h sin oposición). Quien contrató: «Hubo problemas durante el trabajo». */}
                    {isDoer && !contract.doerConfirmed && ['in_progress', 'awaiting_confirmation'].includes(contract.status) && <RecordatorioDeConfirmacion className="mb-3" />}
                    {isDoer && ['in_progress', 'awaiting_confirmation'].includes(contract.status) && (contract as any).problemaAbierto && <AvisoDeProblemaAbierto problema={(contract as any).problemaAbierto} soyQuienContrato={false} className="mb-3" />}
                    {isClient && ['in_progress', 'awaiting_confirmation'].includes(contract.status) && <HuboProblemas contractId={String(contract.id)} problema={(contract as any).problemaAbierto || null} className="mb-3 w-full" />}

                    {/* Horas propuestas (si existen) */}
                    {contract.proposedStartTime && (
                      <div className="bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800 rounded-lg p-3 mb-3">
                        <p className="text-xs text-sky-600 dark:text-sky-400 mb-1 font-medium">
                          {t('contracts.hoursReportedBy', 'Hours reported by')} {contract.confirmationProposedBy === contract.clientId ? (contract.client?.name || t('contracts.client', 'Client')) : (contract.doer?.name || t('contracts.worker', 'Worker'))}
                        </p>
                        <div className="flex gap-4 text-sm">
                          <span>{t('contracts.start', 'Start')}: {new Date(contract.proposedStartTime).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                          <span>{t('contracts.end', 'End')}: {new Date(contract.proposedEndTime!).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                        {contract.confirmationNotes && (
                          <p className="text-xs text-gray-500 mt-1">{t('contracts.notes', 'Notes')}: {contract.confirmationNotes}</p>
                        )}
                      </div>
                    )}

                    {/* Estado: Ambos confirmaron */}
                    {contract.clientConfirmed && contract.doerConfirmed && (
                      <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg p-3">
                        <p className="text-sm text-green-700 dark:text-green-300 font-medium flex items-center gap-2">
                          <CheckCircle className="h-4 w-4" />
                          {t('contracts.bothPartiesConfirmed', 'Both parties have confirmed. Contract completed.')}
                        </p>
                      </div>
                    )}

                    {/* Estado: in_progress — nadie confirmó aún */}
                    {contract.status === 'in_progress' && !contract.clientConfirmed && !contract.doerConfirmed && (
                      <>
                        {/* Verificar si el doer puede confirmar (30% del tiempo) */}
                        {isDoer && (() => {
                          const totalDuration = new Date(contract.endDate).getTime() - new Date(contract.startDate).getTime();
                          const elapsed = Date.now() - new Date(contract.startDate).getTime();
                          return elapsed < totalDuration * 0.3;
                        })() && (
                          <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-lg p-3 mb-3">
                            <p className="text-sm text-amber-700 dark:text-amber-300 flex items-center gap-2">
                              <Clock className="h-4 w-4" />
                              {t('contracts.canConfirmAfter', 'You can confirm hours after')} {new Date(new Date(contract.startDate).getTime() + (new Date(contract.endDate).getTime() - new Date(contract.startDate).getTime()) * 0.3).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} {t('contracts.thirtyPercentTime', '(30% of time)')}
                            </p>
                          </div>
                        )}

                        {/* Formulario de propuesta de horas */}
                        {!showHoursForm ? (
                          <>
                          <button
                            onClick={() => {
                              setProposedStart(valorDelCampoLocal(contract.startDate));
                              setProposedEnd(valorDelCampoLocal(contract.endDate));
                              setShowHoursForm(true);
                            }}
                            disabled={isDoer && (() => {
                              const totalDuration = new Date(contract.endDate).getTime() - new Date(contract.startDate).getTime();
                              const elapsed = Date.now() - new Date(contract.startDate).getTime();
                              return elapsed < totalDuration * 0.3;
                            })()}
                            data-testid="terminar-el-trabajo"
                            className="w-full bg-green-600 hover:bg-green-700 disabled:bg-gray-400 text-white font-semibold py-3 rounded-lg transition-colors flex items-center justify-center gap-2"
                          >
                            <CheckCircle className="h-5 w-5" />
                            {finalizaAntes
                              ? textoDeTerminar(isDoer, true)
                              : isDoer ? t('contracts.finishWorkDoer', 'Completé el trabajo') : t('contracts.finishWorkClient', 'El trabajo está terminado: confirmar')}
                          </button>
                          {finalizaAntes && (
                            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300" data-testid="aviso-de-finalizar-antes">{AVISO_DE_FINALIZAR_ANTES}</p>
                          )}
                          </>
                        ) : (
                          <div className="bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg p-4 space-y-3">
                            <p className="text-sm font-medium">{t('contracts.indicateActualHours', 'Indicate actual hours worked')}</p>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs text-gray-500 mb-1">{t('contracts.actualStart', 'Actual start')}</label>
                                <input type="datetime-local" value={proposedStart} onChange={(e) => setProposedStart(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-800 text-sm" />
                              </div>
                              <div>
                                <label className="block text-xs text-gray-500 mb-1">{t('contracts.actualEnd', 'Actual end')}</label>
                                <input type="datetime-local" value={proposedEnd} onChange={(e) => setProposedEnd(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-800 text-sm" />
                              </div>
                            </div>
                            <textarea placeholder={t('contracts.additionalNotesOptional', 'Additional notes (optional)')} value={confirmationNotes} onChange={(e) => setConfirmationNotes(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-800 text-sm resize-none" rows={2} />
                            <SelectorDeFotos archivos={fotosAlTerminar} onChange={setFotosAlTerminar} disabled={confirmingWork} yaHay={Array.isArray(contract.deliveryPhotos) ? contract.deliveryPhotos.length : 0} />
                            <div className="flex gap-2">
                              <button onClick={handleProposeHours} disabled={confirmingWork} className="flex-1 bg-green-600 hover:bg-green-700 disabled:bg-green-400 text-white font-semibold py-2.5 rounded-lg transition-colors flex items-center justify-center gap-2">
                                {confirmingWork ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <CheckCircle className="h-4 w-4" />}
                                {t('contracts.confirmHours', 'Confirm Hours')}
                              </button>
                              <button onClick={() => setShowHoursForm(false)} className="px-4 py-2.5 bg-slate-200 dark:bg-slate-600 rounded-lg text-sm">{t('common.cancel', 'Cancel')}</button>
                            </div>
                          </div>
                        )}
                      </>
                    )}

                    {/* Estado: awaiting_confirmation — una parte propuso, la otra debe revisar */}
                    {contract.status === 'awaiting_confirmation' && (
                      <>
                        {/* Soy quien propuso → esperando revisión */}
                        {contract.confirmationProposedBy === user?.id && (
                          <div className="bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800 rounded-lg p-3">
                            <p className="text-sm text-sky-700 dark:text-sky-300 text-center">
                              {t('contracts.waitingOtherPartyConfirm', 'You have confirmed your hours. Waiting for the other party to review and confirm. (Auto-confirmation in 5 hours)')}
                            </p>
                          </div>
                        )}

                        {/* Soy quien debe revisar → botones confirmar/rechazar */}
                        {contract.confirmationProposedBy !== user?.id && (isClient || isDoer) && (
                          <div className="space-y-2">
                            {/* Embebido en la ficha del trabajo, si el botón de confirmar ya está ARRIBA con el mismo rótulo no se repite (ver `botonDeConfirmarYaEstaArriba`). */}
                            {!botonDeConfirmarYaEstaArriba && !(isDoer ? contract.doerConfirmed : contract.clientConfirmed) && (
                              <>
                                <button data-testid="terminar-el-trabajo" onClick={handleConfirmCompletion} disabled={confirmingWork} className="w-full bg-green-600 hover:bg-green-700 disabled:bg-green-400 text-white font-semibold py-3 rounded-lg transition-colors flex items-center justify-center gap-2">
                                  {confirmingWork ? <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <CheckCircle className="h-5 w-5" />}
                                  {confirmacionDelFin({ soyQuienTrabaja: !!isDoer, laOtraParteConfirmo: isDoer ? !!contract.clientConfirmed : !!contract.doerConfirmed }).boton}
                                </button>
                                <p className="text-xs text-slate-600 dark:text-slate-300" data-testid="efecto-de-confirmar">
                                  {confirmacionDelFin({ soyQuienTrabaja: !!isDoer, laOtraParteConfirmo: isDoer ? !!contract.clientConfirmed : !!contract.doerConfirmed }).efecto}
                                </p>
                              </>
                            )}
                            {(isDoer ? contract.doerConfirmed : contract.clientConfirmed) && (
                              <p className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-800 dark:border-sky-800 dark:bg-sky-900/20 dark:text-sky-200" data-testid="ya-confirmaste">
                                Ya confirmaste. {isDoer ? 'Falta que confirme quien contrató' : 'Falta que confirme el trabajador'}: el pago sigue en custodia hasta entonces.
                              </p>
                            )}
                            <button onClick={() => setShowRejectModal(true)} disabled={confirmingWork} className="w-full bg-red-600 hover:bg-red-700 disabled:bg-red-400 text-white font-semibold py-3 rounded-lg transition-colors flex items-center justify-center gap-2">
                              <AlertCircle className="h-5 w-5" />
                              {t('contracts.rejectAndOpenDispute', 'Reject and Open Dispute')}
                            </button>
                          </div>
                        )}
                      </>
                    )}

                    {/* Modal de rechazo */}
                    {showRejectModal && (
                      <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
                        <div className="bg-white dark:bg-slate-800 rounded-xl max-w-md w-full p-6 space-y-4">
                          <h3 className="text-lg font-semibold">{t('contracts.rejectConfirmation', 'Reject Confirmation')}</h3>
                          <p className="text-sm text-gray-500">{t('contracts.rejectConfirmationDesc', 'By rejecting, a dispute will be automatically created for an administrator to resolve.')}</p>
                          <textarea placeholder={t('contracts.rejectionReasonRequired', 'Rejection reason (required)')} value={rejectionReason} onChange={(e) => setRejectionReason(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 text-sm resize-none" rows={3} />
                          <div className="flex gap-2">
                            <button onClick={handleRejectConfirmation} disabled={confirmingWork || !rejectionReason.trim()} className="flex-1 bg-red-600 hover:bg-red-700 disabled:bg-red-400 text-white font-semibold py-2.5 rounded-lg">
                              {confirmingWork ? t('common.processing', 'Processing...') : t('contracts.rejectAndCreateDispute', 'Reject and Create Dispute')}
                            </button>
                            <button onClick={() => setShowRejectModal(false)} className="px-4 py-2.5 bg-slate-200 dark:bg-slate-600 rounded-lg text-sm">{t('common.cancel', 'Cancel')}</button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Multi-worker Participants Section */}
          {!embebido && allContracts.length > 1 && isClient && (
            <div className="bg-white dark:bg-slate-800 rounded-lg shadow p-6 mb-6">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <Users className="h-5 w-5 text-sky-600" />
                {t('contracts.projectWorkers', 'Project Workers')} ({allContracts.length})
              </h2>
              <div className="space-y-3">
                {allContracts.map((c, index) => (
                  <div
                    key={c.id || `contract-${index}`}
                    className={`p-4 rounded-lg border-2 ${
                      c.clientConfirmed && c.doerConfirmed
                        ? 'bg-green-50 dark:bg-green-900/20 border-green-300 dark:border-green-700'
                        : c.status === 'cancelled'
                        ? 'bg-red-50 dark:bg-red-900/20 border-red-300 dark:border-red-700'
                        : 'bg-gray-50 dark:bg-gray-700/50 border-gray-200 dark:border-gray-600'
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
                            {c.doerName || t('contracts.worker', 'Worker')}
                          </p>
                          <span className={`text-xs px-2 py-0.5 rounded-full ${
                            c.status === 'completed' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                            c.status === 'in_progress' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' :
                            c.status === 'awaiting_confirmation' ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400' :
                            c.status === 'cancelled' ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' :
                            'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300'
                          }`}>
                            {c.status === 'completed' ? t('common.status.completed', 'Completed') :
                             c.status === 'in_progress' ? t('common.status.inProgress', 'In progress') :
                             c.status === 'awaiting_confirmation' ? t('common.status.awaitingConfirmation', 'Awaiting confirmation') :
                             c.status === 'cancelled' ? t('common.status.cancelled', 'Cancelled') :
                             c.status === 'accepted' ? t('common.status.accepted', 'Accepted') :
                             c.status}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <div className="flex items-center gap-1 text-sm">
                            {c.doerConfirmed ? (
                              <CheckCircle className="h-4 w-4 text-green-600" />
                            ) : (
                              <AlertCircle className="h-4 w-4 text-yellow-500" />
                            )}
                            <span className="text-gray-600 dark:text-gray-400">{t('contracts.worker', 'Worker')}</span>
                          </div>
                          <div className="flex items-center gap-1 text-sm mt-1">
                            {c.clientConfirmed ? (
                              <CheckCircle className="h-4 w-4 text-green-600" />
                            ) : (
                              <AlertCircle className="h-4 w-4 text-yellow-500" />
                            )}
                            <span className="text-gray-600 dark:text-gray-400">{t('contracts.clientYou', 'Client (you)')}</span>
                          </div>
                        </div>
                        {c.id !== id && (
                          <button
                            onClick={() => navigate(`/contracts/${c.id}`)}
                            className="text-sky-600 hover:text-sky-700 text-sm font-medium"
                          >
                            {t('common.view', 'View')} →
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              {/* Resumen */}
              <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700">
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600 dark:text-gray-400">
                    {t('contracts.confirmedByWorkers', 'Confirmed by workers')}:
                  </span>
                  <span className="font-medium text-gray-900 dark:text-white">
                    {allContracts.filter(c => c.doerConfirmed).length} / {allContracts.length}
                  </span>
                </div>
                <div className="flex justify-between text-sm mt-1">
                  <span className="text-gray-600 dark:text-gray-400">
                    {t('contracts.confirmedByYouClient', 'Confirmed by you (client)')}:
                  </span>
                  <span className="font-medium text-gray-900 dark:text-white">
                    {allContracts.filter(c => c.clientConfirmed).length} / {allContracts.length}
                  </span>
                </div>
                {allContracts.every(c => c.clientConfirmed && c.doerConfirmed) && (
                  <div className="mt-3 bg-green-100 dark:bg-green-900/30 rounded-lg p-3 text-center">
                    <p className="text-green-700 dark:text-green-300 font-medium">
                      {t('contracts.allContractsCompleted', 'All contracts have been completed')}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Admin Details Panel */}
          {user?.adminRole && (
            <div className="bg-amber-50 dark:bg-amber-900/20 rounded-lg border border-amber-200 dark:border-amber-800 p-4 mb-6">
              <details>
                <summary className="cursor-pointer text-sm font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
                  Admin Details
                </summary>
                <div className="mt-3 space-y-3 text-xs">
                  <div className="bg-white dark:bg-slate-800 rounded-lg p-3 border border-amber-200 dark:border-amber-800">
                    <p className="font-semibold text-amber-800 dark:text-amber-300 mb-2">Contract</p>
                    <div className="grid grid-cols-2 gap-1 text-slate-600 dark:text-slate-400">
                      <span>ID:</span><span className="font-mono text-[10px]">{contract.id || (contract as any).id}</span>
                      <span>Status:</span><span className="font-semibold">{contract.status}</span>
                      <span>Payment Status:</span><span>{contract.paymentStatus || '-'}</span>
                      <span>Escrow:</span><span>{contract.escrowStatus || '-'}</span>
                      <span>Price:</span><span>${Number(contract.price).toLocaleString('es-AR')}</span>
                      <span>Commission:</span><span>{contract.commission || '-'}</span>
                      <span>Pairing Code:</span><span className="font-mono">{contract.pairingCode || '-'}</span>
                      <span>Client Confirmed:</span><span>{contract.clientConfirmed ? 'Yes' : 'No'}</span>
                      <span>Worker Confirmed:</span><span>{contract.doerConfirmed ? 'Yes' : 'No'}</span>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-800 rounded-lg p-3 border border-amber-200 dark:border-amber-800">
                    <p className="font-semibold text-amber-800 dark:text-amber-300 mb-2">Client: {contract.client?.name}</p>
                    <div className="grid grid-cols-2 gap-1 text-slate-600 dark:text-slate-400">
                      <span>ID:</span><span className="font-mono text-[10px]">{contract.client?.id}</span>
                      <span>Email:</span><span>{(contract.client as any)?.email || '-'}</span>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-800 rounded-lg p-3 border border-amber-200 dark:border-amber-800">
                    <p className="font-semibold text-amber-800 dark:text-amber-300 mb-2">Worker: {contract.doer?.name}</p>
                    <div className="grid grid-cols-2 gap-1 text-slate-600 dark:text-slate-400">
                      <span>ID:</span><span className="font-mono text-[10px]">{contract.doer?.id}</span>
                      <span>Email:</span><span>{(contract.doer as any)?.email || '-'}</span>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <a href={`/admin/contracts`} className="flex-1 text-center py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-medium transition-colors">Admin Contracts</a>
                    <a href={`/admin/users`} className="flex-1 text-center py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-medium transition-colors">Admin Users</a>
                  </div>
                </div>
              </details>
            </div>
          )}

          {/* Pairing Code Section */}
          {shouldShowPairingSection() && (
            <div className="bg-gradient-to-r from-sky-50 to-blue-50 dark:from-sky-900/20 dark:to-blue-900/20 rounded-lg shadow-lg p-6 mb-6 border-2 border-sky-200 dark:border-sky-800">
              <div className="flex items-center gap-3 mb-4">
                <div className="bg-sky-600 p-3 rounded-lg">
                  <Key className="h-6 w-6 text-white" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                    {t('contracts.pairingCode', 'Pairing Code')}
                  </h2>
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    {DESCRIPCION_DEL_EMPAREJAMIENTO}
                  </p>
                </div>
              </div>

              {pairingMessage && (
                <div className={`mb-4 p-3 rounded-lg ${
                  pairingMessage.includes("Error") || pairingMessage.includes("incorrecto")
                    ? "bg-red-100 dark:bg-red-900/20 text-red-800 dark:text-red-200"
                    : "bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-200"
                }`}>
                  {pairingMessage}
                </div>
              )}

              {!contract.pairingCode && canGeneratePairingCode() && (
                <div className="bg-white dark:bg-gray-800 rounded-lg p-4 mb-4">
                  <p className="text-gray-700 dark:text-gray-300 mb-3">
                    {t('contracts.contractStartsIn24h', 'The contract starts in less than 24 hours. Generate the pairing code to confirm the start.')}
                  </p>
                  <button
                    onClick={handleGeneratePairingCode}
                    disabled={loadingPairing}
                    className="px-6 py-3 bg-sky-600 hover:bg-sky-700 text-white rounded-lg font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {loadingPairing ? t('contracts.generating', 'Generating...') : t('contracts.generateCode', 'Generate Code')}
                  </button>
                </div>
              )}

              {/* «Empezar el trabajo antes» (regla del dueño, 2026-12-05): desde unos minutos antes de la hora de inicio, las DOS partes tocan el botón y el trabajo empieza
                  en ese momento, con o sin código. No cambia la hora de fin pactada. */}
              {puedeEmpezarAntesElTrabajo && (
                <div className="bg-white dark:bg-gray-800 rounded-lg p-4 mb-4" data-testid="empezar-antes">
                  <p className="text-sm text-gray-700 dark:text-gray-300 mb-3">{AVISO_DE_EMPEZAR_ANTES}</p>
                  {((isClient && !contract.clientConfirmedPairing) || (isDoer && !contract.doerConfirmedPairing)) ? (
                    <button
                      onClick={handleForceStartPairing}
                      disabled={loadingPairing}
                      data-testid="boton-empezar-antes"
                      className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Empezar el trabajo antes
                    </button>
                  ) : (
                    <p className="text-sm text-gray-600 dark:text-gray-400">Ya confirmaste. Falta que confirme la otra parte.</p>
                  )}
                </div>
              )}

              {contract.pairingCode && (
                <>
                  {/* Display Code */}
                  <div className="bg-white dark:bg-gray-800 rounded-lg p-6 mb-4">
                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">
                      {t('contracts.pairingCode', 'Pairing Code')}:
                    </p>
                    <div className="flex items-center gap-3">
                      <div className="flex-1 bg-gray-100 dark:bg-gray-700 p-4 rounded-lg">
                        <p className="text-3xl font-mono font-bold text-sky-600 dark:text-sky-400 text-center tracking-widest">
                          {contract.pairingCode}
                        </p>
                      </div>
                      <button
                        onClick={handleCopyCode}
                        className="p-3 bg-sky-100 dark:bg-sky-900/30 hover:bg-sky-200 dark:hover:bg-sky-900/50 rounded-lg transition"
                        title={t('contracts.copyCode', 'Copy code')}
                      >
                        <Copy className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                      </button>
                    </div>
                    {contract.pairingExpiry && (
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 text-center">
                        {t('contracts.expires', 'Expires')}: {new Date(contract.pairingExpiry).toLocaleString()}
                      </p>
                    )}
                    <div className="mt-3 p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg">
                      <p className="text-xs text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                        <span className="text-base">📝</span>
                        <strong>{t('jobs.detail.tip', 'Tip')}:</strong> {t('contracts.pairing.tipWriteDown')}
                      </p>
                    </div>
                  </div>

                  {/* Confirmation Status */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                    <div className={`p-4 rounded-lg border-2 ${
                      contract.clientConfirmedPairing
                        ? "bg-green-50 dark:bg-green-900/20 border-green-500"
                        : "bg-gray-50 dark:bg-gray-800 border-gray-300 dark:border-gray-600"
                    }`}>
                      <div className="flex items-center gap-3">
                        {contract.clientConfirmedPairing ? (
                          <CheckCircle className="h-6 w-6 text-green-600 dark:text-green-400" />
                        ) : (
                          <AlertCircle className="h-6 w-6 text-gray-400" />
                        )}
                        <div>
                          <p className="font-semibold text-gray-900 dark:text-white">
                            {contract.client?.name || t('contracts.client', 'Client')}
                          </p>
                          <p className="text-sm text-gray-600 dark:text-gray-400">
                            {contract.clientConfirmedPairing ? t('contracts.confirmed', 'Confirmed') : estadoSinEmparejar(contract.status)}
                          </p>
                          {contract.clientPairingConfirmedAt && (
                            <p className="text-xs text-gray-500 mt-1">
                              {new Date(contract.clientPairingConfirmedAt).toLocaleString()}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className={`p-4 rounded-lg border-2 ${
                      contract.doerConfirmedPairing
                        ? "bg-green-50 dark:bg-green-900/20 border-green-500"
                        : "bg-gray-50 dark:bg-gray-800 border-gray-300 dark:border-gray-600"
                    }`}>
                      <div className="flex items-center gap-3">
                        {contract.doerConfirmedPairing ? (
                          <CheckCircle className="h-6 w-6 text-green-600 dark:text-green-400" />
                        ) : (
                          <AlertCircle className="h-6 w-6 text-gray-400" />
                        )}
                        <div>
                          <p className="font-semibold text-gray-900 dark:text-white">
                            {contract.doer?.name || t('contracts.provider', 'Provider')}
                          </p>
                          <p className="text-sm text-gray-600 dark:text-gray-400">
                            {contract.doerConfirmedPairing ? t('contracts.confirmed', 'Confirmed') : estadoSinEmparejar(contract.status)}
                          </p>
                          {contract.doerPairingConfirmedAt && (
                            <p className="text-xs text-gray-500 mt-1">
                              {new Date(contract.doerPairingConfirmedAt).toLocaleString()}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Input Code (if current user hasn't confirmed yet) */}
                  {((isClient && !contract.clientConfirmedPairing) || (isDoer && !contract.doerConfirmedPairing)) && (
                    <div className="bg-white dark:bg-gray-800 rounded-lg p-4">
                      <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                        {t('contracts.enterCodeToConfirm', 'Enter the code to confirm')}:
                      </p>
                      <div className="flex gap-3">
                        <input
                          type="text"
                          value={pairingCode}
                          onChange={(e) => { setPairingCode(e.target.value.toUpperCase()); setPairingFailed(false); }}
                          placeholder={t('contracts.enterCode', 'Enter the code')}
                          maxLength={8}
                          className="flex-1 px-4 py-3 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent text-gray-900 dark:text-white font-mono text-lg"
                        />
                        <button
                          onClick={handleConfirmPairing}
                          disabled={loadingPairing || !pairingCode || pairingCode.length < 4}
                          className="px-6 py-3 bg-sky-600 hover:bg-sky-700 text-white rounded-lg font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                        >
                          {loadingPairing ? t('contracts.confirming', 'Confirming...') : t('common.confirm', 'Confirm')}
                        </button>
                      </div>
                      {pairingFailed && (
                        <div className="mt-3 p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700 rounded-lg">
                          <p className="text-sm text-amber-800 dark:text-amber-300 mb-2">
                            ¿No podés ingresar el código? Podés iniciar el trabajo de todas formas si ambas partes están presentes.
                          </p>
                          <button
                            onClick={handleForceStartPairing}
                            disabled={loadingPairing}
                            className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-sm font-medium transition disabled:opacity-50"
                          >
                            Iniciar sin código
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Success Message */}
                  {contract.clientConfirmedPairing && contract.doerConfirmedPairing && (
                    <div className="bg-green-100 dark:bg-green-900/20 border-2 border-green-500 rounded-lg p-4">
                      <div className="flex items-center gap-3">
                        <CheckCircle className="h-6 w-6 text-green-600 dark:text-green-400 flex-shrink-0" />
                        <div>
                          <p className="font-semibold text-green-800 dark:text-green-200">
                            {t('contracts.bothPartiesConfirmedPairing', 'Both parties have confirmed!')}
                          </p>
                          <p className="text-sm text-green-700 dark:text-green-300">
                            {t('contracts.contractStartedCanWork', 'The contract has started. You can begin working.')}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* El trabajador no puede: él avisa, el cliente decide qué hacer con su plata. */}
          {(isClient || isDoer) && ['pending', 'ready', 'accepted', 'in_progress'].includes(contract.status) && (
            <div className="mb-6">
              <TrabajadorNoDisponible
                contractId={contract.id}
                rol={isClient ? 'cliente' : 'trabajador'}
                precio={Number(contract.allocatedAmount || contract.price) || 0}
                aviso={(contract as any).avisoTrabajadorNoDisponible || null}
                onDone={loadContract}
              />
            </div>
          )}

          {/* Seguridad: avisarle a alguien quién viene, y el botón de emergencia.
              Las dos, para las dos partes, mientras el trabajo está en curso. */}
          {(isClient || isDoer) && ['accepted', 'in_progress', 'awaiting_confirmation'].includes(contract.status) && (
            <div className="mb-6 grid gap-2 sm:grid-cols-2">
              <CompartirContrato
                datos={{
                  nombreDeLaOtraParte: (isClient ? contract.doer?.name : contract.client?.name) || 'la otra parte',
                  rolDeLaOtraParte: isClient ? 'trabajador' : 'cliente',
                  tituloDelTrabajo: contract.job?.title || 'Trabajo en DOAPP',
                  cuando: contract.startDate || contract.job?.startDate || null,
                  zona: (contract.job as any)?.neighborhood || contract.job?.location || null,
                  verificacion: (isClient ? (contract.doer as any)?.verificationLevel : (contract.client as any)?.verificationLevel) || null,
                  foto: (isClient ? contract.doer?.avatar : contract.client?.avatar) || null,
                  perfil: (isClient ? contract.doer?.id : contract.client?.id)
                    ? `${window.location.origin}/profile/${isClient ? contract.doer?.id : contract.client?.id}`
                    : null,
                  quienComparte: user?.name || null,
                }}
              />
              <EmergencyButton contractId={contract.id} />
            </div>
          )}

          {/* Reseñas del contrato: la pública y, para quien la recibió, la privada */}
          {(isClient || isDoer) && contract.status === 'completed' && user && (
            <ContractReviewsPanel contractId={contract.id} userId={String((user as any).id || (user as any).id)} />
          )}

          {/* Control diario: marcas por día + fotos del avance. Evidencia, no dinero. */}
          {(isClient || isDoer) && ['in_progress', 'awaiting_confirmation', 'completed', 'disputed'].includes(contract.status) && (
            <FotosDeEntrega
              contractId={contract.id}
              fotos={Array.isArray(contract.deliveryPhotos) ? contract.deliveryPhotos : []}
              puedeAgregar={['in_progress', 'awaiting_confirmation'].includes(contract.status)}
              onCambio={loadContract}
            />
          )}

          {/* Antes y después: solo con el trabajo terminado y solo se publica si las dos partes lo aceptan. */}
          {(isClient || isDoer) && contract.status === 'completed' && <AntesYDespues contractId={String(contract.id)} />}

          {(isClient || isDoer) &&
            ['accepted', 'in_progress', 'awaiting_confirmation', 'completed', 'disputed'].includes(contract.status) && (
            <div className="mb-6">
              <DailyLogPanel
                contractId={contract.id}
                rol={isClient ? 'client' : 'worker'}
                soloLectura={!['accepted', 'in_progress', 'awaiting_confirmation'].includes(contract.status)}
              />
            </div>
          )}

          {/* Contract Extension Section */}
          {/* Pedir un cambio o la cancelación, y ver/responder la solicitud pendiente (solo las dos partes) */}
          <SolicitudesDeCambioCard contractId={String(contract.id)} status={String(contract.status)} esParte={isClient || isDoer} />

          {(contract.status === 'accepted' || contract.status === 'in_progress') && (
            <>
              {/* Show extension approval if there's a pending request */}
              {contract.extensionRequestedBy && !contract.extensionApprovedBy && (
                <div className="mb-6">
                  <ContractExtensionApproval
                    contract={contract}
                    onSuccess={() => {
                      loadContract();
                      setShowExtensionForm(false);
                    }}
                  />
                </div>
              )}

              {/* Show extension request button if no extension exists and no pending request */}
              {!contract.hasBeenExtended && !contract.extensionRequestedBy && !showExtensionForm && (
                <div className="mb-6">
                  <button
                    onClick={() => setShowExtensionForm(true)}
                    className="w-full bg-blue-50 dark:bg-blue-900/20 border-2 border-dashed border-blue-300 dark:border-blue-700 rounded-lg p-4 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors flex items-center justify-center gap-2"
                    title={t('contracts.requestExtensionTooltip', 'Request more time to complete the contract (maximum 1 extension allowed)')}
                  >
                    <Clock className="h-5 w-5" />
                    {t('contracts.requestExtension', 'Request Contract Extension')}
                  </button>
                </div>
              )}

              {/* Show extension request form */}
              {showExtensionForm && !contract.hasBeenExtended && (
                <div className="mb-6">
                  <ContractExtensionRequest
                    contract={contract}
                    onSuccess={() => {
                      loadContract();
                      setShowExtensionForm(false);
                    }}
                    onCancel={() => setShowExtensionForm(false)}
                  />
                </div>
              )}

              {/* Show extension info if already extended */}
              {contract.hasBeenExtended && (
                <div className="mb-6 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400 flex-shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <h3 className="font-semibold text-green-900 dark:text-green-100 mb-1">
                        {t('contracts.contractExtended', 'Contract Extended')}
                      </h3>
                      <p className="text-sm text-green-700 dark:text-green-300">
                        {t('contracts.extendedByDays', 'Extended by')} {contract.extensionDays} {t('contracts.days', 'days')}
                        {contract.extensionAmount && contract.extensionAmount > 0 && (
                          <> {t('contracts.withAdditionalAmount', 'with an additional amount of')} ${contract.extensionAmount.toLocaleString('es-AR')} ARS</>
                        )}
                      </p>
                      {contract.originalEndDate && (
                        <p className="text-xs text-green-600 dark:text-green-400 mt-1">
                          {t('contracts.originalDate', 'Original date')}: {new Date(contract.originalEndDate).toLocaleDateString('es-AR')} →
                          {t('contracts.newDate', 'New date')}: {new Date(contract.endDate).toLocaleDateString('es-AR')}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Task Claim Section */}
          {/* Show response UI for doer if there's a pending claim */}
          {contract.hasPendingTaskClaim && isDoer && (
            <div className="mb-6">
              <TaskClaimResponse
                contract={contract}
                onSuccess={() => {
                  loadContract();
                }}
              />
            </div>
          )}

          {/* Show claim button for client when contract is awaiting confirmation */}
          {isClient && contract.status === 'awaiting_confirmation' && !contract.hasPendingTaskClaim && (
            <div className="mb-6">
              <button
                onClick={() => setShowTaskClaimModal(true)}
                className="w-full bg-amber-50 dark:bg-amber-900/20 border-2 border-dashed border-amber-300 dark:border-amber-700 rounded-lg p-4 text-amber-600 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/30 transition-colors flex items-center justify-center gap-2"
              >
                <ClipboardList className="h-5 w-5" />
                {t('contracts.claimIncompleteTasks', 'Claim Incomplete Tasks')}
              </button>
              <p className="text-xs text-gray-500 dark:text-gray-400 text-center mt-2">
                {t('contracts.claimIncompleteTasksDesc', 'If any task was not completed, you can claim it before confirming')}
              </p>
            </div>
          )}

          {/* Show pending claim info for client */}
          {isClient && contract.hasPendingTaskClaim && (
            <div className="mb-6 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-4">
              <div className="flex items-start gap-3">
                <ClipboardList className="h-5 w-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  <h3 className="font-semibold text-amber-900 dark:text-amber-100 mb-1">
                    {t('contracts.pendingClaim', 'Pending Claim')}
                  </h3>
                  <p className="text-sm text-amber-700 dark:text-amber-300">
                    {t('contracts.claimedTasks', 'You have claimed')} {contract.claimedTaskIds?.length || 0} {t('contracts.tasks', 'task(s)')}.
                    {t('contracts.waitingWorkerResponse', 'Waiting for worker response.')}
                  </p>
                  {contract.taskClaimNewEndDate && (
                    <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                      {t('contracts.proposedNewDate', 'Proposed new date')}: {new Date(contract.taskClaimNewEndDate).toLocaleDateString('es-AR')}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Evidence Upload Section for Workers */}
          {isDoer && contract.status === 'in_progress' && (
            <div className="mb-6">
              <button
                onClick={() => setShowEvidenceModal(true)}
                className="w-full bg-sky-50 dark:bg-sky-900/20 border-2 border-dashed border-sky-300 dark:border-sky-700 rounded-lg p-4 text-sky-600 dark:text-sky-400 hover:bg-sky-100 dark:hover:bg-sky-900/30 transition-colors flex items-center justify-center gap-2"
              >
                <Camera className="h-5 w-5" />
                {t('contracts.uploadEvidencePhotos', 'Upload Evidence Photos')}
              </button>
              <p className="text-xs text-gray-500 dark:text-gray-400 text-center mt-2">
                {t('contracts.uploadEvidenceDesc', 'Document the work done to protect yourself in case of disputes')}
              </p>
            </div>
          )}

          {/* Payments Section */}
          {payments.length > 0 && (
            <div className="bg-white dark:bg-slate-800 rounded-lg shadow p-6">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                {t('contracts.paymentHistory', 'Payment History')}
              </h2>
              <div className="space-y-3">
                {payments.map((payment, index) => (
                  <div
                    key={payment.id || payment.id || `payment-${index}`}
                    className="border border-gray-200 dark:border-gray-700 rounded-lg p-4"
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white">
                          ${Number(payment.amount || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {payment.currency}
                        </p>
                        <p className="text-sm text-gray-600 dark:text-gray-400">
                          {payment.description || payment.paymentType}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                          {new Date(payment.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <div className="text-right">
                        <span
                          className={`text-xs px-2 py-1 rounded-full font-medium ${getPaymentStatusColor(
                            payment.status
                          )}`}
                        >
                          {payment.status}
                        </span>
                        {payment.isEscrow &&
                          payment.status === "held_escrow" &&
                          isClient && (
                            <button
                              onClick={() => handleReleaseEscrow(payment.id)}
                              className="mt-2 text-sm text-sky-600 hover:text-sky-700 font-medium"
                            >
                              {t('contracts.releasePayment', 'Release Payment')}
                            </button>
                          )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Task Claim Modal */}
      <TaskClaimModal
        contract={contract}
        isOpen={showTaskClaimModal}
        onClose={() => setShowTaskClaimModal(false)}
        onSuccess={() => {
          loadContract();
          setShowTaskClaimModal(false);
        }}
      />

      {/* Evidence Upload Modal for Workers */}
      {(contract.jobId || contract.job) && (
        <TaskEvidenceUploadModal
          jobId={contract.job?.id || (typeof contract.jobId === 'object' ? contract.jobId.id || contract.jobId.id : contract.jobId)}
          isOpen={showEvidenceModal}
          onClose={() => setShowEvidenceModal(false)}
          onSuccess={() => {
            loadContract();
            setShowEvidenceModal(false);
          }}
        />
      )}

      <ConfirmModal
        open={!!dialog}
        tone={dialog?.tone || 'warning'}
        title={dialog?.title || ''}
        message={dialog?.message || ''}
        confirmLabel={dialog?.acknowledge ? t('common.accept', 'Aceptar') : dialog?.confirmLabel}
        hideCancel={dialog?.acknowledge}
        onConfirm={() => (dialog?.onConfirm ? dialog.onConfirm() : setDialog(null))}
        onClose={() => setDialog(null)}
      />
    </>
  );
}
