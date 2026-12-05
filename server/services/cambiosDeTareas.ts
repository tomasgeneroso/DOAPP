import { Op, type Transaction } from 'sequelize';
import { sequelize } from '../config/database.js';
import { JobTask } from '../models/sql/JobTask.model.js';
import { JobTaskChange, type RespuestaGuardada } from '../models/sql/JobTaskChange.model.js';
import { User } from '../models/sql/User.model.js';
import { conSistema } from '../db/contextoRls.js';
import { avisarPorTodosLados } from './avisarPorTodosLados.js';
import { elContratoTermino, elegidosDelTrabajo } from './listaDeTareas.js';
import { ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR } from '../../shared/jobs/revisarAntesDeAceptar.js';
import {
  LARGO_MAXIMO_DE_LA_DESCRIPCION,
  LARGO_MAXIMO_DEL_MOTIVO,
  LARGO_MAXIMO_DEL_TITULO,
  camposQueCambian,
  modoDeCambioDeTareas,
  quienesDebenResponder,
  type CambioDeTarea,
  type CambiosPedidos,
  type DatosDeLaTarea,
  type ModoDeCambio,
  type RolEnElCambio,
  type TipoDeCambio,
} from '../../shared/jobs/cambiosDeTareas.js';

/**
 * Cambiar o quitar una tarea con alguien elegido (pedido del dueño, 2026-12-03): se PIDE y lo acepta la otra parte; sin nadie elegido se hace directo. Todo deja una fila en
 * `job_task_changes` (la cronología). La regla de estados × acciones está en `shared/jobs/cambiosDeTareas.ts`.
 */
export class ErrorDeCambio extends Error {
  constructor(
    readonly estado: number,
    readonly code: string,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

export interface TrabajoParaCambios {
  id: string;
  clientId: string;
  status: string;
  title?: string;
  selectedWorkers?: unknown;
  endDate?: unknown;
  endDateFlexible?: unknown;
}

const texto = (v: unknown): string => (v === null || v === undefined ? '' : String(v)).trim();

export const datosDeLaTarea = (t: { title?: unknown; description?: unknown; dueDate?: unknown }): DatosDeLaTarea => ({
  title: String(t.title ?? ''),
  description: t.description ? String(t.description) : null,
  dueDate: t.dueDate ? new Date(t.dueDate as string).toISOString() : null,
});

/** Qué se puede hacer con las tareas de este trabajo AHORA, quiénes son las personas elegidas y si el contrato ya llegó a su fin (de ahí vencen los pedidos sin responder). */
export async function situacionDeLosCambios(job: TrabajoParaCambios): Promise<{ modo: ModoDeCambio; motivo: string | null; elegidos: string[]; contratoTerminado: boolean }> {
  const elegidos = await elegidosDelTrabajo(job);
  const contratoTerminado = await elContratoTermino(job as any, elegidos);
  return { ...modoDeCambioDeTareas({ estadoDelTrabajo: String(job.status), elegidos: elegidos.length, contratoTerminado }), elegidos, contratoTerminado };
}

/** Lo que llega en un pedido de edición: solo título, descripción y día; con sus límites. Lo que no viene no se toca. */
export function leerCambiosPedidos(cuerpo: Record<string, unknown>): CambiosPedidos {
  const salida: CambiosPedidos = {};
  if (cuerpo.title !== undefined) {
    const titulo = texto(cuerpo.title);
    if (!titulo) throw new ErrorDeCambio(400, 'DATOS_INVALIDOS', 'El título de la tarea no puede quedar vacío.');
    if (titulo.length > LARGO_MAXIMO_DEL_TITULO) throw new ErrorDeCambio(400, 'DATOS_INVALIDOS', `El título puede tener hasta ${LARGO_MAXIMO_DEL_TITULO} letras.`);
    salida.title = titulo;
  }
  if (cuerpo.description !== undefined) {
    const descripcion = texto(cuerpo.description);
    if (descripcion.length > LARGO_MAXIMO_DE_LA_DESCRIPCION) throw new ErrorDeCambio(400, 'DATOS_INVALIDOS', `La descripción puede tener hasta ${LARGO_MAXIMO_DE_LA_DESCRIPCION} letras.`);
    salida.description = descripcion || null;
  }
  if (cuerpo.dueDate !== undefined) {
    if (cuerpo.dueDate === null || texto(cuerpo.dueDate) === '') salida.dueDate = null;
    else {
      const fecha = new Date(String(cuerpo.dueDate));
      if (Number.isNaN(fecha.getTime())) throw new ErrorDeCambio(400, 'DATOS_INVALIDOS', 'El día de entrega no es una fecha válida.');
      salida.dueDate = fecha.toISOString();
    }
  }
  return salida;
}

/** Lo que se aplica a la fila de la tarea cuando se acepta una edición. */
const camposAAplicar = (d: CambiosPedidos) => ({
  ...(d.title !== undefined ? { title: d.title } : {}),
  ...(d.description !== undefined ? { description: d.description } : {}),
  ...(d.dueDate !== undefined ? { dueDate: d.dueDate ? new Date(d.dueDate) : null } : {}),
});

/**
 * Un pedido pendiente que ya no tiene sentido (el trabajo se canceló o terminó, o ya no queda nadie elegido a quien pedirle) se retira solo: si no, quedaría colgado para siempre y
 * trabaría pedidos nuevos de esa tarea. Queda en la cronología como «Retirado»; si lo que pasó es que terminó el contrato sin que respondieran, como «Venció» (pedido del dueño, 2026-12-03) y
 * se le avisa a quien lo pidió. Se llama al mirar la lista, antes de pedir un cambio y desde el barrido del ciclo del contrato.
 */
export async function retirarPedidosSinSentido(job: TrabajoParaCambios, situacion?: { modo: ModoDeCambio; elegidos: string[]; contratoTerminado?: boolean }): Promise<void> {
  const s = situacion ?? (await situacionDeLosCambios(job));
  const pendientes: any[] = await conSistema(() => JobTaskChange.findAll({ where: { jobId: job.id, status: 'pending' } as any }));
  for (const c of pendientes) {
    const deben = c.requestedByRole === 'client' ? (c.mustAnswer as string[]).filter((id) => s.elegidos.includes(String(id))) : (c.mustAnswer as string[]);
    if (s.modo === 'con_aceptacion' && deben.length > 0 && !s.contratoTerminado) continue;
    const venció = !!s.contratoTerminado;
    // UPDATE condicional: si otra respuesta lo resolvió en el medio, no se pisa.
    const [cuantos] = await conSistema(() => JobTaskChange.update({ status: venció ? 'expired' : 'cancelled', resolvedAt: new Date() } as any, { where: { id: c.id, status: 'pending' } as any }));
    if (venció && cuantos > 0) {
      await avisar(String(c.requestedBy), 'Venció un pedido de cambio de una tarea', `El pedido de ${c.kind === 'delete' ? 'quitar' : 'cambiar'} la tarea «${c.previousData?.title ?? ''}» del trabajo ${tituloDelTrabajo(job)} venció: el contrato terminó antes de que lo respondieran. La tarea quedó como estaba.`, job, String(c.id));
    }
  }
}

/** Los cambios de un trabajo en orden cronológico, con los nombres ya resueltos (para quien contrató, quien trabaja y el equipo). */
export async function historialDelTrabajo(jobId: string): Promise<CambioDeTarea[]> {
  const filas: any[] = await conSistema(() => JobTaskChange.findAll({ where: { jobId }, order: [['createdAt', 'ASC']], limit: 500 }));
  return presentarCambios(filas);
}

export async function presentarCambios(filas: any[]): Promise<CambioDeTarea[]> {
  const ids = new Set<string>();
  for (const f of filas) {
    ids.add(String(f.requestedBy));
    for (const id of f.mustAnswer ?? []) ids.add(String(id));
    for (const r of f.responses ?? []) ids.add(String(r.userId));
  }
  const personas: any[] = ids.size > 0 ? await conSistema(() => User.findAll({ where: { id: { [Op.in]: [...ids] } } as any, attributes: ['id', 'name'] })) : [];
  const nombre = (id: unknown): string => String(personas.find((p) => String(p.id) === String(id))?.name || 'Una persona que ya no está');
  return filas.map((f) => ({
    id: String(f.id),
    tareaId: String(f.taskId),
    tipo: f.kind as TipoDeCambio,
    estado: f.status,
    quien: { id: String(f.requestedBy), nombre: nombre(f.requestedBy), rol: f.requestedByRole as RolEnElCambio },
    el: new Date(f.createdAt).toISOString(),
    antes: f.previousData,
    despues: f.proposedData ?? null,
    motivo: f.reason ?? null,
    deben: (f.mustAnswer ?? []).map((id: string) => ({ id: String(id), nombre: nombre(id) })),
    respuestas: (f.responses ?? []).map((r: RespuestaGuardada) => ({ id: String(r.userId), nombre: nombre(r.userId), acepta: !!r.acepta, el: r.el, motivo: r.motivo ?? null })),
    resueltoEl: f.resolvedAt ? new Date(f.resolvedAt).toISOString() : null,
  }));
}

/** Sin nadie elegido la tarea se cambia o se quita directo: igual queda anotado (quién, cuándo y cómo era). */
export async function anotarCambioDirecto(p: { job: TrabajoParaCambios; taskId: string; tipo: TipoDeCambio; quienId: string; antes: DatosDeLaTarea; despues?: CambiosPedidos | null; transaction?: Transaction }): Promise<void> {
  const despues = p.tipo === 'edit' && p.despues ? p.despues : null;
  await JobTaskChange.create(
    {
      jobId: p.job.id,
      taskId: p.taskId,
      kind: p.tipo,
      status: 'direct',
      requestedBy: p.quienId,
      requestedByRole: 'client',
      previousData: p.antes,
      proposedData: despues,
      mustAnswer: [],
      responses: [],
      resolvedAt: new Date(),
    } as any,
    { transaction: p.transaction },
  );
}

const avisar = async (userId: string, titulo: string, mensaje: string, job: TrabajoParaCambios, cambioId: string, tipo: 'info' | 'success' | 'warning' = 'info') => {
  try {
    await avisarPorTodosLados({ userId, titulo, mensaje, ruta: `/jobs/${job.id}`, tipo, categoria: 'jobs', relatedModel: 'JobTaskChange', relatedId: cambioId });
  } catch {
    /* el aviso no frena el cambio: la cronología y la pantalla ya lo muestran */
  }
};

const nombreDe = async (id: string): Promise<string> => String(((await conSistema(() => User.findByPk(id, { attributes: ['name'] }))) as any)?.name || 'Alguien');
const tituloDelTrabajo = (job: TrabajoParaCambios): string => `«${texto(job.title) || 'el trabajo'}»`;

/** Alguien pide cambiar o quitar una tarea de un trabajo con personas elegidas. Quien contrató pide a quienes trabajan; quien trabaja pide a quien contrató. */
export async function pedirCambio(p: { job: TrabajoParaCambios; taskId: string; quienId: string; tipo: TipoDeCambio; despues?: CambiosPedidos; motivo?: string | null }): Promise<CambioDeTarea> {
  const situacion = await situacionDeLosCambios(p.job);
  await retirarPedidosSinSentido(p.job, situacion);
  if (situacion.modo === 'cerrado') throw new ErrorDeCambio(409, 'TRABAJO_CERRADO', situacion.motivo as string);
  if (situacion.modo === 'directo') throw new ErrorDeCambio(409, 'NO_HACE_FALTA_PEDIRLO', 'Todavía no hay nadie elegido: la tarea se cambia directamente, sin pedir permiso.');
  const proponente: RolEnElCambio | null = String(p.quienId) === String(p.job.clientId) ? 'client' : situacion.elegidos.includes(String(p.quienId)) ? 'worker' : null;
  if (!proponente) throw new ErrorDeCambio(403, 'SIN_PERMISO', 'Solo quien contrató o quien trabaja en este trabajo puede pedir un cambio en sus tareas.');

  const tarea: any = await JobTask.findOne({ where: { id: p.taskId, jobId: p.job.id } });
  if (!tarea) throw new ErrorDeCambio(404, 'TAREA_NO_ENCONTRADA', 'Esa tarea ya no existe.');
  const antes = datosDeLaTarea(tarea);
  const motivo = texto(p.motivo).slice(0, LARGO_MAXIMO_DEL_MOTIVO) || null;

  let despues: CambiosPedidos | null = null;
  if (p.tipo === 'edit') {
    const pedidos = p.despues ?? {};
    const cambian = camposQueCambian(antes, pedidos);
    if (cambian.length === 0) throw new ErrorDeCambio(400, 'SIN_CAMBIOS', 'Eso ya es lo que dice la tarea: no hay nada que cambiar.');
    despues = Object.fromEntries(cambian.map((c) => [c.campo, pedidos[c.campo]])) as CambiosPedidos;
  }

  const deben = quienesDebenResponder({ proponente, elegidos: situacion.elegidos, duenoId: String(p.job.clientId) });
  const creado: any = await sequelize.transaction(async (t) => {
    await sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:clave))', { replacements: { clave: `cambio-de-tarea:${tarea.id}` }, transaction: t });
    const yaHay = await JobTaskChange.findOne({ where: { taskId: tarea.id, status: 'pending' } as any, transaction: t });
    if (yaHay) throw new ErrorDeCambio(409, 'YA_HAY_UN_PEDIDO', 'Esa tarea ya tiene un pedido de cambio esperando respuesta.');
    return JobTaskChange.create(
      { jobId: p.job.id, taskId: tarea.id, kind: p.tipo, status: 'pending', requestedBy: p.quienId, requestedByRole: proponente, previousData: antes, proposedData: despues, reason: motivo, mustAnswer: deben, responses: [] } as any,
      { transaction: t },
    );
  });

  const quien = await nombreDe(String(p.quienId));
  const queSePide = p.tipo === 'delete' ? 'quitar' : 'cambiar';
  for (const id of deben) {
    await avisar(id, 'Te piden un cambio en una tarea', `${quien} pidió ${queSePide} la tarea «${antes.title}» del trabajo ${tituloDelTrabajo(p.job)}. Entrá para aceptarlo o rechazarlo: hasta que respondas, la tarea queda como está.${proponente === 'client' ? ` ${ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR}` : ''}`, p.job, String(creado.id), 'warning');
  }
  return (await presentarCambios([creado]))[0];
}

export type ResultadoDeResponder = 'aplicado' | 'rechazado' | 'registrado' | 'cancelado' | 'vencido';

/** Quien tiene que responder acepta o rechaza. Cuando aceptaron todos los que tenían que hacerlo, el cambio se aplica, en la misma transacción. */
export async function responderCambio(p: { job: TrabajoParaCambios; cambioId: string; quienId: string; acepta: boolean; motivo?: string | null }): Promise<{ resultado: ResultadoDeResponder; cambio: CambioDeTarea }> {
  const situacion = await situacionDeLosCambios(p.job);
  const quienId = String(p.quienId);
  const { resultado, fila } = await sequelize.transaction(async (t) => {
    const c: any = await JobTaskChange.findOne({ where: { id: p.cambioId, jobId: p.job.id } as any, transaction: t, lock: t.LOCK.UPDATE });
    if (!c) throw new ErrorDeCambio(404, 'PEDIDO_NO_ENCONTRADO', 'No encontramos ese pedido de cambio.');
    if (c.status !== 'pending') throw new ErrorDeCambio(409, 'PEDIDO_YA_RESUELTO', 'Ese pedido ya se resolvió.');
    if (!(c.mustAnswer as string[]).map(String).includes(quienId)) throw new ErrorDeCambio(403, 'NO_TE_TOCA_RESPONDER', 'Este pedido lo tiene que responder la otra parte.');
    if ((c.responses as RespuestaGuardada[]).some((r) => String(r.userId) === quienId)) throw new ErrorDeCambio(409, 'YA_RESPONDISTE', 'Ya respondiste este pedido.');

    const ahora = new Date();
    // Terminó el contrato sin que respondieran: el pedido venció (no se puede aceptar a destiempo).
    if (situacion.contratoTerminado) {
      c.status = 'expired';
      c.resolvedAt = ahora;
      await c.save({ transaction: t });
      return { resultado: 'vencido' as ResultadoDeResponder, fila: c };
    }
    // Si el trabajo ya no admite cambios, o ya no queda a quién pedirle, el pedido se retira solo.
    const deben = c.requestedByRole === 'client' ? (c.mustAnswer as string[]).filter((id) => situacion.elegidos.includes(String(id))) : (c.mustAnswer as string[]);
    if (situacion.modo !== 'con_aceptacion' || deben.length === 0) {
      c.status = 'cancelled';
      c.resolvedAt = ahora;
      await c.save({ transaction: t });
      return { resultado: 'cancelado' as ResultadoDeResponder, fila: c };
    }

    c.responses = [...(c.responses as RespuestaGuardada[]), { userId: quienId, acepta: p.acepta, el: ahora.toISOString(), motivo: texto(p.motivo).slice(0, LARGO_MAXIMO_DEL_MOTIVO) || null }];
    if (!p.acepta) {
      c.status = 'rejected';
      c.resolvedAt = ahora;
      await c.save({ transaction: t });
      return { resultado: 'rechazado' as ResultadoDeResponder, fila: c };
    }
    const faltan = deben.filter((id) => !(c.responses as RespuestaGuardada[]).some((r) => String(r.userId) === String(id) && r.acepta));
    if (faltan.length > 0) {
      await c.save({ transaction: t });
      return { resultado: 'registrado' as ResultadoDeResponder, fila: c };
    }

    // Aceptaron todos: se aplica.
    const tarea: any = await JobTask.findOne({ where: { id: c.taskId, jobId: c.jobId } as any, transaction: t, lock: t.LOCK.UPDATE });
    if (!tarea) {
      c.status = 'cancelled';
      c.resolvedAt = ahora;
      await c.save({ transaction: t });
      return { resultado: 'cancelado' as ResultadoDeResponder, fila: c };
    }
    if (c.kind === 'edit') await tarea.update(camposAAplicar(c.proposedData ?? {}), { transaction: t });
    else {
      const orden = tarea.orderIndex;
      await tarea.destroy({ transaction: t });
      await JobTask.update({ orderIndex: sequelize.literal('order_index - 1') } as any, { where: { jobId: c.jobId, orderIndex: { [Op.gt]: orden } } as any, transaction: t });
    }
    c.status = 'applied';
    c.resolvedAt = ahora;
    await c.save({ transaction: t });
    return { resultado: 'aplicado' as ResultadoDeResponder, fila: c };
  });

  const cambio = (await presentarCambios([fila]))[0];
  const titulo = `«${cambio.antes.title}»`;
  if (resultado === 'aplicado') await avisar(cambio.quien.id, `Aceptaron el cambio de la tarea ${titulo}`, `${cambio.tipo === 'delete' ? 'Se quitó' : 'Se cambió'} la tarea ${titulo} del trabajo ${tituloDelTrabajo(p.job)}.`, p.job, cambio.id, 'success');
  if (resultado === 'rechazado') {
    const motivo = cambio.respuestas.find((r) => !r.acepta)?.motivo;
    await avisar(cambio.quien.id, `Rechazaron el cambio de la tarea ${titulo}`, `La tarea ${titulo} del trabajo ${tituloDelTrabajo(p.job)} queda como estaba.${motivo ? ` Motivo: ${motivo}` : ''}`, p.job, cambio.id, 'warning');
  }
  if (resultado === 'cancelado') await avisar(cambio.quien.id, `Se retiró el pedido de cambio de la tarea ${titulo}`, `El trabajo ${tituloDelTrabajo(p.job)} ya no admite ese cambio: la tarea queda como estaba.`, p.job, cambio.id);
  if (resultado === 'vencido') await avisar(cambio.quien.id, `Venció el pedido de cambio de la tarea ${titulo}`, `El contrato del trabajo ${tituloDelTrabajo(p.job)} terminó antes de que lo respondieran: la tarea queda como estaba.`, p.job, cambio.id);
  return { resultado, cambio };
}

/** Quien hizo el pedido lo retira mientras nadie lo resolvió. */
export async function retirarPedido(p: { job: TrabajoParaCambios; cambioId: string; quienId: string }): Promise<CambioDeTarea> {
  const fila: any = await sequelize.transaction(async (t) => {
    const c: any = await JobTaskChange.findOne({ where: { id: p.cambioId, jobId: p.job.id } as any, transaction: t, lock: t.LOCK.UPDATE });
    if (!c) throw new ErrorDeCambio(404, 'PEDIDO_NO_ENCONTRADO', 'No encontramos ese pedido de cambio.');
    if (String(c.requestedBy) !== String(p.quienId)) throw new ErrorDeCambio(403, 'NO_ES_TUYO', 'Solo quien hizo el pedido puede retirarlo.');
    if (c.status !== 'pending') throw new ErrorDeCambio(409, 'PEDIDO_YA_RESUELTO', 'Ese pedido ya se resolvió.');
    c.status = 'cancelled';
    c.resolvedAt = new Date();
    await c.save({ transaction: t });
    return c;
  });
  const cambio = (await presentarCambios([fila]))[0];
  const quien = cambio.quien.nombre;
  for (const persona of cambio.deben.filter((d) => !cambio.respuestas.some((r) => r.id === d.id))) {
    await avisar(persona.id, 'Retiraron un pedido de cambio', `${quien} retiró el pedido de ${cambio.tipo === 'delete' ? 'quitar' : 'cambiar'} la tarea «${cambio.antes.title}» del trabajo ${tituloDelTrabajo(p.job)}: ya no hace falta que respondas.`, p.job, cambio.id);
  }
  return cambio;
}
