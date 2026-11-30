import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Job } from '../models/sql/Job.model.js';
import { Contract } from '../models/sql/Contract.model.js';
import { Proposal } from '../models/sql/Proposal.model.js';
import { User } from '../models/sql/User.model.js';
import { conSistema } from '../db/contextoRls.js';
import { logEvento } from '../utils/auditLog.js';
import { calculateCommission } from './commissionService.js';
import { contratar } from './contratacion.js';
import { cerrarContratosQueTerminaron } from './cicloDelContrato.js';
import { buscarIncoherencias, necesitaUnaPersona, sincronizarEstadosDeTrabajos } from './coherenciaDeEstados.js';
import { avisarPorTodosLados } from './avisarPorTodosLados.js';
import { fechaYHoraArgentina } from './cronologiaDePublicacion.js';
import { CONTRATOS_QUE_NO_CUENTAN, INCOHERENCIAS, elegidosDelTrabajo } from '../../shared/jobs/coherenciaDeEstados.js';
import { POLITICAS } from '../../shared/constants/policies.js';

/**
 * Arreglar a mano un trabajo cuyos estados no coinciden. Lo usa `server/scripts/revisarCoherenciaDeEstados.ts`.
 *
 * Sin `aplicar` solo cuenta qué haría. La decisión (contratar o reabrir) es de una persona: «contratar» puede terminar en un pago al
 * trabajador y «reabrir» en una cancelación con la plata a favor de quien publicó, así que ninguna se elige sola.
 */

export type Accion = 'contratar' | 'reabrir';
type Escribir = (t: string) => void;

const pesos = (n: number) => `$${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export async function listarIncoherencias(escribir: Escribir = console.log): Promise<number> {
  const lista = await buscarIncoherencias();
  if (lista.length === 0) {
    escribir('Todos los trabajos coinciden con sus contratos y postulaciones.');
    return 0;
  }
  escribir(`Trabajos con estados que no coinciden: ${lista.length}\n`);
  for (const t of lista) {
    escribir(`• "${t.titulo}" (${t.jobId}) — figura «${t.estado}»`);
    for (const c of t.codigos) escribir(`    - ${INCOHERENCIAS[c].titulo}${INCOHERENCIAS[c].seCorrigeSolo ? ' (se corrige solo)' : ''}`);
    if (necesitaUnaPersona(t)) escribir(`    Para ver las opciones: npx tsx server/scripts/revisarCoherenciaDeEstados.ts --publicacion=${t.jobId}`);
  }
  return lista.length;
}

export async function corregirLoSeguro(aplicar: boolean, escribir: Escribir = console.log): Promise<void> {
  if (!aplicar) {
    escribir('\nLo marcado «se corrige solo» lo acomoda la app cada 5 minutos. Para hacerlo ahora: agregá --aplicar.');
    return;
  }
  const r = await sincronizarEstadosDeTrabajos();
  escribir(`\nCorregidos: ${r.corregidos}.${r.fallos.length ? ` No se pudo con: ${r.fallos.join(' | ')}` : ''}`);
}

export interface PedidoDeReparacion {
  jobId: string;
  accion?: Accion;
  persona?: string;
  aplicar: boolean;
}

export async function repararTrabajo(p: PedidoDeReparacion, escribir: Escribir = console.log): Promise<{ aplicado: boolean; contratoId?: string }> {
  const job: any = await conSistema(() => Job.findByPk(p.jobId));
  if (!job) throw new Error(`No existe la publicación ${p.jobId} (si se eliminó, primero hay que recuperarla).`);
  const [contratos, postulaciones] = (await conSistema(() =>
    Promise.all([
      Contract.findAll({ where: { jobId: job.id } as any }),
      Proposal.findAll({ where: { jobId: job.id } as any, order: [['createdAt', 'ASC']] }),
    ]),
  )) as any[][];
  const vigentes = contratos.filter((c) => !CONTRATOS_QUE_NO_CUENTAN.includes(String(c.status)));
  const conContrato = new Set(vigentes.map((c) => String(c.doerId)));
  const sinContrato = [
    ...new Set([
      ...elegidosDelTrabajo(job),
      ...postulaciones.filter((x) => String(x.status) === 'approved' && !contratos.some((c) => String(c.doerId) === String(x.freelancerId))).map((x) => String(x.freelancerId)),
    ]),
  ].filter((id) => !conContrato.has(id));
  const nombres = new Map(
    ((await conSistema(() => User.findAll({ where: { id: { [Op.in]: [String(job.clientId), ...sinContrato] } } as any, attributes: ['id', 'name'] }))) as any[]).map((u) => [String(u.id), String(u.name)]),
  );
  const quien = (id: string) => `${nombres.get(id) || 'persona'} (${id})`;

  escribir(`Publicación: "${job.title}" (${job.id})`);
  escribir(`  Estado: ${job.status} · Precio: ${pesos(Number(job.price))} · Pago acreditado: ${job.publicationPaid ? 'sí' : 'NO'}`);
  escribir(`  Inicio: ${job.startDate ? fechaYHoraArgentina(job.startDate) : 'sin fecha'} · Fin: ${job.endDate ? fechaYHoraArgentina(job.endDate) : 'sin fecha'}`);
  escribir(`  Contratos vigentes: ${vigentes.length}`);
  escribir(`  Elegidos o aceptados SIN contrato: ${sinContrato.length ? sinContrato.map(quien).join(', ') : 'ninguno'}`);

  if (!['open', 'in_progress'].includes(String(job.status))) {
    throw new Error(`Este script solo arregla trabajos publicados o en curso (figura «${job.status}»).`);
  }
  if (sinContrato.length === 0) throw new Error('No hay nadie elegido sin contrato: no hay nada que reparar acá.');
  const finPasado = !!job.endDate && new Date(job.endDate) <= new Date();

  if (!p.accion) {
    escribir('\nElegí una de las dos (agregando --aplicar para hacerlo):');
    escribir(`  --accion=contratar  Crea el contrato que falta.${finPasado ? ` Como la hora de fin ya pasó, queda «esperando confirmación» y, si nadie avisa un problema en ${POLITICAS.AUTO_CONFIRMACION_HORAS} h, se da por terminado y queda para pagarle a quien trabajó. Usalo si el trabajo SE HIZO.` : ''}`);
    escribir(`  --accion=reabrir    Deja la postulación como pendiente y el trabajo sin nadie elegido.${finPasado ? ' Como la hora de fin ya pasó, la app lo cancela sola y la plata queda a favor de quien publicó. Usalo si el trabajo NO se hizo.' : ''}`);
    return { aplicado: false };
  }

  if (p.accion === 'reabrir') {
    if (vigentes.length > 0) throw new Error('Hay contratos vigentes de otras personas: no se puede reabrir todo el trabajo.');
    escribir(`\nSe haría: postulaciones aceptadas → pendientes; nadie elegido; el trabajo vuelve a «publicado».${finPasado ? ' La tarea automática lo va a cancelar (su fecha de fin ya pasó) y la plata queda a favor de quien publicó.' : ''}`);
    if (!p.aplicar) {
      escribir('\n(solo vista previa: falta --aplicar)');
      return { aplicado: false };
    }
    await conSistema(() =>
      sequelize.transaction(async (t) => {
        await sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:clave))', { replacements: { clave: `presupuesto:${job.id}` }, transaction: t });
        await Proposal.update({ status: 'pending', approvedBy: null, approvedAt: null } as any, { where: { jobId: job.id, status: 'approved', freelancerId: { [Op.in]: sinContrato } } as any, transaction: t });
        await job.update({ status: 'open', doerId: null, selectedWorkers: [], workerAllocations: [], allocatedTotal: 0, remainingBudget: Number(job.price) } as any, { transaction: t });
      }),
    );
    await anotar(job, 'reabrir', sinContrato);
    escribir('\nHecho.');
    return { aplicado: true };
  }

  const persona = p.persona || (sinContrato.length === 1 ? sinContrato[0] : null);
  if (!persona || !sinContrato.includes(persona)) throw new Error(`Hay más de una persona sin contrato: indicá cuál con --persona=<id> (${sinContrato.map(quien).join(', ')}).`);
  if (!job.publicationPaid) throw new Error('El pago de esta publicación no figura acreditado: no se crea un contrato sin la plata adentro.');
  const postulacion = postulaciones.find((x) => String(x.freelancerId) === persona && ['approved', 'pending'].includes(String(x.status)));
  if (!postulacion) throw new Error('Esa persona no tiene una postulación aceptada ni pendiente: no se puede armar el contrato.');
  const asignado = (Array.isArray(job.workerAllocations) ? job.workerAllocations : []).find((a: any) => String(a.workerId) === persona);
  const monto = Number(asignado?.allocatedAmount) || Number(postulacion.proposedPrice) || Number(job.price);
  const usado = vigentes.reduce((s, c) => s + (Number(c.allocatedAmount) || Number(c.price) || 0), 0);
  if (monto + usado > Number(job.price) + 0.005) throw new Error(`El monto (${pesos(monto)}) supera lo que queda del presupuesto (${pesos(Number(job.price) - usado)}). Hay que resolverlo a mano.`);
  const inicio = job.startDate ? new Date(job.startDate) : new Date(postulacion.createdAt);
  const fin = job.endDate ? new Date(job.endDate) : new Date(inicio.getTime() + (postulacion.estimatedDuration || 7) * 86_400_000);
  const comision = Number((await calculateCommission(String(job.clientId), monto)).commission);

  escribir(`\nSe haría: contrato para ${quien(persona)} por ${pesos(monto)} (comisión ${pesos(comision)}), del ${fechaYHoraArgentina(inicio)} al ${fechaYHoraArgentina(fin)}.`);
  if (finPasado) escribir(`Como la hora de fin ya pasó, queda «esperando confirmación»: si nadie avisa un problema en ${POLITICAS.AUTO_CONFIRMACION_HORAS} h, se da por terminado y queda para pagarle a quien trabajó.`);
  if (!p.aplicar) {
    escribir('\n(solo vista previa: falta --aplicar)');
    return { aplicado: false };
  }
  const hecho = await contratar({
    jobId: String(job.id),
    porQuien: 'directa',
    reparacion: true,
    elecciones: [{ proposalId: String(postulacion.id), monto, comision, inicio, fin }],
  });
  const contratoId = String(hecho.contratos[0].id);
  if (finPasado) await conSistema(() => cerrarContratosQueTerminaron());
  await anotar(job, 'contratar', [persona], contratoId);
  for (const userId of [String(job.clientId), persona]) {
    await avisarPorTodosLados({
      userId,
      titulo: 'Corregimos el contrato de un trabajo',
      mensaje: `A "${job.title}" le faltaba el contrato. Ya está creado: revisalo.`,
      ruta: `/contracts/${contratoId}`,
      categoria: 'contract',
      relatedModel: 'Contract',
      relatedId: contratoId,
    }).catch((e) => escribir(`No se pudo avisar a una de las partes: ${e?.message}`));
  }
  escribir(`\nHecho. Contrato ${contratoId}.`);
  return { aplicado: true, contratoId };
}

async function anotar(job: any, accion: Accion, personas: string[], contratoId?: string): Promise<void> {
  await logEvento({
    action: 'job.state_repaired',
    actor: 'script:revisarCoherenciaDeEstados',
    category: 'contract',
    severity: 'high',
    description: accion === 'contratar' ? `Se creó el contrato que faltaba en "${job.title}".` : `Se reabrió "${job.title}": había alguien elegido sin contrato.`,
    targetModel: 'Job',
    targetId: String(job.id),
    metadata: { accion, personas, ...(contratoId ? { contratoId } : {}) },
  });
}
