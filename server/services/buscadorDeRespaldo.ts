/**
 * El tercer buscador de direcciones: LocationIQ (pedido del dueño, 2026-11-29: «usarlo como tercera opción, solo si cae Photon»). La web y la app llegan acá solo
 * cuando Photon está caído (`shared/geo/direcciones.ts`).
 *
 *  - La clave (`LOCATIONIQ_API_KEY`) vive solo en el servidor. Sin clave, está apagado y contesta una lista vacía.
 *  - A LocationIQ le llega SOLO el texto o las coordenadas, desde el servidor: ni la dirección de internet de la persona ni nada de su cuenta.
 *  - Lo que se busca es un dato personal: no se escribe en ningún registro ni aviso (tampoco la dirección del pedido, que además lleva la clave).
 *  - Se respeta el plan gratis (2 por segundo, 60 por minuto y 5.000 por día), con un margen.
 *  - La respuesta sale con la forma de Photon, así el resto del código no distingue de dónde vino (salvo por `fuente`, para mostrar el enlace que pide su plan).
 */
import { fallaDe } from './avisarFalla.js';

export const URL_LOCATIONIQ = 'https://us1.locationiq.com/v1';
export const TOPES_DE_LOCATIONIQ = { porSegundo: 2, porMinuto: 55, porDia: 4500 };
const ESPERA_MAXIMA_MS = 3000;
const MEMORIA_MS = 10 * 60 * 1000;

export interface FiguraComoPhoton {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: Record<string, unknown>;
}
export interface RespuestaComoPhoton {
  type: 'FeatureCollection';
  features: FiguraComoPhoton[];
}

const vacia = (): RespuestaComoPhoton => ({ type: 'FeatureCollection', features: [] });
export const hayTercerBuscador = (): boolean => !!process.env.LOCATIONIQ_API_KEY?.trim();

const txt = (x: unknown): string => (typeof x === 'string' ? x.trim() : '');

/** Un resultado de LocationIQ con la forma de uno de Photon. Sin ubicación válida, null. */
export function comoPhoton(r: any): FiguraComoPhoton | null {
  const lat = Number(r?.lat);
  const lon = Number(r?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const a = r?.address || {};
  const calle = txt(a.road);
  const numero = txt(a.house_number);
  const clase = txt(r?.class);
  const tipo = txt(r?.type);
  const type = calle && numero ? 'house'
    : clase === 'highway' ? 'street'
    : ['city', 'town', 'village'].includes(tipo) ? 'city'
    : ['suburb', 'neighbourhood', 'quarter'].includes(tipo) ? 'locality'
    : '';
  const propio = txt(a.name) || txt(r?.display_place) || txt(r?.display_name).split(',')[0].trim();
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: {
      name: type === 'street' ? calle || propio : propio,
      street: calle || (type === 'street' ? propio : ''),
      housenumber: numero,
      locality: txt(a.neighbourhood) || txt(a.suburb) || txt(a.quarter),
      city: txt(a.city) || txt(a.town) || txt(a.village),
      county: txt(a.county),
      state: txt(a.state),
      postcode: txt(a.postcode),
      countrycode: txt(a.country_code).toUpperCase(),
      type,
      fuente: 'locationiq',
    },
  };
}

const pedidos: number[] = [];

/** Si entra un pedido más sin pasarse del plan gratis. Anota el pedido cuando dice que sí. */
export function hayLugarEnElPlan(ahora: number = Date.now()): boolean {
  while (pedidos.length && ahora - pedidos[0] >= 86_400_000) pedidos.shift();
  const enLosUltimos = (ms: number) => pedidos.filter((t) => ahora - t < ms).length;
  if (pedidos.length >= TOPES_DE_LOCATIONIQ.porDia || enLosUltimos(60_000) >= TOPES_DE_LOCATIONIQ.porMinuto || enLosUltimos(1000) >= TOPES_DE_LOCATIONIQ.porSegundo) return false;
  pedidos.push(ahora);
  return true;
}

const memoria = new Map<string, { hasta: number; dato: RespuestaComoPhoton }>();
export function olvidarElTercerBuscador(): void {
  memoria.clear();
  pedidos.length = 0;
}

async function consultar(clave: string, ruta: string, parametros: Record<string, string>, esperado404: boolean): Promise<RespuestaComoPhoton> {
  const guardado = memoria.get(clave);
  if (guardado && guardado.hasta > Date.now()) return guardado.dato;
  // Acá se llega solo con Photon caído (y, en las sugerencias de calle, también Georef): si LocationIQ no puede contestar, fallaron TODAS las opciones y eso sí se
  // avisa (pedido del dueño, 2026-12-07: «solo enviarme si fallan todas las opciones»). Las caídas de una sola opción no avisan: la persona tuvo sus sugerencias.
  if (!hayTercerBuscador()) {
    fallaDe('direcciones', 'Fallaron todas las opciones: Photon no responde y no hay tercer buscador (falta LOCATIONIQ_API_KEY en el .env).');
    return vacia();
  }
  if (!hayLugarEnElPlan()) {
    fallaDe('direcciones', 'Fallaron todas las opciones: Photon no responde y LocationIQ llegó al tope de su plan gratis.');
    return vacia();
  }
  const url = `${URL_LOCATIONIQ}/${ruta}?${new URLSearchParams({ key: process.env.LOCATIONIQ_API_KEY!.trim(), ...parametros })}`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(ESPERA_MAXIMA_MS) });
    // 404 es su manera de decir «no encontré nada»: no es una falla.
    if (r.status === 404 && esperado404) return vacia();
    if (!r.ok) {
      fallaDe('direcciones', `Fallaron todas las opciones: Photon no responde y LocationIQ contestó ${r.status}.`);
      return vacia();
    }
    const json: any = await r.json();
    const lista = Array.isArray(json) ? json : json && typeof json === 'object' ? [json] : [];
    const dato: RespuestaComoPhoton = { type: 'FeatureCollection', features: lista.map(comoPhoton).filter((f): f is FiguraComoPhoton => !!f) };
    if (memoria.size > 500) memoria.clear();
    memoria.set(clave, { hasta: Date.now() + MEMORIA_MS, dato });
    return dato;
  } catch (e) {
    // Solo el nombre del error: el mensaje puede traer la dirección del pedido, con la clave y lo que se buscó.
    fallaDe('direcciones', `Fallaron todas las opciones: Photon no responde y LocationIQ tampoco (${(e as Error)?.name || 'error'}).`);
    return vacia();
  }
}

export const buscarEnElTercero = (q: string): Promise<RespuestaComoPhoton> =>
  consultar(`b:${q.toLowerCase()}`, 'autocomplete', { q, countrycodes: 'ar', limit: '10', addressdetails: '1', normalizecity: '1', 'accept-language': 'es' }, true);

export const ubicarEnElTercero = (lat: number, lon: number): Promise<RespuestaComoPhoton> =>
  consultar(`i:${lat},${lon}`, 'reverse', { lat: String(lat), lon: String(lon), format: 'json', addressdetails: '1', 'accept-language': 'es' }, true);
