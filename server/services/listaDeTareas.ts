import { Op } from 'sequelize';
import { Contract } from '../models/sql/Contract.model.js';
import { conSistema } from '../db/contextoRls.js';
import type { SituacionDeLaLista, SituacionParaMarcar } from '../../shared/jobs/listaDeTareas.js';
import { elPedidoVencio } from '../../shared/jobs/cambiosDelTrabajo.js';

/**
 * Las personas elegidas de un trabajo ahora mismo: quienes tienen un contrato que no se canceló ni se rechazó, más los elegidos que anota el propio trabajo (contratar guarda las dos
 * cosas juntas). Se pregunta a la base cada vez: una copia guardada quedaría vieja el día que se contrata. Se lee como sistema: una persona que trabaja solo vería su propio contrato.
 */
export async function elegidosDelTrabajo(job: { id: string; selectedWorkers?: unknown }): Promise<string[]> {
  const contratos = await conSistema(() => Contract.findAll({ where: { jobId: job.id, status: { [Op.notIn]: ['cancelled', 'rejected'] } } as any, attributes: ['doerId'] }));
  const ids = new Set<string>(contratos.map((c: any) => String(c.doerId)).filter(Boolean));
  for (const w of Array.isArray(job.selectedWorkers) ? (job.selectedWorkers as unknown[]) : []) ids.add(String(w));
  return [...ids];
}

/**
 * Cuándo termina el contrato del trabajo: la fecha de fin más lejana entre sus contratos vigentes (que no se cancelaron ni se rechazaron) o, si no hay, la del propio trabajo. Sin fecha (fin
 * flexible) devuelve null. De acá vencen los pedidos de cambio sin responder (pedido del dueño, 2026-12-03).
 */
export async function finDelContratoDelTrabajo(job: { id: string; endDate?: unknown; endDateFlexible?: unknown }): Promise<Date | null> {
  // Fin flexible y sin día de fin: la fecha del contrato es de relleno (la base no admite nula) y el ciclo del contrato la ignora igual (`flexibleSinFin`): no hay un fin del cual vencer.
  if (job.endDateFlexible && !job.endDate) return null;
  const contratos = await conSistema(() => Contract.findAll({ where: { jobId: job.id, status: { [Op.notIn]: ['cancelled', 'rejected'] } } as any, attributes: ['endDate'] }));
  const fechas = contratos.map((c: any) => (c.endDate ? new Date(c.endDate).getTime() : NaN)).filter((n: number) => Number.isFinite(n));
  if (fechas.length > 0) return new Date(Math.max(...fechas));
  return !job.endDateFlexible && job.endDate ? new Date(job.endDate as string) : null;
}

/**
 * Si el contrato del trabajo ya terminó (pedido del dueño, 2026-12-03: los pedidos sin responder «deben vencer lógicamente en el final del contrato»): el trabajo se dio por terminado
 * (aunque haya sido antes de la fecha de fin) o ya pasó la fecha de fin del contrato. Sin personas elegidas no hay contrato. UNA sola cuenta para las tareas y para el trabajo.
 */
export async function elContratoTermino(job: { id: string; status: string; endDate?: unknown; endDateFlexible?: unknown }, elegidos: string[]): Promise<boolean> {
  if (elegidos.length === 0) return false;
  if (String(job.status) === 'completed') return true;
  return elPedidoVencio({ ahora: new Date(), finDelContrato: await finDelContratoDelTrabajo(job) });
}

/** En qué situación está la lista de tareas de un trabajo ahora mismo (ver `shared/jobs/listaDeTareas.ts`). «Hay contrato» = hay al menos una persona elegida. */
export async function situacionDeLaLista(job: { id: string; status: string; selectedWorkers?: unknown }): Promise<SituacionDeLaLista> {
  return { estadoDelTrabajo: String(job.status), hayContrato: (await elegidosDelTrabajo(job)).length > 0 };
}

/** Estados de un contrato que ya empezó (el trabajo se hizo o se está haciendo). */
const CONTRATO_YA_EMPEZADO = ['in_progress', 'awaiting_confirmation', 'completed', 'disputed', 'in_review'];

/**
 * ¿El trabajo ya empezó? En curso o terminado sí; pausado, abierto o cancelado depende de si algún contrato llegó a arrancar. El estado del trabajo sigue al del contrato (los dos pasan a «en
 * curso» juntos), pero se pregunta también a los contratos: un trabajo pausado después de empezar sigue siendo uno que empezó.
 */
export async function situacionParaMarcar(job: { id: string; status: string }): Promise<SituacionParaMarcar> {
  const estado = String(job.status);
  if (estado === 'in_progress' || estado === 'completed') return { estadoDelTrabajo: estado, empezo: true };
  const empezados = await conSistema(() => Contract.count({ where: { jobId: job.id, status: { [Op.in]: CONTRATO_YA_EMPEZADO } } as any }));
  return { estadoDelTrabajo: estado, empezo: empezados > 0 };
}
