import { describe, it, expect } from '@jest/globals';
import { cambioDeMontoDelPago, notaDelCambioDeMonto } from '../shared/pagos/cambioDeMonto';

/** «En el panel debe detallarme si el pago es relacionado a una modificación del monto» (dueño, 2026-12-23). */
describe('cambioDeMontoDelPago', () => {
  it('un pago que no es de un cambio de monto no dice nada', () => {
    expect(cambioDeMontoDelPago({ paymentType: 'job_publication' }, { price: 1, pendingNewPrice: 2 })).toBeNull();
  });

  it('con la nota anotada en el pago: de cuánto a cuánto, la diferencia y el motivo', () => {
    const metadata = { cambioDeMonto: notaDelCambioDeMonto({ origen: 'trabajo', precioAnterior: 10000, precioNuevo: 12000, motivo: ' Más trabajo ' }) };
    expect(cambioDeMontoDelPago({ paymentType: 'budget_increase', metadata })).toEqual({
      origen: 'trabajo', rotulo: 'Aumento del presupuesto del trabajo', precioAnterior: 10000, precioNuevo: 12000, diferencia: 2000, motivo: 'Más trabajo', sinAplicar: null,
    });
  });

  it('un pago viejo sin nota: sale del pedido pendiente del trabajo', () => {
    expect(cambioDeMontoDelPago({ paymentType: 'budget_increase' }, { price: '10000.00', pendingNewPrice: '15000.00', priceChangeReason: 'Otro piso' })).toMatchObject({
      precioAnterior: 10000, precioNuevo: 15000, diferencia: 5000, motivo: 'Otro piso',
    });
  });

  it('ya aplicado: sale del último cambio del historial', () => {
    const trabajo = { price: 15000, pendingNewPrice: null, priceHistory: [{ oldPrice: 10000, newPrice: 15000, reason: 'Otro piso' }] };
    expect(cambioDeMontoDelPago({ paymentType: 'budget_increase' }, trabajo)).toMatchObject({ precioAnterior: 10000, precioNuevo: 15000 });
  });

  it('un aumento aprobado que no se pudo aplicar lo dice', () => {
    expect(cambioDeMontoDelPago({ paymentType: 'budget_increase', metadata: { aumentoSinAplicar: true, motivoSinAplicar: 'No hay un aumento de precio pendiente para este pago.' } })?.sinAplicar).toBe(
      'No hay un aumento de precio pendiente para este pago.',
    );
  });

  it('la ampliación de un contrato se nombra así; sin datos no inventa números', () => {
    expect(cambioDeMontoDelPago({ paymentType: 'budget_increase', contractId: 'c-1' })).toEqual({
      origen: 'contrato', rotulo: 'Ampliación del contrato', precioAnterior: null, precioNuevo: null, diferencia: null, motivo: null, sinAplicar: null,
    });
  });
});
