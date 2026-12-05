import { Op } from 'sequelize';
import BalanceTransaction from '../models/sql/BalanceTransaction.model.js';
import { conSistema } from '../db/contextoRls.js';
import {
  VENTANA_DEL_DESCUENTO_MS,
  emparejarSaldos,
  pagadoConSaldo,
  type MovimientoDeSaldo,
  type SaldoDelPago,
} from '../../shared/pagos/saldoDelPago.js';

/** Un pago tal como lo necesita esta cuenta (lo que ya trae la fila del pago). */
export interface PagoConMetodo {
  id: string | number;
  payerId?: string | null;
  amount: number | string;
  createdAt: Date | string;
  paymentMethod?: string | null;
  jobId?: string | null;
}

/** El origen que escribe `pagarPublicacionConSaldo` en el asiento del descuento (`services/creditoDePublicacion.ts`). */
export const ORIGEN_DEL_DESCUENTO_DE_PUBLICACION = 'publicacion_con_saldo';

/**
 * Para cada pago hecho con saldo, el saldo que había ANTES de pagar y el que quedó DESPUÉS (regla única: `shared/pagos/saldoDelPago.ts`).
 * Una sola consulta al libro para todos los pagos de la página (no una por fila). Un pago que no es con saldo, o cuyo asiento no aparece, no sale en el
 * resultado: la pantalla dice entonces que falta el asiento, nunca inventa un número.
 *
 * Lo pide el panel de administración y la pantalla de quien pagó: lee asientos de otras personas, así que va como sistema (como las demás lecturas de
 * administración sobre el libro).
 */
export async function saldosDePagos(pagos: PagoConMetodo[]): Promise<Map<string, SaldoDelPago>> {
  const conSaldo = pagos.filter((p) => pagadoConSaldo(p.paymentMethod) && p.payerId);
  if (conSaldo.length === 0) return new Map();

  const tiempos = conSaldo.map((p) => new Date(p.createdAt).getTime()).filter((t) => Number.isFinite(t));
  if (tiempos.length === 0) return new Map();
  const desde = new Date(Math.min(...tiempos) - VENTANA_DEL_DESCUENTO_MS);
  const hasta = new Date(Math.max(...tiempos) + VENTANA_DEL_DESCUENTO_MS);

  const filas: any[] = await conSistema(() =>
    BalanceTransaction.findAll({
      where: {
        userId: { [Op.in]: [...new Set(conSaldo.map((p) => String(p.payerId)))] },
        type: 'adjustment',
        metadata: { origen: ORIGEN_DEL_DESCUENTO_DE_PUBLICACION },
        createdAt: { [Op.between]: [desde, hasta] },
      } as any,
      attributes: ['id', 'userId', 'amount', 'balanceBefore', 'balanceAfter', 'metadata', 'createdAt'],
      order: [['createdAt', 'ASC']],
      raw: true,
    }),
  );

  const movimientos: MovimientoDeSaldo[] = filas.map((f) => ({
    id: String(f.id),
    userId: String(f.userId),
    jobId: f.metadata?.jobId ? String(f.metadata.jobId) : null,
    monto: Math.abs(Number(f.amount)),
    antes: Number(f.balanceBefore),
    despues: Number(f.balanceAfter),
    cuando: f.createdAt,
  }));

  return emparejarSaldos(
    conSaldo.map((p) => ({ id: String(p.id), payerId: String(p.payerId), amount: p.amount, jobId: p.jobId ?? null, createdAt: p.createdAt })),
    movimientos,
  );
}

/** El de un solo pago. */
export async function saldoDeUnPago(pago: PagoConMetodo): Promise<SaldoDelPago | null> {
  return (await saldosDePagos([pago])).get(String(pago.id)) ?? null;
}
