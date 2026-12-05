/**
 * Un pago hecho con el SALDO de DOAPP (pedido del dueño, 2026-12-05): el panel tiene que distinguirlo de una transferencia o de Mercado Pago, y la historia
 * tiene que decir cuánto saldo tenía la persona ANTES de pagar y cuánto le quedó DESPUÉS.
 *
 * De dónde sale: pagar con saldo descuenta primero (un asiento del libro de saldos, con el saldo de antes y el de después) y recién entonces crea el pago
 * (`payment_method = 'balance'`). Ese asiento y ese pago no están atados por un id: se emparejan por persona, trabajo, monto y cercanía en el tiempo
 * (`emparejarSaldos`). Una sola regla, la usan la lista de Pagos, el detalle, la línea de tiempo y los «Detalles del pago» de la publicación.
 */

export interface SaldoDelPago {
  /** El saldo que tenía la persona justo antes de pagar (pesos). */
  antes: number;
  /** Lo que se descontó (pesos, positivo). */
  descontado: number;
  /** El saldo que le quedó justo después (pesos). */
  despues: number;
  /** Cuándo se descontó (ISO). */
  cuando: string | null;
}

/** Un descuento del libro de saldos hecho para pagar una publicación. */
export interface MovimientoDeSaldo {
  id: string;
  userId: string;
  /** El trabajo que se pagó, si el asiento lo dice. */
  jobId: string | null;
  /** Lo descontado, en positivo. */
  monto: number;
  antes: number;
  despues: number;
  cuando: Date | string;
}

/** El pago que se quiere emparejar con su descuento. */
export interface PagoParaEmparejar {
  id: string;
  payerId: string;
  amount: number | string;
  jobId?: string | null;
  createdAt: Date | string;
}

/** Cuánto pueden distar el descuento y la creación del pago (en la práctica son milisegundos: primero se descuenta y enseguida se crea el pago). */
export const VENTANA_DEL_DESCUENTO_MS = 10 * 60_000;

/** El método guardado (`balance`) o el rótulo que ya armó la lista («Saldo de DOAPP»). */
export function pagadoConSaldo(metodo: unknown): boolean {
  const clave = String(metodo ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
  return clave === 'balance' || clave === 'saldo' || clave === 'saldo_de_doapp';
}

const r2 = (n: number): number => Math.round(n * 100) / 100;
const aMs = (d: Date | string): number => new Date(d).getTime();
const aIso = (d: Date | string): string | null => {
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
};

/** «$1.234,50», igual en el servidor y en las pantallas. */
export function pesosDelSaldo(n: number): string {
  return `$${Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** La frase para el historial: neutra, sirve para el equipo y para quien pagó. */
export function textoDelSaldoDelPago(s: SaldoDelPago): string {
  return `Tenía ${pesosDelSaldo(s.antes)} de saldo, se descontaron ${pesosDelSaldo(s.descontado)} y le quedaron ${pesosDelSaldo(s.despues)}.`;
}

/** Los `metadata.origen` de los descuentos con que se paga algo dentro de la app (una publicación, un aumento de precio): lo que el historial de saldo marca como «pago con saldo». */
export const ORIGENES_DE_PAGO_CON_SALDO = ['publicacion_con_saldo', 'aumento_de_precio'] as const;

/** ¿Este asiento del libro es un pago hecho con el saldo? (Para el historial de la propia persona: dice el saldo de antes y de después.) */
export function esUnPagoConSaldo(metadata: unknown): boolean {
  const origen = (metadata as { origen?: unknown } | null | undefined)?.origen;
  return typeof origen === 'string' && (ORIGENES_DE_PAGO_CON_SALDO as readonly string[]).includes(origen);
}

/** «Saldo antes: $900.000,00 → después: $885.000,00», la línea de un pago con saldo en el historial de la persona. */
export function textoDelSaldoAntesYDespues(antes: number, despues: number): string {
  return `Saldo antes: ${pesosDelSaldo(antes)} → después: ${pesosDelSaldo(despues)}`;
}

/** Lo que se dice cuando el pago es con saldo pero no se encuentra el asiento (datos viejos): nunca se inventa un saldo. */
export const SALDO_SIN_ASIENTO = 'Se pagó con el saldo de DOAPP, pero no se encontró el asiento que dice cuánto saldo había antes y después.';

/**
 * Empareja cada pago con saldo con el descuento que lo pagó. Un descuento sirve para un solo pago. Gana el más cercano en el tiempo entre los de la misma
 * persona, el mismo monto (al centavo) y el mismo trabajo (si los dos lo saben). Un pago sin descuento no sale en el resultado.
 */
export function emparejarSaldos(pagos: PagoParaEmparejar[], movimientos: MovimientoDeSaldo[]): Map<string, SaldoDelPago> {
  const resultado = new Map<string, SaldoDelPago>();
  const usados = new Set<string>();
  const ordenados = [...pagos].sort((a, b) => aMs(a.createdAt) - aMs(b.createdAt));
  for (const pago of ordenados) {
    const monto = r2(Number(pago.amount));
    let elegido: MovimientoDeSaldo | null = null;
    let distancia = Number.POSITIVE_INFINITY;
    for (const m of movimientos) {
      if (usados.has(String(m.id))) continue;
      if (String(m.userId) !== String(pago.payerId)) continue;
      if (Math.abs(r2(m.monto) - monto) > 0.01) continue;
      if (m.jobId && pago.jobId && String(m.jobId) !== String(pago.jobId)) continue;
      const dist = Math.abs(aMs(m.cuando) - aMs(pago.createdAt));
      if (!(dist <= VENTANA_DEL_DESCUENTO_MS) || dist >= distancia) continue;
      elegido = m;
      distancia = dist;
    }
    if (!elegido) continue;
    usados.add(String(elegido.id));
    resultado.set(String(pago.id), { antes: r2(elegido.antes), descontado: r2(elegido.monto), despues: r2(elegido.despues), cuando: aIso(elegido.cuando) });
  }
  return resultado;
}
