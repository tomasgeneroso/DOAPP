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
  /** El módulo «Aprobación de publicaciones» (el freno de la spec 008, arranca apagado) está encendido. Apagado, solo hay revisión en los dos casos de abajo. */
  moduloDeAprobacionActivo: boolean;
  /** La pausó un administrador: vuelve a revisión siempre, con o sin freno. */
  pausadaPorAdmin: boolean;
  /** Se editó mientras estaba pausada, o estaba en revisión cuando se pausó: vuelve a revisión siempre, con o sin freno. */
  conCambiosSinRevisar: boolean;
  /** Estaba publicada (abierta) cuando se pausó: ya pasó por moderación al menos una vez. */
  yaPublicada: boolean;
  /** Inicio del trabajo. */
  inicio: Date | string | null | undefined;
}

export function reactivarRequiereRevision(d: DatosParaReactivar, ahora = new Date()): boolean {
  // Spec 008 (T11): estos dos van a revisión aunque el freno esté apagado. Antes «módulo apagado» salteaba todo, y con el módulo apagado por
  // defecto el dueño de una publicación pausada por un administrador (o que esperaba la aprobación de una transferencia) la habría vuelto a
  // publicar sin que nadie la mire.
  if (d.pausadaPorAdmin || d.conCambiosSinRevisar) return true;
  if (!d.moduloDeAprobacionActivo) return false;
  const fechaVigente = !!d.inicio && new Date(d.inicio).getTime() > ahora.getTime();
  return !(d.yaPublicada && fechaVigente);
}
