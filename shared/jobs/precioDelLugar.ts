/**
 * El precio de UN lugar de un trabajo para varios trabajadores (pedido del dueño, 2026-11-20).
 *
 * El presupuesto publicado es el total del trabajo y se reparte entre los lugares: un trabajo de $10.000 para 2 trabajadores paga $5.000 a cada uno. Al postularse, la web
 * manda ese precio por lugar; el servidor lo comparaba con el total ($5.000 ≠ $10.000) y lo marcaba como «contraoferta» en la notificación y en el mensaje, aunque el
 * trabajador pedía exactamente lo publicado para su lugar.
 */
export function lugaresDelTrabajo(trabajo: { maxWorkers?: unknown } | null | undefined): number {
  const n = Math.floor(Number(trabajo?.maxWorkers));
  return Number.isFinite(n) && n > 1 ? n : 1;
}

/** El total publicado dividido entre los lugares, con dos decimales (sin cambios si el trabajo es de un solo lugar). */
export function precioDeUnLugar(trabajo: { price?: unknown; maxWorkers?: unknown } | null | undefined): number {
  const total = Number(trabajo?.price);
  if (!Number.isFinite(total)) return 0;
  return Math.round((total / lugaresDelTrabajo(trabajo)) * 100) / 100;
}

/** Si el precio ofrecido es distinto del publicado PARA ESE LUGAR (la única «contraoferta» de verdad). */
export function esContraoferta(trabajo: { price?: unknown; maxWorkers?: unknown } | null | undefined, precioOfrecido: unknown): boolean {
  return Math.abs(Number(precioOfrecido) - precioDeUnLugar(trabajo)) > 0.009;
}

export const MENSAJE_SIN_CONTRAOFERTAS = 'Este trabajo no acepta contraofertas: ofrecé el precio publicado para tu lugar, con otro monto o con una cotización no se puede.';

/**
 * La ÚNICA regla de «acepta contraofertas» (spec 008, D13): con «no», ningún otro precio —ni una postulación con otro monto ni una cotización
 * formal por otro total— entra; con «sí», entran las dos maneras. Devuelve el motivo del rechazo o null. Antes solo la postulación miraba la
 * opción: la cotización formal la ignoraba (hallazgo de la clarificación 008, C1).
 */
export function motivoDeOfertaNoPermitida(
  trabajo: { price?: unknown; maxWorkers?: unknown; allowCounterOffers?: unknown } | null | undefined,
  precioOfrecido: unknown,
): string | null {
  if (!trabajo || trabajo.allowCounterOffers !== false) return null;
  return esContraoferta(trabajo, precioOfrecido) ? MENSAJE_SIN_CONTRAOFERTAS : null;
}

/**
 * Si se le puede mandar una cotización formal a este trabajo (decisión del dueño, 2026-12-17: «Enviar cotización no se debe mostrar si no
 * acepta»). Con «no», el botón no aparece en ningún lado (ficha, postulación, chat; web y app) y el formulario no se abre para ese trabajo.
 * Sin trabajo (una cotización suelta entre dos personas) siempre se puede.
 */
export function aceptaCotizacion(trabajo: { allowCounterOffers?: unknown } | null | undefined): boolean {
  return trabajo?.allowCounterOffers !== false;
}

export const MENSAJE_NO_ACEPTA_COTIZACION = 'Este trabajo no acepta contraofertas ni cotizaciones: solo se puede postular al precio publicado.';

/** El texto de la opción, igual en la web y en la app (spec 008, T4). */
export const ROTULO_ACEPTA_CONTRAOFERTAS = 'Acepta contraofertas';
export const AYUDA_ACEPTA_CONTRAOFERTAS =
  'Los trabajadores pueden ofrecerte otro precio, solo con el monto o con una cotización detallada. Si lo desactivás, solo pueden postularse al precio que fijaste.';
