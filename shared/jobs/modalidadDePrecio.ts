/**
 * El precio de una publicación (spec 008, D7): ya no existe «a cotizar». Toda publicación tiene precio base y se paga antes de publicar; quien trabaja
 * puede ofrecer otro precio (con el monto o con una cotización) solo si la publicación «acepta contraofertas» (shared/jobs/precioDelLugar.ts).
 *
 * La columna `pricing_mode` queda en la base hasta T17 (se borra en un despliegue aparte); el código ya no la lee.
 */
export interface TrabajoConPrecio {
  price?: number | string | null;
}

/** El texto del precio en la ficha, las tarjetas y los listados. */
export function precioParaMostrar(t: TrabajoConPrecio): string {
  return `$${(Number(t.price) || 0).toLocaleString('es-AR')}`;
}

/** Spec 008 (D7): ya no hay «a cotizar»; toda publicación tiene precio base. Se rechaza el modo viejo y el precio vacío o 0. */
export const PRECIO_OBLIGATORIO = 'PRECIO_OBLIGATORIO';
export const MENSAJE_PRECIO_OBLIGATORIO = 'Poné un precio: todas las publicaciones tienen precio base.';
