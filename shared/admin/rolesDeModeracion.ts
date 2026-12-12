/**
 * Quién modera publicaciones: aprobar, rechazar, pausar, reanudar o cancelar (`PUT /api/admin/jobs/:id/status` y `/:id/action`).
 *
 * Una sola lista para el servidor (que lo exige) y las pantallas (que no ofrecen el botón a quien no puede). H-07 del informe del 12/12: Soporte veía
 * «Aprobar» y el servidor lo rechazaba bien, pero la pantalla ofrecía una acción que el rol no tiene. Esto no cambia ningún permiso: es la lista
 * que ya exigían esas rutas.
 */
export const ROLES_QUE_MODERAN_PUBLICACIONES = ['admin', 'super_admin', 'owner'] as const;

export function puedeModerarPublicaciones(rol: string | null | undefined): boolean {
  return !!rol && (ROLES_QUE_MODERAN_PUBLICACIONES as readonly string[]).includes(rol);
}

export const SIN_PERMISO_PARA_MODERAR =
  'Tu rol puede ver las publicaciones, pero aprobar, rechazar, pausar o cancelar lo hace un administrador.';
