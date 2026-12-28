/**
 * Spec 009, T26 (C8 y R5): la versión vigente de los Términos y Condiciones. Cambia cada vez que cambia lo que la persona acepta (no por una corrección de
 * redacción), junto con la fecha de «Última actualización» de `terms.es.ts` y `terms.en.ts`. T27 la guarda en `users.termsVersion` al aceptar, y pide
 * aceptarla de nuevo a quien tenga otra.
 *
 * Es la fecha de publicación (AAAA-MM-DD): se compara por igualdad, nunca por orden.
 */
export const VERSION_DE_LOS_TERMINOS = '2026-12-28';
