import { useEffect, useState } from 'react';
import { getImageUrl } from '@/utils/imageUrl';
import { useParams, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/hooks/useAuth';
import { useEventoEnVivo } from '@/hooks/useSocket';
import ConfirmModal from '@/components/ui/ConfirmModal';
import { ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR } from '../../shared/jobs/revisarAntesDeAceptar';
import {
  ArrowLeft,
  Clock,
  Check,
  X,
  AlertCircle,
  FileText,
  User,
  DollarSign,
  Calendar,
  MessageCircle,
} from 'lucide-react';

interface ContractChangeRequest {
  id: string;
  contract: {
    id: string;
    job: {
      id: string;
      title: string;
    };
    client: {
      id: string;
      name: string;
      avatar?: string;
    };
    doer: {
      id: string;
      name: string;
      avatar?: string;
    };
    price: number;
    startDate: string;
    endDate: string;
  };
  requestedBy: {
    id: string;
    name: string;
    avatar?: string;
  };
  type: 'cancel' | 'modify';
  reason: string;
  status: 'pending' | 'accepted' | 'rejected' | 'escalated_to_support';
  newTerms?: {
    id: string;
    price?: number;
    startDate?: string;
    endDate?: string;
    description?: string;
  };
  respondedBy?: {
    id: string;
    name: string;
  };
  respondedAt?: string;
  escalatedAt?: string;
  createdAt: string;
  /** Pedido «para todo el equipo»: una solicitud por contrato, todas juntas (el servidor manda el avance en `grupo`). */
  paraTodoElEquipo?: boolean;
  /** Ya aceptaste este pedido de equipo y falta que respondan las demás personas. */
  yaRespondio?: boolean;
  grupo?: { total: number; aceptaron: number };
}

export default function ContractChangeRequestDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { user, token } = useAuth();
  const [request, setRequest] = useState<ContractChangeRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [responding, setResponding] = useState(false);
  // Replaces native confirm()/alert()
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{
    tone: 'danger' | 'success';
    title: string;
    message: string;
    confirmLabel?: string;
    onConfirm: () => void;
  } | null>(null);

  useEffect(() => {
    if (id) {
      loadRequest();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // La otra parte respondió (o se cerró sola a las 48 h): la pantalla se actualiza sin recargar.
  useEventoEnVivo(['contract:updated', 'socket:reconectado'], (datos?: { changeRequestId?: string; reconexion?: boolean }) => {
    if (id && (datos?.changeRequestId === id || datos?.reconexion)) loadRequest();
  });

  const loadRequest = async () => {
    try {
      const response = await fetch(`/api/contract-change-requests/${id}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await response.json();
      if (data.success) {
        setRequest(data.changeRequest);
      }
    } catch (error) {
      console.error('Error loading request:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleRespond = (accept: boolean) => {
    if (!request) return;
    setDialog({
      tone: accept ? 'success' : 'danger',
      title: accept
        ? t('contracts.changeRequest.typeAcceptTitle', 'Aceptar solicitud')
        : t('contracts.changeRequest.typeRejectTitle', 'Rechazar solicitud'),
      message: request.paraTodoElEquipo
        ? accept
          ? 'Es un cambio para todo el equipo: se aplica a todos los contratos cuando acepten todas las personas. ¿Querés aceptarlo?'
          : 'Es un cambio para todo el equipo: si lo rechazás, no cambia para nadie. ¿Querés rechazarlo?'
        : accept
          ? t('contracts.changeRequest.confirmAccept', 'Are you sure you want to accept this request?')
          : t('contracts.changeRequest.confirmReject', 'Are you sure you want to reject this request?'),
      confirmLabel: accept ? t('common.accept', 'Aceptar') : t('common.reject', 'Rechazar'),
      onConfirm: () => doRespond(accept),
    });
  };

  const doRespond = async (accept: boolean) => {
    if (!request) return;
    setDialog(null);
    setResponding(true);
    try {
      const response = await fetch(`/api/contract-change-requests/${id}/respond`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ accept }),
      });

      const data = await response.json();
      if (data.success) {
        navigate(`/contracts/${request.contract.id}`);
      } else {
        setNotice(data.message || t('contracts.changeRequest.respondError', 'Error responding to request'));
      }
    } catch (error) {
      console.error('Error responding to request:', error);
      setNotice(t('contracts.changeRequest.respondError', 'Error responding to request'));
    } finally {
      setResponding(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-sky-600"></div>
      </div>
    );
  }

  if (!request) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
            {t('contracts.changeRequest.notFound', 'Request not found')}
          </h2>
          <button
            onClick={() => navigate('/contracts')}
            className="mt-4 text-sky-600 hover:text-sky-700"
          >
            {t('contracts.backToContracts', 'Back to contracts')}
          </button>
        </div>
      </div>
    );
  }

  const isRequester = request.requestedBy.id === user?.id;
  const canRespond = !isRequester && request.status === 'pending' && !request.yaRespondio;
  const esDeEquipo = request.paraTodoElEquipo === true;
  const statusColor = {
    pending: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
    accepted: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
    rejected: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
    escalated_to_support:
      'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400',
  }[request.status];

  const typeLabel = request.type === 'cancel' ? t('contracts.changeRequest.typeCancellation', 'Cancellation') : t('contracts.changeRequest.typeModification', 'Modification');

  return (
    <>
      <Helmet>
        <title>{t('contracts.changeRequest.requestOf', '{{type}} Request', { type: typeLabel })} - DOAPP</title>
      </Helmet>

      <div className="min-h-screen bg-gray-50 dark:bg-slate-900 py-8">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Back Button */}
          <button
            onClick={() => navigate(`/contracts/${request.contract.id}`)}
            className="flex items-center gap-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-6 transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
            {t('contracts.backToContract', 'Back to contract')}
          </button>

          {/* Header */}
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg p-6 mb-6">
            <div className="flex items-start justify-between mb-4">
              <div>
                <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">
                  {t('contracts.changeRequest.requestOf', '{{type}} Request', { type: typeLabel })}
                </h1>
                <p className="text-gray-600 dark:text-gray-400">
                  {request.contract.job.title}
                </p>
              </div>
              <span className={`px-4 py-2 rounded-full font-semibold ${statusColor}`}>
                {request.status === 'pending' && t('contracts.changeRequest.statusPending', 'Pending')}
                {request.status === 'accepted' && t('contracts.changeRequest.statusAccepted', 'Accepted')}
                {request.status === 'rejected' && t('contracts.changeRequest.statusRejected', 'Rejected')}
                {request.status === 'escalated_to_support' && t('contracts.changeRequest.statusEscalated', 'Escalated to support')}
              </span>
            </div>

            {esDeEquipo && (
              <div data-testid="cambio-para-todo-el-equipo" className="mb-4 rounded-lg border-2 border-sky-200 bg-sky-50 p-4 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-900/20 dark:text-sky-100">
                <p className="font-semibold">Cambio para todo el equipo</p>
                <p className="mt-1">
                  {request.status === 'pending'
                    ? 'Se aplica a todos los contratos del trabajo juntos, cuando acepten todas las personas. Si una lo rechaza, no cambia para nadie.'
                    : request.status === 'accepted'
                      ? 'Aceptaron todas las personas: el cambio ya está aplicado a todos los contratos.'
                      : request.status === 'rejected'
                        ? 'No se aplicó a ningún contrato.'
                        : 'Pasó a soporte junto con las demás solicitudes del equipo.'}
                </p>
                {!!request.grupo && request.status === 'pending' && (
                  <p className="mt-1 font-medium" data-testid="avance-del-equipo">
                    Aceptaron {request.grupo.aceptaron} de {request.grupo.total} personas.
                  </p>
                )}
                {request.yaRespondio && request.status === 'pending' && !isRequester && (
                  <p className="mt-1" data-testid="ya-respondiste">Ya aceptaste: falta que respondan las demás personas.</p>
                )}
              </div>
            )}

            {request.status === 'pending' && (
              <div className="bg-amber-50 dark:bg-amber-900/20 rounded-lg p-4 flex gap-3 border-2 border-amber-200 dark:border-amber-800">
                <Clock className="h-5 w-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
                <div className="text-sm text-amber-900 dark:text-amber-200">
                  <p className="font-semibold mb-1">{t('contracts.changeRequest.responseDeadline', 'Response deadline')}</p>
                  <p>
                    {t('contracts.changeRequest.escalationWarning', 'This request will be automatically escalated to support if not responded to within 2 days of its creation.')}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Request Details */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            {/* Requester */}
            <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg p-6">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <User className="h-5 w-5 text-sky-600" />
                {t('contracts.changeRequest.requestedBy', 'Requested by')}
              </h2>
              <div className="flex items-center gap-3">
                {request.requestedBy.avatar ? (
                  <img
                    src={getImageUrl(request.requestedBy.avatar)}
                    alt={request.requestedBy.name}
                    className="w-12 h-12 rounded-full object-cover"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-sky-100 dark:bg-sky-900 flex items-center justify-center">
                    <User className="h-6 w-6 text-sky-600 dark:text-sky-400" />
                  </div>
                )}
                <div>
                  <p className="font-semibold text-gray-900 dark:text-white">
                    {request.requestedBy.name}
                  </p>
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    {new Date(request.createdAt).toLocaleDateString('es-AR', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                  </p>
                </div>
              </div>
            </div>

            {/* Contract Info */}
            <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg p-6">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <FileText className="h-5 w-5 text-sky-600" />
                {t('contracts.changeRequest.contract', 'Contract')}
              </h2>
              <div className="space-y-2">
                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400">{t('contracts.client', 'Client')}</p>
                  <p className="font-medium text-gray-900 dark:text-white">
                    {request.contract.client.name}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400">{t('contracts.provider', 'Provider')}</p>
                  <p className="font-medium text-gray-900 dark:text-white">
                    {request.contract.doer.name}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Reason */}
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg p-6 mb-6">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
              <MessageCircle className="h-5 w-5 text-sky-600" />
              {t('contracts.changeRequest.reason', 'Request reason')}
            </h2>
            <p className="text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
              {request.reason}
            </p>
          </div>

          {/* New Terms (if modify) */}
          {request.type === 'modify' && request.newTerms && (
            <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg p-6 mb-6">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                {t('contracts.changeRequest.newTerms', 'Proposed new terms')}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {request.newTerms.price !== undefined && (
                  <div className="flex items-start gap-3 p-4 bg-sky-50 dark:bg-sky-900/20 rounded-lg">
                    <DollarSign className="h-5 w-5 text-sky-600 dark:text-sky-400 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-600 dark:text-gray-400">{t('contracts.price', 'Price')}</p>
                      <p className="text-lg font-bold text-gray-900 dark:text-white">
                        ${request.newTerms.price.toLocaleString('es-AR')}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        {t('contracts.changeRequest.current', 'Current')}: ${request.contract.price.toLocaleString('es-AR')}
                      </p>
                    </div>
                  </div>
                )}
                {request.newTerms.startDate && (
                  <div className="flex items-start gap-3 p-4 bg-sky-50 dark:bg-sky-900/20 rounded-lg">
                    <Calendar className="h-5 w-5 text-sky-600 dark:text-sky-400 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-600 dark:text-gray-400">{t('contracts.startDate', 'Start date')}</p>
                      <p className="font-semibold text-gray-900 dark:text-white">
                        {new Date(request.newTerms.startDate).toLocaleDateString('es-AR')}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        {t('contracts.changeRequest.current', 'Current')}:{' '}
                        {new Date(request.contract.startDate).toLocaleDateString('es-AR')}
                      </p>
                    </div>
                  </div>
                )}
                {request.newTerms.endDate && (
                  <div className="flex items-start gap-3 p-4 bg-sky-50 dark:bg-sky-900/20 rounded-lg">
                    <Calendar className="h-5 w-5 text-sky-600 dark:text-sky-400 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-600 dark:text-gray-400">{t('contracts.endDate', 'End date')}</p>
                      <p className="font-semibold text-gray-900 dark:text-white">
                        {new Date(request.newTerms.endDate).toLocaleDateString('es-AR')}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        {t('contracts.changeRequest.current', 'Current')}: {new Date(request.contract.endDate).toLocaleDateString('es-AR')}
                      </p>
                    </div>
                  </div>
                )}
                {request.newTerms.description && (
                  <div className="md:col-span-2 p-4 bg-sky-50 dark:bg-sky-900/20 rounded-lg">
                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">{t('contracts.changeRequest.description', 'Description')}</p>
                    <p className="text-gray-900 dark:text-white">{request.newTerms.description}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Response Info */}
          {(request.status === 'accepted' || request.status === 'rejected') &&
            request.respondedBy && (
              <div
                className={`rounded-xl shadow-lg p-6 mb-6 ${
                  request.status === 'accepted'
                    ? 'bg-green-50 dark:bg-green-900/20 border-2 border-green-200 dark:border-green-800'
                    : 'bg-red-50 dark:bg-red-900/20 border-2 border-red-200 dark:border-red-800'
                }`}
              >
                <div className="flex items-start gap-3">
                  {request.status === 'accepted' ? (
                    <Check className="h-6 w-6 text-green-600 dark:text-green-400 flex-shrink-0" />
                  ) : (
                    <X className="h-6 w-6 text-red-600 dark:text-red-400 flex-shrink-0" />
                  )}
                  <div>
                    <h3
                      className={`text-lg font-semibold mb-2 ${
                        request.status === 'accepted'
                          ? 'text-green-900 dark:text-green-100'
                          : 'text-red-900 dark:text-red-100'
                      }`}
                    >
                      {request.status === 'accepted' ? t('contracts.changeRequest.requestAccepted', 'Request accepted') : t('contracts.changeRequest.requestRejected', 'Request rejected')}
                    </h3>
                    <p
                      className={`text-sm ${
                        request.status === 'accepted'
                          ? 'text-green-800 dark:text-green-200'
                          : 'text-red-800 dark:text-red-200'
                      }`}
                    >
                      {t('contracts.changeRequest.respondedByOn', 'By {{name}} on {{date}}', {
                        name: request.respondedBy.name,
                        date: new Date(request.respondedAt!).toLocaleDateString('es-AR', {
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      })}
                    </p>
                  </div>
                </div>
              </div>
            )}

          {/* Escalated Info */}
          {request.status === 'escalated_to_support' && (
            <div className="bg-orange-50 dark:bg-orange-900/20 rounded-xl shadow-lg p-6 mb-6 border-2 border-orange-200 dark:border-orange-800">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-6 w-6 text-orange-600 dark:text-orange-400 flex-shrink-0" />
                <div>
                  <h3 className="text-lg font-semibold text-orange-900 dark:text-orange-100 mb-2">
                    {t('contracts.changeRequest.escalatedToSupport', 'Escalated to support')}
                  </h3>
                  <p className="text-sm text-orange-800 dark:text-orange-200">
                    {t('contracts.changeRequest.escalatedDesc', 'This request has been automatically escalated to our support team because no response was received within 2 days. The team will get in touch soon.')}
                  </p>
                  {request.escalatedAt && (
                    <p className="text-xs text-orange-700 dark:text-orange-300 mt-2">
                      {t('contracts.changeRequest.escalatedOn', 'Escalated on {{date}}', {
                        date: new Date(request.escalatedAt).toLocaleDateString('es-AR', {
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      })}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          {canRespond && (
            <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg p-6">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                {t('contracts.changeRequest.respondToRequest', 'Respond to this request')}
              </h2>
              <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 dark:bg-amber-900/20 dark:text-amber-100" data-testid="advertencia-revisar-antes-de-aceptar">{ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR}</p>
              <div className="flex gap-4">
                <button
                  onClick={() => handleRespond(false)}
                  disabled={responding}
                  className="flex-1 flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white font-bold rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg"
                >
                  {responding ? (
                    <>
                      <Clock className="h-5 w-5 animate-spin" />
                      {t('common.processing', 'Processing...')}
                    </>
                  ) : (
                    <>
                      <X className="h-5 w-5" />
                      {t('common.reject', 'Reject')}
                    </>
                  )}
                </button>
                <button
                  onClick={() => handleRespond(true)}
                  disabled={responding}
                  className="flex-1 flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 text-white font-bold rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg"
                >
                  {responding ? (
                    <>
                      <Clock className="h-5 w-5 animate-spin" />
                      {t('common.processing', 'Processing...')}
                    </>
                  ) : (
                    <>
                      <Check className="h-5 w-5" />
                      {t('common.accept', 'Accept')}
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        open={!!dialog}
        tone={dialog?.tone || 'success'}
        title={dialog?.title || ''}
        message={dialog?.message || ''}
        confirmLabel={dialog?.confirmLabel}
        loading={responding}
        onConfirm={() => dialog?.onConfirm()}
        onClose={() => setDialog(null)}
      />

      <ConfirmModal
        open={!!notice}
        tone="danger"
        title={t('common.attention', 'Atención')}
        message={notice || ''}
        confirmLabel={t('common.accept', 'Aceptar')}
        hideCancel
        onConfirm={() => setNotice(null)}
        onClose={() => setNotice(null)}
      />
    </>
  );
}
