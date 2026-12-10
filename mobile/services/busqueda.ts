import { get } from './api';
import { presupuestoEscrito, type AjusteVisible, type PuntoAproximado } from '../../shared/busqueda/enLaPantalla';

/**
 * La búsqueda de perfiles de la app. Lo que la pantalla pide se arma acá, en un solo lugar y sin tocar la red, para poder probarlo.
 *
 * - `confirmada`: la persona tocó «buscar» en el teclado. Solo entonces se manda `guardar=1` y el servidor guarda el TEXTO buscado (sin personas ni hora, Política de privacidad
 *   1.8); lo que se va escribiendo letra por letra se busca igual pero no se guarda.
 * - Presupuesto y día solo ORDENAN (primero a quien su precio habitual entra y a quien atiende ese día): nada se filtra y el servidor nunca devuelve precios.
 * - La ubicación («Cerca de mí» en perfiles, «Más cercanos» en trabajos) también solo ORDENA: va redondeada a ~1 km y NO se guarda (`hooks/useMiUbicacion.ts`, Política de privacidad 1.8).
 */
export interface PedidoDePerfiles {
  texto: string;
  rubro?: string;
  lugar?: string;
  puntaje?: number | null;
  /** Lo escrito en el campo «Mi presupuesto», tal cual. */
  presupuesto?: string;
  /** `AAAA-MM-DD` o vacío. */
  cuando?: string | null;
  confirmada?: boolean;
  /** La ubicación aproximada de quien busca (ya redondeada): solo para ordenar, sin ella no hay orden por cercanía. */
  cerca?: PuntoAproximado | null;
}

/**
 * «Más cercanos» en la lista de trabajos: el servidor ordena por la distancia a este punto (`sortBy=proximity`). Sin punto no hay desde dónde medir y la lista sigue por fecha
 * (se manda lo mismo que sin pedir orden: nada).
 */
export function ordenDeTrabajosPorCercania(cerca?: PuntoAproximado | null): { sortBy?: string; nearLat?: number; nearLng?: number } {
  return cerca ? { sortBy: 'proximity', nearLat: cerca.lat, nearLng: cerca.lng } : {};
}

export function consultaDePerfiles(p: PedidoDePerfiles): string {
  const qs = [`q=${encodeURIComponent(p.texto)}`, 'limit=24'];
  if (p.rubro) qs.push(`rubro=${encodeURIComponent(p.rubro)}`);
  if (p.lugar?.trim()) qs.push(`location=${encodeURIComponent(p.lugar.trim())}`);
  if (p.puntaje) qs.push(`minRating=${p.puntaje}`);
  const presupuesto = presupuestoEscrito(p.presupuesto);
  if (presupuesto) qs.push(`presupuesto=${presupuesto}`);
  if (p.cuando && /^\d{4}-\d{2}-\d{2}$/.test(p.cuando)) qs.push(`cuando=${p.cuando}`);
  if (p.cerca && Number.isFinite(p.cerca.lat) && Number.isFinite(p.cerca.lng)) qs.push(`lat=${p.cerca.lat}`, `lng=${p.cerca.lng}`);
  // Solo una búsqueda CON texto y confirmada se guarda (un listado sin texto no es lo que la gente busca).
  if (p.confirmada && p.texto.trim()) qs.push('guardar=1');
  return qs.join('&');
}

export interface PerfilEncontrado {
  id: string;
  name: string;
  username?: string;
  avatar?: string;
  bio?: string;
  rating?: number;
  reviewsCount?: number;
  completedJobs?: number;
  membershipTier?: string;
  hasMembership?: boolean;
  isPremiumVerified?: boolean;
  city?: string | null;
  state?: string | null;
  rubros?: Array<{ id: string; label: string }>;
  workAnyCategory?: boolean;
  workRadiusKm?: number | null;
  /** Solo si quien busca pidió presupuesto o día: lo que coincide, nunca una distancia ni un precio. */
  ajuste?: AjusteVisible;
}

export interface ResultadoDePerfiles {
  perfiles: PerfilEncontrado[];
  /** Lo que se buscó de verdad cuando lo escrito tenía un error de tipeo («electricsta» → «electricista»); `null` si se buscó tal cual. */
  corregida: string | null;
  orden: { cercania: boolean; presupuesto: boolean; disponibilidad: boolean } | null;
}

/** Lo que contesta el servidor, sin confiar en su forma: lo que falta o viene raro es «sin resultados», nunca un error en pantalla. */
export function leerPerfiles(respuesta: any): ResultadoDePerfiles {
  const perfiles = respuesta?.success && Array.isArray(respuesta.users) ? (respuesta.users as PerfilEncontrado[]) : [];
  const corregida = typeof respuesta?.busqueda?.corregida === 'string' && respuesta.busqueda.corregida.trim() ? respuesta.busqueda.corregida : null;
  const o = respuesta?.orden;
  const orden = o && (o.cercania || o.presupuesto || o.disponibilidad) ? { cercania: !!o.cercania, presupuesto: !!o.presupuesto, disponibilidad: !!o.disponibilidad } : null;
  return { perfiles, corregida, orden };
}

export async function buscarPerfiles(p: PedidoDePerfiles): Promise<ResultadoDePerfiles> {
  try {
    return leerPerfiles(await get<any>(`/users/directory?${consultaDePerfiles(p)}`));
  } catch {
    return { perfiles: [], corregida: null, orden: null };
  }
}
