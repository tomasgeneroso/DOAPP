/**
 * Las fotos de ejemplo de los trabajos de staging (server/scripts/fotosDeEjemploEnStaging.ts).
 *
 * Staging se llena de trabajos de prueba sin fotos, y así no se puede revisar cómo se ven las pantallas con fotos: la galería del detalle,
 * el antes y después, la edición. El script les pone una imagen de ejemplo de su rubro, guardada como si la hubieran subido. Llevan el
 * rótulo «EJEMPLO» en la imagen y en el pie para que nadie las tome por fotos reales.
 *
 * Son distintas de las predeterminadas (shared/jobs/imagenDelTrabajo.ts): esas se muestran sin guardarse cuando no hay fotos; estas se
 * guardan en el trabajo, y solo en staging.
 */
import { rubroDeLaIlustracion, type RubroConIlustracion } from '../../shared/jobs/imagenDelTrabajo.js';
import { BASE_DE_PRODUCCION } from '../config/guardaDeStaging.js';

export const PREFIJO_DE_EJEMPLO = 'ejemplo-';
export const CARPETA_DE_FOTOS = 'job-images';
export const PIE_DE_EJEMPLO = 'Imagen de ejemplo de staging: no es una foto real del trabajo.';

/** El archivo de ejemplo de un rubro, como lo guarda la subida de fotos: "/uploads/job-images/ejemplo-limpieza.jpg". */
export const direccionDeEjemplo = (rubro: RubroConIlustracion) => `/uploads/${CARPETA_DE_FOTOS}/${PREFIJO_DE_EJEMPLO}${rubro}.jpg`;

export const esFotoDeEjemplo = (url: unknown) =>
  typeof url === 'string' && url.replace(/^\/?api\//, '/').replace(/^\/?uploads\//, '').startsWith(`${CARPETA_DE_FOTOS}/${PREFIJO_DE_EJEMPLO}`);

/**
 * Si el script puede correr contra esta base. Solo en staging (APP_ENV=staging) o en una base local de desarrollo o de pruebas: nunca en
 * la de producción, aunque alguien copie el comando en el servidor equivocado.
 */
export function puedeCorrer(env: Record<string, string | undefined>): { ok: true; base: string } | { ok: false; motivo: string } {
  const base = (env.DB_NAME || BASE_DE_PRODUCCION).trim();
  if (base === BASE_DE_PRODUCCION) return { ok: false, motivo: `La base es «${base}», la de producción. Este script es solo para staging.` };
  if (env.APP_ENV === 'staging' || /(staging|dev|test)/i.test(base)) return { ok: true, base };
  return { ok: false, motivo: `La base «${base}» no parece de staging ni de desarrollo (APP_ENV=${env.APP_ENV ?? 'sin definir'}). Este script es solo para staging.` };
}

type TrabajoParaElPlan = { id: string; category?: unknown; images?: unknown; imageCaptions?: unknown };
export type CambioDeFotos = { id: string; rubro: RubroConIlustracion; images: string[]; imageCaptions: Record<string, string> };

const fotosDe = (t: TrabajoParaElPlan) => (Array.isArray(t.images) ? t.images.filter((u): u is string => typeof u === 'string' && !!u.trim()) : []);
const piesDe = (t: TrabajoParaElPlan): Record<string, string> =>
  t.imageCaptions && typeof t.imageCaptions === 'object' && !Array.isArray(t.imageCaptions) ? { ...(t.imageCaptions as Record<string, string>) } : {};

/** A qué trabajos se les pone la imagen de ejemplo: solo a los que no tienen ninguna foto. Una foto que alguien subió no se toca nunca. */
export function planParaPoner(trabajos: TrabajoParaElPlan[]): CambioDeFotos[] {
  return trabajos
    .filter((t) => fotosDe(t).length === 0)
    .map((t) => {
      const rubro = rubroDeLaIlustracion(t.category);
      const url = direccionDeEjemplo(rubro);
      return { id: String(t.id), rubro, images: [url], imageCaptions: { [url]: PIE_DE_EJEMPLO } };
    });
}

/** Para deshacer: saca solo las imágenes de ejemplo (y sus pies) y deja las fotos que alguien haya subido después. */
export function planParaQuitar(trabajos: TrabajoParaElPlan[]): CambioDeFotos[] {
  const salida: CambioDeFotos[] = [];
  for (const t of trabajos) {
    const fotos = fotosDe(t);
    if (!fotos.some(esFotoDeEjemplo)) continue;
    const pies = piesDe(t);
    for (const url of fotos.filter(esFotoDeEjemplo)) delete pies[url];
    salida.push({ id: String(t.id), rubro: rubroDeLaIlustracion(t.category), images: fotos.filter((u) => !esFotoDeEjemplo(u)), imageCaptions: pies });
  }
  return salida;
}
