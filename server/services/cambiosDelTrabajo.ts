import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Job } from '../models/sql/Job.model.js';
import { JobChange } from '../models/sql/JobChange.model.js';
import type { RespuestaGuardada } from '../models/sql/JobTaskChange.model.js';
import { User } from '../models/sql/User.model.js';
import { conSistema } from '../db/contextoRls.js';
import { avisarPorTodosLados } from './avisarPorTodosLados.js';
import { cacheService } from './cacheService.js';
import { elContratoTermino, elegidosDelTrabajo } from './listaDeTareas.js';
import { ErrorDeCambio, type TrabajoParaCambios } from './cambiosDeTareas.js';
import { ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR } from '../../shared/jobs/revisarAntesDeAceptar.js';
import {
  COLUMNAS_QUE_SE_PUEDEN_APLICAR,
  modoDeCambioDelTrabajo,
  type CambioDelTrabajo,
  type CampoDelTrabajoQueCambia,
} from '../../shared/jobs/cambiosDelTrabajo.js';
import type { ModoDeCambio } from '../../shared/jobs/cambiosDeTareas.js';

/**
 * Cambiar el trabajo con alguien elegido (pedido del dueño, 2026-12-03): quien contrató PIDE el cambio y tienen que aceptar TODAS las personas elegidas; hasta entonces el trabajo queda como
 * estaba. Sin nadie elegido se edita directo (lo resuelve la ruta). La regla de estados × acciones está en `shared/jobs/cambiosDelTrabajo.ts`; cada pedido deja una fila en `job_changes`.
 * Un pedido sin responder vence cuando termina el contrato.
 */
export interface SituacionDelTrabajo {
  modo: ModoDeCambio;
  motivo: string | null;
  elegidos: string[];
  contratoTerminado: boolean;
}

const texto = (v: unknown): string => (v === null || v === undefined ? '' : String(v)).trim();
const tituloDelTrabajo = (job: TrabajoParaCambios): string => `«${texto(job.title) || 'el trabajo'}»`;

/** Cómo se cambia este trabajo AHORA, quiénes son las personas elegidas y si el contrato ya llegó a su fin. */
export async function situacionDelTrabajo(job: TrabajoParaCambios): Promise<SituacionDelTrabajo> {
  const elegidos = await elegidosDelTrabajo(job);
  const contratoTerminado = await elContratoTermino(job as any, elegidos);
  return { ...modoDeCambioDelTrabajo({ estadoDelTrabajo: String(job.status), elegidos: elegidos.length, contratoTerminado }), elegidos, contratoTerminado };
}

/** Los valores guardados de las columnas que se acuerdan (para comparar con lo que llega del formulario y para guardar cómo eran). */
export function columnasAcordadas(job: { get: (c: string) => unknown }): Record<string, unknown> {
  return Object.fromEntries(COLUMNAS_QUE_SE_PUEDEN_APLICAR.map((c) => [c, job.get(c) ?? null]));
}

const avisar = async (userId: string, titulo: string, mensaje: string, job: TrabajoParaCambios, cambioId: string, tipo: 'info' | 'success' | 'warning' = 'info') => {
  try {
    await avisarPorTodosLados({ userId, titulo, mensaje, ruta: `/jobs/${job.id}`, tipo, categoria: 'jobs', relatedModel: 'JobChange', relatedId: cambioId });
  } catch {
    /* el aviso no frena el cambio: la cronología y la pantalla ya lo muestran */
  }
};

const nombreDe = async (id: string): Promise<string> => String(((await conSistema(() => User.findByPk(id, { attributes: ['name'] }))) as any)?.name || 'Alguien');

export async function presentarCambiosDelTrabajo(filas: any[]): Promise<CambioDelTrabajo[]> {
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
    estado: f.status,
    quien: { id: String(f.requestedBy), nombre: nombre(f.requestedBy) },
    el: new Date(f.createdAt).toISOString(),
    cambios: (f.summary ?? []).map((x: any) => ({ clave: String(x.clave), etiqueta: String(x.etiqueta), de: String(x.de), a: String(x.a) })),
    deben: (f.mustAnswer ?? []).map((id: string) => ({ id: String(id), nombre: nombre(id) })),
    respuestas: (f.responses ?? []).map((r: RespuestaGuardada) => ({ id: String(r.userId), nombre: nombre(r.userId), acepta: !!r.acepta, el: r.el, motivo: r.motivo ?? null })),
    resueltoEl: f.resolvedAt ? new Date(f.resolvedAt).toISOString() : null,
  }));
}

/** Los pedidos de cambio del trabajo en orden cronológico (para quien contrató, quienes trabajan y el equipo). */
export async function historialDeCambiosDelTrabajo(jobId: string): Promise<CambioDelTrabajo[]> {
  const filas: any[] = await conSistema(() => JobChange.findAll({ where: { jobId }, order: [['createdAt', 'ASC']], limit: 200 }));
  return presentarCambiosDelTrabajo(filas);
}

/**
 * Un pedido pendiente que ya no tiene sentido se retira solo: terminó el contrato sin que respondieran (queda «Venció» y se le avisa a quien lo pidió), o el trabajo se cerró o ya no queda
 * nadie elegido (queda «Retirado»). Si no, quedaría colgado y trabaría los pedidos nuevos. Se llama al mirar, antes de pedir y desde el barrido del ciclo del contrato.
 */
export async function retirarPedidosDelTrabajoSinSentido(job: TrabajoParaCambios, situacion?: SituacionDelTrabajo): Promise<void> {
  const s = situacion ?? (await situacionDelTrabajo(job));
  const pendientes: any[] = await conSistema(() => JobChange.findAll({ where: { jobId: job.id, status: 'pending' } as any }));
  for (const c of pendientes) {
    const deben = (c.mustAnswer as string[]).filter((id) => s.elegidos.includes(String(id)));
    if (s.modo === 'con_aceptacion' && deben.length > 0 && !s.contratoTerminado) continue;
    const venció = s.contratoTerminado;
    // UPDATE condicional: si otra respuesta lo resolvió en el medio, no se pisa.
    const [cuantos] = await conSistema(() => JobChange.update({ status: venció ? 'expired' : 'cancelled', resolvedAt: new Date() } as any, { where: { id: c.id, status: 'pending' } as any }));
    if (venció && cuantos > 0) {
      await avisar(String(c.requestedBy), 'Venció un pedido de cambio del trabajo', `El pedido de cambiar el trabajo ${tituloDelTrabajo(job)} venció: el contrato terminó antes de que lo respondieran. El trabajo quedó como estaba.`, job, String(c.id));
    }
  }
}

/** Quien contrató pide un cambio de lo acordado. Se guarda el pedido y se le avisa a cada persona elegida (con la advertencia de revisar el trabajo antes de aceptar). */
export async function pedirCambioDelTrabajo(p: { job: TrabajoParaCambios; quienId: string; cambios: CampoDelTrabajoQueCambia[]; antes: Record<string, unknown> }): Promise<CambioDelTrabajo> {
  const situacion = await situacionDelTrabajo(p.job);
  await retirarPedidosDelTrabajoSinSentido(p.job, situacion);
  if (situacion.modo === 'cerrado') throw new ErrorDeCambio(409, 'TRABAJO_CERRADO', situacion.motivo as string);
  if (situacion.modo === 'directo') throw new ErrorDeCambio(409, 'NO_HACE_FALTA_PEDIRLO', 'Todavía no hay nadie elegido: el trabajo se cambia directamente, sin pedir permiso.');
  if (String(p.quienId) !== String(p.job.clientId)) throw new ErrorDeCambio(403, 'SIN_PERMISO', 'Solo quien contrató puede pedir un cambio del trabajo.');
  if (p.cambios.length === 0) throw new ErrorDeCambio(400, 'SIN_CAMBIOS', 'No hay nada para cambiar: eso ya es lo que dice el trabajo.');

  const deben = situacion.elegidos.filter((id) => id !== String(p.job.clientId));
  if (deben.length === 0) throw new ErrorDeCambio(409, 'NO_HACE_FALTA_PEDIRLO', 'Todavía no hay nadie elegido: el trabajo se cambia directamente, sin pedir permiso.');

  const proposedData: Record<string, unknown> = {};
  const previousData: Record<string, unknown> = {};
  for (const c of p.cambios) {
    for (const [col, valor] of Object.entries(c.columnas)) {
      proposedData[col] = valor;
      previousData[col] = p.antes[col] ?? null;
    }
  }

  const creado: any = await sequelize.transaction(async (t) => {
    await sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:clave))', { replacements: { clave: `cambio-del-trabajo:${p.job.id}` }, transaction: t });
    const yaHay = await JobChange.findOne({ where: { jobId: p.job.id, status: 'pending' } as any, transaction: t });
    if (yaHay) throw new ErrorDeCambio(409, 'YA_HAY_UN_PEDIDO', 'Este trabajo ya tiene un pedido de cambio esperando respuesta: retiralo o esperá a que lo respondan.');
    return JobChange.create(
      { jobId: p.job.id, status: 'pending', requestedBy: p.quienId, previousData, proposedData, summary: p.cambios.map((c) => ({ clave: c.clave, etiqueta: c.etiqueta, de: c.de, a: c.a })), mustAnswer: deben, responses: [] } as any,
      { transaction: t },
    );
  });

  const quien = await nombreDe(String(p.quienId));
  const que = p.cambios.map((c) => c.etiqueta.toLowerCase()).join(', ');
  for (const id of deben) {
    await avisar(id, 'Te piden aceptar un cambio del trabajo', `${quien} pidió cambiar el trabajo ${tituloDelTrabajo(p.job)} (${que}). Entrá para verlo y aceptarlo o rechazarlo: hasta que todas las personas elegidas respondan, el trabajo queda como está. ${ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR}`, p.job, String(creado.id), 'warning');
  }
  return (await presentarCambiosDelTrabajo([creado]))[0];
}

export type ResultadoDeResponderElTrabajo = 'aplicado' | 'rechazado' | 'registrado' | 'cancelado' | 'vencido';

/** Una persona elegida acepta o rechaza. Cuando aceptaron todas, el cambio se aplica al trabajo, en la misma transacción. */
export async function responderCambioDelTrabajo(p: { job: TrabajoParaCambios; cambioId: string; quienId: string; acepta: boolean; motivo?: string | null }): Promise<{ resultado: ResultadoDeResponderElTrabajo; cambio: CambioDelTrabajo }> {
  const situacion = await situacionDelTrabajo(p.job);
  const quienId = String(p.quienId);
  const { resultado, fila } = await sequelize.transaction(async (t) => {
    const c: any = await JobChange.findOne({ where: { id: p.cambioId, jobId: p.job.id } as any, transaction: t, lock: t.LOCK.UPDATE });
    if (!c) throw new ErrorDeCambio(404, 'PEDIDO_NO_ENCONTRADO', 'No encontramos ese pedido de cambio.');
    if (c.status !== 'pending') throw new ErrorDeCambio(409, 'PEDIDO_YA_RESUELTO', 'Ese pedido ya se resolvió.');
    if (!(c.mustAnswer as string[]).map(String).includes(quienId)) throw new ErrorDeCambio(403, 'NO_TE_TOCA_RESPONDER', 'Este pedido lo tienen que responder las personas elegidas para el trabajo.');
    if ((c.responses as RespuestaGuardada[]).some((r) => String(r.userId) === quienId)) throw new ErrorDeCambio(409, 'YA_RESPONDISTE', 'Ya respondiste este pedido.');

    const ahora = new Date();
    if (situacion.contratoTerminado) {
      c.status = 'expired';
      c.resolvedAt = ahora;
      await c.save({ transaction: t });
      return { resultado: 'vencido' as ResultadoDeResponderElTrabajo, fila: c };
    }
    const deben = (c.mustAnswer as string[]).filter((id) => situacion.elegidos.includes(String(id)));
    if (situacion.modo !== 'con_aceptacion' || deben.length === 0) {
      c.status = 'cancelled';
      c.resolvedAt = ahora;
      await c.save({ transaction: t });
      return { resultado: 'cancelado' as ResultadoDeResponderElTrabajo, fila: c };
    }

    c.responses = [...(c.responses as RespuestaGuardada[]), { userId: quienId, acepta: p.acepta, el: ahora.toISOString(), motivo: texto(p.motivo).slice(0, 500) || null }];
    if (!p.acepta) {
      c.status = 'rejected';
      c.resolvedAt = ahora;
      await c.save({ transaction: t });
      return { resultado: 'rechazado' as ResultadoDeResponderElTrabajo, fila: c };
    }
    const faltan = deben.filter((id) => !(c.responses as RespuestaGuardada[]).some((r) => String(r.userId) === String(id) && r.acepta));
    if (faltan.length > 0) {
      await c.save({ transaction: t });
      return { resultado: 'registrado' as ResultadoDeResponderElTrabajo, fila: c };
    }

    // Aceptaron todas: se aplica (solo las columnas que se pueden acordar; lo demás de la fila se ignora).
    const trabajo: any = await Job.findOne({ where: { id: c.jobId } as any, transaction: t, lock: t.LOCK.UPDATE });
    if (!trabajo) {
      c.status = 'cancelled';
      c.resolvedAt = ahora;
      await c.save({ transaction: t });
      return { resultado: 'cancelado' as ResultadoDeResponderElTrabajo, fila: c };
    }
    const aplicar = Object.fromEntries(Object.entries((c.proposedData ?? {}) as Record<string, unknown>).filter(([col]) => COLUMNAS_QUE_SE_PUEDEN_APLICAR.includes(col)));
    // Un trabajo pausado que se edita vuelve a pasar por revisión (igual que al editarlo directo).
    if (trabajo.status === 'paused') Object.assign(aplicar, { reviewedAt: null, reviewedBy: null });
    await trabajo.update(aplicar, { transaction: t });
    c.status = 'applied';
    c.resolvedAt = ahora;
    await c.save({ transaction: t });
    return { resultado: 'aplicado' as ResultadoDeResponderElTrabajo, fila: c };
  });

  if (resultado === 'aplicado') cacheService.delPattern('jobs:*');
  const cambio = (await presentarCambiosDelTrabajo([fila]))[0];
  const que = cambio.cambios.map((c) => c.etiqueta.toLowerCase()).join(', ');
  if (resultado === 'aplicado') await avisar(cambio.quien.id, 'Aceptaron el cambio del trabajo', `Todas las personas elegidas aceptaron: el trabajo ${tituloDelTrabajo(p.job)} ya tiene el cambio (${que}).`, p.job, cambio.id, 'success');
  if (resultado === 'rechazado') {
    const motivo = cambio.respuestas.find((r) => !r.acepta)?.motivo;
    await avisar(cambio.quien.id, 'Rechazaron el cambio del trabajo', `El trabajo ${tituloDelTrabajo(p.job)} queda como estaba.${motivo ? ` Motivo: ${motivo}` : ''}`, p.job, cambio.id, 'warning');
  }
  if (resultado === 'cancelado') await avisar(cambio.quien.id, 'Se retiró el pedido de cambio del trabajo', `El trabajo ${tituloDelTrabajo(p.job)} ya no admite ese cambio: queda como estaba.`, p.job, cambio.id);
  if (resultado === 'vencido') await avisar(cambio.quien.id, 'Venció el pedido de cambio del trabajo', `El contrato del trabajo ${tituloDelTrabajo(p.job)} terminó antes de que lo respondieran: queda como estaba.`, p.job, cambio.id);
  return { resultado, cambio };
}

/** Quien hizo el pedido lo retira mientras nadie lo resolvió. */
export async function retirarPedidoDelTrabajo(p: { job: TrabajoParaCambios; cambioId: string; quienId: string }): Promise<CambioDelTrabajo> {
  const fila: any = await sequelize.transaction(async (t) => {
    const c: any = await JobChange.findOne({ where: { id: p.cambioId, jobId: p.job.id } as any, transaction: t, lock: t.LOCK.UPDATE });
    if (!c) throw new ErrorDeCambio(404, 'PEDIDO_NO_ENCONTRADO', 'No encontramos ese pedido de cambio.');
    if (String(c.requestedBy) !== String(p.quienId)) throw new ErrorDeCambio(403, 'NO_ES_TUYO', 'Solo quien hizo el pedido puede retirarlo.');
    if (c.status !== 'pending') throw new ErrorDeCambio(409, 'PEDIDO_YA_RESUELTO', 'Ese pedido ya se resolvió.');
    c.status = 'cancelled';
    c.resolvedAt = new Date();
    await c.save({ transaction: t });
    return c;
  });
  const cambio = (await presentarCambiosDelTrabajo([fila]))[0];
  for (const persona of cambio.deben.filter((d) => !cambio.respuestas.some((r) => r.id === d.id))) {
    await avisar(persona.id, 'Retiraron un pedido de cambio del trabajo', `${cambio.quien.nombre} retiró el pedido de cambiar el trabajo ${tituloDelTrabajo(p.job)}: ya no hace falta que respondas.`, p.job, cambio.id);
  }
  return cambio;
}
