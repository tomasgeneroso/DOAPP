/**
 * Sugerencias de dirección para Configuración → Dirección (web y app).
 *
 * Usa la API pública de Georef (datos.gob.ar, Argentina): sin clave, con CORS abierto, y devuelve la calle, la altura, la localidad
 * y la provincia ya separadas, que es lo que piden los campos. Las sugerencias son una ayuda: la persona siempre puede escribir
 * a mano (si la calle no está, el formulario sigue igual). Si Georef no contesta o tarda demasiado, las sugerencias salen de Photon (OpenStreetMap), sin los rangos
 * de números; y si Photon también está caído, de LocationIQ (a través del servidor de DOAPP). El código postal no lo da Georef: se pide a Photon.
 */

export interface SugerenciaDeDireccion {
  /** Lo que se muestra en la lista: «Corrientes 1234, Rafaela, Santa Fe». */
  etiqueta: string;
  /** Calle y altura, para el campo «Calle y número». */
  calle: string;
  ciudad: string;
  provincia: string;
  lat?: number;
  lon?: number;
  /** Cuando la sugerencia salió del tercer buscador: su plan pide un enlace visible («Search by LocationIQ.com»). */
  fuente?: 'locationiq';
}

export const URL_GEOREF = 'https://apis.datos.gob.ar/georef/api/direcciones';
export const MINIMO_PARA_BUSCAR = 4;
export const MAXIMO_DE_SUGERENCIAS = 6;

/** La dirección de consulta, o null si todavía es muy corta para buscar. */
/** Acota la búsqueda a una provincia (y, si se sabe, a una localidad): así no ofrece «San Luis» de otra punta del país. */
export interface ContextoGeografico {
  provincia?: string;
  ciudad?: string;
}

const conContexto = (url: string, c?: ContextoGeografico): string =>
  url + (c?.provincia ? `&provincia=${encodeURIComponent(c.provincia)}` : '') + (c?.provincia && c?.ciudad ? `&localidad_censal=${encodeURIComponent(c.ciudad)}` : '');

export function urlDeBusqueda(texto: unknown, max: number = MAXIMO_DE_SUGERENCIAS, contexto?: ContextoGeografico): string | null {
  const t = String(texto ?? '').replace(/\s+/g, ' ').trim();
  if (t.length < MINIMO_PARA_BUSCAR) return null;
  return conContexto(`${URL_GEOREF}?direccion=${encodeURIComponent(t)}&max=${Math.min(Math.max(1, Math.floor(max) || 1), 10)}&campos=completo`, contexto);
}

const CHICAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'el']);

/** «AV SANTA FE» → «Av Santa Fe»; las palabras de enlace quedan en minúscula (salvo al principio). */
export function aCasoTitulo(texto: string): string {
  return texto
    .toLowerCase()
    .split(/(\s+)/)
    .map((p, i) => (/^\s*$/.test(p) ? p : i > 0 && CHICAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join('')
    .trim();
}

const texto = (x: any): string => (typeof x === 'string' ? x.trim() : '');
const numero = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);

/** Lee la respuesta de Georef. Lo que venga raro da una lista vacía, nunca un error. */
export function leerSugerencias(json: unknown): SugerenciaDeDireccion[] {
  const lista = (json as any)?.direcciones;
  if (!Array.isArray(lista)) return [];
  const vistas = new Set<string>();
  const salida: SugerenciaDeDireccion[] = [];
  for (const d of lista) {
    const nombre = texto(d?.calle?.nombre);
    if (!nombre) continue;
    const altura = numero(d?.altura?.valor);
    const calle = `${aCasoTitulo(nombre)}${altura ? ` ${altura}` : ''}`;
    const ciudad = aCasoTitulo(texto(d?.localidad_censal?.nombre) || texto(d?.departamento?.nombre));
    const provincia = aCasoTitulo(texto(d?.provincia?.nombre));
    const etiqueta = [calle, ciudad, provincia === ciudad ? '' : provincia].filter(Boolean).join(', ');
    if (vistas.has(etiqueta)) continue;
    vistas.add(etiqueta);
    salida.push({ etiqueta, calle, ciudad, provincia, lat: numero(d?.ubicacion?.lat), lon: numero(d?.ubicacion?.lon) });
  }
  return salida;
}

/** Busca sugerencias. Cualquier falla (sin red, límite, respuesta rara) devuelve una lista vacía. */
let avisoDeFalla: (() => void) | null = null;

/** La web y la app anotan acá a quién contarle que un buscador de direcciones falló. */
export function alFallarElBuscador(fn: (() => void) | null): void {
  avisoDeFalla = fn;
}

/** Un error del propio servidor del buscador (o que nos limitó). Un texto que no entendió no es una falla suya. */
const esErrorDelServidor = (estado: number): boolean => estado >= 500 || estado === 403 || estado === 429;

/**
 * Se avisa SOLO cuando fallaron todas las opciones (pedido del dueño, 2026-12-07: «dejar de mandarme correos cada vez que falla lo de geolocalización, solo
 * enviarme si fallan todas las opciones»). Que Georef no conteste y Photon sí, o que Photon no conteste y LocationIQ sí, no es una falla para la persona: ella
 * recibió sus sugerencias. Por eso `pedir` no avisa nada y el aviso sale del ÚLTIMO eslabón:
 *  - Photon caído y este cliente sin tercer buscador, o el servidor de DOAPP que no contesta: lo avisa el navegador (`pedirAPhoton`);
 *  - Photon caído y LocationIQ que falla, sin clave o sin cupo: lo avisa el servidor, que es quien habla con LocationIQ (`services/buscadorDeRespaldo.ts`).
 */
export function anotarFallaDelBuscador(que: { estado?: number; error?: unknown }): void {
  if ((que.error as { name?: string } | undefined)?.name === 'AbortError') return;
  if (que.estado !== undefined && !esErrorDelServidor(que.estado)) return;
  try {
    avisoDeFalla?.();
  } catch { /* avisar nunca rompe la búsqueda */ }
}

/** Lo que se espera a un buscador antes de darlo por caído: Georef a veces no falla, tarda. */
export const ESPERA_MAXIMA_DEL_BUSCADOR_MS = 4000;

/**
 * Pide a un buscador con tiempo máximo. `caido` es verdadero solo si falló él (sin red, demora o error de su servidor): no si la persona siguió escribiendo y se
 * canceló el pedido, ni si el buscador no entendió el texto. Nunca lanza.
 */
async function pedir(url: string | null, signal?: AbortSignal, { headers, anotar = false, cuerpo }: { headers?: Record<string, string>; anotar?: boolean; cuerpo?: object } = {}): Promise<{ json: unknown; caido: boolean }> {
  if (!url || signal?.aborted) return { json: null, caido: false };
  const corte = new AbortController();
  const cancelar = () => corte.abort();
  signal?.addEventListener('abort', cancelar);
  let reloj: ReturnType<typeof setTimeout> | undefined;
  try {
    const demora = new Promise<never>((_, rechazar) => {
      reloj = setTimeout(() => {
        corte.abort();
        rechazar(new Error('El buscador de direcciones tardó demasiado'));
      }, ESPERA_MAXIMA_DEL_BUSCADOR_MS);
    });
    const respuesta = (async () => {
      const envio = cuerpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : headers ? { headers } : {};
      const r = await fetch(url, { signal: corte.signal, ...envio });
      return { estado: r.status, ok: r.ok, json: r.ok ? await r.json() : null };
    })();
    const r = await Promise.race([respuesta, demora]);
    if (r.ok) return { json: r.json, caido: false };
    if (anotar) anotarFallaDelBuscador({ estado: r.estado });
    return { json: null, caido: r.estado === undefined || esErrorDelServidor(r.estado) };
  } catch (error) {
    if (signal?.aborted) return { json: null, caido: false };
    if (anotar) anotarFallaDelBuscador({ error: (error as Error)?.name === 'AbortError' ? new Error('El buscador de direcciones tardó demasiado') : error });
    return { json: null, caido: true };
  } finally {
    clearTimeout(reloj);
    signal?.removeEventListener('abort', cancelar);
  }
}

export async function buscarDirecciones(consulta: string, opciones: { signal?: AbortSignal } & ContextoGeografico = {}): Promise<SugerenciaDeDireccion[]> {
  return leerSugerencias((await pedir(urlDeBusqueda(consulta, MAXIMO_DE_SUGERENCIAS, opciones), opciones.signal)).json);
}

// ───────────────────────── Alturas que existen y código postal ─────────────────────────

/** Una calle con las alturas que existen en ella (Georef/INDEC). */
export interface CalleSugerida {
  etiqueta: string;
  /** Solo el nombre de la calle: falta el número. */
  calle: string;
  ciudad: string;
  provincia: string;
  desde: number;
  hasta: number;
}

export const URL_GEOREF_CALLES = 'https://apis.datos.gob.ar/georef/api/calles';

/** «Av Corrientes 1234» → { calle: 'Av Corrientes', altura: 1234 }. Sin número al final, altura null. */
export function separarCalleYAltura(texto: unknown): { calle: string; altura: number | null } {
  const t = String(texto ?? '').replace(/\s+/g, ' ').trim();
  const m = t.match(/^(.*?)[\s,]+(\d{1,6})$/);
  if (!m || !m[1].trim()) return { calle: t, altura: null };
  return { calle: m[1].trim().replace(/[,]+$/, ''), altura: Number(m[2]) };
}

export function urlDeCalles(nombre: unknown, max: number = MAXIMO_DE_SUGERENCIAS, contexto?: ContextoGeografico): string | null {
  const t = String(nombre ?? '').replace(/\s+/g, ' ').trim();
  if (t.length < MINIMO_PARA_BUSCAR) return null;
  return conContexto(`${URL_GEOREF_CALLES}?nombre=${encodeURIComponent(t)}&max=${Math.min(Math.max(1, Math.floor(max) || 1), 10)}&campos=nombre,altura,localidad_censal,provincia`, contexto);
}

/**
 * Lee la respuesta de `calles`. Lo que venga raro o sin rango de alturas se descarta (no se inventa un rango). Una misma calle
 * viene partida por tramos (por ejemplo por comuna): se junta en UNA entrada con el rango de todos los tramos.
 */
export function leerCalles(json: unknown): CalleSugerida[] {
  const lista = (json as any)?.calles;
  if (!Array.isArray(lista)) return [];
  const porClave = new Map<string, CalleSugerida>();
  for (const c of lista) {
    const nombre = texto(c?.nombre);
    if (!nombre) continue;
    const a = c?.altura;
    const ints = [a?.inicio?.derecha, a?.inicio?.izquierda].map(numero).filter((x): x is number => x !== undefined && x > 0);
    const fins = [a?.fin?.derecha, a?.fin?.izquierda].map(numero).filter((x): x is number => x !== undefined);
    const hasta = fins.length ? Math.max(...fins) : 0;
    if (hasta < 1) continue;
    // Muchas calles empiezan en 0: el primer número que existe es el 1.
    const desde = ints.length ? Math.min(...ints, hasta) : 1;
    const calle = aCasoTitulo(nombre);
    const ciudad = aCasoTitulo(texto(c?.localidad_censal?.nombre));
    const provincia = aCasoTitulo(texto(c?.provincia?.nombre));
    const k = [calle, ciudad, provincia].join('|');
    const previa = porClave.get(k);
    if (previa) {
      previa.desde = Math.min(previa.desde, desde);
      previa.hasta = Math.max(previa.hasta, hasta);
    } else {
      porClave.set(k, { etiqueta: '', calle, ciudad, provincia, desde, hasta });
    }
  }
  return [...porClave.values()].map((c) => ({
    ...c,
    etiqueta: `${[c.calle, c.ciudad, c.provincia === c.ciudad ? '' : c.provincia].filter(Boolean).join(', ')} (${c.desde}–${c.hasta})`,
  }));
}

export const alturaEnRango = (altura: number, c: Pick<CalleSugerida, 'desde' | 'hasta'>): boolean => altura >= c.desde && altura <= c.hasta;

export interface ResultadoDeBusqueda {
  /** Direcciones completas (calle + número que existe), con coordenadas. */
  direcciones: SugerenciaDeDireccion[];
  /** Calles con el rango de números que tienen: cuando todavía no hay número, o el número escrito no existe. */
  calles: CalleSugerida[];
  /** El número escrito no existe en ninguna calle con ese nombre. */
  alturaInexistente?: { altura: number; mayor: number };
}

/**
 * Sugerencias de dirección:
 *  - con número: las direcciones que Georef reconoce (calle + número dentro del rango de la calle), con su ubicación;
 *  - sin número: las calles con su rango de números («1–6899»), para elegir y escribir un número que exista;
 *  - con un número que no existe en la calle: lo dice y ofrece las calles con su rango;
 *  - si Georef no contesta: las calles que conoce Photon (ver `sugerenciasDeRespaldo`).
 * Cualquier falla (sin red, límite, respuesta rara) termina en listas vacías, nunca en un error: la persona siempre puede escribir a mano.
 */
export async function buscarSugerencias(consulta: string, opciones: { signal?: AbortSignal } & ContextoGeografico = {}): Promise<ResultadoDeBusqueda> {
  const { calle, altura } = separarCalleYAltura(consulta);
  if (altura !== null) {
    const completa = await pedir(urlDeBusqueda(consulta, MAXIMO_DE_SUGERENCIAS, opciones), opciones.signal);
    if (completa.caido) return buscarConElRespaldo(calle, altura, opciones);
    const direcciones = leerSugerencias(completa.json);
    if (direcciones.length > 0) return { direcciones, calles: [] };
    const porCalle = await pedir(urlDeCalles(calle, MAXIMO_DE_SUGERENCIAS, opciones), opciones.signal);
    if (porCalle.caido) return buscarConElRespaldo(calle, altura, opciones);
    const calles = leerCalles(porCalle.json);
    if (calles.length === 0) return { direcciones: [], calles: [] };
    const sirven = calles.filter((c) => alturaEnRango(altura, c));
    // Si alguna calle sí tiene ese número, Georef simplemente no lo ubicó: se ofrecen esas calles y no se dice que no existe.
    if (sirven.length > 0) return { direcciones: [], calles: sirven };
    return { direcciones: [], calles, alturaInexistente: { altura, mayor: Math.max(...calles.map((c) => c.hasta)) } };
  }
  const soloCalle = await pedir(urlDeCalles(calle, MAXIMO_DE_SUGERENCIAS, opciones), opciones.signal);
  if (soloCalle.caido) return buscarConElRespaldo(calle, null, opciones);
  return { direcciones: [], calles: leerCalles(soloCalle.json) };
}

// Lo que Georef no trae (lugares por nombre, código postal y barrio de un punto) se pide a Photon (photon.komoot.io, datos de OpenStreetMap). Es un servidor
// público y gratuito: admite buscar mientras se escribe y pide un uso razonable («extensive usage will be throttled or completely banned», sin garantía de
// disponibilidad). Cuando el uso crezca corresponde instalar un Photon propio o pasar a un servicio pago: alcanza con cambiar esta dirección (y la CSP).
export const URL_PHOTON = 'https://photon.komoot.io';
export const URL_PHOTON_BUSQUEDA = `${URL_PHOTON}/api`;
export const URL_PHOTON_INVERSO = `${URL_PHOTON}/reverse`;
/** Photon no ofrece español: «default» devuelve cada nombre como se lo llama en el lugar, que en la Argentina es en español. */
export const IDIOMA_PHOTON = 'default';

export interface LugarDePhoton {
  propiedades: Record<string, unknown>;
  lat: number;
  lon: number;
}

// ───────────────────────── Tercer buscador: solo si Photon está caído ─────────────────────────

let urlDelTercero: string | null = null;

/**
 * La web y la app anotan acá la dirección del tercer buscador EN EL SERVIDOR DE DOAPP (`…/api/geo/respaldo`), que consulta a LocationIQ con la clave que no sale
 * del servidor y responde con la misma forma que Photon. Sin clave configurada, el servidor contesta una lista vacía. Lo buscado viaja DENTRO del pedido (POST):
 * una dirección escrita en la URL quedaría en los registros por donde pasa.
 */
export function configurarTercerBuscador(url: string | null): void {
  urlDelTercero = url;
}

/** Lo que se le pregunta al tercero: un texto, o un punto del mapa. */
export type ConsultaAlTercero = { q: string } | { lat: number; lon: number };

/**
 * Pide a Photon y, SOLO si Photon está caído (sin red, demora o error de su servidor), al tercer buscador. Que Photon no encuentre nada no es una caída. Nunca lanza.
 */
export async function pedirAPhoton(urlDePhoton: string, consulta: ConsultaAlTercero, signal?: AbortSignal, headers?: Record<string, string>): Promise<unknown> {
  const photon = await pedir(urlDePhoton, signal, { headers });
  if (!photon.caido) return photon.json;
  // Photon caído y no hay a quién más preguntar: fallaron todas las opciones.
  if (!urlDelTercero) {
    anotarFallaDelBuscador({ estado: 503 });
    return photon.json;
  }
  const destino = 'q' in consulta ? urlDelTercero : `${urlDelTercero}/inverso`;
  // Si el servidor de DOAPP contesta, las fallas de LocationIQ (o que no haya clave o cupo) las anota él; si no contesta, este es el último eslabón.
  return (await pedir(destino, signal, { anotar: true, cuerpo: consulta })).json;
}

const deQueBuscador = (p: Record<string, unknown>): { fuente?: 'locationiq' } => (p.fuente === 'locationiq' ? { fuente: 'locationiq' } : {});

/** Los resultados de Photon (GeoJSON) que sirven: con ubicación y de la Argentina. Una respuesta rara da una lista vacía. */
export function lugaresDePhoton(json: unknown): LugarDePhoton[] {
  const lista = (json as { features?: unknown } | null | undefined)?.features;
  if (!Array.isArray(lista)) return [];
  const salida: LugarDePhoton[] = [];
  for (const f of lista as any[]) {
    const p = f?.properties;
    const lon = numero(f?.geometry?.coordinates?.[0]);
    const lat = numero(f?.geometry?.coordinates?.[1]);
    if (!p || lat === undefined || lon === undefined) continue;
    if (p.countrycode && String(p.countrycode).toUpperCase() !== 'AR') continue;
    salida.push({ propiedades: p, lat, lon });
  }
  return salida;
}

const sinTildes = (t: string): string => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const mismaZona = (a: string, b: string): boolean => !!a && !!b && (sinTildes(a).startsWith(sinTildes(b)) || sinTildes(b).startsWith(sinTildes(a)));

/**
 * Lo que se ofrece cuando Georef no contesta: las calles que conoce Photon, de la provincia elegida. Photon no sabe qué números existen, así que se conserva el que
 * escribió la persona (nunca se dice que no existe) y solo se da la ubicación exacta si Photon tiene justo ese número.
 */
export function sugerenciasDeRespaldo(json: unknown, altura: number | null, contexto?: ContextoGeografico): SugerenciaDeDireccion[] {
  const vistas = new Set<string>();
  const salida: SugerenciaDeDireccion[] = [];
  for (const { propiedades: p, lat, lon } of lugaresDePhoton(json)) {
    const nombre = texto(p.street) || (p.type === 'street' ? texto(p.name) : '');
    if (!nombre) continue;
    const provincia = texto(p.state);
    if (contexto?.provincia && !mismaZona(provincia, contexto.provincia)) continue;
    const ciudad = texto(p.city) || texto(p.county);
    const calle = altura === null ? nombre : `${nombre} ${altura}`;
    const etiqueta = [calle, ciudad, provincia === ciudad ? '' : provincia].filter(Boolean).join(', ');
    if (vistas.has(etiqueta)) continue;
    vistas.add(etiqueta);
    const exacta = altura !== null && Number(texto(p.housenumber)) === altura;
    salida.push({ etiqueta, calle, ciudad, provincia, ...(exacta ? { lat, lon } : {}), ...deQueBuscador(p) });
  }
  // Las de la localidad elegida, primero.
  const deLaCiudad = (x: SugerenciaDeDireccion) => (contexto?.ciudad && mismaZona(x.ciudad, contexto.ciudad) ? 0 : 1);
  return salida.sort((a, b) => deLaCiudad(a) - deLaCiudad(b)).slice(0, MAXIMO_DE_SUGERENCIAS);
}

async function buscarConElRespaldo(calle: string, altura: number | null, opciones: { signal?: AbortSignal } & ContextoGeografico): Promise<ResultadoDeBusqueda> {
  const escrito = [calle, altura].filter((x) => x !== null && x !== '').join(' ').trim();
  if (escrito.length < MINIMO_PARA_BUSCAR) return { direcciones: [], calles: [] };
  const q = [escrito, opciones.ciudad, opciones.provincia].filter(Boolean).join(', ');
  const json = await pedirAPhoton(`${URL_PHOTON_BUSQUEDA}?countrycode=AR&lang=${IDIOMA_PHOTON}&limit=10&q=${encodeURIComponent(q)}`, { q }, opciones.signal);
  return { direcciones: sugerenciasDeRespaldo(json, altura, opciones), calles: [] };
}

/** Códigos postales argentinos: 4 dígitos (1043), con letra (C1043) o CPA completo (C1043AAJ). Lo demás no se usa. */
export function normalizarCodigoPostal(v: unknown): string | null {
  const t = String(v ?? '').trim().toUpperCase().replace(/\s+/g, '');
  return /^([A-Z]\d{4}[A-Z]{3}|[A-Z]\d{4}|\d{4})$/.test(t) ? t : null;
}

export function urlDeCodigoPostal(lat: unknown, lon: unknown): string | null {
  const la = numero(lat);
  const lo = numero(lon);
  if (la === undefined || lo === undefined || Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
  // Varios resultados cercanos: el más cercano puede ser un lugar sin código postal cargado.
  return `${URL_PHOTON_INVERSO}?lat=${la}&lon=${lo}&lang=${IDIOMA_PHOTON}&limit=5`;
}

export async function buscarCodigoPostal(lat: unknown, lon: unknown, opciones: { signal?: AbortSignal; userAgent?: string } = {}): Promise<string | null> {
  const url = urlDeCodigoPostal(lat, lon);
  if (!url) return null;
  const json = await pedirAPhoton(url, { lat: Number(lat), lon: Number(lon) }, opciones.signal, opciones.userAgent ? { 'User-Agent': opciones.userAgent } : undefined);
  // Solo lugares de la Argentina (un punto en el límite no puede devolver el código de otro país): el primero que tenga un código con forma válida.
  for (const l of lugaresDePhoton(json)) {
    const cp = normalizarCodigoPostal(l.propiedades.postcode);
    if (cp) return cp;
  }
  return null;
}
