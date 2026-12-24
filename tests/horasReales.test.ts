import { describe, it, expect } from '@jest/globals';
import { horasDentroDeLoPactado } from '../shared/contratos/horasReales.js';

/** Spec 009, T5 (R9): las horas reales no se salen de los días pactados (hora argentina). */
describe('009 T5 · horas reales dentro de lo pactado', () => {
  // Pactado: del 8/1 09:00 al 10/1 18:00, hora argentina.
  const pactado = { startDate: '2027-01-08T12:00:00Z', endDate: '2027-01-10T21:00:00Z' };
  const h = (inicio: string, fin: string) => horasDentroDeLoPactado({ inicio: new Date(inicio), fin: new Date(fin) }, pactado);
  it('dentro de los días pactados, aunque sea otra hora del mismo día', () => {
    expect(h('2027-01-08T11:00:00Z', '2027-01-10T23:00:00Z')).toBe(true);
    expect(h('2027-01-08T03:00:00Z', '2027-01-11T02:59:00Z')).toBe(true);
  });
  it('un día después del fin pactado, no', () => {
    expect(h('2027-01-08T12:00:00Z', '2027-01-12T21:00:00Z')).toBe(false);
  });
  it('antes del día de inicio, no', () => {
    expect(h('2027-01-07T12:00:00Z', '2027-01-10T21:00:00Z')).toBe(false);
  });
});
