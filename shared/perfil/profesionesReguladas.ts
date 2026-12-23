/**
 * Las profesiones que piden matrícula. Una sola lista para la pantalla de ajustes (que muestra los campos obligatorios) y para las tareas de Inicio
 * («Datos de matrícula»). Antes la tarea aparecía con CUALQUIER profesión, Limpieza incluida, porque la lista vivía solo en la pantalla (adenda de QA,
 * 2026-12-23).
 */
export const PROFESIONES_REGULADAS = ['gasista', 'electricista', 'plomero', 'maestro_mayor_obras', 'instalador_aire'] as const;

export function esProfesionRegulada(profesion: string | null | undefined): boolean {
  return !!profesion && (PROFESIONES_REGULADAS as readonly string[]).includes(profesion);
}

/** ¿Corresponde la tarea «Datos de matrícula»? Si la profesión la pide, o si la persona ya empezó a cargarla (para que pueda completarla). */
export function correspondeLaTareaDeMatricula(u: { profession?: string | null; licenseNumber?: string | null; licenseDocumentUrl?: string | null }): boolean {
  return esProfesionRegulada(u.profession) || !!u.licenseNumber || !!u.licenseDocumentUrl;
}
