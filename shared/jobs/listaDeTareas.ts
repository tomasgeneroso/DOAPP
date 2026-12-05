/**
 * La lista de tareas de un trabajo y los requisitos de finalización (pedido del dueño, 2026-12-02: «lo que no estaba en la lista de tareas antes del contrato, no se puede
 * añadir después»). Es una regla de ALCANCE: la lista que se ve al contratar es lo que se acordó con quien trabaja, y sobre eso se puede reclamar. Si pudiera crecer
 * después, quien publicó podría sumar una tarea y reclamarla como incompleta.
 *
 * Estados × acciones (la regla vive acá; el servidor la aplica en TODAS las puertas y la pantalla muestra lo que el servidor contesta):
 *
 *   estado del trabajo                          agregar tarea
 *   borrador / sin pagar / en revisión / abierto  sí, mientras nadie haya sido elegido
 *   pausado o rechazado sin contrato               sí
 *   con contrato (cualquiera que no se canceló)    NO: la lista quedó fija al contratar
 *   en curso                                       NO
 *   terminado                                      NO
 *   cancelado                                      NO
 *
 * Si el contrato se cancela y el trabajo vuelve a quedar sin nadie elegido, la lista se puede ampliar de nuevo: todavía no hay nada acordado.
 * Cambiar el estado de una tarea (pendiente → hecha) NO es agregar: lo sigue haciendo quien trabaja.
 */
export interface SituacionDeLaLista {
  estadoDelTrabajo: string;
  /** Hay un contrato que no se canceló ni se rechazó, o ya hay alguien elegido (contratar guarda las dos cosas juntas). */
  hayContrato: boolean;
}

export const MOTIVO_LISTA_FIJADA_AL_CONTRATAR =
  'La lista de tareas ya no admite tareas nuevas: es lo que se acordó con quien trabaja, y lo que no estaba antes del contrato no se puede agregar después. Si necesitás algo más, hablalo por el chat o publicá otro trabajo.';

export function motivoParaNoAgregarTareas(s: SituacionDeLaLista): string | null {
  if (s.estadoDelTrabajo === 'cancelled') return 'El trabajo está cancelado: su lista de tareas ya no se modifica.';
  if (s.estadoDelTrabajo === 'completed') return 'El trabajo ya terminó: su lista de tareas ya no se modifica.';
  if (s.hayContrato || s.estadoDelTrabajo === 'in_progress') return MOTIVO_LISTA_FIJADA_AL_CONTRATAR;
  return null;
}

export const sePuedenAgregarTareas = (s: SituacionDeLaLista): boolean => motivoParaNoAgregarTareas(s) === null;

/** Un requisito se compara sin importar mayúsculas, espacios de más ni de dónde venga (arreglo o texto JSON de un formulario). */
const clave = (r: unknown): string => String(r ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Los requisitos como se comparan para saber si CAMBIARON: sin mayúsculas ni espacios de más y sin importar el orden (una misma lista reenviada por el formulario no es un cambio). */
export const requisitosParaComparar = (crudo: unknown): string =>
  leerRequisitos(crudo)
    .map(clave)
    .sort()
    .join('\u0001');

export function leerRequisitos(crudo: unknown): string[] {
  let lista: unknown = crudo;
  if (typeof crudo === 'string') {
    try {
      lista = JSON.parse(crudo);
    } catch {
      lista = [];
    }
  }
  return Array.isArray(lista) ? lista.map((r) => String(r ?? '').trim()).filter((r) => r.length > 0) : [];
}

/** Los requisitos de `despues` que no estaban en `antes`. Quitar uno no es un problema (lo pierde quien publicó); sumar o reescribir uno sí. */
export function requisitosNuevos(antes: unknown, despues: unknown): string[] {
  const conocidos = new Set(leerRequisitos(antes).map(clave));
  return leerRequisitos(despues).filter((r) => !conocidos.has(clave(r)));
}

export const MOTIVO_REQUISITOS_FIJADOS_AL_CONTRATAR =
  'Los requisitos de finalización quedaron fijos desde que se contrató: lo que no estaba antes del contrato no se puede agregar después. Podés quitar uno, pero no sumar ni reescribir.';
