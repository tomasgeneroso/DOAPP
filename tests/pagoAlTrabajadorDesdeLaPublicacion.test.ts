import { describe, it, expect } from '@jest/globals';
import {
  enlaceAlPagoAlTrabajador,
  queHacerConElPagoAlTrabajador,
  type EstadoDePagoDelContrato,
} from '../shared/pagos/pagoAlTrabajadorDesdeLaPublicacion';

/**
 * Poder pagarle al trabajador desde la publicación (pedido del dueño, 2026-12-05). Lo que se prueba acá es
 * qué se ofrece en el expediente y a qué sub-pestaña lleva, no quién puede pagar: eso lo decide el servidor.
 */
describe('pago al trabajador desde la publicación', () => {
  it('con el cobro pendiente lleva a «Pendiente», que es donde el panel arma la lista', () => {
    const que = queHacerConElPagoAlTrabajador({ estado: 'completed', pago: 'pending_payout' });
    expect(que).toEqual({ tipo: 'pagar', sub: 'pending', rotulo: 'Pagar al trabajador' });
  });

  it('si ya se le pagó lleva a «Pagados»: en «Pendiente» no aparecería', () => {
    const que = queHacerConElPagoAlTrabajador({ estado: 'completed', pago: 'completed' });
    expect(que).toEqual({ tipo: 'ver', sub: 'paid', rotulo: 'Ver el pago al trabajador' });
  });

  it('un contrato cancelado o rechazado no ofrece pagar, y dice por qué', () => {
    expect(queHacerConElPagoAlTrabajador({ estado: 'cancelled', pago: 'pending_payout' })).toEqual({
      tipo: 'nada',
      motivo: 'No se le paga: contrato cancelado',
    });
    expect(queHacerConElPagoAlTrabajador({ estado: 'rejected', pago: 'pending_payout' })).toEqual({
      tipo: 'nada',
      motivo: 'No se le paga: contrato rechazado',
    });
  });

  it('si la plata se devolvió no hay nada que pagarle', () => {
    expect(queHacerConElPagoAlTrabajador({ estado: 'completed', pago: 'refunded' })).toEqual({
      tipo: 'nada',
      motivo: 'No se le paga: la plata se devolvió',
    });
  });

  it('los siete estados de pago de un contrato están contemplados, ninguno queda sin respuesta', () => {
    const todos: EstadoDePagoDelContrato[] = ['pending', 'held', 'released', 'refunded', 'completed', 'escrow', 'pending_payout'];
    for (const pago of todos) {
      const que = queHacerConElPagoAlTrabajador({ estado: 'completed', pago });
      if (pago === 'refunded') expect(que.tipo).toBe('nada');
      else if (pago === 'completed') expect(que.tipo).toBe('ver');
      else expect(que.tipo).toBe('pagar');
    }
  });

  it('un estado que todavía no existe no rompe la pantalla: se ofrece ir al panel, que es el que sabe', () => {
    expect(queHacerConElPagoAlTrabajador({ estado: 'completed', pago: 'algo_nuevo' }).tipo).toBe('pagar');
    expect(queHacerConElPagoAlTrabajador({ estado: '', pago: '' }).tipo).toBe('pagar');
  });

  it('el enlace abre la pestaña de trabajadores, la sub-pestaña que corresponde y busca ese contrato', () => {
    expect(enlaceAlPagoAlTrabajador('abc-123', 'pending')).toBe(
      '/admin/pending-payments?tab=workers&sub=pending&search=abc-123',
    );
    expect(enlaceAlPagoAlTrabajador('abc-123', 'paid')).toBe(
      '/admin/pending-payments?tab=workers&sub=paid&search=abc-123',
    );
  });

  it('un id raro no se mete crudo en la dirección', () => {
    expect(enlaceAlPagoAlTrabajador('a b&tab=app', 'pending')).toBe(
      '/admin/pending-payments?tab=workers&sub=pending&search=a%20b%26tab%3Dapp',
    );
  });
});
