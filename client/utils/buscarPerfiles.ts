import { JOB_CATEGORIES } from '../../shared/constants/categories';

/**
 * Los perfiles se buscan en el buscador del inicio (pestaña «Perfiles»), no en una página aparte (pedido del dueño, 2026-12-10: «`/profesionales?rubro=limpieza` no
 * debe existir, esto debe llevarte directo al buscador del feed»). La dirección que abre ese buscador ya con la pestaña y el rubro puestos es
 * `/?buscar=perfiles&rubro=<rubro>#trabajos`; la portada, el buscador y la dirección vieja `/profesionales` usan estas dos funciones para decir lo mismo.
 */
const RUBROS_VALIDOS = new Set<string>(JOB_CATEGORIES.map((c) => c.id));

/** La dirección del buscador del inicio con la pestaña de perfiles y, si es un rubro que existe, ese rubro. */
export function rutaDeBusquedaDePerfiles(rubro?: string | null): string {
  const q = new URLSearchParams({ buscar: 'perfiles' });
  if (rubro && RUBROS_VALIDOS.has(rubro)) q.set('rubro', rubro);
  return `/?${q.toString()}#trabajos`;
}

/** Lo que pide la dirección actual (`?buscar=perfiles&rubro=…`): la pestaña de perfiles y un rubro válido. Sin `buscar=perfiles`, nada. */
export function busquedaDeLaDireccion(search: string): { perfiles: boolean; rubro: string } {
  const q = new URLSearchParams(search);
  if (q.get('buscar') !== 'perfiles') return { perfiles: false, rubro: '' };
  const rubro = q.get('rubro') || '';
  return { perfiles: true, rubro: RUBROS_VALIDOS.has(rubro) ? rubro : '' };
}
