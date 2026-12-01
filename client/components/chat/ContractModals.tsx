import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import ConfirmModal from '../ui/ConfirmModal';
import {
  X,
  Send,
  Check,
  AlertCircle,
  DollarSign,
  Briefcase,
  FileText,
  XCircle,
  Clock,
  MapPin,
  Calendar,
  Tag,
  Paperclip,
  Image,
  File,
  Trash2
} from 'lucide-react';
import { fechaDelPedido, diaArgentino } from '../../../shared/fechas/zonaArgentina';

// Tipos de modales para diferentes flujos
export type ContractModalType =
  | 'apply_direct'        // Usuario aplica directamente sin regatear
  | 'apply_negotiate'     // Usuario quiere aplicar y negociar precio
  | 'receive_application' // Dueño recibe solicitud de aplicación
  | 'contract_accepted'   // Contrato aceptado - mostrar info
  | 'request_changes'     // Solicitar cambios/cancelación del contrato
  | 'direct_proposal';    // Proponer contrato directamente sin trabajo previo

interface ContractModalProps {
  isOpen: boolean;
  onClose: () => void;
  modalType: ContractModalType;
  jobData?: {
    title: string;
    description: string;
    budget: number;
    jobId: string;
    contractId?: string;
    allowNegotiation?: boolean; // Si el trabajo permite regatear
  };
  directProposalData?: {
    recipientId: string;
    recipientName: string;
    conversationId: string;
  };
  applicantName?: string; // Para receive_application
  onSubmit: (data: any) => Promise<void>;
  isLoading?: boolean;
}

export function ContractModal({
  isOpen,
  onClose,
  modalType,
  jobData,
  directProposalData,
  applicantName,
  onSubmit,
  isLoading = false,
}: ContractModalProps) {
  const { t } = useTranslation();
  // Replaces native alert() for the in-modal validation notices.
  const [notice, setNotice] = useState<string | null>(null);
  const notify = (text: string) => setNotice(text);
  const noticeModal = (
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
  );
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState('');
  const [changeType, setChangeType] = useState<'cancel' | 'modify'>('modify');

  // Direct proposal specific state
  const [directTitle, setDirectTitle] = useState('');
  const [directDescription, setDirectDescription] = useState('');
  const [directPrice, setDirectPrice] = useState('');
  const [directCategory, setDirectCategory] = useState('');
  const [directLocation, setDirectLocation] = useState('');
  const [directStartDate, setDirectStartDate] = useState('');
  const [directStartTime, setDirectStartTime] = useState('09:00');
  const [directEndDate, setDirectEndDate] = useState('');
  const [directEndTime, setDirectEndTime] = useState('18:00');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);

  // Job categories from the system
  const categories = [
    'Limpieza', 'Jardinería', 'Plomería', 'Electricidad', 'Pintura',
    'Mudanzas', 'Carpintería', 'Albañilería', 'Cerrajería', 'Gasista',
    'Refrigeración', 'Reparaciones', 'Fletes', 'Cuidado de Mascotas',
    'Asistencia Personal', 'Clases Particulares', 'Diseño', 'Programación',
    'Marketing', 'Fotografía', 'Otro'
  ];

  if (!isOpen) return null;

  // Handle file selection
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    const newFiles: File[] = [];
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
    const maxSize = 10 * 1024 * 1024; // 10MB per file
    const maxFiles = 5;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];

      // Check file type
      if (!allowedTypes.includes(file.type)) {
        notify(t('chat.fileTypeInvalid', 'El archivo "{{name}}" no es válido. Solo se permiten JPG, PNG y PDF.', { name: file.name }));
        continue;
      }

      // Check file size
      if (file.size > maxSize) {
        notify(t('chat.fileTooLarge', 'El archivo "{{name}}" es muy grande. Máximo 10MB por archivo.', { name: file.name }));
        continue;
      }

      // Check max files
      if (attachedFiles.length + newFiles.length >= maxFiles) {
        notify(t('chat.maxFilesReached', 'Máximo {{count}} archivos permitidos.', { count: maxFiles }));
        break;
      }

      newFiles.push(file);
    }

    setAttachedFiles(prev => [...prev, ...newFiles]);
    e.target.value = ''; // Reset input
  };

  const removeFile = (index: number) => {
    setAttachedFiles(prev => prev.filter((_, i) => i !== index));
  };

  const getFileIcon = (file: File) => {
    if (file.type === 'application/pdf') {
      return <File className="h-5 w-5 text-red-500" />;
    }
    return <Image className="h-5 w-5 text-blue-500" />;
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  const handleSubmit = async () => {
    switch (modalType) {
      case 'apply_direct':
        await onSubmit({
          type: 'apply_direct',
          jobId: jobData?.jobId,
          amount: jobData?.budget
        });
        break;

      case 'apply_negotiate':
        if (!amount) {
          notify(t('chat.enterAmount', 'Por favor ingresa un monto'));
          return;
        }
        await onSubmit({
          type: 'apply_negotiate',
          jobId: jobData?.jobId,
          amount: parseFloat(amount),
          message
        });
        break;

      case 'receive_application':
        await onSubmit({
          type: 'accept_application',
          jobId: jobData?.jobId
        });
        break;

      case 'request_changes':
        if (!reason.trim()) {
          notify(t('chat.provideReason', 'Por favor proporciona una razón'));
          return;
        }
        await onSubmit({
          type: changeType,
          contractId: jobData?.contractId,
          reason
        });
        break;

      case 'direct_proposal': {
        // Validate all fields
        const errors: Record<string, string> = {};

        if (!directTitle.trim()) {
          errors.title = t('validation.titleRequired', 'Title is required');
        } else if (directTitle.trim().length < 5) {
          errors.title = t('validation.titleMinLength', 'Title must be at least 5 characters');
        }

        if (!directDescription.trim()) {
          errors.description = t('validation.descriptionRequired', 'Description is required');
        } else if (directDescription.trim().length < 10) {
          errors.description = t('validation.descriptionMinLength', 'Description must be at least 10 characters');
        }

        if (!directPrice || parseFloat(directPrice) <= 0) {
          errors.price = t('validation.validPrice', 'Enter a valid price');
        } else if (parseFloat(directPrice) < 1000) {
          errors.price = t('validation.minPrice', 'Minimum price is $1,000 ARS');
        }

        if (!directCategory) {
          errors.category = t('validation.selectCategory', 'Select a category');
        }

        if (!directStartDate) {
          errors.startDate = t('validation.startDateRequired', 'Start date is required');
        }

        if (!directEndDate) {
          errors.endDate = t('validation.endDateRequired', 'End date is required');
        }

        // Validate dates are in the future and end > start
        if (directStartDate && directEndDate) {
          const startDateTime = fechaDelPedido(`${directStartDate}T${directStartTime}`);
          const endDateTime = fechaDelPedido(`${directEndDate}T${directEndTime}`);
          const now = new Date();

          if (startDateTime < now) {
            errors.startDate = t('validation.startDateFuture', 'Start date must be in the future');
          }

          if (endDateTime <= startDateTime) {
            errors.endDate = t('validation.endDateAfterStart', 'End date must be after start date');
          }
        }

        if (Object.keys(errors).length > 0) {
          setFormErrors(errors);
          return;
        }

        setFormErrors({});

        // Combine date and time
        const startDateTime = directStartDate ? `${directStartDate}T${directStartTime}:00` : undefined;
        const endDateTime = directEndDate ? `${directEndDate}T${directEndTime}:00` : undefined;

        await onSubmit({
          type: 'direct_proposal',
          recipientId: directProposalData?.recipientId,
          conversationId: directProposalData?.conversationId,
          title: directTitle.trim(),
          description: directDescription.trim(),
          price: parseFloat(directPrice),
          category: directCategory,
          location: directLocation.trim() || undefined,
          startDate: startDateTime,
          endDate: endDateTime,
          estimatedDuration: 1, // Default to 1 day, backend will calculate from dates
          attachments: attachedFiles, // Include attached files
        });
        break;
      }
    }
  };

  const handleReject = async () => {
    await onSubmit({
      type: 'reject_application',
      jobId: jobData?.jobId
    });
  };

  // Modal: Aplicar directamente (sin regatear)
  if (modalType === 'apply_direct') {
    if (!jobData) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
        <div className="bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 rounded-2xl shadow-2xl max-w-md w-full p-8 border-2 border-slate-200 dark:border-slate-700">
          <div className="flex items-start justify-between mb-6">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-sky-100 dark:bg-sky-900/50 rounded-lg">
                <Briefcase className="h-6 w-6 text-sky-600 dark:text-sky-400" />
              </div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                {t('chat.appliedToContract', 'Applied to contract!')}
              </h2>
            </div>
            <button
              onClick={onClose}
              className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              <X className="h-5 w-5 text-slate-500" />
            </button>
          </div>

          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-800 rounded-xl p-4 border border-slate-200 dark:border-slate-700">
              <h3 className="font-bold text-lg text-slate-900 dark:text-white mb-2">
                {jobData.title}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">
                {jobData.description}
              </p>
              <div className="flex items-center gap-2 text-sky-600 dark:text-sky-400 font-bold">
                <DollarSign className="h-5 w-5" />
                <span className="text-xl">{jobData.budget.toLocaleString('es-AR')}</span>
              </div>
            </div>

            <button
              onClick={handleSubmit}
              disabled={isLoading}
              className="w-full flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white font-bold rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg"
            >
              {isLoading ? (
                <>
                  <Clock className="h-5 w-5 animate-spin" />
                  {t('common.sending', 'Sending...')}
                </>
              ) : (
                <>
                  <XCircle className="h-5 w-5" />
                  {t('contracts.cancelContract', 'Cancel contract')}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Modal: Aplicar con negociación (regateo)
  if (modalType === 'apply_negotiate') {
    if (!jobData) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
        {noticeModal}
        <div className="bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 rounded-2xl shadow-2xl max-w-md w-full p-8 border-2 border-slate-200 dark:border-slate-700">
          <div className="flex items-start justify-between mb-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-1">
                {t('chat.applicationRequest', 'Application request')}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t('chat.negotiateJob', 'Negotiate job')}
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              <X className="h-5 w-5 text-slate-500" />
            </button>
          </div>

          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-800 rounded-xl p-4 border border-slate-200 dark:border-slate-700">
              <h3 className="font-bold text-lg text-slate-900 dark:text-white mb-2">
                {jobData.title}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 mb-3">
                {jobData.description}
              </p>
              <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                <DollarSign className="h-5 w-5" />
                <span className="text-lg">{jobData.budget.toLocaleString('es-AR')}</span>
              </div>
            </div>

            <div className="bg-cyan-50 dark:bg-cyan-900/20 rounded-xl p-4 border-2 border-cyan-200 dark:border-cyan-800">
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                <DollarSign className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                {t('chat.enterNegotiationAmount', 'Enter negotiation amount')}
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400">
                  $
                </span>
                <input
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={jobData.budget.toString()}
                  className="w-full pl-8 pr-4 py-3 bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-cyan-500 focus:border-transparent text-slate-900 dark:text-white text-lg font-semibold"
                />
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={onClose}
                className="flex-1 px-6 py-3 bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold rounded-xl border-2 border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-600 transition-colors"
              >
                {t('common.cancel', 'Cancel')}
              </button>
              <button
                onClick={handleSubmit}
                disabled={isLoading || !amount}
                className="flex-1 flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 text-white font-bold rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg"
              >
                {isLoading ? (
                  <>
                    <Clock className="h-5 w-5 animate-spin" />
                    {t('common.sending', 'Sending...')}
                  </>
                ) : (
                  <>
                    <Send className="h-5 w-5" />
                    {t('common.sendRequest', 'Send request')}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Modal: Recibir solicitud de aplicación (para dueño del trabajo)
  if (modalType === 'receive_application') {
    if (!jobData) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
        <div className="bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 rounded-2xl shadow-2xl max-w-md w-full p-8 border-2 border-slate-200 dark:border-slate-700">
          <div className="flex items-start justify-between mb-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-1">
                {t('chat.userWantsToApply', '{{name}} wants to apply to your job!', { name: applicantName || t('common.user', 'User') })}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t('chat.userWantsToApplySubtitle', 'User wants to apply')}
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              <X className="h-5 w-5 text-slate-500" />
            </button>
          </div>

          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-800 rounded-xl p-4 border border-slate-200 dark:border-slate-700">
              <h3 className="font-bold text-lg text-slate-900 dark:text-white mb-2">
                {jobData.title}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 mb-3">
                {jobData.description}
              </p>
              <div className="flex items-center gap-2 text-sky-600 dark:text-sky-400 font-bold">
                <DollarSign className="h-5 w-5" />
                <span className="text-xl">{jobData.budget.toLocaleString('es-AR')}</span>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={handleReject}
                disabled={isLoading}
                className="flex-1 flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white font-bold rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg"
              >
                {isLoading ? (
                  <Clock className="h-5 w-5 animate-spin" />
                ) : (
                  <>
                    <XCircle className="h-5 w-5" />
                    {t('chat.denyWorker', 'Deny worker')}
                  </>
                )}
              </button>
              <button
                onClick={handleSubmit}
                disabled={isLoading}
                className="flex-1 flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 text-white font-bold rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg"
              >
                {isLoading ? (
                  <Clock className="h-5 w-5 animate-spin" />
                ) : (
                  <>
                    <Check className="h-5 w-5" />
                    {t('chat.acceptWorker', 'Accept worker')}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Modal: Contrato aceptado - solicitar cambios
  if (modalType === 'contract_accepted') {
    if (!jobData) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
        <div className="bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 rounded-2xl shadow-2xl max-w-md w-full p-8 border-2 border-slate-200 dark:border-slate-700">
          <div className="flex items-start justify-between mb-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-1">
                {t('chat.youAcceptedWorker', 'You accepted {{name}} to do your job!', { name: applicantName || t('common.user', 'user') })}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t('chat.youAcceptedWorkerSubtitle', 'You accepted {{name}}', { name: applicantName || t('common.user', 'user') })}
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              <X className="h-5 w-5 text-slate-500" />
            </button>
          </div>

          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-800 rounded-xl p-4 border border-slate-200 dark:border-slate-700">
              <h3 className="font-bold text-lg text-slate-900 dark:text-white mb-2">
                {jobData.title}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 mb-3">
                {jobData.description}
              </p>
              <div className="flex items-center gap-2 text-sky-600 dark:text-sky-400 font-bold">
                <DollarSign className="h-5 w-5" />
                <span className="text-xl">{jobData.budget.toLocaleString('es-AR')}</span>
              </div>
            </div>

            {jobData.contractId && (
              <button
                onClick={() => window.location.href = `/contracts/${jobData.contractId}/request-changes`}
                className="w-full flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white font-bold rounded-xl transition-all shadow-lg"
              >
                <FileText className="h-5 w-5" />
                {t('contracts.requestChanges', 'Request contract changes')}
              </button>
            )}

            <button
              onClick={onClose}
              className="w-full px-6 py-3 bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold rounded-xl border-2 border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-600 transition-colors"
            >
              {t('common.close', 'Close')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Modal: Solicitar cambios/cancelación de contrato
  if (modalType === 'request_changes') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
        {noticeModal}
        <div className="bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 rounded-2xl shadow-2xl max-w-md w-full p-8 border-2 border-slate-200 dark:border-slate-700">
          <div className="flex items-start justify-between mb-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-1">
                {t('contracts.requestChanges', 'Request contract changes')}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {jobData?.title}
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              <X className="h-5 w-5 text-slate-500" />
            </button>
          </div>

          <div className="space-y-4">
            <div className="bg-amber-50 dark:bg-amber-900/20 rounded-xl p-4 border-2 border-amber-200 dark:border-amber-800 flex gap-3">
              <AlertCircle className="h-5 w-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-amber-900 dark:text-amber-200">
                {t('contracts.otherPartyMustAccept', 'The other party must accept your changes. If they don\'t respond in 2 days, it will be automatically sent to support.')}
              </p>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                {t('contracts.requestType', 'Request type')}
              </label>
              <div className="flex gap-3">
                <button
                  onClick={() => setChangeType('modify')}
                  className={`flex-1 px-4 py-3 rounded-lg font-semibold transition-all ${
                    changeType === 'modify'
                      ? 'bg-sky-600 text-white shadow-lg'
                      : 'bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 border-2 border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {t('contracts.modifyTerms', 'Modify terms')}
                </button>
                <button
                  onClick={() => setChangeType('cancel')}
                  className={`flex-1 px-4 py-3 rounded-lg font-semibold transition-all ${
                    changeType === 'cancel'
                      ? 'bg-red-600 text-white shadow-lg'
                      : 'bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 border-2 border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {t('contracts.cancelContract', 'Cancel contract')}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                {t('contracts.reasonFor', 'Reason for')} {changeType === 'cancel' ? t('contracts.cancellation', 'cancellation') : t('contracts.change', 'change')}
              </label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={changeType === 'cancel' ? t('contracts.explainCancellation', 'Explain why you want to cancel the contract...') : t('contracts.explainModification', 'Explain why you want to modify the contract...')}
                rows={4}
                className="w-full px-4 py-3 bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent text-slate-900 dark:text-white resize-none"
              />
            </div>

            <div className="flex gap-3">
              <button
                onClick={onClose}
                className="flex-1 px-6 py-3 bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold rounded-xl border-2 border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-600 transition-colors"
              >
                {t('common.cancel', 'Cancel')}
              </button>
              <button
                onClick={handleSubmit}
                disabled={isLoading || !reason.trim()}
                className={`flex-1 flex items-center justify-center gap-2 px-6 py-3 font-bold rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg ${
                  changeType === 'cancel'
                    ? 'bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800'
                    : 'bg-gradient-to-r from-sky-600 to-sky-700 hover:from-sky-700 hover:to-sky-800'
                } text-white`}
              >
                {isLoading ? (
                  <>
                    <Clock className="h-5 w-5 animate-spin" />
                    {t('common.sending', 'Sending...')}
                  </>
                ) : (
                  <>
                    <Send className="h-5 w-5" />
                    {t('common.sendRequest', 'Send request')}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Modal: Propuesta directa sin trabajo previo
  if (modalType === 'direct_proposal' && directProposalData) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
        {noticeModal}
        <div className="bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto border-2 border-slate-200 dark:border-slate-700">
          <div className="sticky top-0 bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 p-6 border-b border-slate-200 dark:border-slate-700 z-10">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-100 dark:bg-emerald-900/50 rounded-lg">
                  <Briefcase className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    {t('chat.proposeContract', 'Propose Contract')}
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {t('common.to', 'to')} {directProposalData.recipientName}
                  </p>
                </div>
              </div>
              <button
                onClick={onClose}
                className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
              >
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
          </div>

          <div className="p-6 space-y-5">
            {/* Info box */}
            <div className="bg-emerald-50 dark:bg-emerald-900/20 rounded-xl p-4 border-2 border-emerald-200 dark:border-emerald-800 flex gap-3">
              <AlertCircle className="h-5 w-5 text-emerald-600 dark:text-emerald-400 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-emerald-900 dark:text-emerald-200">
                {t('chat.directProposalInfo', 'You are proposing a direct contract to')} <strong>{directProposalData.recipientName}</strong>.
                {t('chat.directProposalAutoCreate', 'If accepted, the job and contract will be created automatically.')}
              </p>
            </div>

            {/* Title */}
            <div>
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                <Briefcase className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                {t('jobs.jobTitle', 'Job title')} *
              </label>
              <input
                type="text"
                value={directTitle}
                onChange={(e) => {
                  setDirectTitle(e.target.value);
                  if (formErrors.title) setFormErrors(prev => ({ ...prev, title: '' }));
                }}
                placeholder={t('chat.jobTitlePlaceholder', 'E.g.: Bathroom pipe repair')}
                maxLength={200}
                className={`w-full px-4 py-3 bg-white dark:bg-slate-700 border rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent text-slate-900 dark:text-white ${
                  formErrors.title ? 'border-red-500' : 'border-slate-300 dark:border-slate-600'
                }`}
              />
              {formErrors.title && (
                <p className="mt-1 text-sm text-red-500 flex items-center gap-1">
                  <AlertCircle className="h-4 w-4" />
                  {formErrors.title}
                </p>
              )}
            </div>

            {/* Description */}
            <div>
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                <FileText className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                {t('jobs.jobDescription', 'Job description')} *
              </label>
              <textarea
                value={directDescription}
                onChange={(e) => {
                  setDirectDescription(e.target.value);
                  if (formErrors.description) setFormErrors(prev => ({ ...prev, description: '' }));
                }}
                placeholder={t('chat.describeJobPlaceholder', 'Describe the work to be done, include all relevant details...')}
                rows={4}
                className={`w-full px-4 py-3 bg-white dark:bg-slate-700 border rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent text-slate-900 dark:text-white resize-none ${
                  formErrors.description ? 'border-red-500' : 'border-slate-300 dark:border-slate-600'
                }`}
              />
              {formErrors.description && (
                <p className="mt-1 text-sm text-red-500 flex items-center gap-1">
                  <AlertCircle className="h-4 w-4" />
                  {formErrors.description}
                </p>
              )}
            </div>

            {/* Price and Category */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  <DollarSign className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  {t('chat.proposedPriceARS', 'Proposed price (ARS)')} *
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400">
                    $
                  </span>
                  <input
                    type="number"
                    value={directPrice}
                    onChange={(e) => {
                      setDirectPrice(e.target.value);
                      if (formErrors.price) setFormErrors(prev => ({ ...prev, price: '' }));
                    }}
                    placeholder="10000"
                    min="1000"
                    className={`w-full pl-8 pr-4 py-3 bg-white dark:bg-slate-700 border rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent text-slate-900 dark:text-white text-lg font-semibold ${
                      formErrors.price ? 'border-red-500' : 'border-slate-300 dark:border-slate-600'
                    }`}
                  />
                </div>
                {formErrors.price && (
                  <p className="mt-1 text-sm text-red-500 flex items-center gap-1">
                    <AlertCircle className="h-4 w-4" />
                    {formErrors.price}
                  </p>
                )}
              </div>

              <div>
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  <Tag className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  {t('jobs.category', 'Category')} *
                </label>
                <select
                  value={directCategory}
                  onChange={(e) => {
                    setDirectCategory(e.target.value);
                    if (formErrors.category) setFormErrors(prev => ({ ...prev, category: '' }));
                  }}
                  className={`w-full px-4 py-3 bg-white dark:bg-slate-700 border rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent text-slate-900 dark:text-white ${
                    formErrors.category ? 'border-red-500' : 'border-slate-300 dark:border-slate-600'
                  }`}
                >
                  <option value="">{t('common.select', 'Select...')}</option>
                  {categories.map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
                {formErrors.category && (
                  <p className="mt-1 text-sm text-red-500 flex items-center gap-1">
                    <AlertCircle className="h-4 w-4" />
                    {formErrors.category}
                  </p>
                )}
              </div>
            </div>

            {/* Location */}
            <div>
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                <MapPin className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                {t('jobs.locationOptional', 'Location (optional)')}
              </label>
              <input
                type="text"
                value={directLocation}
                onChange={(e) => setDirectLocation(e.target.value)}
                placeholder={t('chat.locationPlaceholder', 'E.g.: Buenos Aires, Argentina')}
                className="w-full px-4 py-3 bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent text-slate-900 dark:text-white"
              />
            </div>

            {/* Attachments */}
            <div>
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                <Paperclip className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                {t('chat.attachmentsOptional', 'Attachments (optional)')}
              </label>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                {t('chat.attachmentsHint', 'You can attach up to 5 files (JPG, PNG or PDF). Max 10MB each.')}
              </p>

              {/* File input */}
              <label className="flex items-center justify-center gap-2 w-full px-4 py-3 bg-white dark:bg-slate-700 border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-lg cursor-pointer hover:border-emerald-500 dark:hover:border-emerald-400 transition-colors">
                <Paperclip className="h-5 w-5 text-slate-400" />
                <span className="text-slate-600 dark:text-slate-400">
                  {t('chat.clickToAttach', 'Click to attach files')}
                </span>
                <input
                  type="file"
                  multiple
                  accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                  onChange={handleFileSelect}
                  className="hidden"
                />
              </label>

              {/* File list */}
              {attachedFiles.length > 0 && (
                <div className="mt-3 space-y-2">
                  {attachedFiles.map((file, index) => (
                    <div
                      key={`${file.name}-${index}`}
                      className="flex items-center gap-3 p-3 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                    >
                      {/* File preview or icon */}
                      {file.type.startsWith('image/') ? (
                        <img
                          src={URL.createObjectURL(file)}
                          alt={file.name}
                          className="h-10 w-10 object-cover rounded"
                        />
                      ) : (
                        <div className="h-10 w-10 flex items-center justify-center bg-red-100 dark:bg-red-900/30 rounded">
                          {getFileIcon(file)}
                        </div>
                      )}

                      {/* File info */}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                          {file.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {formatFileSize(file.size)}
                        </p>
                      </div>

                      {/* Remove button */}
                      <button
                        type="button"
                        onClick={() => removeFile(index)}
                        className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Dates with Time */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  <Calendar className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  {t('jobs.startDate', 'Start date')} *
                </label>
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={directStartDate}
                    onChange={(e) => {
                      setDirectStartDate(e.target.value);
                      if (formErrors.startDate) setFormErrors(prev => ({ ...prev, startDate: '' }));
                    }}
                    min={diaArgentino()}
                    className={`flex-1 px-3 py-3 bg-white dark:bg-slate-700 border rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent text-slate-900 dark:text-white ${
                      formErrors.startDate ? 'border-red-500' : 'border-slate-300 dark:border-slate-600'
                    }`}
                  />
                  <input
                    type="time"
                    value={directStartTime}
                    onChange={(e) => setDirectStartTime(e.target.value)}
                    className="w-28 px-3 py-3 bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent text-slate-900 dark:text-white"
                  />
                </div>
                {formErrors.startDate && (
                  <p className="mt-1 text-sm text-red-500 flex items-center gap-1">
                    <AlertCircle className="h-4 w-4" />
                    {formErrors.startDate}
                  </p>
                )}
              </div>

              <div>
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  <Calendar className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  {t('jobs.endDate', 'End date')} *
                </label>
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={directEndDate}
                    onChange={(e) => {
                      setDirectEndDate(e.target.value);
                      if (formErrors.endDate) setFormErrors(prev => ({ ...prev, endDate: '' }));
                    }}
                    min={directStartDate || diaArgentino()}
                    className={`flex-1 px-3 py-3 bg-white dark:bg-slate-700 border rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent text-slate-900 dark:text-white ${
                      formErrors.endDate ? 'border-red-500' : 'border-slate-300 dark:border-slate-600'
                    }`}
                  />
                  <input
                    type="time"
                    value={directEndTime}
                    onChange={(e) => setDirectEndTime(e.target.value)}
                    className="w-28 px-3 py-3 bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent text-slate-900 dark:text-white"
                  />
                </div>
                {formErrors.endDate && (
                  <p className="mt-1 text-sm text-red-500 flex items-center gap-1">
                    <AlertCircle className="h-4 w-4" />
                    {formErrors.endDate}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="sticky bottom-0 bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 p-6 border-t border-slate-200 dark:border-slate-700">
            <div className="flex gap-3">
              <button
                onClick={onClose}
                className="flex-1 px-6 py-3 bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold rounded-xl border-2 border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-600 transition-colors"
              >
                {t('common.cancel', 'Cancel')}
              </button>
              <button
                onClick={handleSubmit}
                disabled={isLoading || !directTitle.trim() || !directDescription.trim() || !directPrice || !directCategory || !directStartDate || !directEndDate}
                className="flex-1 flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-700 hover:to-green-700 text-white font-bold rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg"
              >
                {isLoading ? (
                  <>
                    <Clock className="h-5 w-5 animate-spin" />
                    {t('common.sending', 'Sending...')}
                  </>
                ) : (
                  <>
                    <Send className="h-5 w-5" />
                    {t('chat.sendProposal', 'Send Proposal')}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
