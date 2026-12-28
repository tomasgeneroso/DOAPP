import { describe, it, expect } from '@jest/globals';
import {
  COMISION_RETIRO_A_BANCO,
  comisionDelRetiro,
  medioDelDestino,
  RetiroQueNoCubreLaComision,
} from '../shared/pagos/comisionDelRetiro';

/** Spec 009, T19: lo que cuesta retirar según adónde va la plata (C1 y P2 del 2026-12-26). */
describe('comisión del retiro', () => {
  it('a una cuenta de Mercado Pago no cuesta nada', () => {
    expect(comisionDelRetiro(10_000, { medio: 'mercado_pago' })).toEqual({ monto: 10_000, comision: 0, neto: 10_000 });
  });

  it('a otra cuenta bancaria es el 1,2 % fijo', () => {
    expect(COMISION_RETIRO_A_BANCO).toBe(0.012);
    expect(comisionDelRetiro(10_000, { medio: 'banco' })).toEqual({ monto: 10_000, comision: 120, neto: 9_880 });
  });

  it('a Binance es la comisión de la red que se le pasa, ya en pesos', () => {
    expect(comisionDelRetiro(10_000, { medio: 'binance', comisionDeRed: 1_350.5 })).toEqual({ monto: 10_000, comision: 1_350.5, neto: 8_649.5 });
  });

  it('redondea la comisión al centavo y el neto es exactamente lo que queda', () => {
    const r = comisionDelRetiro(1_234.57, { medio: 'banco' }); // 14,81484 → 14,81
    expect(r).toEqual({ monto: 1_234.57, comision: 14.81, neto: 1_219.76 });
    expect(Math.round((r.comision + r.neto) * 100)).toBe(Math.round(r.monto * 100));
    // 1,2 % de $1.020,83 es 12,24996: se redondea al centavo más cercano, 12,25.
    expect(comisionDelRetiro(1_020.83, { medio: 'banco' }).comision).toBe(12.25);
  });

  it('un monto chico se acepta (sin mínimo, C5) y la comisión puede redondear a cero', () => {
    expect(comisionDelRetiro(0.4, { medio: 'banco' })).toEqual({ monto: 0.4, comision: 0, neto: 0.4 });
    expect(comisionDelRetiro(1, { medio: 'banco' })).toEqual({ monto: 1, comision: 0.01, neto: 0.99 });
    expect(comisionDelRetiro(500, { medio: 'mercado_pago' })).toEqual({ monto: 500, comision: 0, neto: 500 });
  });

  it('si la comisión de la red se come todo el monto, no hay retiro (nunca un neto de cero o negativo)', () => {
    expect(() => comisionDelRetiro(1_000, { medio: 'binance', comisionDeRed: 1_000 })).toThrow(RetiroQueNoCubreLaComision);
    expect(() => comisionDelRetiro(1_000, { medio: 'binance', comisionDeRed: 1_500 })).toThrow(RetiroQueNoCubreLaComision);
  });

  it('rechaza montos y comisiones que no son números válidos', () => {
    for (const m of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, 0.001]) expect(() => comisionDelRetiro(m, { medio: 'banco' })).toThrow(RangeError);
    for (const c of [-1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => comisionDelRetiro(1_000, { medio: 'binance', comisionDeRed: c })).toThrow(RangeError);
    expect(() => comisionDelRetiro(1_000, { medio: 'otro' } as never)).toThrow(RangeError);
  });
});

describe('qué medio es cada destino', () => {
  it('Mercado Pago se reconoce por el nombre elegido de la lista, sin importar mayúsculas ni espacios', () => {
    for (const n of ['Mercado Pago', 'mercado pago', '  MERCADO PAGO ']) expect(medioDelDestino({ bankName: n })).toBe('mercado_pago');
  });

  it('cualquier otro banco o billetera es «banco» (P2)', () => {
    for (const n of ['Banco Nación', 'Ualá', 'Lemon', 'Otro', 'MP', '', undefined]) expect(medioDelDestino({ bankName: n })).toBe('banco');
  });
});
