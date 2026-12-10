/**
 * Qué dicen los comprobantes de pago (el PDF que se genera al aprobar un pago de quien contrata y al pagarle a quien trabajó).
 *
 * Pedido del dueño (2026-12-10): «verificar que el checkout y el comprobante apliquen la misma regla» que los Términos 7.3 y 7.16. La regla:
 *  - quien contrata paga el precio del trabajo MÁS la comisión de DOAPP (salvo exención), el IVA de esa comisión y el costo de procesamiento de la pasarela con su IVA;
 *  - quien trabaja recibe SIEMPRE el precio íntegro (`server/services/payoutAmount.ts`); lo único que lo baja es lo devuelto por un reclamo parcial.
 *
 * Antes el comprobante de quien trabajó restaba la comisión de su cobro (`allocatedAmount - commission`) y el de quien contrató mostraba la comisión como un descuento
 * (`-$…`) y después el total sin restarla. Con la comisión en 0 (beta) no se notaba; el día que rige la tasa, el comprobante habría contradicho los Términos.
 *
 * Este módulo solo ARMA los renglones; no mueve plata ni lee la base.
 */

export const IVA_DEL_COMPROBANTE = 0.21;

export interface RenglonDelComprobante {
  rotulo: string;
  /** Con signo: lo que se suma va en positivo, lo que se descuenta en negativo. */
  monto: number;
}

export interface DatosDelComprobanteDelCliente {
  /** Lo que pagó, todo junto (`payments.amount`). */
  total: number;
  /** Comisión de DOAPP sin IVA (`payments.platform_fee`). 0 durante la beta o con exención. */
  comision: number;
  /** Tasa con que se calculó (en %), o `null` si no se sabe. */
  tasaDeComision: number | null;
  /** Costo de procesamiento cobrado SIN IVA (`payments.processing_charge`); `null` en pagos viejos o con saldo. */
  procesamientoSinIva: number | null;
}

export interface ComprobanteDelCliente {
  /** Lo que queda de restar al total la comisión, su IVA y el procesamiento: el precio del trabajo (o del servicio). */
  precio: number;
  /** Lo que se SUMA al precio, en el orden en que se explica. Nunca lleva importes en cero salvo la comisión (para decir que no se cobró). */
  suma: RenglonDelComprobante[];
  nota: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const numero = (n: unknown): number => {
  const v = Number(n);
  return Number.isFinite(v) ? v : 0;
};

/**
 * Descompone lo que pagó quien contrata. La cuenta cierra siempre: precio + lo que suma = total (si el pago no trae procesamiento, el resto es precio).
 */
export function armarComprobanteDelCliente(d: DatosDelComprobanteDelCliente): ComprobanteDelCliente {
  const total = r2(numero(d.total));
  const comision = r2(Math.max(0, numero(d.comision)));
  const ivaDeLaComision = r2(comision * IVA_DEL_COMPROBANTE);
  const procesamiento = d.procesamientoSinIva == null ? 0 : r2(Math.max(0, numero(d.procesamientoSinIva)) * (1 + IVA_DEL_COMPROBANTE));
  const precio = r2(total - comision - ivaDeLaComision - procesamiento);

  const tasa = d.tasaDeComision != null && numero(d.tasaDeComision) > 0 ? ` (${r2(numero(d.tasaDeComision))} %)` : '';
  const suma: RenglonDelComprobante[] = [];
  suma.push({
    rotulo: comision > 0 ? `Comisión de DOAPP${tasa}` : 'Comisión de DOAPP (sin comisión en este pago)',
    monto: comision,
  });
  if (ivaDeLaComision > 0) suma.push({ rotulo: 'IVA (21 %) sobre la comisión', monto: ivaDeLaComision });
  if (procesamiento > 0) suma.push({ rotulo: 'Costo de procesamiento del pago, con IVA', monto: procesamiento });

  return { precio, suma, nota: NOTA_DEL_COMPROBANTE_DEL_CLIENTE };
}

export const NOTA_DEL_COMPROBANTE_DEL_CLIENTE =
  'La comisión, el IVA y el costo de procesamiento los paga quien contrata y se suman al precio del trabajo. Quien trabaja recibe el precio íntegro.';

export const NOTA_DEL_COMPROBANTE_DEL_TRABAJADOR =
  'La comisión de DOAPP, el IVA y el costo de procesamiento del pago los pagó quien contrató: no se descuentan de este cobro. Solo baja lo que se haya devuelto a quien contrató por un reclamo.';

export interface ComprobanteDelTrabajador {
  /** Lo que se le paga: su parte del precio menos lo devuelto por un reclamo parcial. */
  total: number;
  /** Renglones que RESTAN al precio (solo lo devuelto, si hubo). */
  resta: RenglonDelComprobante[];
  nota: string;
}

export function armarComprobanteDelTrabajador(d: { parte: number; devueltoAQuienContrato: number }): ComprobanteDelTrabajador {
  const parte = r2(numero(d.parte));
  const devuelto = r2(Math.max(0, numero(d.devueltoAQuienContrato)));
  const resta: RenglonDelComprobante[] = devuelto > 0 ? [{ rotulo: 'Devuelto a quien contrató por un reclamo', monto: -devuelto }] : [];
  return { total: Math.max(0, r2(parte - devuelto)), resta, nota: NOTA_DEL_COMPROBANTE_DEL_TRABAJADOR };
}
