/**
 * Qué imagen se muestra de un trabajo.
 *
 * Si quien publicó subió fotos, la primera. Si no subió ninguna, la ilustración de su rubro (scripts/ilustraciones/generar.mjs): antes la
 * tarjeta quedaba sin imagen y todas se veían iguales. La ilustración NO se guarda en el trabajo: `images` sigue vacío, así que nada que
 * cuente fotos (el antes y después, la edición, el resumen del pedido) cree que se subió una.
 *
 * El rubro llega de dos formas: los trabajos nuevos guardan el id («limpieza») y los viejos o de los datos de prueba el nombre («Limpieza»,
 * «Armado de Muebles»). Se aceptan las dos, sin tildes ni mayúsculas. Lo que no se reconoce usa la de «otros».
 */
import { JOB_CATEGORIES } from '../constants/categories.js';

export type RubroConIlustracion = (typeof JOB_CATEGORIES)[number]['id'];

export const RUBRO_SIN_ILUSTRACION: RubroConIlustracion = 'otros';

const sinTildes = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

/** Nombres viejos que no son ni el id ni la etiqueta de un rubro (los usaba la tarjeta de la web). */
const NOMBRES_VIEJOS: Record<string, RubroConIlustracion> = {
  jardin: 'jardineria',
  mantenimiento: 'reparaciones',
  hogar: 'otros',
  'cuidado de mascotas': 'mascotas',
  mascota: 'mascotas',
  'armado de muebles': 'armado_muebles',
  'armado muebles': 'armado_muebles',
  mudanza: 'mudanzas',
};

const POR_NOMBRE: Map<string, RubroConIlustracion> = new Map();
for (const c of JOB_CATEGORIES) {
  POR_NOMBRE.set(sinTildes(c.id), c.id);
  POR_NOMBRE.set(sinTildes(c.label), c.id);
}
for (const [nombre, id] of Object.entries(NOMBRES_VIEJOS)) POR_NOMBRE.set(nombre, id);

/** El rubro de la ilustración para lo que venga guardado en `category`. */
export function rubroDeLaIlustracion(categoria: unknown): RubroConIlustracion {
  if (typeof categoria !== 'string' || !categoria.trim()) return RUBRO_SIN_ILUSTRACION;
  return POR_NOMBRE.get(sinTildes(categoria)) ?? RUBRO_SIN_ILUSTRACION;
}

/** La primera foto que subió quien publicó, o null si no subió ninguna. */
export function primeraFotoDelTrabajo(trabajo: { images?: unknown } | null | undefined): string | null {
  const fotos = Array.isArray(trabajo?.images) ? trabajo!.images : [];
  const foto = fotos.find((f): f is string => typeof f === 'string' && f.trim().length > 0);
  return foto ?? null;
}

/** La ilustración de la web: un archivo de public/, que nginx sirve directo desde dist/spa. */
export function ilustracionWebDelRubro(categoria: unknown): string {
  return `/ilustraciones/trabajos/${rubroDeLaIlustracion(categoria)}.svg`;
}
