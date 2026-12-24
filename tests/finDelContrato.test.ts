import { describe, it, expect } from '@jest/globals';
import { finDelContrato, vencePlazoDeReclamo } from '../shared/pagos/finDelContrato.js';

/** Spec 009, T2: un solo fin por contrato (`endDate`), y de él sale el plazo de reclamo (la liquidación sigue como estaba). */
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
  });
});
