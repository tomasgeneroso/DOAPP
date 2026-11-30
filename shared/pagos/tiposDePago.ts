/**
 * Cómo se llama cada tipo de pago, para las pantallas (pedido del dueño, 2026-11-30: «detallar el tipo de pago»). Un tipo nuevo se agrega acá o
 * `tests/tiposDePago.test.ts` falla.
 */
export const NOMBRE_DEL_TIPO_DE_PAGO: Readonly<Record<string, string>> = {
  job_publication: 'Publicación de un trabajo',
  budget_increase: 'Aumento de presupuesto',
  membership: 'Membresía PRO',
  profile_promotion: 'Promoción de perfil',
  advertisement: 'Publicidad',
  quote_payment: 'Cotización',
  contract_payment: 'Pago de un contrato',
  contract: 'Pago de un contrato',
  escrow_deposit: 'Pago de un contrato',
  on_completion: 'Pago al terminar el trabajo',
  escrow_release: 'Liberación de la garantía',
  refund: 'Devolución',
};

export const nombreDelTipoDePago = (tipo: unknown): string => NOMBRE_DEL_TIPO_DE_PAGO[String(tipo)] ?? 'Otro pago';

/** «Publicación de un trabajo (2), Promoción de perfil (1)», de más a menos. */
export function resumenPorTipoDePago(tipos: readonly unknown[]): string {
  const cuenta = new Map<string, number>();
  for (const t of tipos) cuenta.set(nombreDelTipoDePago(t), (cuenta.get(nombreDelTipoDePago(t)) ?? 0) + 1);
  return [...cuenta.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([nombre, n]) => `${nombre} (${n})`)
    .join(', ');
}
