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

/**
 * «Cerca de mí» y «Más cercanos» (decisión del dueño, 2026-12-10): la ubicación aproximada de quien busca. Se pide solo al tocar, va redondeada a ~1 km y NO se guarda en ningún lado
 * (ni en el aparato ni en el servidor: solo viaja en el pedido de esa búsqueda; Política de privacidad 1.8). La web la pide al navegador y la app al teléfono (`expo-location`).
 */
export type EstadoDeUbicacion = 'sin-pedir' | 'buscando' | 'lista' | 'negada' | 'no-disponible';

export interface PuntoAproximado {
  lat: number;
  lng: number;
}

/** Dos decimales de grado = ~1 km: lo que sale del aparato nunca es el lugar exacto. */
export const redondearAKilometro = (grados: number): number => Math.round(grados * 100) / 100;

export type DondeSePideLaUbicacion = 'navegador' | 'app';

/** Lo que se le explica a quien busca perfiles sobre cómo se ordena la lista (la web y la app dicen lo mismo). */
export const AYUDA_DEL_ORDEN_DE_PERFILES =
  'Primero va lo que escribiste; después, si lo indicás, quien trabaja más cerca, cuyo precio habitual entra en tu presupuesto y atiende ese día. Tu ubicación solo ordena la lista y no se guarda.';

/** Por qué no hay ubicación (`null` si todavía no se pidió, se está buscando o ya está). */
export function textoDeUbicacion(estado: EstadoDeUbicacion, donde: DondeSePideLaUbicacion = 'navegador'): string | null {
  if (estado === 'negada') {
    return donde === 'app'
      ? 'No pudimos ver tu ubicación: revisá el permiso de ubicación de DOAPP en los ajustes del teléfono.'
      : 'No pudimos ver tu ubicación: revisá el permiso del navegador.';
  }
  if (estado === 'no-disponible') return donde === 'app' ? 'Tu teléfono no permite ubicarte.' : 'Tu navegador no permite ubicarte.';
  return null;
}

/**
 * Si no se da la ubicación, se usa la dirección del perfil (pedido del dueño, 2026-12-10: «si no se brinda la ubicación, utilizar la dirección del perfil»). Solo cuando la persona
 * la pidió y el aparato no la dio (`negada` / `no-disponible`) y su perfil tiene un punto base; una ubicación que sí se dio manda siempre. Es el mismo punto del perfil que el
 * servidor ya guarda redondeado a ~1 km: no se muestra ni se manda más preciso que eso.
 */
export function puntoQueSeUsa(
  punto: PuntoAproximado | null,
  estado: EstadoDeUbicacion,
  perfil?: { workLatitude?: unknown; workLongitude?: unknown } | null,
): { punto: PuntoAproximado | null; delPerfil: boolean } {
  if (punto) return { punto, delPerfil: false };
  if (estado !== 'negada' && estado !== 'no-disponible') return { punto: null, delPerfil: false };
  const lat = perfil?.workLatitude === null || perfil?.workLatitude === undefined ? NaN : Number(perfil.workLatitude);
  const lng = perfil?.workLongitude === null || perfil?.workLongitude === undefined ? NaN : Number(perfil.workLongitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return { punto: null, delPerfil: false };
  return { punto: { lat: redondearAKilometro(lat), lng: redondearAKilometro(lng) }, delPerfil: true };
}

export const AVISO_DE_CERCANIA_CON_LA_DIRECCION_DEL_PERFIL =
  'Ordenados por cercanía a la dirección de tu perfil (aproximada), porque no tenemos tu ubicación. Los que no tienen ubicación en el mapa van al final.';

/** La línea que va debajo de «ordenar por cercanía» en la lista de trabajos: qué está pasando con la ubicación y qué se muestra. */
export function avisoDeCercaniaDeTrabajos(estado: EstadoDeUbicacion, hayPunto: boolean, donde: DondeSePideLaUbicacion = 'navegador', delPerfil = false): string {
  if (estado === 'buscando') return 'Buscando tu ubicación…';
  if (hayPunto && delPerfil) return `${textoDeUbicacion(estado, donde) ?? ''} ${AVISO_DE_CERCANIA_CON_LA_DIRECCION_DEL_PERFIL}`.trim();
  if (hayPunto) return 'Ordenados por cercanía a tu ubicación aproximada (no se guarda). Los que no tienen ubicación en el mapa van al final.';
  return textoDeUbicacion(estado, donde) ?? 'Para ordenar por cercanía necesitamos tu ubicación aproximada.';
}

/** Lo que la lista de perfiles dice sobre cómo está ordenada; `null` si quien busca no pidió ningún orden (el de siempre: lo que escribió y la puntuación). */
export function textoDelOrden(orden?: { cercania?: boolean; presupuesto?: boolean; disponibilidad?: boolean } | null): string | null {
  if (!orden || (!orden.cercania && !orden.presupuesto && !orden.disponibilidad)) return null;
  const partes = [orden.cercania ? 'cercanía a tu ubicación' : '', orden.presupuesto ? 'tu presupuesto' : '', orden.disponibilidad ? 'el día que lo necesitás' : ''].filter(Boolean);
  const lista = partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}` : partes[0];
  return `Ordenados por lo que escribiste, ${lista}.`;
}
