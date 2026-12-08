import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Contract } from '../models/sql/Contract.model.js';
import { Job } from '../models/sql/Job.model.js';
import { Proposal } from '../models/sql/Proposal.model.js';
import { Quote } from '../models/sql/Quote.model.js';
import { conSistema } from '../db/contextoRls.js';
import { CONTRATOS_QUE_NO_CUENTAN } from '../../shared/jobs/coherenciaDeEstados.js';
import { iniciarContratosQueLlegaronASuHora } from './cicloDelContrato.js';
import { laHoraDeInicioYaPaso, MOTIVO_DE_HORA_DE_INICIO_PASADA } from '../../shared/contratos/inicioYFinDelContrato.js';

/**
 * La ÚNICA puerta para contratar (pedido del dueño, 2026-11-30).
 *
 * Contratar cambia tres cosas: la postulación (aceptada), el trabajo (persona elegida y su parte del presupuesto) y el contrato. Antes cada
 * ruta y cada tarea lo hacía a su manera, de a un guardado por vez. Una de esas rutas marcaba la postulación y el trabajo y NUNCA creaba el
 * contrato (trabajo c713daeb: «en curso», sin contrato, sin forma de terminarlo ni de pagarlo).
 *
 * Acá las tres se guardan en UNA transacción: o quedan las tres o no queda ninguna. Un cambio de estado que acompañe a una contratación va
 * acá adentro, no en quien la llama. `tests/unaSolaPuertaParaContratar.test.ts` frena a quien quiera crear un contrato por otro lado.
 */

export type QuienElige = 'cliente' | 'automatica' | 'directa';

export class ContratacionFrenada extends Error {
  constructor(public code: string, message: string, public status = 409, public datos: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ContratacionFrenada';
  }
}

export interface Eleccion {
  proposalId: string;
  /** Lo que cobra esa persona. */
  monto: number;
  comision: number;
  inicio: Date;
  fin: Date;
  tarea?: string;
  /** Otros datos del contrato (código de emparejamiento). */
  datosDelContrato?: Record<string, unknown>;
}

export interface PedidoDeContratacion {
  jobId: string;
  elecciones: Eleccion[];
  porQuien: QuienElige;
  /**
   * Solo para el script de reparación: la persona ya figura elegida (o su postulación aceptada) y lo que falta es el contrato.
   * No saltea ningún otro control.
   */
  reparacion?: boolean;
  motivoParaElResto?: (lugares: number) => string;
}

export interface ResultadoDeLaContratacion {
  job: any;
  contratos: any[];
  equipoCompleto: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Cierra las cotizaciones abiertas (enviadas o en borrador) de las personas que se acaban de contratar en este trabajo.
 * Una cotización por el mismo monto que el contrato queda «aceptada»; una por otro monto, «cancelada» con el motivo
 * (la plaza se cubrió por la postulación).
 */
async function cerrarCotizacionesDeLosElegidos(jobId: string, propuestas: any[], elecciones: Eleccion[], t: any): Promise<void> {
  for (const [i, propuesta] of propuestas.entries()) {
    const monto = r2(Number(elecciones[i]?.monto) || 0);
    const abiertas: any[] = await Quote.findAll({
      where: {
        jobId,
        status: { [Op.in]: ['sent', 'draft'] },
        [Op.or]: [{ proposalId: propuesta.id }, { senderId: propuesta.freelancerId }],
      } as any,
      transaction: t,
    });
    for (const q of abiertas) {
      const mismoMonto = r2(Number(q.total) || 0) === monto;
      await q.update(
        mismoMonto
          ? ({ status: 'accepted', proposalId: q.proposalId ?? propuesta.id } as any)
          : ({ status: 'cancelled', rejectionReason: `La plaza se cubrió con la postulación por $${monto.toLocaleString('es-AR')}.` } as any),
        { transaction: t },
      );
    }
  }
}
const MOTIVO_POR_DEFECTO = (lugares: number) => `Se completaron los ${lugares} puesto${lugares > 1 ? 's' : ''} disponible${lugares > 1 ? 's' : ''}`;

export async function contratar(p: PedidoDeContratacion): Promise<ResultadoDeLaContratacion> {
  if (p.elecciones.length === 0) throw new ContratacionFrenada('SIN_ELECCIONES', 'No hay a quién contratar.', 400);

  const resultado = await conSistema(() =>
    sequelize.transaction(async (t) => {
      // El mismo candado que usa el cambio de presupuesto: contratar y cambiar el precio a la vez dejaría un contrato por un monto que ya no es.
      await sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:clave))', { replacements: { clave: `presupuesto:${p.jobId}` }, transaction: t });

      const job: any = await Job.findByPk(p.jobId, { transaction: t });
      if (!job) throw new ContratacionFrenada('TRABAJO_NO_ENCONTRADO', 'Trabajo no encontrado', 404);
      if (!['open', 'in_progress'].includes(String(job.status))) {
        throw new ContratacionFrenada('TRABAJO_NO_ADMITE_CONTRATOS', 'Este trabajo ya no admite contratar.');
      }
      // Un contrato se crea desde la hora actual en adelante (regla del dueño, 2026-12-05): con la hora de inicio ya pasada no se contrata (se reprograma el trabajo y se
      // vuelve a elegir). Solo el script de reparación puede contratar «hacia atrás»: ahí la persona ya estaba elegida de antes.
      if (!p.reparacion && laHoraDeInicioYaPaso(job.startDate)) {
        throw new ContratacionFrenada('HORA_DE_INICIO_PASADA', MOTIVO_DE_HORA_DE_INICIO_PASADA, 409);
      }

      const propuestas: any[] = [];
      for (const e of p.elecciones) {
        const propuesta: any = await Proposal.findOne({ where: { id: e.proposalId, jobId: p.jobId } as any, transaction: t });
        if (!propuesta) throw new ContratacionFrenada('POSTULACION_NO_ENCONTRADA', 'Postulación no encontrada', 404);
        propuestas.push(propuesta);
      }
      const nuevos = propuestas.map((x) => String(x.freelancerId));
      const anotados: string[] = (Array.isArray(job.selectedWorkers) ? job.selectedWorkers : []).map(String);
      const anteriores = p.reparacion ? anotados.filter((id) => !nuevos.includes(id)) : anotados;
      const lugares = Number(job.maxWorkers) || 1;
      if (new Set(nuevos).size !== nuevos.length || nuevos.some((id) => anteriores.includes(id))) {
        throw new ContratacionFrenada('YA_ELEGIDO', 'Esa persona ya fue elegida para este trabajo.');
      }
      if (anteriores.length + nuevos.length > lugares) {
        throw new ContratacionFrenada('SIN_LUGAR', 'Este trabajo ya completó sus lugares.');
      }

      const asignaciones: any[] = (Array.isArray(job.workerAllocations) ? job.workerAllocations : []).filter((a: any) => !nuevos.includes(String(a.workerId)));
      const presupuesto = Number(job.price) || 0;
      const ahora = new Date();
      const contratos: any[] = [];

      for (const [i, e] of p.elecciones.entries()) {
        const propuesta = propuestas[i];
        const persona = String(propuesta.freelancerId);

        const vigente: any = await Contract.findOne({
          where: { jobId: p.jobId, doerId: persona, status: { [Op.notIn]: [...CONTRATOS_QUE_NO_CUENTAN] } } as any,
          attributes: ['id'],
          transaction: t,
        });
        if (vigente) {
          throw new ContratacionFrenada('CONTRATO_YA_EXISTE', 'Este trabajador ya tiene un contrato vigente en este trabajo: no se crea otro.', 409, { contractId: String(vigente.id) });
        }

        // La postulación se reclama con la condición en el mismo UPDATE: dos aceptaciones a la vez no la toman las dos.
        const [tomadas] = await Proposal.update(
          {
            status: 'approved',
            approvedBy: p.reparacion && propuesta.approvedBy ? propuesta.approvedBy : p.porQuien,
            approvedAt: p.reparacion ? propuesta.approvedAt ?? propuesta.createdAt ?? ahora : ahora,
          } as any,
          { where: { id: propuesta.id, status: { [Op.in]: p.reparacion ? ['pending', 'approved'] : ['pending'] } } as any, transaction: t },
        );
        if (tomadas !== 1) throw new ContratacionFrenada('POSTULACION_NO_PENDIENTE', 'Esta postulación ya no está pendiente.');

        const porcentaje = presupuesto > 0 ? (e.monto / presupuesto) * 100 : 0;
        contratos.push(
          await Contract.create(
            {
              ...(e.datosDelContrato || {}),
              jobId: p.jobId,
              clientId: job.clientId,
              doerId: persona,
              type: 'trabajo',
              price: e.monto,
              allocatedAmount: e.monto,
              percentageOfBudget: porcentaje,
              commission: e.comision,
              totalPrice: r2(e.monto + e.comision),
              startDate: e.inicio,
              endDate: e.fin,
              status: 'pending',
              // Los términos se aceptan al contratar: quien publicó al elegir (o al publicar, si es automático) y quien trabaja al postularse.
              termsAccepted: true,
              termsAcceptedAt: ahora,
              termsAcceptedByClient: true,
              termsAcceptedByDoer: true,
            } as any,
            { transaction: t },
          ),
        );
        asignaciones.push({ workerId: persona, allocatedAmount: e.monto, percentage: porcentaje, allocatedAt: ahora, ...(e.tarea ? { taskName: e.tarea } : {}) });
      }

      const elegidos = [...anteriores, ...nuevos];
      const asignado = asignaciones.reduce((s, a) => s + (Number(a.allocatedAmount) || 0), 0);
      job.selectedWorkers = elegidos;
      job.changed('selectedWorkers', true);
      if (!job.doerId || !elegidos.includes(String(job.doerId))) job.doerId = elegidos[0];
      job.workerAllocations = asignaciones;
      job.changed('workerAllocations', true);
      job.allocatedTotal = asignado;
      job.remainingBudget = presupuesto - asignado;
      await job.save({ transaction: t });

      // La cotización de quien quedó elegido no puede seguir «pendiente» con «Aceptar y pagar» habilitado: la plaza ya tiene
      // contrato (informe UX 2026-12-05, hallazgo 19). Si el monto coincide queda aceptada; si no, cancelada con el motivo.
      await cerrarCotizacionesDeLosElegidos(p.jobId, propuestas, p.elecciones, t);

      const equipoCompleto = elegidos.length >= lugares;
      if (equipoCompleto) {
        const motivo = (p.motivoParaElResto || MOTIVO_POR_DEFECTO)(lugares);
        await Proposal.update(
          { status: 'rejected', rejectionReason: motivo } as any,
          { where: { jobId: p.jobId, status: 'pending', id: { [Op.notIn]: propuestas.map((x) => x.id) } } as any, transaction: t },
        );
        // Las cotizaciones de quienes no quedaron siguen el destino de su postulación.
        await Quote.update(
          { status: 'rejected', rejectionReason: motivo } as any,
          { where: { jobId: p.jobId, status: { [Op.in]: ['sent', 'draft'] }, senderId: { [Op.notIn]: elegidos } } as any, transaction: t },
        );
      }
      return { job, contratos, equipoCompleto };
    }),
  );

  // Solo la reparación llega acá con la hora de inicio pasada (`contratar` frena al resto): ese contrato empieza ahora, no queda «pendiente» hasta la tarea automática.
  const ahora = new Date();
  let empezoAlguno = false;
  for (const c of resultado.contratos) {
    if (new Date(c.startDate) <= ahora) empezoAlguno = (await conSistema(() => iniciarContratosQueLlegaronASuHora(ahora, String(c.id)))) > 0 || empezoAlguno;
  }
  if (empezoAlguno) {
    await conSistema(async () => {
      await resultado.job.reload();
      for (const c of resultado.contratos) await c.reload();
    });
  }
  return resultado;
}
