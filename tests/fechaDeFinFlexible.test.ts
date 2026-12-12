import { describe, it, expect } from '@jest/globals';
import { AVISO_FIN_FLEXIBLE, puedeVolverAPublicarse, seCancelaPorFaltaDeFin } from '../shared/jobs/fechaDeFinFlexible.js';

const ahora = new Date('2026-12-12T12:00:00Z');
const enHoras = (h: number) => new Date(ahora.getTime() + h * 3_600_000);

describe('«No lo sé aún» en la fecha de fin', () => {
  it('el aviso dice que se arregla con el trabajador, el plazo y qué pasa si no', () => {
    expect(AVISO_FIN_FLEXIBLE).toContain('trabajador');
    expect(AVISO_FIN_FLEXIBLE).toContain('24 horas antes del inicio');
    expect(AVISO_FIN_FLEXIBLE).toContain('se cancela sola');
    expect(AVISO_FIN_FLEXIBLE).toContain('fecha u hora nueva');
  });

  it('se cancela sola sin fecha de fin a menos de 24 h del inicio', () => {
    expect(seCancelaPorFaltaDeFin({ startDate: enHoras(23), endDate: null, endDateFlexible: true }, ahora)).toBe(true);
    expect(seCancelaPorFaltaDeFin({ startDate: enHoras(25), endDate: null, endDateFlexible: true }, ahora)).toBe(false);
    expect(seCancelaPorFaltaDeFin({ startDate: enHoras(5), endDate: enHoras(30), endDateFlexible: false }, ahora)).toBe(false);
  });

  it('vuelve a publicarse con la fecha de fin o con un inicio que deje 24 h', () => {
    expect(puedeVolverAPublicarse({ startDate: enHoras(5), endDate: enHoras(30) }, ahora)).toBe(true);
    expect(puedeVolverAPublicarse({ startDate: enHoras(5), endDate: enHoras(2) }, ahora)).toBe(false);
    expect(puedeVolverAPublicarse({ startDate: enHoras(48), endDate: null, endDateFlexible: true }, ahora)).toBe(true);
    expect(puedeVolverAPublicarse({ startDate: enHoras(10), endDate: null, endDateFlexible: true }, ahora)).toBe(false);
    expect(puedeVolverAPublicarse({ startDate: enHoras(-1), endDate: enHoras(30) }, ahora)).toBe(false);
  });
});
