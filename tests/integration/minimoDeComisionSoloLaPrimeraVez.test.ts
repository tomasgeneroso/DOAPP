import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * El mínimo de comisión se cobra solo la primera vez (decisión del dueño, 2026-12-23, a partir del caso 18 del QA: una oferta de $12.000
 * sobre una publicación de $10.000 ya pagada cobraba otra vez el mínimo de $3.600 por $2.000 de diferencia).
 *
 * El primer pago (la publicación) lleva el mínimo. Lo que se paga después sobre una diferencia (una cotización o una oferta por encima de
 * lo pagado, un aumento de presupuesto) lleva solo el porcentaje sobre esa diferencia.
 */
jest.mock('../../server/services/platformPhase.js', () => ({
  __esModule: true,
  fechasDeFase: () => ({ betaEndsAt: new Date(0), liveStartsAt: new Date(0) }),
  isBetaPhase: async () => false,
  getEffectiveTier: async (tier: string | null | undefined) => tier || 'free',
  getPhaseInfo: async () => ({ phase: 'real', isBeta: false }),
}));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';
import { calculateCommission } from '../../server/services/commissionService.js';
import { MINIMUM_COMMISSION_ARS as MINIMUM_COMMISSION } from '../../shared/pricing/minimums.js';
import { settleQuote, liquidarAumento } from '../../server/services/quotePayment.js';

describe('el mínimo de comisión se cobra solo la primera vez', () => {
  let cliente: any, trabajo: any;

  beforeAll(async () => {
    cliente = await crearUsuario({ role: 'client', membershipTier: 'free', freeContractsRemaining: 0 });
    trabajo = await crearTrabajo(cliente.id, { status: 'open', price: 10000, publicationPaid: true, publicationAmount: 15161.35 } as any);
  });

  afterAll(async () => {
    try {
      await Job.destroy({ where: { id: trabajo.id }, force: true });
      await User.destroy({ where: { id: cliente.id }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  it('el primer pago sigue llevando el mínimo', async () => {
    const c = await calculateCommission(String(cliente.id), 10000);
    expect(c.commission).toBe(MINIMUM_COMMISSION);
    expect(c.minimumApplied).toBe(true);
  });

  it('una cotización u oferta por encima de lo pagado: solo el porcentaje sobre la diferencia', async () => {
    const tasa = (await calculateCommission(String(cliente.id), 1_000_000)).rate;
    const r = await settleQuote(trabajo, 12000);
    expect(r.comision).toBeGreaterThan(0);
    expect(r.comision).toBeCloseTo((2000 * tasa) / 100, 2);
    expect(r.comision).toBeLessThan(MINIMUM_COMMISSION);
  });

  it('un aumento de presupuesto: solo el porcentaje sobre la diferencia', async () => {
    const tasa = (await calculateCommission(String(cliente.id), 1_000_000)).rate;
    const r = await liquidarAumento({ clientId: String(cliente.id), price: 10000 }, 12000, 0);
    expect(r.comision).toBeCloseTo((2000 * tasa) / 100, 2);
  });
});
