import { del, get, post, put } from './api';
import { LARGO_MAXIMO_DEL_TITULO, LARGO_MAXIMO_DE_LA_DESCRIPCION, type CambioDeTarea, type ModoDeCambio } from '../../shared/jobs/cambiosDeTareas';
import type { CambioDelTrabajo } from '../../shared/jobs/cambiosDelTrabajo';
import { diaArgentino, fechaDelPedido } from '../../shared/fechas/zonaArgentina';

/**
 * Cambiar las tareas y el trabajo con alguien elegido, desde el celular (pedido del dueño, 2026-12-03/04: «debo poder hacerlo desde la app mobile»).
 *
 * La regla vive en el servidor y en `shared/jobs/cambiosDeTareas.ts` / `cambiosDelTrabajo.ts`: sin personas elegidas el cambio es directo; con elegidas es un PEDIDO que se aplica
 * cuando aceptan las que corresponden; con el contrato terminado o el trabajo cerrado no se cambia. La app NO decide eso: pide la situación (`modoDeCambio`) y muestra lo que contesta.
 * Acá solo se arman los pedidos y se traducen las respuestas (el cliente de la API nunca lanza: una falla llega como `success: false`).
 */

export interface TareaDelTrabajo {
  id: string;
  title: string;
  description: string | null;
  status: 'pending' | 'in_progress' | 'completed';
  dueDate: string | null;
  orderIndex: number;
  isUnlocked?: boolean;
}

export interface ListaDeTareas {
  tareas: TareaDelTrabajo[];
  progreso: number;
  soyDueno: boolean;
  soyTrabajador: boolean;
  puedeAgregar: boolean;
  motivoParaNoAgregar: string | null;
  /** Marcar el avance se habilita cuando el trabajo empieza (hallazgo 24). Sin el dato del servidor no se ofrece: mejor no mostrar un botón que mostrar uno que se rechaza. */
  puedeMarcar: boolean;
  motivoParaNoMarcar: string | null;
  modoDeCambio: ModoDeCambio;
  motivoSinCambios: string | null;
  cambios: CambioDeTarea[];
}

export interface ResultadoDeCambio<L> {
  ok: boolean;
  mensaje: string;
  /** La lista o la cronología como quedó, para que la pantalla no vuelva a pedirla. */
  lista?: L;
}

const MODOS: ModoDeCambio[] = ['directo', 'con_aceptacion', 'cerrado'];

/** Traduce `GET /jobs/:id/tasks` (y las respuestas de los pedidos, que traen lo mismo). Lo que no es una lista válida da `null`: nunca se inventa una lista vacía. */
export function interpretarListaDeTareas(res: any): ListaDeTareas | null {
  if (!res || res.success !== true || !Array.isArray(res.tasks)) return null;
  const tareas: TareaDelTrabajo[] = res.tasks.map((t: any) => ({
    id: String(t.id),
    title: String(t.title ?? ''),
    description: t.description ?? null,
    status: t.status === 'completed' || t.status === 'in_progress' ? t.status : 'pending',
    dueDate: t.dueDate ?? null,
    orderIndex: Number(t.orderIndex ?? 0),
    isUnlocked: t.isUnlocked,
  }));
  return {
    tareas,
    progreso: Number(res.progress ?? 0),
    soyDueno: res.isOwner === true,
    soyTrabajador: res.isWorker === true,
    puedeAgregar: res.puedeAgregar === true,
    motivoParaNoAgregar: res.motivoParaNoAgregar ?? null,
    puedeMarcar: res.puedeMarcar === true,
    motivoParaNoMarcar: res.motivoParaNoMarcar ?? null,
    // Si el servidor no dice cómo se cambia, la app no ofrece cambiar: más vale no mostrar un botón que mostrar uno que el servidor rechaza.
    modoDeCambio: MODOS.includes(res.modoDeCambio) ? res.modoDeCambio : 'cerrado',
    motivoSinCambios: res.motivoSinCambios ?? null,
    cambios: Array.isArray(res.cambios) ? res.cambios : [],
  };
}

export async function leerListaDeTareas(jobId: string): Promise<ListaDeTareas | null> {
  return interpretarListaDeTareas(await get<any>(`/jobs/${jobId}/tasks`));
}

function resultadoDeLista(res: any, porDefecto: string): ResultadoDeCambio<ListaDeTareas> {
  if (res?.success) return { ok: true, mensaje: res.message || porDefecto, lista: interpretarListaDeTareas(res) ?? undefined };
  return { ok: false, mensaje: res?.message || 'No se pudo completar la acción. Revisá tu conexión y probá de nuevo.' };
}

export interface CambioQueSePide {
  title?: string;
  description?: string | null;
  dueDate?: string | null;
}

/** Pedir que se cambie o se quite una tarea (cuando hay personas elegidas). La otra parte responde. */
export async function pedirCambioDeTarea(jobId: string, tareaId: string, p: { tipo: 'editar' | 'quitar'; cambios?: CambioQueSePide; motivo?: string }) {
  const cuerpo: Record<string, unknown> = { tipo: p.tipo };
  if (p.tipo === 'editar') Object.assign(cuerpo, p.cambios ?? {});
  if (p.motivo?.trim()) cuerpo.motivo = p.motivo.trim();
  return resultadoDeLista(await post<any>(`/jobs/${jobId}/tasks/${tareaId}/cambios`, cuerpo), 'Pedido enviado: la tarea queda como está hasta que lo respondan.');
}

/** Cambiar una tarea sin personas elegidas: es directo, igual queda anotado. */
export async function editarTareaDirecto(jobId: string, tareaId: string, cambios: CambioQueSePide) {
  return resultadoDeLista(await put<any>(`/jobs/${jobId}/tasks/${tareaId}`, cambios), 'Tarea actualizada.');
}

export async function quitarTareaDirecto(jobId: string, tareaId: string) {
  return resultadoDeLista(await del<any>(`/jobs/${jobId}/tasks/${tareaId}`), 'Tarea eliminada.');
}

export async function agregarTarea(jobId: string, p: { title: string; description?: string }) {
  return resultadoDeLista(await post<any>(`/jobs/${jobId}/tasks`, p), 'Tarea agregada.');
}

export async function cambiarEstadoDeTarea(jobId: string, tareaId: string, status: TareaDelTrabajo['status']) {
  return resultadoDeLista(await put<any>(`/jobs/${jobId}/tasks/${tareaId}`, { status }), 'Tarea actualizada.');
}

export async function responderCambioDeTarea(jobId: string, cambioId: string, acepta: boolean, motivo?: string) {
  return resultadoDeLista(await post<any>(`/jobs/${jobId}/tasks/cambios/${cambioId}/responder`, { acepta, motivo: motivo?.trim() || undefined }), acepta ? 'Aceptado.' : 'Rechazado.');
}

export async function retirarCambioDeTarea(jobId: string, cambioId: string) {
  return resultadoDeLista(await del<any>(`/jobs/${jobId}/tasks/cambios/${cambioId}`), 'Retiraste el pedido.');
}

/** El paso siguiente del estado de una tarea (quien trabaja la va avanzando; reabrirla la vuelve a «en curso»). */
export function siguienteEstadoDeTarea(estado: TareaDelTrabajo['status']): { a: TareaDelTrabajo['status']; texto: string } {
  if (estado === 'pending') return { a: 'in_progress', texto: 'Empezar' };
  if (estado === 'in_progress') return { a: 'completed', texto: 'Marcar como hecha' };
  return { a: 'in_progress', texto: 'Reabrir' };
}

export type ArmadoDelCambio ={ ok: true; cambios: CambioQueSePide } | { ok: false; error: string };

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Lo que la persona escribió al cambiar una tarea → solo lo que cambia de verdad (el formulario muestra todo y manda todo cada vez: sin esto un pedido llevaría campos que no se tocaron).
 * El día se escribe como AAAA-MM-DD y se manda como el mediodía argentino de ese día (el servidor compara por día argentino).
 */
export function armarCambioDeTarea(tarea: Pick<TareaDelTrabajo, 'title' | 'description' | 'dueDate'>, escrito: { titulo: string; descripcion: string; dia: string }): ArmadoDelCambio {
  const titulo = escrito.titulo.trim();
  const descripcion = escrito.descripcion.trim();
  const dia = escrito.dia.trim();
  if (!titulo) return { ok: false, error: 'La tarea necesita un título.' };
  if (titulo.length > LARGO_MAXIMO_DEL_TITULO) return { ok: false, error: `El título admite hasta ${LARGO_MAXIMO_DEL_TITULO} caracteres.` };
  if (descripcion.length > LARGO_MAXIMO_DE_LA_DESCRIPCION) return { ok: false, error: `La descripción admite hasta ${LARGO_MAXIMO_DE_LA_DESCRIPCION} caracteres.` };
  if (dia && (!DIA.test(dia) || Number.isNaN(fechaDelPedido(dia, 'mediodia').getTime()))) return { ok: false, error: 'Escribí el día así: AAAA-MM-DD (por ejemplo 2026-12-15), o dejalo vacío.' };

  const cambios: CambioQueSePide = {};
  if (titulo !== (tarea.title ?? '').trim()) cambios.title = titulo;
  if (descripcion !== (tarea.description ?? '').trim()) cambios.description = descripcion || null;
  const diaAntes = tarea.dueDate ? diaArgentino(tarea.dueDate) : '';
  if (dia !== diaAntes) cambios.dueDate = dia ? fechaDelPedido(dia, 'mediodia').toISOString() : null;
  if (Object.keys(cambios).length === 0) return { ok: false, error: 'No cambiaste nada de la tarea.' };
  return { ok: true, cambios };
}

// --- Cambios del trabajo (descripción, lugar, fotos, requisitos… con alguien elegido) ---

export interface CambiosDelTrabajoEnPantalla {
  cambios: CambioDelTrabajo[];
  modoDeCambio: ModoDeCambio | null;
  motivoSinCambios: string | null;
  /** null: la respuesta no lo dijo (solo la lectura trae quién es el dueño). */
  soyDueno: boolean | null;
}

export function interpretarCambiosDelTrabajo(res: any): CambiosDelTrabajoEnPantalla | null {
  if (!res || res.success !== true) return null;
  return {
    cambios: Array.isArray(res.cambios) ? res.cambios : [],
    modoDeCambio: MODOS.includes(res.modoDeCambio) ? res.modoDeCambio : null,
    motivoSinCambios: res.motivoSinCambios ?? null,
    soyDueno: typeof res.esDueno === 'boolean' ? res.esDueno : null,
  };
}

/** Un 403 es «no sos parte de este trabajo» (no se muestra el bloque, no es una falla); un 404 igual. Cualquier otra cosa que no llegue es una falla y se dice. */
export async function leerCambiosDelTrabajo(jobId: string): Promise<{ estado: 'ok'; datos: CambiosDelTrabajoEnPantalla } | { estado: 'sin_acceso' } | { estado: 'falla' }> {
  const res = await get<any>(`/jobs/${jobId}/cambios`);
  const datos = interpretarCambiosDelTrabajo(res);
  if (datos) return { estado: 'ok', datos };
  if (res?.status === 403 || res?.status === 404) return { estado: 'sin_acceso' };
  return { estado: 'falla' };
}

function resultadoDeTrabajo(res: any, porDefecto: string): ResultadoDeCambio<CambiosDelTrabajoEnPantalla> {
  if (res?.success) return { ok: true, mensaje: res.message || porDefecto, lista: interpretarCambiosDelTrabajo(res) ?? undefined };
  return { ok: false, mensaje: res?.message || 'No se pudo completar la acción. Revisá tu conexión y probá de nuevo.' };
}

export async function responderCambioDelTrabajo(jobId: string, cambioId: string, acepta: boolean, motivo?: string) {
  return resultadoDeTrabajo(await post<any>(`/jobs/${jobId}/cambios/${cambioId}/responder`, { acepta, motivo: motivo?.trim() || undefined }), acepta ? 'Aceptado.' : 'Rechazado.');
}

export async function retirarCambioDelTrabajo(jobId: string, cambioId: string) {
  return resultadoDeTrabajo(await del<any>(`/jobs/${jobId}/cambios/${cambioId}`), 'Retiraste el pedido.');
}

/**
 * Qué pasó al guardar la edición del trabajo (`PUT /jobs/:id`): con personas elegidas lo acordado no se cambia en el momento, queda un PEDIDO y el trabajo sigue como estaba.
 * La pantalla tiene que decir eso (antes decía «¡Guardado!» y era mentira).
 */
export type ResultadoDelGuardado = { tipo: 'guardado'; mensaje: string } | { tipo: 'pedido'; mensaje: string } | { tipo: 'error'; mensaje: string };

export function interpretarGuardadoDelTrabajo(res: any): ResultadoDelGuardado {
  if (res?.success && res.pedidoDeCambio) return { tipo: 'pedido', mensaje: res.message || 'Pedido enviado: el trabajo queda como estaba hasta que todas las personas elegidas lo acepten.' };
  if (res?.success) return { tipo: 'guardado', mensaje: 'Los cambios fueron guardados.' };
  return { tipo: 'error', mensaje: res?.message || 'Error al guardar' };
}

// --- A quién le toca ---

interface PedidoConPersonas {
  estado: string;
  quien: { id: string };
  deben: Array<{ id: string }>;
  respuestas: Array<{ id: string }>;
}

/** Le toca responder si el pedido espera respuesta, la persona está entre quienes deben y todavía no respondió. */
export function leTocaResponder(c: PedidoConPersonas, yoId?: string | null): boolean {
  return !!yoId && c.estado === 'pending' && c.deben.some((d) => d.id === yoId) && !c.respuestas.some((r) => r.id === yoId);
}

/** Retira el pedido quien lo hizo, mientras espera respuesta. */
export function puedeRetirar(c: PedidoConPersonas, yoId?: string | null): boolean {
  return !!yoId && c.estado === 'pending' && c.quien.id === yoId;
}

/** El pedido que espera respuesta de una tarea (hay uno solo por tarea). */
export function pedidoPendienteDeLaTarea(cambios: CambioDeTarea[], tareaId: string): CambioDeTarea | undefined {
  return cambios.find((c) => c.estado === 'pending' && c.tareaId === tareaId);
}
