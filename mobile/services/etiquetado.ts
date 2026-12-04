import { get, getImageUrl } from './api';

/**
 * «Etiquetado» en el perfil, en la app (pedido del dueño, 2026-12-02: «Etiquetado es público»; la web ya lo tenía: `EtiquetadoEnElPerfil.tsx`). `GET /api/posts/etiquetado/:userId` es
 * PÚBLICO: las publicaciones publicadas donde etiquetaron a esa persona y el trabajo de cada una. Quien apagó «que me etiqueten» no se muestra en ninguna parte (el servidor devuelve la
 * lista vacía); sin pronombres en los textos ajenos.
 */
export interface PublicacionEtiquetada {
  id: string;
  title: string;
  description: string;
  /** Dirección completa de la primera foto, si hay. */
  image?: string;
  createdAt: string;
  autor?: { id: string; name: string };
  trabajo?: { id: string; title: string; status: string };
}

export interface TrabajoEtiquetado {
  id: string;
  title: string;
  status: string;
  /** La primera publicación que nombra ese trabajo. */
  enLaPublicacion: string;
}

export function normalizarPublicacionEtiquetada(p: any): PublicacionEtiquetada | null {
  if (!p || !p.id) return null;
  const autor = p.author && typeof p.author === 'object' && p.author.name ? { id: String(p.author.id ?? ''), name: String(p.author.name) } : undefined;
  const trabajo = p.trabajo && typeof p.trabajo === 'object' && p.trabajo.id ? { id: String(p.trabajo.id), title: String(p.trabajo.title ?? 'Trabajo'), status: String(p.trabajo.status ?? '') } : undefined;
  return {
    id: String(p.id),
    title: String(p.title ?? ''),
    description: String(p.description ?? ''),
    image: getImageUrl(typeof p.image === 'string' && p.image ? p.image : undefined),
    createdAt: String(p.createdAt ?? ''),
    autor,
    trabajo,
  };
}

/** La lista como llega del servidor, o null si la respuesta no es una lista (falla de red, error): ahí se dice que no se pudo cargar, no «todavía no hay nada». */
export function interpretarEtiquetado(res: any): PublicacionEtiquetada[] | null {
  if (res?.success !== true || !Array.isArray(res?.posts)) return null;
  return res.posts.map(normalizarPublicacionEtiquetada).filter((p: PublicacionEtiquetada | null): p is PublicacionEtiquetada => !!p);
}

export const traerEtiquetado = async (userId: string): Promise<PublicacionEtiquetada[] | null> =>
  interpretarEtiquetado(await get<any>(`/posts/etiquetado/${encodeURIComponent(userId)}`, false));

/** Los trabajos de esas publicaciones, sin repetir, cada uno con la primera publicación que lo nombra. */
export function trabajosDeLasPublicaciones(publicaciones: PublicacionEtiquetada[]): TrabajoEtiquetado[] {
  return publicaciones.reduce<TrabajoEtiquetado[]>((lista, p) => {
    if (p.trabajo && !lista.some((t) => t.id === p.trabajo!.id)) lista.push({ ...p.trabajo, enLaPublicacion: p.title });
    return lista;
  }, []);
}

export const tituloDelEtiquetado = (esPropio: boolean, nombre?: string): string =>
  esPropio ? 'Publicaciones en las que te etiquetaron' : `Publicaciones donde aparece ${nombre?.trim() || 'esta persona'}`;

export const cuentaDePublicaciones = (n: number): string => `${n} ${n === 1 ? 'publicación' : 'publicaciones'}`;
export const cuentaDeTrabajos = (n: number): string => `${n} ${n === 1 ? 'trabajo' : 'trabajos'}`;

export const textoSinEtiquetas = (esPropio: boolean, nombre?: string): string =>
  esPropio
    ? 'Todavía no te etiquetaron en nada. Cuando alguien te etiquete en una publicación de un trabajo en el que participaste, la vas a ver acá y la van a ver quienes visiten tu perfil. Si no querés que te etiqueten, podés cambiarlo en Configuración.'
    : `Todavía no hay publicaciones donde aparezca ${nombre?.trim() || 'esta persona'}.`;
