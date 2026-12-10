import express, { Response } from "express";
import { body, param, validationResult } from "express-validator";
import { JobTask } from "../models/sql/JobTask.model.js";
import { Job } from "../models/sql/Job.model.js";
import { Contract } from "../models/sql/Contract.model.js";
import { User } from "../models/sql/User.model.js";
import { protect } from "../middleware/auth.js";
import type { AuthRequest } from "../types/index.js";
import { socketService } from "../index.js";
import { Op } from 'sequelize';
import { elegidosDelTrabajo, situacionDeLaLista, situacionParaMarcar } from "../services/listaDeTareas.js";
import { motivoParaNoAgregarTareas, motivoParaNoMarcarTareas } from "../../shared/jobs/listaDeTareas.js";
import {
  ErrorDeCambio,
  anotarCambioDirecto,
  datosDeLaTarea,
  historialDelTrabajo,
  leerCambiosPedidos,
  pedirCambio,
  responderCambio,
  retirarPedido,
  retirarPedidosSinSentido,
  situacionDeLosCambios,
} from "../services/cambiosDeTareas.js";
import { camposQueCambian, type CambiosPedidos, type DatosDeLaTarea } from "../../shared/jobs/cambiosDeTareas.js";

const router = express.Router({ mergeParams: true }); // mergeParams to get :jobId from parent router

/**
 * Helper: Check if user is job owner (client)
 */
const isJobOwner = (job: Job, userId: string): boolean => {
  return job.clientId === userId;
};

/**
 * Helper: Check if user is a worker on this job
 */
const isJobWorker = async (job: Job, userId: string): Promise<boolean> => {
  // Check if user is the assigned doer
  if (job.doerId === userId) return true;

  // Check if user is in selectedWorkers array (for multi-worker jobs)
  if (job.selectedWorkers && Array.isArray(job.selectedWorkers)) {
    if (job.selectedWorkers.includes(userId)) return true;
  }

  // Check if user has an active contract for this job
  const contract = await Contract.findOne({
    where: {
      jobId: job.id,
      doerId: userId,
      status: { [Op.in]: ['active', 'in_progress', 'pending'] }
    }
  });

  return !!contract;
};

/**
 * Helper: Get all tasks for a job with unlock status
 */
const getTasksWithStatus = async (jobId: string): Promise<any[]> => {
  try {
    // Simple query without includes for reliability
    const tasks = await JobTask.findAll({
      where: { jobId },
      order: [['orderIndex', 'ASC']],
    });

    // Manually fetch user data if needed
    const tasksWithData = await Promise.all(tasks.map(async (task) => {
      const taskData = task.toJSON();
      taskData.isUnlocked = task.isUnlocked(tasks);

      // Fetch createdBy user if present
      if (task.createdById) {
        const createdByUser = await User.findByPk(task.createdById, {
          attributes: ['id', 'name', 'avatar']
        });
        taskData.createdBy = createdByUser?.toJSON() || null;
      }

      // Fetch completedBy user if present
      if (task.completedById) {
        const completedByUser = await User.findByPk(task.completedById, {
          attributes: ['id', 'name', 'avatar']
        });
        taskData.completedBy = completedByUser?.toJSON() || null;
      }

      return taskData;
    }));

    return tasksWithData;
  } catch (error: any) {
    console.error(`❌ Error getting tasks for job ${jobId}:`, error.message);
    return [];
  }
};

/**
 * Cómo se cambian las tareas de este trabajo AHORA (directo, con aceptación o cerrado) y la cronología de cambios. La pantalla muestra lo que el servidor contesta: no lo decide sola.
 * Regla en `shared/jobs/cambiosDeTareas.ts`.
 */
const situacionParaLaPantalla = async (job: Job) => {
  const situacion = await situacionDeLosCambios(job as any);
  // Un pedido que ya no tiene sentido (se canceló el contrato, el trabajo se cerró) se retira antes de mostrarlo como pendiente.
  await retirarPedidosSinSentido(job as any, situacion);
  return { modoDeCambio: situacion.modo, motivoSinCambios: situacion.motivo, cambios: await historialDelTrabajo(String(job.id)) };
};

/** Un error de la regla de cambios se contesta con su estado y su código; cualquier otro sigue su camino. */
const contestarSiEsDeCambios = (error: unknown, res: Response): boolean => {
  if (!(error instanceof ErrorDeCambio)) return false;
  res.status(error.estado).json({ success: false, code: error.code, message: error.message });
  return true;
};

// @route   GET /api/jobs/:jobId/tasks
// @desc    Get all tasks for a job
// @access  Private (job owner or worker)
router.get("/", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { jobId } = req.params;

    const job = await Job.findByPk(jobId);
    if (!job) {
      res.status(404).json({ success: false, message: "Trabajo no encontrado" });
      return;
    }

    // Check access: must be job owner or worker
    const isOwner = isJobOwner(job, req.user.id);
    const isWorker = await isJobWorker(job, req.user.id);

    if (!isOwner && !isWorker) {
      res.status(403).json({
        success: false,
        message: "No tienes permiso para ver las tareas de este trabajo"
      });
      return;
    }

    const tasks = await getTasksWithStatus(jobId);
    const progress = JobTask.getProgressPercentage(tasks);
    // La pantalla ofrece «Agregar tarea» solo si el servidor lo permite AHORA (con contrato la lista queda fija).
    const motivoParaNoAgregar = motivoParaNoAgregarTareas(await situacionDeLaLista(job));
    // Y solo se marca el avance desde que el trabajo empezó (hallazgo 24 del informe UX, pedido del dueño 2026-12-10).
    const motivoParaNoMarcar = motivoParaNoMarcarTareas(await situacionParaMarcar(job));

    res.json({
      success: true,
      tasks,
      progress,
      totalTasks: tasks.length,
      completedTasks: tasks.filter(t => t.status === 'completed').length,
      isOwner,
      isWorker,
      puedeAgregar: motivoParaNoAgregar === null,
      motivoParaNoAgregar,
      puedeMarcar: motivoParaNoMarcar === null,
      motivoParaNoMarcar,
      ...(await situacionParaLaPantalla(job)),
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor"
    });
  }
});

// @route   POST /api/jobs/:jobId/tasks
// @desc    Create a new task (job owner only)
// @access  Private (job owner only)
router.post(
  "/",
  protect,
  [
    body("title").trim().notEmpty().withMessage("El título es requerido").isLength({ max: 200 }),
    body("description").optional().trim(),
    body("dueDate").optional().isISO8601().withMessage("Fecha de entrega inválida"),
    body("orderIndex").optional().isInt({ min: 0 }),
    body("requiresPreviousCompletion").optional().isBoolean(),
  ],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ success: false, errors: errors.array() });
        return;
      }

      const { jobId } = req.params;
      const { title, description, dueDate, orderIndex, requiresPreviousCompletion = true } = req.body;

      const job = await Job.findByPk(jobId);
      if (!job) {
        res.status(404).json({ success: false, message: "Trabajo no encontrado" });
        return;
      }

      // Only job owner can create tasks
      if (!isJobOwner(job, req.user.id)) {
        res.status(403).json({
          success: false,
          message: "Solo el dueño del trabajo puede crear tareas"
        });
        return;
      }

      // Lo que no estaba en la lista antes del contrato no se puede agregar después (pedido del dueño, 2026-12-02).
      const motivoParaNoAgregar = motivoParaNoAgregarTareas(await situacionDeLaLista(job));
      if (motivoParaNoAgregar) {
        res.status(409).json({ success: false, code: 'LISTA_DE_TAREAS_CERRADA', message: motivoParaNoAgregar });
        return;
      }

      // Determine order index
      let finalOrderIndex = orderIndex;
      if (finalOrderIndex === undefined) {
        // Get the max orderIndex and add 1
        const maxTask = await JobTask.findOne({
          where: { jobId },
          order: [['orderIndex', 'DESC']]
        });
        finalOrderIndex = maxTask ? maxTask.orderIndex + 1 : 0;
      }

      // Create task
      const task = await JobTask.create({
        jobId,
        createdById: req.user.id,
        title,
        description,
        dueDate: dueDate || null, // Optional due date for the task
        orderIndex: finalOrderIndex,
        requiresPreviousCompletion,
        status: 'pending',
      });

      // Get updated tasks with status
      const tasks = await getTasksWithStatus(jobId);
      const progress = JobTask.getProgressPercentage(tasks);

      // Notify workers about new task via socket
      socketService.notifyJobUpdate(jobId, req.user.id, {
        action: 'task_created',
        task: task.toJSON(),
        tasks,
        progress,
      });

      res.status(201).json({
        success: true,
        message: "Tarea creada exitosamente",
        task: task.toJSON(),
        tasks,
        progress,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor"
      });
    }
  }
);

/** La lista de tareas y el estado de los cambios, para que la pantalla se ponga al día con lo que contesta el servidor. */
const listaParaLaPantalla = async (job: Job) => {
  const tasks = await getTasksWithStatus(String(job.id));
  return { tasks, progress: JobTask.getProgressPercentage(tasks), ...(await situacionParaLaPantalla(job)) };
};

/** Los pedidos de cambio los usan quien contrató y quien trabaja: se carga el trabajo y se comprueba que la persona sea parte. */
const cargarTrabajoDeUnaParte = async (req: AuthRequest, res: Response): Promise<Job | null> => {
  const job = await Job.findByPk(req.params.jobId);
  if (!job) {
    res.status(404).json({ success: false, message: "Trabajo no encontrado" });
    return null;
  }
  // Es parte quien contrató o quien está elegido (la lista que usa toda la regla de cambios), no solo quien tiene un contrato en ciertos estados.
  if (!isJobOwner(job, req.user.id) && !(await elegidosDelTrabajo(job)).includes(String(req.user.id))) {
    res.status(403).json({ success: false, message: "No tenés permiso sobre las tareas de este trabajo" });
    return null;
  }
  return job;
};

// @route   POST /api/jobs/:jobId/tasks/:taskId/cambios
// @desc    Pedir que se cambie o se quite una tarea de un trabajo con alguien elegido (pedido del dueño, 2026-12-03). La otra parte lo acepta o lo rechaza.
// @access  Private (quien contrató o quien trabaja)
router.post(
  "/:taskId/cambios",
  protect,
  [param("taskId").isUUID(), body("tipo").isIn(["editar", "quitar"]).withMessage("Elegí si querés cambiar o quitar la tarea"), body("motivo").optional({ nullable: true }).isString()],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ success: false, code: "DATOS_INVALIDOS", message: String(errors.array()[0]?.msg || "Datos inválidos"), errors: errors.array() });
        return;
      }
      const job = await cargarTrabajoDeUnaParte(req, res);
      if (!job) return;
      const tipo = req.body.tipo === "quitar" ? "delete" : "edit";
      const cambio = await pedirCambio({
        job: job as any,
        taskId: req.params.taskId,
        quienId: String(req.user.id),
        tipo,
        despues: tipo === "edit" ? leerCambiosPedidos(req.body) : undefined,
        motivo: req.body.motivo,
      });
      res.status(201).json({ success: true, message: "Pedido enviado: la tarea queda como está hasta que lo respondan.", cambio, ...(await listaParaLaPantalla(job)) });
    } catch (error: any) {
      if (contestarSiEsDeCambios(error, res)) return;
      res.status(500).json({ success: false, message: error.message || "Error del servidor" });
    }
  }
);

// @route   POST /api/jobs/:jobId/tasks/cambios/:cambioId/responder
// @desc    La otra parte acepta o rechaza el pedido. Cuando aceptaron todas las que tenían que hacerlo, el cambio se aplica.
// @access  Private (a quien le toca responder)
router.post(
  "/cambios/:cambioId/responder",
  protect,
  [param("cambioId").isUUID(), body("acepta").isBoolean().withMessage("Tenés que aceptar o rechazar"), body("motivo").optional({ nullable: true }).isString()],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ success: false, code: "DATOS_INVALIDOS", message: String(errors.array()[0]?.msg || "Datos inválidos"), errors: errors.array() });
        return;
      }
      const job = await cargarTrabajoDeUnaParte(req, res);
      if (!job) return;
      const { resultado, cambio } = await responderCambio({ job: job as any, cambioId: req.params.cambioId, quienId: String(req.user.id), acepta: req.body.acepta === true || req.body.acepta === "true", motivo: req.body.motivo });
      const mensaje =
        resultado === "aplicado" ? "Aceptado: el cambio ya está aplicado." : resultado === "rechazado" ? "Rechazado: la tarea queda como estaba." : resultado === "registrado" ? "Aceptado. Falta la respuesta de las demás personas." : resultado === "vencido" ? "Ese pedido venció: el contrato terminó antes de que lo respondieran. La tarea queda como estaba." : "Ese pedido ya no se puede aplicar: la tarea queda como estaba.";
      res.json({ success: true, resultado, message: mensaje, cambio, ...(await listaParaLaPantalla(job)) });
    } catch (error: any) {
      if (contestarSiEsDeCambios(error, res)) return;
      res.status(500).json({ success: false, message: error.message || "Error del servidor" });
    }
  }
);

// @route   DELETE /api/jobs/:jobId/tasks/cambios/:cambioId
// @desc    Quien hizo el pedido lo retira mientras nadie lo resolvió.
// @access  Private (quien lo pidió)
router.delete(
  "/cambios/:cambioId",
  protect,
  [param("cambioId").isUUID()],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const job = await cargarTrabajoDeUnaParte(req, res);
      if (!job) return;
      const cambio = await retirarPedido({ job: job as any, cambioId: req.params.cambioId, quienId: String(req.user.id) });
      res.json({ success: true, message: "Retiraste el pedido.", cambio, ...(await listaParaLaPantalla(job)) });
    } catch (error: any) {
      if (contestarSiEsDeCambios(error, res)) return;
      res.status(500).json({ success: false, message: error.message || "Error del servidor" });
    }
  }
);

// @route   PUT /api/jobs/:jobId/tasks/:taskId
// @desc    Update a task (owner can edit all, worker can change status)
// @access  Private
router.put(
  "/:taskId",
  protect,
  [
    param("taskId").isUUID(),
    body("title").optional().trim().isLength({ min: 1, max: 200 }),
    body("description").optional().trim(),
    body("dueDate").optional().isISO8601().withMessage("Fecha de entrega inválida"),
    body("status").optional().isIn(['pending', 'in_progress', 'completed']),
    body("orderIndex").optional().isInt({ min: 0 }),
    body("requiresPreviousCompletion").optional().isBoolean(),
  ],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ success: false, errors: errors.array() });
        return;
      }

      const { jobId, taskId } = req.params;
      const { title, description, dueDate, status, orderIndex, requiresPreviousCompletion } = req.body;

      const job = await Job.findByPk(jobId);
      if (!job) {
        res.status(404).json({ success: false, message: "Trabajo no encontrado" });
        return;
      }

      const task = await JobTask.findOne({
        where: { id: taskId, jobId }
      });

      if (!task) {
        res.status(404).json({ success: false, message: "Tarea no encontrada" });
        return;
      }

      const isOwner = isJobOwner(job, req.user.id);
      const isWorker = await isJobWorker(job, req.user.id);

      if (!isOwner && !isWorker) {
        res.status(403).json({
          success: false,
          message: "No tienes permiso para actualizar esta tarea"
        });
        return;
      }

      // Marcar el avance (empecé, terminé) solo desde que el trabajo empezó, para quien contrató y para quien trabaja (hallazgo 24, pedido del dueño 2026-12-10).
      // Pedir el mismo estado en el que ya está no cambia nada y se contesta como siempre.
      if (status !== undefined && status !== task.status) {
        const motivoParaNoMarcar = motivoParaNoMarcarTareas(await situacionParaMarcar(job));
        if (motivoParaNoMarcar) {
          res.status(409).json({ success: false, code: 'TAREAS_SIN_EMPEZAR', message: motivoParaNoMarcar });
          return;
        }
      }

      // Get all tasks to check unlock status
      const allTasks = await JobTask.findAll({
        where: { jobId },
        order: [['orderIndex', 'ASC']]
      });

      // Workers can only change status if task is unlocked
      if (!isOwner && isWorker) {
        // Workers can only update status
        if (title || description || dueDate || orderIndex !== undefined || requiresPreviousCompletion !== undefined) {
          res.status(403).json({
            success: false,
            message: "Solo puedes cambiar el estado de las tareas"
          });
          return;
        }

        // La lista de tareas es una sola por trabajo y la comparten todos los trabajadores: si otro ya la pasó a ese estado, pedirlo de nuevo no es un error (antes decía
        // «No puedes cambiar de "in_progress" a "in_progress"» a quien tenía la pantalla sin actualizar). Se responde que está hecho y la pantalla se pone al día.
        if (status && task.status === status) {
          const tareas = await getTasksWithStatus(jobId);
          res.json({ success: true, message: "La tarea ya estaba en ese estado.", task: task.toJSON(), tasks: tareas, progress: JobTask.getProgressPercentage(tareas), sinCambios: true });
          return;
        }

        if (status) {
          // Check if task is unlocked
          if (!task.isUnlocked(allTasks)) {
            res.status(400).json({
              success: false,
              message: "Esta tarea está bloqueada. Debes completar las tareas anteriores primero."
            });
            return;
          }

          // Validate status transition
          const validTransitions: { [key: string]: string[] } = {
            'pending': ['in_progress'],
            'in_progress': ['completed', 'pending'],
            'completed': ['in_progress'], // Allow reverting
          };

          if (!validTransitions[task.status]?.includes(status)) {
            res.status(400).json({
              success: false,
              message: `No puedes cambiar de "${task.status}" a "${status}"`
            });
            return;
          }
        }
      }

      // Cambiar el CONTENIDO de una tarea (no su estado): con alguien elegido se PIDE y lo acepta la otra parte; con el trabajo cancelado o terminado no se toca; sin nadie elegido
      // se hace directo y queda anotado (pedido del dueño, 2026-12-03). Cambiar el estado (pendiente → hecha) sigue como siempre.
      let datosAntesDelCambioDirecto: DatosDeLaTarea | null = null;
      if (isOwner && [title, description, dueDate, orderIndex, requiresPreviousCompletion].some((v) => v !== undefined)) {
        const situacion = await situacionDeLosCambios(job);
        if (situacion.modo === 'cerrado') {
          res.status(409).json({ success: false, code: 'TRABAJO_CERRADO', message: situacion.motivo });
          return;
        }
        if (situacion.modo === 'con_aceptacion') {
          res.status(409).json({ success: false, code: 'CAMBIO_CON_ACEPTACION', message: 'Con alguien elegido, un cambio en una tarea se pide y lo tiene que aceptar la otra parte.' });
          return;
        }
        datosAntesDelCambioDirecto = datosDeLaTarea(task);
      }

      // Build update object
      const updateData: any = {};

      // Owner can update everything
      if (isOwner) {
        if (title !== undefined) updateData.title = title;
        if (description !== undefined) updateData.description = description;
        if (dueDate !== undefined) updateData.dueDate = dueDate || null;
        if (orderIndex !== undefined) updateData.orderIndex = orderIndex;
        if (requiresPreviousCompletion !== undefined) updateData.requiresPreviousCompletion = requiresPreviousCompletion;
      }

      // Both owner and worker can update status
      if (status !== undefined) {
        updateData.status = status;

        if (status === 'in_progress' && task.status === 'pending') {
          updateData.startedAt = new Date();
        }

        if (status === 'completed') {
          updateData.completedAt = new Date();
          updateData.completedById = req.user.id;
        } else if (task.status === 'completed' && status !== 'completed') {
          // Reverting from completed
          updateData.completedAt = null;
          updateData.completedById = null;
        }
      }

      await JobTask.sequelize!.transaction(async (t) => {
        await task.update(updateData, { transaction: t });
        if (datosAntesDelCambioDirecto) {
          // Qué cambió de verdad (lo que se guardó, no lo que se mandó): queda en la cronología.
          const despues = datosDeLaTarea(task);
          const hechos: CambiosPedidos = {};
          for (const c of camposQueCambian(datosAntesDelCambioDirecto, despues)) (hechos as any)[c.campo] = despues[c.campo];
          if (Object.keys(hechos).length > 0) await anotarCambioDirecto({ job: job as any, taskId, tipo: 'edit', quienId: req.user.id, antes: datosAntesDelCambioDirecto, despues: hechos, transaction: t });
        }
      });

      // Get updated tasks with status
      const tasks = await getTasksWithStatus(jobId);
      const progress = JobTask.getProgressPercentage(tasks);

      // Notify about task update via socket
      socketService.notifyJobUpdate(jobId, req.user.id, {
        action: 'task_updated',
        task: task.toJSON(),
        tasks,
        progress,
        updatedBy: req.user.id,
      });

      res.json({
        success: true,
        message: "Tarea actualizada exitosamente",
        task: task.toJSON(),
        tasks,
        progress,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor"
      });
    }
  }
);

// @route   DELETE /api/jobs/:jobId/tasks/:taskId
// @desc    Delete a task (job owner only)
// @access  Private (job owner only)
router.delete(
  "/:taskId",
  protect,
  [param("taskId").isUUID()],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { jobId, taskId } = req.params;

      const job = await Job.findByPk(jobId);
      if (!job) {
        res.status(404).json({ success: false, message: "Trabajo no encontrado" });
        return;
      }

      // Only job owner can delete tasks
      if (!isJobOwner(job, req.user.id)) {
        res.status(403).json({
          success: false,
          message: "Solo el dueño del trabajo puede eliminar tareas"
        });
        return;
      }

      const task = await JobTask.findOne({
        where: { id: taskId, jobId }
      });

      if (!task) {
        res.status(404).json({ success: false, message: "Tarea no encontrada" });
        return;
      }

      // Con alguien elegido una tarea no se borra sola: se PIDE y lo aceptan quienes trabajan. Cancelado o terminado, no se toca (pedido del dueño, 2026-12-03).
      const situacion = await situacionDeLosCambios(job);
      if (situacion.modo === 'cerrado') {
        res.status(409).json({ success: false, code: 'TRABAJO_CERRADO', message: situacion.motivo });
        return;
      }
      if (situacion.modo === 'con_aceptacion') {
        res.status(409).json({ success: false, code: 'CAMBIO_CON_ACEPTACION', message: 'Con alguien elegido, quitar una tarea se pide y lo tiene que aceptar la otra parte.' });
        return;
      }

      const deletedOrderIndex = task.orderIndex;
      const antes = datosDeLaTarea(task);
      // Todo o nada: la tarea desaparece y queda anotado cómo era.
      await JobTask.sequelize!.transaction(async (t) => {
        await anotarCambioDirecto({ job: job as any, taskId, tipo: 'delete', quienId: req.user.id, antes, transaction: t });
        await task.destroy({ transaction: t });

        // Reorder remaining tasks to fill the gap
        await JobTask.update(
          { orderIndex: JobTask.sequelize!.literal('order_index - 1') },
          {
            where: {
              jobId,
              orderIndex: { [Op.gt]: deletedOrderIndex }
            },
            transaction: t,
          }
        );
      });

      // Get updated tasks with status
      const tasks = await getTasksWithStatus(jobId);
      const progress = JobTask.getProgressPercentage(tasks);

      // Notify about task deletion via socket
      socketService.notifyJobUpdate(jobId, req.user.id, {
        action: 'task_deleted',
        taskId,
        tasks,
        progress,
      });

      res.json({
        success: true,
        message: "Tarea eliminada exitosamente",
        tasks,
        progress,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor"
      });
    }
  }
);

// @route   POST /api/jobs/:jobId/tasks/:taskId/evidence
// @desc    Upload evidence photos for a task (worker only)
// @access  Private (worker only)
router.post(
  "/:taskId/evidence",
  protect,
  [
    param("taskId").isUUID(),
    body("photos").isArray({ min: 1 }).withMessage("Debes subir al menos una foto"),
    body("photos.*").isString().withMessage("Cada foto debe ser una URL válida"),
  ],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ success: false, errors: errors.array() });
        return;
      }

      const { jobId, taskId } = req.params;
      const { photos } = req.body;

      const job = await Job.findByPk(jobId);
      if (!job) {
        res.status(404).json({ success: false, message: "Trabajo no encontrado" });
        return;
      }

      // Only workers can upload evidence
      const isWorker = await isJobWorker(job, req.user.id);
      if (!isWorker) {
        res.status(403).json({
          success: false,
          message: "Solo los trabajadores pueden subir evidencia"
        });
        return;
      }

      const task = await JobTask.findOne({
        where: { id: taskId, jobId }
      });

      if (!task) {
        res.status(404).json({ success: false, message: "Tarea no encontrada" });
        return;
      }

      // La evidencia es parte del avance: también espera a que el trabajo empiece.
      const motivoParaNoMarcar = motivoParaNoMarcarTareas(await situacionParaMarcar(job));
      if (motivoParaNoMarcar) {
        res.status(409).json({ success: false, code: 'TAREAS_SIN_EMPEZAR', message: motivoParaNoMarcar });
        return;
      }

      // Add photos to existing evidence
      const existingPhotos = task.evidencePhotos || [];
      const newPhotos = [...existingPhotos, ...photos];

      await task.update({
        evidencePhotos: newPhotos,
        evidenceUploadedAt: new Date(),
        evidenceUploadedBy: req.user.id,
      });

      // Get updated tasks with status
      const tasks = await getTasksWithStatus(jobId);

      // Notify job owner about evidence upload
      socketService.notifyJobUpdate(jobId, job.clientId, {
        action: 'task_evidence_uploaded',
        task: task.toJSON(),
        tasks,
        uploadedBy: req.user.id,
      });

      res.json({
        success: true,
        message: "Evidencia subida exitosamente",
        task: task.toJSON(),
        tasks,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor"
      });
    }
  }
);

// @route   GET /api/jobs/:jobId/tasks/evidence-required
// @desc    Check if evidence is required (for prompting worker at job start)
// @access  Private (worker only)
router.get(
  "/evidence-required",
  protect,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { jobId } = req.params;

      const job = await Job.findByPk(jobId);
      if (!job) {
        res.status(404).json({ success: false, message: "Trabajo no encontrado" });
        return;
      }

      // Only workers can check this
      const isWorker = await isJobWorker(job, req.user.id);
      if (!isWorker) {
        res.status(403).json({
          success: false,
          message: "Solo los trabajadores pueden ver esto"
        });
        return;
      }

      // Get tasks that don't have evidence yet
      const tasksWithoutEvidence = await JobTask.findAll({
        where: {
          jobId,
          [Op.or]: [
            { evidencePhotos: { [Op.eq]: [] } },
            { evidencePhotos: { [Op.is]: null } }
          ]
        },
        order: [['orderIndex', 'ASC']],
      });

      res.json({
        success: true,
        evidenceRequired: tasksWithoutEvidence.length > 0,
        tasksWithoutEvidence: tasksWithoutEvidence.map(t => ({
          id: t.id,
          title: t.title,
          description: t.description,
          orderIndex: t.orderIndex,
        })),
        totalTasksWithoutEvidence: tasksWithoutEvidence.length,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor"
      });
    }
  }
);

// @route   PUT /api/jobs/:jobId/tasks/reorder
// @desc    Reorder tasks (job owner only)
// @access  Private (job owner only)
router.put(
  "/reorder",
  protect,
  [
    body("taskIds").isArray().withMessage("taskIds debe ser un array"),
    body("taskIds.*").isUUID().withMessage("Cada taskId debe ser un UUID válido"),
  ],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ success: false, errors: errors.array() });
        return;
      }

      const { jobId } = req.params;
      const { taskIds } = req.body;

      const job = await Job.findByPk(jobId);
      if (!job) {
        res.status(404).json({ success: false, message: "Trabajo no encontrado" });
        return;
      }

      // Only job owner can reorder tasks
      if (!isJobOwner(job, req.user.id)) {
        res.status(403).json({
          success: false,
          message: "Solo el dueño del trabajo puede reordenar tareas"
        });
        return;
      }

      // Verify all taskIds belong to this job
      const existingTasks = await JobTask.findAll({
        where: { jobId },
        attributes: ['id']
      });
      const existingIds = existingTasks.map(t => t.id);

      const invalidIds = taskIds.filter((id: string) => !existingIds.includes(id));
      if (invalidIds.length > 0) {
        res.status(400).json({
          success: false,
          message: "Algunos IDs de tareas no pertenecen a este trabajo"
        });
        return;
      }

      // Update order indices
      for (let i = 0; i < taskIds.length; i++) {
        await JobTask.update(
          { orderIndex: i },
          { where: { id: taskIds[i], jobId } }
        );
      }

      // Get updated tasks with status
      const tasks = await getTasksWithStatus(jobId);
      const progress = JobTask.getProgressPercentage(tasks);

      // Notify about reorder via socket
      socketService.notifyJobUpdate(jobId, req.user.id, {
        action: 'tasks_reordered',
        tasks,
        progress,
      });

      res.json({
        success: true,
        message: "Tareas reordenadas exitosamente",
        tasks,
        progress,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor"
      });
    }
  }
);

export default router;
