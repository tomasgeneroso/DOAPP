/**
 * La letra del Código Postal Argentino (CPA) dice la provincia (ISO 3166-2:AR). Informe QA 006, QA-006-06: una dirección de Corrientes quedó guardada
 * en San Juan con el CP J5402DBP, porque el código se buscaba solo por los cuatro dígitos y, si no aparecía en la zona, en todo el país: el 5402
 * existe en San Juan. Con la letra, un código de otra provincia no puede cambiar la provincia elegida.
 */
const PROVINCIA_DE_LA_LETRA: Record<string, string> = {
  A: 'Salta',
  B: 'Buenos Aires',
  C: 'Ciudad Autónoma de Buenos Aires',
  D: 'San Luis',
  E: 'Entre Ríos',
  F: 'La Rioja',
  G: 'Santiago del Estero',
  H: 'Chaco',
  J: 'San Juan',
  K: 'Catamarca',
  L: 'La Pampa',
  M: 'Mendoza',
  N: 'Misiones',
  P: 'Formosa',
  Q: 'Neuquén',
  R: 'Río Negro',
  S: 'Santa Fe',
  T: 'Tucumán',
  U: 'Chubut',
  V: 'Tierra del Fuego',
  W: 'Corrientes',
  X: 'Córdoba',
  Y: 'Jujuy',
  Z: 'Santa Cruz',
};

const plano = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();

const esBuenosAiresASecas = (p?: string | null) => plano(String(p ?? '')) === 'buenos aires';

/** La letra de la provincia de un nombre («Corrientes», «Provincia de Corrientes», «CABA», «Capital Federal»). null si no se reconoce. */
export function letraDeLaProvincia(provincia?: string | null): string | null {
  const p = plano(String(provincia ?? '')).replace(/^provincia de /, '');
  if (!p) return null;
  if (/^(caba|capital federal|ciudad autonoma de buenos aires|ciudad de buenos aires)$/.test(p)) return 'C';
  if (/^tierra del fuego/.test(p)) return 'V';
  for (const [letra, nombre] of Object.entries(PROVINCIA_DE_LA_LETRA)) if (plano(nombre) === p) return letra;
  return null;
}

export function provinciaDelCodigoPostal(cp?: string | null): string | null {
  const m = /^([A-Z])\d{4}/.exec(String(cp ?? '').trim().toUpperCase());
  return m ? PROVINCIA_DE_LA_LETRA[m[1]] ?? null : null;
}

/**
 * ¿El código postal puede ser de esa provincia? Sin letra (4 dígitos) o sin provincia reconocible no se puede saber y se acepta; con letra tiene que
 * coincidir.
 */
export function codigoPostalDeLaProvincia(cp: string | null | undefined, provincia: string | null | undefined): boolean {
  const deCp = /^([A-Z])\d{4}/.exec(String(cp ?? '').trim().toUpperCase())?.[1];
  const deProvincia = letraDeLaProvincia(provincia);
  if (!deCp || !deProvincia) return true;
  // «Buenos Aires» a secas se usa para la Ciudad (C) y para la provincia (B): sirve cualquiera de las dos.
  if (esBuenosAiresASecas(provincia)) return deCp === 'B' || deCp === 'C';
  return deCp === deProvincia;
}

/** Dos nombres de provincia son la misma (con o sin tildes, «Provincia de …», CABA). Si alguna no se reconoce, se comparan como texto. */
export function mismaProvincia(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return true;
  const la = letraDeLaProvincia(a);
  const lb = letraDeLaProvincia(b);
  if ((esBuenosAiresASecas(a) && (lb === 'B' || lb === 'C')) || (esBuenosAiresASecas(b) && (la === 'B' || la === 'C'))) return true;
  return la && lb ? la === lb : plano(a) === plano(b);
}

/**
 * Para el servidor: la provincia de la ubicación («Ciudad, Provincia», la última parte) y la letra del código postal tienen que coincidir. Devuelve el
 * motivo, o null si cierra o no se puede saber.
 */
export function motivoDeCodigoPostalDeOtraProvincia(ubicacion: string | null | undefined, codigoPostal: string | null | undefined): string | null {
  const partes = String(ubicacion ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  const provincia = partes.length ? partes[partes.length - 1] : '';
  if (!codigoPostal || !letraDeLaProvincia(provincia) || codigoPostalDeLaProvincia(codigoPostal, provincia)) return null;
  return `El código postal ${String(codigoPostal).toUpperCase()} es de ${provinciaDelCodigoPostal(codigoPostal)}, pero la ubicación es de ${provincia}. Revisá el código postal o la ubicación.`;
}

/**
 * QA-006-06: la persona escribió una ubicación («Corrientes») y eligió una calle que el buscador encontró en otro lado («San Martín 100, San Juan»).
 * Si ninguna parte de lo escrito coincide con la ciudad ni con la provincia de la calle elegida, la calle es de otra zona: no se aplica y se avisa.
 * Sin ubicación escrita no hay con qué comparar y se acepta.
 */
export function direccionDeOtraZona(ubicacionEscrita: string | null | undefined, elegida: { ciudad?: string | null; provincia?: string | null }): boolean {
  const partes = String(ubicacionEscrita ?? '').split(',').map((x) => plano(x)).filter(Boolean);
  if (partes.length === 0) return false;
  const ciudad = plano(String(elegida.ciudad ?? ''));
  const provincia = String(elegida.provincia ?? '');
  if (!ciudad && !provincia) return false;
  return !partes.some((x) => (ciudad && x === ciudad) || (provincia && (x === plano(provincia) || (letraDeLaProvincia(x) !== null && mismaProvincia(x, provincia)))));
}
