import { kmEntre } from '../perfiles/zonaDeTrabajo.js';
import { kmHastaLaZona } from '../busqueda/ajuste.js';

/**
 * Sugerencias (pedido del dueño, 2026-12-10). Una sola regla para las dos direcciones y para la web y la app:
 *
 * 1. **Trabajadores sugeridos** para quien publicó un trabajo (carrusel «Invitar a postularse»): primero la CERCANÍA al trabajo en escalones de 1 km (menos de 1 km, después 2 km,
 *    y así), pero ponderada con PRO: una cuenta PRO cuenta como `BONUS_PRO_EN_ESCALONES` escalones más cerca (la insignia PRO y la «prioridad en las búsquedas» son un beneficio de la
 *    membresía, `beneficiosPro()`). Entre los que empatan: PRO, puntuación y trabajos hechos. **La promoción de perfil pagada NO cuenta acá** (decisión del dueño: «solo los PRO; los
 *    promocionados solo tienen el privilegio de salir en una card en el feed»). El rubro es una puerta: quien eligió otros rubros no se sugiere (quien eligió «cualquier rubro» o todavía
 *    no eligió ninguno sí: un dato que no se sabe no descalifica).
 * 2. **Trabajos sugeridos** para quien busca trabajo: primero lo que coincide con sus intereses (los rubros que eligió) y, dentro de eso, lo más cercano al punto que se use (su
 *    ubicación si la dio, la que agregó, o la de su perfil); después, lo cercano de otros rubros. Se ofrecen 1 o 2 trabajos de cuentas PRO al principio, luego los que coinciden, luego
 *    otro PRO, y así (`intercalarPro`).
 *
 * Nada de esto filtra por plata ni por quién pagó: solo ORDENA (y el rubro, en los trabajadores, es la puerta). Los datos privados no salen: las respuestas llevan SOLO etiquetas
 * (`pro`, `cerca`, `coincide`), nunca una distancia ni el punto de nadie.
 */

/** Cada escalón de cercanía mide esto, en km. */
export const ESCALON_DE_CERCANIA_KM = 1;
/** Más allá de este escalón (50 km) todo cuenta como «lejos». */
export const TOPE_DE_ESCALONES = 50;
export const ESCALON_LEJOS = TOPE_DE_ESCALONES + 1;
export const ESCALON_DESCONOCIDO = TOPE_DE_ESCALONES + 2;
/** Cuántos escalones «acerca» ser PRO a quien se sugiere. */
export const BONUS_PRO_EN_ESCALONES = 2;
/** Quien no dejó un punto base pero sí marcó una zona en el mapa: nunca se cuenta más cerca que esto (la zona dice dónde trabaja, no dónde vive). */
export const KM_MINIMO_SI_SOLO_HAY_ZONA = 5;
/** Hasta cuántos km del trabajo se rotula «Cerca del trabajo» / «Cerca de vos». */
export const RADIO_DE_CERCA_KM = 10;
/** Los trabajos de rubros que no son los tuyos solo se sugieren si están hasta esta distancia. */
export const RADIO_DE_OTROS_RUBROS_KM = 25;

/** Trabajos para quien busca: cuántos de cuentas PRO van al principio y cuántos comunes van entre un PRO y el siguiente. */
export const PRO_AL_PRINCIPIO = 2;
export const COMUNES_ENTRE_PRO = 5;

/** Cuántas tarjetas trae cada vuelta del carrusel y cuántos candidatos se ordenan en memoria como mucho. */
export const TARJETAS_POR_PAGINA = 8;
export const MAXIMO_DE_CANDIDATOS = 600;

/** Invitaciones a postularse (topes contra el correo no deseado). */
export const MAXIMO_DE_INVITACIONES_POR_TRABAJO = 30;
export const INVITACIONES_POR_DIA_Y_PERSONA_QUE_INVITA = 20;
export const INVITACIONES_POR_DIA_Y_TRABAJADOR = 5;

export type CoincidenciaDeRubro = 'coincide' | 'sin-dato' | 'no-coincide';

/** ¿El rubro del trabajo está entre los que eligió la persona? «Cualquier rubro» sirve para todo; quien no eligió ninguno no se descarta (no se sabe). */
export function coincidenciaDeRubro(
  categoriaDelTrabajo: string | null | undefined,
  persona: { workCategories?: string[] | null; workAnyCategory?: boolean | null },
): CoincidenciaDeRubro {
  if (persona.workAnyCategory === true) return 'coincide';
  const elegidos = Array.isArray(persona.workCategories) ? persona.workCategories.filter(Boolean) : [];
  if (elegidos.length === 0 || !categoriaDelTrabajo) return 'sin-dato';
  return elegidos.includes(categoriaDelTrabajo) ? 'coincide' : 'no-coincide';
}

/** El escalón de una distancia: 1 hasta 1 km, 2 hasta 2 km… 50 hasta 50 km, `ESCALON_LEJOS` más lejos, `ESCALON_DESCONOCIDO` si no se sabe. */
export function escalonDeCercania(km: number | null | undefined): number {
  if (km === null || km === undefined || !Number.isFinite(km) || km < 0) return ESCALON_DESCONOCIDO;
  const escalon = Math.max(1, Math.ceil(km / ESCALON_DE_CERCANIA_KM));
  return escalon > TOPE_DE_ESCALONES ? ESCALON_LEJOS : escalon;
}

export interface PuntoDelMapa {
  lat: number;
  lng: number;
}

const esPunto = (lat: unknown, lng: unknown): boolean =>
  lat !== null && lat !== undefined && lng !== null && lng !== undefined && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));

/**
 * Km entre un punto y una persona. Su punto base (el de su domicilio, redondeado a ~1 km) manda; sin él, la zona marcada en el mapa (nunca más cerca que
 * `KM_MINIMO_SI_SOLO_HAY_ZONA`); sin ninguno de los dos, no se sabe (`null`).
 */
export function kmDeLaPersonaAlPunto(
  punto: PuntoDelMapa,
  persona: { workLatitude?: unknown; workLongitude?: unknown; workZones?: unknown },
): number | null {
  if (esPunto(persona.workLatitude, persona.workLongitude)) {
    return kmEntre(punto.lat, punto.lng, Number(persona.workLatitude), Number(persona.workLongitude));
  }
  const hastaLaZona = kmHastaLaZona(punto, persona.workZones);
  return hastaLaZona === null ? null : Math.max(hastaLaZona, KM_MINIMO_SI_SOLO_HAY_ZONA);
}

/** Km entre un punto y un trabajo, por las coordenadas del trabajo; `null` si el trabajo no tiene ubicación en el mapa. */
export function kmAlTrabajo(punto: PuntoDelMapa, trabajo: { latitude?: unknown; longitude?: unknown }): number | null {
  if (!esPunto(trabajo.latitude, trabajo.longitude)) return null;
  return kmEntre(punto.lat, punto.lng, Number(trabajo.latitude), Number(trabajo.longitude));
}

/** Ser PRO acerca: resta escalones (nunca baja de 1) a quien ya está a la vista; a quien está lejos o sin ubicación no lo acerca. */
export function escalonConPro(escalon: number, pro: boolean): number {
  if (!pro || escalon > TOPE_DE_ESCALONES) return escalon;
  return Math.max(1, escalon - BONUS_PRO_EN_ESCALONES);
}

export const estaCerca = (km: number | null | undefined): boolean => km !== null && km !== undefined && Number.isFinite(km) && km <= RADIO_DE_CERCA_KM;

/* --------------------------------------------------------------------------------------------------------------------------------------------- */
/* Trabajadores sugeridos para un trabajo                                                                                                         */
/* --------------------------------------------------------------------------------------------------------------------------------------------- */

export interface TrabajadorParaOrdenar {
  rubro: Exclude<CoincidenciaDeRubro, 'no-coincide'>;
  escalon: number;
  pro: boolean;
  rating: number;
  completedJobs: number;
  /** Para que el orden no cambie de una vuelta del carrusel a la otra. */
  id: string;
}

const rangoDeRubro = (r: TrabajadorParaOrdenar['rubro']): number => (r === 'coincide' ? 0 : 1);

/** Negativo si `a` va antes: rubro que coincide, cercanía ponderada con PRO, PRO, puntuación, trabajos hechos. */
export function compararTrabajadoresSugeridos(a: TrabajadorParaOrdenar, b: TrabajadorParaOrdenar): number {
  return (
    rangoDeRubro(a.rubro) - rangoDeRubro(b.rubro) ||
    escalonConPro(a.escalon, a.pro) - escalonConPro(b.escalon, b.pro) ||
    Number(b.pro) - Number(a.pro) ||
    b.rating - a.rating ||
    b.completedJobs - a.completedJobs ||
    a.id.localeCompare(b.id)
  );
}

/* --------------------------------------------------------------------------------------------------------------------------------------------- */
/* Trabajos sugeridos para quien busca trabajo                                                                                                    */
/* --------------------------------------------------------------------------------------------------------------------------------------------- */

export interface TrabajoParaOrdenar {
  /** 0 = coincide con sus intereses (o no eligió ninguno: no se sabe); 1 = otro rubro, pero cerca. */
  bloque: 0 | 1;
  escalon: number;
  /** Puntuación de quien publicó. */
  ratingDeQuienPublica: number;
  /** Más nuevo primero. */
  creadoEn: number;
  id: string;
}

/**
 * ¿Se sugiere este trabajo? Si coincide con sus intereses (o no eligió ninguno) sí; si es de otro rubro, solo si se sabe que está cerca (hasta `RADIO_DE_OTROS_RUBROS_KM`).
 * Devuelve el bloque (0 o 1) o `null` si no se sugiere.
 */
export function bloqueDeUnTrabajo(coincidencia: CoincidenciaDeRubro, km: number | null): 0 | 1 | null {
  if (coincidencia !== 'no-coincide') return 0;
  return km !== null && km <= RADIO_DE_OTROS_RUBROS_KM ? 1 : null;
}

export function compararTrabajosSugeridos(a: TrabajoParaOrdenar, b: TrabajoParaOrdenar): number {
  return a.bloque - b.bloque || a.escalon - b.escalon || b.ratingDeQuienPublica - a.ratingDeQuienPublica || b.creadoEn - a.creadoEn || a.id.localeCompare(b.id);
}

/**
 * Intercala los de cuentas PRO en una lista ya ordenada: primero `PRO_AL_PRINCIPIO`, después `COMUNES_ENTRE_PRO` comunes y uno PRO, y así hasta que se acaban. El orden de cada
 * grupo se respeta (el mejor PRO primero). Si faltan PRO, siguen los comunes; si faltan comunes, siguen los PRO.
 */
export function intercalarPro<T>(ordenados: readonly T[], esPro: (x: T) => boolean): T[] {
  const pro = ordenados.filter(esPro);
  const comunes = ordenados.filter((x) => !esPro(x));
  const salida: T[] = [];
  let p = 0;
  let c = 0;
  while (p < PRO_AL_PRINCIPIO && p < pro.length) salida.push(pro[p++]);
  while (p < pro.length || c < comunes.length) {
    for (let i = 0; i < COMUNES_ENTRE_PRO && c < comunes.length; i++) salida.push(comunes[c++]);
    if (p < pro.length) salida.push(pro[p++]);
    else if (c >= comunes.length) break;
  }
  return salida;
}

/* --------------------------------------------------------------------------------------------------------------------------------------------- */
/* Invitar a postularse: estados × acción                                                                                                          */
/* --------------------------------------------------------------------------------------------------------------------------------------------- */

export interface SituacionParaInvitar {
  estado: string;
  /** Lugares que quedan libres (lugares totales menos elegidos). */
  lugaresLibres: number;
  /** La hora de inicio ya pasó (ya no se puede contratar). */
  horaDeInicioPasada: boolean;
  enLaPapelera: boolean;
}

export type CodigoParaNoInvitar = 'SIN_PUBLICAR' | 'SIN_LUGAR' | 'HORA_DE_INICIO_PASADA' | 'TRABAJO_NO_ABIERTO';

const MOTIVOS_POR_ESTADO: Record<string, { codigo: CodigoParaNoInvitar; motivo: string }> = {
  draft: { codigo: 'SIN_PUBLICAR', motivo: 'Este trabajo todavía no está publicado: cuando se publique, vas a poder invitar a personas.' },
  pending_payment: { codigo: 'SIN_PUBLICAR', motivo: 'Este trabajo todavía no está publicado: cuando se publique, vas a poder invitar a personas.' },
  pending_approval: { codigo: 'SIN_PUBLICAR', motivo: 'Este trabajo está esperando su aprobación: cuando se publique, vas a poder invitar a personas.' },
  paused: { codigo: 'TRABAJO_NO_ABIERTO', motivo: 'El trabajo está en pausa: reanudalo para invitar a personas.' },
  in_progress: { codigo: 'TRABAJO_NO_ABIERTO', motivo: 'El trabajo ya empezó: no se invita a más personas.' },
  completed: { codigo: 'TRABAJO_NO_ABIERTO', motivo: 'El trabajo ya terminó.' },
  cancelled: { codigo: 'TRABAJO_NO_ABIERTO', motivo: 'El trabajo está cancelado.' },
  rejected: { codigo: 'TRABAJO_NO_ABIERTO', motivo: 'El trabajo no fue aprobado.' },
};

/** Por qué NO se puede invitar a postularse ahora (o `null` si se puede). La usan el servidor (todas las puertas) y la pantalla. */
export function motivoParaNoInvitar(s: SituacionParaInvitar): { codigo: CodigoParaNoInvitar; motivo: string } | null {
  if (s.enLaPapelera) return { codigo: 'TRABAJO_NO_ABIERTO', motivo: 'El trabajo está en la papelera.' };
  if (s.estado !== 'open') return MOTIVOS_POR_ESTADO[s.estado] ?? { codigo: 'TRABAJO_NO_ABIERTO', motivo: 'El trabajo no está abierto a postulaciones.' };
  if (s.lugaresLibres <= 0) return { codigo: 'SIN_LUGAR', motivo: 'Ya completaste los lugares de este trabajo: no hace falta invitar a más personas.' };
  if (s.horaDeInicioPasada) return { codigo: 'HORA_DE_INICIO_PASADA', motivo: 'La hora de inicio ya pasó: ya no se puede contratar, así que tampoco invitar.' };
  return null;
}

/** El aviso que recibe la persona invitada (campana de DOAPP; sin correo: es una invitación, no algo que no se pueda perder). */
export function avisoDeLaInvitacion(quienInvita: string, titulo: string): { titulo: string; mensaje: string } {
  const quien = quienInvita.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Alguien';
  const trabajo = titulo.replace(/\s+/g, ' ').trim().slice(0, 100);
  return {
    titulo: 'Te invitaron a postularte',
    mensaje: `${quien} te invitó a postularte a «${trabajo}». Mirá el trabajo y, si te interesa, mandá tu postulación: invitar no te obliga a nada ni te elige.`,
  };
}

/* --------------------------------------------------------------------------------------------------------------------------------------------- */
/* Etiquetas (las dos pantallas dicen lo mismo)                                                                                                    */
/* --------------------------------------------------------------------------------------------------------------------------------------------- */

export interface EtiquetasDeUnTrabajadorSugerido {
  pro: boolean;
  cercaDelTrabajo: boolean;
  coincideElRubro: boolean;
}

export function etiquetasDeUnTrabajadorSugerido(e: Partial<EtiquetasDeUnTrabajadorSugerido> | null | undefined): string[] {
  const etiquetas: string[] = [];
  if (e?.cercaDelTrabajo) etiquetas.push('Cerca del trabajo');
  if (e?.coincideElRubro) etiquetas.push('Hace este rubro');
  // Sin rubros cargados la persona entra igual (no se la deja afuera por no haber llenado el perfil), pero detrás de quien sí lo hace: la tarjeta lo dice,
  // para que quien publica no crea que es del rubro (QA del 2026-12-11: aparecía sin ninguna explicación). El servidor deja afuera a quien eligió OTROS rubros.
  else if (e?.coincideElRubro === false) etiquetas.push('Todavía no cargó sus rubros');
  return etiquetas;
}

export interface EtiquetasDeUnTrabajoSugerido {
  pro: boolean;
  cercaDeVos: boolean;
  coincideConTusIntereses: boolean;
}

export function etiquetasDeUnTrabajoSugerido(e: Partial<EtiquetasDeUnTrabajoSugerido> | null | undefined): string[] {
  const etiquetas: string[] = [];
  if (e?.coincideConTusIntereses) etiquetas.push('Va con tus intereses');
  if (e?.cercaDeVos) etiquetas.push('Cerca de vos');
  return etiquetas;
}

/**
 * De dónde sale el punto desde el que se mide «cerca» (pedido del dueño, 2026-12-10: «si no se brinda la ubicación, usar la dirección del perfil»): la ubicación que la persona
 * dio o agregó (`elegida`), si no la dirección de su perfil (`perfil`) y, si no hay ninguna, no se mide (`ninguno`).
 */
export type OrigenDelPunto = 'elegida' | 'perfil' | 'ninguno';

export const AVISO_DEL_ORIGEN_DEL_PUNTO: Record<OrigenDelPunto, string> = {
  elegida: 'Ordenado por cercanía a la ubicación que elegiste.',
  perfil: 'No tenemos tu ubicación: usamos la dirección de tu perfil para ordenar por cercanía.',
  ninguno: 'Para ordenar por cercanía, tocá «Usar mi ubicación» o cargá tu dirección en la configuración de tu perfil.',
};

/**
 * El punto con el que se mide: el que pidió quien busca y, si no pidió ninguno, el punto base de su perfil (el del domicilio, ya redondeado a ~1 km). Sin ninguno de los dos no hay
 * desde dónde medir. Una sola función para el servidor y las pantallas.
 */
export function puntoParaMedir(
  pedido: PuntoDelMapa | null | undefined,
  perfil: { workLatitude?: unknown; workLongitude?: unknown } | null | undefined,
): { punto: PuntoDelMapa | null; origen: OrigenDelPunto } {
  if (pedido && Number.isFinite(pedido.lat) && Number.isFinite(pedido.lng)) return { punto: pedido, origen: 'elegida' };
  if (perfil && esPunto(perfil.workLatitude, perfil.workLongitude)) return { punto: { lat: Number(perfil.workLatitude), lng: Number(perfil.workLongitude) }, origen: 'perfil' };
  return { punto: null, origen: 'ninguno' };
}

export const TITULO_DE_TRABAJADORES_SUGERIDOS = 'Personas que podrían hacer este trabajo';
export const AYUDA_DE_TRABAJADORES_SUGERIDOS =
  'Te mostramos primero a quienes hacen este rubro y trabajan más cerca del trabajo; las cuentas PRO suben unos puestos. Invitar no obliga a nadie ni elige a nadie: la persona recibe un aviso y decide si se postula.';
export const TITULO_DE_TRABAJOS_SUGERIDOS = 'Trabajos para vos';
export const AYUDA_DE_TRABAJOS_SUGERIDOS =
  'Primero lo que va con tus intereses y está cerca; después, otros trabajos cercanos. Algunos son de cuentas PRO y llevan la insignia.';

/* --------------------------------------------------------------------------------------------------------------------------------------------- */
/* Lo que reciben las pantallas (web y app leen igual: una sola copia)                                                                              */
/* --------------------------------------------------------------------------------------------------------------------------------------------- */

/** Una página de un carrusel: las tarjetas, si hay más y lo que la pantalla quiera guardar de esa respuesta; o por qué falló. */
export type RespuestaDePagina<T, E> = { ok: true; items: T[]; hayMas: boolean; extra: E } | { ok: false; mensaje: string };

export const MENSAJE_SIN_SUGERENCIAS = 'No pudimos cargar las sugerencias. Probá de nuevo.';

export interface TrabajadorSugerido {
  id: string;
  name: string;
  username: string | null;
  avatar: string | null;
  rating: number;
  reviewsCount: number;
  completedJobs: number;
  profession: string | null;
  city: string | null;
  state: string | null;
  rubros: Array<{ id: string; label: string }>;
  workAnyCategory: boolean;
  pro: boolean;
  cercaDelTrabajo: boolean;
  coincideElRubro: boolean;
  invitado: boolean;
}

export interface AparteDeTrabajadores {
  /** `false`: el trabajo ya no admite invitar (sin lugar, hora de inicio pasada…): no se dibuja el carrusel. */
  puedeInvitar: boolean;
  /** El trabajo no tiene dirección en el mapa: no se pudo ordenar por cercanía. */
  sinUbicacion: boolean;
}

export interface TrabajoSugerido {
  id: string;
  title: string;
  summary?: string | null;
  price: number;
  /** «quote» = a cotizar: la tarjeta dice «A cotizar · Precio a definir», nunca «$0». */
  pricingMode?: string | null;
  location?: string | null;
  neighborhood?: string | null;
  startDate: string;
  /** Para la imagen de la tarjeta (shared/jobs/imagenDelTrabajo.ts): la primera foto o, sin fotos, la ilustración del rubro. */
  category?: string | null;
  images?: string[] | null;
  client?: { rating?: number | string; reviewsCount?: number } | null;
  sugerencia?: EtiquetasDeUnTrabajoSugerido & { invitado: boolean };
}

const mensajeDe = (cuerpo: any): string => (typeof cuerpo?.message === 'string' && cuerpo.message.trim() ? cuerpo.message.trim() : MENSAJE_SIN_SUGERENCIAS);

/** La respuesta de `GET /api/jobs/:id/trabajadores-sugeridos`. */
export function leerPaginaDeTrabajadores(respuestaOk: boolean, cuerpo: any): RespuestaDePagina<TrabajadorSugerido, AparteDeTrabajadores> {
  if (!respuestaOk || !cuerpo?.success) return { ok: false, mensaje: mensajeDe(cuerpo) };
  return {
    ok: true,
    items: Array.isArray(cuerpo.sugeridos) ? (cuerpo.sugeridos as TrabajadorSugerido[]) : [],
    hayMas: Boolean(cuerpo.hayMas),
    extra: { puedeInvitar: cuerpo.puedeInvitar !== false, sinUbicacion: Boolean(cuerpo.sinUbicacion) },
  };
}

/** La respuesta de `GET /api/jobs/sugeridos`. */
export function leerPaginaDeTrabajos(respuestaOk: boolean, cuerpo: any): RespuestaDePagina<TrabajoSugerido, OrigenDelPunto> {
  if (!respuestaOk || !cuerpo?.success) return { ok: false, mensaje: mensajeDe(cuerpo) };
  const origen: OrigenDelPunto = cuerpo.origen === 'elegida' || cuerpo.origen === 'perfil' ? cuerpo.origen : 'ninguno';
  return { ok: true, items: Array.isArray(cuerpo.trabajos) ? (cuerpo.trabajos as TrabajoSugerido[]) : [], hayMas: Boolean(cuerpo.hayMas), extra: origen };
}

/** Qué hacer con la respuesta de `POST /api/jobs/:id/invitaciones`: «ya estaba invitada» (otra pestaña, un doble toque) cuenta como invitada, no como error. */
export function leerRespuestaDeInvitar(respuestaOk: boolean, cuerpo: any): { ok: true } | { ok: false; mensaje: string } {
  if ((respuestaOk && cuerpo?.success) || cuerpo?.code === 'YA_INVITADO') return { ok: true };
  return { ok: false, mensaje: typeof cuerpo?.message === 'string' && cuerpo.message.trim() ? cuerpo.message.trim() : 'No pudimos mandar la invitación. Probá de nuevo.' };
}
