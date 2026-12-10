import { useState, useEffect, useCallback, useRef } from "react";
import useDialog from '@/hooks/useDialog';
import { useTranslation } from "react-i18next";
import { useAuth } from "../../hooks/useAuth";
import { useSocket } from "../../hooks/useSocket";
import {
  CheckCircle2,
  Circle,
  Clock,
  Loader2,
  Plus,
  Trash2,
  Edit2,
  GripVertical,
  Lock,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Calendar,
} from "lucide-react";
import Transicion from "../ui/Transicion";
import { PedidoDeCambio, HistorialDeCambios } from "./CambiosDeTareas";
import type { CambioDeTarea, ModoDeCambio } from "../../../shared/jobs/cambiosDeTareas";
import { valorDelCampoLocal, instanteDeLoEscrito } from '../../../shared/fechas/horaLocal';

interface JobTask {
  id: string;
  title: string;
  description?: string;
  orderIndex: number;
  status: "pending" | "in_progress" | "completed";
  isUnlocked: boolean;
  startedAt?: string;
  completedAt?: string;
  dueDate?: string; // Optional due date for the task (only used when singleDelivery is false)
  completedBy?: {
    id: string;
    name: string;
    avatar?: string;
  };
  createdBy?: {
    id: string;
    name: string;
    avatar?: string;
  };
}

interface JobTasksProps {
  jobId: string;
  isOwner: boolean;
  isWorker: boolean;
  jobStatus: string;
  singleDelivery?: boolean; // If false, allow per-task due dates
  jobEndDate?: string; // End date of the job (for validation)
  clientConfirmed?: boolean; // If true, tasks cannot be added/edited
  /** El contrato del trabajo: si cambia (se contrata o se cancela) se vuelve a preguntar si todavía se pueden agregar tareas. */
  contratoId?: string | null;
}

export default function JobTasks({ jobId, isOwner, isWorker, jobStatus, singleDelivery = true, jobEndDate, clientConfirmed = false, contratoId = null }: JobTasksProps) {
  const { t } = useTranslation();
  const { confirm: confirmDialog, dialog } = useDialog();
  const { token, user } = useAuth();
  const { registerJobUpdateHandler } = useSocket();
  const [tasks, setTasks] = useState<JobTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);
  // Lo contesta el servidor (lo que no estaba en la lista antes del contrato no se puede agregar después): la pantalla no lo decide sola.
  const [puedeAgregar, setPuedeAgregar] = useState(true);
  const [motivoSinAgregar, setMotivoSinAgregar] = useState<string | null>(null);
  // Marcar el avance de las tareas se habilita cuando el trabajo empieza (hallazgo 24, pedido del dueño 2026-12-10): lo contesta el servidor.
  const [puedeMarcar, setPuedeMarcar] = useState(true);
  const [motivoSinMarcar, setMotivoSinMarcar] = useState<string | null>(null);
  // Cambiar o quitar una tarea con alguien elegido se PIDE y lo acepta la otra parte (pedido del dueño, 2026-12-03). Lo contesta el servidor.
  const [modoDeCambio, setModoDeCambio] = useState<ModoDeCambio>('directo');
  const [motivoSinCambios, setMotivoSinCambios] = useState<string | null>(null);
  const [cambios, setCambios] = useState<CambioDeTarea[]>([]);
  const [respondiendoA, setRespondiendoA] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [taskMotivo, setTaskMotivo] = useState("");
  const conAceptacion = modoDeCambio === 'con_aceptacion';
  const laOtraParte = isOwner ? 'quien trabaja' : 'quien contrató';

  // Add/Edit task form
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingTask, setEditingTask] = useState<JobTask | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [saving, setSaving] = useState(false);

  // Updating task status
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);

  /** Lo que el servidor contesta sobre cómo se cambian las tareas y la cronología (en la lista y en cada respuesta de un pedido). */
  const aplicarCambios = (data: any) => {
    setModoDeCambio((data.modoDeCambio as ModoDeCambio) ?? 'directo');
    setMotivoSinCambios(data.motivoSinCambios ?? null);
    setCambios(Array.isArray(data.cambios) ? (data.cambios as CambioDeTarea[]) : []);
  };

  // Fetch tasks
  const fetchTasks = useCallback(async (silencioso = false) => {
    if (!token) return;

    try {
      // Las recargas en vivo (otra persona cambió una tarea) no vuelven a tapar la lista con el círculo.
      if (!silencioso) setLoading(true);
      const response = await fetch(`/api/jobs/${jobId}/tasks`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await response.json();

      if (data.success) {
        setTasks(data.tasks || []);
        setProgress(data.progress || 0);
        setPuedeAgregar(data.puedeAgregar !== false);
        setMotivoSinAgregar(data.motivoParaNoAgregar ?? null);
        setPuedeMarcar(data.puedeMarcar !== false);
        setMotivoSinMarcar(data.motivoParaNoMarcar ?? null);
        aplicarCambios(data);
      } else {
        setError(data.message);
      }
    } catch (err: any) {
      setError(err.message || t('tasks.errorLoading', 'Error loading tasks'));
    } finally {
      setLoading(false);
    }
  }, [jobId, token]);

  // La primera vez con el círculo de carga; cuando cambia el contrato, en silencio (la lista sigue a la vista).
  const yaCargo = useRef(false);
  useEffect(() => {
    void fetchTasks(yaCargo.current);
    yaCargo.current = true;
  }, [fetchTasks, contratoId]);

  // Si se contrató mientras se armaba una tarea nueva, el formulario se cierra: ya no se puede agregar (editar una existente sí).
  useEffect(() => {
    if (!puedeAgregar && showAddForm && !editingTask) setShowAddForm(false);
  }, [puedeAgregar, showAddForm, editingTask]);

  // Listen for task updates via socket
  const handleJobUpdate = useCallback((data: any) => {
    if (data.jobId === jobId && data.tasks) {
      setTasks(data.tasks);
      if (data.progress !== undefined) {
        setProgress(data.progress);
      }
    } else if (data?.jobId === jobId && data.action === 'task_updated') {
      // El aviso del modelo no trae la lista: se vuelve a pedir (la lista es una sola y la comparten todos los trabajadores).
      void fetchTasks(true);
    }
  }, [jobId, fetchTasks]);

  useEffect(() => registerJobUpdateHandler(handleJobUpdate), [registerJobUpdateHandler, handleJobUpdate]);

  // Create/Update task
  const handleSaveTask = async () => {
    if (!token || !taskTitle.trim()) return;

    setSaving(true);
    setError(null);
    setAviso(null);

    try {
      // Con alguien elegido, editar una tarea es PEDIR el cambio (lo acepta la otra parte); si no, se edita directo.
      const pidiendo = !!editingTask && conAceptacion;
      const url = pidiendo
        ? `/api/jobs/${jobId}/tasks/${editingTask!.id}/cambios`
        : editingTask
          ? `/api/jobs/${jobId}/tasks/${editingTask.id}`
          : `/api/jobs/${jobId}/tasks`;

      const response = await fetch(url, {
        method: editingTask && !pidiendo ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(
          pidiendo
            ? {
                tipo: 'editar',
                title: taskTitle.trim(),
                description: taskDescription.trim(),
                dueDate: !singleDelivery ? (taskDueDate ? instanteDeLoEscrito(taskDueDate) : null) : undefined,
                motivo: taskMotivo.trim() || undefined,
              }
            : {
                title: taskTitle.trim(),
                description: taskDescription.trim() || undefined,
                dueDate: !singleDelivery && taskDueDate ? instanteDeLoEscrito(taskDueDate) : undefined,
              },
        ),
      });

      const data = await response.json();

      if (data.success) {
        setTasks(data.tasks || []);
        setProgress(data.progress || 0);
        if (pidiendo) {
          aplicarCambios(data);
          setAviso(data.message || 'Pedido enviado.');
        }
        resetForm();
      } else {
        setError(data.message);
        // La pantalla estaba desactualizada (alguien contrató o respondió en el medio): se pone al día.
        if (data.code === 'CAMBIO_CON_ACEPTACION' || data.code === 'TRABAJO_CERRADO' || data.code === 'YA_HAY_UN_PEDIDO' || data.code === 'NO_HACE_FALTA_PEDIRLO') void fetchTasks(true);
      }
    } catch (err: any) {
      setError(err.message || t('tasks.errorSaving', 'Error saving task'));
    } finally {
      setSaving(false);
    }
  };

  // Delete task
  const handleDeleteTask = (taskId: string) => {
    if (!token) return;
    // Con alguien elegido no se borra: se PIDE que se quite y lo acepta la otra parte.
    if (conAceptacion) {
      confirmDialog({
        tone: 'danger',
        title: 'Pedir que se quite la tarea',
        message: `Le vas a pedir a ${laOtraParte} que acepte quitar esta tarea. Hasta que responda, la tarea queda como está, y todo queda en el historial.`,
        confirmLabel: 'Sí, pedir que se quite',
        onConfirm: () => void pedirQuitar(taskId),
      });
      return;
    }
    confirmDialog({
      tone: 'danger',
      title: t('tasks.editTask', 'Tarea'),
      message: t('tasks.confirmDelete', 'Are you sure you want to delete this task?'),
      confirmLabel: t('common.yesDelete', 'Sí, eliminar'),
      onConfirm: () => doDeleteTask(taskId),
    });
  };

  /** Una respuesta del servidor sobre un pedido: se pone al día la lista y la cronología, o se muestra por qué no se pudo. */
  const alRecibirRespuesta = (data: any) => {
    if (data.success) {
      if (Array.isArray(data.tasks)) setTasks(data.tasks);
      if (data.progress !== undefined) setProgress(data.progress || 0);
      aplicarCambios(data);
      setAviso(data.message || null);
    } else {
      setError(data.message || 'No se pudo completar la acción.');
      void fetchTasks(true);
    }
  };

  const pedirQuitar = async (taskId: string) => {
    setError(null);
    setAviso(null);
    try {
      const r = await fetch(`/api/jobs/${jobId}/tasks/${taskId}/cambios`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ tipo: 'quitar' }) });
      alRecibirRespuesta(await r.json());
    } catch (err: any) {
      setError(err.message || 'No se pudo enviar el pedido.');
    }
  };

  const responderPedido = async (c: CambioDeTarea, acepta: boolean, motivo?: string) => {
    setRespondiendoA(c.id);
    setError(null);
    setAviso(null);
    try {
      const r = await fetch(`/api/jobs/${jobId}/tasks/cambios/${c.id}/responder`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ acepta, motivo }) });
      alRecibirRespuesta(await r.json());
    } catch (err: any) {
      setError(err.message || 'No se pudo enviar tu respuesta.');
    } finally {
      setRespondiendoA(null);
    }
  };

  const retirarElPedido = async (c: CambioDeTarea) => {
    setRespondiendoA(c.id);
    setError(null);
    setAviso(null);
    try {
      const r = await fetch(`/api/jobs/${jobId}/tasks/cambios/${c.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
      alRecibirRespuesta(await r.json());
    } catch (err: any) {
      setError(err.message || 'No se pudo retirar el pedido.');
    } finally {
      setRespondiendoA(null);
    }
  };

  const doDeleteTask = async (taskId: string) => {

    try {
      const response = await fetch(`/api/jobs/${jobId}/tasks/${taskId}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json();

      if (data.success) {
        setTasks(data.tasks || []);
        setProgress(data.progress || 0);
      } else {
        setError(data.message);
      }
    } catch (err: any) {
      setError(err.message || t('tasks.errorDeleting', 'Error deleting task'));
    }
  };

  // Update task status (for workers)
  const handleUpdateStatus = async (task: JobTask, newStatus: "pending" | "in_progress" | "completed") => {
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
        setTasks(data.tasks || []);
        setProgress(data.progress || 0);
      } else {
        setError(data.message);
      }
    } catch (err: any) {
      setError(err.message || t('tasks.errorUpdatingStatus', 'Error updating status'));
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const resetForm = () => {
    setShowAddForm(false);
    setEditingTask(null);
    setTaskTitle("");
    setTaskDescription("");
    setTaskDueDate("");
    setTaskMotivo("");
  };

  const startEdit = (task: JobTask) => {
    setEditingTask(task);
    setTaskTitle(task.title);
    setTaskDescription(task.description || "");
    setTaskDueDate(valorDelCampoLocal(task.dueDate));
    setShowAddForm(true);
  };

  // Get status icon and color
  const getStatusDisplay = (task: JobTask) => {
    if (!task.isUnlocked) {
      return {
        icon: <Lock className="h-5 w-5 text-slate-400" />,
        bgColor: "bg-slate-100 dark:bg-slate-700",
        textColor: "text-slate-400",
        label: t('tasks.status.locked', 'Locked'),
      };
    }

    switch (task.status) {
      case "completed":
        return {
          icon: <CheckCircle2 className="h-5 w-5 text-emerald-600" />,
          bgColor: "bg-emerald-50 dark:bg-emerald-900/20",
          textColor: "text-emerald-600",
          label: t('tasks.status.completed', 'Completed'),
        };
      case "in_progress":
        return {
          icon: <Clock className="h-5 w-5 text-amber-600" />,
          bgColor: "bg-amber-50 dark:bg-amber-900/20",
          textColor: "text-amber-600",
          label: t('tasks.status.inProgress', 'In progress'),
        };
      default:
        return {
          icon: <Circle className="h-5 w-5 text-slate-400" />,
          bgColor: "bg-slate-50 dark:bg-slate-800",
          textColor: "text-slate-500",
          label: t('tasks.status.pending', 'Pending'),
        };
    }
  };

  // Get next status for worker action (allows toggling)
  const getNextStatus = (task: JobTask): "pending" | "in_progress" | "completed" | null => {
    if (!task.isUnlocked) return null;
    if (task.status === "pending") return "in_progress";
    if (task.status === "in_progress") return "completed";
    if (task.status === "completed") return "in_progress"; // Allow toggling back
    return null;
  };

  // Calculate display progress (capped at 90%, remaining 10% is for contract completion)
  const displayProgress = Math.min(Math.round(progress * 0.9), 90);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-6">
        <div className="flex items-center justify-center py-8">
          <Loader2 className="h-8 w-8 animate-spin text-sky-500" />
        </div>
      </div>
    );
  }

  // Don't show if no tasks and user is not owner (salvo que haya una cronología de cambios para ver: por ejemplo, se quitó la última tarea)
  if (tasks.length === 0 && !isOwner && cambios.length === 0) {
    return null;
  }

  // Quién puede pedir o hacer un cambio sobre una tarea: quien contrató, y quien trabaja cuando hay alguien elegido; con el trabajo cerrado, nadie.
  const puedeCambiar = modoDeCambio !== 'cerrado' && (isOwner || (isWorker && conAceptacion));
  const pendienteDe = (taskId: string) => cambios.filter((c) => c.tareaId === taskId && c.estado === 'pending');

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden">
      {/* Header */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between p-4 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-100 dark:bg-sky-900/30 text-sky-600">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div className="text-left">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
              {t('tasks.title', 'Tasks')}
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {tasks.filter(tk => tk.status === "completed").length} {t('common.of')} {tasks.length} {t('tasks.completed', 'completed')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {/* Progress bar */}
          {tasks.length > 0 && (
            <div className="hidden sm:flex items-center gap-2">
              <div className="w-24 h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                  style={{ width: `${displayProgress}%` }}
                />
              </div>
              <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
                {displayProgress}%
              </span>
            </div>
          )}
          {expanded ? (
            <ChevronUp className="h-5 w-5 text-slate-400" />
          ) : (
            <ChevronDown className="h-5 w-5 text-slate-400" />
          )}
        </div>
      </button>

      {/* Content */}
      {expanded && (
        <div className="border-t border-slate-200 dark:border-slate-700 p-4">
          <Transicion mostrar={!!error}>
          {error && (
            <div className="mb-4 flex items-center gap-2 rounded-lg bg-red-50 dark:bg-red-900/20 p-3 text-sm text-red-600">
              <AlertCircle className="h-4 w-4 flex-shrink-0" />
              {error}
            </div>
          )}
          </Transicion>
          <Transicion mostrar={!!aviso}>
          {aviso && (
            <div role="status" className="mb-4 flex items-center gap-2 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 p-3 text-sm text-emerald-800 dark:text-emerald-200" data-testid="aviso-de-tareas">
              <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
              {aviso}
            </div>
          )}
          </Transicion>

          {/* Cómo se cambian las tareas: lo que contesta el servidor, dicho antes de que alguien lo intente */}
          {conAceptacion && (
            <p className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300" data-testid="aviso-cambios-con-aceptacion">
              Con alguien contratado, cambiar o quitar una tarea se pide y lo tiene que aceptar la otra parte: hasta que responda, la tarea queda como está. Todo queda en el historial.
            </p>
          )}
          {modoDeCambio === 'cerrado' && motivoSinCambios && (
            <p className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300" data-testid="aviso-tareas-cerradas">
              {motivoSinCambios}
            </p>
          )}

          {!puedeMarcar && !!motivoSinMarcar && tasks.length > 0 && (
            <p className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300" data-testid="aviso-tareas-sin-empezar">
              {motivoSinMarcar}
            </p>
          )}

          {/* Mobile progress bar */}
          {tasks.length > 0 && (
            <div className="sm:hidden mb-4 flex items-center gap-2">
              <div className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                  style={{ width: `${displayProgress}%` }}
                />
              </div>
              <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
                {displayProgress}%
              </span>
            </div>
          )}

          {/* Task list */}
          <div className="space-y-2">
            {tasks.map((task, index) => {
              const statusDisplay = getStatusDisplay(task);
              const nextStatus = getNextStatus(task);
              const isUpdating = updatingTaskId === task.id;

              return (
                <div
                  key={task.id}
                  className={`relative rounded-lg border ${
                    !task.isUnlocked
                      ? "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 opacity-60"
                      : task.status === "completed"
                      ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/10"
                      : task.status === "in_progress"
                      ? "border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/10"
                      : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  } p-3 transition-all`}
                >
                  <div className="flex items-start gap-3">
                    {/* Order number */}
                    <div className="flex-shrink-0 flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300">
                      {index + 1}
                    </div>

                    {/* Status icon / Action button */}
                    <div className="flex-shrink-0">
                      {isWorker && puedeMarcar && task.isUnlocked && nextStatus ? (
                        <button
                          onClick={() => handleUpdateStatus(task, nextStatus)}
                          disabled={isUpdating}
                          className={`flex h-8 w-8 items-center justify-center rounded-full ${statusDisplay.bgColor} hover:opacity-80 transition-opacity disabled:opacity-50`}
                          title={
                            task.status === "completed"
                              ? t('tasks.actions.unmarkCompleted', 'Unmark (back to in progress)')
                              : nextStatus === "in_progress"
                              ? t('tasks.actions.startTask', 'Start task')
                              : t('tasks.actions.markCompleted', 'Mark as completed')
                          }
                        >
                          {isUpdating ? (
                            <Loader2 className="h-4 w-4 animate-spin text-sky-500" />
                          ) : (
                            statusDisplay.icon
                          )}
                        </button>
                      ) : (
                        <div className={`flex h-8 w-8 items-center justify-center rounded-full ${statusDisplay.bgColor}`}>
                          {statusDisplay.icon}
                        </div>
                      )}
                    </div>

                    {/* Task content */}
                    <div className="flex-1 min-w-0">
                      <h4 className={`font-medium ${
                        task.status === "completed"
                          ? "text-slate-500 line-through"
                          : "text-slate-900 dark:text-white"
                      }`}>
                        {task.title}
                      </h4>
                      {task.description && (
                        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                          {task.description}
                        </p>
                      )}
                      {/* Due date display (when singleDelivery is false) */}
                      {!singleDelivery && task.dueDate && task.status !== "completed" && (
                        <p className="mt-1 text-xs text-sky-600 dark:text-sky-400 flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          {t('tasks.estimatedDelivery', 'Estimated delivery')}: {new Date(task.dueDate).toLocaleDateString("es-AR", {
                            weekday: 'short',
                            day: 'numeric',
                            month: 'short'
                          })}
                        </p>
                      )}
                      {task.completedAt && (
                        <p className="mt-1 text-xs text-emerald-600">
                          {t('tasks.completedOn', 'Completed on')} {new Date(task.completedAt).toLocaleDateString("es-AR")}
                          {task.completedBy && ` ${t('common.by', 'by')} ${task.completedBy.name}`}
                        </p>
                      )}
                    </div>

                    {/* Cambiar o quitar: quien contrató directo si no hay nadie elegido; con alguien elegido (quien contrató o quien trabaja) se PIDE. Con un pedido en curso, no. */}
                    {puedeCambiar && pendienteDe(task.id).length === 0 && (
                      <div className="flex-shrink-0 flex items-center gap-1">
                        <button
                          onClick={() => startEdit(task)}
                          className="p-2 text-slate-400 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-900/20 rounded-lg transition-colors"
                          title={conAceptacion ? 'Pedir un cambio' : t('common.edit', 'Edit')}
                          aria-label={conAceptacion ? `Pedir un cambio en la tarea ${task.title}` : `Editar la tarea ${task.title}`}
                          data-testid="editar-tarea"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteTask(task.id)}
                          className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                          title={conAceptacion ? 'Pedir que se quite' : t('common.delete', 'Delete')}
                          aria-label={conAceptacion ? `Pedir que se quite la tarea ${task.title}` : `Quitar la tarea ${task.title}`}
                          data-testid="quitar-tarea"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>
                  {/* Un pedido de cambio que espera respuesta: quién lo pidió, qué, y los botones que le tocan a cada persona */}
                  {pendienteDe(task.id).map((c) => (
                    <PedidoDeCambio key={c.id} cambio={c} yoId={user?.id ? String(user.id) : undefined} ocupado={respondiendoA === c.id} onResponder={(acepta, motivo) => void responderPedido(c, acepta, motivo)} onRetirar={() => void retirarElPedido(c)} />
                  ))}
                </div>
              );
            })}
          </div>

          {/* Empty state */}
          {tasks.length === 0 && (
            <div className="text-center py-8">
              <CheckCircle2 className="h-12 w-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <p className="text-slate-500 dark:text-slate-400">
                {isOwner
                  ? puedeAgregar
                    ? t('tasks.emptyOwner', 'No tasks defined. Optionally, you can add tasks to organize the work.')
                    : t('tasks.emptyOwnerClosed', 'Este trabajo se contrató sin lista de tareas.')
                  : t('tasks.emptyWorker', 'No tasks defined for this job.')}
              </p>
            </div>
          )}

          {/* La cronología de cambios de las tareas (desplegable): la ven quien contrató y quien trabaja */}
          <HistorialDeCambios cambios={cambios} />

          {/* Add task form (owner only, not when confirmed). Quien trabaja lo ve solo para PEDIR un cambio en una tarea. */}
          {((isOwner && !clientConfirmed) || (!isOwner && isWorker && showAddForm)) && (
            <div className="mt-4">
              {showAddForm ? (
                <div className="rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-900/10 p-4" data-testid="formulario-de-tarea">
                  <h4 className="font-medium text-slate-900 dark:text-white mb-3">
                    {editingTask ? (conAceptacion ? 'Pedir un cambio en la tarea' : t('tasks.editTask', 'Edit task')) : t('tasks.newTask', 'New task')}
                  </h4>
                  {editingTask && conAceptacion && (
                    <p className="mb-3 text-xs text-slate-600 dark:text-slate-300" data-testid="aviso-del-pedido">
                      Le llega a {laOtraParte}. Hasta que lo acepte, la tarea queda como está.
                    </p>
                  )}
                  <input
                    type="text"
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder={t('tasks.titlePlaceholder', 'Task title')}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm focus:border-sky-500 focus:ring-1 focus:ring-sky-500 dark:text-white"
                    maxLength={200}
                  />
                  <textarea
                    value={taskDescription}
                    onChange={(e) => setTaskDescription(e.target.value)}
                    placeholder={t('tasks.descriptionPlaceholder', 'Description (optional)')}
                    rows={2}
                    className="mt-2 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm focus:border-sky-500 focus:ring-1 focus:ring-sky-500 dark:text-white resize-none"
                  />
                  {/* Due date field - only shown when singleDelivery is false */}
                  {!singleDelivery && (
                    <div className="mt-2">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        <Calendar className="inline h-3 w-3 mr-1" />
                        {t('tasks.estimatedDeliveryDate', 'Estimated delivery date (optional)')}
                      </label>
                      <input
                        type="datetime-local"
                        value={taskDueDate}
                        onChange={(e) => setTaskDueDate(e.target.value)}
                        max={jobEndDate ? valorDelCampoLocal(jobEndDate) : undefined}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm focus:border-sky-500 focus:ring-1 focus:ring-sky-500 dark:text-white"
                      />
                      <p className="mt-1 text-xs text-slate-400">
                        {t('tasks.dueDateHint', 'This date is just a guide. The final job delivery date remains the important one.')}
                      </p>
                    </div>
                  )}
                  {editingTask && conAceptacion && (
                    <input
                      type="text"
                      value={taskMotivo}
                      onChange={(e) => setTaskMotivo(e.target.value)}
                      placeholder="Motivo del cambio (opcional)"
                      aria-label="Motivo del cambio (opcional)"
                      maxLength={500}
                      className="mt-2 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm focus:border-sky-500 focus:ring-1 focus:ring-sky-500 dark:text-white"
                      data-testid="motivo-del-pedido"
                    />
                  )}
                  <div className="mt-3 flex items-center justify-end gap-2">
                    <button
                      onClick={resetForm}
                      className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                    >
                      {t('common.cancel', 'Cancel')}
                    </button>
                    <button
                      onClick={handleSaveTask}
                      disabled={saving || !taskTitle.trim()}
                      data-testid="guardar-tarea"
                      className="flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                      {editingTask ? (conAceptacion ? 'Pedir el cambio' : t('common.save', 'Save')) : t('common.add', 'Add')}
                    </button>
                  </div>
                </div>
              ) : puedeAgregar ? (
                <button
                  onClick={() => setShowAddForm(true)}
                  className="flex items-center justify-center gap-2 w-full rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-600 py-3 text-sm font-medium text-slate-500 dark:text-slate-400 hover:border-sky-500 hover:text-sky-600 dark:hover:border-sky-500 dark:hover:text-sky-400 transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  {t('tasks.addTask', 'Add task (optional)')}
                </button>
              ) : (
                // La lista quedó fija al contratar: se dice por qué (el motivo lo manda el servidor), en vez de esconder el botón sin explicación.
                <p data-testid="lista-de-tareas-cerrada" className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                  {motivoSinAgregar}
                </p>
              )}
            </div>
          )}

          {/* Info for workers */}
          {isWorker && tasks.length > 0 && (
            <p className="mt-4 text-xs text-center text-slate-400 dark:text-slate-500">
              {t('tasks.workerHint', 'Click on tasks to change their status. Maximum progress is 90% - the remaining 10% is completed when the contract finishes.')}
            </p>
          )}
        </div>
      )}
      {dialog}
    </div>
  );
}
