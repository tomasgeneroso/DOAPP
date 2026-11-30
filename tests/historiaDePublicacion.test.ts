import { describe, it, expect } from '@jest/globals';
import { eleccionDeLaPostulacion, cambiosDePrecioSinAnotar, precioConQueSeCreo } from '../shared/admin/historiaDePublicacion';

const creada = '2026-11-27T18:52:00.000Z';
const despues = '2026-11-27T20:00:00.000Z';

describe('cuándo y cómo se eligió a alguien', () => {
  it('una pendiente o rechazada no tiene elección', () => {
    for (const status of ['pending', 'rejected', 'withdrawn']) expect(eleccionDeLaPostulacion({ status, createdAt: creada, updatedAt: despues })).toBeNull();
  });

  it('con lo anotado: hora exacta y si fue automática o a mano', () => {
    const auto = eleccionDeLaPostulacion({ status: 'approved', createdAt: creada, updatedAt: despues, approvedAt: despues, approvedBy: 'automatica' })!;
    expect([auto.como, auto.fecha, auto.horaExacta]).toEqual(['automatica', despues, true]);
    expect(auto.titulo).toContain('automática');
    const mano = eleccionDeLaPostulacion({ status: 'approved', createdAt: creada, updatedAt: despues, approvedAt: despues, approvedBy: 'cliente' })!;
    expect(mano.titulo).toContain('a mano');
  });

  it('sin anotación: la que nació aceptada es la del botón «aceptar directo»', () => {
    const e = eleccionDeLaPostulacion({ status: 'approved', createdAt: creada, updatedAt: creada })!;
    expect([e.como, e.fecha, e.horaExacta]).toEqual(['directa', creada, true]);
  });

  it('sin anotación: si el chat dice que fue automática, es automática; la hora sale del contrato y se avisa que es aproximada', () => {
    const e = eleccionDeLaPostulacion({ status: 'approved', createdAt: creada, updatedAt: despues }, { autoEnElChat: true, contratoCreadoEl: '2026-11-27T19:00:00.000Z' })!;
    expect([e.como, e.fecha, e.horaExacta]).toEqual(['automatica', '2026-11-27T19:00:00.000Z', false]);
    expect(e.detalle).toContain('Hora aproximada');
  });

  it('sin ninguna pista no se inventa: «no quedó anotado»', () => {
    const e = eleccionDeLaPostulacion({ status: 'approved', createdAt: creada, updatedAt: despues })!;
    expect([e.como, e.horaExacta]).toEqual(['sin_dato', false]);
    expect(e.titulo).toContain('no quedó anotado');
  });
});

describe('con qué precio se creó', () => {
  const correccion = { oldPrice: 20000, newPrice: 40000, changedAt: '2026-11-29T12:00:00.000Z' };
  const baja = { createdAt: '2026-11-27T18:57:00.000Z', metadata: { oldPrice: 40000, newPrice: 20000 } };

  it('una baja que solo está en el movimiento de plata cuenta, aunque el historial tenga la corrección posterior', () => {
    expect(precioConQueSeCreo({ price: 40000, priceHistory: [correccion] }, [baja])).toBe(40000);
    expect(cambiosDePrecioSinAnotar([correccion], [baja])).toEqual([{ fecha: baja.createdAt, anterior: 40000, nuevo: 20000 }]);
  });

  it('lo que ya está en el historial no se repite, ni dos movimientos del mismo cambio', () => {
    const anotada = { oldPrice: 40000, newPrice: 20000, changedAt: '2026-11-27T18:57:30.000Z' };
    expect(cambiosDePrecioSinAnotar([anotada], [baja])).toEqual([]);
    expect(cambiosDePrecioSinAnotar([], [baja, { ...baja, createdAt: '2026-11-27T18:58:00.000Z' }])).toHaveLength(1);
  });

  it('sin cambios es el precio de hoy', () => {
    expect(precioConQueSeCreo({ price: 15000, priceHistory: [] })).toBe(15000);
    expect(precioConQueSeCreo({ price: 15000, originalPrice: 18000 })).toBe(18000);
  });
});
