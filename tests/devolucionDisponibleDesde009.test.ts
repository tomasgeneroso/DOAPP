import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { devolucionDisponibleDesde, disponibleDesdeDeUnCobro } from '../server/services/liberacionDeSaldo.js';
import { PAGO_TRABAJADOR_RETENCION_DIAS } from '../shared/constants/policies.js';

/**
 * Spec 009, T13 (C2 y P1): desde cuándo se puede retirar una devolución al saldo.
 *   - Si el trabajo terminó: la misma fecha que tendría el cobro del trabajador (C2), porque el cliente todavía puede reclamar.
 *   - Si no terminó (cancelación, reclamo, devolución desde el panel): la posterior entre el fin pactado más los días de reclamo y la liberación
 *     de Mercado Pago (P1). Un pago que no es de Mercado Pago no espera ninguna liberación, pero sí el plazo de reclamo.
 */
const DIA = 86_400_000;
const AHORA = new Date('2026-10-17T12:00:00Z');
const en = (dias: number) => new Date(AHORA.getTime() + dias * DIA);
const R = PAGO_TRABAJADOR_RETENCION_DIAS;

describe('009 T13 · devolucionDisponibleDesde', () => {
  const previo = process.env.PAYMENT_RELEASE_DAYS;
  beforeEach(() => { process.env.PAYMENT_RELEASE_DAYS = '10'; });
  afterEach(() => { if (previo === undefined) delete process.env.PAYMENT_RELEASE_DAYS; else process.env.PAYMENT_RELEASE_DAYS = previo; });

  const mp = (aprobadoHace: number, extra: Record<string, unknown> = {}) => ({ paymentMethod: 'mercadopago', approvedAt: en(-aprobadoHace), ...extra });

  it('Mercado Pago, contrato sin terminar: manda el fin pactado + días de reclamo cuando es posterior a la liberación', () => {
    const r = devolucionDisponibleDesde({ contrato: { status: 'in_progress', endDate: en(20) }, pago: mp(1), ahora: AHORA });
    expect(r).toBe(en(20 + R).toISOString());
  });

  it('Mercado Pago, contrato sin terminar: manda la liberación cuando es posterior al plazo de reclamo', () => {
    const r = devolucionDisponibleDesde({ contrato: { status: 'ready', endDate: en(-R - 1) }, pago: mp(0, { moneyReleaseDate: en(9) }), ahora: AHORA });
    expect(r).toBe(en(9).toISOString());
  });

  it('transferencia y saldo: no esperan a Mercado Pago, sí el plazo de reclamo', () => {
    for (const paymentMethod of ['bank_transfer', 'balance']) {
      const pago = { paymentMethod, approvedAt: en(-1) };
      expect([paymentMethod, devolucionDisponibleDesde({ contrato: { status: 'in_progress', endDate: en(3) }, pago, ahora: AHORA })]).toEqual([paymentMethod, en(3 + R).toISOString()]);
      expect([paymentMethod, devolucionDisponibleDesde({ contrato: { status: 'cancelled', endDate: en(-R - 5) }, pago, ahora: AHORA })]).toEqual([paymentMethod, undefined]);
    }
  });

  it('sin contrato (publicación): cuenta desde el fin del trabajo publicado', () => {
    expect(devolucionDisponibleDesde({ trabajo: { endDate: en(5) }, pago: mp(2), ahora: AHORA })).toBe(en(5 + R).toISOString());
    expect(devolucionDisponibleDesde({ trabajo: { endDate: en(-30) }, pago: mp(2), ahora: AHORA })).toBe(en(8).toISOString());
    expect(devolucionDisponibleDesde({ trabajo: { endDate: en(-30) }, pago: { paymentMethod: 'bank_transfer' }, ahora: AHORA })).toBeUndefined();
  });

  it('sin fecha de fin: solo la liberación de Mercado Pago (y nada si no es de Mercado Pago)', () => {
    expect(devolucionDisponibleDesde({ pago: mp(3), ahora: AHORA })).toBe(en(7).toISOString());
    expect(devolucionDisponibleDesde({ pago: { paymentMethod: 'bank_transfer' }, ahora: AHORA })).toBeUndefined();
    expect(devolucionDisponibleDesde({ pago: null, ahora: AHORA })).toBeUndefined();
  });

  it('trabajo terminado: la misma fecha que el cobro del trabajador (C2)', () => {
    const contrato = { status: 'completed', endDate: en(-2), completedAt: en(-1), clientConfirmedAt: en(-1) };
    const pago = mp(5);
    expect(devolucionDisponibleDesde({ contrato, pago, ahora: AHORA })).toBe(disponibleDesdeDeUnCobro(contrato, pago, AHORA));
    expect(devolucionDisponibleDesde({ contrato, pago, ahora: AHORA })).toBe(en(-1 + R).toISOString());
  });

  it('el contrato manda sobre el trabajo publicado (un aplazamiento ya movió su fecha de fin)', () => {
    expect(devolucionDisponibleDesde({ contrato: { status: 'in_progress', endDate: en(12) }, trabajo: { endDate: en(2) }, pago: { paymentMethod: 'balance' }, ahora: AHORA })).toBe(en(12 + R).toISOString());
  });
});
