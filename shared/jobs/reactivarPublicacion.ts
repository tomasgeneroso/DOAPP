/**
 * Volver a publicar una publicación pausada: ¿pasa por la revisión de un administrador?
 *
 * Decisión del dueño (2026-12-12, D-M05 del informe QA 006): «reactivar una publicación sin cambios no pasa por moderación si fue pagada
 * anteriormente y la fecha sigue en validez; si no, pasa por moderación». Precisión del mismo día: «si fue publicada entonces fue moderada al
 * menos una vez». Lo que cuenta es que estaba publicada (abierta) cuando se pausó, no que se haya pagado: una a cotizar publicada tampoco vuelve a
 * revisión si no cambió nada.
 *
 * Antes la condición era «no tiene `reviewedAt`», y las publicaciones que se aprobaron solas (o las a cotizar) nunca lo tienen: toda reactivación
 * iba a revisión aunque no se hubiera cambiado nada.
 */
export interface DatosParaReactivar {
  /** El módulo «Aprobación de publicaciones» está encendido. Apagado, nunca hay revisión. */
  moduloDeAprobacionActivo: boolean;
  /** La pausó un administrador: vuelve a revisión siempre. */
  pausadaPorAdmin: boolean;
  /** Se editó mientras estaba pausada, o estaba en revisión cuando se pausó: ya no es «sin cambios». */
  conCambiosSinRevisar: boolean;
  /** Estaba publicada (abierta) cuando se pausó: ya pasó por moderación al menos una vez. */
  yaPublicada: boolean;
  /** Inicio del trabajo. */
  inicio: Date | string | null | undefined;
}

export function reactivarRequiereRevision(d: DatosParaReactivar, ahora = new Date()): boolean {
  if (!d.moduloDeAprobacionActivo) return false;
  if (d.pausadaPorAdmin || d.conCambiosSinRevisar) return true;
  const fechaVigente = !!d.inicio && new Date(d.inicio).getTime() > ahora.getTime();
  return !(d.yaPublicada && fechaVigente);
}
