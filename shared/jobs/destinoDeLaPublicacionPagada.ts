/**
 * Adónde va una publicación pagada (spec 008, D14). Una sola regla para todos los lugares que confirman el pago de una publicación: la vuelta
 * del pago, el aviso de Mercado Pago, el pago con saldo, la transferencia y Binance.
 *
 * - Mercado Pago verificado por la app (monto exacto, moneda, sin cuotas ni cupón, vinculado a la publicación): **publicada** y «sin revisar»
 *   para el administrador, que la marca revisada o la pausa o rechaza después.
 * - Cualquier otro medio (transferencia, Binance, saldo): **pendiente de aprobación**; un administrador la aprueba antes de que se vea.
 * - Con el módulo «Aprobación de publicaciones pagadas» encendido (freno de emergencia, arranca apagado): **todas** esperan la aprobación,
 *   también las de Mercado Pago.
 *
 * El aumento de precio pagado con Mercado Pago sigue la misma regla: se aplica solo, salvo con el freno encendido.
 */
export type MedioDePagoDeLaPublicacion = 'mercadopago' | 'otro';
export type DestinoDeLaPublicacionPagada = 'open' | 'pending_approval';

export function destinoDeLaPublicacionPagada(d: { medio: MedioDePagoDeLaPublicacion; frenoEncendido: boolean }): DestinoDeLaPublicacionPagada {
  if (d.frenoEncendido) return 'pending_approval';
  return d.medio === 'mercadopago' ? 'open' : 'pending_approval';
}

/** El aumento de precio pagado: ¿se aplica solo o espera a un administrador? Misma regla que la publicación. */
export function aumentoPagadoSeAplicaSolo(d: { medio: MedioDePagoDeLaPublicacion; frenoEncendido: boolean }): boolean {
  return destinoDeLaPublicacionPagada(d) === 'open';
}
