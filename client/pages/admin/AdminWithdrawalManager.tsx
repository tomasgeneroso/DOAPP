import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams, Link } from 'react-router-dom';
import IdBadge from '../../components/admin/IdBadge';
import { statusDescription, withdrawalStatusDescriptions } from '../../utils/statusDescriptions';
import { WithdrawalRequest } from '../../types';
import { useSocket, useCambiosDeAdministracion } from '@/hooks/useSocket';
import {
  ArrowDownCircle,
  DollarSign,
  CheckCircle,
  XCircle,
  Search,
  Clock,
  Loader2,
  AlertCircle,
  Upload,
  Eye,
  User,
  Building2,
  Hash,
  Calendar,
  FileText,
  TrendingUp,
  TrendingDown,
  Wifi,
  WifiOff,
  Bell
} from 'lucide-react';
import Button from '../../components/ui/Button';
import Transicion from "../../components/ui/Transicion";
import { useToast } from "../../components/ui/Toast";
import HistorialDePagosATrabajadores from "../../components/admin/HistorialDePagosATrabajadores";
import { useAuth } from "../../hooks/useAuth";

const PASOS_DEL_RETIRO = [
  ['aprobado', 'Aprobó'],
  ['procesado', 'Pasó a «en proceso»'],
  ['completado', 'Completó'],
  ['rechazado', 'Rechazó'],
] as const;
const ROLES = { owner: 'dueño', super_admin: 'super admin', admin: 'admin', support: 'soporte' } as Record<string, string>;

export default function AdminWithdrawalManager() {
  const { t } = useTranslation();
  // Spec 009, C6: soporte aprueba y rechaza, pero no transfiere (su tope diario es $0): no ve «Procesar» ni «Completar».
  const { user: quienMira } = useAuth() as any;
  const puedeTransferir = ['owner', 'super_admin', 'admin'].includes(String(quienMira?.adminRole || ''));
  const { isConnected, registerAdminWithdrawalCreatedHandler, registerAdminWithdrawalUpdatedHandler } = useSocket();
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Si el servidor frena el movimiento con un código de la guía de errores (p. ej. SALDO-NO-CIERRA-LIBRO), se muestra el enlace a su explicación.
  const [guiaDelError, setGuiaDelError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const toast = useToast();
  // El aviso de éxito sale abajo a la derecha, a la vista y con la X para cerrarlo (antes era un cuadro arriba de la lista que no se veía al bajar).
  useEffect(() => {
    if (!success) return;
    toast.success(success);
    setSuccess(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [success]);
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [urlParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState(urlParams.get('search') || '');

  const [selectedWithdrawal, setSelectedWithdrawal] = useState<WithdrawalRequest | null>(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  /** La referencia o número de operación de la transferencia (texto). */
  const [proofOfTransfer, setProofOfTransfer] = useState('');
  /** El comprobante de la transferencia que el administrador hizo a mano desde Mercado Pago (imagen o PDF). */
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [adminNotes, setAdminNotes] = useState('');
  const [realtimeAlert, setRealtimeAlert] = useState<string | null>(null);

  // Real-time handlers
  const handleNewWithdrawal = useCallback((data: any) => {
    const amount = data.withdrawal?.amount?.toLocaleString('es-AR') || '0';
    setRealtimeAlert(`${t('admin.withdrawals.newRequest', 'New withdrawal request')}: $${amount}`);
    setWithdrawals(prev => [data.withdrawal, ...prev]);
    // Refresh stats
    loadData();
    setTimeout(() => setRealtimeAlert(null), 5000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleWithdrawalUpdated = useCallback((data: any) => {
    const amount = data.withdrawal?.amount?.toLocaleString('es-AR') || '0';
    setRealtimeAlert(`${t('admin.withdrawals.updated', 'Withdrawal updated')}: $${amount} - ${data.previousStatus} → ${data.withdrawal?.status}`);
    setWithdrawals(prev =>
      prev.map(w => (w.id === data.withdrawal?.id) ? { ...w, ...data.withdrawal } : w)
    );
    // Refresh stats
    loadData();
    setTimeout(() => setRealtimeAlert(null), 5000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const bajas = [registerAdminWithdrawalCreatedHandler(handleNewWithdrawal), registerAdminWithdrawalUpdatedHandler(handleWithdrawalUpdated)];
    return () => bajas.forEach((baja) => baja());
  }, [registerAdminWithdrawalCreatedHandler, registerAdminWithdrawalUpdatedHandler, handleNewWithdrawal, handleWithdrawalUpdated]);

  // Un retiro nuevo o que cambió de estado (lo pidió o lo canceló la persona, lo movió otro administrador): la lista se recarga sola.
  useCambiosDeAdministracion(['withdrawal'], () => loadData());

  useEffect(() => {
    // Debounced: the search now costs a query, so it should not fire per keystroke.
    const t = setTimeout(() => loadData(), searchQuery ? 350 : 0);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterStatus, searchQuery]);

  const loadData = async () => {
    try {
      const token = localStorage.getItem('token');

      // Load withdrawals
      const params = new URLSearchParams();
      if (filterStatus !== 'all') {
        params.append('status', filterStatus);
      }
      // Searched in SQL over every retiro, not over the page that happened to
      // arrive -- otherwise a match outside the current page is invisible.
      const q = searchQuery.trim();
      if (q) params.append('search', q);

      const withdrawalsRes = await fetch(`/api/admin/withdrawals?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const withdrawalsData = await withdrawalsRes.json();

      if (withdrawalsData.success) {
        setWithdrawals(withdrawalsData.withdrawals || []);
        setStats(withdrawalsData.stats || null);
      }
    } catch (err: any) {
      setError(err.message || t('admin.withdrawals.errorLoadingData', 'Error loading data'));
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async (id: string) => {
    if (!confirm(t('admin.withdrawals.confirmApprove', 'Approve this withdrawal request?'))) return;

    setProcessing(id);
    setError(null);
    setSuccess(null);

    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`/api/admin/withdrawals/${id}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ adminNotes }),
      });

      const data = await response.json();

      if (data.success) {
        setSuccess(t('admin.withdrawals.approvedSuccess', 'Request approved successfully'));
        await loadData();
        setAdminNotes('');
      } else {
        setError(data.message || t('admin.withdrawals.errorApproving', 'Error approving'));
        setGuiaDelError(typeof data.guia === 'string' ? data.guia : null);
      }
    } catch (err: any) {
      setError(err.message || t('admin.withdrawals.errorApproving', 'Error approving'));
    } finally {
      setProcessing(null);
    }
  };

  const handleProcessing = async (id: string) => {
    if (!confirm(t('admin.withdrawals.confirmProcessing', 'Mark as processing transfer?'))) return;

    setProcessing(id);
    setError(null);
    setSuccess(null);

    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`/api/admin/withdrawals/${id}/processing`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });

      const data = await response.json();

      if (data.success) {
        setSuccess(t('admin.withdrawals.processingSuccess', 'Marked as processing'));
        await loadData();
      } else {
        setError(data.message || t('admin.withdrawals.errorProcessing', 'Error processing'));
        setGuiaDelError(typeof data.guia === 'string' ? data.guia : null);
      }
    } catch (err: any) {
      setError(err.message || t('admin.withdrawals.errorProcessing', 'Error processing'));
    } finally {
      setProcessing(null);
    }
  };

  const handleComplete = async (id: string) => {
    if (!confirm(t('admin.withdrawals.confirmComplete', 'Mark as completed? This will deduct the user balance.'))) return;

    // El comprobante es lo que prueba que la plata salió: un archivo (lo normal: la captura o el PDF de Mercado Pago) o, al menos, el número de operación.
    if (!proofFile && !proofOfTransfer.trim()) {
      setError(t('admin.withdrawals.proofRequiredFile', 'Subí el comprobante de la transferencia (o escribí el número de operación).'));
      return;
    }

    setProcessing(id);
    setError(null);
    setSuccess(null);

    try {
      const token = localStorage.getItem('token');

      // 1) Se sube el comprobante. Si falla, no se completa el retiro: el descuento del saldo no se hace sin el respaldo.
      let comprobante = proofOfTransfer.trim();
      if (proofFile) {
        const fd = new FormData();
        fd.append('file', proofFile);
        const subida = await fetch('/api/admin/payments/upload-proof', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
        const datosSubida = await subida.json().catch(() => null);
        if (!datosSubida?.success || !datosSubida.url) {
          setError(datosSubida?.message || 'No se pudo subir el comprobante. El retiro NO se completó.');
          return;
        }
        comprobante = datosSubida.url;
      }

      const response = await fetch(`/api/admin/withdrawals/${id}/complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        // Con archivo, el número de operación (si lo escribieron) queda en las notas del retiro.
        body: JSON.stringify({ proofOfTransfer: comprobante, ...(proofFile && proofOfTransfer.trim() ? { adminNotes: `Operación: ${proofOfTransfer.trim()}` } : {}) }),
      });

      const data = await response.json();

      if (data.success) {
        setSuccess(t('admin.withdrawals.completedSuccess', 'Withdrawal completed successfully'));
        await loadData();
        setProofOfTransfer('');
        setProofFile(null);
        setShowDetailsModal(false);
      } else {
        setError(data.message || t('admin.withdrawals.errorCompleting', 'Error completing'));
        setGuiaDelError(typeof data.guia === 'string' ? data.guia : null);
      }
    } catch (err: any) {
      setError(err.message || t('admin.withdrawals.errorCompleting', 'Error completing'));
    } finally {
      setProcessing(null);
    }
  };

  const handleReject = async (id: string) => {
    if (!confirm(t('admin.withdrawals.confirmReject', 'Reject this withdrawal request?'))) return;

    if (!rejectionReason.trim()) {
      setError(t('admin.withdrawals.rejectionRequired', 'You must enter a rejection reason'));
      return;
    }

    setProcessing(id);
    setError(null);
    setSuccess(null);

    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`/api/admin/withdrawals/${id}/reject`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ rejectionReason }),
      });

      const data = await response.json();

      if (data.success) {
        setSuccess(t('admin.withdrawals.rejectedSuccess', 'Request rejected successfully'));
        await loadData();
        setRejectionReason('');
        setShowDetailsModal(false);
      } else {
        setError(data.message || t('admin.withdrawals.errorRejecting', 'Error rejecting'));
      }
    } catch (err: any) {
      setError(err.message || t('admin.withdrawals.errorRejecting', 'Error rejecting'));
    } finally {
      setProcessing(null);
    }
  };

  const getStatusBadge = (status: string) => {
    const badges = {
      pending: {
        color: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-200',
        icon: <Clock className="w-4 h-4" />,
        text: t('common.status.pending', 'Pending'),
      },
      approved: {
        color: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-200',
        icon: <CheckCircle className="w-4 h-4" />,
        text: t('common.status.approved', 'Approved'),
      },
      processing: {
        color: 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-200',
        icon: <Loader2 className="w-4 h-4 animate-spin" />,
        text: t('common.status.processing', 'Processing'),
      },
      completed: {
        color: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-200',
        icon: <CheckCircle className="w-4 h-4" />,
        text: t('common.status.completed', 'Completed'),
      },
      rejected: {
        color: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-200',
        icon: <XCircle className="w-4 h-4" />,
        text: t('common.status.rejected', 'Rejected'),
      },
      cancelled: {
        color: 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-200',
        icon: <XCircle className="w-4 h-4" />,
        text: t('common.status.cancelled', 'Cancelled'),
      },
    };

    const badge = badges[status as keyof typeof badges] || badges.pending;

    return (
      <span
        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-medium cursor-help ${badge.color}`}
        title={statusDescription(withdrawalStatusDescriptions, status)}
      >
        {badge.icon}
        {badge.text}
      </span>
    );
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center min-h-screen">
        <Loader2 className="h-12 w-12 animate-spin text-sky-600" />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      {/* Real-time Alert */}
      {realtimeAlert && (
        <div className="mb-4 p-4 bg-yellow-100 dark:bg-yellow-900/30 border border-yellow-200 dark:border-yellow-800 rounded-lg flex items-center gap-3 animate-pulse">
          <Bell className="h-5 w-5 text-yellow-600 dark:text-yellow-400" />
          <span className="text-yellow-800 dark:text-yellow-200 font-medium">{realtimeAlert}</span>
        </div>
      )}

      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">
            {t('admin.withdrawals.title', 'Withdrawal Management')}
          </h1>
          <span className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${
            isConnected
              ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
              : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'
          }`}>
            {isConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {isConnected ? 'Live' : 'Offline'}
          </span>
        </div>
        <p className="text-gray-600 dark:text-gray-400">
          {t('admin.withdrawals.subtitle', 'Manage user withdrawal requests')}
        </p>
      </div>

      {/* Alerts */}
      <Transicion mostrar={!!error}>
      {error && (
        <div className="mb-6 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
          <p className="text-red-800 dark:text-red-200">{error}</p>
          {guiaDelError && (
            <Link to={guiaDelError} className="mt-2 inline-block text-sm font-medium text-sky-700 underline dark:text-sky-300">
              Ver qué significa y qué hacer
            </Link>
          )}
        </div>
      )}
      </Transicion>

      {/* Totals cards (clickable filters, same style as the other admin panels) */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          {([
            { key: 'pending', label: t('common.status.pending', 'Pending'), value: stats.pending, icon: Clock, color: 'text-yellow-600 dark:text-yellow-400', bg: 'bg-yellow-100 dark:bg-yellow-900/30', ring: 'ring-yellow-500' },
            { key: 'approved', label: t('common.status.approved', 'Approved'), value: stats.approved, icon: TrendingUp, color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-100 dark:bg-blue-900/30', ring: 'ring-blue-500' },
            { key: 'completed', label: t('common.status.completed', 'Completed'), value: stats.completed, icon: CheckCircle, color: 'text-green-600 dark:text-green-400', bg: 'bg-green-100 dark:bg-green-900/30', ring: 'ring-green-500' },
            { key: 'all', label: t('admin.withdrawals.totalAmount', 'Total Amount'), value: `$${stats.totalAmount?.toLocaleString('es-AR') || 0}`, icon: DollarSign, color: 'text-purple-600 dark:text-purple-400', bg: 'bg-purple-100 dark:bg-purple-900/30', ring: 'ring-purple-500' },
          ] as const).map((c) => (
            <button
              key={c.key}
              onClick={() => setFilterStatus(c.key)}
              className={`text-left bg-white dark:bg-gray-800 rounded-lg shadow p-4 cursor-pointer transform hover:scale-105 hover:shadow-lg transition-all duration-200 ${filterStatus === c.key ? `ring-2 ${c.ring}` : ''}`}
            >
              <div className={`w-10 h-10 ${c.bg} rounded-full flex items-center justify-center mb-2`}>
                <c.icon className={`w-5 h-5 ${c.color}`} />
              </div>
              <p className="text-2xl font-bold text-gray-900 dark:text-white">{c.value}</p>
              <p className="text-sm text-gray-600 dark:text-gray-400">{c.label}</p>
            </button>
          ))}
        </div>
      )}

      {/* Filters */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4 mb-6 space-y-4">
        <div className="relative max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('admin.withdrawals.searchPlaceholder', 'Buscar por usuario, CBU, banco, monto...')}
            className="w-full pl-9 pr-9 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-sky-500 focus:border-transparent"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
            >
              <XCircle className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {['all', 'pending', 'approved', 'processing', 'completed', 'rejected'].map((status) => (
            <button
              key={status}
              onClick={() => setFilterStatus(status)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                filterStatus === status
                  ? 'bg-sky-600 text-white'
                  : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
              }`}
            >
              {status === 'all' ? t('common.all', 'All') : status === 'pending' ? t('common.status.pending', 'Pending') : status === 'approved' ? t('common.status.approved', 'Approved') : status === 'processing' ? t('common.status.processing', 'Processing') : status === 'completed' ? t('common.status.completed', 'Completed') : t('common.status.rejected', 'Rejected')}
            </button>
          ))}
        </div>
      </div>

      {/* Withdrawals Table */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-x-auto">
        <div className="p-4 border-b border-gray-200 dark:border-gray-700">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">
            {t('admin.withdrawals.requests', 'Withdrawal Requests')} ({withdrawals.length})
          </h2>
        </div>

        {withdrawals.length === 0 ? (
          <div className="p-12 text-center">
            <ArrowDownCircle className="w-16 h-16 text-gray-300 dark:text-gray-600 mx-auto mb-4" />
            <p className="text-gray-500 dark:text-gray-400">
              {t('admin.withdrawals.noRequests', 'No requests match this filter')}
            </p>
          </div>
        ) : (
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700 text-sm">
            <thead className="bg-gray-50 dark:bg-gray-900">
              <tr>
                {['Fecha', 'Usuario', 'Titular / CBU', 'Banco', 'Monto', 'Estado', 'Comprobante', 'Acciones'].map((h) => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {withdrawals.map((withdrawal) => {
                const user = typeof withdrawal.user === 'object' ? withdrawal.user : null;
                const proof = (withdrawal as any).proofOfTransfer;
                return (
                  <tr key={withdrawal.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                    <td className="px-4 py-3 whitespace-nowrap text-gray-600 dark:text-gray-400">
                      <div>{new Date(withdrawal.requestedAt).toLocaleDateString('es-AR')}</div>
                      <div className="text-xs">{new Date(withdrawal.requestedAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</div>
                    </td>
                    <td className="px-4 py-3">
                      {user ? (
                        <>
                          <div className="font-medium text-gray-900 dark:text-white">{user.name}</div>
                          <div className="text-xs text-gray-500 dark:text-gray-400">{user.email}</div>
                        </>
                      ) : <span className="text-gray-400">—</span>}
                      <IdBadge id={(withdrawal as any).id || (withdrawal as any).id} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-gray-900 dark:text-white">{withdrawal.bankingInfo?.accountHolder || '—'}</div>
                      <div className="font-mono text-xs text-gray-500 dark:text-gray-400 break-all">
                        {withdrawal.bankingInfo?.binance
                          ? <span data-testid="destino-binance-panel">USDT · {withdrawal.metadata?.binance?.nombreDeLaRed || withdrawal.bankingInfo.binance.red} · {withdrawal.bankingInfo.binance.direccion}</span>
                          : [withdrawal.bankingInfo?.lemonTag, withdrawal.bankingInfo?.alias, withdrawal.bankingInfo?.cbu].filter(Boolean).join(' · ') || '—'}
                      </div>
                      {withdrawal.metadata?.destinoNuevo && (
                        <div className="text-xs text-amber-600 dark:text-amber-400">
                          Cuenta nueva (todavía no estaba en el perfil)
                          {withdrawal.metadata.noSeProcesaAntesDe && new Date(withdrawal.metadata.noSeProcesaAntesDe).getTime() > Date.now()
                            ? ` · no se procesa antes del ${new Date(withdrawal.metadata.noSeProcesaAntesDe).toLocaleString('es-AR')}`
                            : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-600 dark:text-gray-400 whitespace-nowrap">{withdrawal.bankingInfo?.bankName || '—'}</td>
                    <td className="px-4 py-3 whitespace-nowrap font-bold text-gray-900 dark:text-white">
                      ${Number(withdrawal.amount).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                      {Number(withdrawal.metadata?.comisionTransferencia) > 0 && (
                        <div className="text-xs font-normal text-gray-500 dark:text-gray-400">comisión ${Number(withdrawal.metadata?.comisionTransferencia).toLocaleString('es-AR', { minimumFractionDigits: 2 })}</div>
                      )}
                      {withdrawal.metadata?.binance?.netoUsdt !== undefined && (
                        <div className="text-xs font-normal text-gray-500 dark:text-gray-400">mandar {withdrawal.metadata.binance.netoUsdt} USDT</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {getStatusBadge(withdrawal.status)}
                      {withdrawal.rejectionReason && (
                        <div className="mt-1 text-xs text-red-500 max-w-[12rem]">{withdrawal.rejectionReason}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {proof ? (
                        String(proof).startsWith('/uploads/') ? (
                          <a href={String(proof)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-green-600 hover:underline dark:text-green-400" title="Ver el comprobante de la transferencia">
                            <CheckCircle className="w-4 h-4" /> Ver comprobante
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-green-600 dark:text-green-400" title="Confirmación de transferencia">
                            <CheckCircle className="w-4 h-4" /> {proof}
                          </span>
                        )
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <button onClick={() => { setSelectedWithdrawal(withdrawal); setShowDetailsModal(true); }} className="text-sky-600 hover:text-sky-800 dark:text-sky-400" title={t('common.viewDetails', 'View Details')}>
                          <Eye className="w-5 h-5" />
                        </button>
                        {withdrawal.status === 'pending' && (
                          <button onClick={() => handleApprove(withdrawal.id)} disabled={processing === withdrawal.id} className="text-green-600 hover:text-green-800 disabled:opacity-50" title={t('common.approve', 'Approve')}>
                            <CheckCircle className="w-5 h-5" />
                          </button>
                        )}
                        {withdrawal.status === 'approved' && puedeTransferir && (
                          <button onClick={() => handleProcessing(withdrawal.id)} disabled={processing === withdrawal.id} className="text-blue-600 hover:text-blue-800 disabled:opacity-50" title={t('common.process', 'Process')}>
                            <Loader2 className="w-5 h-5" />
                          </button>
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

      {/* Spec 009: lo que se les pagó a mano a los trabajadores antes de 009 es plata que salió: vive acá, de solo lectura. */}
      <details className="mt-8 bg-white dark:bg-gray-800 rounded-lg shadow" data-testid="seccion-historial-pagos-a-trabajadores">
        <summary className="cursor-pointer select-none p-4 font-semibold text-gray-900 dark:text-white">
          Pagados a mano a trabajadores antes de 009 (historial)
          <span className="block text-sm font-normal text-gray-500 dark:text-gray-400">
            Solo lectura. Desde la spec 009 los cobros entran al saldo del trabajador y salen con un retiro, en la lista de arriba.
          </span>
        </summary>
        <div className="p-4 pt-0">
          <HistorialDePagosATrabajadores />
        </div>
      </details>

      {/* Details Modal */}
      {showDetailsModal && selectedWithdrawal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-gray-200 dark:border-gray-700">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
                {t('admin.withdrawals.details', 'Withdrawal Details')}
              </h2>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  {t('common.amount', 'Amount')}
                </label>
                <p className="text-2xl font-bold text-gray-900 dark:text-white">
                  ${selectedWithdrawal.amount.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  {t('common.status.label', 'Status')}
                </label>
                {getStatusBadge(selectedWithdrawal.status)}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    {t('admin.withdrawals.balanceBefore', 'Balance Before')}
                  </label>
                  <p className="text-gray-900 dark:text-white">
                    ${selectedWithdrawal.balanceBeforeWithdrawal.toLocaleString('es-AR')}
                  </p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    {t('admin.withdrawals.balanceAfter', 'Balance After')}
                  </label>
                  <p className="text-gray-900 dark:text-white">
                    ${selectedWithdrawal.balanceAfterWithdrawal.toLocaleString('es-AR')}
                  </p>
                </div>
              </div>

              {/* De qué trabajo y contrato sale cada peso, con su estado de ahora: si algo espera, el servidor no deja aprobar ni transferir. */}
              {Array.isArray((selectedWithdrawal as any).deDondeSale) && (
                <div data-testid="de-donde-sale">
                  <p className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">De dónde sale este retiro</p>
                  <ul className="space-y-2">
                    {(selectedWithdrawal as any).deDondeSale.map((c: any) => (
                      <li key={c.movimientoId} className={`rounded-lg border p-3 text-sm ${c.espera ? 'border-red-300 bg-red-50 dark:border-red-700 dark:bg-red-900/20' : 'border-emerald-300 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-900/20'}`}>
                        <div className="flex flex-wrap justify-between gap-2 text-gray-900 dark:text-white">
                          <span>{c.trabajoTitulo || c.descripcion}</span>
                          <span className="font-semibold">${Number(c.monto).toLocaleString('es-AR')}</span>
                        </div>
                        <p className={`mt-1 text-xs ${c.espera ? 'text-red-800 dark:text-red-300' : 'text-emerald-800 dark:text-emerald-300'}`}>{c.espera ? c.espera.texto : 'Listo para salir: terminado, sin reclamo y liberado.'}</p>
                        <div className="mt-1 flex flex-wrap gap-3 text-xs">
                          {c.trabajoId && <Link to={`/jobs/${c.trabajoId}`} className="text-sky-700 underline dark:text-sky-400">Ver trabajo</Link>}
                          {c.contratoId && <Link to={`/contracts/${c.contratoId}`} className="text-sky-700 underline dark:text-sky-400">Ver contrato</Link>}
                        </div>
                      </li>
                    ))}
                    {(selectedWithdrawal as any).deDondeSale.length === 0 && (
                      <li className="text-sm text-gray-600 dark:text-gray-400">Es saldo que no viene de un trabajo ni de un contrato.</li>
                    )}
                  </ul>
                </div>
              )}

              {/* Monto, comisión y lo que se transfiere (spec 009, T23). */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 text-sm" data-testid="desglose-del-retiro">
                <div className="flex justify-between"><span>Sale del saldo</span><span>${Number(selectedWithdrawal.metadata?.saldoDebitado ?? selectedWithdrawal.amount).toLocaleString('es-AR', { minimumFractionDigits: 2 })}</span></div>
                {Number(selectedWithdrawal.metadata?.retencion) > 0 && <div className="flex justify-between"><span>Retención (T&C 9.1)</span><span>−${Number(selectedWithdrawal.metadata?.retencion).toLocaleString('es-AR', { minimumFractionDigits: 2 })}</span></div>}
                <div className="flex justify-between"><span>Comisión de transferencia</span><span>−${Number(selectedWithdrawal.metadata?.comisionTransferencia || 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })}</span></div>
                <div className="mt-1 flex justify-between border-t border-slate-200 dark:border-slate-700 pt-1 font-semibold">
                  <span>A transferir</span>
                  <span>${Number(selectedWithdrawal.amount).toLocaleString('es-AR', { minimumFractionDigits: 2 })}{selectedWithdrawal.metadata?.binance?.netoUsdt !== undefined ? ` = ${selectedWithdrawal.metadata.binance.netoUsdt} USDT` : ''}</span>
                </div>
                {selectedWithdrawal.bankingInfo?.binance && (
                  <p className="mt-2 break-all text-xs text-gray-600 dark:text-gray-400">
                    Mandá {selectedWithdrawal.metadata?.binance?.netoUsdt} USDT por la red {selectedWithdrawal.metadata?.binance?.nombreDeLaRed || selectedWithdrawal.bankingInfo.binance.red} a <span className="font-mono">{selectedWithdrawal.bankingInfo.binance.direccion}</span>
                    {selectedWithdrawal.metadata?.binance?.cotizacion ? ` (cotización al pedirlo: $${Number(selectedWithdrawal.metadata.binance.cotizacion).toLocaleString('es-AR')} por USDT; la comisión de la red la paga esta cuenta)` : ''}.
                  </p>
                )}
              </div>

              {/* Quién hizo cada paso (spec 009, C6). */}
              {selectedWithdrawal.metadata?.marcas && (
                <ul className="space-y-1 text-sm" data-testid="marcas-del-retiro">
                  {PASOS_DEL_RETIRO.filter(([paso]) => selectedWithdrawal.metadata?.marcas?.[paso]).map(([paso, verbo]) => {
                    const m = selectedWithdrawal.metadata!.marcas![paso]!;
                    return (
                      <li key={paso} className="text-gray-700 dark:text-gray-300">
                        {verbo}: {ROLES[m.rol] || m.rol} <span className="font-mono text-xs">{String(m.por).slice(0, 8)}</span> · {new Date(m.el).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}
                      </li>
                    );
                  })}
                </ul>
              )}

              {puedeTransferir && (selectedWithdrawal.status === 'processing' || selectedWithdrawal.status === 'approved') && (
                <div>
                  <p className="mb-3 rounded-lg bg-sky-50 p-3 text-sm text-sky-900 dark:bg-sky-900/20 dark:text-sky-100">
                    Primero hacé la transferencia a mano desde Mercado Pago a la cuenta de la persona. Después subí acá el comprobante y marcá el retiro como completado: recién ahí se descuenta el saldo.
                  </p>
                  <label htmlFor="retiro-comprobante-archivo" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    {t('admin.withdrawals.transferProofFile', 'Comprobante de la transferencia (imagen o PDF)')}
                  </label>
                  <input
                    id="retiro-comprobante-archivo"
                    type="file"
                    accept="image/jpeg,image/png,image/gif,application/pdf"
                    onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
                    className="block w-full text-sm text-gray-700 dark:text-gray-300 file:mr-3 file:rounded-lg file:border-0 file:bg-sky-50 file:px-3 file:py-2 file:text-sky-700 dark:file:bg-sky-900/30 dark:file:text-sky-300"
                  />
                  <label htmlFor="retiro-comprobante-numero" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mt-3 mb-2">
                    Número de operación <span className="font-normal text-gray-500">(opcional si subís el archivo)</span>
                  </label>
                  <input
                    id="retiro-comprobante-numero"
                    type="text"
                    value={proofOfTransfer}
                    onChange={(e) => setProofOfTransfer(e.target.value)}
                    placeholder={t('admin.withdrawals.proofPlaceholder', 'Receipt number or reference')}
                    className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-4 py-2 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  <Button
                    variant="primary"
                    onClick={() => handleComplete(selectedWithdrawal.id)}
                    disabled={processing === selectedWithdrawal.id || (!proofFile && !proofOfTransfer.trim())}
                    className="mt-2 w-full"
                  >
                    <CheckCircle className="w-4 h-4 mr-2" />
                    {t('admin.withdrawals.markCompleted', 'Mark as Completed')}
                  </Button>
                </div>
              )}

              {(selectedWithdrawal.status === 'pending' || selectedWithdrawal.status === 'approved') && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    {t('admin.withdrawals.rejectionReason', 'Rejection Reason')}
                  </label>
                  <textarea
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder={t('admin.withdrawals.rejectionPlaceholder', 'Explain why this request is being rejected')}
                    rows={3}
                    className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-4 py-2 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  <Button
                    variant="secondary"
                    onClick={() => handleReject(selectedWithdrawal.id)}
                    disabled={processing === selectedWithdrawal.id}
                    className="mt-2 w-full text-red-600 hover:text-red-700"
                  >
                    <XCircle className="w-4 h-4 mr-2" />
                    {t('admin.withdrawals.rejectRequest', 'Reject Request')}
                  </Button>
                </div>
              )}
            </div>

            <div className="p-6 border-t border-gray-200 dark:border-gray-700">
              <Button
                variant="secondary"
                onClick={() => {
                  setShowDetailsModal(false);
                  setSelectedWithdrawal(null);
                  setProofOfTransfer('');
                  setProofFile(null);
                  setRejectionReason('');
                }}
                className="w-full"
              >
                {t('common.close', 'Close')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
