import { describe, it, expect } from '@jest/globals';
import { conceptoDelCredito, esperaDelCredito, type CreditoParaRetirar } from '../shared/pagos/retiroPorContrato';

/** La regla de cuándo se puede retirar cada peso (pedido del dueño, 2026-11-27: atar los retiros por contrato y verificar estados). */
const base: CreditoParaRetirar = { concepto: 'otro', creadoEl: '2026-11-01T00:00:00Z', tieneTrabajo: false, tieneContrato: false };
const ahora = new Date('2026-11-20T00:00:00Z');
const motivo = (c: Partial<CreditoParaRetirar>) => esperaDelCredito({ ...base, ...c }, ahora)?.motivo ?? null;

describe('cuándo se puede retirar', () => {
  it('009 T25c (R12): lo liquidado se retira aunque su contrato no haya terminado; manda la fecha de liquidación', () => {
    const cobro = { concepto: 'cobro_del_trabajo' as const, tieneContrato: true };
    for (const estado of ['pending', 'accepted', 'in_progress', 'awaiting_confirmation', 'completed', 'cancelled']) expect(motivo({ ...cobro, contrato: { estado } })).toBeNull();
    expect(motivo({ ...cobro, contrato: { estado: 'in_progress' }, disponibleDesde: '2026-11-25T00:00:00Z' })).toBe('liberacion');
  });

  it('009 T25c (R12): lo que quedó a favor por bajar un presupuesto, ya liquidado, se retira con el trabajo en curso', () => {
    const bajaDe = (estado: string) => motivo({ concepto: 'baja_de_presupuesto', tieneTrabajo: true, trabajo: { estado } });
    for (const estado of ['draft', 'open', 'paused', 'in_progress', 'completed', 'cancelled']) expect(bajaDe(estado)).toBeNull();
    expect(motivo({ concepto: 'sobrante_de_presupuesto', tieneTrabajo: true, trabajo: { estado: 'open' }, disponibleDesde: '2026-11-25T00:00:00Z' })).toBe('liberacion');
  });

  it('con un reclamo abierto o sin la liberación de la pasarela, espera', () => {
    expect(motivo({ concepto: 'cobro_del_trabajo', tieneContrato: true, contrato: { estado: 'completed' }, conReclamo: true })).toBe('reclamo');
    expect(motivo({ disponibleDesde: '2026-11-25T00:00:00Z' })).toBe('liberacion');
    expect(motivo({ disponibleDesde: '2026-11-10T00:00:00Z' })).toBeNull();
  });

  it('si dice venir de un trabajo o contrato que no se encuentra, no sale', () => {
    expect(motivo({ concepto: 'baja_de_presupuesto', tieneTrabajo: true, trabajo: null })).toBe('sin_respaldo');
    expect(motivo({ concepto: 'cobro_del_trabajo', tieneContrato: true, contrato: null })).toBe('sin_respaldo');
  });

  it('reconoce de qué es cada movimiento del libro', () => {
    expect(conceptoDelCredito('payment', {})).toBe('cobro_del_trabajo');
    expect(conceptoDelCredito('refund', { origen: 'baja_de_precio' })).toBe('baja_de_presupuesto');
    expect(conceptoDelCredito('refund', { origen: 'cotizacion_menor', reason: 'price_decrease' })).toBe('baja_de_presupuesto');
    expect(conceptoDelCredito('refund', { origen: 'equipo_parcial' })).toBe('sobrante_de_presupuesto');
    expect(conceptoDelCredito('refund', { origen: 'cancelacion' })).toBe('devolucion');
    expect(conceptoDelCredito('adjustment', {})).toBe('otro');
  });
});
