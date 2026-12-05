import { describe, it, expect } from '@jest/globals';
import {
  SALDO_SIN_ASIENTO,
  VENTANA_DEL_DESCUENTO_MS,
  emparejarSaldos,
  esUnPagoConSaldo,
  pagadoConSaldo,
  pesosDelSaldo,
  textoDelSaldoAntesYDespues,
  textoDelSaldoDelPago,
  type MovimientoDeSaldo,
} from '../shared/pagos/saldoDelPago';
import { armarDetalleDelPagoDeLaPublicacion } from '../shared/pagos/detalleDelPagoDeLaPublicacion';

/**
 * Pagar con SALDO se distingue de una transferencia y el historial dice cuánto saldo había antes y después (pedido del dueño, 2026-12-05).
 */
const T0 = new Date('2026-12-05T15:00:00.000Z');
const msDespues = (ms: number) => new Date(T0.getTime() + ms);

const movimiento = (over: Partial<MovimientoDeSaldo> = {}): MovimientoDeSaldo => ({
  id: 'm1',
  userId: 'u1',
  jobId: 'j1',
  monto: 12000,
  antes: 50000,
  despues: 38000,
  cuando: T0,
  ...over,
});
const pago = (over: Record<string, any> = {}) => ({ id: 'p1', payerId: 'u1', amount: 12000, jobId: 'j1', createdAt: msDespues(40), ...over });

describe('pagadoConSaldo', () => {
  it('reconoce el método guardado y el rótulo que arma la lista; no confunde una transferencia', () => {
    expect(pagadoConSaldo('balance')).toBe(true);
    expect(pagadoConSaldo('Balance')).toBe(true);
    expect(pagadoConSaldo('Saldo de DOAPP')).toBe(true);
    expect(pagadoConSaldo('bank_transfer')).toBe(false);
    expect(pagadoConSaldo('Transferencia Bancaria')).toBe(false);
    expect(pagadoConSaldo('mercadopago')).toBe(false);
    expect(pagadoConSaldo(null)).toBe(false);
    expect(pagadoConSaldo(undefined)).toBe(false);
  });
});

describe('emparejarSaldos: cada pago con el descuento que lo pagó', () => {
  it('lo normal: el descuento sale unos milisegundos antes del pago, mismo monto y mismo trabajo', () => {
    const r = emparejarSaldos([pago()], [movimiento()]);
    expect(r.get('p1')).toEqual({ antes: 50000, descontado: 12000, despues: 38000, cuando: T0.toISOString() });
  });

  it('el saldo de antes menos lo descontado es el de después (el libro cierra)', () => {
    const s = emparejarSaldos([pago()], [movimiento()]).get('p1')!;
    expect(Math.round((s.antes - s.descontado) * 100) / 100).toBe(s.despues);
  });

  it('no usa el descuento de otra persona, de otro monto ni de otro trabajo', () => {
    expect(emparejarSaldos([pago()], [movimiento({ userId: 'u2' })]).size).toBe(0);
    expect(emparejarSaldos([pago()], [movimiento({ monto: 11999 })]).size).toBe(0);
    expect(emparejarSaldos([pago()], [movimiento({ jobId: 'otro' })]).size).toBe(0);
  });

  it('si el asiento no dice el trabajo, igual empareja por persona, monto y hora', () => {
    expect(emparejarSaldos([pago()], [movimiento({ jobId: null })]).get('p1')?.antes).toBe(50000);
    expect(emparejarSaldos([pago({ jobId: null })], [movimiento()]).get('p1')?.antes).toBe(50000);
  });

  it('un descuento muy lejos en el tiempo no es de este pago', () => {
    const lejos = movimiento({ cuando: new Date(T0.getTime() - VENTANA_DEL_DESCUENTO_MS - 1000) });
    expect(emparejarSaldos([pago({ createdAt: T0 })], [lejos]).size).toBe(0);
  });

  it('dos pagos iguales de la misma persona (reprogramó y volvió a pagar): cada uno con SU descuento, sin repetir', () => {
    const viejo = movimiento({ id: 'viejo', cuando: T0, antes: 50000, despues: 38000 });
    const nuevo = movimiento({ id: 'nuevo', cuando: msDespues(3 * 60 * 60_000), antes: 38000, despues: 26000 });
    const r = emparejarSaldos(
      [pago({ id: 'pViejo', createdAt: msDespues(30) }), pago({ id: 'pNuevo', createdAt: msDespues(3 * 60 * 60_000 + 30) })],
      [nuevo, viejo],
    );
    expect(r.get('pViejo')).toMatchObject({ antes: 50000, despues: 38000 });
    expect(r.get('pNuevo')).toMatchObject({ antes: 38000, despues: 26000 });
  });

  it('un mismo descuento no sirve para dos pagos', () => {
    const r = emparejarSaldos([pago({ id: 'a' }), pago({ id: 'b', createdAt: msDespues(80) })], [movimiento()]);
    expect(r.size).toBe(1);
  });
});

describe('el historial de saldo de la propia persona', () => {
  it('marca como pago con saldo solo los descuentos con que se paga algo dentro de la app', () => {
    expect(esUnPagoConSaldo({ origen: 'publicacion_con_saldo', jobId: 'j1' })).toBe(true);
    expect(esUnPagoConSaldo({ origen: 'aumento_de_precio' })).toBe(true);
    expect(esUnPagoConSaldo({ origen: 'retiro' })).toBe(false);
    expect(esUnPagoConSaldo({})).toBe(false);
    expect(esUnPagoConSaldo(null)).toBe(false);
    expect(esUnPagoConSaldo(undefined)).toBe(false);
    expect(esUnPagoConSaldo('publicacion_con_saldo')).toBe(false);
  });

  it('la línea dice el saldo de antes y el de después', () => {
    expect(textoDelSaldoAntesYDespues(900000, 885000)).toBe('Saldo antes: $900.000,00 → después: $885.000,00');
  });
});

describe('textos', () => {
  it('los pesos salen con el formato argentino y la frase dice antes, descontado y después', () => {
    expect(pesosDelSaldo(1234.5)).toBe('$1.234,50');
    expect(textoDelSaldoDelPago({ antes: 50000, descontado: 12000, despues: 38000, cuando: null })).toBe('Tenía $50.000,00 de saldo, se descontaron $12.000,00 y le quedaron $38.000,00.');
  });
});

describe('«Detalles del pago» de una publicación pagada con saldo', () => {
  const entrada = (pagoOver: Record<string, any> = {}) => ({
    verNombres: true,
    pagador: 'Carla',
    trabajo: { status: 'open', price: 12000, publicationPaid: true, publicationPaidAt: msDespues(40) },
    pago: {
      status: 'completed',
      amount: 12000,
      platformFee: 0,
      platformFeePercentage: 0,
      paymentMethod: 'balance',
      createdAt: msDespues(40),
      saldo: { antes: 50000, descontado: 12000, despues: 38000, cuando: T0.toISOString() },
      ...pagoOver,
    },
  });

  it('el método es «Saldo de DOAPP», no una transferencia, y trae el saldo de antes y de después', () => {
    const d = armarDetalleDelPagoDeLaPublicacion(entrada());
    expect(d.metodo).toBe('Saldo de DOAPP');
    expect(d.metodo).not.toMatch(/transferencia/i);
    expect(d.pagadoConSaldo).toBe(true);
    expect(d.saldo).toMatchObject({ antes: 50000, descontado: 12000, despues: 38000 });
  });

  it('el pago se aprueba solo, y no pide comprobante ni un administrador', () => {
    const d = armarDetalleDelPagoDeLaPublicacion(entrada());
    expect(d.pagoAprobado.modo).toBe('automatico');
    expect(d.pagoAprobado.texto).toMatch(/saldo de DOAPP/);
    expect(d.pagoAprobado.texto).toMatch(/no hay comprobante/);
    expect(d.historia.some((h) => h.clave === 'comprobante')).toBe(false);
  });

  it('la historia trae «Saldo descontado» con el antes y el después, y va ANTES del pago iniciado y aprobado (de más nuevo a más viejo)', () => {
    const d = armarDetalleDelPagoDeLaPublicacion(entrada());
    const claves = d.historia.map((h) => h.clave);
    const evento = d.historia.find((h) => h.clave === 'saldo_descontado')!;
    expect(evento.titulo).toBe('Saldo descontado');
    expect(evento.texto).toBe('Tenía $50.000,00 de saldo, se descontaron $12.000,00 y le quedaron $38.000,00.');
    expect(claves.indexOf('saldo_descontado')).toBeGreaterThan(claves.indexOf('pago_iniciado'));
    expect(claves.indexOf('pago_iniciado')).toBeGreaterThan(claves.indexOf('pago_aprobado'));
  });

  it('sin el asiento (datos viejos) lo dice y no inventa un saldo', () => {
    const d = armarDetalleDelPagoDeLaPublicacion(entrada({ saldo: null }));
    expect(d.pagadoConSaldo).toBe(true);
    expect(d.saldo).toBeNull();
    expect(d.historia.find((h) => h.clave === 'saldo_descontado')?.texto).toBe(SALDO_SIN_ASIENTO);
  });

  it('un pago por transferencia o por Mercado Pago no tiene nada de saldo', () => {
    for (const metodo of ['bank_transfer', 'mercadopago']) {
      const d = armarDetalleDelPagoDeLaPublicacion(entrada({ paymentMethod: metodo, saldo: { antes: 1, descontado: 1, despues: 0, cuando: null } }));
      expect(d.pagadoConSaldo).toBe(false);
      expect(d.saldo).toBeNull();
      expect(d.historia.some((h) => h.clave === 'saldo_descontado')).toBe(false);
    }
  });

  it('un pago con saldo todavía sin acreditar sigue pendiente (no se da por aprobado)', () => {
    const d = armarDetalleDelPagoDeLaPublicacion(entrada({ status: 'pending' }));
    expect(d.pagoAprobado.modo).toBe('pendiente');
  });
});
