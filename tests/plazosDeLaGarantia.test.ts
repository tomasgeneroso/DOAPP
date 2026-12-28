import { describe, it, expect } from '@jest/globals';
import { plazosDeLaGarantia } from '../shared/pagos/plazosDeLaGarantia';

const opc = { diasDeReclamo: 3 };
describe('plazos de la garantía', () => {
  it('sin contrato no hay garantía ni fechas', () => {
    const p = plazosDeLaGarantia(null, opc);
    expect([p.etapa, p.seLibera]).toEqual(['sin_contrato', null]);
  });
  it('antes de empezar: dice inicio, fin y desde cuándo se libera (fin + días de reclamo), como estimación', () => {
    const p = plazosDeLaGarantia({ status: 'ready', startDate: '2027-01-08T12:00:00Z', endDate: '2027-01-10T21:00:00Z' }, opc);
    expect(p.etapa).toBe('antes_de_empezar');
    expect(p.seLibera).toBe('2027-01-13T21:00:00.000Z');
    expect(p.estimada).toBe(true);
    expect(p.proximo).toBe('La plata queda en garantía. El trabajo empieza el 8/1/2027 09:00 y termina el 10/1/2027 18:00; al terminar, el cobro se acredita en el saldo del trabajador y se liquida el 13/1/2027 si no hay reclamos.');
  });
  it('terminado: la fecha sale de cuándo terminó de verdad, y manda Mercado Pago si libera después', () => {
    const p = plazosDeLaGarantia({ status: 'completed', endDate: '2027-01-10T21:00:00Z', completedAt: '2027-01-09T15:00:00Z' }, { diasDeReclamo: 3, liberaMercadoPagoEl: '2027-01-20T15:00:00Z' });
    expect([p.etapa, p.estimada, p.seLibera]).toEqual(['terminado', false, '2027-01-20T15:00:00.000Z']);
  });
  it('009: confirmado antes del fin, no se libera antes de que venza el reclamo (fin + días)', () => {
    const p = plazosDeLaGarantia({ status: 'completed', endDate: '2027-01-10T21:00:00Z', clientConfirmedAt: '2027-01-08T21:00:00Z' }, { diasDeReclamo: 3 });
    expect(p.seLibera).toBe('2027-01-13T21:00:00.000Z');
  });
  it('cancelado no se libera', () => {
    expect(plazosDeLaGarantia({ status: 'cancelled', endDate: '2027-01-10T21:00:00Z' }, opc).seLibera).toBeNull();
  });
  it('009 T10: terminado, el cobro está en el saldo y dice cuándo se liquida (o que ya se liquidó)', () => {
    const c = { status: 'completed', endDate: '2027-01-10T21:00:00Z', completedAt: '2027-01-10T21:00:00Z' };
    const antes = plazosDeLaGarantia(c, { diasDeReclamo: 3, ahora: new Date('2027-01-11T12:00:00Z') });
    expect(antes.proximo).toBe('Acreditado en el saldo del trabajador — se liquida el 13/1/2027. Desde ese día lo puede retirar, si no hay reclamos.');
    const despues = plazosDeLaGarantia(c, { diasDeReclamo: 3, ahora: new Date('2027-01-20T12:00:00Z') });
    expect(despues.proximo).toBe('Acreditado en el saldo del trabajador — se liquidó el 13/1/2027: ya lo puede retirar.');
  });
  it('009 T24b: al trabajador se le habla a él («tu saldo», «lo podés retirar»), en cada etapa', () => {
    const t = { diasDeReclamo: 3, paraElTrabajador: true, ahora: new Date('2027-01-11T12:00:00Z') };
    expect(plazosDeLaGarantia({ status: 'ready', startDate: '2027-01-08T12:00:00Z', endDate: '2027-01-10T21:00:00Z' }, t).proximo).toBe(
      'La plata queda en garantía. El trabajo empieza el 8/1/2027 09:00 y termina el 10/1/2027 18:00; al terminar, el cobro se acredita en tu saldo y se liquida el 13/1/2027 si no hay reclamos.',
    );
    expect(plazosDeLaGarantia({ status: 'in_progress', startDate: '2027-01-08T12:00:00Z', endDate: '2027-01-10T21:00:00Z' }, t).proximo).toBe(
      'El trabajo está en curso y termina el 10/1/2027 18:00. La plata sigue en garantía; al terminar, el cobro se acredita en tu saldo y se liquida el 13/1/2027 si no hay reclamos.',
    );
    const terminado = { status: 'completed', endDate: '2027-01-10T21:00:00Z', completedAt: '2027-01-10T21:00:00Z' };
    expect(plazosDeLaGarantia(terminado, t).proximo).toBe('Acreditado en tu saldo — se liquida el 13/1/2027. Desde ese día lo podés retirar, si no hay reclamos.');
    expect(plazosDeLaGarantia(terminado, { ...t, ahora: new Date('2027-01-20T12:00:00Z') }).proximo).toBe('Acreditado en tu saldo — se liquidó el 13/1/2027: ya lo podés retirar.');
    expect(plazosDeLaGarantia({ status: 'cancelled', endDate: '2027-01-10T21:00:00Z' }, t).proximo).toBe('El contrato se canceló: esta plata no se te paga.');
    expect(plazosDeLaGarantia(terminado, { ...t, pagadoAlTrabajador: true }).proximo).toBe('Ya se te pagó.');
  });
  it('009 T10: en curso, dice que el cobro irá al saldo, no que se le paga', () => {
    const p = plazosDeLaGarantia({ status: 'in_progress', startDate: '2027-01-08T12:00:00Z', endDate: '2027-01-10T21:00:00Z' }, opc);
    expect(p.proximo).toBe('El trabajo está en curso y termina el 10/1/2027 18:00. La plata sigue en garantía; al terminar, el cobro se acredita en el saldo del trabajador y se liquida el 13/1/2027 si no hay reclamos.');
  });
});
