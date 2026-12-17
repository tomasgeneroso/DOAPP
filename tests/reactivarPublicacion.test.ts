import { describe, it, expect } from '@jest/globals';
import { reactivarRequiereRevision } from '../shared/jobs/reactivarPublicacion';

/** D-M05 (dueño, 2026-12-12): sin cambios, ya publicada (moderada una vez) y con la fecha vigente, reactivar no pasa por moderación; si no, sí. */
describe('reactivar una publicación pausada (D-M05)', () => {
  const ahora = new Date('2026-12-12T12:00:00Z');
  const base = { moduloDeAprobacionActivo: true, pausadaPorAdmin: false, conCambiosSinRevisar: false, yaPublicada: true, inicio: '2026-12-20T12:00:00Z' };

  it('ya publicada, sin cambios y con la fecha vigente: vuelve publicada, esté pagada o sea a cotizar', () => {
    expect(reactivarRequiereRevision(base, ahora)).toBe(false);
  });
  it('nunca publicada (estaba en revisión al pausarla), con cambios, pausada por un admin o con la fecha vencida: a revisión', () => {
    expect(reactivarRequiereRevision({ ...base, yaPublicada: false }, ahora)).toBe(true);
    expect(reactivarRequiereRevision({ ...base, conCambiosSinRevisar: true }, ahora)).toBe(true);
    expect(reactivarRequiereRevision({ ...base, pausadaPorAdmin: true }, ahora)).toBe(true);
    expect(reactivarRequiereRevision({ ...base, inicio: '2026-12-12T11:59:59Z' }, ahora)).toBe(true);
  });
  it('con el módulo de aprobación apagado no hay revisión por la fecha ni por no haber estado publicada', () => {
    expect(reactivarRequiereRevision({ ...base, moduloDeAprobacionActivo: false, yaPublicada: false }, ahora)).toBe(false);
    expect(reactivarRequiereRevision({ ...base, moduloDeAprobacionActivo: false, inicio: '2026-12-12T11:59:59Z' }, ahora)).toBe(false);
  });
  it('spec 008: pausada por un administrador, o que esperaba aprobación / se editó en pausa, va a revisión AUNQUE el freno esté apagado', () => {
    expect(reactivarRequiereRevision({ ...base, moduloDeAprobacionActivo: false, pausadaPorAdmin: true }, ahora)).toBe(true);
    expect(reactivarRequiereRevision({ ...base, moduloDeAprobacionActivo: false, conCambiosSinRevisar: true }, ahora)).toBe(true);
  });
});
