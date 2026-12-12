import { describe, it, expect } from '@jest/globals';
import { puedeVolverAPublicarse } from '../shared/jobs/fechaDeFinFlexible';

/**
 * H-03 (informe del 12/12): un trabajo de Sequelize expone sus campos como getters del prototipo. La regla tiene que leerlos igual que en un
 * objeto plano; antes, `{ ...t }` los perdía y el barrido reabría lo que acababa de cancelar.
 */
class ComoUnModelo {
  private datos: Record<string, unknown>;
  constructor(datos: Record<string, unknown>) { this.datos = datos; }
  get startDate() { return this.datos.startDate as Date; }
  get endDate() { return this.datos.endDate as Date | null; }
  get endDateFlexible() { return this.datos.endDateFlexible as boolean; }
}

describe('puedeVolverAPublicarse con campos por getter (H-03)', () => {
  const ahora = new Date('2026-12-12T15:00:00Z');
  const inicio = new Date('2026-12-13T02:45:00Z'); // 12/12 23:45 en Argentina: 11 h 45 min después

  it('sin fecha de fin y a menos de 24 h: no vuelve, sea objeto plano o modelo', () => {
    expect(puedeVolverAPublicarse({ startDate: inicio, endDate: null, endDateFlexible: true }, ahora)).toBe(false);
    expect(puedeVolverAPublicarse(new ComoUnModelo({ startDate: inicio, endDate: null, endDateFlexible: true }) as any, ahora)).toBe(false);
  });

  it('con la fecha de fin cargada vuelve; con un inicio a más de 24 h también', () => {
    expect(puedeVolverAPublicarse(new ComoUnModelo({ startDate: inicio, endDate: new Date('2026-12-14T02:45:00Z'), endDateFlexible: true }) as any, ahora)).toBe(true);
    expect(puedeVolverAPublicarse(new ComoUnModelo({ startDate: new Date('2026-12-14T16:00:00Z'), endDate: null, endDateFlexible: true }) as any, ahora)).toBe(true);
  });
});
