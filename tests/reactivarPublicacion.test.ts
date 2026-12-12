import { describe, it, expect } from '@jest/globals';
import { reactivarRequiereRevision } from '../shared/jobs/reactivarPublicacion';

/** D-M05 (dueño, 2026-12-12): sin cambios, pagada y con la fecha vigente, reactivar no pasa por moderación; si no, sí. */
describe('reactivar una publicación pausada (D-M05)', () => {
  const ahora = new Date('2026-12-12T12:00:00Z');
  const base = { moduloDeAprobacionActivo: true, pausadaPorAdmin: false, conCambiosSinRevisar: false, pagada: true, inicio: '2026-12-20T12:00:00Z' };

  it('pagada, sin cambios y con la fecha vigente: vuelve publicada (aunque nunca la haya revisado un administrador)', () => {
    expect(reactivarRequiereRevision(base, ahora)).toBe(false);
  });
  it('sin pagar (a cotizar), con cambios, pausada por un admin o con la fecha vencida: a revisión', () => {
    expect(reactivarRequiereRevision({ ...base, pagada: false }, ahora)).toBe(true);
    expect(reactivarRequiereRevision({ ...base, conCambiosSinRevisar: true }, ahora)).toBe(true);
    expect(reactivarRequiereRevision({ ...base, pausadaPorAdmin: true }, ahora)).toBe(true);
    expect(reactivarRequiereRevision({ ...base, inicio: '2026-12-12T11:59:59Z' }, ahora)).toBe(true);
  });
  it('con el módulo de aprobación apagado no hay revisión', () => {
    expect(reactivarRequiereRevision({ ...base, moduloDeAprobacionActivo: false, pagada: false }, ahora)).toBe(false);
  });
});
