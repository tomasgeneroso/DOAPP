import { describe, it, expect } from '@jest/globals';
import { armarDetalleDelPagoDeLaPublicacion, partesDelCobro } from '../shared/pagos/detalleDelPagoDeLaPublicacion';

/** Informe QA 006, QA-006-09: B4163 cobró $15.841,48 por $15.000 con comisión 0 % y el detalle no explicaba la diferencia; la historia decía «Todavía no pasó». */
describe('desglose del cobro y la historia de un pago histórico (QA-006-09)', () => {
  it('con el procesamiento guardado, la diferencia es el procesamiento con IVA y no queda nada sin identificar', () => {
    const partes = partesDelCobro({ total: 15841.48, precio: 15000, comision: 0, procesamientoSinIva: 695.44 });
    expect(partes.map((p) => [p.clave, p.monto])).toEqual([['precio', 15000], ['comision', 0], ['procesamiento', 841.48]]);
  });

  it('sin el dato del procesamiento, la diferencia se muestra como «sin identificar» y no como comisión', () => {
    const partes = partesDelCobro({ total: 15841.48, precio: 15000, comision: 0, procesamientoSinIva: null });
    expect(partes.find((p) => p.clave === 'sin_identificar')?.monto).toBe(841.48);
    expect(partes.find((p) => p.clave === 'comision')?.monto).toBe(0);
  });

  it('con comisión: precio + comisión + su IVA + procesamiento cierran con el total', () => {
    const partes = partesDelCobro({ total: 15000 + 1500 + 315 + 121, precio: 15000, comision: 1500, procesamientoSinIva: 100 });
    expect(partes.some((p) => p.clave === 'sin_identificar')).toBe(false);
  });

  it('trabajo completado y publicado solo, sin fecha guardada: no dice «Todavía no pasó» ni lo deja pendiente', () => {
    const d = armarDetalleDelPagoDeLaPublicacion({
      verNombres: false,
      trabajo: { status: 'completed', price: 15000, publicationPaid: true, publicationPaidAt: null },
      pago: { status: 'completed', amount: 15841.48, platformFee: 0, platformFeePercentage: 0, paymentMethod: 'bank_transfer', approvedAt: '2026-12-07T15:00:00.000Z', createdAt: '2026-12-07T14:00:00.000Z' },
    });
    const aprobado = d.historia.find((h) => h.clave === 'trabajo_aprobado')!;
    expect(aprobado.pendiente).toBeFalsy();
    expect(aprobado.cuando).toBe('2026-12-07T15:00:00.000Z');
    expect(d.historia.some((h) => h.pendiente)).toBe(false);
  });

  it('QA de staging (2026-12-21): el precio del desglose es el que se cobró, no el de hoy después de un cambio de presupuesto', () => {
    // Se pagó por $10.000; después se bajó el presupuesto y el trabajo quedó en $9.000. El detalle decía «Precio $9.000» y «Diferencia sin identificar $1.000».
    const d = armarDetalleDelPagoDeLaPublicacion({
      verNombres: false,
      trabajo: { status: 'in_progress', price: 9000, publicationPaid: true, publicationPaidAt: '2026-12-18T21:00:00.000Z' },
      pago: { status: 'completed', amount: 10560.99, platformFee: 0, platformFeePercentage: 0, processingCharge: 463.63, paymentMethod: 'bank_transfer', precioCobrado: 10000, createdAt: '2026-12-18T20:00:00.000Z' },
    });
    expect(d.partes.find((x) => x.clave === 'precio')?.monto).toBe(10000);
    expect(d.partes.some((x) => x.clave === 'sin_identificar')).toBe(false);
  });
});
