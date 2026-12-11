import { useState, useEffect, useCallback } from "react";
import ImagenDelTrabajo from "@/components/jobs/ImagenDelTrabajo";
import { getImageUrl } from "../../utils/imageUrl";
import AvatarConInicial from "@/components/ui/AvatarConInicial";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import { useSocket, useEventoEnVivo } from "../../hooks/useSocket";
import {
  CheckCircle2,
  Circle,
  Clock,
  Loader2,
  ChevronRight,
  Lock,
  AlertCircle,
} from "lucide-react";
import Transicion from "../ui/Transicion";
import RecordatorioDeConfirmacion from "../contracts/RecordatorioDeConfirmacion";
import { AVISO_DE_FINALIZAR_ANTES, terminaAntesDeLaHora, textoDeTerminar } from "../../../shared/contratos/inicioYFinDelContrato";

interface JobTask {
  id: string;
  title: string;
  description?: string;
  orderIndex: number;
  status: "pending" | "in_progress" | "completed";
  isUnlocked: boolean;
  startedAt?: string;
  completedAt?: string;
}

interface JobWithTasks {
  job: {
    id: string;
    title: string;
    status: string;
    client: {
      id: string;
      name: string;
      avatar?: string;
    };
  };
  /** El contrato de esta persona en el trabajo (cada trabajador tiene el suyo) y si ya confirmó. */
  miContrato?: { id: string; status: string; doerConfirmed: boolean; clientConfirmed: boolean; endDate?: string | null } | null;
  tasks: JobTask[];
  progress: number;
  totalTasks: number;
  completedTasks: number;
  inProgressTasks: number;
  pendingTasks: number;
}

export default function WorkInProgress() {
  const { t } = useTranslation();
  const { token } = useAuth();
  const { registerJobUpdateHandler } = useSocket();
  const [jobsWithTasks, setJobsWithTasks] = useState<JobWithTasks[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);
  const [terminando, setTerminando] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ jobId: string; ok: boolean; texto: string } | null>(null);

  // Fetch active tasks
  const fetchActiveTasks = useCallback(async (silencioso = false) => {
    if (!token) return;

    try {
      // Las recargas en vivo y después de tocar algo no vuelven a tapar la tarjeta con el círculo.
      if (!silencioso) setLoading(true);
      const response = await fetch("/api/jobs/my-active-tasks", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await response.json();

      if (data.success) {
        setJobsWithTasks(data.jobs || []);
      } else {
        setError(data.message);
      }
    } catch (err: any) {
      setError(err.message || t('jobs.errorLoadingTasks', 'Error loading tasks'));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchActiveTasks();
  }, [fetchActiveTasks]);

  // Listen for task updates via socket
  const handleJobUpdate = useCallback((data: any) => {
    if (data.tasks && data.progress !== undefined) {
      // Refresh the list to get updated data
      fetchActiveTasks(true);
    }
  }, [fetchActiveTasks]);

  useEffect(() => registerJobUpdateHandler(handleJobUpdate), [registerJobUpdateHandler, handleJobUpdate]);

  // Otra persona cambió una tarea (la lista es una sola y la comparten todos los trabajadores), alguien confirmó el trabajo o cambió el contrato: la tarjeta se pone al día sola
  // (pedido del dueño, 2026-11-21: después de confirmar seguía ofreciendo «Completé el trabajo» y, con la lista vieja, decía «no puedes cambiar de in_progress a in_progress»).
  useEventoEnVivo(['job:updated', 'contract:updated', 'socket:reconectado'], () => { void fetchActiveTasks(true); });

  // Update task status
  const handleUpdateStatus = async (jobId: string, task: JobTask, newStatus: "in_progress" | "completed") => {
    if (!token) return;

    setUpdatingTaskId(task.id);
    setError(null);

    try {
      const response = await fetch(`/api/jobs/${jobId}/tasks/${task.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: newStatus }),
      });

      const data = await response.json();

      if (data.success) {
        // Refresh the list
        fetchActiveTasks(true);
      } else {
        setError(data.message);
        // Si el servidor rechazó el cambio es casi seguro porque la lista ya cambió (otro trabajador la tocó): se pone al día.
        fetchActiveTasks(true);
      }
    } catch (err: any) {
      setError(err.message || t('jobs.errorUpdatingStatus', 'Error updating status'));
    } finally {
      setUpdatingTaskId(null);
    }
  };

  /** «Completé el trabajo»: confirma el contrato como trabajador (la otra parte confirma después y se libera el pago). */
  const completarTrabajo = async (jobId: string, contratoId?: string) => {
    if (!token) return;
    setTerminando(jobId);
    setAviso(null);
    try {
      let idDelContrato = contratoId;
      if (!idDelContrato) {
        const cr = await fetch(`/api/contracts/by-job/${jobId}`, { headers: { Authorization: `Bearer ${token}` } });
        const cd = await cr.json();
        if (!cd.success || !cd.contract?.id) throw new Error(cd.message || 'No encontramos el contrato de este trabajo.');
        idDelContrato = String(cd.contract.id);
      }
      const r = await fetch(`/api/contracts/${idDelContrato}/confirm`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } });
      const d = await r.json();
      if (!d.success) throw new Error(d.message || 'No se pudo confirmar el trabajo.');
      setAviso({ jobId, ok: true, texto: d.message || 'Listo: avisamos que completaste el trabajo. Cuando el cliente lo confirme, se libera el pago.' });
      fetchActiveTasks(true);
    } catch (e) {
      setAviso({ jobId, ok: false, texto: e instanceof Error ? e.message : 'No se pudo confirmar el trabajo.' });
      // Un «ya confirmaste» significa que la tarjeta estaba vieja: se actualiza para dejar de ofrecer el botón.
      fetchActiveTasks(true);
    } finally {
      setTerminando(null);
    }
  };

  // Get next status for task
  const getNextStatus = (task: JobTask): "in_progress" | "completed" | null => {
    if (!task.isUnlocked) return null;
    if (task.status === "pending") return "in_progress";
    if (task.status === "in_progress") return "completed";
    return null;
  };

  // Get status icon
  const getStatusIcon = (task: JobTask) => {
    if (!task.isUnlocked) {
      return <Lock className="h-4 w-4 text-slate-400" />;
    }

    switch (task.status) {
      case "completed":
        return <CheckCircle2 className="h-4 w-4 text-emerald-600" />;
      case "in_progress":
        return <Clock className="h-4 w-4 text-amber-600" />;
      default:
        return <Circle className="h-4 w-4 text-slate-400" />;
    }
  };

  if (loading) {
    return (
      <div className="mt-10 sm:mt-16 px-2">
        <div className="flex items-center justify-center py-8">
          <Loader2 className="h-8 w-8 animate-spin text-sky-500" />
        </div>
      </div>
    );
  }

  // Don't show if no jobs with tasks
  if (jobsWithTasks.length === 0) {
    return null;
  }

  return (
    <div className="mt-10 sm:mt-16 px-2">
      <div className="flex items-center justify-between mb-6 sm:mb-8">
        <h2 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white flex items-center gap-3">
          <Clock className="h-7 w-7 text-amber-500" />
          {t('jobs.workInProgress', 'Work in Progress')}
        </h2>
      </div>

      <Transicion mostrar={!!error}>
      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-lg bg-red-50 dark:bg-red-900/20 p-3 text-sm text-red-600">
          <AlertCircle className="h-4 w-4 flex-shrink-0" />
          {error}
        </div>
      )}
      </Transicion>

      <div className="space-y-4">
        {jobsWithTasks.map(({ job, tasks, progress, completedTasks, totalTasks, miContrato }) => {
          // Cap progress at 90% (remaining 10% is for contract completion)
          const displayProgress = Math.min(Math.round(progress * 0.9), 90);

          return (
          <div
            key={job.id}
            className="rounded-2xl border-2 border-amber-400 dark:border-amber-500 bg-gradient-to-br from-amber-50 to-amber-100 dark:from-amber-900/20 dark:to-amber-800/20 p-6 shadow-md"
          >
            <ImagenDelTrabajo trabajo={job} className="-mx-6 -mt-6 mb-4 h-28 rounded-t-2xl" />

            {/* Job Header */}
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <AvatarConInicial src={job.client.avatar ? getImageUrl(job.client.avatar) : null} nombre={job.client.name} className="h-10 w-10 rounded-full" />
                <div>
                  <h3 className="font-bold text-amber-900 dark:text-amber-100">
                    {job.title}
                  </h3>
                  <p className="text-sm text-amber-700 dark:text-amber-300">
                    {t('jobs.client', 'Client')}: {job.client.name}
                  </p>
                </div>
              </div>
              <Link
                to={`/jobs/${job.id}`}
                className="flex items-center gap-1 text-sm font-semibold text-amber-600 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300"
              >
                {t('jobs.viewJob', 'View job')}
                <ChevronRight className="h-4 w-4" />
              </Link>
            </div>

            {/* Progress bar */}
            <div className="mb-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium text-amber-800 dark:text-amber-200">
                  {t('common.progress', 'Progress')}
                </span>
                <span className="text-sm font-bold text-amber-900 dark:text-amber-100">
                  {completedTasks} / {totalTasks} {t('jobs.tasks', 'tasks')} ({displayProgress}%)
                </span>
              </div>
              <div className="h-2 bg-amber-200 dark:bg-amber-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                  style={{ width: `${displayProgress}%` }}
                />
              </div>
            </div>

            {/* Task list - show only first 3 pending/in-progress tasks */}
            <div className="space-y-2">
              {tasks
                .filter(t => t.status !== "completed")
                .slice(0, 3)
                .map((task) => {
                  const nextStatus = getNextStatus(task);
                  const isUpdating = updatingTaskId === task.id;

                  return (
                    <div
                      key={task.id}
                      className={`flex items-center gap-3 rounded-lg p-3 ${
                        !task.isUnlocked
                          ? "bg-amber-100/50 dark:bg-amber-900/20 opacity-60"
                          : task.status === "in_progress"
                          ? "bg-amber-200 dark:bg-amber-800/40"
                          : "bg-white dark:bg-slate-800"
                      }`}
                    >
                      {/* Status icon / Action button */}
                      {task.isUnlocked && nextStatus ? (
                        <button
                          onClick={() => handleUpdateStatus(job.id, task, nextStatus)}
                          disabled={isUpdating}
                          className="flex-shrink-0 flex h-8 w-8 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-900/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/30 transition-colors disabled:opacity-50"
                          title={
                            nextStatus === "in_progress"
                              ? t('jobs.startTask', 'Start task')
                              : t('jobs.markCompleted', 'Mark as completed')
                          }
                        >
                          {isUpdating ? (
                            <Loader2 className="h-4 w-4 animate-spin text-sky-500" />
                          ) : (
                            getStatusIcon(task)
                          )}
                        </button>
                      ) : (
                        <div className="flex-shrink-0 flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-700">
                          {getStatusIcon(task)}
                        </div>
                      )}

                      {/* Task content */}
                      <div className="flex-1 min-w-0">
                        <p className={`font-medium text-sm ${
                          !task.isUnlocked ? "text-slate-500" : "text-slate-900 dark:text-white"
                        }`}>
                          {task.title}
                        </p>
                        {task.status === "in_progress" && (
                          <span className="text-xs text-amber-600 dark:text-amber-400">
                            {t('jobs.inProgress', 'In progress')}
                          </span>
                        )}
                        {!task.isUnlocked && (
                          <span className="text-xs text-slate-400">
                            {t('jobs.completePreviousFirst', 'Complete the previous task first')}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}

              {/* Show remaining tasks count */}
              {tasks.filter(t => t.status !== "completed").length > 3 && (
                <Link
                  to={`/jobs/${job.id}`}
                  className="block text-center text-sm text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 py-2"
                >
                  +{tasks.filter(t => t.status !== "completed").length - 3} {t('jobs.moreTasks', 'more tasks')}
                </Link>
              )}

              {/* Decir que se completó el trabajo, sin tener que abrirlo */}
              <div className="pt-2">
                {!miContrato?.doerConfirmed && <RecordatorioDeConfirmacion className="mb-2" />}
                {miContrato?.doerConfirmed ? (
                  // Ya dijo que terminó: no se vuelve a ofrecer el botón, se dice en qué está.
                  <p role="status" className="flex items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 dark:border-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-200" data-testid="trabajo-ya-confirmado">
                    <CheckCircle2 className="h-4 w-4" />
                    {miContrato.clientConfirmed || miContrato.status === 'completed'
                      ? 'Trabajo confirmado por las dos partes.'
                      : 'Ya avisaste que completaste el trabajo. Esperando que el cliente lo confirme.'}
                  </p>
                ) : (
                <button
                  type="button"
                  onClick={() => completarTrabajo(job.id, miContrato?.id)}
                  disabled={terminando === job.id}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  data-testid="completar-trabajo"
                >
                  {terminando === job.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  {textoDeTerminar(true, terminaAntesDeLaHora(miContrato?.endDate))}
                </button>
                )}
                {!miContrato?.doerConfirmed && terminaAntesDeLaHora(miContrato?.endDate) && (
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-300" data-testid="aviso-de-finalizar-antes">{AVISO_DE_FINALIZAR_ANTES}</p>
                )}
                {aviso && aviso.jobId === job.id && !miContrato?.doerConfirmed && (
                  <p role={aviso.ok ? 'status' : 'alert'} className={`mt-2 text-sm ${aviso.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}`}>
                    {aviso.texto}
                  </p>
                )}
              </div>

              {/* All tasks completed */}
              {tasks.every(t => t.status === "completed") && (
                <div className="flex items-center justify-center gap-2 py-4 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-5 w-5" />
                  <span className="font-semibold">{t('jobs.allTasksCompleted', 'All tasks completed!')}</span>
                </div>
              )}
            </div>
          </div>
        );
        })}
      </div>
    </div>
  );
}
