import { Op } from 'sequelize';
import { Contract } from '../models/sql/Contract.model.js';
import { Job } from '../models/sql/Job.model.js';
import { Payment } from '../models/sql/Payment.model.js';
import { TIPOS_DE_PAGO_DE_CONTRATO } from './vinculoDePagos.js';
import { Notification } from '../models/sql/Notification.model.js';
import { User } from '../models/sql/User.model.js';
import { conSistema } from '../db/contextoRls.js';
import { tieneDondeCobrar } from '../../shared/pagos/destinoDeRetiro.js';
import { avisarPorTodosLados } from './avisarPorTodosLados.js';

/**
 * Contratos terminados cuyo dinero ya estaba en DOAPP por el pago de la PUBLICACIÓN del trabajo.
 *
 * Caso real (2026-11-09): en el flujo normal («primero se paga, después se elige al trabajador») el cliente paga al PUBLICAR y el contrato nace después, sin un
 * pago propio. «Pagos a trabajadores» solo listaba contratos con un pago de contrato en «confirmado para pagar» (`contract_payment` / `escrow_deposit` con
 * `contract_id`), así que un contrato terminado de ese flujo quedaba en «pendiente de pago» (`pending_payout`) sin aparecer en ninguna lista y sin forma de
 * marcarle el pago al trabajador sin saltearse el control (solo owner o super_admin, con justificación).
 *
 * Entra a la lista un contrato que cumple TODO esto:
 *  - terminó (`completed`) y está pendiente de pagarle al trabajador (`pending_payout`);
 *  - su trabajo se pagó al publicarlo (`publicationPaid`) y el pago de la publicación ya tiene la plata adentro (verificado, completado o en garantía);
 *  - es de UN solo lugar: en un trabajo de varios lugares el cobro de cada trabajador se acredita a su SALDO al terminar (`acreditarSaldo`) y lo retira desde
 *    «Retiros»; transferirlo además desde acá sería pagarlo dos veces;
 *  - NO tiene un pago de contrato propio vigente (ese sigue el camino de siempre, por «confirmado para pagar»).
 */

/**
 * Pedirle a quien trabajó que cargue dónde cobrar (pedido del dueño, 2026-12-02): «Detalles del pago» decía «no se puede procesar el pago sin datos bancarios» y no había
 * forma de avisarle. Le llega el aviso en DOAPP y por correo con el enlace para cargarlos, y se ve cuándo se le pidió. Uno por día y por contrato: no se le insiste.
 */
export const TITULO_DEL_PEDIDO_DE_DATOS = 'Necesitamos tus datos para pagarte';
const UN_DIA = 24 * 3_600_000;

export async function ultimoPedidoDeDatos(contratoId: string, personaId: string): Promise<Date | null> {
  const aviso: any = await conSistema(() =>
    Notification.findOne({ where: { recipientId: personaId, relatedModel: 'Contract', relatedId: contratoId, title: TITULO_DEL_PEDIDO_DE_DATOS } as any, order: [['createdAt', 'DESC']], attributes: ['createdAt'] }),
  );
  return aviso ? new Date(aviso.createdAt) : null;
}

export type ResultadoDelPedidoDeDatos =
  | { ok: true; enviadoEl: Date }
  | { ok: false; status: number; code: string; message: string; enviadoEl?: Date };

export async function pedirDatosDeCobro(a: { contratoId: string; nota?: unknown }): Promise<ResultadoDelPedidoDeDatos> {
  const contrato: any = await Contract.findByPk(a.contratoId, { attributes: ['id', 'doerId', 'jobId'] });
  if (!contrato) return { ok: false, status: 404, code: 'CONTRATO_NO_ENCONTRADO', message: 'No existe ese contrato.' };
  const persona: any = await conSistema(() => User.findByPk(String(contrato.doerId), { attributes: ['id', 'name', 'bankingInfo'] }));
  if (!persona) return { ok: false, status: 404, code: 'PERSONA_NO_ENCONTRADA', message: 'La persona que trabajó ya no existe.' };
  if (tieneDondeCobrar(persona.bankingInfo)) {
    return { ok: false, status: 409, code: 'YA_TIENE_DATOS_DE_COBRO', message: 'Esa persona ya cargó dónde cobrar: no hace falta pedírselo.' };
  }
  const ultimo = await ultimoPedidoDeDatos(String(contrato.id), String(persona.id));
  if (ultimo && Date.now() - ultimo.getTime() < UN_DIA) {
    return { ok: false, status: 429, code: 'PEDIDO_RECIENTE', message: 'Ya se le pidió hoy. Se le puede volver a pedir pasadas 24 horas.', enviadoEl: ultimo };
  }
  const trabajo: any = contrato.jobId ? await Job.findByPk(String(contrato.jobId), { attributes: ['title'], paranoid: false }) : null;
  const nota = typeof a.nota === 'string' ? a.nota.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  await avisarPorTodosLados({
    userId: String(persona.id),
    titulo: TITULO_DEL_PEDIDO_DE_DATOS,
    mensaje:
      `Para pagarte lo que ganaste${trabajo?.title ? ` por «${trabajo.title}»` : ''} necesitamos que cargues dónde cobrar: tu CBU, tu alias o, si usás Lemon, tu $lemontag. ` +
      'Entrá a Configuración → Datos bancarios y completalos: apenas estén, te transferimos.' +
      (nota ? ` Mensaje del equipo: ${nota}` : ''),
    ruta: '/settings?tab=banking',
    tipo: 'warning',
    categoria: 'payment',
    relatedModel: 'Contract',
    relatedId: String(contrato.id),
  });
  return { ok: true, enviadoEl: new Date() };
}

/** Estados de un pago de publicación que significan «la plata ya está en DOAPP». */
export const PAGOS_CON_LA_PLATA_ADENTRO = ['completed', 'approved', 'verified', 'held_escrow', 'confirmed_for_payout'];

const ESTADOS_DE_PAGO_MUERTOS = ['rejected', 'cancelled', 'failed', 'refunded'];

export interface ContratoRespaldadoPorLaPublicacion {
  contratoId: string;
  jobId: string;
  pagoId: string;
  /** El pago de la publicación, con lo que hace falta para calcular desde cuándo se puede transferir. */
  pago: any;
}

export async function respaldadosPorLaPublicacion(soloEsteContrato?: string): Promise<ContratoRespaldadoPorLaPublicacion[]> {
  const where: any = { status: 'completed', paymentStatus: 'pending_payout' };
  if (soloEsteContrato) where.id = soloEsteContrato;

  const contratos: any[] = await Contract.findAll({
    where,
    attributes: ['id', 'jobId'],
    include: [{ model: Job, as: 'job', attributes: ['id', 'publicationPaid', 'publicationPaymentId', 'maxWorkers'], required: true }],
  });
  const candidatos = contratos.filter((c) => c.job?.publicationPaid && c.job.publicationPaymentId && (Number(c.job.maxWorkers) || 1) <= 1);
  if (!candidatos.length) return [];

  const conPagoPropio = new Set(
    (
      (await Payment.findAll({
        where: {
          contractId: { [Op.in]: candidatos.map((c) => String(c.id)) },
          paymentType: { [Op.in]: TIPOS_DE_PAGO_DE_CONTRATO },
          status: { [Op.notIn]: ESTADOS_DE_PAGO_MUERTOS },
        } as any,
        attributes: ['contractId'],
      })) as any[]
    ).map((p) => String(p.contractId)),
  );

  const pagos: any[] = await Payment.findAll({
    where: { id: { [Op.in]: [...new Set(candidatos.map((c) => String(c.job.publicationPaymentId)))] }, status: { [Op.in]: PAGOS_CON_LA_PLATA_ADENTRO } } as any,
    attributes: ['id', 'status', 'amount', 'platformFee', 'approvedAt', 'createdAt', 'moneyReleaseDate'],
  });
  const pagoPorId = new Map<string, any>(pagos.map((p) => [String(p.id), p]));

  return candidatos
    .filter((c) => !conPagoPropio.has(String(c.id)) && pagoPorId.has(String(c.job.publicationPaymentId)))
    .map((c) => ({
      contratoId: String(c.id),
      jobId: String(c.jobId),
      pagoId: String(c.job.publicationPaymentId),
      pago: pagoPorId.get(String(c.job.publicationPaymentId)),
    }));
}
