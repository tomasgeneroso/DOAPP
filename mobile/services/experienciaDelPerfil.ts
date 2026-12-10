import { Linking } from 'react-native';
import { get, put, del } from './api';
import { direccionCompleta } from './archivos';
import { sanearExperiencia, mesDeHoy, type PuestoDeExperiencia } from '../../shared/perfil/experiencia';

/**
 * Experiencia laboral y currículum del perfil, en la app (pedido del dueño, 2026-12-08; la web ya lo tenía). Regla única: `shared/perfil/experiencia.ts` (qué se valida, cómo se
 * ordena y cómo se cuenta el período). Acá solo está lo que habla con el servidor y lo que prepara los textos de la pantalla.
 *
 * - La persona lo enciende y lo edita desde «Experiencia y currículum» (menú del perfil). Apagada, el perfil público no manda nada.
 * - El PDF del currículum se sube y se cambia desde la web: la app no tiene selector de archivos, y sumar uno nuevo es una dependencia nativa que cambia la app compilada.
 * - La descarga pide un enlace firmado de 10 minutos al servidor (`GET /users/:id/curriculum/enlace`) y lo abre con el navegador del teléfono, que no lleva la sesión.
 */
export interface ExperienciaPropia {
  mostrar: boolean;
  experiencia: PuestoDeExperiencia[];
  curriculum: { subidoEl: string } | null;
}

export const NOTA_PARA_SUBIR_EL_PDF = 'Para subir o cambiar el PDF de tu currículum entrá a doapparg.com desde el navegador: desde la app todavía no se puede.';

/** Lo que contestan `GET` y `PUT /users/me/experiencia`, o null si no es una respuesta buena (se dice «no pudimos cargar», nunca se muestra una lista vacía inventada). */
export function interpretarExperienciaPropia(res: any): ExperienciaPropia | null {
  const d = res?.success === true ? res?.data : null;
  if (!d || typeof d !== 'object' || !Array.isArray(d.experiencia)) return null;
  const subidoEl = d.curriculum && typeof d.curriculum === 'object' ? d.curriculum.subidoEl : null;
  return {
    mostrar: d.mostrar === true,
    // Lo que manda el servidor ya está saneado; se pasa de nuevo por la misma regla para no dibujar nada fuera de forma.
    experiencia: sanearExperiencia(d.experiencia).experiencia,
    curriculum: d.curriculum && typeof d.curriculum === 'object' ? { subidoEl: subidoEl ? String(subidoEl) : '' } : null,
  };
}

export const traerMiExperiencia = async (): Promise<ExperienciaPropia | null> => interpretarExperienciaPropia(await get<any>('/users/me/experiencia'));

export type ResultadoDeGuardar = { ok: true; datos: ExperienciaPropia } | { ok: false; mensaje: string };

/** Guarda si se muestra y/o la lista. El servidor no guarda una lista con un puesto mal cargado: devuelve qué corregir. */
export async function guardarMiExperiencia(cambios: { mostrar?: boolean; experiencia?: PuestoDeExperiencia[] }): Promise<ResultadoDeGuardar> {
  const r: any = await put<any>('/users/me/experiencia', cambios);
  const datos = interpretarExperienciaPropia(r);
  if (datos) return { ok: true, datos };
  return { ok: false, mensaje: typeof r?.message === 'string' && r.message ? r.message : 'No pudimos guardar tu experiencia. Probá de nuevo.' };
}

export async function quitarMiCurriculum(): Promise<{ ok: true } | { ok: false; mensaje: string }> {
  const r: any = await del<any>('/users/me/curriculum');
  return r?.success === true ? { ok: true } : { ok: false, mensaje: typeof r?.message === 'string' && r.message ? r.message : 'No pudimos quitar el currículum. Probá de nuevo.' };
}

export type ResultadoDelEnlace = { ok: true; url: string } | { ok: false; sinCurriculum: boolean; mensaje: string };

/** Pide el enlace firmado del currículum de una persona. «No tiene» (404) se distingue de «no se pudo» (red, sesión…): cada uno se dice con sus palabras. */
export async function pedirEnlaceDelCurriculum(userId: string): Promise<ResultadoDelEnlace> {
  const r: any = await get<any>(`/users/${encodeURIComponent(userId)}/curriculum/enlace`);
  if (r?.success === true && typeof r?.url === 'string' && r.url) return { ok: true, url: direccionCompleta(r.url) };
  if (r?.code === 'SIN_CURRICULUM') return { ok: false, sinCurriculum: true, mensaje: 'Esta persona no tiene un currículum para descargar.' };
  return { ok: false, sinCurriculum: false, mensaje: 'No pudimos preparar la descarga. Probá de nuevo en un momento.' };
}

/** Pide el enlace y lo abre con el navegador del teléfono. Devuelve null si se abrió, o el motivo para mostrar. */
export async function descargarCurriculum(userId: string): Promise<string | null> {
  const r = await pedirEnlaceDelCurriculum(userId);
  if (!r.ok) return r.mensaje;
  try {
    await Linking.openURL(r.url);
    return null;
  } catch {
    return 'No pudimos abrir el currículum en este teléfono.';
  }
}

// ── Editor ──

/** Un renglón vacío para cargar un puesto nuevo. El `id` solo distingue renglones en la pantalla (el servidor repone los suyos). */
export const puestoNuevo = (n: number): PuestoDeExperiencia => ({ id: `nuevo-${n}-${Date.now()}`, puesto: '', lugar: '', desde: '', hasta: '', actual: false, descripcion: '' });

/**
 * Un mes escrito a mano → `AAAA-MM`. Acepta «2021-3», «2021/03», «03/2021», «3-2021» y «3 2021». Si no se entiende lo deja como está: `sanearExperiencia` dice qué falta y
 * la persona lo corrige (nunca se inventa una fecha).
 */
export function mesEscrito(texto: string): string {
  const t = String(texto ?? '').trim();
  const a = /^(\d{4})\s*[-/ ]\s*(\d{1,2})$/.exec(t);
  const b = /^(\d{1,2})\s*[-/ ]\s*(\d{4})$/.exec(t);
  const anio = a ? a[1] : b ? b[2] : null;
  const mes = a ? a[2] : b ? b[1] : null;
  if (!anio || !mes || Number(mes) < 1 || Number(mes) > 12) return t;
  return `${anio}-${mes.padStart(2, '0')}`;
}

/** Los renglones del editor listos para mandar: sin los que quedaron vacíos y con los meses en `AAAA-MM`. */
export function puestosParaGuardar(puestos: PuestoDeExperiencia[]): PuestoDeExperiencia[] {
  return puestos
    .filter((p) => p.puesto.trim() || p.lugar.trim() || p.desde.trim() || p.descripcion.trim())
    .map((p) => ({ ...p, desde: mesEscrito(p.desde), hasta: p.actual ? null : mesEscrito(p.hasta ?? '') }));
}

/** Lo que falta corregir antes de mandar (la misma regla del servidor). Lista vacía = se puede guardar. */
export function erroresAntesDeGuardar(puestos: PuestoDeExperiencia[], hoy = mesDeHoy()): string[] {
  return sanearExperiencia(puestosParaGuardar(puestos), hoy).errores;
}
