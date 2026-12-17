/**
 * Identificadores de módulos (interruptores que el owner enciende y apaga desde el panel de Módulos).
 *
 * Viven en `shared/` para que el servidor, el panel y las pruebas digan lo mismo.
 */

/**
 * Aprobación de las publicaciones pagadas: el FRENO de emergencia (spec 008, D14).
 *
 * Apagado (por defecto, y si la fila no existe): lo pagado por Mercado Pago y verificado por la app se publica solo y queda «sin revisar»
 * para el administrador; transferencia, Binance y saldo esperan su aprobación. Encendido: todas esperan la aprobación, también las de
 * Mercado Pago, y también el aumento de precio. Sirve ante una ola de publicaciones falsas. La regla vive en
 * `shared/jobs/destinoDeLaPublicacionPagada.ts`.
 */
export const MODULO_APROBACION_DE_PUBLICACIONES = 'feature:aprobacion_de_publicaciones';

/**
 * Verificación de identidad con Didit (documento y selfie) en el registro.
 *
 * Apagado (el valor de partida, regla del dueño 2026-11-11): el registro pide solo el número de DNI; quien lo completa puede publicar, postularse y cobrar, pero no queda
 * «verificado» (no recibe el beneficio de lanzamiento ni la insignia). Encendido: vuelve el registro con documento y selfie. Lo cambia SOLO el dueño desde el panel de Módulos
 * y queda anotado; no se puede encender si Didit no tiene sus claves en el servidor. Ver `services/didit.ts` (`verificacionConDiditActiva`).
 */
export const MODULO_VERIFICACION_DIDIT = 'identity:didit';
