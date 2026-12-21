/**
 * Spec 008, D4 y T18e: cuándo el pago de una publicación se aprueba con comprobante. Lo usan la aprobación del pago (servidor) y el botón
 * «Aprobar» del panel de Publicaciones, para que digan lo mismo.
 *
 * Con transferencia o Binance el comprobante es obligatorio: el del cliente o uno que sube el administrador (por ejemplo, si el cliente se
 * lo mandó por otro lado). Aprobar el pago es lo que publica la publicación, y queda en su historia quién lo aprobó y quién subió el comprobante.
 */

/** Medios donde aprobar el pago exige un comprobante. */
export const MEDIOS_CON_COMPROBANTE_OBLIGATORIO: readonly string[] = ['bank_transfer', 'binance'];

/** Estados de un pago que todavía espera que un administrador lo apruebe. */
export const ESTADOS_DEL_PAGO_QUE_SE_APRUEBAN: readonly string[] = ['pending', 'processing', 'pending_verification'];

/** true si aprobar esta publicación es aprobar su pago con un comprobante (y no solo publicarla, porque ya está paga). */
export function seApruebaConComprobante(publicationPaid: boolean | null | undefined, pago: { medio: string; estado: string } | null | undefined): boolean {
  if (publicationPaid || !pago) return false;
  return MEDIOS_CON_COMPROBANTE_OBLIGATORIO.includes(pago.medio) && ESTADOS_DEL_PAGO_QUE_SE_APRUEBAN.includes(pago.estado);
}

/**
 * QA de staging, caso 7: una publicación que espera el pago pero no tiene ninguno por aprobar (el cliente eligió «Pagar y publicar después»
 * y transfirió sin avisar). El administrador registra la transferencia y después la aprueba con el comprobante.
 */
export function sePuedeRegistrarLaTransferencia(
  publicacion: { status: string; publicationPaid?: boolean | null; cancellationRequestedAt?: string | Date | null; deletedAt?: string | Date | null },
  pago: { medio: string; estado: string } | null | undefined,
): boolean {
  return ['draft', 'pending_payment'].includes(publicacion.status)
    && !publicacion.publicationPaid
    && !publicacion.cancellationRequestedAt
    && !publicacion.deletedAt
    && !seApruebaConComprobante(publicacion.publicationPaid, pago);
}
