/**
 * Formato único de dinero en pesos argentinos (informe QA 006, QA-006-10): «$15.000,00», con separador de miles «.» y dos decimales con «,».
 * Antes cada pantalla usaba `toLocaleString()` sin región y el mismo monto se veía «$15,000», «$15.000» o «$15000».
 */
export function pesosArgentinos(n: number | string | null | undefined): string {
  const v = Number(n);
  const seguro = Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
  return `$${seguro.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * El rótulo del precio de una postulación según QUIÉN la mira (QA-006-10): a quien publicó le llega una contraoferta («Contraoferta recibida»);
 * solo quien la mandó la ve como «Tu contraoferta».
 */
export function rotuloDelPrecioPropuesto(p: { esContraoferta: boolean; laMandeYo: boolean }): string {
  if (!p.esContraoferta) return p.laMandeYo ? 'Tu precio propuesto' : 'Precio propuesto';
  return p.laMandeYo ? 'Tu contraoferta' : 'Contraoferta recibida';
}
