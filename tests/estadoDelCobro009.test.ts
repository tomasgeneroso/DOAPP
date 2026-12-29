import { describe, it, expect } from '@jest/globals';
import { estadoDelCobro } from '../shared/pagos/cobroEnEspera';

// Spec 009, T31: el estado de un cobro distingue «a liquidar» (con la fecha) de «liquidado», y lo pendiente ya no dice «te lo paga DOAPP».
describe('estadoDelCobro', () => {
  const ahora = new Date('2026-12-29T12:00:00-03:00');
  const cobro = (extra: Record<string, unknown> = {}, status = 'completed') => ({ type: 'payment', amount: 8000, status, metadata: extra });

  it('acreditado y todavía sin liquidar: dice la fecha en que se liquida', () => {
    const e = estadoDelCobro(cobro({ disponibleDesde: '2027-01-02T15:00:00.000Z' }), ahora);
    expect(e?.clave).toBe('a_liquidar');
    expect(e?.rotulo).toBe('Acreditado en tu saldo — se liquida el 2/1/2027');
  });

  it('ya liquidado (o sin fecha, como los cobros viejos): se puede usar o retirar', () => {
    expect(estadoDelCobro(cobro({ disponibleDesde: '2026-12-20T15:00:00.000Z' }), ahora)).toEqual({ clave: 'en_tu_saldo', rotulo: 'Liquidado en tu saldo: lo podés usar o retirar' });
    expect(estadoDelCobro(cobro(), ahora)?.clave).toBe('en_tu_saldo');
  });

  it('pendiente: entra al saldo (ya no lo «paga DOAPP»); pagado a mano antes de 009: se dice así', () => {
    expect(estadoDelCobro(cobro({}, 'pending'), ahora)?.rotulo).toBe('Pendiente de acreditar en tu saldo');
    expect(estadoDelCobro(cobro({ fueraDelSaldo: true }), ahora)?.clave).toBe('pagado_a_tu_cuenta');
  });

  it('lo que no es un cobro no tiene estado', () => {
    expect(estadoDelCobro({ type: 'withdrawal', amount: -100, status: 'completed' }, ahora)).toBeNull();
  });
});
