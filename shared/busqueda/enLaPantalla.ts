import { diaArgentino } from '../fechas/zonaArgentina.js';

/**
 * Lo que la web y la app dicen de la búsqueda de perfiles, escrito UNA vez (decisiones del dueño, 2026-12-10: orden por cercanía, presupuesto y disponibilidad).
 * Las reglas del orden viven en `shared/busqueda/ajuste.ts` (las usa el servidor); acá solo está lo que se ve: las etiquetas de cada coincidencia, cómo se lee un presupuesto
 * escrito a mano y qué días se ofrecen. Sin dependencias del servidor: la app lo importa.
 */

/** Lo que el servidor contesta por cada perfil cuando hay un criterio de orden: solo sí o no, nunca una distancia ni un precio. */
export interface AjusteVisible {
  enZona?: boolean;
  dentroDelPresupuesto?: boolean;
  disponibleEseDia?: boolean;
}

export const ETIQUETA_EN_ZONA = 'Trabaja en tu zona';
export const ETIQUETA_DENTRO_DEL_PRESUPUESTO = 'Su precio habitual entra en tu presupuesto';
export const ETIQUETA_DISPONIBLE_ESE_DIA = 'Atiende ese día';

/** Las etiquetas de lo que coincide con lo que pidió quien busca (vacío si no pidió nada o no coincide). */
export function etiquetasDelAjuste(a?: AjusteVisible | null): string[] {
  if (!a) return [];
  return [a.enZona ? ETIQUETA_EN_ZONA : '', a.dentroDelPresupuesto ? ETIQUETA_DENTRO_DEL_PRESUPUESTO : '', a.disponibleEseDia ? ETIQUETA_DISPONIBLE_ESE_DIA : ''].filter(Boolean);
}

/**
 * El presupuesto escrito a mano, en pesos enteros: «30000», «30.000» y «$ 30.000,50» dan 30000. En Argentina el punto separa los miles y la coma los decimales, así que lo que
 * va después de la coma se descarta. `null` si no hay un monto válido (vacío, cero, letras o más de mil millones).
 */
export function presupuestoEscrito(texto: unknown): number | null {
  const crudo = String(texto ?? '');
  // Un monto con signo menos no es un presupuesto: no se lo «arregla» sacándole el signo.
  if (/^\s*-/.test(crudo)) return null;
  const entero = crudo.split(',')[0].replace(/\D/g, '');
  if (!entero || entero.length > 10) return null;
  const monto = Number(entero);
  return monto > 0 && monto <= 1_000_000_000 ? monto : null;
}

export interface DiaParaElegir {
  /** `AAAA-MM-DD`, el día argentino. */
  valor: string;
  /** «Hoy», «Mañana» o «lun 14». */
  texto: string;
}

const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/** Los próximos días para elegir «lo necesito el día…» sin un calendario (la app no trae uno): el primero es hoy, en hora argentina. */
export function diasParaElegir(hoy: string = diaArgentino(), cantidad = 7): DiaParaElegir[] {
  const base = new Date(`${hoy}T12:00:00Z`);
  return Array.from({ length: Math.max(0, cantidad) }, (_, i) => {
    const d = new Date(base.getTime() + i * 86_400_000);
    return {
      // Mediodía universal = la mañana de ese mismo día en Argentina: `diaArgentino` devuelve la fecha que corresponde (nunca la del día siguiente).
      valor: diaArgentino(d),
      texto: i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : `${DIAS_CORTOS[d.getUTCDay()]} ${d.getUTCDate()}`,
    };
  });
}

/** Lo que la lista de perfiles dice sobre cómo está ordenada; `null` si quien busca no pidió ningún orden (el de siempre: lo que escribió y la puntuación). */
export function textoDelOrden(orden?: { cercania?: boolean; presupuesto?: boolean; disponibilidad?: boolean } | null): string | null {
  if (!orden || (!orden.cercania && !orden.presupuesto && !orden.disponibilidad)) return null;
  const partes = [orden.cercania ? 'cercanía a tu ubicación' : '', orden.presupuesto ? 'tu presupuesto' : '', orden.disponibilidad ? 'el día que lo necesitás' : ''].filter(Boolean);
  const lista = partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}` : partes[0];
  return `Ordenados por lo que escribiste, ${lista}.`;
}
