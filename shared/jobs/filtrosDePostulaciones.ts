import { esContraoferta } from './precioDelLugar.js';

/**
 * Spec 008, T15 (criterio 18): quien publicó filtra, en la pantalla y sin cambiar el servidor, a quienes se postularon:
 *   - Postulados (al precio publicado para su lugar): por puntaje mínimo y por profesión.
 *   - Ofertas (con otro monto o con una cotización): además, por rango de precio.
 * La web y el celular usan esta misma regla.
 */
export type TipoDePostulacion = 'todas' | 'postulados' | 'ofertas';

export interface FiltrosDePostulaciones {
  tipo?: TipoDePostulacion;
  /** Puntaje mínimo (1 a 5). Quien todavía no tiene puntaje no pasa si se pide uno. */
  puntajeMinimo?: number | null;
  profesion?: string | null;
  /** Sobre lo que pide cada uno: la cotización si cotizó, si no su precio. */
  precioMinimo?: number | null;
  precioMaximo?: number | null;
}

interface PostulacionFiltrable {
  proposedPrice?: unknown;
  isCounterOffer?: unknown;
  quote?: { total?: unknown } | null;
  freelancer?: { rating?: unknown; profession?: unknown } | null;
  doer?: unknown;
}
type Trabajo = { price?: unknown; maxWorkers?: unknown } | null | undefined;

const persona = (p: PostulacionFiltrable): { rating?: unknown; profession?: unknown } =>
  (p.freelancer ?? (typeof p.doer === 'object' && p.doer ? (p.doer as any) : null)) ?? {};

/** Una oferta: cotizó, o pidió otro monto que el publicado para su lugar. */
export function esOferta(p: PostulacionFiltrable, trabajo: Trabajo): boolean {
  if (p.quote) return true;
  if (p.proposedPrice !== undefined && p.proposedPrice !== null) return esContraoferta(trabajo, p.proposedPrice);
  return !!p.isCounterOffer;
}

/** Lo que pide: el total de la cotización si cotizó; si no, su precio. */
export function montoQuePide(p: PostulacionFiltrable, trabajo: Trabajo): number {
  const cotizado = Number(p.quote?.total);
  if (p.quote && Number.isFinite(cotizado) && cotizado > 0) return cotizado;
  const pedido = Number(p.proposedPrice);
  return Number.isFinite(pedido) && pedido > 0 ? pedido : Number(trabajo?.price) || 0;
}

const numero = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export function filtrarPostulaciones<T extends PostulacionFiltrable>(lista: T[], trabajo: Trabajo, f: FiltrosDePostulaciones): T[] {
  const minimo = numero(f.puntajeMinimo);
  const desde = numero(f.precioMinimo);
  const hasta = numero(f.precioMaximo);
  return lista.filter((p) => {
    const oferta = esOferta(p, trabajo);
    if (f.tipo === 'postulados' && oferta) return false;
    if (f.tipo === 'ofertas' && !oferta) return false;
    const quien = persona(p);
    if (minimo !== null && minimo > 0) {
      const puntaje = numero(quien.rating);
      if (puntaje === null || puntaje < minimo) return false;
    }
    if (f.profesion && String(quien.profession ?? '') !== f.profesion) return false;
    const monto = montoQuePide(p, trabajo);
    if (desde !== null && monto < desde) return false;
    if (hasta !== null && monto > hasta) return false;
    return true;
  });
}

/** Las profesiones de quienes se postularon, sin repetir y ordenadas, para el selector. */
export function profesionesDe(lista: PostulacionFiltrable[]): string[] {
  return [...new Set(lista.map((p) => String(persona(p).profession ?? '')).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
}

/** Cuántos filtros hay puestos (para «Limpiar filtros» y el «Mostrando X de N»). */
export const hayFiltros = (f: FiltrosDePostulaciones): boolean =>
  (!!f.tipo && f.tipo !== 'todas') || !!numero(f.puntajeMinimo) || !!f.profesion || numero(f.precioMinimo) !== null || numero(f.precioMaximo) !== null;

/** «electricista_matriculado» → «electricista matriculado». */
export const nombreDeProfesion = (p: string): string => p.replace(/_/g, ' ');
