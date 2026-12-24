import { Op } from 'sequelize';
import { Contract } from '../models/sql/Contract.model.js';
import Payment from '../models/sql/Payment.model.js';
import { conSistema } from '../db/contextoRls.js';
import { anotarElCobroDelContrato, type ResultadoDelCobro } from './quotePayment.js';
import { disponibleDesdeDeUnCobro } from './liberacionDeSaldo.js';

/**
 * Spec 009, T6: al terminar un contrato, lo que cobra quien trabajó se acredita en SU SALDO, sea de un lugar o de varios, con la fecha desde la que
 * se puede retirar (`disponibleDesde`, la regla de siempre de `pagableDesde`). Antes, con un solo lugar quedaba «pendiente» fuera del saldo hasta que
 * el equipo le transfería a mano («Pagos a trabajadores»). La única salida de esa plata es un retiro que pide el trabajador.
 *
 * Lo usan los dos cierres (las dos partes confirman, y la confirmación automática). Recién con el cobro acreditado (o si ya estaba, o si no había
 * nada que cobrar) el contrato pasa a `paymentStatus: 'completed'` y su pago, si todavía esperaba la salida (`held_escrow`, `confirmed_for_payout`),
 * a `completed`, como lo dejaba «Marcar como pagado»: si la acreditación falla, el contrato queda en `pending_payout` y se ve en el listado
 * de lo que espera (no hay fallo silencioso con plata adentro).
 */
export async function acreditarElCobroAlTerminar(p: {
  contract: any;
  payment: any;
  job: { id: string; title?: string | null; maxWorkers?: number | null; price?: unknown } | null;
  monto: number;
}): Promise<ResultadoDelCobro> {
  const variosLugares = (Number(p.job?.maxWorkers) || 1) > 1;
  const resultado = await anotarElCobroDelContrato({
    userId: String(p.contract.doerId),
    contractId: String(p.contract.id),
    monto: p.monto,
    descripcion: `Cobro por el trabajo «${p.job?.title || 'Contrato'}»`,
    alSaldo: true,
    metadata: {
      jobId: p.job ? String(p.job.id) : String(p.contract.jobId),
      ...(p.job?.title ? { jobTitle: p.job.title } : {}),
      disponibleDesde: disponibleDesdeDeUnCobro(p.contract, p.payment),
      ...(variosLugares
        ? { isMultiWorker: true, totalWorkers: p.job?.maxWorkers, percentageOfBudget: p.contract.percentageOfBudget || (p.monto / (Number(p.job?.price) || p.monto) * 100) }
        : {}),
    },
  });
  await conSistema(async () => {
    await Contract.update({ paymentStatus: 'completed' } as any, { where: { id: String(p.contract.id) } as any });
    await Payment.update({ status: 'completed' } as any, { where: { contractId: String(p.contract.id), status: { [Op.in]: ['held_escrow', 'confirmed_for_payout'] } } as any });
  });
  p.contract.paymentStatus = 'completed';
  return resultado;
}
