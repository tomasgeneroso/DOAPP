import { describe, it, expect } from '@jest/globals';
import { finDelContrato, vencePlazoDeReclamo, liquidaDesde } from '../shared/pagos/finDelContrato.js';

/** Spec 009, T2: un solo fin por contrato (`endDate`), y de él salen el plazo de reclamo y la liquidación. */
describe('009 T2 · fin del contrato', () => {
  const c = { endDate: '2027-01-10T21:00:00Z' };
  it('el fin es endDate', () => {
    expect(finDelContrato(c)?.toISOString()).toBe('2027-01-10T21:00:00.000Z');
    expect(finDelContrato({})).toBeNull();
    expect(finDelContrato(null)).toBeNull();
  });
  it('las horas reales, la confirmación o la última escritura no lo mueven', () => {
    const tocado = { ...c, updatedAt: '2027-02-01T00:00:00Z', clientConfirmedAt: '2027-01-12T00:00:00Z', actualEndDate: '2027-01-13T00:00:00Z', proposedEndTime: '2027-01-13T00:00:00Z' };
    expect(vencePlazoDeReclamo(tocado, 7)?.toISOString()).toBe('2027-01-17T21:00:00.000Z');
    expect(liquidaDesde(tocado, 7)?.toISOString()).toBe('2027-01-17T21:00:00.000Z');
  });
  it('reclamo y liquidación coinciden si Mercado Pago libera antes', () => {
    expect(liquidaDesde(c, 7, '2027-01-12T00:00:00Z')?.toISOString()).toBe(vencePlazoDeReclamo(c, 7)?.toISOString());
  });
  it('manda Mercado Pago si libera después', () => {
    expect(liquidaDesde(c, 7, '2027-01-25T00:00:00Z')?.toISOString()).toBe('2027-01-25T00:00:00.000Z');
  });
  it('sin fin, solo la liberación; sin nada, null', () => {
    expect(liquidaDesde({}, 7, '2027-01-25T00:00:00Z')?.toISOString()).toBe('2027-01-25T00:00:00.000Z');
    expect(liquidaDesde({}, 7)).toBeNull();
  });
});
