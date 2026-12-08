import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Contract, JobTask } from '../../types';
import { useAuth } from '../../hooks/useAuth';
import Button from '../ui/Button';
import Textarea from '../ui/Textarea';
import { X, CheckSquare, Square, Calendar, AlertTriangle } from 'lucide-react';
import Transicion from "../ui/Transicion";
import { diaArgentino, fechaDelPedido, inicioDelDiaArgentino } from '../../../shared/fechas/zonaArgentina';
import { sinEnviarConEnter } from "../../utils/senalarCampo";

interface TaskClaimModalProps {
  contract: Contract;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export default function TaskClaimModal({
  contract,
  isOpen,
  onClose,
  onSuccess,
}: TaskClaimModalProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [tasks, setTasks] = useState<JobTask[]>([]);
  const [selectedTasks, setSelectedTasks] = useState<string[]>([]);
  // La nueva fecha de entrega arranca en el primer día que se puede elegir (mañana, hora argentina) y se cambia a gusto (pedido del dueño, 2026-12-05).
  const [newEndDate, setNewEndDate] = useState<string>(() => diaArgentino(Date.now() + 86_400_000));
  const [reason, setReason] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [loadingTasks, setLoadingTasks] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Si la carga de las tareas falló: se dice y se puede reintentar (antes quedaba la lista vacía y la ventana afirmaba «todas completadas»).
  const [noCargo, setNoCargo] = useState(false);
  const [intento, setIntento] = useState(0);

  // Cada vez que se abre, se empieza de cero: lo tildado antes no queda elegido sin que se vea.
  useEffect(() => {
    if (isOpen) {
      setSelectedTasks([]);
      setError(null);
    }
  }, [isOpen]);

  // Load ALL the tasks for this contract's job (también las que quien trabajó marcó como hechas: la marca no prueba que lo estén)
  useEffect(() => {
    const loadTasks = async () => {
      if (!isOpen || !contract?.job) return;

      setLoadingTasks(true);
      setNoCargo(false);
      try {
        const jobId = typeof contract.job === 'object' ? contract.job.id : contract.job;
        const token = localStorage.getItem('token');
        const response = await fetch(`/api/jobs/${jobId}/tasks`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await response.json();

        if (data.success) {
          setTasks(Array.isArray(data.tasks) ? data.tasks : []);
        } else {
          setNoCargo(true);
        }
      } catch (err) {
        console.error('Error loading tasks:', err);
        setNoCargo(true);
      } finally {
        setLoadingTasks(false);
      }
    };

    loadTasks();
  }, [isOpen, contract?.job, intento]);

  // Un trabajo creado sin lista de tareas: no hay qué elegir; se reclama contando qué quedó sin hacer.
  const sinLista = !loadingTasks && !noCargo && tasks.length === 0;
  // Por qué todavía no se puede enviar (se dice abajo: un botón apagado sin explicación es lo que hacía parecer que no se podía reclamar).
  const falta = loadingTasks
    ? null
    : noCargo
      ? 'No se pudieron cargar las tareas del trabajo'
      : sinLista
        ? reason.trim().length < 10 ? 'Contá qué quedó sin hacer' : null
        : selectedTasks.length === 0 ? 'Elegí al menos una tarea' : null;

  // Set default date to tomorrow
  useEffect(() => {
    setNewEndDate(diaArgentino(Date.now() + 86_400_000));
  }, [isOpen]);

  const handleToggleTask = (taskId: string) => {
    setSelectedTasks(prev =>
      prev.includes(taskId)
        ? prev.filter(id => id !== taskId)
        : [...prev, taskId]
    );
  };

  const handleSelectAll = () => {
    if (selectedTasks.length === tasks.length) {
      setSelectedTasks([]);
    } else {
      setSelectedTasks(tasks.map(t => t.id || t.id || ''));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (noCargo) {
      setError('No se pudieron cargar las tareas del trabajo. Probá de nuevo.');
      return;
    }
    if (sinLista && reason.trim().length < 10) {
      setError('Contá qué quedó sin hacer (con unas palabras alcanza).');
      return;
    }
    if (!sinLista && selectedTasks.length === 0) {
      setError(t('contracts.selectAtLeastOneTask', 'Elegí al menos una tarea'));
      return;
    }

    if (!newEndDate) {
      setError(t('contracts.selectNewDeliveryDate', 'You must select a new delivery date'));
      return;
    }

    const selectedDate = fechaDelPedido(newEndDate, 'final');
    const today = inicioDelDiaArgentino();

    if (selectedDate <= today) {
      setError(t('contracts.dateMustBeFuture', 'The new date must be after today'));
      return;
    }

    setLoading(true);

    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`/api/contracts/${contract.id}/claim-tasks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          taskIds: selectedTasks,
          newEndDate,
          reason,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || t('contracts.errorClaimingTasks', 'Error claiming tasks'));
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700">
          <div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">
              {t('contracts.claimIncompleteTasks', 'Claim Incomplete Tasks')}
            </h2>
            <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
              {t('contracts.selectUncompletedTasks', 'Select the tasks that were not completed')}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full transition"
          >
            <X className="h-5 w-5 text-gray-500" />
          </button>
        </div>

        {/* Content */}
        <form onKeyDown={sinEnviarConEnter} onSubmit={handleSubmit} className="p-6 space-y-6">
          {/* Info Box */}
          <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-4">
            <div className="flex gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
              <div className="text-sm text-amber-800 dark:text-amber-200">
                <p className="font-medium mb-1">{t('common.important', 'Important')}:</p>
                <ul className="list-disc list-inside space-y-1">
                  <li>{t('contracts.workerWillBeNotified', 'The worker will receive a notification of your claim')}</li>
                  <li>{t('contracts.ifAcceptedExtended', 'If accepted, the contract will be extended to the new date')}</li>
                  <li>{t('contracts.ifRejectedDispute', 'If rejected, a dispute will be created automatically')}</li>
                </ul>
              </div>
            </div>
          </div>

          <Transicion mostrar={!!error}>
          {error && (
            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
              <p className="text-sm text-red-800 dark:text-red-200">{error}</p>
            </div>
          )}
          </Transicion>

          {/* Task Selection */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                {sinLista ? '¿Qué quedó sin hacer?' : t('contracts.uncompletedTasks', 'Elegí las tareas que no se completaron')} *
              </label>
              {tasks.length > 0 && (
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="text-sm text-sky-600 hover:text-sky-700 dark:text-sky-400"
                >
                  {selectedTasks.length === tasks.length ? t('common.deselectAll', 'Deselect all') : t('common.selectAll', 'Select all')}
                </button>
              )}
            </div>

            {loadingTasks ? (
              <div className="flex justify-center py-8">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sky-600"></div>
              </div>
            ) : noCargo ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-200" role="alert" data-testid="tareas-no-cargaron">
                <p>No se pudieron cargar las tareas del trabajo.</p>
                <button type="button" onClick={() => setIntento((n) => n + 1)} className="mt-2 font-semibold underline">Volver a intentar</button>
              </div>
            ) : sinLista ? (
              <p className="rounded-lg bg-gray-50 p-4 text-sm text-gray-600 dark:bg-gray-700/50 dark:text-gray-300" data-testid="trabajo-sin-lista-de-tareas">
                Este trabajo no tiene una lista de tareas. Contá abajo qué quedó sin hacer y la fecha en que debería entregarse.
                {' '}Si preferís que lo revise una persona, <a href="/tickets/new" className="font-semibold underline">escribí a soporte</a>.
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto border border-gray-200 dark:border-gray-700 rounded-lg p-3">
                {tasks.map((task) => {
                  const taskId = task.id || task.id || '';
                  const isSelected = selectedTasks.includes(taskId);

                  return (
                    <div
                      key={taskId}
                      role="checkbox"
                      aria-checked={isSelected}
                      tabIndex={0}
                      data-testid="tarea-reclamable"
                      onClick={() => handleToggleTask(taskId)}
                      onKeyDown={(e) => {
                        if (e.key === ' ' || e.key === 'Enter') {
                          e.preventDefault();
                          handleToggleTask(taskId);
                        }
                      }}
                      className={`flex items-start gap-3 p-3 rounded-lg cursor-pointer transition focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                        isSelected
                          ? 'bg-sky-50 dark:bg-sky-900/30 border-2 border-sky-500'
                          : 'bg-gray-50 dark:bg-gray-700 border-2 border-transparent hover:border-gray-300 dark:hover:border-gray-600'
                      }`}
                    >
                      {isSelected ? (
                        <CheckSquare className="h-5 w-5 text-sky-600 dark:text-sky-400 flex-shrink-0 mt-0.5" />
                      ) : (
                        <Square className="h-5 w-5 text-gray-400 flex-shrink-0 mt-0.5" />
                      )}
                      <div className="flex-1">
                        <p className={`font-medium ${isSelected ? 'text-sky-900 dark:text-sky-100' : 'text-gray-900 dark:text-white'}`}>
                          {task.title}
                        </p>
                        {task.description && (
                          <p className="text-sm text-gray-600 dark:text-gray-400 mt-1 line-clamp-2">
                            {task.description}
                          </p>
                        )}
                        <div className="flex items-center gap-2 mt-2">
                          <span className={`text-xs px-2 py-0.5 rounded-full ${
                            task.status === 'completed'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300'
                              : task.status === 'pending'
                                ? 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300'
                                : 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300'
                          }`}>
                            {task.status === 'completed'
                              ? `Marcada como hecha${(task as any).completedBy?.name ? ` por ${(task as any).completedBy.name}` : ''}`
                              : task.status === 'pending' ? t('common.status.pending', 'Pending') : t('common.status.inProgress', 'In progress')}
                          </span>
                          {task.status === 'completed' && <span className="text-xs text-gray-500 dark:text-gray-400">Si no está terminada, podés reclamarla igual.</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {selectedTasks.length > 0 && (
              <p className="text-sm text-gray-600 dark:text-gray-400 mt-2">
                {t('contracts.tasksSelected', '{{count}} task(s) selected', { count: selectedTasks.length })}
              </p>
            )}
          </div>

          {/* New End Date */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              <Calendar className="h-4 w-4 inline-block mr-1" />
              {t('contracts.newDeliveryDate', 'New Delivery Date')} *
            </label>
            <input
              type="date"
              value={newEndDate}
              onChange={(e) => setNewEndDate(e.target.value)}
              min={diaArgentino(Date.now() + 86_400_000)}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              required
            />
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              {t('contracts.dateAtLeastOneDayFuture', 'The date must be at least 1 day in the future')}
            </p>
          </div>

          {/* Reason */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {sinLista ? 'Qué quedó sin hacer *' : t('contracts.claimReasonOptional', 'Motivo del reclamo (opcional)')}
            </label>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={sinLista ? 'Ej: falta pintar el living y el pasillo' : t('contracts.claimReasonPlaceholder', 'Explicá por qué creés que estas tareas no se completaron...')}
              rows={3}
            />
          </div>

          {/* Actions */}
          <div className="flex gap-3 justify-end pt-4 border-t border-gray-200 dark:border-gray-700">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={loading}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={loading || loadingTasks || !!falta}
            >
              {loading ? t('common.sending', 'Enviando...') : t('contracts.submitClaim', 'Enviar reclamo')}
            </Button>
          </div>
          {falta && <p className="text-right text-xs text-gray-500 dark:text-gray-400" data-testid="falta-para-reclamar">{falta} para poder enviar el reclamo.</p>}
        </form>
      </div>
    </div>
  );
}
