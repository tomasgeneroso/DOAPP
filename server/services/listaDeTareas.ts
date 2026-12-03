import { Op } from 'sequelize';
import { Contract } from '../models/sql/Contract.model.js';
import { conSistema } from '../db/contextoRls.js';
import type { SituacionDeLaLista } from '../../shared/jobs/listaDeTareas.js';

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

/** En qué situación está la lista de tareas de un trabajo ahora mismo (ver `shared/jobs/listaDeTareas.ts`). «Hay contrato» = hay al menos una persona elegida. */
export async function situacionDeLaLista(job: { id: string; status: string; selectedWorkers?: unknown }): Promise<SituacionDeLaLista> {
  return { estadoDelTrabajo: String(job.status), hayContrato: (await elegidosDelTrabajo(job)).length > 0 };
}
