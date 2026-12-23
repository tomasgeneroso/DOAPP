import { describe, it, expect } from '@jest/globals';
import { armarDetalleDelPago } from '../shared/pagos/detalleDelPago';

/** «Ver el detalle del pago» desde «Mis pagos» (pedido del dueño, 2026-12-23): cualquier pago, con las mismas piezas que el de una publicación. */
const YO = 'u-1';
const pago = (over: Record<string, any> = {}) => ({
  id: 'p-1',
  status: 'completed',
  paymentType: 'job_publication',
  amount: 15161.35,
  currency: 'ARS',
  platformFee: 3600,
  paymentMethod: 'mercadopago',
  mercadopagoPaymentId: '123456',
  approvedAt: '2026-12-23T14:00:00Z',
  createdAt: '2026-12-23T13:59:00Z',
  payerId: YO,
  recipientId: null,
  cardBrand: 'visa',
  cardLastFourDigits: '4242',
  ...over,
});

describe('armarDetalleDelPago', () => {
  it('una publicación pagada con Mercado Pago: tipo, estado, a DOAPP, el registro de la operación y el enlace al trabajo', () => {
    const d = armarDetalleDelPago({ usuarioId: YO, pago: pago(), trabajo: { id: 'j-1', title: 'Arreglo de caño' } });
    expect(d).toMatchObject({
      tipo: 'Publicación de un trabajo',
      titulo: 'Arreglo de caño',
      estado: { rotulo: 'Pago completado', tono: 'fin' },
      monto: 15161.35,
      metodo: 'Mercado Pago',
      rol: 'pagaste',
      contraparte: 'DOAPP',
      comision: 3600,
      relacion: { ruta: '/jobs/j-1' },
      comprobante: null,
    });
    expect(d.registroMp).toMatchObject({ operacion: '123456', tarjeta: 'VISA terminada en 4242' });
  });

  it('el pago de un contrato que recibí: «recibiste», quién pagó y el enlace al contrato', () => {
    const d = armarDetalleDelPago({
      usuarioId: YO,
      pago: pago({ paymentType: 'contract_payment', payerId: 'u-2', recipientId: YO, platformFee: 0, mercadopagoPaymentId: null }),
      pagador: 'Carla',
      receptor: 'Yo',
      contrato: { id: 'c-1' },
    });
    expect(d).toMatchObject({ tipo: 'Pago de un contrato', rol: 'recibiste', contraparte: 'Carla', comision: null, relacion: { ruta: '/contracts/c-1' }, registroMp: null });
  });

  it('una transferencia esperando el comprobante: lleva a subirlo (solo a quien pagó)', () => {
    const entrada = { pago: pago({ status: 'pending_verification', paymentMethod: 'bank_transfer', mercadopagoPaymentId: null }), puedeSubirComprobante: true };
    expect(armarDetalleDelPago({ usuarioId: YO, ...entrada })).toMatchObject({
      estado: { rotulo: 'Pago por verificar' },
      metodo: 'Transferencia bancaria',
      comprobante: { ruta: '/payments/p-1/comprobante' },
    });
    expect(armarDetalleDelPago({ usuarioId: 'otro', ...entrada, pago: { ...entrada.pago, recipientId: 'otro' } }).comprobante).toBeNull();
  });

  it('si es un cambio de monto, lo lleva para mostrarlo', () => {
    const cambio = { origen: 'trabajo' as const, rotulo: 'Aumento del presupuesto del trabajo', precioAnterior: 10000, precioNuevo: 12000, diferencia: 2000, motivo: null, sinAplicar: null };
    expect(armarDetalleDelPago({ usuarioId: YO, pago: pago({ paymentType: 'budget_increase' }), cambioDeMonto: cambio }).cambioDeMonto).toEqual(cambio);
    expect(armarDetalleDelPago({ usuarioId: YO, pago: pago() }).cambioDeMonto).toBeNull();
  });

  it('Binance tiene nombre', () => {
    expect(armarDetalleDelPago({ usuarioId: YO, pago: pago({ paymentMethod: 'binance', mercadopagoPaymentId: null }) }).metodo).toBe('Binance');
  });
});
