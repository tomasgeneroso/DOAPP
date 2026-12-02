import { Op } from 'sequelize';
import { Contract } from '../models/sql/Contract.model.js';
import type { SituacionDeLaLista } from '../../shared/jobs/listaDeTareas.js';

/**
 * En qué situación está la lista de tareas de un trabajo ahora mismo (ver `shared/jobs/listaDeTareas.ts`). «Hay contrato» = alguien fue elegido o existe un contrato que
 * no se canceló ni se rechazó. Se pregunta a la base cada vez: una copia guardada quedaría vieja el día que se contrata.
 */
export async function situacionDeLaLista(job: { id: string; status: string; selectedWorkers?: unknown }): Promise<SituacionDeLaLista> {
  const hayElegidos = Array.isArray(job.selectedWorkers) && job.selectedWorkers.length > 0;
  const contratosVigentes = hayElegidos ? 1 : await Contract.count({ where: { jobId: job.id, status: { [Op.notIn]: ['cancelled', 'rejected'] } } });
  return { estadoDelTrabajo: String(job.status), hayContrato: contratosVigentes > 0 };
}
