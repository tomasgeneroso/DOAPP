import crypto from 'crypto';
import { MONEDA_DEL_RETIRO_A_BINANCE, REDES_DE_BINANCE, redDeBinance, type RedDeBinance } from '../../shared/pagos/destinoDeRetiro.js';

/**
 * La comisión de un retiro a Binance, consultada a Binance en el momento (spec 009, R4 y T22). Es el ÚNICO lugar que habla con Binance para un
 * retiro: si Binance cambia su API o pide otros permisos, se arregla acá, y su prueba lo cubre.
 *
 * - La comisión de cada red sale de `GET /sapi/v1/capital/config/getall` (consulta firmada: la clave y el secreto de la cuenta de DOAPP van en
 *   las variables de entorno BINANCE_API_KEY y BINANCE_API_SECRET, nunca en el código). Trae, por red: comisión, mínimo, si está habilitada y la
 *   regla de la dirección.
 * - La cotización USDT/ARS sale del precio de Binance en ese momento (`/api/v3/ticker/price?symbol=USDTARS`). A diferencia del pago de una
 *   publicación, acá NO hay respaldo (el dólar, una tasa fija): si Binance no contesta, no hay retiro a Binance. Nunca se inventa una comisión.
 */

export const NO_SE_PUDO_CONSULTAR_BINANCE = 'No pudimos consultar la comisión de Binance; probá en unos minutos.';

export class BinanceNoDisponible extends Error {
  readonly code = 'BINANCE_COMISION_NO_DISPONIBLE';
  readonly status = 503;
  constructor(readonly causa: string) {
    super(NO_SE_PUDO_CONSULTAR_BINANCE);
    this.name = 'BinanceNoDisponible';
  }
}

export interface ComisionDeRed {
  red: RedDeBinance;
  nombre: string;
  moneda: string;
  /** Lo que cobra la red, en USDT. */
  comisionUsdt: number;
  /** Lo mínimo que Binance deja mandar por esa red, en USDT. */
  minimoUsdt: number;
  habilitada: boolean;
  /** La regla de la dirección que informa Binance (se suma a la nuestra). */
  reglaDeDireccion: string | null;
  /** Pesos por USDT, de Binance, en este momento. */
  cotizacion: number;
  /** La comisión pasada a pesos con esa cotización, al centavo. */
  comisionArs: number;
  consultadoEl: string;
}

const BASE = () => (process.env.BINANCE_API_URL || 'https://api.binance.com').replace(/\/+$/, '');
const ESPERA_MS = 8_000;

async function pedir(url: string, init?: RequestInit): Promise<any> {
  const control = new AbortController();
  const corte = setTimeout(() => control.abort(), ESPERA_MS);
  try {
    const r = await fetch(url, { ...init, signal: control.signal });
    if (!r.ok) throw new BinanceNoDisponible(`HTTP ${r.status} en ${url.split('?')[0]}`);
    return await r.json();
  } catch (e: any) {
    if (e instanceof BinanceNoDisponible) throw e;
    throw new BinanceNoDisponible(e?.name === 'AbortError' ? `sin respuesta en ${ESPERA_MS} ms` : String(e?.message || e));
  } finally {
    clearTimeout(corte);
  }
}

/** Pesos por USDT, de Binance. Sin respaldo. */
async function cotizacionUsdtArs(): Promise<number> {
  const datos = await pedir(`${BASE()}/api/v3/ticker/price?symbol=USDTARS`);
  const precio = Number(datos?.price);
  if (!Number.isFinite(precio) || precio <= 0) throw new BinanceNoDisponible('cotización USDT/ARS inválida');
  return precio;
}

/** Las redes del USDT según Binance (consulta firmada con la clave de la cuenta de DOAPP). */
async function redesDelUsdt(): Promise<any[]> {
  const clave = process.env.BINANCE_API_KEY;
  const secreto = process.env.BINANCE_API_SECRET;
  if (!clave || !secreto) throw new BinanceNoDisponible('faltan BINANCE_API_KEY o BINANCE_API_SECRET en el entorno');
  const consulta = `timestamp=${Date.now()}&recvWindow=10000`;
  const firma = crypto.createHmac('sha256', secreto).update(consulta).digest('hex');
  const monedas = await pedir(`${BASE()}/sapi/v1/capital/config/getall?${consulta}&signature=${firma}`, { headers: { 'X-MBX-APIKEY': clave } });
  const usdt = Array.isArray(monedas) ? monedas.find((m: any) => m?.coin === MONEDA_DEL_RETIRO_A_BINANCE) : null;
  if (!usdt || !Array.isArray(usdt.networkList)) throw new BinanceNoDisponible('la respuesta no trae las redes del USDT');
  return usdt.networkList;
}

const aCentavos = (n: number) => Math.round(n * 100) / 100;

/** La comisión de cada red de la lista, con la cotización del momento. Una red que Binance no informa queda deshabilitada. */
export async function comisionesDeBinance(): Promise<ComisionDeRed[]> {
  const [redes, cotizacion] = await Promise.all([redesDelUsdt(), cotizacionUsdtArs()]);
  const consultadoEl = new Date().toISOString();
  return REDES_DE_BINANCE.map((nuestra) => {
    const suya = redes.find((n: any) => String(n?.network).toUpperCase() === nuestra.red);
    const comisionUsdt = Number(suya?.withdrawFee);
    const minimoUsdt = Number(suya?.withdrawMin);
    const valida = !!suya && Number.isFinite(comisionUsdt) && comisionUsdt >= 0;
    return {
      red: nuestra.red,
      nombre: nuestra.nombre,
      moneda: MONEDA_DEL_RETIRO_A_BINANCE,
      comisionUsdt: valida ? comisionUsdt : 0,
      minimoUsdt: Number.isFinite(minimoUsdt) && minimoUsdt > 0 ? minimoUsdt : 0,
      habilitada: valida && suya.withdrawEnable === true,
      reglaDeDireccion: typeof suya?.addressRegex === 'string' && suya.addressRegex ? suya.addressRegex : null,
      cotizacion,
      comisionArs: valida ? aCentavos(comisionUsdt * cotizacion) : 0,
      consultadoEl,
    };
  });
}

/** La comisión de una red. Tira BinanceNoDisponible si Binance no contesta o no trae esa red. */
export async function comisionDeLaRed(red: unknown): Promise<ComisionDeRed> {
  const nuestra = redDeBinance(red);
  if (!nuestra) throw new RangeError('red de Binance desconocida');
  const todas = await comisionesDeBinance();
  return todas.find((c) => c.red === nuestra.red)!;
}

/** La dirección cumple la regla que informa Binance para esa red (si la informa). Una regla que no compila no deja pasar nada. */
export function cumpleLaReglaDeBinance(direccion: string, regla: string | null): boolean {
  if (!regla) return true;
  try {
    return new RegExp(regla).test(direccion);
  } catch {
    return false;
  }
}
