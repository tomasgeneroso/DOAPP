import { MERCADO_PAGO } from '../constants/bancos.js';

/**
 * Lo que cuesta retirar el saldo, según adónde va la plata (spec 009, C1 y P2 del 2026-12-26). La comisión sale del monto que se retira, nunca
 * se suma: la persona pide $X, se le descuenta la comisión y le llega el neto. Una sola regla para el servidor (la guarda en el retiro), la web y
 * la app (la muestran antes de confirmar).
 *
 * - Cuenta de Mercado Pago: $0 (de Mercado Pago a Mercado Pago no tiene costo).
 * - Cualquier otro banco o billetera: 1,2 % fijo.
 * - Binance: la comisión de la red, que se consulta a Binance al cotizar y llega ya pasada a pesos (T22).
 */
export const COMISION_RETIRO_A_BANCO = 0.012;

export type MedioDelRetiro = { medio: 'mercado_pago' } | { medio: 'banco' } | { medio: 'binance'; comisionDeRed: number };

export interface ComisionDelRetiro {
  monto: number;
  comision: number;
  neto: number;
}

/** La comisión de la red de Binance es igual o mayor que el monto: no queda nada por mandar. */
export class RetiroQueNoCubreLaComision extends Error {
  readonly code = 'RETIRO_NO_CUBRE_LA_COMISION';
  constructor(readonly monto: number, readonly comision: number) {
    super(`La comisión del retiro ($${comision}) es igual o mayor que el monto ($${monto}).`);
    this.name = 'RetiroQueNoCubreLaComision';
  }
}

const aCentavos = (n: number) => Math.round(n * 100);
const finitoNoNegativo = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

/** Monto, comisión y neto, todo al centavo. El neto es exactamente monto − comisión (se cuenta en centavos para no perder uno al redondear). */
export function comisionDelRetiro(monto: number, destino: MedioDelRetiro): ComisionDelRetiro {
  if (!finitoNoNegativo(monto) || aCentavos(monto) < 1) throw new RangeError('El monto del retiro tiene que ser de al menos un centavo.');
  const montoC = aCentavos(monto);

  let comisionC: number;
  switch (destino?.medio) {
    case 'mercado_pago':
      comisionC = 0;
      break;
    case 'banco':
      comisionC = Math.round(montoC * COMISION_RETIRO_A_BANCO);
      break;
    case 'binance':
      if (!finitoNoNegativo(destino.comisionDeRed)) throw new RangeError('La comisión de la red de Binance no es un número válido.');
      comisionC = aCentavos(destino.comisionDeRed);
      break;
    default:
      throw new RangeError('Medio de retiro desconocido.');
  }
  if (comisionC >= montoC) throw new RetiroQueNoCubreLaComision(montoC / 100, comisionC / 100);
  return { monto: montoC / 100, comision: comisionC / 100, neto: (montoC - comisionC) / 100 };
}

/**
 * Qué medio es un destino guardado (banco o billetera elegido de la lista): Mercado Pago por su nombre, cualquier otro es «banco». Binance no
 * sale de acá: es un destino propio (red y dirección), que arma T22.
 */
export function medioDelDestino(destino: { bankName?: unknown }): 'mercado_pago' | 'banco' {
  return String(destino?.bankName ?? '').trim().toLowerCase() === MERCADO_PAGO.toLowerCase() ? 'mercado_pago' : 'banco';
}
