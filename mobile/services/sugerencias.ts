import { get, post } from './api';
import type { PuntoAproximado } from '../../shared/busqueda/enLaPantalla';
import {
  leerPaginaDeTrabajadores,
  leerPaginaDeTrabajos,
  leerRespuestaDeInvitar,
  type AparteDeTrabajadores,
  type OrigenDelPunto,
  type RespuestaDePagina,
  type TrabajadorSugerido,
  type TrabajoSugerido,
} from '../../shared/sugerencias/sugerencias';

/**
 * Sugerencias e invitaciones en la app (pedido del dueño, 2026-12-10). Las reglas (orden, etiquetas, qué dice cada estado) viven en `shared/sugerencias/sugerencias.ts` y son las
 * mismas de la web; acá solo se arman los pedidos y se leen las respuestas. El cliente de la API nunca lanza: una falla vuelve como `{ ok: false, mensaje }` y la pantalla la muestra.
 */

/** La consulta de «Trabajos para vos»: la página y, si la persona dio o agregó una ubicación, desde dónde medir. Sin punto, el servidor usa la dirección del perfil. */
export function consultaDeTrabajosSugeridos(pagina: number, cerca?: PuntoAproximado | null): string {
  const partes = [`pagina=${Math.max(1, Math.floor(pagina) || 1)}`];
  if (cerca && Number.isFinite(cerca.lat) && Number.isFinite(cerca.lng)) partes.push(`lat=${cerca.lat}`, `lng=${cerca.lng}`);
  return partes.join('&');
}

export async function pedirTrabajadoresSugeridos(jobId: string, pagina: number): Promise<RespuestaDePagina<TrabajadorSugerido, AparteDeTrabajadores>> {
  const r = await get<any>(`/jobs/${encodeURIComponent(jobId)}/trabajadores-sugeridos?pagina=${pagina}`);
  return leerPaginaDeTrabajadores(r?.success === true, r);
}

export async function pedirTrabajosSugeridos(pagina: number, cerca?: PuntoAproximado | null): Promise<RespuestaDePagina<TrabajoSugerido, OrigenDelPunto>> {
  const r = await get<any>(`/jobs/sugeridos?${consultaDeTrabajosSugeridos(pagina, cerca)}`);
  return leerPaginaDeTrabajos(r?.success === true, r);
}

/** ¿Quien publicó invitó a esta persona a postularse a este trabajo? (`GET /proposals/check/:jobId` lo dice en `invitada`). Si la consulta falla, simplemente no hay aviso. */
export async function meInvitaronAEsteTrabajo(jobId: string): Promise<boolean> {
  const r = await get<any>(`/proposals/check/${encodeURIComponent(jobId)}`);
  return r?.success === true && (r as any).invitada === true;
}

/** Invita a una persona a postularse. «Ya estaba invitada» cuenta como invitada (otra pantalla, un doble toque). */
export async function invitarAPostularse(jobId: string, trabajadorId: string): Promise<{ ok: true } | { ok: false; mensaje: string }> {
  const r = await post<any>(`/jobs/${encodeURIComponent(jobId)}/invitaciones`, { trabajadorId });
  return leerRespuestaDeInvitar(r?.success === true, r);
}
