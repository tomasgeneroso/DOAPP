/**
 * @jest-environment node
 */
import { describe, it, expect, jest, beforeEach, afterEach, afterAll } from '@jest/globals';
import request from 'supertest';
import express from 'express';

/**
 * LocationIQ como tercer buscador de direcciones (pedido del dueño, 2026-11-29): «solo debe activarse si cae Photon». La web y la app le preguntan al servidor
 * de DOAPP, que es el único que tiene la clave; lo buscado no puede quedar en una dirección ni en un aviso.
 */
const fallaDe = jest.fn<(componente: string, motivo: unknown) => void>();
jest.unstable_mockModule('../server/services/avisarFalla.js', () => ({ fallaDe: (c: string, m: unknown) => fallaDe(c, m), exitoDe: () => undefined }));

import { alFallarElBuscador, buscarSugerencias, buscarCodigoPostal, configurarTercerBuscador } from '../shared/geo/direcciones.js';
import { buscarLugares, detallesDeUbicacion } from '../shared/geo/lugares.js';

const { buscarEnElTercero, comoPhoton, hayLugarEnElPlan, olvidarElTercerBuscador, ubicarEnElTercero } = await import('../server/services/buscadorDeRespaldo.js');

const TERCERO = '/api/geo/respaldo';
const redDeAntes = global.fetch;
let pedidos: Array<{ url: string; metodo: string; cuerpo: any }> = [];

type Respuesta = { estado?: number; json?: unknown; corte?: boolean };
const contestar = (r: Respuesta) => {
  if (r.corte) return Promise.reject(new TypeError('fetch failed'));
  const estado = r.estado ?? 200;
  return Promise.resolve({ ok: estado >= 200 && estado < 300, status: estado, json: async () => r.json } as Response);
};
const redCon = (guion: { georef?: Respuesta; photon?: Respuesta; tercero?: Respuesta; locationiq?: Respuesta }) => {
  global.fetch = jest.fn(async (url: any, opciones: any = {}) => {
    const u = String(url);
    pedidos.push({ url: u, metodo: opciones.method || 'GET', cuerpo: opciones.body ? JSON.parse(opciones.body) : null });
    if (u.includes('datos.gob.ar')) return contestar(guion.georef ?? { json: {} });
    if (u.includes('photon.komoot.io')) return contestar(guion.photon ?? { json: { features: [] } });
    if (u.includes('locationiq.com')) return contestar(guion.locationiq ?? { json: [] });
    if (u.startsWith(TERCERO)) return contestar(guion.tercero ?? { json: { features: [] } });
    throw new Error('pedido inesperado: ' + u);
  }) as unknown as typeof fetch;
};
const alTercero = () => pedidos.filter((p) => p.url.startsWith(TERCERO));

const figura = (extra: Record<string, unknown> = {}) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-58.83, -27.47] }, properties: { type: 'house', street: 'Junín', housenumber: '1234', city: 'Corrientes', state: 'Corrientes', postcode: '3400', countrycode: 'AR', ...extra } });
const DE_LOCATIONIQ = { json: { type: 'FeatureCollection', features: [figura({ fuente: 'locationiq' })] } };

beforeEach(() => {
  pedidos = [];
  fallaDe.mockClear();
  olvidarElTercerBuscador();
  configurarTercerBuscador(TERCERO);
});
afterEach(() => {
  configurarTercerBuscador(null);
  delete process.env.LOCATIONIQ_API_KEY;
});
afterAll(() => {
  global.fetch = redDeAntes;
});

describe('el tercer buscador se usa SOLO si Photon está caído', () => {
  it('con Georef caído y Photon respondiendo, no se lo llama', async () => {
    redCon({ georef: { estado: 500 }, photon: { json: { features: [figura()] } } });
    const r = await buscarSugerencias('Junín 1234');
    expect(r.direcciones[0].calle).toBe('Junín 1234');
    expect(r.direcciones[0].fuente).toBeUndefined();
    expect(alTercero()).toEqual([]);
  });

  it.each([
    ['responde que no encontró nada', { json: { features: [] } }],
    ['no entiende el texto (400)', { estado: 400 }],
  ])('si Photon %s, no está caído', async (_caso, photon) => {
    redCon({ photon });
    expect(await buscarLugares('Junín 1234')).toEqual([]);
    expect(alTercero()).toEqual([]);
  });

  it.each([
    ['sin conexión', { corte: true }],
    ['con un error suyo', { estado: 503 }],
    ['limitando a DOAPP', { estado: 429 }],
  ])('Photon %s: las sugerencias salen del tercero, marcadas, y lo buscado viaja dentro del pedido', async (_caso, photon) => {
    redCon({ georef: { corte: true }, photon, tercero: DE_LOCATIONIQ });
    const r = await buscarSugerencias('Junín 1234', { provincia: 'Corrientes' });
    expect(r.direcciones).toEqual([expect.objectContaining({ calle: 'Junín 1234', fuente: 'locationiq', lat: -27.47, lon: -58.83 })]);
    expect(alTercero()).toEqual([{ url: TERCERO, metodo: 'POST', cuerpo: { q: 'Junín 1234, Corrientes' } }]);
  });

  it('cubre los otros tres usos de Photon: lugares, datos de un punto y código postal', async () => {
    redCon({ photon: { estado: 502 }, tercero: DE_LOCATIONIQ });
    expect((await buscarLugares('Junín 1234'))[0]).toMatchObject({ calle: 'Junín', numero: '1234', fuente: 'locationiq' });
    expect(await detallesDeUbicacion(-27.47, -58.83)).toMatchObject({ codigoPostal: '3400', ciudad: 'Corrientes' });
    expect(await buscarCodigoPostal(-27.47, -58.83)).toBe('3400');
    expect(alTercero().map((p) => [p.url, p.cuerpo])).toEqual([
      [TERCERO, { q: 'Junín 1234' }],
      [`${TERCERO}/inverso`, { lat: -27.47, lon: -58.83 }],
      [`${TERCERO}/inverso`, { lat: -27.47, lon: -58.83 }],
    ]);
  });

  it('si también falla el tercero, listas vacías y ningún error', async () => {
    redCon({ georef: { corte: true }, photon: { corte: true }, tercero: { corte: true } });
    await expect(buscarSugerencias('Junín 1234')).resolves.toEqual({ direcciones: [], calles: [] });
    await expect(buscarLugares('Junín 1234')).resolves.toEqual([]);
    await expect(detallesDeUbicacion(-27.47, -58.83)).resolves.toBeNull();
  });

  it('sin tercero anotado (como antes), no se pide nada más', async () => {
    configurarTercerBuscador(null);
    redCon({ photon: { estado: 503 } });
    expect(await buscarLugares('Junín 1234')).toEqual([]);
    expect(alTercero()).toEqual([]);
  });
});

describe('se avisa SOLO si fallan todas las opciones (pedido del dueño, 2026-12-07)', () => {
  let avisos = 0;
  beforeEach(() => {
    avisos = 0;
    alFallarElBuscador(() => avisos++);
  });
  afterEach(() => alFallarElBuscador(null));

  it.each([
    ['Georef caído y Photon contesta', { georef: { estado: 503 }, photon: { json: { features: [figura()] } } }],
    ['Georef sin red y Photon contesta', { georef: { corte: true }, photon: { json: { features: [figura()] } } }],
    ['Georef y Photon caídos, LocationIQ (por el servidor) contesta', { georef: { estado: 503 }, photon: { corte: true }, tercero: DE_LOCATIONIQ }],
  ])('%s: la persona tiene sugerencias y no se avisa nada', async (_caso, red) => {
    redCon(red);
    expect((await buscarSugerencias('Junín 1234')).direcciones.length).toBeGreaterThan(0);
    expect(avisos).toBe(0);
    expect(fallaDe).not.toHaveBeenCalled();
  });

  it('Photon caído y el servidor de DOAPP tampoco contesta: un aviso (es el último eslabón)', async () => {
    redCon({ georef: { estado: 503 }, photon: { corte: true }, tercero: { corte: true } });
    expect(await buscarSugerencias('Junín 1234')).toEqual({ direcciones: [], calles: [] });
    expect(avisos).toBe(1);
  });

  it('Photon caído y este cliente sin tercer buscador: un aviso', async () => {
    configurarTercerBuscador(null);
    redCon({ photon: { estado: 503 } });
    expect(await buscarLugares('Junín 1234')).toEqual([]);
    expect(avisos).toBe(1);
  });

  it('Photon caído y el servidor contesta (vacío): el navegador no avisa; si LocationIQ falló, lo avisó el servidor', async () => {
    redCon({ photon: { estado: 502 }, tercero: { json: { features: [] } } });
    expect(await buscarLugares('Junín 1234')).toEqual([]);
    expect(avisos).toBe(0);
  });
});

describe('el servidor habla con LocationIQ', () => {
  const DE_ELLOS = { lat: '-27.47', lon: '-58.83', class: 'place', type: 'house', display_name: '1234 Junín, Corrientes', address: { road: 'Junín', house_number: '1234', city: 'Corrientes', state: 'Corrientes', postcode: '3400', country_code: 'ar' } };

  it('sin clave está apagado: ni un pedido, y como Photon ya había caído, se avisa que fallaron todas las opciones', async () => {
    redCon({});
    expect((await buscarEnElTercero('Junín 1234')).features).toEqual([]);
    expect(pedidos).toEqual([]);
    expect(fallaDe).toHaveBeenCalledTimes(1);
    expect(String(fallaDe.mock.calls[0][1])).toMatch(/Fallaron todas las opciones.*LOCATIONIQ_API_KEY/);
  });

  it('sin cupo en el plan gratis también es «fallaron todas las opciones»', async () => {
    process.env.LOCATIONIQ_API_KEY = 'clave-de-prueba';
    redCon({ locationiq: { json: [DE_ELLOS] } });
    const ahora = Date.now();
    while (hayLugarEnElPlan(ahora)) { /* se llena el segundo */ }
    expect((await buscarEnElTercero('Otra calle 1')).features).toEqual([]);
    expect(pedidos).toEqual([]);
    expect(String(fallaDe.mock.calls[fallaDe.mock.calls.length - 1]?.[1])).toMatch(/Fallaron todas las opciones.*tope/);
  });

  it('con clave pide solo Argentina y contesta con la forma de Photon; lo repetido sale de la memoria', async () => {
    process.env.LOCATIONIQ_API_KEY = 'clave-de-prueba';
    redCon({ locationiq: { json: [DE_ELLOS] } });
    const r = await buscarEnElTercero('Junín 1234');
    expect(r.features[0].geometry.coordinates).toEqual([-58.83, -27.47]);
    expect(r.features[0].properties).toMatchObject({ street: 'Junín', housenumber: '1234', city: 'Corrientes', countrycode: 'AR', type: 'house', fuente: 'locationiq' });
    const u = new URL(pedidos[0].url);
    expect([u.pathname, u.searchParams.get('countrycodes'), u.searchParams.get('q')]).toEqual(['/v1/autocomplete', 'ar', 'Junín 1234']);
    await buscarEnElTercero('Junín 1234');
    expect(pedidos).toHaveLength(1);
  });

  it('el punto del mapa (una sola respuesta, no una lista)', async () => {
    process.env.LOCATIONIQ_API_KEY = 'clave-de-prueba';
    redCon({ locationiq: { json: DE_ELLOS } });
    expect((await ubicarEnElTercero(-27.47, -58.83)).features).toHaveLength(1);
    expect(new URL(pedidos[0].url).pathname).toBe('/v1/reverse');
  });

  it('«no encontré nada» (404) no es una falla; un error suyo avisa SIN lo buscado ni la clave', async () => {
    process.env.LOCATIONIQ_API_KEY = 'clave-de-prueba';
    redCon({ locationiq: { estado: 404 } });
    expect((await buscarEnElTercero('Calle Inventada 1')).features).toEqual([]);
    expect(fallaDe).not.toHaveBeenCalled();

    olvidarElTercerBuscador();
    redCon({ locationiq: { estado: 401 } });
    await buscarEnElTercero('Junín 1234');
    olvidarElTercerBuscador();
    global.fetch = jest.fn(async (url: any) => { throw new TypeError(`fetch failed: ${url}`); }) as unknown as typeof fetch;
    await buscarEnElTercero('Junín 1234');
    expect(fallaDe).toHaveBeenCalledTimes(2);
    for (const [componente, motivo] of fallaDe.mock.calls) {
      expect(componente).toBe('direcciones');
      expect(String(motivo)).toContain('LocationIQ');
      expect(String(motivo)).not.toMatch(/Jun|clave-de-prueba|key=/);
    }
  });

  it('respeta el plan gratis: 2 por segundo, 55 por minuto y 4500 por día', () => {
    const t0 = 1_000_000_000_000;
    expect([hayLugarEnElPlan(t0), hayLugarEnElPlan(t0 + 10), hayLugarEnElPlan(t0 + 20), hayLugarEnElPlan(t0 + 1100)]).toEqual([true, true, false, true]);
    olvidarElTercerBuscador();
    let enElMinuto = 0;
    for (let i = 0; i < 80; i++) if (hayLugarEnElPlan(t0 + i * 600)) enElMinuto++;
    expect(enElMinuto).toBe(55);
    olvidarElTercerBuscador();
    let enElDia = 0;
    for (let i = 0; i < 6000; i++) if (hayLugarEnElPlan(t0 + i * 10_000)) enElDia++;
    expect(enElDia).toBe(4500);
  });

  it('un resultado sin ubicación se descarta', () => {
    expect(comoPhoton({ display_name: 'x' })).toBeNull();
  });

  it('la ruta recibe lo buscado DENTRO del pedido (POST) y valida lo que llega', async () => {
    global.fetch = redDeAntes;
    const app = express();
    app.use(express.json());
    app.use(TERCERO, (await import('../server/routes/geoRespaldo.js')).default);
    expect((await request(app).get(`${TERCERO}?q=Junin`)).status).toBe(404);
    expect((await request(app).post(TERCERO).send({ q: 'ab' })).status).toBe(400);
    expect((await request(app).post(TERCERO).send({ q: 'x'.repeat(300) })).status).toBe(400);
    expect((await request(app).post(`${TERCERO}/inverso`).send({ lat: 'a', lon: 1 })).status).toBe(400);
    const sinClave = await request(app).post(TERCERO).send({ q: 'Junín 1234' });
    expect([sinClave.status, sinClave.body]).toEqual([200, { type: 'FeatureCollection', features: [] }]);
  });
});
