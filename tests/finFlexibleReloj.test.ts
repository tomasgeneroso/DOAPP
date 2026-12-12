import { describe, it, expect } from '@jest/globals';
import { motivoDelFinFlexibleFueraDePlazo, seCancelaPorFaltaDeFin, enHoraArgentina, textoDelPlazoDelFin } from '../shared/jobs/fechaDeFinFlexible';

/** QA-006-02 con el reloj controlado: T-24h-1s, T-24h y T-24h+1s. */
describe('plazo de la fecha de fin con reloj controlado (QA-006-02)', () => {
  const inicio = new Date('2026-12-14T15:00:00.000Z'); // 12:00 en Argentina
  const vence = new Date(inicio.getTime() - 24 * 3_600_000);
  const t = { startDate: inicio, endDate: null, endDateFlexible: true };

  it('un segundo antes del vencimiento entra; en el vencimiento y un segundo después, no', () => {
    expect(motivoDelFinFlexibleFueraDePlazo(t, new Date(vence.getTime() - 1000))).toBeNull();
    expect(motivoDelFinFlexibleFueraDePlazo(t, vence)).not.toBeNull();
    expect(motivoDelFinFlexibleFueraDePlazo(t, new Date(vence.getTime() + 1000))).not.toBeNull();
    // Es la misma regla que el barrido que la cancela sola.
    for (const d of [-1000, 0, 1000]) {
      const ahora = new Date(vence.getTime() + d);
      expect(motivoDelFinFlexibleFueraDePlazo(t, ahora) !== null).toBe(seCancelaPorFaltaDeFin(t, ahora));
    }
  });

  it('con fecha de fin no hay plazo', () => {
    expect(motivoDelFinFlexibleFueraDePlazo({ ...t, endDate: new Date('2026-12-15T00:00:00Z') }, vence)).toBeNull();
  });

  it('el plazo se muestra en hora de Argentina (UTC-3), no en la del navegador o del servidor', () => {
    expect(enHoraArgentina(vence)).toBe('13/12/2026, 12:00 (hora de Argentina)');
    expect(textoDelPlazoDelFin(inicio)).toContain('13/12/2026, 12:00');
    expect(motivoDelFinFlexibleFueraDePlazo(t, vence)).toContain('14/12/2026, 12:00 (hora de Argentina)');
  });
});
