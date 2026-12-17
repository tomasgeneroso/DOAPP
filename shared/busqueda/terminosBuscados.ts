import { sinTildes } from './tolerancia.js';

/**
 * Qué se guarda de lo que la gente escribe en el buscador (decisión del dueño, 2026-12-10: «guardar la palabra buscada, no importa si es un nombre»). Se guarda SOLO el
 * texto, agrupado por día y sin persona, sin dirección de internet y sin hora (`search_terms`; Política de privacidad 1.8). Sirve para saber qué se pide y no hay.
 *
 * Una excepción a «no importa si es un nombre»: lo que parece un dato de contacto o de identidad (un correo, una dirección web, un teléfono, un DNI, un CBU) NO se guarda,
 * aunque la búsqueda sí se cuenta. No hace falta para saber qué oficios faltan y es lo que más daño haría si algún día se filtra.
 */
export const LARGO_MINIMO_DEL_TERMINO = 2;
export const LARGO_MAXIMO_DEL_TERMINO = 60;
/** Cuántas cifras juntas hacen que un texto parezca un teléfono, un DNI o un CBU y no un oficio. */
const CIFRAS_QUE_DELATAN = 6;

/** El texto listo para guardar (minúsculas, sin tildes, sin espacios de más) o `null` si no se debe guardar. */
export function terminoParaGuardar(texto: unknown): string | null {
  if (typeof texto !== 'string') return null;
  const t = sinTildes(texto).replace(/\s+/g, ' ').trim();
  if (t.length < LARGO_MINIMO_DEL_TERMINO || t.length > LARGO_MAXIMO_DEL_TERMINO) return null;
  if ((t.match(/[a-z]/g) ?? []).length < LARGO_MINIMO_DEL_TERMINO) return null;
  if (t.includes('@') || /(https?:|www\.|\.com\b|\.ar\b)/.test(t)) return null;
  if ((t.match(/\d/g) ?? []).length >= CIFRAS_QUE_DELATAN) return null;
  // Caracteres de control o de marcado: no es algo que se escribe para buscar.
  // eslint-disable-next-line no-control-regex -- a propósito: un término con caracteres de control no se guarda.
  if (/[\u0000-\u001f<>{}\\]/.test(t)) return null;
  return t;
}
