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
    expect(p.proximo).toBe('La plata queda en garantía. El trabajo empieza el 8/1/2027 09:00 y termina el 10/1/2027 18:00; se le paga al trabajador desde el 13/1/2027 si no hay reclamos.');
  });
  it('terminado: manda Mercado Pago si libera después del plazo de reclamo', () => {
    const p = plazosDeLaGarantia({ status: 'completed', endDate: '2027-01-10T21:00:00Z', completedAt: '2027-01-09T15:00:00Z' }, { diasDeReclamo: 3, liberaMercadoPagoEl: '2027-01-20T15:00:00Z' });
    expect([p.etapa, p.estimada, p.seLibera]).toEqual(['terminado', false, '2027-01-20T15:00:00.000Z']);
  });
  it('009: la fecha sale del fin del formulario, no de cuándo confirmaron (sin Mercado Pago)', () => {
    const p = plazosDeLaGarantia({ status: 'completed', endDate: '2027-01-10T21:00:00Z', clientConfirmedAt: '2027-01-12T15:00:00Z' }, { diasDeReclamo: 3 });
    expect([p.termina, p.seLibera]).toEqual(['2027-01-10T21:00:00.000Z', '2027-01-13T21:00:00.000Z']);
  });
  it('cancelado no se libera', () => {
    expect(plazosDeLaGarantia({ status: 'cancelled', endDate: '2027-01-10T21:00:00Z' }, opc).seLibera).toBeNull();
  });
});
