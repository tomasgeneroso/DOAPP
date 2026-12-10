/**
 * Búsqueda tolerante (informe de staging, 2026-12-10: «Electricista» devolvió un perfil y «electricsta» devolvió cero).
 *
 * Primer paso del plan de búsqueda y match: que escribir con un error, sin tilde o con otra palabra del mismo oficio encuentre lo mismo que escribirlo bien. Este módulo
 * solo INTERPRETA lo escrito (sin base de datos): lo normaliza, lo parte en palabras, reconoce oficios (con sus sinónimos argentinos) y corrige errores de tipeo contra un
 * vocabulario CERRADO. Una palabra que no es un oficio (un nombre, un barrio) nunca se «corrige»: se busca tal cual, sin tildes. Los renglones de la consulta los arma
 * `server/utils/busquedaTolerante.ts` con el resultado de `interpretarBusqueda`.
 *
 * Reglas de la corrección (para que no invente resultados):
 *  - solo contra el vocabulario de oficios de acá, nunca contra nombres de personas;
 *  - la palabra escrita se sigue buscando TAL CUAL además de lo corregido (alguien se puede llamar «Pinto»);
 *  - menos de 5 letras no se corrige; 1 error hasta 8 letras, 2 errores desde 9.
 */

/** Cada grupo es un oficio (con sus sinónimos) y el rubro de la plataforma al que pertenece. Todo en minúsculas y sin tildes (se compara ya normalizado). */
export interface GrupoDeOficio {
  /** Id de rubro (`JOB_CATEGORIES`): quien lo eligió en su perfil responde a este oficio aunque no lo haya escrito en su profesión. */
  rubro: string;
  palabras: string[];
}

export const GRUPOS_DE_OFICIOS: GrupoDeOficio[] = [
  // Plomería y gas
  { rubro: 'plomeria', palabras: ['plomero', 'plomeria', 'sanitarista', 'canista', 'instalador sanitario'] },
  { rubro: 'plomeria', palabras: ['gasista', 'instalador de gas', 'gas matriculado'] },
  { rubro: 'plomeria', palabras: ['destape', 'destapacion', 'destapador', 'desagote', 'desagues', 'cloacas'] },
  // Electricidad
  { rubro: 'electricidad', palabras: ['electricista', 'electricidad', 'electrico', 'electrica', 'instalador electrico', 'instalacion electrica', 'tablerista'] },
  // Construcción
  { rubro: 'construccion', palabras: ['albanil', 'albanileria', 'constructor', 'construccion', 'maestro mayor de obra', 'maestro de obra', 'oficial de obra'] },
  { rubro: 'construccion', palabras: ['durlock', 'yesero', 'yeseria', 'colocador de placas'] },
  { rubro: 'construccion', palabras: ['techista', 'techos', 'impermeabilizacion', 'impermeabilizador'] },
  { rubro: 'construccion', palabras: ['herrero', 'herreria', 'soldador', 'soldadura'] },
  { rubro: 'construccion', palabras: ['ceramista', 'colocador de ceramicos', 'colocador de pisos', 'pisos y revestimientos'] },
  // Pintura
  { rubro: 'pintura', palabras: ['pintor', 'pintura', 'pintor de obra', 'pintor de casas'] },
  { rubro: 'pintura', palabras: ['empapelador', 'empapelado', 'papel pintado'] },
  // Carpintería y muebles
  { rubro: 'carpinteria', palabras: ['carpintero', 'carpinteria', 'ebanista', 'ebanisteria', 'mueblero', 'aberturas', 'placard'] },
  { rubro: 'armado_muebles', palabras: ['armador de muebles', 'armado de muebles', 'montador de muebles', 'armado de placards', 'armador'] },
  // Jardinería
  { rubro: 'jardineria', palabras: ['jardinero', 'jardineria', 'parquista', 'paisajista', 'paisajismo', 'podador', 'poda', 'cesped'] },
  { rubro: 'jardineria', palabras: ['piletero', 'mantenimiento de piletas', 'limpieza de piletas'] },
  // Limpieza
  { rubro: 'limpieza', palabras: ['limpieza', 'limpiador', 'limpiadora', 'empleada domestica', 'personal domestico', 'servicio domestico', 'mucama', 'limpieza de hogar'] },
  { rubro: 'limpieza', palabras: ['fumigador', 'fumigacion', 'control de plagas', 'desinfeccion'] },
  // Mudanzas y fletes
  { rubro: 'mudanzas', palabras: ['mudanza', 'mudanzas', 'flete', 'fletes', 'fletero', 'acarreo', 'transportista', 'changarin'] },
  // Tecnología
  { rubro: 'tecnologia', palabras: ['programador', 'programadora', 'desarrollador', 'desarrolladora', 'developer', 'software', 'sistemas', 'informatico', 'informatica'] },
  { rubro: 'tecnologia', palabras: ['tecnico de pc', 'tecnico en computacion', 'reparacion de pc', 'soporte tecnico', 'redes', 'wifi'] },
  { rubro: 'tecnologia', palabras: ['diseno web', 'disenador web', 'disenadora web', 'pagina web', 'diseno grafico', 'disenador grafico', 'disenadora grafica', 'community manager'] },
  // Reparaciones
  { rubro: 'reparaciones', palabras: ['reparador', 'reparaciones', 'arreglos', 'electrodomesticos', 'service de lavarropas', 'lavarropas', 'heladera'] },
  // Climatización
  { rubro: 'climatizacion', palabras: ['aire acondicionado', 'split', 'frigorista', 'refrigeracion', 'climatizacion', 'instalador de aire', 'calefaccion', 'calefactor'] },
  // Seguridad
  { rubro: 'seguridad', palabras: ['cerrajero', 'cerrajeria', 'cerraduras'] },
  { rubro: 'seguridad', palabras: ['alarma', 'alarmas', 'camaras de seguridad', 'cctv', 'vigilador', 'vigilancia', 'seguridad'] },
  // Decoración
  { rubro: 'decoracion', palabras: ['decorador', 'decoradora', 'decoracion', 'interiorista', 'diseno de interiores', 'tapicero', 'tapiceria', 'cortinas'] },
  // Mascotas
  { rubro: 'mascotas', palabras: ['paseador', 'paseador de perros', 'cuidador de mascotas', 'petsitter', 'adiestrador', 'adiestramiento', 'peluqueria canina', 'guarderia canina', 'mascotas'] },
  // Automotriz
  { rubro: 'automotriz', palabras: ['mecanico', 'mecanica', 'chapista', 'chapa y pintura', 'gomeria', 'gomero', 'lavadero de autos', 'automotor', 'automotriz'] },
];

/** Palabras que no aportan cuando hay otras («electricista de zona norte»). */
const PALABRAS_VACIAS: ReadonlySet<string> = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'para', 'en', 'y', 'con', 'por', 'a', 'al', 'e']);

export const MAXIMO_DE_PALABRAS = 6;
export const MAXIMO_DE_LETRAS = 80;
/** Desde cuántas letras (de la raíz) se corrige un error de tipeo. */
export const LETRAS_PARA_CORREGIR = 5;

/** Minúsculas y sin tildes ni diéresis; la eñe pasa a «n» (igual que la base: ver `columnaSinTildes`). */
export function sinTildes(texto: string): string {
  return String(texto ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Lo escrito, listo para comparar: sin tildes, sin espacios de más y con un largo razonable. */
export function normalizarBusqueda(texto: unknown): string {
  return sinTildes(String(texto ?? '')).replace(/\s+/g, ' ').trim().slice(0, MAXIMO_DE_LETRAS);
}

/** Quita plural y la vocal final: «plomeros», «plomera» y «plomero» comparten raíz (el género y el número no son errores). */
export function raizDe(palabra: string): string {
  let r = palabra;
  if (r.length > 4 && r.endsWith('s')) r = r.slice(0, -1);
  if (r.length > 4 && /[aeo]$/.test(r)) r = r.slice(0, -1);
  return r;
}

/**
 * Distancia de edición con transposiciones (una letra de más, de menos, cambiada o dos intercambiadas cuentan 1). Devuelve `maximo + 1` en cuanto se sabe que lo supera.
 */
export function distanciaDeEdicion(a: string, b: string, maximo: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maximo) return maximo + 1;
  const filas: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    filas.push(new Array(b.length + 1).fill(0));
    filas[i][0] = i;
  }
  for (let j = 0; j <= b.length; j++) filas[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let minimoDeLaFila = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(filas[i - 1][j] + 1, filas[i][j - 1] + 1, filas[i - 1][j - 1] + costo);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, filas[i - 2][j - 2] + 1);
      filas[i][j] = v;
      if (v < minimoDeLaFila) minimoDeLaFila = v;
    }
    if (minimoDeLaFila > maximo) return maximo + 1;
  }
  return Math.min(filas[a.length][b.length], maximo + 1);
}

/** Errores permitidos según el largo de la raíz: ninguno si es corta, 1 hasta 8 letras, 2 desde 9. */
export function erroresPermitidos(raiz: string): number {
  if (raiz.length < LETRAS_PARA_CORREGIR) return 0;
  return raiz.length >= 9 ? 2 : 1;
}

export interface GrupoDeLaBusqueda {
  /** La palabra (o frase) escrita, normalizada. */
  texto: string;
  /** Todo lo que se busca para este pedazo: lo escrito tal cual y, si es un oficio, sus sinónimos. Normalizado, sin repetidos. */
  variantes: string[];
  /** Rubros del oficio que nombra; vacío si es una palabra común (un nombre, un barrio). */
  rubros: string[];
  /** Palabra del vocabulario a la que se corrigió un error de tipeo; `null` si estaba bien escrita o no es un oficio. */
  corregidoA: string | null;
}

export interface BusquedaInterpretada {
  original: string;
  normalizada: string;
  grupos: GrupoDeLaBusqueda[];
  /** Lo que se entendió, con los errores de tipeo corregidos; `null` si no hubo ninguno que corregir. */
  corregida: string | null;
}

interface EntradaDelVocabulario {
  palabra: string;
  raiz: string;
  grupo: GrupoDeOficio;
}

const UNA_PALABRA: EntradaDelVocabulario[] = [];
const FRASES: EntradaDelVocabulario[] = [];
for (const grupo of GRUPOS_DE_OFICIOS) {
  for (const palabra of grupo.palabras) {
    const entrada = { palabra, raiz: raizDe(palabra), grupo };
    (palabra.includes(' ') ? FRASES : UNA_PALABRA).push(entrada);
  }
}

const sinRepetidos = (xs: string[]) => [...new Set(xs)];

function variantesDe(grupos: GrupoDeOficio[], escrito: string): string[] {
  const todas = [escrito];
  for (const g of grupos) todas.push(...g.palabras);
  return sinRepetidos(todas);
}

/** El oficio (o los oficios) que nombra una palabra: exacto por raíz o, si `corregir`, con un error de tipeo. */
function oficioDe(palabra: string, corregir: boolean): { grupos: GrupoDeOficio[]; corregidoA: string | null } | null {
  const raiz = raizDe(palabra);
  const exactos = UNA_PALABRA.filter((e) => e.raiz === raiz);
  if (exactos.length > 0) return { grupos: [...new Set(exactos.map((e) => e.grupo))], corregidoA: null };
  if (!corregir) return null;
  const permitidos = erroresPermitidos(raiz);
  if (permitidos === 0) return null;
  let mejor = permitidos + 1;
  let candidatos: EntradaDelVocabulario[] = [];
  for (const e of UNA_PALABRA) {
    const tolerancia = Math.min(permitidos, erroresPermitidos(e.raiz));
    if (tolerancia === 0) continue;
    const d = distanciaDeEdicion(raiz, e.raiz, tolerancia);
    if (d > tolerancia) continue;
    if (d < mejor) { mejor = d; candidatos = [e]; } else if (d === mejor) candidatos.push(e);
  }
  if (candidatos.length === 0) return null;
  return { grupos: [...new Set(candidatos.map((c) => c.grupo))], corregidoA: candidatos[0].palabra };
}

export interface OpcionesDeInterpretacion {
  /**
   * Corregir errores de tipeo contra el vocabulario de oficios. Quien busca lo pide en una SEGUNDA pasada, solo si la búsqueda tal cual no encontró nada: así un apellido
   * que se parece a un oficio («Gómez», «gomero») no trae a todos los de ese oficio. Por omisión sí corrige.
   */
  corregir?: boolean;
}

/**
 * Interpreta lo que alguien escribió en un buscador: qué palabras son oficios (con sus sinónimos y su rubro), cuáles tenían un error de tipeo y cuáles se buscan tal cual.
 * Siempre devuelve algo utilizable: un texto vacío da cero grupos.
 */
export function interpretarBusqueda(texto: unknown, opciones: OpcionesDeInterpretacion = {}): BusquedaInterpretada {
  const corregir = opciones.corregir !== false;
  const original = String(texto ?? '');
  let resto = normalizarBusqueda(original);
  const normalizada = resto;
  const grupos: GrupoDeLaBusqueda[] = [];

  // 1) Frases de más de una palabra («aire acondicionado», «diseño web»): se reconocen enteras y se sacan del texto.
  for (const f of FRASES) {
    const patron = new RegExp(`(^| )${f.palabra}( |$)`);
    if (patron.test(resto)) {
      grupos.push({ texto: f.palabra, variantes: variantesDe([f.grupo], f.palabra), rubros: [f.grupo.rubro], corregidoA: null });
      resto = resto.replace(patron, ' ').replace(/\s+/g, ' ').trim();
    }
  }

  // 2) Palabra por palabra.
  let palabras = resto.split(' ').filter(Boolean).slice(0, MAXIMO_DE_PALABRAS);
  if (palabras.length > 1) {
    const utiles = palabras.filter((p) => !PALABRAS_VACIAS.has(p));
    if (utiles.length > 0) palabras = utiles;
  }
  for (const p of palabras) {
    const oficio = oficioDe(p, corregir);
    if (!oficio) {
      grupos.push({ texto: p, variantes: [p], rubros: [], corregidoA: null });
      continue;
    }
    grupos.push({
      texto: p,
      variantes: variantesDe(oficio.grupos, p),
      rubros: sinRepetidos(oficio.grupos.map((g) => g.rubro)),
      corregidoA: oficio.corregidoA,
    });
  }

  const huboCorreccion = grupos.some((g) => g.corregidoA);
  const corregida = huboCorreccion ? grupos.map((g) => g.corregidoA ?? g.texto).join(' ') : null;
  return { original, normalizada, grupos, corregida };
}
