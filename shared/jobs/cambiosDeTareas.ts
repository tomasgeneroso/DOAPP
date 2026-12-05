import { diaArgentino } from '../fechas/zonaArgentina.js';

/**
 * Cambiar o quitar una tarea (pedido del dueño, 2026-12-03): con al menos una persona elegida, una tarea NO se edita ni se borra sola. El cambio se PIDE y lo tiene que aceptar la otra
 * parte: si lo pide quien contrató, aceptan TODAS las personas elegidas; si lo pide quien trabaja, acepta quien contrató. Sin nadie elegido se cambia directo. Todo cambio queda en un
 * historial (cronología) que ven quien contrató, quien trabaja y el equipo. Agregar tareas con contrato sigue cerrado (`shared/jobs/listaDeTareas.ts`).
 *
 * Estados × acciones (la regla vive acá; el servidor la aplica en TODAS las puertas y la pantalla muestra lo que el servidor contesta):
 *
 *   trabajo                              editar o quitar una tarea
 *   sin nadie elegido                    directo (queda anotado en el historial)
 *   con alguien elegido                  se PIDE; lo acepta la otra parte; hasta entonces la tarea queda como estaba
 *   cancelado o terminado                no se toca (es la evidencia de lo que se hizo)
 *
 * Cambiar el ESTADO de una tarea (pendiente → hecha) no es un cambio de alcance: sigue como siempre.
 */
export type TipoDeCambio = 'edit' | 'delete';
export type EstadoDelCambio = 'pending' | 'applied' | 'rejected' | 'cancelled' | 'direct' | 'expired';
export type RolEnElCambio = 'client' | 'worker';

export const LARGO_MAXIMO_DEL_TITULO = 200;
export const LARGO_MAXIMO_DE_LA_DESCRIPCION = 2000;
export const LARGO_MAXIMO_DEL_MOTIVO = 500;

export interface DatosDeLaTarea {
  title: string;
  description: string | null;
  /** Instante en formato ISO, o null si no tiene día. */
  dueDate: string | null;
}
export type CambiosPedidos = Partial<DatosDeLaTarea>;

export type ModoDeCambio = 'directo' | 'con_aceptacion' | 'cerrado';

export function modoDeCambioDeTareas(s: { estadoDelTrabajo: string; elegidos: number; contratoTerminado?: boolean }): { modo: ModoDeCambio; motivo: string | null } {
  if (s.estadoDelTrabajo === 'cancelled') return { modo: 'cerrado', motivo: 'El trabajo está cancelado: sus tareas ya no se modifican.' };
  if (s.estadoDelTrabajo === 'completed') return { modo: 'cerrado', motivo: 'El trabajo ya terminó: sus tareas quedan como evidencia de lo que se hizo.' };
  if (s.elegidos > 0 && s.contratoTerminado) return { modo: 'cerrado', motivo: 'El contrato ya llegó a su fin: sus tareas quedan como evidencia de lo que se hizo.' };
  if (s.elegidos > 0) return { modo: 'con_aceptacion', motivo: null };
  return { modo: 'directo', motivo: null };
}

/** A quién le toca responder: si pide quien contrató, a todas las personas elegidas; si pide quien trabaja, a quien contrató. */
export function quienesDebenResponder(p: { proponente: RolEnElCambio; elegidos: string[]; duenoId: string }): string[] {
  return p.proponente === 'client' ? Array.from(new Set(p.elegidos.map(String))).filter((id) => id !== String(p.duenoId)) : [String(p.duenoId)];
}

const texto = (v: unknown): string => (v === null || v === undefined ? '' : String(v)).trim();
const dia = (iso: string | null | undefined): string => {
  if (!iso) return 'sin día';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'sin día' : diaArgentino(d).split('-').reverse().join('/');
};
const clip = (s: string, n = 140): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export interface CampoQueCambia {
  campo: keyof DatosDeLaTarea;
  etiqueta: string;
  de: string;
  a: string;
}

/** Qué cambia de verdad (lo que se pide igual a lo que ya está no cuenta). El día se compara por día argentino. */
export function camposQueCambian(antes: DatosDeLaTarea, despues: CambiosPedidos): CampoQueCambia[] {
  const salida: CampoQueCambia[] = [];
  if (despues.title !== undefined && texto(despues.title) !== texto(antes.title)) salida.push({ campo: 'title', etiqueta: 'Título', de: clip(texto(antes.title)), a: clip(texto(despues.title)) });
  if (despues.description !== undefined && texto(despues.description) !== texto(antes.description)) {
    salida.push({ campo: 'description', etiqueta: 'Descripción', de: clip(texto(antes.description)) || 'sin descripción', a: clip(texto(despues.description)) || 'sin descripción' });
  }
  if (despues.dueDate !== undefined) {
    const de = dia(antes.dueDate);
    const a = dia(despues.dueDate);
    if (de !== a) salida.push({ campo: 'dueDate', etiqueta: 'Día de entrega', de, a });
  }
  return salida;
}

export interface PersonaDelCambio {
  id: string;
  nombre: string;
}

export interface RespuestaAlCambio extends PersonaDelCambio {
  acepta: boolean;
  el: string;
  motivo?: string | null;
}

/** Un cambio tal como lo ven las pantallas (con los nombres ya resueltos). */
export interface CambioDeTarea {
  id: string;
  tareaId: string;
  tipo: TipoDeCambio;
  estado: EstadoDelCambio;
  quien: PersonaDelCambio & { rol: RolEnElCambio };
  el: string;
  antes: DatosDeLaTarea;
  despues: CambiosPedidos | null;
  motivo: string | null;
  /** A quién le toca responder (vacío si se hizo directo). */
  deben: PersonaDelCambio[];
  respuestas: RespuestaAlCambio[];
  resueltoEl: string | null;
}

export const ROTULO_DEL_ESTADO_DEL_CAMBIO: Record<EstadoDelCambio, string> = {
  pending: 'Esperando respuesta',
  applied: 'Aceptado y aplicado',
  rejected: 'Rechazado',
  cancelled: 'Retirado',
  direct: 'Hecho antes de contratar',
  expired: 'Venció al terminar el contrato',
};

const ROTULO_DEL_ROL: Record<RolEnElCambio, string> = { client: 'quien contrató', worker: 'quien trabaja' };

/** La frase de una línea del historial: «Ana (quien contrató) pidió cambiar la tarea «Pintar el living»». */
export function fraseDelCambio(c: CambioDeTarea): string {
  const quien = `${c.quien.nombre} (${ROTULO_DEL_ROL[c.quien.rol]})`;
  const tarea = `«${clip(texto(c.antes.title), 80)}»`;
  if (c.estado === 'direct') return c.tipo === 'delete' ? `${quien} quitó la tarea ${tarea}` : `${quien} cambió la tarea ${tarea}`;
  return c.tipo === 'delete' ? `${quien} pidió quitar la tarea ${tarea}` : `${quien} pidió cambiar la tarea ${tarea}`;
}

/** Qué se cambia, una línea por campo («Título: «A» → «B»»). Quitar una tarea no tiene líneas: la frase ya lo dice. */
export function lineasDelCambio(c: CambioDeTarea): string[] {
  if (c.tipo === 'delete' || !c.despues) return [];
  return camposQueCambian(c.antes, c.despues).map((x) => `${x.etiqueta}: ${x.campo === 'dueDate' ? `${x.de} → ${x.a}` : `«${x.de}» → «${x.a}»`}`);
}

/** Cómo va un pedido: «Aceptó Luis · Falta Marta», «Rechazó Luis», etc. Para lo que no está pendiente devuelve el desenlace. */
export function avanceDelPedido(c: Pick<CambioDeTarea, 'estado' | 'respuestas' | 'deben'>): string {
  if (c.estado === 'direct') return ROTULO_DEL_ESTADO_DEL_CAMBIO.direct;
  const acepto = c.respuestas.filter((r) => r.acepta).map((r) => r.nombre);
  const rechazo = c.respuestas.filter((r) => !r.acepta).map((r) => r.nombre);
  if (c.estado === 'rejected') return rechazo.length > 0 ? `Rechazó ${rechazo.join(', ')}` : ROTULO_DEL_ESTADO_DEL_CAMBIO.rejected;
  if (c.estado === 'cancelled') return ROTULO_DEL_ESTADO_DEL_CAMBIO.cancelled;
  if (c.estado === 'expired') return ROTULO_DEL_ESTADO_DEL_CAMBIO.expired;
  if (c.estado === 'applied') return acepto.length > 0 ? `Aceptó ${acepto.join(', ')}: ya se aplicó` : ROTULO_DEL_ESTADO_DEL_CAMBIO.applied;
  const faltan = c.deben.filter((p) => !c.respuestas.some((r) => r.id === p.id)).map((p) => p.nombre);
  return [acepto.length > 0 ? `Aceptó ${acepto.join(', ')}` : '', faltan.length > 0 ? `Falta ${faltan.join(', ')}` : ''].filter(Boolean).join(' · ') || ROTULO_DEL_ESTADO_DEL_CAMBIO.pending;
}
