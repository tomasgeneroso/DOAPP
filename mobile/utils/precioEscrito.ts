/**
 * El campo de precio al crear un trabajo en la app: guarda solo dígitos y muestra los miles con punto, como se escribe en Argentina.
 *
 * Antes estas dos reglas habían perdido las barras invertidas (`/D/g` en vez de `/\D/g`): no sacaban lo que no es número ni ponían el punto
 * de miles. Quien escribía «15.000» terminaba mandando 15 (el punto se leía como decimal) y veía «El precio mínimo es $1.000» sin entender por qué.
 */

/** Lo que se escribió, solo con los dígitos, sin ceros adelante y con un tope de 12 cifras. «15.000» → «15000»; «$ 2.500.000» → «2500000». */
export function digitosDelPrecio(escrito: string): string {
  return String(escrito ?? '')
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '')
    .slice(0, 12);
}

/** Los dígitos guardados, con el punto de miles para mostrarlos. «150000» → «150.000». */
export function precioConMiles(digitos: string): string {
  return String(digitos ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
