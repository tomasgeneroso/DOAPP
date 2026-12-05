/**
 * El precio de una publicación del perfil, escrito UNA sola vez.
 *
 * Antes la tarjeta dibujaba un ícono de «$» y además el texto empezaba con «$» («$ $10.000»), y la
 * moneda estaba al revés: dólares salían como «$» y pesos como «ARS $». Ahora el símbolo sale solo
 * del texto y las pantallas no suman un ícono de dinero al lado.
 *
 * - Pesos (o sin moneda): `$10.000`
 * - Dólares: `US$ 10.000`
 */
export function textoDelPrecio(precio: number | string | null | undefined, moneda?: string | null): string | null {
  if (precio === null || precio === undefined || precio === '') return null;
  const numero = Number(precio);
  if (!Number.isFinite(numero) || numero <= 0) return null;
  const cifra = numero.toLocaleString('es-AR', { maximumFractionDigits: 2 });
  return String(moneda ?? '').toUpperCase() === 'USD' ? `US$ ${cifra}` : `$${cifra}`;
}
