import { describe, it, expect } from '@jest/globals';
import {
  DIAS_DE_LA_UNIDAD, MESES_MAXIMOS, RECARGO_POR_UNIDAD, ROTULO_POR_UNIDAD, UNIDADES_DE_DURACION,
  etiquetaDeLaDuracion, finDeLaDuracion, maximoDeLaUnidad, mesesDelAviso, periodoAlPublicar, planDeDuracion, precioDeLaDuracion,
  type UnidadDeDuracion,
} from '../shared/publicidad/avisos.js';

/**
 * Publicidad por día, por semana o por mes (pedido del dueño, 2026-12-11: «el precio no explica por cuánto tiempo es» y «poder pagar por semana o día, siendo el
 * precio por mes más barato»). La regla vive en `shared/publicidad/avisos.ts`: el precio de lista es el del MES (30 días) y los días sueltos y las semanas salen
 * más caros por día, así que comprar más tiempo nunca es peor negocio que comprar menos.
 */
const UN_DIA = 24 * 60 * 60 * 1000;
const PRECIOS_DE_LISTA = [20_000, 30_000, 45_000, 1_234, 99_999];
const COMPRAS: Array<[UnidadDeDuracion, number]> = UNIDADES_DE_DURACION.flatMap((u) => Array.from({ length: maximoDeLaUnidad(u) }, (_, i) => [u, i + 1] as [UnidadDeDuracion, number]));
const porDia = (precio: number, unidad: UnidadDeDuracion, cantidad: number) => precio / (cantidad * DIAS_DE_LA_UNIDAD[unidad]);

describe('cuánto sale cada duración', () => {
  it('con el mes en $30.000: un día $2.000, una semana $9.800 y un mes $30.000 (los números de la lista de precios)', () => {
    expect(precioDeLaDuracion(30_000, 'dia', 1)).toBe(2_000);
    expect(precioDeLaDuracion(30_000, 'semana', 1)).toBe(9_800);
    expect(precioDeLaDuracion(30_000, 'mes', 1)).toBe(30_000);
    expect(precioDeLaDuracion(30_000, 'dia', 3)).toBe(6_000);
    expect(precioDeLaDuracion(30_000, 'semana', 2)).toBe(19_600);
    expect(precioDeLaDuracion(30_000, 'mes', 12)).toBe(360_000);
  });

  it.each(PRECIOS_DE_LISTA)('con el mes en $%d, cada día sale más caro por día que dentro de un mes y la semana, más barata por día que un día suelto', (mes) => {
    const delMes = porDia(precioDeLaDuracion(mes, 'mes', 1), 'mes', 1);
    for (const [unidad, cantidad] of COMPRAS) {
      const dia = porDia(precioDeLaDuracion(mes, unidad, cantidad), unidad, cantidad);
      // Con redondeo a pesos enteros puede haber un centavo de diferencia: nunca es MÁS barato por día que el mes.
      expect(dia).toBeGreaterThanOrEqual(delMes - 1 / (cantidad * DIAS_DE_LA_UNIDAD[unidad]));
    }
    expect(porDia(precioDeLaDuracion(mes, 'semana', 1), 'semana', 1)).toBeLessThan(porDia(precioDeLaDuracion(mes, 'dia', 1), 'dia', 1));
    expect(porDia(precioDeLaDuracion(mes, 'mes', 1), 'mes', 1)).toBeLessThan(porDia(precioDeLaDuracion(mes, 'semana', 1), 'semana', 1));
  });

  it.each(PRECIOS_DE_LISTA)('con el mes en $%d, comprar más tiempo nunca sale más caro que comprar menos', (mes) => {
    // Lo máximo de cada unidad no pasa lo que vale la unidad siguiente; y una más sí lo pasa (por eso ahí termina la lista).
    expect(precioDeLaDuracion(mes, 'dia', maximoDeLaUnidad('dia'))).toBeLessThanOrEqual(precioDeLaDuracion(mes, 'semana', 1));
    expect(precioDeLaDuracion(mes, 'dia', maximoDeLaUnidad('dia') + 1)).toBeGreaterThanOrEqual(precioDeLaDuracion(mes, 'semana', 1));
    expect(precioDeLaDuracion(mes, 'semana', maximoDeLaUnidad('semana'))).toBeLessThanOrEqual(precioDeLaDuracion(mes, 'mes', 1));
    expect(precioDeLaDuracion(mes, 'semana', maximoDeLaUnidad('semana') + 1)).toBeGreaterThanOrEqual(precioDeLaDuracion(mes, 'mes', 1));
    // Y más días siempre cuesta más que menos días.
    const total = COMPRAS.map(([u, n]) => ({ dias: n * DIAS_DE_LA_UNIDAD[u], precio: precioDeLaDuracion(mes, u, n) })).sort((a, b) => a.dias - b.dias);
    for (let i = 1; i < total.length; i++) expect(total[i].precio).toBeGreaterThanOrEqual(total[i - 1].precio);
  });

  it('los topes son 4 días, 3 semanas y 12 meses con los recargos de hoy (si el dueño cambia un recargo, los topes se recalculan solos)', () => {
    expect(RECARGO_POR_UNIDAD).toEqual({ dia: 2, semana: 1.4, mes: 1 });
    expect([maximoDeLaUnidad('dia'), maximoDeLaUnidad('semana'), maximoDeLaUnidad('mes')]).toEqual([4, 3, MESES_MAXIMOS]);
    expect(MESES_MAXIMOS).toBe(12);
  });

  it('el mes es el precio de lista: un número como los de antes sigue siendo «esa cantidad de meses»', () => {
    expect(precioDeLaDuracion(20_000, 'mes', 2)).toBe(40_000);
  });
});

describe('cómo se dice cada duración', () => {
  it.each([
    ['dia', 1, '1 día'], ['dia', 3, '3 días'],
    ['semana', 1, '1 semana'], ['semana', 2, '2 semanas'],
    ['mes', 1, '1 mes'], ['mes', 12, '12 meses'],
  ] as const)('%s × %d → «%s»', (unidad, cantidad, texto) => {
    expect(etiquetaDeLaDuracion({ unidad, cantidad })).toBe(texto);
  });

  it('cada unidad dice por cuánto tiempo es el precio (el precio de la lista nunca queda sin período)', () => {
    expect(ROTULO_POR_UNIDAD).toEqual({ dia: 'por día', semana: 'por semana (7 días)', mes: 'por mes (30 días)' });
  });
});

describe('qué se compró según las fechas del aviso', () => {
  const inicio = new Date('2031-03-10T15:00:00.000Z');

  it.each(COMPRAS)('%s × %d: las fechas que arma la pantalla vuelven a leerse igual', (unidad, cantidad) => {
    const plan = planDeDuracion(inicio, finDeLaDuracion(inicio, unidad, cantidad));
    expect(plan).toEqual({ unidad, cantidad, dias: cantidad * DIAS_DE_LA_UNIDAD[unidad] });
  });

  it('las duraciones de cada unidad no se pisan: 7 días es una semana y no 7 días sueltos, 30 días es un mes', () => {
    expect(planDeDuracion(inicio, new Date(inicio.getTime() + 7 * UN_DIA))).toMatchObject({ unidad: 'semana', cantidad: 1 });
    expect(planDeDuracion(inicio, new Date(inicio.getTime() + 30 * UN_DIA))).toMatchObject({ unidad: 'mes', cantidad: 1 });
  });

  it('lo que no es una compra exacta se cobra como siempre: meses enteros, y un resto cuenta como un mes más', () => {
    expect(planDeDuracion(inicio, new Date(inicio.getTime() + 45 * UN_DIA))).toMatchObject({ unidad: 'mes', cantidad: 2, dias: 60 });
    expect(planDeDuracion(inicio, new Date(inicio.getTime() + 5 * UN_DIA))).toMatchObject({ unidad: 'mes', cantidad: 1, dias: 30 });
    expect(planDeDuracion(inicio, new Date(inicio.getTime() + 28 * UN_DIA))).toMatchObject({ unidad: 'mes', cantidad: 1 });
  });

  it('los avisos de antes (de a meses de 30 días) se leen igual que antes', () => {
    for (const meses of [1, 2, 6, 12]) {
      expect(mesesDelAviso(inicio, new Date(inicio.getTime() + meses * 30 * UN_DIA))).toBe(meses);
    }
  });

  it('un aviso por día o por semana cuenta como un mes en los números viejos (`meses`)', () => {
    expect(mesesDelAviso(inicio, new Date(inicio.getTime() + 3 * UN_DIA))).toBe(1);
    expect(mesesDelAviso(inicio, new Date(inicio.getTime() + 14 * UN_DIA))).toBe(1);
  });
});

describe('cuándo se muestra un aviso una vez pagado', () => {
  it('por todo lo comprado: si el pago llega tarde, los días siguen siendo los mismos (3 días, 2 semanas y 2 meses)', () => {
    const ahora = new Date('2031-05-01T12:00:00.000Z');
    for (const [unidad, cantidad] of [['dia', 3], ['semana', 2], ['mes', 2]] as const) {
      const pedido = new Date('2031-04-01T00:00:00.000Z');
      const p = periodoAlPublicar(pedido, finDeLaDuracion(pedido, unidad, cantidad), ahora);
      expect(p.inicio.getTime()).toBe(ahora.getTime());
      expect(p.fin.getTime() - p.inicio.getTime()).toBe(cantidad * DIAS_DE_LA_UNIDAD[unidad] * UN_DIA);
      expect(p.plan).toMatchObject({ unidad, cantidad });
    }
  });

  it('con fecha futura empieza ese día', () => {
    const ahora = new Date('2031-05-01T12:00:00.000Z');
    const pedido = new Date('2031-05-20T03:00:00.000Z');
    const p = periodoAlPublicar(pedido, finDeLaDuracion(pedido, 'semana', 1), ahora);
    expect(p.inicio.toISOString()).toBe(pedido.toISOString());
    expect(p.dias).toBe(7);
  });
});
