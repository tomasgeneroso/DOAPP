import { describe, it, expect } from '@jest/globals';
import {
  repartirPorIgual,
  montosConElReparto,
  porcentajeDelPresupuesto,
  avisoParaQuienTrabaja,
  avisoParaQuienPublico,
  textoDelFormularioSiEmpiezaConMenos,
  textoDeLaPublicacionSiEmpiezaConMenos,
  textoParaQuienSePostula,
  textoDeLaPartePorPlazasSinCubrir,
} from '../shared/jobs/plazasSinCubrir.js';

/**
 * Hallazgo 25 del informe UX (el dueño, 2026-12-10): si el trabajo puede arrancar con 1 de 2, el 100 % es para el único. La cuenta y los textos.
 */
describe('repartirPorIgual: el sobrante de las plazas sin cubrir entre quienes empiezan', () => {
  it('con una sola persona se lleva todo', () => {
    expect(repartirPorIgual(2500, 1)).toEqual([2500]);
    expect(montosConElReparto([2500], 2500)).toEqual([5000]);
  });

  it('con varias, por igual: 2 de 3 de $6.000 → cada una suma $1.000', () => {
    expect(repartirPorIgual(2000, 2)).toEqual([1000, 1000]);
    expect(montosConElReparto([2000, 2000], 2000)).toEqual([3000, 3000]);
  });

  it('al centavo: lo que no divide justo se reparte de a un centavo y la suma da SIEMPRE el sobrante exacto', () => {
    for (const [sobrante, personas] of [[100.01, 3], [1, 3], [0.05, 2], [2500, 7], [3333.33, 4], [0.01, 5]] as Array<[number, number]>) {
      const partes = repartirPorIgual(sobrante, personas);
      expect(partes).toHaveLength(personas);
      expect(Math.round(partes.reduce((s, x) => s + x, 0) * 100)).toBe(Math.round(sobrante * 100));
      expect(Math.round((Math.max(...partes) - Math.min(...partes)) * 100)).toBeLessThanOrEqual(1); // a lo sumo un centavo de diferencia
    }
    expect(repartirPorIgual(100.01, 3)).toEqual([33.34, 33.34, 33.33]);
  });

  it('sin sobrante o sin personas no reparte nada (nunca un NaN ni un negativo)', () => {
    expect(repartirPorIgual(0, 2)).toEqual([0, 0]);
    expect(repartirPorIgual(-5, 2)).toEqual([0, 0]);
    expect(repartirPorIgual(100, 0)).toEqual([]);
    expect(montosConElReparto([], 100)).toEqual([]);
  });

  it('el porcentaje del presupuesto: 100 % para quien cobra todo; sin presupuesto no se divide por cero', () => {
    expect(porcentajeDelPresupuesto(5000, 5000)).toBe(100);
    expect(porcentajeDelPresupuesto(3000, 6000)).toBe(50);
    expect(porcentajeDelPresupuesto(10, 0)).toBe(0);
  });
});

describe('textos del reparto: los mismos en el formulario, la publicación, la postulación, el contrato y el cobro', () => {
  it('el formulario dice que se reparte todo y que no queda saldo a favor', () => {
    const t = textoDelFormularioSiEmpiezaConMenos(2);
    expect(t).toMatch(/con 1 de 2, esa persona cobra el 100 %/);
    expect(t).toMatch(/no queda saldo a favor/);
  });

  it('la publicación y la postulación dicen qué cobra quien empieza', () => {
    expect(textoDeLaPublicacionSiEmpiezaConMenos(3)).toMatch(/con 1 de 3, esa persona cobra el 100 %/);
    expect(textoParaQuienSePostula(2)).toMatch(/si sos la única persona, cobrás el 100 %/);
  });

  it('el aviso a quien trabaja distingue «el 100 %» de «tu parte aumentó» y nombra los montos', () => {
    const solo = avisoParaQuienTrabaja({ titulo: 'Pintar', presupuesto: 5000, personas: 1, lugares: 2, antes: 2500, ahora: 5000 });
    expect(solo.titulo).toBe('Cobrás el 100 % del trabajo');
    expect(solo.mensaje).toMatch(/\$5\.000 en vez de \$2\.500/);
    const varios = avisoParaQuienTrabaja({ titulo: 'Pintar', presupuesto: 6000, personas: 2, lugares: 3, antes: 2000, ahora: 3000 });
    expect(varios.titulo).toBe('Tu parte del trabajo aumentó');
    expect(varios.mensaje).toMatch(/pasa de \$2\.000 a \$3\.000/);
  });

  it('el aviso a quien publicó dice que no queda saldo a favor y por qué', () => {
    const a = avisoParaQuienPublico({ titulo: 'Pintar', presupuesto: 5000, personas: 1, lugares: 2 });
    expect(a.mensaje).toMatch(/admitía empezar con menos/);
    expect(a.mensaje).toMatch(/No queda saldo a favor/);
  });

  it('el renglón del contrato y del cobro explica de dónde sale la diferencia', () => {
    expect(textoDeLaPartePorPlazasSinCubrir(2500, 5000)).toMatch(/pasó de \$2\.500 a \$5\.000/);
  });
});

/** Spec 008, T13 (D10): la ficha de un equipo dice el pago total y el reparto; al ofertar, «tu parte». */
describe('equipo: pago total, reparto y «tu parte» (spec 008, D10)', () => {
  it('el pago total y cuánto cobra cada lugar, en partes iguales', async () => {
    const { textoDelPagoDelEquipo } = await import('../shared/jobs/plazasSinCubrir.js');
    expect(textoDelPagoDelEquipo({ price: 10000, maxWorkers: 2 })).toBe('Pago total $10.000 para 2 lugares: cada lugar cobra $5.000 (el total en partes iguales).');
  });

  it('si exige el equipo completo y no se cubre, no empieza y lo pagado vuelve como saldo a favor', async () => {
    const { textoSiNoSeCubreElEquipo } = await import('../shared/jobs/plazasSinCubrir.js');
    expect(textoSiNoSeCubreElEquipo(3)).toBe('Necesita los 3 trabajadores para empezar: si no se cubren todos los lugares, no empieza y lo pagado vuelve como saldo a favor de quien publicó.');
  });

  it('para pagar distinto, es otro trabajo', async () => {
    const { TEXTO_PARA_PAGAR_DISTINTO } = await import('../shared/jobs/plazasSinCubrir.js');
    expect(TEXTO_PARA_PAGAR_DISTINTO).toBe('Todos los lugares cobran lo mismo: para pagarle distinto a alguien, se publica otro trabajo.');
  });

  it('al ofertar: tu parte, y que la oferta es solo por esa parte', async () => {
    const { textoDeTuParte } = await import('../shared/jobs/plazasSinCubrir.js');
    expect(textoDeTuParte({ price: 10000, maxWorkers: 2 })).toBe('Tu parte es $5.000. Tu oferta, con otro monto o con una cotización, es solo por tu parte, no por el total de $10.000.');
  });
});
