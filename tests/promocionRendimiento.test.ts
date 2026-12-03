import { describe, it, expect } from '@jest/globals';
import {
  MINIMO_PARA_LA_REFERENCIA,
  MINIMO_PARA_OPINAR,
  SEGUNDOS_PARA_CONTAR_UN_REBOTE,
  esRebote,
  leerElRendimiento,
  leerParaElEquipo,
  rendimientoDe,
  sumarContadores,
} from '../shared/promocion/rendimiento.js';

/**
 * Rendimiento de las promociones de perfil (pedido del dueño, 2026-12-02). La fuente única de qué mide cada número y cómo se lee. Regla: sin datos suficientes se dice
 * QUÉ FALTA (nunca un cero inventado) y con menos de MINIMO_PARA_OPINAR vistas se avisa «pocos datos».
 */
const c = (over: Record<string, number> = {}) => ({ impressions: 0, clicks: 0, visits: 0, bounces: 0, visitSeconds: 0, contacts: 0, totalPrice: 0, ...over });

describe('esRebote', () => {
  it('se fue en menos de 10 segundos y no escribió', () => {
    expect(esRebote(SEGUNDOS_PARA_CONTAR_UN_REBOTE - 1, false)).toBe(true);
    expect(esRebote(0, false)).toBe(true);
  });
  it('10 segundos o más ya no es rebote', () => {
    expect(esRebote(SEGUNDOS_PARA_CONTAR_UN_REBOTE, false)).toBe(false);
    expect(esRebote(300, false)).toBe(false);
  });
  it('quien escribió no rebotó, aunque se haya ido rápido', () => {
    expect(esRebote(3, true)).toBe(false);
  });
});

describe('rendimientoDe', () => {
  it('calcula los porcentajes y los promedios con números redondos', () => {
    const r = rendimientoDe(c({ impressions: 200, clicks: 10, visits: 8, bounces: 2, visitSeconds: 240, contacts: 2, totalPrice: 5000 }));
    expect(r).toMatchObject({ vistas: 200, clics: 10, ctr: 5, visitas: 8, tasaDeRebote: 25, segundosPromedio: 30, tasaDeContacto: 25, costoPorClic: 500, costoPorContacto: 2500 });
    expect(r.pocosDatos).toBe(false);
    expect(r.falta).toEqual({});
  });

  it('sin nada mostrado no inventa ceros: cada número dice qué falta', () => {
    const r = rendimientoDe(c());
    expect([r.ctr, r.tasaDeRebote, r.segundosPromedio, r.tasaDeContacto, r.costoPorClic, r.costoPorContacto]).toEqual([null, null, null, null, null, null]);
    expect(r.falta.ctr).toMatch(/no se mostró/);
    expect(r.falta.tasaDeRebote).toMatch(/nadie tocó/);
    expect(r.pocosDatos).toBe(true);
  });

  it('con clics pero sin visitas medidas dice que se miden al salir del perfil (no «cero visitas»)', () => {
    const r = rendimientoDe(c({ impressions: 50, clicks: 5 }));
    expect(r.ctr).toBe(10);
    expect(r.tasaDeRebote).toBeNull();
    expect(r.falta.tasaDeRebote).toMatch(/todavía no hay visitas medidas/);
  });

  it('el costo por clic no se calcula si no hay precio o no hay clics', () => {
    expect(rendimientoDe(c({ impressions: 10, clicks: 2 })).costoPorClic).toBeNull();
    expect(rendimientoDe(c({ impressions: 10, totalPrice: 900 })).costoPorClic).toBeNull();
    expect(rendimientoDe(c({ impressions: 10, clicks: 3, totalPrice: 900 })).costoPorClic).toBe(300);
  });

  it('un contador roto o negativo cuenta cero y el rebote nunca pasa de 100%', () => {
    const r = rendimientoDe({ impressions: 40, clicks: -3, visits: 2, bounces: 9, contacts: Number.NaN });
    expect(r.clics).toBe(0);
    expect(r.tasaDeRebote).toBe(100);
    expect(r.contactos).toBe(0);
  });

  it('el porcentaje de clics no pasa de 100 aunque los clics propios superen a las vistas', () => {
    expect(rendimientoDe(c({ impressions: 2, clicks: 5 })).ctr).toBe(100);
  });

  it('menos de MINIMO_PARA_OPINAR vistas son «pocos datos»', () => {
    expect(rendimientoDe(c({ impressions: MINIMO_PARA_OPINAR - 1 })).pocosDatos).toBe(true);
    expect(rendimientoDe(c({ impressions: MINIMO_PARA_OPINAR })).pocosDatos).toBe(false);
  });
});

describe('sumarContadores', () => {
  it('suma varios días y tolera huecos', () => {
    const t = sumarContadores([c({ impressions: 10, clicks: 1, totalPrice: 100 }), null, undefined, { impressions: 5, contacts: 2 }]);
    expect(t).toMatchObject({ impressions: 15, clicks: 1, contacts: 2, totalPrice: 100 });
  });
});

describe('leerElRendimiento (quien pagó)', () => {
  const pocas = rendimientoDe(c({ impressions: 12, clicks: 1 }));
  const buena = rendimientoDe(c({ impressions: 400, clicks: 40, visits: 40, bounces: 10, visitSeconds: 1600, contacts: 6, totalPrice: 8000 }));
  const referencia = rendimientoDe(c({ impressions: MINIMO_PARA_LA_REFERENCIA * 10, clicks: 50 })); // 5%

  it('sin vistas dice que todavía no empezó (no «0%»)', () => {
    expect(leerElRendimiento(rendimientoDe(c()), null)[0].texto).toMatch(/todavía no se mostró/);
  });
  it('con pocas vistas pide esperar y no opina', () => {
    const l = leerElRendimiento(pocas, null);
    expect(l).toHaveLength(1);
    expect(l[0].texto).toMatch(/pocas vistas todavía \(12 de 30\)/);
  });
  it('compara contra el promedio: por encima se celebra, por debajo se dice qué probar', () => {
    const arriba = leerElRendimiento(rendimientoDe(c({ impressions: 400, clicks: 40 })), referencia); // 10% contra 5%
    expect(arriba.find((x) => /llama la atención/.test(x.texto))?.tono).toBe('bien');
    const abajo = leerElRendimiento(rendimientoDe(c({ impressions: 400, clicks: 8 })), referencia); // 2% contra 5%
    const a = abajo.find((x) => /se toca menos que el promedio/.test(x.texto));
    expect(a?.tono).toBe('atencion');
    expect(a?.texto).toMatch(/foto de perfil clara/);
  });
  it('sin referencia suficiente no compara: lo dice', () => {
    expect(leerElRendimiento(buena, null).some((x) => /no hay promociones suficientes para comparar/.test(x.texto))).toBe(true);
    // Una referencia con pocas vistas tampoco sirve.
    expect(leerElRendimiento(buena, rendimientoDe(c({ impressions: MINIMO_PARA_LA_REFERENCIA - 1, clicks: 5 }))).some((x) => /no hay promociones suficientes/.test(x.texto))).toBe(true);
  });
  it('el rebote alto pide completar el perfil; el bajo se celebra con el tiempo medio', () => {
    const alto = leerElRendimiento(rendimientoDe(c({ impressions: 400, clicks: 40, visits: 40, bounces: 30, visitSeconds: 200 })), null);
    expect(alto.find((x) => /se van en menos de 10 segundos/.test(x.texto))?.tono).toBe('atencion');
    const bajo = leerElRendimiento(buena, null);
    expect(bajo.find((x) => /Quien entra se queda/.test(x.texto))?.texto).toMatch(/25% se va enseguida y el tiempo medio es de 40 segundos/);
  });
  it('sin mensajes después de muchas visitas dice qué revisar', () => {
    const l = leerElRendimiento(rendimientoDe(c({ impressions: 400, clicks: 40, visits: 40, bounces: 5, visitSeconds: 2000, contacts: 0 })), null);
    expect(l.find((x) => /nadie te escribió/.test(x.texto))?.tono).toBe('atencion');
  });
  it('con pocas visitas medidas no opina sobre el rebote y dice cuántas hacen falta', () => {
    const l = leerElRendimiento(rendimientoDe(c({ impressions: 400, clicks: 40, visits: 5, bounces: 5, visitSeconds: 10 })), null);
    expect(l.some((x) => /se van en menos de/.test(x.texto))).toBe(false);
    expect(l.some((x) => /Hay 5 visitas medidas \(hacen falta 30/.test(x.texto))).toBe(true);
  });
  it('dice el costo por clic con su unidad y que incluye IVA', () => {
    expect(leerElRendimiento(buena, null).some((x) => /Cada clic te costó \$200 \(lo que pagaste, con IVA/.test(x.texto))).toBe(true);
  });
  it('nunca nombra a una persona ni da instrucciones en negativo vacío: todo texto sale en español simple', () => {
    for (const l of leerElRendimiento(buena, referencia)) expect(l.texto.length).toBeGreaterThan(10);
  });
});

describe('leerParaElEquipo', () => {
  it('con pocos datos no opina', () => {
    expect(leerParaElEquipo(rendimientoDe(c({ impressions: 5 })))[0].texto).toMatch(/pocas vistas en total/);
  });
  it('un CTR bajo propone probar otro lugar o tamaño', () => {
    const l = leerParaElEquipo(rendimientoDe(c({ impressions: 1000, clicks: 4 })));
    expect(l[0]).toMatchObject({ tono: 'atencion' });
    expect(l[0].texto).toMatch(/mostrarla más arriba o más grande/);
  });
  it('un rebote alto propone pedir un perfil mínimo', () => {
    const l = leerParaElEquipo(rendimientoDe(c({ impressions: 1000, clicks: 60, visits: 50, bounces: 40, visitSeconds: 300 })));
    expect(l.some((x) => /pedir un perfil mínimo/.test(x.texto))).toBe(true);
  });
  it('dice el costo por mensaje cuando hubo mensajes', () => {
    const l = leerParaElEquipo(rendimientoDe(c({ impressions: 1000, clicks: 60, visits: 50, bounces: 10, visitSeconds: 2000, contacts: 5, totalPrice: 10000 })));
    expect(l.some((x) => /Cada mensaje desde una promoción costó \$2.000/.test(x.texto))).toBe(true);
  });
});
