import { Op } from 'sequelize';
import BalanceTransaction from '../models/sql/BalanceTransaction.model.js';
import { conSistema } from '../db/contextoRls.js';
import { montoParaElTrabajador } from './payoutAmount.js';
import { pagoQueRespalda } from './liquidacionDelContrato.js';
import { armarDesgloseDelCobro, type DesgloseDelCobro, type SituacionDelRegistro } from '../../shared/pagos/desgloseDelCobro.js';
import { estadoDelCobro } from '../../shared/pagos/cobroEnEspera.js';

/**
 * El desglose del cobro de quien trabajó (informe UX 2026-12-05, hallazgo 21): de dónde sale la cifra que ve en su historial y en la ficha del contrato.
 *
 * La cuenta es la MISMA que hace el pago al trabajador (`montoParaElTrabajador`: su parte menos lo devuelto a quien contrató por un reclamo parcial); acá solo se junta con lo que
 * figura en su historial para decir, con números, si coinciden. Lee todo como sistema (el trabajador es parte del contrato pero no del pago de quien contrató) y no devuelve ni
 * nombres ni datos bancarios: solo importes. No escribe nada.
 */

interface ContratoParaElDesglose {
  id: string | number;
  doerId?: string | number | null;
  status?: string | null;
  price: number | string;
  allocatedAmount?: number | string | null;
  jobId?: string | number | null;
  job?: { publicationPaymentId?: string | number | null } | null;
}

/** El movimiento de cobro de ese contrato en el historial de quien trabaja: el terminado si existe; si no, el pendiente. */
async function movimientoDelCobro(contratoId: string, doerId: string): Promise<any | null> {
  const filas: any[] = await BalanceTransaction.findAll({
    where: { userId: doerId, relatedContractId: contratoId, type: 'payment', status: { [Op.in]: ['pending', 'completed'] } } as any,
    attributes: ['id', 'type', 'status', 'amount', 'metadata'],
    order: [['createdAt', 'ASC']],
  });
  return filas.find((f) => f.status === 'completed') ?? filas[0] ?? null;
}

/**
 * El desglose del cobro de un contrato para quien trabajó en él. `null` si todavía no hay nada que explicar (el contrato no terminó y no hay un cobro anotado) o si no se puede
 * calcular (un precio inválido no se disfraza con un cero).
 */
export async function desgloseDelCobro(contrato: ContratoParaElDesglose, movimiento?: any | null): Promise<DesgloseDelCobro | null> {
  return conSistema(async () => {
    try {
      const doerId = contrato.doerId ? String(contrato.doerId) : '';
      if (!doerId) return null;
      const registro = movimiento ?? (await movimientoDelCobro(String(contrato.id), doerId));
      const terminado = String(contrato.status) === 'completed';
      if (!registro && !terminado) return null;

      const pago = await pagoQueRespalda(contrato as any);
      const monto = montoParaElTrabajador(contrato as any, pago as any);
      const estado = registro ? estadoDelCobro(registro) : null;
      // «A liquidar» ya está registrado en el saldo (spec 009, T31): para el desglose es lo mismo que acreditado.
      const situacion: SituacionDelRegistro = estado ? (estado.clave === 'a_liquidar' ? 'en_tu_saldo' : estado.clave) : 'sin_registro';
      return armarDesgloseDelCobro({
        parte: monto.bruto,
        devueltoAQuienContrato: monto.devueltoAlCliente,
        correspondeCobrar: monto.neto,
        registrado: registro && estado ? Number(registro.amount) : null,
        situacion,
      });
    } catch {
      return null;
    }
  });
}

/** Lo mismo para quien MIRA: solo si es quien trabajó en ese contrato (a la otra parte no se le habla de «lo que te corresponde cobrar»). */
export async function desgloseParaQuienMira(contrato: ContratoParaElDesglose, quienMiraId: string | number | undefined | null): Promise<DesgloseDelCobro | null> {
  if (!quienMiraId || !contrato.doerId || String(contrato.doerId) !== String(quienMiraId)) return null;
  return desgloseDelCobro(contrato);
}
