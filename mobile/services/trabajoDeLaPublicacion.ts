import { getImageUrl } from './api';

/**
 * El trabajo al que pertenece la publicación de un trabajo compartido, en la app (pedido del dueño, 2026-12-02; la web ya lo tenía: `TrabajoDeLaPublicacion.tsx`). El servidor manda
 * `trabajoRealizado` en `GET /api/posts/:id` (`services/trabajoDeLaPublicacion.ts`): el trabajo (para abrirlo) y las FOTOS DEL PEDIDO, lo que había que arreglar, que van aparte de las
 * del TRABAJO TERMINADO (la galería de la publicación). Las fotos del pedido siempre salen (decisión del dueño, 2026-12-03: aceptar el contrato es aceptar que se publiquen).
 */
export interface FotoDelPedido {
  url: string;
  caption?: string;
}

export interface TrabajoRealizado {
  id: string;
  title: string;
  status: string;
  /** `trabajador`: quien publicó hizo el trabajo. `cliente`: lo contrató. */
  rolDelAutor: 'trabajador' | 'cliente';
  fotosDelPedido: FotoDelPedido[];
}

/** Los estados del trabajo como se los nombra en las pantallas públicas. */
export const ESTADO_DEL_TRABAJO: Record<string, string> = {
  open: 'Abierto',
  in_progress: 'En curso',
  completed: 'Terminado',
  cancelled: 'Cancelado',
  paused: 'Pausado',
  pending_approval: 'En revisión',
};

export const estadoDelTrabajo = (estado: unknown): string => ESTADO_DEL_TRABAJO[String(estado ?? '')] ?? String(estado ?? '');

/** Lo que va arriba de la tarjeta del trabajo, según quién publicó. */
export const rotuloDelRol = (rol: TrabajoRealizado['rolDelAutor']): string => (rol === 'trabajador' ? 'Trabajo realizado' : 'Trabajo contratado');

/** El trabajo de una publicación tal como llega, o null si la publicación no es de un trabajo (o llegó algo que no se puede mostrar). Las fotos sin dirección se descartan. */
export function leerTrabajoRealizado(publicacion: unknown): TrabajoRealizado | null {
  const t = (publicacion as { trabajoRealizado?: unknown } | null | undefined)?.trabajoRealizado;
  if (!t || typeof t !== 'object') return null;
  const crudo = t as Record<string, unknown>;
  if (!crudo.id) return null;
  const fotos: FotoDelPedido[] = (Array.isArray(crudo.fotosDelPedido) ? crudo.fotosDelPedido : [])
    .map((f): FotoDelPedido | null => {
      const url = typeof f === 'string' ? f : typeof (f as { url?: unknown })?.url === 'string' ? (f as { url: string }).url : '';
      const completa = url ? getImageUrl(url) : undefined;
      if (!completa) return null;
      const pie = typeof f === 'object' && f ? (f as { caption?: unknown }).caption : undefined;
      return typeof pie === 'string' && pie.trim() ? { url: completa, caption: pie.trim() } : { url: completa };
    })
    .filter((f): f is FotoDelPedido => f !== null);
  return {
    id: String(crudo.id),
    title: String(crudo.title ?? 'Trabajo'),
    status: String(crudo.status ?? ''),
    rolDelAutor: crudo.rolDelAutor === 'trabajador' ? 'trabajador' : 'cliente',
    fotosDelPedido: fotos,
  };
}
