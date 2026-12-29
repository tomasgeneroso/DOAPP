import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import { User } from '../../server/models/sql/User.model.js';
import BalanceTransaction from '../../server/models/sql/BalanceTransaction.model.js';
import { auditarSaldos } from '../../server/services/auditoriaSaldos.js';
import { crearUsuario } from '../helpers/fixtures.js';

/**
 * Spec 009, T30 (QA de staging del 2026-12-29, P0-01). Un asiento `fueraDelSaldo` es historial de plata que el equipo pagó por transferencia antes
 * de 009: no movió el saldo (lo dicen el modelo y los controles de dinero). La auditoría lo sumaba al libro, y un trabajador cobrado así figuraba
 * con «el saldo no coincide con el libro» sin que faltara plata.
 */
describe('auditoría: el libro no suma lo pagado por fuera del saldo (invariante 1)', () => {
  let trabajador: any;
  let otro: any;

  beforeAll(async () => {
    trabajador = await crearUsuario({ role: 'freelancer' });
    otro = await crearUsuario({ role: 'freelancer' });
  });
  afterAll(async () => {
    try {
      await BalanceTransaction.destroy({ where: { userId: [trabajador.id, otro.id] }, force: true } as any);
      await User.destroy({ where: { id: [trabajador.id, otro.id] }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  it('un cobro pagado a mano a la cuenta (fueraDelSaldo) con el saldo en cero no es un hallazgo', async () => {
    await BalanceTransaction.create({
      userId: trabajador.id,
      type: 'payment',
      amount: 8000,
      currency: 'ARS',
      balanceBefore: 0,
      balanceAfter: 0,
      status: 'completed',
      description: 'Cobro por el trabajo «histórico»',
      metadata: { fueraDelSaldo: true },
    } as any);
    const h = (await auditarSaldos()).hallazgos.filter((x) => x.invariante === 1 && x.userId === String(trabajador.id));
    expect(h).toEqual([]);
  });

  it('una diferencia real sigue siendo un hallazgo', async () => {
    const { acreditarSaldo } = await import('../../server/services/quotePayment.js');
    await acreditarSaldo(String(otro.id), 3000, 'Saldo de prueba', { tipo: 'adjustment', metadata: { origen: 'prueba' } });
    await User.update({ balanceArs: 5000 } as any, { where: { id: otro.id } });
    const h = (await auditarSaldos()).hallazgos.filter((x) => x.invariante === 1 && x.userId === String(otro.id));
    expect(h).toHaveLength(1);
    expect(h[0].monto).toBe(2000);
  });
});
