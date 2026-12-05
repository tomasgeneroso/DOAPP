import { get, post, put } from './api';
import { diaParaMostrar, diaArgentino } from '../../shared/fechas/zonaArgentina';

/**
 * Solicitudes de cambio o cancelación de un contrato (la otra parte las responde).
 *
 * Quien recibe la solicitud (por correo o desde el chat) la acepta o la rechaza. El servidor decide: solo la otra parte del
 * contrato puede responder una solicitud pendiente. Acá se muestra lo pedido y se ofrecen los botones que corresponden.
 */

export type EstadoDeLaSolicitud = 'pending' | 'accepted' | 'rejected' | 'escalated_to_support' | string;

export interface SolicitudDeCambio {
  id: string;
  type: 'cancel' | 'modify' | string;
  reason: string;
  status: EstadoDeLaSolicitud;
  requestedById?: string;
  requestedBy?: { id: string; name: string };
  respondedBy?: { id: string; name: string } | null;
  respondedAt?: string | null;
  createdAt?: string;
  newTerms?: { price?: number; startDate?: string; endDate?: string; description?: string } | null;
  /** Pedido «para todo el equipo»: una solicitud por contrato, todas juntas; se aplica cuando aceptan todas las personas. */
  paraTodoElEquipo?: boolean;
  /** Ya aceptaste este pedido de equipo y falta que respondan las demás personas (la solicitud sigue «pendiente»). */
  yaRespondio?: boolean;
  /** Cuántas personas ya aceptaron (solo números: nadie ve los contratos de los demás). */
  grupo?: { total: number; aceptaron: number } | null;
  contract?: {
    id: string;
    price?: number | string;
    startDate?: string;
    endDate?: string;
    clientId?: string;
    doerId?: string;
    job?: { id: string; title: string };
    client?: { id: string; name: string };
    doer?: { id: string; name: string };
  };
}

const ESTADOS: Record<string, string> = {
  pending: 'Pendiente',
  accepted: 'Aceptada',
  rejected: 'Rechazada',
  escalated_to_support: 'Derivada a soporte',
};
export const etiquetaDelEstadoDeLaSolicitud = (e: unknown): string => ESTADOS[String(e)] || String(e ?? '');

export const etiquetaDelTipo = (t: unknown): string => (t === 'cancel' ? 'Cancelación del contrato' : t === 'modify' ? 'Modificación del contrato' : String(t ?? ''));

/** ¿Esta persona puede responder? Solo la otra parte del contrato (no quien la pidió) y mientras está pendiente. */
export function puedeResponder(s: SolicitudDeCambio | null | undefined, userId: unknown): boolean {
  if (!s || !userId || s.status !== 'pending') return false;
  // Un pedido de equipo que ya aceptaste queda «pendiente» hasta que acepten las demás personas: no se responde dos veces.
  if (s.yaRespondio === true) return false;
  const yo = String(userId);
  const pidio = String(s.requestedBy?.id ?? s.requestedById ?? '');
  if (pidio && pidio === yo) return false;
  // Si la solicitud trae el contrato, hay que ser una de sus partes. La lista por contrato no lo trae, pero el servidor solo la
  // entrega a las partes: ahí alcanza con que no la haya pedido uno mismo.
  const partes = [s.contract?.client?.id ?? s.contract?.clientId, s.contract?.doer?.id ?? s.contract?.doerId].map((x) => String(x ?? '')).filter(Boolean);
  return partes.length === 0 || partes.includes(yo);
}

export function leerSolicitud(res: any): SolicitudDeCambio | null {
  const s = res?.success === true ? res?.changeRequest : null;
  return s && typeof s === 'object' && s.id ? (s as SolicitudDeCambio) : null;
}

/** Lo que se le avisa a quien va a aceptar (lo que pasa de verdad al aceptar). */
export function advertenciaDeAceptar(s: Pick<SolicitudDeCambio, 'type'> & { paraTodoElEquipo?: boolean }): string {
  if (s.type === 'cancel') {
    return 'Se abre una cancelación de mutuo acuerdo que revisa un administrador, que resuelve el dinero según los términos. El contrato sigue como está hasta entonces.';
  }
  return s.paraTodoElEquipo
    ? 'Es un cambio para todo el equipo: las fechas y la nota se aplican a todos los contratos juntos cuando acepten todas las personas. Si una lo rechaza, no cambia para nadie.'
    : 'Las fechas y la nota que se pidieron se aplican al contrato.';
}

/** «Aceptaron 2 de 3 personas» de un pedido para todo el equipo (null si no lo es o todavía no se sabe). */
export function avanceDelEquipo(s: Pick<SolicitudDeCambio, 'paraTodoElEquipo' | 'grupo'> | null | undefined): string | null {
  if (!s?.paraTodoElEquipo || !s.grupo || !(s.grupo.total > 0)) return null;
  return `Aceptaron ${s.grupo.aceptaron} de ${s.grupo.total} personas.`;
}

/** El título de una solicitud pendiente para quien la mira (pidió, ya aceptó o tiene que responder). */
export function tituloDeLaSolicitud(s: SolicitudDeCambio, userId: unknown): string {
  const yo = String(userId ?? '');
  const pidio = String(s.requestedBy?.id ?? s.requestedById ?? '') === yo;
  const quien = s.requestedBy?.name || 'La otra parte';
  if (s.paraTodoElEquipo) {
    if (pidio) return 'Pediste un cambio para todo el equipo: se aplica cuando acepten todas las personas';
    return s.yaRespondio ? 'Aceptaste el cambio para todo el equipo: falta que respondan las demás personas' : `${quien} pidió un cambio para todo el equipo`;
  }
  const que = s.type === 'cancel' ? 'cancelar el contrato' : 'un cambio en el contrato';
  return pidio ? `Pediste ${que}: esperando la respuesta de la otra parte` : `${quien} pidió ${que}`;
}

export interface ResultadoDeResponder {
  ok: boolean;
  mensaje: string;
}

export function interpretarRespuesta(res: any): ResultadoDeResponder {
  if (res?.success === true) return { ok: true, mensaje: String(res?.message || 'Listo.') };
  return { ok: false, mensaje: String(res?.message || 'No se pudo responder. Probá de nuevo.') };
}

export function leerSolicitudes(res: any): SolicitudDeCambio[] | null {
  return res?.success === true && Array.isArray(res?.changeRequests) ? (res.changeRequests as SolicitudDeCambio[]) : null;
}

/** Las que esta persona tiene que responder (pendientes, pedidas por la otra parte). */
export const pendientesParaResponder = (lista: SolicitudDeCambio[] | null | undefined, userId: unknown): SolicitudDeCambio[] =>
  (lista || []).filter((s) => puedeResponder(s, userId));

// ------------------------------------------------------------------ pedir un cambio

/** Estados del contrato en los que se puede pedir un cambio o la cancelación (los mismos que acepta el servidor). */
export const ESTADOS_CON_CAMBIOS = ['pending', 'ready', 'accepted', 'in_progress'];
export const admiteCambios = (estado: unknown): boolean => ESTADOS_CON_CAMBIOS.includes(String(estado));
/** La fecha de inicio solo se mueve antes de empezar. */
export const sinEmpezar = (estado: unknown): boolean => ['pending', 'ready', 'accepted'].includes(String(estado));

export const LIMITE_MOTIVO = 1000;
export const MINIMO_MOTIVO = 5;
export const LIMITE_NOTA = 500;

export interface BorradorDeSolicitud {
  tipo: 'modify' | 'cancel';
  motivo: string;
  /** AAAA-MM-DD */
  inicio: string;
  /** AAAA-MM-DD */
  fin: string;
  nota: string;
  /** «Cambiar para todo el equipo»: solo vale para modificar y cuando el servidor lo ofrece (`SituacionDelEquipo.aplica`). */
  paraTodos?: boolean;
}

/** Lo que contesta `GET /contract-change-requests/equipo/:contractId`: si el trabajo es de un equipo y si se puede pedir para todos (si no, por qué). */
export interface SituacionDelEquipo {
  esEquipo: boolean;
  aplica: boolean;
  personas: number;
  motivo?: string;
}

/** La situación del equipo, o null si el trabajo no es de un equipo (no hay nada que ofrecer) o no se pudo leer. */
export function leerSituacionDelEquipo(res: any): SituacionDelEquipo | null {
  const e = res?.success === true ? res?.equipo : null;
  return e && typeof e === 'object' && e.esEquipo === true ? { esEquipo: true, aplica: e.aplica === true, personas: Number(e.personas) || 0, motivo: typeof e.motivo === 'string' ? e.motivo : undefined } : null;
}

export const traerSituacionDelEquipo = async (contractId: string) => leerSituacionDelEquipo(await get<any>(`/contract-change-requests/equipo/${contractId}`));

/** «AAAA-MM-DD» → mediodía de ese día en Argentina (null si no es una fecha de verdad: 2026-02-31 no existe). */
export function fechaDelDia(texto: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto.trim());
  if (!m) return null;
  const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const buscado = `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  const f = diaParaMostrar(buscado);
  return !Number.isNaN(f.getTime()) && diaArgentino(f) === buscado ? f : null;
}

export type CuerpoDeSolicitud = {
  contractId: string;
  type: 'modify' | 'cancel';
  reason: string;
  newTerms?: { startDate?: string; endDate?: string; description?: string };
  paraTodoElEquipo?: boolean;
};
export type ResultadoDeArmar = { ok: true; cuerpo: CuerpoDeSolicitud } | { ok: false; error: string };

/**
 * Valida lo que escribió la persona y arma el pedido. Son las mismas reglas del servidor, que es el que decide: acá
 * solo se avisa antes de mandar. El precio no se cambia con una solicitud.
 */
export function armarSolicitud(contractId: string, estado: unknown, b: BorradorDeSolicitud, ahora: Date = new Date()): ResultadoDeArmar {
  if (!admiteCambios(estado)) return { ok: false, error: 'Este contrato ya no admite cambios: está terminado, cancelado, en revisión o en disputa.' };
  const motivo = b.motivo.trim();
  if (motivo.length < MINIMO_MOTIVO) return { ok: false, error: `Contá brevemente el motivo (al menos ${MINIMO_MOTIVO} caracteres).` };
  if (motivo.length > LIMITE_MOTIVO) return { ok: false, error: `El motivo no puede pasar de ${LIMITE_MOTIVO} caracteres.` };
  if (b.tipo === 'cancel') return { ok: true, cuerpo: { contractId, type: 'cancel', reason: motivo } };

  const inicio = b.inicio.trim() ? fechaDelDia(b.inicio) : null;
  const fin = b.fin.trim() ? fechaDelDia(b.fin) : null;
  if (b.inicio.trim() && !inicio) return { ok: false, error: 'La fecha de inicio no es válida (AAAA-MM-DD).' };
  if (b.fin.trim() && !fin) return { ok: false, error: 'La fecha de fin no es válida (AAAA-MM-DD).' };
  const nota = b.nota.trim();
  if (nota.length > LIMITE_NOTA) return { ok: false, error: `La nota no puede pasar de ${LIMITE_NOTA} caracteres.` };
  if (!inicio && !fin && !nota) return { ok: false, error: 'Indicá qué querés cambiar: la fecha de inicio, la de fin o una nota.' };
  if (inicio && !sinEmpezar(estado)) return { ok: false, error: 'El trabajo ya empezó: ya no se puede cambiar la fecha de inicio.' };
  if (inicio && inicio.getTime() <= ahora.getTime()) return { ok: false, error: 'La fecha de inicio tiene que ser futura.' };
  if (fin && fin.getTime() <= ahora.getTime()) return { ok: false, error: 'La fecha de fin tiene que ser futura.' };
  if (inicio && fin && inicio.getTime() >= fin.getTime()) return { ok: false, error: 'La fecha de inicio tiene que ser anterior a la de fin.' };

  return {
    ok: true,
    cuerpo: {
      contractId,
      type: 'modify',
      reason: motivo,
      newTerms: { ...(inicio ? { startDate: inicio.toISOString() } : {}), ...(fin ? { endDate: fin.toISOString() } : {}), ...(nota ? { description: nota } : {}) },
      ...(b.paraTodos === true ? { paraTodoElEquipo: true } : {}),
    },
  };
}

export interface ResultadoDePedir {
  ok: boolean;
  mensaje: string;
  id?: string;
}

export function interpretarPedido(res: any): ResultadoDePedir {
  const id = res?.success === true ? res?.changeRequest?.id : null;
  if (id) return { ok: true, mensaje: String(res?.message || 'Solicitud enviada.'), id: String(id) };
  return { ok: false, mensaje: String(res?.message || 'No se pudo enviar la solicitud. Probá de nuevo.') };
}

export const pedirCambio = async (cuerpo: CuerpoDeSolicitud) => interpretarPedido(await post<any>('/contract-change-requests', cuerpo));

/** ¿Hay alguna pendiente (la haya pedido quien sea)? Mientras la haya, no se puede abrir otra. */
export const hayPendiente = (lista: SolicitudDeCambio[] | null | undefined): boolean => (lista || []).some((s) => s.status === 'pending');

export const traerSolicitud = (id: string) => get<any>(`/contract-change-requests/${id}`);
export const traerSolicitudesDelContrato = (contractId: string) => get<any>(`/contract-change-requests/contract/${contractId}`);
export const responderSolicitud = async (id: string, aceptar: boolean) =>
  interpretarRespuesta(await put<any>(`/contract-change-requests/${id}/respond`, { accept: aceptar === true }));
