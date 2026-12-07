import { describe, it, expect, afterEach, jest } from '@jest/globals';
import {
  alFallarElBuscador,
  ESPERA_MAXIMA_DEL_BUSCADOR_MS,
  alturaEnRango,
  buscarCodigoPostal,
  buscarSugerencias,
  leerCalles,
  normalizarCodigoPostal,
  separarCalleYAltura,
  urlDeCalles,
  urlDeCodigoPostal,
} from '../shared/geo/direcciones.js';

/**
 * Direcciones que EXISTEN: las calles con el rango de números que tienen (Georef/INDEC) y el código postal de la ubicación
 * elegida (OpenStreetMap). Todo con la red simulada: ninguna prueba llama a un servicio externo.
 */

const calles = {
  calles: [
    { nombre: 'AV CORRIENTES', altura: { inicio: { derecha: 0, izquierda: 0 }, fin: { derecha: 6899, izquierda: 6900 } }, localidad_censal: { nombre: 'Ciudad Autónoma de Buenos Aires' }, provincia: { nombre: 'Ciudad Autónoma de Buenos Aires' } },
    { nombre: 'CORRIENTES', altura: { inicio: { derecha: 101, izquierda: 100 }, fin: { derecha: 1899, izquierda: 1898 } }, localidad_censal: { nombre: 'Ayacucho' }, provincia: { nombre: 'Buenos Aires' } },
    { nombre: 'CORRIENTES', altura: { inicio: { derecha: 101, izquierda: 100 }, fin: { derecha: 1899, izquierda: 1898 } }, localidad_censal: { nombre: 'Ayacucho' }, provincia: { nombre: 'Buenos Aires' } }, // repetida
    { nombre: 'SIN RANGO', altura: { inicio: { derecha: 0, izquierda: 0 }, fin: { derecha: 0, izquierda: 0 } } },
    { nombre: '', altura: { fin: { derecha: 10 } } },
  ],
};

describe('separarCalleYAltura', () => {
  it('separa el número del final y deja sin número lo que no lo tiene', () => {
    expect(separarCalleYAltura('Av Corrientes 1234')).toEqual({ calle: 'Av Corrientes', altura: 1234 });
    expect(separarCalleYAltura('  San  Martín,  45 ')).toEqual({ calle: 'San Martín', altura: 45 });
    expect(separarCalleYAltura('Corrientes')).toEqual({ calle: 'Corrientes', altura: null });
    expect(separarCalleYAltura('25 de Mayo 300')).toEqual({ calle: '25 de Mayo', altura: 300 });
    for (const raro of [null, undefined, '', 123]) expect(separarCalleYAltura(raro).altura).toBeNull();
  });
});

describe('leerCalles', () => {
  it('el rango de alturas que existen, sin repetidas ni calles sin rango', () => {
    const r = leerCalles(calles);
    expect(r.map((c) => c.etiqueta)).toEqual([
      'Av Corrientes, Ciudad Autónoma de Buenos Aires (1–6900)',
      'Corrientes, Ayacucho, Buenos Aires (100–1899)',
    ]);
    expect(r[0]).toMatchObject({ calle: 'Av Corrientes', desde: 1, hasta: 6900 });
  });

  it('una misma calle partida por tramos (comunas) se junta en una entrada con todo el rango', () => {
    const tramo = (ini: number, fin: number) => ({ nombre: 'AV CORRIENTES', altura: { inicio: { derecha: ini, izquierda: ini }, fin: { derecha: fin, izquierda: fin + 1 } }, localidad_censal: { nombre: 'CABA' }, provincia: { nombre: 'CABA' } });
    const r = leerCalles({ calles: [tramo(0, 1800), tramo(1801, 3400), tramo(3401, 6899)] });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ calle: 'Av Corrientes', desde: 1, hasta: 6900 });
  });

  it('una respuesta rara da una lista vacía', () => {
    for (const raro of [null, undefined, {}, [], 'x', { calles: 'no' }, { calles: [null, 1, {}] }]) expect(leerCalles(raro)).toEqual([]);
  });

  it('alturaEnRango', () => {
    const c = { desde: 100, hasta: 1899 };
    expect([alturaEnRango(99, c), alturaEnRango(100, c), alturaEnRango(1899, c), alturaEnRango(1900, c)]).toEqual([false, true, true, false]);
  });

  it('urlDeCalles: no busca con poco texto y escapa lo escrito', () => {
    expect(urlDeCalles('ab')).toBeNull();
    expect(urlDeCalles('Av. Santa Fe & más')).toContain('nombre=Av.%20Santa%20Fe%20%26%20m%C3%A1s');
  });
});

describe('buscarSugerencias (con la red simulada)', () => {
  const original = (globalThis as any).fetch;
  afterEach(() => {
    (globalThis as any).fetch = original;
  });
  const simular = (respuestas: Record<string, unknown>) => {
    (globalThis as any).fetch = jest.fn(async (url: any) => {
      const clave = Object.keys(respuestas).find((k) => String(url).includes(k));
      if (!clave) return { ok: false, json: async () => ({}) };
      return { ok: true, json: async () => respuestas[clave] };
    });
  };
  const dirs = { direcciones: [{ altura: { valor: 1234 }, calle: { nombre: 'AV CORRIENTES' }, localidad_censal: { nombre: 'CABA' }, provincia: { nombre: 'CABA' }, ubicacion: { lat: -34.6, lon: -58.38 } }] };

  it('con un número que existe, devuelve la dirección con su ubicación', async () => {
    simular({ '/direcciones': dirs });
    const r = await buscarSugerencias('Av Corrientes 1234');
    expect(r.direcciones[0]).toMatchObject({ calle: 'Av Corrientes 1234', lat: -34.6, lon: -58.38 });
    expect(r.calles).toEqual([]);
    expect(r.alturaInexistente).toBeUndefined();
  });

  it('sin número, ofrece las calles con el rango de números que existen', async () => {
    simular({ '/calles': calles });
    const r = await buscarSugerencias('Corrientes');
    expect(r.direcciones).toEqual([]);
    expect(r.calles.map((c) => `${c.desde}-${c.hasta}`)).toEqual(['1-6900', '100-1899']);
  });

  it('con un número que NO existe en ninguna calle con ese nombre, lo dice y da el mayor que existe', async () => {
    simular({ '/direcciones': { direcciones: [] }, '/calles': calles });
    const r = await buscarSugerencias('Corrientes 99999');
    expect(r.direcciones).toEqual([]);
    expect(r.alturaInexistente).toEqual({ altura: 99999, mayor: 6900 });
    expect(r.calles.length).toBe(2);
  });

  it('si OTRA calle del mismo nombre sí tiene ese número, no dice que no existe (ofrece esa)', async () => {
    simular({ '/direcciones': { direcciones: [] }, '/calles': calles });
    const r = await buscarSugerencias('Corrientes 150');
    expect(r.alturaInexistente).toBeUndefined();
    expect(r.calles.map((c) => c.hasta)).toEqual([6900, 1899]);
  });

  it('sin red o con error de la API, listas vacías (nunca un error)', async () => {
    (globalThis as any).fetch = jest.fn(async () => {
      throw new Error('sin red');
    });
    expect(await buscarSugerencias('Corrientes 12')).toEqual({ direcciones: [], calles: [] });
    expect(await buscarSugerencias('Corrientes')).toEqual({ direcciones: [], calles: [] });
    (globalThis as any).fetch = jest.fn(async () => ({ ok: false, json: async () => ({}) }));
    expect(await buscarSugerencias('Corrientes')).toEqual({ direcciones: [], calles: [] });
  });
});

describe('cuando Georef no contesta, las sugerencias salen de Photon', () => {
  const original = (globalThis as any).fetch;
  afterEach(() => {
    (globalThis as any).fetch = original;
    alFallarElBuscador(null);
    jest.useRealTimers();
  });
  const punto = (p: Record<string, unknown>, lat = -27.47, lon = -58.83) => ({ geometry: { coordinates: [lon, lat] }, properties: { countrycode: 'AR', ...p } });
  const photon = {
    features: [
      punto({ type: 'house', street: 'San Martín', housenumber: '867', city: 'Rosario', state: 'Santa Fe' }, -32.9, -60.6),
      punto({ type: 'street', name: 'San Martín', city: 'Corrientes', state: 'Corrientes' }),
      punto({ type: 'house', street: 'San Martín', housenumber: '20', city: 'Goya', state: 'Corrientes' }),
      punto({ type: 'city', name: 'San Martín', state: 'Corrientes' }), // no es una calle
      { geometry: { coordinates: [-56.1, -34.9] }, properties: { countrycode: 'UY', type: 'street', name: 'San Martín', state: 'Montevideo' } },
    ],
  };
  const conGeoref = (georef: () => Promise<unknown>) => {
    const pedidos: string[] = [];
    (globalThis as any).fetch = jest.fn(async (url: any, op: any) => {
      pedidos.push(String(url));
      if (String(url).includes('photon')) return { ok: true, status: 200, json: async () => photon };
      return georef.call(op);
    });
    return pedidos;
  };
  const caido = async () => ({ ok: false, status: 503, json: async () => ({}) });

  it('con número: conserva el que escribió la persona, de la provincia elegida y su ciudad primero, sin decir que no existe ni inventar la ubicación', async () => {
    let fallas = 0;
    alFallarElBuscador(() => fallas++);
    const pedidos = conGeoref(caido);
    const r = await buscarSugerencias('San Martin 867', { provincia: 'Corrientes', ciudad: 'Goya' });
    expect(r.direcciones.map((d) => d.etiqueta)).toEqual(['San Martín 867, Goya, Corrientes', 'San Martín 867, Corrientes']);
    expect(r.direcciones.every((d) => d.lat === undefined)).toBe(true);
    expect([r.calles, r.alturaInexistente]).toEqual([[], undefined]);
    expect(fallas).toBe(0); // Photon contestó: la persona tuvo sus sugerencias y no se avisa (solo se avisa si fallan todas las opciones, 2026-12-07)
    expect(pedidos).toHaveLength(2); // Georef una vez y Photon una vez: no se insiste con el que está caído
    expect(pedidos[1]).toContain('countrycode=AR');
  });

  it('si Photon tiene justo ese número, da su ubicación; sin número, solo el nombre de la calle', async () => {
    conGeoref(caido);
    const exacta = await buscarSugerencias('San Martin 867', { provincia: 'Santa Fe' });
    expect(exacta.direcciones).toEqual([{ etiqueta: 'San Martín 867, Rosario, Santa Fe', calle: 'San Martín 867', ciudad: 'Rosario', provincia: 'Santa Fe', lat: -32.9, lon: -60.6 }]);
    const sinNumero = await buscarSugerencias('San Martin');
    expect(sinNumero.direcciones.map((d) => d.calle)).toEqual(['San Martín', 'San Martín', 'San Martín']);
    expect(sinNumero.direcciones.every((d) => d.lat === undefined)).toBe(true);
  });

  it('si Georef TARDA, se lo da por caído a los 4 segundos', async () => {
    jest.useFakeTimers();
    let fallas = 0;
    alFallarElBuscador(() => fallas++);
    conGeoref(() => new Promise(() => undefined));
    const pedido = buscarSugerencias('San Martin 20');
    await jest.advanceTimersByTimeAsync(ESPERA_MAXIMA_DEL_BUSCADOR_MS + 50);
    expect((await pedido).direcciones.length).toBeGreaterThan(0);
    expect(fallas).toBe(0); // Photon cubrió a Georef: no fallaron todas las opciones
  });

  it('si la persona siguió escribiendo (pedido cancelado) no se avisa ninguna falla ni se pregunta a Photon', async () => {
    let fallas = 0;
    alFallarElBuscador(() => fallas++);
    const control = new AbortController();
    const pedidos = conGeoref(async () => {
      control.abort();
      throw Object.assign(new Error('cancelado'), { name: 'AbortError' });
    });
    expect(await buscarSugerencias('San Martin 20', { signal: control.signal })).toEqual({ direcciones: [], calles: [] });
    expect([fallas, pedidos.length]).toEqual([0, 1]);
  });

  it('un texto que Georef no entiende (400) no es una caída: no se pregunta a Photon', async () => {
    const pedidos = conGeoref(async () => ({ ok: false, status: 400, json: async () => ({}) }));
    expect(await buscarSugerencias('San Martin')).toEqual({ direcciones: [], calles: [] });
    expect(pedidos.some((u) => u.includes('photon'))).toBe(false);
  });
});

describe('código postal', () => {
  const original = (globalThis as any).fetch;
  afterEach(() => {
    (globalThis as any).fetch = original;
  });

  it('solo acepta formatos argentinos', () => {
    for (const ok of ['1043', 'C1043', 'c1043aaj', ' C1043AAJ ', 'B 1900']) expect(normalizarCodigoPostal(ok)).not.toBeNull();
    expect(normalizarCodigoPostal('c1043aaj')).toBe('C1043AAJ');
    expect(normalizarCodigoPostal('B 1900')).toBe('B1900');
    for (const mal of ['', 'abc', '12345', 'C1043A', '10-43', 'SW1A 1AA', null, undefined, 1043.5]) expect(normalizarCodigoPostal(mal)).toBeNull();
  });

  it('la dirección de consulta lleva la ubicación y rechaza coordenadas imposibles', () => {
    expect(urlDeCodigoPostal(-34.6, -58.38)).toContain('lat=-34.6&lon=-58.38');
    for (const [la, lo] of [[undefined, 1], [95, 0], [0, 200], ['x', 'y'], [null, null]]) expect(urlDeCodigoPostal(la, lo)).toBeNull();
  });

  it('lee el código postal de la respuesta, solo si es de Argentina y tiene forma de código postal argentino', async () => {
    const responde = (j: unknown, ok = true) => {
      (globalThis as any).fetch = jest.fn(async () => ({ ok, json: async () => j }));
    };
    const punto = (propiedades: Record<string, unknown>) => ({ geometry: { coordinates: [-58.38, -34.6] }, properties: propiedades });
    const con = (...p: Array<Record<string, unknown>>) => ({ features: p.map(punto) });
    responde(con({ postcode: 'C1043AAJ', countrycode: 'AR' }));
    expect(await buscarCodigoPostal(-34.6, -58.38)).toBe('C1043AAJ');
    responde(con({ countrycode: 'AR' }, { postcode: '8400', countrycode: 'AR' })); // el primero no tiene: sirve el siguiente
    expect(await buscarCodigoPostal(-41.1, -71.3)).toBe('8400');
    responde(con({ postcode: '1100', countrycode: 'UY' })); // otro país
    expect(await buscarCodigoPostal(-34.9, -56.1)).toBeNull();
    responde(con({ postcode: 'basura', countrycode: 'AR' }));
    expect(await buscarCodigoPostal(-34.6, -58.38)).toBeNull();
    responde(con({}));
    expect(await buscarCodigoPostal(-34.6, -58.38)).toBeNull();
    responde({}, false);
    expect(await buscarCodigoPostal(-34.6, -58.38)).toBeNull();
  });

  it('sin coordenadas no pregunta nada; sin red, null', async () => {
    const f = jest.fn(async () => ({ ok: true, json: async () => ({}) }));
    (globalThis as any).fetch = f;
    expect(await buscarCodigoPostal(undefined, undefined)).toBeNull();
    expect(f).not.toHaveBeenCalled();
    (globalThis as any).fetch = jest.fn(async () => {
      throw new Error('sin red');
    });
    expect(await buscarCodigoPostal(-34.6, -58.38)).toBeNull();
  });
});
