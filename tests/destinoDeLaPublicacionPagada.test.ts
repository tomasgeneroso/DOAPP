import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import { destinoDeLaPublicacionPagada, aumentoPagadoSeAplicaSolo } from '../shared/jobs/destinoDeLaPublicacionPagada.js';

/** Spec 008, D14: una sola regla para adónde va una publicación pagada. */
describe('destinoDeLaPublicacionPagada', () => {
  it('Mercado Pago verificado y el freno apagado: publicada', () => {
    expect(destinoDeLaPublicacionPagada({ medio: 'mercadopago', frenoEncendido: false })).toBe('open');
  });
  it('otro medio (transferencia, Binance, saldo): pendiente de aprobación aunque el freno esté apagado', () => {
    expect(destinoDeLaPublicacionPagada({ medio: 'otro', frenoEncendido: false })).toBe('pending_approval');
  });
  it('con el freno encendido, todas esperan: también Mercado Pago', () => {
    expect(destinoDeLaPublicacionPagada({ medio: 'mercadopago', frenoEncendido: true })).toBe('pending_approval');
    expect(destinoDeLaPublicacionPagada({ medio: 'otro', frenoEncendido: true })).toBe('pending_approval');
  });
  it('el aumento de precio sigue la misma regla', () => {
    expect(aumentoPagadoSeAplicaSolo({ medio: 'mercadopago', frenoEncendido: false })).toBe(true);
    expect(aumentoPagadoSeAplicaSolo({ medio: 'mercadopago', frenoEncendido: true })).toBe(false);
    expect(aumentoPagadoSeAplicaSolo({ medio: 'otro', frenoEncendido: false })).toBe(false);
  });

  it('ningún lugar del servidor lee el módulo de aprobación con «encendido» por defecto (el freno arranca apagado)', () => {
    const lugares = ['server/routes/payments.ts', 'server/routes/jobs.ts', 'server/services/aumentoDePrecio.ts', 'server/services/creditoDePublicacion.ts', 'server/services/publicacionPagada.ts'];
    for (const archivo of lugares) {
      const codigo = readFileSync(join(process.cwd(), archivo), 'utf8');
      expect([archivo, /moduloActivo\(\s*MODULO_APROBACION_DE_PUBLICACIONES\s*,\s*true\s*\)/.test(codigo)]).toEqual([archivo, false]);
    }
    const semilla = readFileSync(join(process.cwd(), 'server/routes/admin/modules.ts'), 'utf8').split('moduleId: MODULO_APROBACION_DE_PUBLICACIONES')[1].split('}')[0];
    expect(semilla).toContain('isActive: false');
  });
});
