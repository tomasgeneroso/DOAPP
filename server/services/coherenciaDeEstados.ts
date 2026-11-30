import { Op, literal } from 'sequelize';
import { Job } from '../models/sql/Job.model.js';
import { Contract } from '../models/sql/Contract.model.js';
import { Proposal } from '../models/sql/Proposal.model.js';
import { conSistema } from '../db/contextoRls.js';
import { completarTrabajoSiTerminaron } from './trabajoTerminado.js';
import { puedeArrancarElTrabajo, incoherenciasDelTrabajo, INCOHERENCIAS, type CodigoDeIncoherencia } from '../../shared/jobs/coherenciaDeEstados.js';

/**
 * Busca los trabajos cuyos estados no coinciden con sus contratos y postulaciones (reglas en shared/jobs/coherenciaDeEstados.ts).
 *
 * Lo que no tiene dudas se corrige solo (el contrato manda: si empezó, el trabajo está en curso; si terminaron todos, está terminado).
 * Lo que tiene que decidir una persona —alguien elegido sin contrato, por ejemplo— NO se toca: se muestra en el panel y se arregla con
 * `server/scripts/revisarCoherenciaDeEstados.ts`.
 */

export interface TrabajoIncoherente {
  jobId: string;
  titulo: string;
  estado: string;
  clientId: string;
  codigos: CodigoDeIncoherencia[];
  desde: Date;
}

const CON_CONTRATO = (estados: string) => `EXISTS (SELECT 1 FROM contracts c WHERE c.job_id = "Job"."id" AND c.deleted_at IS NULL AND c.status IN (${estados}))`;

export async function buscarIncoherencias(opciones: { jobIds?: string[] } = {}): Promise<TrabajoIncoherente[]> {
  return conSistema(async () => {
    const candidatos: any[] = await Job.findAll({
      where: {
        ...(opciones.jobIds ? { id: { [Op.in]: opciones.jobIds } } : {}),
        [Op.or]: [
          // Publicados, en curso o en pausa que tienen a alguien (anotado, con contrato o con una postulación aceptada) o figuran en curso.
          {
            status: { [Op.in]: ['open', 'in_progress', 'paused'] },
            [Op.or]: [
              { status: 'in_progress' },
              { doerId: { [Op.ne]: null } },
              literal(`cardinality(COALESCE("Job"."selected_workers", '{}')) > 0`),
              literal(`EXISTS (SELECT 1 FROM proposals p WHERE p.job_id = "Job"."id" AND p.status = 'approved')`),
              literal(CON_CONTRATO(`'pending', 'ready', 'accepted', 'in_progress', 'awaiting_confirmation', 'completed'`)),
            ],
          },
          // Cerrados que todavía tienen un contrato sin cerrar.
          {
            status: { [Op.in]: ['completed', 'cancelled'] },
            [Op.and]: [literal(CON_CONTRATO(`'pending', 'ready', 'accepted', 'in_progress', 'awaiting_confirmation'`))],
          },
        ],
      } as any,
      attributes: ['id', 'title', 'status', 'clientId', 'doerId', 'selectedWorkers', 'maxWorkers', 'partialStartAllowed', 'updatedAt'],
      limit: 2000,
    });
    if (candidatos.length === 0) return [];
    const ids = candidatos.map((j) => String(j.id));
    const [contratos, postulaciones] = (await Promise.all([
      Contract.findAll({ where: { jobId: { [Op.in]: ids } } as any, attributes: ['jobId', 'doerId', 'status'], raw: true }),
      Proposal.findAll({ where: { jobId: { [Op.in]: ids }, status: 'approved' } as any, attributes: ['jobId', 'freelancerId', 'status'], raw: true }),
    ])) as any[][];
    const porTrabajo = (filas: any[]) => {
      const mapa = new Map<string, any[]>();
      for (const f of filas) mapa.set(String(f.jobId), [...(mapa.get(String(f.jobId)) || []), f]);
      return mapa;
    };
    const susContratos = porTrabajo(contratos);
    const susPostulaciones = porTrabajo(postulaciones);

    return candidatos
      .map((j) => ({
        jobId: String(j.id),
        titulo: String(j.title),
        estado: String(j.status),
        clientId: String(j.clientId),
        desde: new Date(j.updatedAt),
        codigos: incoherenciasDelTrabajo(j, susContratos.get(String(j.id)) || [], susPostulaciones.get(String(j.id)) || [])
          // Un equipo que tiene que estar completo y todavía no lo está no «tiene que figurar en curso».
          .filter((c) => c !== 'contrato-empezado-trabajo-sin-empezar' || puedeArrancarElTrabajo(j)),
      }))
      .filter((x) => x.codigos.length > 0);
  });
}

/** Los que necesitan a una persona (no se corrigen solos). */
export const necesitaUnaPersona = (t: TrabajoIncoherente): boolean => t.codigos.some((c) => !INCOHERENCIAS[c].seCorrigeSolo);

/** Corrige lo que no tiene dudas. Devuelve cuántos trabajos acomodó. Si uno falla, sigue con los demás y avisa. */
export async function sincronizarEstadosDeTrabajos(opciones: { jobIds?: string[] } = {}): Promise<{ corregidos: number; fallos: string[] }> {
  const lista = await buscarIncoherencias(opciones);
  let corregidos = 0;
  const fallos: string[] = [];
  for (const t of lista) {
    if (necesitaUnaPersona(t)) continue;
    try {
      if (t.codigos.includes('contratos-terminados-trabajo-abierto')) {
        if (await completarTrabajoSiTerminaron(t.jobId)) corregidos += 1;
      } else if (t.codigos.includes('contrato-empezado-trabajo-sin-empezar')) {
        const [cambiados] = await conSistema(() => Job.update({ status: 'in_progress' } as any, { where: { id: t.jobId, status: 'open' } as any }));
        corregidos += cambiados;
      }
    } catch (e: any) {
      fallos.push(`${t.jobId}: ${e?.message}`);
    }
  }
  return { corregidos, fallos };
}
