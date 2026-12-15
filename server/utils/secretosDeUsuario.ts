/**
 * Los campos de `users` que NUNCA salen en una respuesta, tampoco al panel de administración: contraseña, semilla y códigos del 2FA, el token y el
 * código con los que se confirma el correo y el teléfono, y los tokens de notificaciones del teléfono.
 *
 * Antes cada consulta del panel excluía a mano solo `password`, `twoFactorSecret` y `twoFactorBackupCodes`: `/api/admin/users` devolvía el
 * `verificationToken` de cada persona, con el que se puede confirmar el correo de otra cuenta (lista de salida a producción, 2026-12-15).
 * Es una medida puntual: el arreglo de fondo (que el modelo no los cargue por defecto) es la especificación 001, H1.
 */
export const SECRETOS_DE_USUARIO = [
  'password',
  'twoFactorSecret',
  'twoFactorBackupCodes',
  'verificationToken',
  'verificationTokenExpiry',
  'phoneVerificationCode',
  'fcmTokens',
];
