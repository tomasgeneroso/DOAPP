import { useState, useEffect, useCallback } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FileText, Search, Filter, Eye, Ban, CheckCircle, XCircle, ArrowUpDown, ArrowUp, ArrowDown, Wifi, WifiOff, Bell, AlertTriangle, X, Calendar, Clock, Edit, Receipt, ExternalLink } from "lucide-react";
import { getImageUrl } from "../../utils/imageUrl";
import IdBadge from "../../components/admin/IdBadge";
import { statusDescription, contractStatusDescriptions, contractPaymentDescriptions } from "../../utils/statusDescriptions";
import { useSocket, useCambiosDeAdministracion } from "../../hooks/useSocket";
import { useAuth } from "../../hooks/useAuth";
import { TONOS, tonoDe, COLOR_DE_PAGO } from "./PanelGeneralDePublicaciones";
import { elPagoRepiteElEstadoFinal } from '../../../shared/admin/resumenDePublicacion';
import { fechaDelPedido } from '../../../shared/fechas/zonaArgentina';

interface ContractChange {
  field: string;
  oldValue: any;
  newValue: any;
  changedAt: string;
  changedBy?: {
    id: string;
    name: string;
  };
  reason?: string;
  linkedDisputeId?: string;
}

interface PaymentProofInfo {
  id: string;
  fileUrl: string;
  status: string;
  uploadedAt: string;
}

interface PaymentInfo {
  id: string;
  status: string;
  amount: number;
  platformFee: number;
  proofs?: PaymentProofInfo[];
}

/** Un pago de contrato que parece de este contrato pero no tiene `contract_id` (cotización pagada que quedó suelta). */
interface PagoSinVincular {
  id: string;
  status: string;
  amount: number;
  paymentType: string;
  createdAt: string | null;
}

interface Contract {
  id: string;
  title?: string;
  job?: {
    id?: string;
    title: string;
  } | null;
  client: {
    id?: string;
    name: string;
    email: string;
  };
  doer: {
    id?: string;
    name: string;
    email: string;
  };
  price: number;
  totalPrice: number;
  originalPrice?: number;
  status: string;
  paymentStatus: string;
  startDate: string;
  endDate: string;
  createdAt: string;
  updatedAt?: string;
  description?: string;
  originalDescription?: string;
  changeHistory?: ContractChange[];
  hasChanges?: boolean;
  priceModifications?: any[];
  extensions?: any[];
  payment?: PaymentInfo;
  /** El pago de la publicación del trabajo, cuando el contrato no tiene un pago propio. */
  pagoDePublicacion?: { id: string; status: string; amount: number; paymentType?: string } | null;
  pagosSinVincular?: PagoSinVincular[];
  /** Situación de punta a punta (trabajo + contratos + pagos), la misma cuenta que Publicaciones y Pagos. */
  situacion?: { estadoFinal: { clave: string; rotulo: string }; contrato: { clave: string; rotulo: string }; pago: { clave: string; rotulo: string }; alerta: string | null } | null;
}

type SortField = 'job' | 'client' | 'doer' | 'price' | 'date' | 'status' | 'payment';
type SortDirection = 'asc' | 'desc' | null;

export default function AdminContracts() {
  const { t } = useTranslation();
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [loading, setLoading] = useState(true);
  // «Ir al contrato» desde otra pantalla (Pagos) llega con ?search=<id>: la búsqueda arranca con ese id.
  const [parametros] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState(() => parametros.get("search") || parametros.get("id") || "");
  const [statusFilter, setStatusFilter] = useState("all");
  // Desde los pendientes («Cobros que no entraron al saldo») se llega con ?paymentStatus=pending_payout.
  const [paymentFilter, setPaymentFilter] = useState(() => parametros.get("paymentStatus") || "all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>(null);
  const [newContractAlert, setNewContractAlert] = useState<string | null>(null);
  const [selectedContractChanges, setSelectedContractChanges] = useState<Contract | null>(null);
  const [changeStatusContract, setChangeStatusContract] = useState<Contract | null>(null);
  const [newStatus, setNewStatus] = useState("");
  const [changeReason, setChangeReason] = useState("");
  const [changingStatus, setChangingStatus] = useState(false);
  const [linkedDisputeId, setLinkedDisputeId] = useState("");
  const [contractDisputes, setContractDisputes] = useState<any[]>([]);
  const [loadingDisputes, setLoadingDisputes] = useState(false);
  // Vincular a mano un pago suelto a un contrato (lleva un motivo escrito).
  const [vincular, setVincular] = useState<{ contrato: Contract; pago: PagoSinVincular } | null>(null);
  const [motivoDelVinculo, setMotivoDelVinculo] = useState("");
  const [vinculando, setVinculando] = useState(false);
  const [errorDelVinculo, setErrorDelVinculo] = useState<string | null>(null);

  const { registerAdminContractCreatedHandler, registerAdminContractUpdatedHandler, isConnected } = useSocket();
  const { user } = useAuth();

  // Helper to check if contract has changes
  const contractHasChanges = (contract: Contract): boolean => {
    return !!(
      (contract.originalPrice && Number(contract.originalPrice) !== Number(contract.price)) ||
      (contract.priceModifications && contract.priceModifications.length > 0) ||
      (contract.extensions && contract.extensions.length > 0) ||
      (contract.changeHistory && contract.changeHistory.length > 0)
    );
  };

  // Generate change list from contract data
  const getContractChanges = (contract: Contract): ContractChange[] => {
    const changes: ContractChange[] = [];

    // Price changes
    if (contract.originalPrice && Number(contract.originalPrice) !== Number(contract.price)) {
      changes.push({
        field: t('admin.contracts.priceField', 'Price'),
        oldValue: `$${Number(contract.originalPrice).toLocaleString('es-AR')}`,
        newValue: `$${Number(contract.price).toLocaleString('es-AR')}`,
        changedAt: contract.updatedAt || contract.createdAt,
      });
    }

    // Price modifications history
    if (contract.priceModifications) {
      contract.priceModifications.forEach((mod: any) => {
        changes.push({
          field: t('admin.contracts.priceModification', 'Price Modification'),
          oldValue: `$${(mod.previousPrice || 0).toLocaleString()}`,
          newValue: `$${(mod.newPrice || 0).toLocaleString()}`,
          changedAt: mod.requestedAt || mod.createdAt,
          reason: mod.reason,
          changedBy: mod.requestedBy,
        });
      });
    }

    // Extensions
    if (contract.extensions) {
      contract.extensions.forEach((ext: any) => {
        changes.push({
          field: t('admin.contracts.contractExtension', 'Contract Extension'),
          oldValue: ext.previousEndDate ? new Date(ext.previousEndDate).toLocaleDateString('es-AR') : '-',
          newValue: ext.newEndDate ? new Date(ext.newEndDate).toLocaleDateString('es-AR') : '-',
          changedAt: ext.requestedAt || ext.createdAt,
          reason: ext.reason,
          changedBy: ext.requestedBy,
        });
      });
    }

    // Change history
    if (contract.changeHistory) {
      changes.push(...contract.changeHistory);
    }

    return changes.sort((a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime());
  };

  // Lo que parece un pedazo de id (hexadecimal y guiones, 4 o más) se busca en el SERVIDOR: encuentra el contrato por su id, el de su trabajo, el del cliente, el
  // del trabajador o el de SU PAGO. Antes solo se buscaba ahí un UUID completo y de un contrato; el texto (nombres, títulos) se filtra acá.
  const pareceUnIdParcial = (s: string) => /^[0-9a-f-]{4,36}$/i.test(s.trim());

  const [backendSearchId, setBackendSearchId] = useState(() => (pareceUnIdParcial(parametros.get("search") || parametros.get("id") || "") ? (parametros.get("search") || parametros.get("id") || "").trim() : ""));

  const fetchContracts = useCallback(async () => {
    try {
      setLoading(true);
      const token = localStorage.getItem("token");
      const params = new URLSearchParams();

      if (statusFilter !== "all") params.append("status", statusFilter);
      if (paymentFilter !== "all") params.append("paymentStatus", paymentFilter);
      if (backendSearchId) params.append("search", backendSearchId);

      const response = await fetch(`/api/admin/contracts?${params}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json();
      if (data.success) {
        setContracts(data.data || data.contracts || []);
      }
    } catch (error) {
      console.error("Error fetching contracts:", error);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, paymentFilter, backendSearchId]);

  // Cuando lo escrito parece un id, se busca en el servidor (esperando un momento a que termine de escribir).
  useEffect(() => {
    const t = setTimeout(() => {
      if (pareceUnIdParcial(searchQuery)) setBackendSearchId(searchQuery.trim());
      else setBackendSearchId("");
    }, 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const confirmarVinculo = async () => {
    if (!vincular) return;
    setVinculando(true);
    setErrorDelVinculo(null);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`/api/admin/contracts/${vincular.contrato.id}/link-payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ paymentId: vincular.pago.id, motivo: motivoDelVinculo.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        setVincular(null);
        setNewContractAlert(data.message || "Pago vinculado al contrato.");
        fetchContracts();
      } else {
        setErrorDelVinculo(data.message || "No se pudo vincular el pago.");
      }
    } catch {
      setErrorDelVinculo("Error de red al vincular el pago.");
    }
    setVinculando(false);
  };

  const fetchContractDisputes = async (contractId: string) => {
    setLoadingDisputes(true);
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`/api/admin/disputes?contractId=${contractId}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json();
      if (data.success) {
        setContractDisputes(data.data || []);
      }
    } catch (error) {
      console.error("Error fetching disputes:", error);
      setContractDisputes([]);
    } finally {
      setLoadingDisputes(false);
    }
  };

  const handleChangeStatus = async () => {
    if (!changeStatusContract || !newStatus || !changeReason.trim() || changeReason.trim().length < 10) {
      alert(t('admin.contracts.mustSelectStatusAndReason', 'You must select a status and provide a reason (minimum 10 characters)'));
      return;
    }

    setChangingStatus(true);
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`/api/admin/contracts/${changeStatusContract.id}/change-status`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status: newStatus,
          reason: changeReason,
          linkedDisputeId: linkedDisputeId || undefined,
        }),
      });

      const data = await response.json();

      if (data.success) {
        // Update contract in list
        setContracts(prev => prev.map(c =>
          c.id === changeStatusContract.id
            ? { ...c, status: newStatus }
            : c
        ));

        // Close modal
        setChangeStatusContract(null);
        setNewStatus("");
        setChangeReason("");
        setLinkedDisputeId("");
        setContractDisputes([]);

        alert(t('admin.contracts.statusUpdatedSuccess', 'Contract status updated successfully. Both parties have been notified.'));
      } else {
        alert(data.message || t('admin.contracts.errorChangingStatus', 'Error changing contract status'));
      }
    } catch (error) {
      console.error("Error changing contract status:", error);
      alert(t('admin.contracts.errorChangingStatus', 'Error changing contract status'));
    } finally {
      setChangingStatus(false);
    }
  };

  // Handle real-time contract creation
  const handleNewContract = useCallback((data: any) => {
    setNewContractAlert(`${t('admin.contracts.newContract', 'New contract')}: ${data.contract?.job?.title || t('admin.contracts.untitled', 'Untitled')}`);
    // Add contract to the list
    if (data.contract) {
      setContracts(prev => {
        // Check if contract already exists
        if (prev.some(c => c.id === data.contract.id)) return prev;
        return [data.contract, ...prev];
      });
    }
    // Auto-hide alert after 5 seconds
    setTimeout(() => setNewContractAlert(null), 5000);
  }, []);

  // Handle real-time contract updates
  const handleContractUpdated = useCallback((data: any) => {
    if (data.contract) {
      setContracts(prev => {
        const exists = prev.some(c => c.id === data.contract.id);
        if (exists) {
          // Update existing contract
          return prev.map(c => c.id === data.contract.id ? { ...c, ...data.contract } : c);
        } else {
          // Add new contract if not in list
          return [data.contract, ...prev];
        }
      });
    }
  }, []);

  // Register socket handlers
  useEffect(() => {
    const bajas = [registerAdminContractCreatedHandler(handleNewContract), registerAdminContractUpdatedHandler(handleContractUpdated)];
    return () => bajas.forEach((baja) => baja());
  }, [registerAdminContractCreatedHandler, registerAdminContractUpdatedHandler, handleNewContract, handleContractUpdated]);

  useEffect(() => {
    fetchContracts();
  }, [fetchContracts]);

  // Un contrato o un pago suyo que cambia (el cron lo empieza o termina, Mercado Pago acredita): la lista se recarga sola.
  // También cuando cambia el TRABAJO: la situación que se muestra («falta pagar al trabajador», «esperando pago»…) depende del trabajo, sus contratos y sus pagos.
  useCambiosDeAdministracion(['contract', 'payment', 'job'], () => fetchContracts());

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

  const getSortedAndFilteredContracts = () => {
    const result = [...filteredContracts];

    if (sortField && sortDirection) {
      result.sort((a, b) => {
        let comparison = 0;

        switch (sortField) {
          case 'job':
            comparison = (a.job?.title || a.title || '').localeCompare(b.job?.title || b.title || '', 'es');
            break;
          case 'client':
            comparison = a.client.name.localeCompare(b.client.name, 'es');
            break;
          case 'doer':
            comparison = a.doer.name.localeCompare(b.doer.name, 'es');
            break;
          case 'price':
            comparison = Number(a.price) - Number(b.price);
            break;
          case 'date':
            comparison = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
            break;
          case 'status':
            comparison = a.status.localeCompare(b.status);
            break;
          case 'payment':
            comparison = a.paymentStatus.localeCompare(b.paymentStatus);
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
      pending: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300",
      ready: "bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-300",
      accepted: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
      in_progress: "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300",
      awaiting_confirmation: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300",
      completed: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
      cancelled: "bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-300",
      rejected: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
      disputed: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
      in_review: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    };
    return badges[status] || badges.pending;
  };

  const getStatusLabel = (status: string) => {
    const labels: Record<string, string> = {
      pending: t('admin.contracts.statuses.pending', 'Pending'),
      ready: t('admin.contracts.statuses.ready', 'Ready'),
      accepted: t('admin.contracts.statuses.accepted', 'Accepted'),
      in_progress: t('admin.contracts.statuses.inProgress', 'In Progress'),
      awaiting_confirmation: t('admin.contracts.statuses.awaitingConfirmation', 'Awaiting Confirmation'),
      completed: t('admin.contracts.statuses.completed', 'Completed'),
      cancelled: t('admin.contracts.statuses.cancelled', 'Cancelled'),
      rejected: t('admin.contracts.statuses.rejected', 'Rejected'),
      disputed: t('admin.contracts.statuses.disputed', 'Disputed'),
      in_review: t('admin.contracts.statuses.inReview', 'In Review'),
    };
    return labels[status] || status;
  };

  const getPaymentBadge = (paymentStatus: string) => {
    const badges: Record<string, string> = {
      pending: "bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-300",
      held: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300",
      escrow: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
      released: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
      refunded: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300",
      completed: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
      pending_payout: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
    };
    return badges[paymentStatus] || badges.pending;
  };

  const filteredContracts = contracts.filter((contract) => {
    const jobTitle = contract.job?.title || contract.title || '';
    const contractId = contract.id || '';
    const jobId = contract.job?.id || '';
    const clientId = contract.client?.id || '';
    const doerId = contract.doer?.id || '';
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      searchQuery === "" ||
      contractId.toLowerCase().includes(q) ||
      jobTitle.toLowerCase().includes(q) ||
      jobId.toLowerCase().includes(q) ||
      clientId.toLowerCase().includes(q) ||
      doerId.toLowerCase().includes(q) ||
      // el id de su pago (propio, el de la publicación del trabajo o una cotización pagada suelta)
      (contract.payment?.id || '').toLowerCase().includes(q) ||
      (contract.pagoDePublicacion?.id || '').toLowerCase().includes(q) ||
      (contract.pagosSinVincular || []).some((p) => p.id.toLowerCase().includes(q)) ||
      contract.client?.name?.toLowerCase().includes(q) ||
      contract.client?.email?.toLowerCase().includes(q) ||
      contract.doer?.name?.toLowerCase().includes(q) ||
      contract.doer?.email?.toLowerCase().includes(q);

    // Filtro por fecha
    const contractDate = new Date(contract.createdAt);
    const matchesDateFrom = !dateFrom || contractDate >= fechaDelPedido(dateFrom);
    const matchesDateTo = !dateTo || contractDate <= fechaDelPedido(dateTo, 'final');

    return matchesSearch && matchesDateFrom && matchesDateTo;
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-sky-500"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* New Contract Alert */}
      {newContractAlert && (
        <div className="fixed top-4 right-4 z-50 flex items-center gap-3 px-4 py-3 bg-green-600 text-white rounded-lg shadow-lg animate-pulse">
          <Bell className="h-5 w-5" />
          <span className="font-medium">{newContractAlert}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex justify-between items-start">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">{t('admin.contracts.title', 'Contract Management')}</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-2">
            {t('admin.contracts.subtitle', 'Manage all platform contracts')}
          </p>
        </div>
        <div className="flex items-center gap-4">
          {/* Connection status */}
          <div className="flex items-center gap-2 text-sm">
            {isConnected ? (
              <>
                <Wifi className="h-4 w-4 text-green-500" />
                <span className="text-green-600 dark:text-green-400">{t('admin.contracts.realTime', 'Real-time')}</span>
              </>
            ) : (
              <>
                <WifiOff className="h-4 w-4 text-gray-400" />
                <span className="text-gray-500">{t('admin.contracts.disconnected', 'Disconnected')}</span>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/admin/contracts/cancelaciones"
              className="flex items-center gap-2 px-4 py-2 border border-amber-400 text-amber-700 hover:bg-amber-50 dark:border-amber-600 dark:text-amber-300 dark:hover:bg-amber-900/20 rounded-lg transition"
            >
              <XCircle className="h-5 w-5" />
              Pedidos de cancelación
            </Link>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {/* Search */}
          <div className="relative md:col-span-2">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
            <input
              type="text"
              placeholder={t('admin.contracts.searchPlaceholder', 'Buscar por ID de contrato, trabajo, pago o persona, o por título y nombre...')}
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
              <option value="all">{t('admin.contracts.allStatuses', 'All statuses')}</option>
              <option value="pending">{t('admin.contracts.statuses.pending', 'Pending')}</option>
              <option value="ready">{t('admin.contracts.statuses.ready', 'Ready')}</option>
              <option value="accepted">{t('admin.contracts.statuses.accepted', 'Accepted')}</option>
              <option value="in_progress">{t('admin.contracts.statuses.inProgress', 'In Progress')}</option>
              <option value="awaiting_confirmation">{t('admin.contracts.statuses.awaitingConfirmation', 'Awaiting Confirmation')}</option>
              <option value="completed">{t('admin.contracts.statuses.completed', 'Completed')}</option>
              <option value="cancelled">{t('admin.contracts.statuses.cancelled', 'Cancelled')}</option>
              <option value="rejected">{t('admin.contracts.statuses.rejected', 'Rejected')}</option>
              <option value="disputed">{t('admin.contracts.statuses.disputed', 'Disputed')}</option>
              <option value="in_review">{t('admin.contracts.statuses.inReview', 'In Review')}</option>
            </select>
          </div>

          {/* Payment Filter */}
          <div>
            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
              className="w-full px-4 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 text-gray-900 dark:text-white"
            >
              <option value="all">{t('admin.contracts.allPayments', 'All payments')}</option>
              <option value="pending">{t('admin.contracts.paymentStatuses.pending', 'Payment Pending')}</option>
              <option value="escrow">{t('admin.contracts.paymentStatuses.escrow', 'In Escrow')}</option>
              <option value="held">{t('admin.contracts.paymentStatuses.held', 'Held')}</option>
              <option value="released">{t('admin.contracts.paymentStatuses.released', 'Released')}</option>
              <option value="refunded">{t('admin.contracts.paymentStatuses.refunded', 'Refunded')}</option>
              <option value="completed">{t('admin.contracts.paymentStatuses.completed', 'Completed')}</option>
              <option value="pending_payout">Cobro sin acreditar al saldo</option>
            </select>
          </div>

          {/* Date Range Filter */}
          <div className="flex items-center gap-2 min-w-0 lg:col-span-2">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="flex-1 min-w-0 px-3 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 text-gray-900 dark:text-white text-sm"
            />
            <span className="text-gray-400 shrink-0">-</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="flex-1 min-w-0 px-3 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 text-gray-900 dark:text-white text-sm"
            />
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
          <div className="text-sm text-gray-600 dark:text-gray-400">{t('admin.contracts.totalContracts', 'Total Contracts')}</div>
          <div className="text-2xl font-bold text-gray-900 dark:text-white">{contracts.length}</div>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
          <div className="text-sm text-gray-600 dark:text-gray-400">{t('admin.contracts.statuses.inProgress', 'In Progress')}</div>
          <div className="text-2xl font-bold text-purple-600 dark:text-purple-400">
            {contracts.filter((c) => c.status === "in_progress").length}
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
          <div className="text-sm text-gray-600 dark:text-gray-400">{t('admin.contracts.statuses.completed', 'Completed')}</div>
          <div className="text-2xl font-bold text-green-600 dark:text-green-400">
            {contracts.filter((c) => c.status === "completed").length}
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
          <div className="text-sm text-gray-600 dark:text-gray-400">{t('admin.contracts.statuses.disputed', 'Disputed')}</div>
          <div className="text-2xl font-bold text-red-600 dark:text-red-400">
            {contracts.filter((c) => c.status === "disputed").length}
          </div>
        </div>
      </div>

      {/* Contracts Table */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 dark:bg-gray-700">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  ID
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort('job')}
                    className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-200"
                  >
                    {t('admin.contracts.job', 'Job')}
                    <SortIcon field="job" />
                  </button>
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort('client')}
                    className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-200"
                  >
                    {t('admin.contracts.client', 'Client')}
                    <SortIcon field="client" />
                  </button>
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort('doer')}
                    className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-200"
                  >
                    Doer
                    <SortIcon field="doer" />
                  </button>
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort('price')}
                    className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-200"
                  >
                    {t('admin.contracts.price', 'Price')}
                    <SortIcon field="price" />
                  </button>
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort('status')}
                    className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-200"
                  >
                    {t('admin.contracts.status', 'Status')}
                    <SortIcon field="status" />
                  </button>
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort('payment')}
                    className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-200"
                  >
                    {t('admin.contracts.payment', 'Payment')}
                    <SortIcon field="payment" />
                  </button>
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  {t('admin.contracts.dates', 'Dates')}
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  {t('admin.contracts.changes', 'Changes')}
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  {t('admin.contracts.receipt', 'Receipt')}
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  {t('admin.contracts.actions', 'Actions')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {getSortedAndFilteredContracts().length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                    {t('admin.contracts.noContractsFound', 'No contracts found')}
                  </td>
                </tr>
              ) : (
                getSortedAndFilteredContracts().map((contract) => (
                  <tr key={contract.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                    <td className="px-4 py-4">
                      <div className="text-xs font-mono text-gray-600 dark:text-gray-400" title={contract.id}>
                        {(contract.id || '').slice(-8).toUpperCase()}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <div className="text-sm font-medium text-gray-900 dark:text-white">
                        <a href={`/contracts/${contract.id}`} target="_blank" rel="noopener noreferrer" className="text-sky-600 dark:text-sky-400 hover:underline">{contract.job?.title || contract.title || t('admin.contracts.untitled', 'Untitled')}</a>
                      </div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">
                        {new Date(contract.createdAt).toLocaleDateString("es-AR")} {new Date(contract.createdAt).toLocaleTimeString("es-AR", { hour: '2-digit', minute: '2-digit' })}
                      </div>
                      <IdBadge id={contract.id} />
                      {contract.job?.id && (
                        <a href={`/admin/jobs/${contract.job.id}/expediente`} className="mt-1 inline-block text-xs text-sky-600 dark:text-sky-400 hover:underline" title="Quién hizo qué, el pago y la plata de la publicación">Expediente de la publicación</a>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <a href={`/admin/users?search=${encodeURIComponent(contract.client?.name || '')}`} className="text-sm text-sky-600 dark:text-sky-400 hover:underline">{contract.client?.name || 'N/A'}</a>
                      <div className="text-xs text-gray-500 dark:text-gray-400">{contract.client?.email || ''}</div>
                    </td>
                    <td className="px-4 py-4">
                      <a href={`/admin/users?search=${encodeURIComponent(contract.doer?.name || '')}`} className="text-sm text-sky-600 dark:text-sky-400 hover:underline">{contract.doer?.name || 'N/A'}</a>
                      <div className="text-xs text-gray-500 dark:text-gray-400">{contract.doer?.email || ''}</div>
                    </td>
                    <td className="px-4 py-4">
                      {/* Precio del trabajo (lo que recibe quien lo hace). El total que pagó el cliente (con comisión e IVA) va aparte: antes la
                          columna mostraba el total como si fuera el precio (adenda de QA, 2026-12-23). Los DECIMAL llegan como texto: Number(). */}
                      <div className="text-sm font-medium text-gray-900 dark:text-white" data-testid="precio-del-contrato">
                        ${Number(contract.price || 0).toLocaleString('es-AR')}
                      </div>
                      {Number(contract.totalPrice) > 0 && Number(contract.totalPrice) !== Number(contract.price) && (
                        <div className="text-xs text-gray-500 dark:text-gray-400" data-testid="total-del-contrato">
                          Total cobrado: ${Number(contract.totalPrice).toLocaleString('es-AR')}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <span className={`px-2 py-1 text-xs font-medium rounded-full cursor-help ${getStatusBadge(contract.status)}`} title={statusDescription(contractStatusDescriptions, contract.status)}>
                        {getStatusLabel(contract.status)}
                      </span>
                      {contract.situacion && (
                        <div className="mt-1 space-y-1" data-testid="situacion-del-contrato">
                          <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONOS[tonoDe(contract.situacion.estadoFinal.clave)]}`}>
                            {contract.situacion.estadoFinal.rotulo}
                          </span>
                          <div>
                            {!elPagoRepiteElEstadoFinal(contract.situacion.estadoFinal.clave, contract.situacion.pago.clave) && <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-medium ${COLOR_DE_PAGO[contract.situacion.pago.clave] ?? TONOS.espera}`}>{contract.situacion.pago.rotulo}</span>}
                          </div>
                          {contract.situacion.alerta && <div className="text-[11px] text-rose-600 dark:text-rose-400">⚠️ {contract.situacion.alerta}</div>}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <span className={`px-2 py-1 text-xs font-medium rounded-full cursor-help ${getPaymentBadge(contract.paymentStatus)}`} title={statusDescription(contractPaymentDescriptions, contract.paymentStatus)}>
                        {contract.paymentStatus}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="text-xs text-gray-600 dark:text-gray-400 space-y-1">
                        <div className="flex items-center gap-1">
                          <Calendar className="h-3 w-3 text-green-500" />
                          <span>{t('admin.contracts.startDate', 'Start')}: {contract.startDate ? new Date(contract.startDate).toLocaleDateString('es-AR') : '-'}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <Calendar className="h-3 w-3 text-red-500" />
                          <span>{t('admin.contracts.endDate', 'End')}: {contract.endDate ? new Date(contract.endDate).toLocaleDateString('es-AR') : '-'}</span>
                        </div>
                        {contract.startDate && contract.endDate && (
                          <div className="flex items-center gap-1 text-gray-400">
                            <Clock className="h-3 w-3" />
                            <span>
                              {new Date(contract.startDate).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} - {new Date(contract.endDate).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-center">
                      {contractHasChanges(contract) ? (
                        <button
                          onClick={() => setSelectedContractChanges(contract)}
                          className="p-1.5 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-full transition-colors"
                          title={t('admin.contracts.viewChanges', 'View changes')}
                        >
                          <AlertTriangle className="h-5 w-5" />
                        </button>
                      ) : (
                        <span className="text-gray-300 dark:text-gray-600">-</span>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-col gap-1">
                        {contract.payment?.proofs && contract.payment.proofs.length > 0 ? (
                          <a
                            href={getImageUrl(contract.payment.proofs[0].fileUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-sm text-sky-600 hover:text-sky-700 dark:text-sky-400 dark:hover:text-sky-300"
                          >
                            <Receipt className="h-4 w-4" />
                            {t('admin.contracts.view', 'View')}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="text-xs text-gray-400 dark:text-gray-500">{t('admin.contracts.noReceipt', 'No receipt')}</span>
                        )}
                        {contract.payment?.id && (
                          <Link
                            to={`/admin/financial-transactions?search=${contract.payment.id}`}
                            className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
                          >
                            <ExternalLink className="h-3 w-3" />
                            {t('admin.contracts.viewTransaction', 'Ver transacción')}
                          </Link>
                        )}
                        {/* Sin pago propio: puede estar respaldado por el pago de la publicación del trabajo (así se paga «primero se paga, después se elige»). */}
                        {!contract.payment && contract.pagoDePublicacion && (
                          <Link
                            to={`/admin/pending-payments?search=${contract.pagoDePublicacion.id}`}
                            className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
                            title="Este contrato no tiene un pago propio: lo respalda el pago con que se publicó el trabajo."
                          >
                            <ExternalLink className="h-3 w-3" />
                            Pago de la publicación · {contract.pagoDePublicacion.id.slice(0, 8)}
                          </Link>
                        )}
                        {/* Cotización pagada que quedó suelta: el pago existe, pero no está vinculado a este contrato. Se puede vincular a mano, con un motivo. */}
                        {(contract.pagosSinVincular || []).map((pago) => (
                          <div key={pago.id} className="rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-2 text-xs text-amber-800 dark:text-amber-200">
                            <p className="font-semibold">Pago sin vincular</p>
                            <p className="font-mono">{pago.id.slice(0, 8)} · {pago.status} · ${Number(pago.amount || 0).toLocaleString('es-AR')}</p>
                            {user?.adminRole && ['owner', 'super_admin', 'admin'].includes(user.adminRole) && (
                              <button
                                type="button"
                                onClick={() => { setVincular({ contrato: contract, pago }); setMotivoDelVinculo(""); setErrorDelVinculo(null); }}
                                className="mt-1 inline-flex items-center gap-1 rounded bg-amber-600 px-2 py-1 font-medium text-white hover:bg-amber-700"
                              >
                                Vincular a este contrato
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex gap-2">
                        <Link
                          to={`/contracts/${contract.id}`}
                          className="p-1 text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/20 rounded"
                          title={t('admin.contracts.viewDetails', 'View details')}
                        >
                          <Eye className="h-4 w-4" />
                        </Link>
                        {user?.adminRole === 'owner' && (
                          <button
                            onClick={() => {
                              setChangeStatusContract(contract);
                              setNewStatus(contract.status);
                              setLinkedDisputeId("");
                              fetchContractDisputes(contract.id || "");
                            }}
                            className="p-1 text-orange-600 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-900/20 rounded"
                            title={t('admin.contracts.changeStatusOwner', 'Change status (Owner)')}
                          >
                            <Edit className="h-4 w-4" />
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

      {/* Vincular un pago suelto a un contrato */}
      {vincular && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4" onClick={() => !vinculando && setVincular(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="titulo-vincular" className="bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-lg w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
              <h3 id="titulo-vincular" className="text-lg font-semibold text-gray-900 dark:text-white">Vincular el pago al contrato</h3>
              <button onClick={() => setVincular(null)} disabled={vinculando} className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700" aria-label="Cerrar">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-sm text-gray-700 dark:text-gray-300">
              <p>
                Pago <span className="font-mono">{vincular.pago.id}</span> ({vincular.pago.status}, ${Number(vincular.pago.amount || 0).toLocaleString('es-AR')}) →
                contrato <span className="font-mono">{vincular.contrato.id}</span> de «{vincular.contrato.job?.title || vincular.contrato.title || 'Contrato'}».
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Esto no mueve plata ni cambia estados: solo hace que ese pago cuente como el de este contrato, para poder seguir desde «Pagos» (verificar la garantía y confirmar para pagar al trabajador). Queda anotado quién, cuándo y por qué.
              </p>
              <label className="block">
                <span className="mb-1 block font-medium">Motivo (al menos 15 caracteres)</span>
                <textarea
                  value={motivoDelVinculo}
                  onChange={(e) => setMotivoDelVinculo(e.target.value)}
                  rows={3}
                  placeholder="Cómo comprobaste que este pago es de este contrato (cotización aceptada, monto, comprobante...)"
                  className="w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-gray-900 focus:ring-2 focus:ring-sky-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                />
              </label>
              {errorDelVinculo && <p role="alert" className="rounded-md bg-red-50 p-2 text-red-700 dark:bg-red-900/20 dark:text-red-300">{errorDelVinculo}</p>}
            </div>
            <div className="flex justify-end gap-2 p-4 border-t border-gray-200 dark:border-gray-700">
              <button onClick={() => setVincular(null)} disabled={vinculando} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700">
                Cancelar
              </button>
              <button
                onClick={confirmarVinculo}
                disabled={vinculando || motivoDelVinculo.trim().length < 15}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {vinculando ? "Vinculando..." : "Vincular"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Changes Modal */}
      {selectedContractChanges && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4" onClick={() => setSelectedContractChanges(null)}>
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-2xl w-full max-h-[80vh] overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
              <div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.contracts.changeHistory', 'Change History')}</h3>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {selectedContractChanges.job?.title || selectedContractChanges.title || 'Contrato'}
                </p>
              </div>
              <button
                onClick={() => setSelectedContractChanges(null)}
                className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto max-h-[60vh]">
              {getContractChanges(selectedContractChanges).length === 0 ? (
                <p className="text-center text-gray-500 dark:text-gray-400 py-8">{t('admin.contracts.noChangesRecorded', 'No changes recorded')}</p>
              ) : (
                <div className="space-y-4">
                  {getContractChanges(selectedContractChanges).map((change, index) => (
                    <div key={index} className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-4">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-2">
                            <span className="px-2 py-0.5 text-xs font-medium bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300 rounded">
                              {change.field}
                            </span>
                            <span className="text-xs text-gray-500 dark:text-gray-400">
                              {new Date(change.changedAt).toLocaleDateString('es-AR')} {new Date(change.changedAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-4 text-sm">
                            <div>
                              <span className="text-gray-500 dark:text-gray-400 block text-xs mb-1">{t('admin.contracts.previousValue', 'Previous value')}:</span>
                              <span className="text-red-600 dark:text-red-400 font-medium line-through">{change.oldValue || '-'}</span>
                            </div>
                            <div>
                              <span className="text-gray-500 dark:text-gray-400 block text-xs mb-1">{t('admin.contracts.newValue', 'New value')}:</span>
                              <span className="text-green-600 dark:text-green-400 font-medium">{change.newValue || '-'}</span>
                            </div>
                          </div>
                          {change.reason && (
                            <div className="mt-2 text-sm">
                              <span className="text-gray-500 dark:text-gray-400">{t('admin.contracts.reason', 'Reason')}: </span>
                              <span className="text-gray-700 dark:text-gray-300">{change.reason}</span>
                            </div>
                          )}
                          {change.linkedDisputeId && (
                            <div className="mt-2 text-sm">
                              <span className="text-gray-500 dark:text-gray-400">{t('admin.contracts.linkedDispute', 'Linked dispute')}: </span>
                              <span className="text-sky-600 dark:text-sky-400 font-mono text-xs">{change.linkedDisputeId}</span>
                            </div>
                          )}
                          {change.changedBy && (
                            <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                              {t('admin.contracts.by', 'By')}: {change.changedBy.name}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="p-4 border-t border-gray-200 dark:border-gray-700">
              <button
                onClick={() => setSelectedContractChanges(null)}
                className="w-full px-4 py-2 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
              >
                {t('common.close', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Status Modal (Owner Only) */}
      {changeStatusContract && user?.adminRole === 'owner' && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4" onClick={() => setChangeStatusContract(null)}>
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-md w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
              <div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.contracts.changeContractStatus', 'Change Contract Status')}</h3>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {changeStatusContract.job?.title || changeStatusContract.title || 'Contrato'}
                </p>
              </div>
              <button
                onClick={() => setChangeStatusContract(null)}
                className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              {/* Current Status */}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  {t('admin.contracts.currentStatus', 'Current status')}:
                </label>
                <span className={`inline-block px-3 py-1 rounded-full text-sm font-medium ${
                  changeStatusContract.status === 'completed' ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300' :
                  changeStatusContract.status === 'in_progress' ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300' :
                  changeStatusContract.status === 'disputed' ? 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300' :
                  changeStatusContract.status === 'cancelled' ? 'bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-300' :
                  'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300'
                }`}>
                  {changeStatusContract.status.toUpperCase()}
                </span>
              </div>

              {/* New Status */}
              <div>
                <label htmlFor="newStatus" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  {t('admin.contracts.newStatus', 'New status')}: *
                </label>
                <select
                  id="newStatus"
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent text-gray-900 dark:text-white"
                >
                  <option value="">{t('admin.contracts.selectStatus', 'Select status...')}</option>
                  <option value="pending">PENDING ({t('admin.contracts.statuses.pending', 'Pending')})</option>
                  <option value="ready">READY ({t('admin.contracts.statuses.ready', 'Ready')})</option>
                  <option value="accepted">ACCEPTED ({t('admin.contracts.statuses.accepted', 'Accepted')})</option>
                  <option value="in_progress">IN_PROGRESS ({t('admin.contracts.statuses.inProgress', 'In Progress')})</option>
                  <option value="awaiting_confirmation">AWAITING_CONFIRMATION ({t('admin.contracts.statuses.awaitingConfirmation', 'Awaiting Confirmation')})</option>
                  <option value="completed">COMPLETED ({t('admin.contracts.statuses.completed', 'Completed')})</option>
                  <option value="cancelled">CANCELLED ({t('admin.contracts.statuses.cancelled', 'Cancelled')})</option>
                  <option value="rejected">REJECTED ({t('admin.contracts.statuses.rejected', 'Rejected')})</option>
                  <option value="disputed">DISPUTED ({t('admin.contracts.statuses.disputed', 'Disputed')})</option>
                </select>
              </div>

              {/* Reason */}
              <div>
                <label htmlFor="changeReason" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  {t('admin.contracts.changeReason', 'Reason for change')}: * ({t('admin.contracts.min10Chars', 'minimum 10 characters')})
                </label>
                <textarea
                  id="changeReason"
                  value={changeReason}
                  onChange={(e) => setChangeReason(e.target.value)}
                  rows={4}
                  placeholder={t('admin.contracts.changeReasonPlaceholder', 'Explain why you are changing the status of this contract...')}
                  className="w-full px-3 py-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent text-gray-900 dark:text-white resize-none"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  {changeReason.length} / 10 {t('admin.contracts.minChars', 'minimum characters')}
                </p>
              </div>

              {/* Linked Dispute (Optional) */}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  {t('admin.contracts.relatedDispute', 'Related dispute (optional)')}:
                </label>

                {loadingDisputes ? (
                  <div className="flex items-center justify-center py-4">
                    <div className="animate-spin h-5 w-5 border-2 border-sky-500 border-t-transparent rounded-full"></div>
                    <span className="ml-2 text-sm text-gray-500 dark:text-gray-400">{t('admin.contracts.loadingDisputes', 'Loading disputes...')}</span>
                  </div>
                ) : (
                  <>
                    {/* Dropdown for existing disputes */}
                    {contractDisputes.length > 0 && (
                      <div className="mb-3">
                        <select
                          value={linkedDisputeId}
                          onChange={(e) => setLinkedDisputeId(e.target.value)}
                          className="w-full px-3 py-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent text-gray-900 dark:text-white"
                        >
                          <option value="">{t('admin.contracts.selectExistingDispute', 'Select existing dispute...')}</option>
                          {contractDisputes.map((dispute) => (
                            <option key={dispute.id} value={dispute.id}>
                              {dispute.disputeNumber || dispute.id} - {dispute.category || 'Sin categoría'} - {dispute.status}
                            </option>
                          ))}
                        </select>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                          {contractDisputes.length} {t('admin.contracts.disputesFound', 'dispute(s) found for this contract')}
                        </p>
                      </div>
                    )}

                    {/* Manual input for dispute ID */}
                    <div>
                      <label htmlFor="manualDisputeId" className="block text-xs text-gray-600 dark:text-gray-400 mb-1">
                        {t('admin.contracts.orEnterDisputeId', 'Or enter dispute ID manually')}:
                      </label>
                      <input
                        id="manualDisputeId"
                        type="text"
                        value={linkedDisputeId}
                        onChange={(e) => setLinkedDisputeId(e.target.value)}
                        placeholder="Ej: dispute-uuid-123"
                        className="w-full px-3 py-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent text-gray-900 dark:text-white text-sm"
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Warning */}
              <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-3">
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  <strong>{t('admin.contracts.important', 'Important')}:</strong> {t('admin.contracts.changeWarning', 'This change will be recorded in the contract history and both parties (client and worker) will be notified by email.')}
                </p>
              </div>
            </div>
            <div className="p-4 border-t border-gray-200 dark:border-gray-700 flex gap-3">
              <button
                onClick={() => setChangeStatusContract(null)}
                className="flex-1 px-4 py-2 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
              >
                {t('common.cancel', 'Cancel')}
              </button>
              <button
                onClick={handleChangeStatus}
                disabled={changingStatus || !newStatus || changeReason.trim().length < 10}
                className="flex-1 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {changingStatus ? t('admin.contracts.changing', 'Changing...') : t('admin.contracts.changeStatus', 'Change Status')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
