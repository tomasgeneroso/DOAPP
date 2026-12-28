import { Op } from 'sequelize';
import { Contract } from '../models/sql/Contract.model.js';
import Payment from '../models/sql/Payment.model.js';
import { conSistema } from '../db/contextoRls.js';
import { anotarElCobroDelContrato, type ResultadoDelCobro } from './quotePayment.js';
import { disponibleDesdeDeUnCobro } from './liberacionDeSaldo.js';
import { avisarDelCobro } from './avisosDelCobro.js';
import { avisoDeCobroAlTerminar } from '../../shared/pagos/avisosDelCobro.js';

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
  // Spec 009, T24a: «terminó: se liquida el …», una sola vez por contrato (un reintento o un segundo cierre no lo repiten). Un aviso que falla no deshace el cobro.
  if (resultado === 'acreditado' || resultado === 'ya_estaba') {
    const disponibleDesde = disponibleDesdeDeUnCobro(p.contract, p.payment);
    await avisarDelCobro({
      userId: String(p.contract.doerId),
      prefijo: 'cobro_terminado:',
      de: String(p.contract.id),
      texto: avisoDeCobroAlTerminar({ titulo: p.job?.title, monto: p.monto, disponibleDesde }),
      relatedModel: 'Contract',
      relatedId: String(p.contract.id),
      datos: { contractId: String(p.contract.id), amount: p.monto, disponibleDesde: disponibleDesde ?? null },
    }).catch((e) => console.error('[cobroAlTerminar] no se pudo avisar el cobro', p.contract.id, e));
  }
  return resultado;
}

/** Cuánto espera un cierre antes de que el reintento lo tome: el cierre acredita en el mismo pedido, así que una marca más vieja que esto es un fallo. */
export const MINUTOS_PARA_REINTENTAR_UN_COBRO = 10;

/**
 * Spec 009, T11: los contratos terminados que siguen con la marca `pending_payout` (el cierre no pudo acreditar el cobro) se vuelven a acreditar. Corre
 * en cada vuelta de `autoConfirmContracts`. `anotarElCobroDelContrato` no acredita dos veces (si ya estaba, solo cierra la marca). Lo que no se pueda
 * acreditar tampoco acá queda con la marca y aparece en los pendientes del equipo («Cobros que no entraron al saldo», pendientesDeAdmin.ts).
 */
export async function reintentarCobrosSinAcreditar(ahora: Date = new Date()): Promise<{ acreditados: number; fallidos: number }> {
  const [{ Job }, { montoParaElTrabajador }, { logMoneyEvent }] = await Promise.all([
    import('../models/sql/Job.model.js'),
    import('./payoutAmount.js'),
    import('../utils/auditLog.js'),
  ]);
  const limite = new Date(ahora.getTime() - MINUTOS_PARA_REINTENTAR_UN_COBRO * 60000);
  const contratos: any[] = await conSistema(() =>
    Contract.findAll({ where: { status: 'completed', paymentStatus: 'pending_payout', updatedAt: { [Op.lt]: limite } } as any, limit: 100 }),
  );
  let acreditados = 0;
  let fallidos = 0;
  for (const contract of contratos) {
    try {
      const [payment, job]: any[] = await conSistema(() =>
        Promise.all([Payment.findOne({ where: { contractId: String(contract.id) } as any }), Job.findByPk(contract.jobId, { attributes: ['id', 'title', 'maxWorkers', 'price'] })]),
      );
      const monto = montoParaElTrabajador(contract, payment).neto;
      const resultado = await acreditarElCobroAlTerminar({ contract, payment, job, monto });
      acreditados++;
      if (resultado === 'acreditado' || resultado === 'anotado') {
        await logMoneyEvent({
          action: 'CONTRACT_PAYOUT_RETRY_CREDITED', actor: 'job:reintentarCobrosSinAcreditar', severity: 'high',
          description: 'Se acreditó en el reintento un cobro que el cierre del contrato no pudo acreditar', contractId: String(contract.id), userId: String(contract.doerId), monto, moneda: 'ARS',
        });
      }
    } catch (e) {
      fallidos++;
      console.error(`[reintentarCobrosSinAcreditar] el contrato ${contract.id} sigue sin acreditar:`, (e as Error).message);
    }
  }
  return { acreditados, fallidos };
}
