import { cierreDeReclamo } from '../../../shared/disputes/estadoDeCierre';
import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import axios from 'axios';
import { useSocket, useCambiosDeAdministracion } from '@/hooks/useSocket';
import { useAuth } from '@/hooks/useAuth';
import { Wifi, WifiOff, Bell } from 'lucide-react';
import DisputeSlaBadge from '@/components/admin/DisputeSlaBadge';
import { POLITICAS } from '../../../shared/constants/policies';
import { edadDeDisputa } from '../../../shared/disputes/sla';
import { fechaDelPedido } from '../../../shared/fechas/zonaArgentina';

const API_URL = import.meta.env.VITE_API_URL || '/api';

type SortField = 'reason' | 'category' | 'priority' | 'status' | 'date' | 'initiator' | 'against';
type SortDirection = 'asc' | 'desc' | null;

interface Dispute {
  id: string;
  reason: string;
  status: string;
  priority: string;
  category: string;
  importanceLevel?: 'low' | 'medium' | 'high' | 'critical';
  hasPayment?: boolean;
  payment?: {
    id: string;
    status: string;
    amount: number;
  } | null;
  createdAt: Date | string;
  initiatedBy: {
    id?: string;
    name: string;
    email?: string;
  };
  against: {
    id?: string;
    name: string;
    email?: string;
  };
  contract?: {
    id?: string;
    title?: string;
    price?: number;
  };
  resolution?: string;
  resolutionType?: string;
  resolutionAmount?: number;
  resolvedAt?: string | null;
  resolvedBy?: {
    id?: string;
    name: string;
  };
}

interface DisputeStats {
  total: number;
  /** Reclamos que todavía están en manos de las partes (reclamo directo). */
  negotiation?: number;
  open: number;
  inReview: number;
  resolved: number;
  byPriority: {
    low?: number;
    medium?: number;
    high?: number;
    urgent?: number;
  };
  byResolutionType: {
    full_release?: number;
    full_refund?: number;
    partial_refund?: number;
  };
}

/** Cuánto le queda a las partes para arreglarlo entre ellas; vencido, el reclamo pasa solo a mediación en el próximo barrido. */
const PlazoEntreLasPartes: React.FC<{ limite?: string | Date | null }> = ({ limite }) => {
  if (!limite) return <span className="text-xs text-gray-500 dark:text-gray-400">Plazo sin fecha</span>;
  const ms = new Date(limite).getTime() - Date.now();
  if (!Number.isFinite(ms)) return null;
  if (ms <= 0) return <span className="text-xs font-semibold text-red-600 dark:text-red-400">Plazo vencido: pasa solo a mediación</span>;
  const horas = Math.floor(ms / 3_600_000);
  const minutos = Math.floor((ms % 3_600_000) / 60_000);
  const poco = ms < 24 * 3_600_000;
  return <span className={`text-xs font-semibold ${poco ? 'text-amber-600 dark:text-amber-400' : 'text-sky-700 dark:text-sky-300'}`}>Quedan {horas} h {minutos} min</span>;
};

/**
 * El servidor manda las partes como `initiator` y `defendant` (con nombre y correo) y deja en `initiatedBy` / `against` solo el id. La lista leía `initiatedBy.name` y por eso la
 * columna «Partes» salía vacía («vs» solo); la búsqueda y el orden por nombre tampoco funcionaban (pedido del dueño, 2026-11-22).
 */
const parteDelReclamo = (objeto: any, id: unknown) => ({
  id: typeof id === 'string' ? id : (id as any)?.id ?? objeto?.id,
  name: String(objeto?.name || (id as any)?.name || 'Sin nombre'),
  email: objeto?.email ?? (id as any)?.email,
});
const normalizarReclamo = (d: any): Dispute => ({
  ...d,
  initiatedBy: parteDelReclamo(d?.initiator, d?.initiatedBy),
  against: parteDelReclamo(d?.defendant, d?.against),
});

const AdminDisputeManager: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isConnected, registerAdminDisputeCreatedHandler, registerAdminDisputeUpdatedHandler } = useSocket();
  const { token } = useAuth();

  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [stats, setStats] = useState<DisputeStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('');
  const [filterPriority, setFilterPriority] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>(null);
  const [realtimeAlert, setRealtimeAlert] = useState<string | null>(null);

  const fetchDisputes = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterStatus) params.append('status', filterStatus);
      if (filterPriority) params.append('priority', filterPriority);
      params.append('page', page.toString());
      params.append('limit', '20');

      const response = await axios.get(`${API_URL}/admin/disputes?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      setDisputes((response.data.data || []).map(normalizarReclamo));
      setTotalPages(response.data.pagination.pages);
    } catch (error) {
      console.error('Error fetching disputes:', error);
    } finally {
      setLoading(false);
    }
  };

  /**
   * Pasar un reclamo directo a mediación del equipo antes de que venza el plazo de las partes (pedido del dueño, 2026-11-21). Pide la justificación acá mismo: sin ella
   * el servidor rechaza, y con ella queda en el registro que ven las dos partes.
   */
  const pasarAMediacion = async (disputeId: string) => {
    const justificacion = window.prompt(`El reclamo está en manos de las partes por ${POLITICAS.RECLAMO_DIRECTO_HORAS} h. ¿Por qué pasarlo ya a mediación? (15 caracteres o más; lo ven las dos partes en el registro)`);
    if (justificacion === null) return;
    try {
      await axios.post(`${API_URL}/admin/disputes/${disputeId}/intervenir`, { justificacion }, { headers: { Authorization: `Bearer ${token}` } });
      await fetchDisputes();
      await fetchStats();
    } catch (error: any) {
      alert(error?.response?.data?.message || 'No se pudo pasar a mediación');
    }
  };

  const fetchStats = async () => {
    try {
      const response = await axios.get(`${API_URL}/admin/disputes/stats/overview`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setStats(response.data.data);
    } catch (error) {
      console.error('Error fetching stats:', error);
    }
  };

  useEffect(() => {
    fetchDisputes();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterStatus, filterPriority, page]);

  useEffect(() => {
    fetchStats();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Real-time handlers
  const handleNewDispute = useCallback((data: any) => {
    setRealtimeAlert(`${t('admin.disputes.newDispute', 'New dispute')}: ${data.dispute?.reason || t('admin.disputes.noReason', 'No reason')}`);
    setDisputes(prev => [normalizarReclamo(data.dispute), ...prev]);
    // Refresh stats
    fetchStats();
    // Auto-hide alert after 5 seconds
    setTimeout(() => setRealtimeAlert(null), 5000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDisputeUpdated = useCallback((data: any) => {
    setRealtimeAlert(`${t('admin.disputes.disputeUpdated', 'Dispute updated')}: ${data.dispute?.reason || t('admin.disputes.noReason', 'No reason')}`);
    setDisputes(prev =>
      prev.map(d => (d.id === data.dispute?.id || d.id === data.dispute?.id) ? { ...d, ...data.dispute, initiatedBy: d.initiatedBy, against: d.against } : d)
    );
    // Refresh stats
    fetchStats();
    // Auto-hide alert after 5 seconds
    setTimeout(() => setRealtimeAlert(null), 5000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const bajas = [registerAdminDisputeCreatedHandler(handleNewDispute), registerAdminDisputeUpdatedHandler(handleDisputeUpdated)];
    return () => bajas.forEach((baja) => baja());
  }, [registerAdminDisputeCreatedHandler, registerAdminDisputeUpdatedHandler, handleNewDispute, handleDisputeUpdated]);

  // Un reclamo nuevo o resuelto, aunque lo cambie otra persona o un cron: la lista y los números se recargan solos.
  useCambiosDeAdministracion(['dispute'], () => {
    fetchDisputes();
    fetchStats();
  });

  const getStatusBadge = (status: string, resolucion?: string | null) => {
    const cierre = status === 'cancelled' ? cierreDeReclamo(resolucion) : null;
    const styles = {
      negotiation: 'bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-300',
      open: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
      in_review: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
      awaiting_info: 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400',
      resolved_released: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
      resolved_refunded: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
      resolved_partial: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
      cancelled: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
    };

    const labels = {
      negotiation: 'Reclamo directo (entre las partes)',
      // «Cancelado» guarda tres finales distintos: un acuerdo o un retiro están RESUELTOS; solo el cierre del equipo es «sin decisión».
      cancelled: cierre?.texto ?? 'Cerrada sin decisión',
      open: t('common.status.open', 'Open'),
      in_review: t('common.status.inReview', 'In Review'),
      awaiting_info: t('common.status.awaitingInfo', 'Awaiting Info'),
      resolved_released: t('common.status.resolved', 'Resolved'),
      resolved_refunded: t('common.status.resolved', 'Resolved'),
      resolved_partial: t('common.status.resolved', 'Resolved'),
    };

    return (
      <span className={`px-2 py-1 rounded-full text-xs font-medium ${cierre?.resuelto ? styles.resolved_released : styles[status as keyof typeof styles] || styles.open}`}>
        {labels[status as keyof typeof labels] || status}
      </span>
    );
  };

  const getPriorityBadge = (priority: string) => {
    const styles = {
      low: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
      medium: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
      high: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300',
      urgent: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300 animate-pulse',
    };

    const labels = {
      low: t('common.priority.low', 'Low'),
      medium: t('common.priority.medium', 'Medium'),
      high: t('common.priority.high', 'High'),
      urgent: t('common.priority.urgent', 'Urgent'),
    };

    const icons = {
      low: '○',
      medium: '◐',
      high: '●',
      urgent: '⚠️',
    };

    return (
      <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${styles[priority as keyof typeof styles] || styles.medium}`}>
        <span>{icons[priority as keyof typeof icons] || '○'}</span>
        {labels[priority as keyof typeof labels] || priority}
      </span>
    );
  };

  const getImportanceBadge = (importance: string | undefined) => {
    if (!importance) return null;

    const styles = {
      low: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-600',
      medium: 'bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300 border border-sky-200 dark:border-sky-700',
      high: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 border border-amber-200 dark:border-amber-700',
      critical: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300 border border-red-200 dark:border-red-700 animate-pulse',
    };

    const labels = {
      low: t('admin.disputes.importanceLow', 'Importance: Low'),
      medium: t('admin.disputes.importanceMedium', 'Importance: Medium'),
      high: t('admin.disputes.importanceHigh', 'Importance: High'),
      critical: t('admin.disputes.importanceCritical', 'CRITICAL'),
    };

    return (
      <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${styles[importance as keyof typeof styles] || styles.medium}`}>
        {labels[importance as keyof typeof labels] || importance}
      </span>
    );
  };

  const getPaymentBadge = (hasPayment: boolean | undefined) => {
    if (hasPayment) {
      return (
        <span title="DOAPP tiene dinero retenido de este trabajo: el equipo puede liberarlo o devolverlo al resolver." className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300">
          <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
          </svg>
          {t('admin.disputes.withPayment', 'Con pago retenido')}
        </span>
      );
    }
    return (
      <span title="DOAPP no tiene un pago retenido de este trabajo: la decisión es sobre el trabajo y no hay dinero para liberar ni devolver desde acá." className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
        <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
          <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
        </svg>
        {t('admin.disputes.withoutPayment', 'Sin pago retenido')}
      </span>
    );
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

  const getPriorityOrder = (priority: string): number => {
    const order: Record<string, number> = {
      'urgent': 4,
      'high': 3,
      'medium': 2,
      'low': 1
    };
    return order[priority] || 0;
  };

  const getStatusOrder = (status: string): number => {
    const order: Record<string, number> = {
      'open': 1,
      'in_review': 2,
      'awaiting_info': 3,
      'resolved_released': 4,
      'resolved_refunded': 5,
      'resolved_partial': 6
    };
    return order[status] || 0;
  };

  const getFilteredDisputes = () => {
    return disputes.filter((dispute) => {
      const disputeId = dispute.id || '';
      const matchesSearch =
        searchQuery === "" ||
        disputeId.toLowerCase().includes(searchQuery.toLowerCase()) ||
        dispute.reason.toLowerCase().includes(searchQuery.toLowerCase()) ||
        dispute.initiatedBy.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        dispute.against.name.toLowerCase().includes(searchQuery.toLowerCase());
      const disputeDate = new Date(dispute.createdAt);
      const matchesDateFrom = !dateFrom || disputeDate >= fechaDelPedido(dateFrom);
      const matchesDateTo = !dateTo || disputeDate <= fechaDelPedido(dateTo, 'final');
      return matchesSearch && matchesDateFrom && matchesDateTo;
    });
  };

  const getSortedDisputes = () => {
    const filtered = getFilteredDisputes();
    if (!sortField || !sortDirection) return filtered;

    return [...filtered].sort((a, b) => {
      let comparison = 0;

      switch (sortField) {
        case 'reason':
          comparison = a.reason.localeCompare(b.reason, 'es');
          break;
        case 'category':
          comparison = a.category.localeCompare(b.category, 'es');
          break;
        case 'initiator':
          comparison = a.initiatedBy.name.localeCompare(b.initiatedBy.name, 'es');
          break;
        case 'against':
          comparison = a.against.name.localeCompare(b.against.name, 'es');
          break;
        case 'priority':
          comparison = getPriorityOrder(a.priority) - getPriorityOrder(b.priority);
          break;
        case 'status':
          comparison = getStatusOrder(a.status) - getStatusOrder(b.status);
          break;
        case 'date':
          comparison = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
          break;
      }

      return sortDirection === 'asc' ? comparison : -comparison;
    });
  };

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) {
      return (
        <svg className="w-4 h-4 opacity-40" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
        </svg>
      );
    }
    return sortDirection === 'asc' ? (
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
      </svg>
    ) : (
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
      </svg>
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 py-8">
      <div className="max-w-7xl mx-auto px-4">
        {/* Real-time Alert */}
        {realtimeAlert && (
          <div className="mb-4 p-4 bg-yellow-100 dark:bg-yellow-900/30 border border-yellow-200 dark:border-yellow-800 rounded-lg flex items-center gap-3 animate-pulse">
            <Bell className="h-5 w-5 text-yellow-600 dark:text-yellow-400" />
            <span className="text-yellow-800 dark:text-yellow-200 font-medium">{realtimeAlert}</span>
          </div>
        )}

        {/* Header */}
        <div className="mb-8 flex justify-between items-start">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <h1 className="text-3xl font-bold text-gray-900 dark:text-white">{t('admin.disputes.title', 'Dispute Management')}</h1>
              {/* Connection indicator */}
              <span className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${
                isConnected
                  ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                  : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'
              }`}>
                {isConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
                {isConnected ? 'Live' : 'Offline'}
              </span>
            </div>
            <p className="text-gray-600 dark:text-gray-400">{t('admin.disputes.subtitle', 'Manage and resolve contract disputes')}</p>
          </div>
          <button
            onClick={() => navigate('/admin/disputes/create')}
            className="flex items-center gap-2 px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-lg transition shadow-md hover:shadow-lg"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            {t('admin.disputes.create', 'Create Dispute')}
          </button>
        </div>

        {/* Stats */}
        {stats && (
          <div className="grid grid-cols-1 md:grid-cols-5 gap-6 mb-8">
            <div
              onClick={() => { setFilterStatus(''); setPage(1); }}
              className={`bg-white dark:bg-gray-800 rounded-lg shadow p-6 cursor-pointer transform hover:scale-105 hover:shadow-lg transition-all duration-200 ${filterStatus === '' ? 'ring-2 ring-sky-500' : ''}`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400">{t('common.total', 'Total')}</p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-white">{stats.total}</p>
                </div>
                <div className="w-12 h-12 bg-gray-100 dark:bg-gray-700 rounded-full flex items-center justify-center">
                  <svg className="w-6 h-6 text-gray-600 dark:text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </div>
              </div>
            </div>

            <div
              onClick={() => { setFilterStatus('negotiation'); setPage(1); }}
              className={`bg-white dark:bg-gray-800 rounded-lg shadow p-6 cursor-pointer transform hover:scale-105 hover:shadow-lg transition-all duration-200 ${filterStatus === 'negotiation' ? 'ring-2 ring-sky-500' : ''}`}
              data-testid="tarjeta-entre-las-partes"
            >
              <p className="text-sm text-gray-600 dark:text-gray-400">Entre las partes</p>
              <p className="text-2xl font-bold text-sky-600">{stats.negotiation ?? 0}</p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Lo están hablando ellos ({POLITICAS.RECLAMO_DIRECTO_HORAS} h)</p>
            </div>

            <div
              onClick={() => { setFilterStatus('open'); setPage(1); }}
              className={`bg-white dark:bg-gray-800 rounded-lg shadow p-6 cursor-pointer transform hover:scale-105 hover:shadow-lg transition-all duration-200 ${filterStatus === 'open' ? 'ring-2 ring-yellow-500' : ''}`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400">{t('common.status.open', 'Open')}</p>
                  <p className="text-2xl font-bold text-yellow-600">{stats.open}</p>
                </div>
                <div className="w-12 h-12 bg-yellow-100 dark:bg-yellow-900/30 rounded-full flex items-center justify-center">
                  <svg className="w-6 h-6 text-yellow-600" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                  </svg>
                </div>
              </div>
            </div>

            <div
              onClick={() => { setFilterStatus('in_review'); setPage(1); }}
              className={`bg-white dark:bg-gray-800 rounded-lg shadow p-6 cursor-pointer transform hover:scale-105 hover:shadow-lg transition-all duration-200 ${filterStatus === 'in_review' ? 'ring-2 ring-blue-500' : ''}`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400">{t('common.status.inReview', 'In Review')}</p>
                  <p className="text-2xl font-bold text-blue-600">{stats.inReview}</p>
                </div>
                <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900/30 rounded-full flex items-center justify-center">
                  <svg className="w-6 h-6 text-blue-600" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M9 2a1 1 0 000 2h2a1 1 0 100-2H9z" />
                    <path fillRule="evenodd" d="M4 5a2 2 0 012-2 3 3 0 003 3h2a3 3 0 003-3 2 2 0 012 2v11a2 2 0 01-2 2H6a2 2 0 01-2-2V5zm3 4a1 1 0 000 2h.01a1 1 0 100-2H7zm3 0a1 1 0 000 2h3a1 1 0 100-2h-3zm-3 4a1 1 0 100 2h.01a1 1 0 100-2H7zm3 0a1 1 0 100 2h3a1 1 0 100-2h-3z" clipRule="evenodd" />
                  </svg>
                </div>
              </div>
            </div>

            <div
              onClick={() => { setFilterStatus('resolved'); setPage(1); }}
              className={`bg-white dark:bg-gray-800 rounded-lg shadow p-6 cursor-pointer transform hover:scale-105 hover:shadow-lg transition-all duration-200 ${filterStatus === 'resolved' ? 'ring-2 ring-green-500' : ''}`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400">{t('common.status.resolved', 'Resolved')}</p>
                  <p className="text-2xl font-bold text-green-600">{stats.resolved}</p>
                </div>
                <div className="w-12 h-12 bg-green-100 dark:bg-green-900/30 rounded-full flex items-center justify-center">
                  <svg className="w-6 h-6 text-green-600" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                  </svg>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Cuanto llevan las abiertas de esta pagina, contra el objetivo interno */}
        {(() => {
          const abiertas = disputes.filter((d) => !/^resolved|^cancelled|^closed/.test(d.status));
          if (abiertas.length === 0) return null;
          const niveles = abiertas.map((d) => edadDeDisputa(d.createdAt, { esperandoAParte: d.status === 'awaiting_info' }).nivel);
          const vencidas = niveles.filter((n) => n === 'vencida').length;
          const alLimite = niveles.filter((n) => n === 'al_limite').length;
          const esperando = niveles.filter((n) => n === 'esperando').length;
          return (
            <div className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm dark:border-slate-700 dark:bg-gray-800">
              <span className="font-medium text-slate-800 dark:text-slate-100">
                Tiempo de resolución: objetivo {POLITICAS.DISPUTA_OBJETIVO_RESOLUCION_DIAS} días, máximo {POLITICAS.DISPUTA_MAXIMO_RESOLUCION_DIAS}.
              </span>
              {vencidas > 0 && (
                <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800 dark:bg-red-900/40 dark:text-red-200">
                  {vencidas} pasaron el máximo
                </span>
              )}
              {alLimite > 0 && (
                <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                  {alLimite} pasaron el objetivo
                </span>
              )}
              {esperando > 0 && (
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                  {esperando} esperando a una parte
                </span>
              )}
              {vencidas === 0 && alLimite === 0 && (
                <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
                  todas en plazo
                </span>
              )}
              <span className="text-xs text-slate-500 dark:text-slate-400">Solo lo ve el equipo; no es una promesa al usuario.</span>
            </div>
          );
        })()}

        {/* Priority Distribution */}
        {stats && stats.byPriority && (
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6 mb-8">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">{t('admin.disputes.priorityDistribution', 'Priority Distribution')}</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">{t('admin.disputes.priorityFilterHint', 'Click a priority to filter (click again to clear)')}</p>
            <div className="flex flex-wrap gap-4">
              {([
                { key: 'low', icon: '○', label: t('common.priority.low', 'Low'), count: stats.byPriority.low || 0, box: 'bg-gray-50 dark:bg-gray-700', icoCls: 'text-gray-400', txtCls: 'text-gray-600 dark:text-gray-300', numCls: 'text-gray-900 dark:text-white', ring: 'ring-gray-400' },
                { key: 'medium', icon: '◐', label: t('common.priority.medium', 'Medium'), count: stats.byPriority.medium || 0, box: 'bg-blue-50 dark:bg-blue-900/20', icoCls: 'text-blue-500', txtCls: 'text-blue-600 dark:text-blue-300', numCls: 'text-blue-700 dark:text-blue-200', ring: 'ring-blue-400' },
                { key: 'high', icon: '●', label: t('common.priority.high', 'High'), count: stats.byPriority.high || 0, box: 'bg-orange-50 dark:bg-orange-900/20', icoCls: 'text-orange-500', txtCls: 'text-orange-600 dark:text-orange-300', numCls: 'text-orange-700 dark:text-orange-200', ring: 'ring-orange-400' },
                { key: 'urgent', icon: '⚠️', label: t('common.priority.urgent', 'Urgent'), count: stats.byPriority.urgent || 0, box: 'bg-red-50 dark:bg-red-900/20', icoCls: '', txtCls: 'text-red-600 dark:text-red-300', numCls: 'text-red-700 dark:text-red-200', ring: 'ring-red-400' },
              ] as const).map((p) => (
                <button
                  key={p.key}
                  onClick={() => { setFilterPriority(filterPriority === p.key ? '' : p.key); setPage(1); }}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg cursor-pointer transform hover:scale-105 transition-all duration-200 ${p.box} ${filterPriority === p.key ? `ring-2 ${p.ring}` : ''}`}
                >
                  <span className={p.icoCls}>{p.icon}</span>
                  <span className={`text-sm ${p.txtCls}`}>{p.label}:</span>
                  <span className={`font-bold ${p.numCls}`}>{p.count}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Filters */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
            {/* Search */}
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('common.search', 'Search')}</label>
              <input
                type="text"
                placeholder={t('admin.disputes.searchPlaceholder', 'Search by ID, reason or user...')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('common.status.label', 'Status')}</label>
              <select
                value={filterStatus}
                onChange={(e) => {
                  setFilterStatus(e.target.value);
                  setPage(1);
                }}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
              >
                <option value="">{t('common.all', 'All')}</option>
                <option value="negotiation">Entre las partes (reclamo directo)</option>
                <option value="open">{t('common.status.open', 'Open')}</option>
                <option value="in_review">{t('common.status.inReview', 'In Review')}</option>
                <option value="awaiting_info">{t('common.status.awaitingInfo', 'Awaiting Info')}</option>
                <option value="resolved_released">{t('admin.disputes.resolvedReleased', 'Resolved - Released')}</option>
                <option value="resolved_refunded">{t('admin.disputes.resolvedRefunded', 'Resolved - Refunded')}</option>
                <option value="resolved_partial">{t('admin.disputes.resolvedPartial', 'Resolved - Partial')}</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('common.dateFrom', 'From')}</label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('common.dateTo', 'To')}</label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
              />
            </div>

            <div className="flex items-end">
              <button
                onClick={() => {
                  setFilterStatus('');
                  setFilterPriority('');
                  setDateFrom('');
                  setDateTo('');
                  setPage(1);
                }}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
              >
                {t('common.clearFilters', 'Clear Filters')}
              </button>
            </div>
          </div>
        </div>

        {/* Disputes Table */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
          {loading ? (
            <div className="p-12 text-center">
              <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
            </div>
          ) : disputes.length === 0 ? (
            <div className="p-12 text-center">
              <svg className="mx-auto h-12 w-12 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <p className="mt-4 text-gray-600 dark:text-gray-400">{t('admin.disputes.noDisputes', 'No disputes found')}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50 dark:bg-gray-700">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      ID
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      <button
                        onClick={() => handleSort('priority')}
                        className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-white transition-colors"
                      >
                        {t('common.priority.label', 'Priority')}
                        <SortIcon field="priority" />
                      </button>
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      <button
                        onClick={() => handleSort('reason')}
                        className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-white transition-colors"
                      >
                        {t('admin.disputes.reason', 'Reason')}
                        <SortIcon field="reason" />
                      </button>
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      <button
                        onClick={() => handleSort('category')}
                        className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-white transition-colors"
                      >
                        {t('common.category', 'Category')}
                        <SortIcon field="category" />
                      </button>
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      {t('admin.disputes.parties', 'Parties')}
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      <button
                        onClick={() => handleSort('status')}
                        className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-white transition-colors"
                      >
                        {t('common.status.label', 'Status')}
                        <SortIcon field="status" />
                      </button>
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      {t('admin.disputes.payment', 'Payment')}
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      <button
                        onClick={() => handleSort('date')}
                        className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-white transition-colors"
                      >
                        {t('common.date', 'Date')}
                        <SortIcon field="date" />
                      </button>
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      {t('common.actions', 'Actions')}
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                  {getSortedDisputes().map((dispute) => (
                    <tr key={dispute.id} className="hover:bg-gray-50 dark:hover:bg-gray-700">
                      <td className="px-6 py-4">
                        <div className="text-xs font-mono text-gray-600 dark:text-gray-400" title={dispute.id}>
                          {(dispute.id || '').slice(-8).toUpperCase()}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex flex-col gap-1">
                          <span title={(dispute as any).autoPriorityReason ? `Prioridad calculada: ${(dispute as any).autoPriorityReason}` : 'Prioridad calculada según el monto y el tipo de reclamo'}>{getPriorityBadge(dispute.priority)}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <p className="text-sm font-medium text-gray-900 dark:text-white line-clamp-2">
                          {dispute.reason}
                        </p>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <p className="text-sm text-gray-600 dark:text-gray-400 capitalize">
                          {dispute.category.replace(/_/g, ' ')}
                        </p>
                      </td>
                      <td className="px-6 py-4">
                        <p className="text-sm text-gray-900 dark:text-white">
                          {dispute.initiatedBy.id ? (
                            <Link to={`/profile/${dispute.initiatedBy.id}`} className="text-sky-600 hover:underline dark:text-sky-400" data-testid="parte-que-reclama">{dispute.initiatedBy.name}</Link>
                          ) : dispute.initiatedBy.name}
                          {(dispute as any).premium && (
                            <span className="ml-1.5 inline-flex items-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300" title="Membresía PRO: prioridad de soporte">PRO</span>
                          )}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          vs{' '}
                          {dispute.against.id ? (
                            <Link to={`/profile/${dispute.against.id}`} className="text-sky-600 hover:underline dark:text-sky-400" data-testid="parte-reclamada">{dispute.against.name}</Link>
                          ) : dispute.against.name}
                        </p>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        {getStatusBadge(dispute.status, (dispute as any).resolution)}
                        {dispute.status === 'negotiation' && (
                          <div className="mt-1.5 space-y-1" data-testid="plazo-entre-las-partes">
                            <PlazoEntreLasPartes limite={(dispute as any).negotiationDeadline} />
                            <button
                              type="button"
                              onClick={() => pasarAMediacion(dispute.id)}
                              className="rounded-md border border-sky-300 px-2 py-0.5 text-xs font-semibold text-sky-700 hover:bg-sky-50 dark:border-sky-700 dark:text-sky-300 dark:hover:bg-sky-900/20"
                              title="El plazo es de las partes. Pasarlo antes a mediación exige una justificación que queda en el registro."
                              data-testid="pasar-a-mediacion"
                            >
                              Pasar a mediación
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        {getPaymentBadge(dispute.hasPayment)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 dark:text-gray-400">
                        <div>{new Date(dispute.createdAt).toLocaleDateString('es-AR')}</div>
                        <div className="text-xs">{new Date(dispute.createdAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</div>
                        <div className="mt-1">
                          <DisputeSlaBadge createdAt={dispute.createdAt} resolvedAt={dispute.resolvedAt} status={dispute.status} compact />
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                        <button
                          onClick={() => navigate(`/admin/disputes/${dispute.id}`)}
                          className="text-blue-600 hover:text-blue-900 dark:text-blue-400 dark:hover:text-blue-300"
                        >
                          {t('common.viewDetails', 'View Details')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="bg-gray-50 dark:bg-gray-700 px-4 py-3 flex items-center justify-between border-t border-gray-200 dark:border-gray-600">
              <div className="flex-1 flex justify-between sm:hidden">
                <button
                  onClick={() => setPage(page - 1)}
                  disabled={page === 1}
                  className="relative inline-flex items-center px-4 py-2 border border-gray-300 text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50"
                >
                  {t('common.previous', 'Previous')}
                </button>
                <button
                  onClick={() => setPage(page + 1)}
                  disabled={page === totalPages}
                  className="ml-3 relative inline-flex items-center px-4 py-2 border border-gray-300 text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50"
                >
                  {t('common.next', 'Next')}
                </button>
              </div>
              <div className="hidden sm:flex-1 sm:flex sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm text-gray-700 dark:text-gray-300">
                    {t('common.pageOf', 'Page')} <span className="font-medium">{page}</span> {t('common.of', 'of')} <span className="font-medium">{totalPages}</span>
                  </p>
                </div>
                <div>
                  <nav className="relative z-0 inline-flex rounded-md shadow-sm -space-x-px">
                    <button
                      onClick={() => setPage(page - 1)}
                      disabled={page === 1}
                      className="relative inline-flex items-center px-2 py-2 rounded-l-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
                    >
                      {t('common.previous', 'Previous')}
                    </button>
                    <button
                      onClick={() => setPage(page + 1)}
                      disabled={page === totalPages}
                      className="relative inline-flex items-center px-2 py-2 rounded-r-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
                    >
                      {t('common.next', 'Next')}
                    </button>
                  </nav>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default AdminDisputeManager;
