/**
 * Rendimiento de las promociones de perfil (pedido del dueño, 2026-12-02: «dar más info al trabajador y al admin, como clics por promoción, rebote, etc., para ver si
 * funciona o no esto y cómo podríamos mejorarlo»). Es la FUENTE ÚNICA de qué mide cada número y cómo se lee: el servidor, la pantalla de quien pagó y la del equipo usan estas
 * funciones.
 *
 * Qué se cuenta (por cada día de promoción, SIN personas: Política de Privacidad, punto 1.5):
 *   vistas     las veces que se mostró la tarjeta en el inicio (no cuentan las del propio dueño de la tarjeta).
 *   clics      las veces que se tocó la tarjeta (tampoco el propio dueño).
 *   visitas    de esos clics, las que se midieron hasta que la persona salió del perfil.
 *   rebotes    visitas que duraron menos de SEGUNDOS_PARA_CONTAR_UN_REBOTE y no terminaron en un mensaje: entró y se fue enseguida.
 *   segundos   el tiempo que se quedaron, sumado.
 *   contactos  visitas que terminaron en un mensaje a la persona («Enviar mensaje»): lo más parecido a una consulta para contratar.
 *
 * Regla heredada de «Índices de producto»: sin datos suficientes un número dice QUÉ FALTA (nunca un cero inventado) y con menos de MINIMO_PARA_OPINAR casos avisa «pocos datos».
 */
export const SEGUNDOS_PARA_CONTAR_UN_REBOTE = 10;
/** Con menos casos que esto no se saca ninguna conclusión. */
export const MINIMO_PARA_OPINAR = 30;
/** Para comparar contra «el promedio de las promociones» hacen falta al menos estas vistas entre todas. */
export const MINIMO_PARA_LA_REFERENCIA = 100;
export const MAXIMO_DE_SEGUNDOS_POR_VISITA = 3600;

export interface ContadoresDePromocion {
  impressions: number;
  clicks: number;
  visits: number;
  bounces: number;
  visitSeconds: number;
  contacts: number;
  /** Lo que se pagó por esos días, en pesos y con IVA. */
  totalPrice?: number;
}

export const contadoresEnCero = (): ContadoresDePromocion => ({ impressions: 0, clicks: 0, visits: 0, bounces: 0, visitSeconds: 0, contacts: 0, totalPrice: 0 });

const numero = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Suma varias promociones (días de una persona, o todas las de la plataforma). Lo que viene vacío o roto cuenta cero. */
export function sumarContadores(lista: Array<Partial<ContadoresDePromocion> | null | undefined>): ContadoresDePromocion {
  const total = contadoresEnCero();
  for (const c of lista) {
    if (!c) continue;
    total.impressions += numero(c.impressions);
    total.clicks += numero(c.clicks);
    total.visits += numero(c.visits);
    total.bounces += numero(c.bounces);
    total.visitSeconds += numero(c.visitSeconds);
    total.contacts += numero(c.contacts);
    total.totalPrice = (total.totalPrice ?? 0) + numero(c.totalPrice);
  }
  return total;
}

/** ¿Una visita que duró `segundos` es un rebote? Se fue enseguida y no escribió. */
export const esRebote = (segundos: number, huboContacto: boolean): boolean => !huboContacto && segundos < SEGUNDOS_PARA_CONTAR_UN_REBOTE;

export interface Rendimiento {
  vistas: number;
  clics: number;
  visitas: number;
  rebotes: number;
  contactos: number;
  segundos: number;
  /** % de las vistas que terminaron en un clic. */
  ctr: number | null;
  /** % de las visitas medidas que se fueron enseguida. */
  tasaDeRebote: number | null;
  segundosPromedio: number | null;
  /** % de las visitas medidas que terminaron en un mensaje. */
  tasaDeContacto: number | null;
  costoPorClic: number | null;
  costoPorContacto: number | null;
  /** Menos de MINIMO_PARA_OPINAR vistas: todavía no se puede opinar. */
  pocosDatos: boolean;
  /** Para cada número que no se pudo calcular, qué falta. */
  falta: Partial<Record<'ctr' | 'tasaDeRebote' | 'segundosPromedio' | 'tasaDeContacto' | 'costoPorClic' | 'costoPorContacto', string>>;
}

const porcentaje = (parte: number, total: number): number => Math.round((parte / total) * 1000) / 10;

export function rendimientoDe(c: Partial<ContadoresDePromocion>): Rendimiento {
  const vistas = numero(c.impressions);
  const clics = numero(c.clicks);
  const visitas = numero(c.visits);
  const rebotes = numero(c.bounces);
  const contactos = numero(c.contacts);
  const segundos = numero(c.visitSeconds);
  const pagado = numero(c.totalPrice);

  const sinVisitas = clics === 0 ? 'Todavía nadie tocó la tarjeta.' : 'De los clics todavía no hay visitas medidas: se miden cuando la persona sale del perfil.';
  const falta: Rendimiento['falta'] = {};
  if (vistas === 0) falta.ctr = 'Todavía no se mostró la tarjeta.';
  if (visitas === 0) {
    falta.tasaDeRebote = sinVisitas;
    falta.segundosPromedio = sinVisitas;
    falta.tasaDeContacto = sinVisitas;
  }
  if (clics === 0 || pagado === 0) falta.costoPorClic = clics === 0 ? 'Todavía nadie tocó la tarjeta.' : 'Falta el precio pagado.';
  if (contactos === 0 || pagado === 0) falta.costoPorContacto = contactos === 0 ? 'Todavía nadie escribió desde la tarjeta.' : 'Falta el precio pagado.';

  return {
    vistas,
    clics,
    visitas,
    rebotes,
    contactos,
    segundos,
    // Los clics en la propia tarjeta suman, pero mirarla no suma vistas: sin el tope el porcentaje podría pasar de 100.
    ctr: vistas > 0 ? porcentaje(Math.min(clics, vistas), vistas) : null,
    tasaDeRebote: visitas > 0 ? porcentaje(Math.min(rebotes, visitas), visitas) : null,
    segundosPromedio: visitas > 0 ? Math.round(segundos / visitas) : null,
    tasaDeContacto: visitas > 0 ? porcentaje(Math.min(contactos, visitas), visitas) : null,
    costoPorClic: clics > 0 && pagado > 0 ? Math.round(pagado / clics) : null,
    costoPorContacto: contactos > 0 && pagado > 0 ? Math.round(pagado / contactos) : null,
    pocosDatos: vistas < MINIMO_PARA_OPINAR,
    falta,
  };
}

export interface Lectura {
  tono: 'bien' | 'atencion' | 'neutro';
  texto: string;
}

const pesos = (n: number): string => `$${n.toLocaleString('es-AR')}`;
const coma = (n: number): string => String(n).replace('.', ',');

/**
 * Qué dicen los números para QUIEN PAGÓ, en palabras simples y con qué probar. `referencia` es el rendimiento del conjunto de las demás promociones (o null si todavía no hay
 * datos suficientes para comparar). Cada frase nombra los números en que se apoya.
 */
export function leerElRendimiento(r: Rendimiento, referencia: Rendimiento | null): Lectura[] {
  if (r.vistas === 0) return [{ tono: 'neutro', texto: 'Tu tarjeta todavía no se mostró. Cuando empiece tu primer día vas a ver acá cómo te va.' }];
  if (r.pocosDatos) {
    return [{ tono: 'neutro', texto: `Son pocas vistas todavía (${r.vistas} de ${MINIMO_PARA_OPINAR}): esperá a juntar más días antes de sacar conclusiones.` }];
  }
  const salida: Lectura[] = [];
  if (r.ctr !== null) {
    if (referencia && referencia.ctr !== null && !referencia.pocosDatos && referencia.vistas >= MINIMO_PARA_LA_REFERENCIA) {
      if (r.ctr >= referencia.ctr * 1.2) salida.push({ tono: 'bien', texto: `Tu tarjeta llama la atención: se tocó en el ${coma(r.ctr)}% de las vistas, contra el ${coma(referencia.ctr)}% del promedio de las promociones.` });
      else if (r.ctr <= referencia.ctr * 0.8) salida.push({ tono: 'atencion', texto: `Se ve, pero se toca menos que el promedio (${coma(r.ctr)}% contra ${coma(referencia.ctr)}%). Probá con una foto de perfil clara, de cara y con buena luz, y con rubros concretos.` });
      else salida.push({ tono: 'neutro', texto: `Se toca como el promedio de las promociones (${coma(r.ctr)}% contra ${coma(referencia.ctr)}%).` });
    } else {
      salida.push({ tono: 'neutro', texto: `Se tocó en el ${coma(r.ctr)}% de las vistas. Todavía no hay promociones suficientes para comparar.` });
    }
  }
  if (r.visitas >= MINIMO_PARA_OPINAR && r.tasaDeRebote !== null) {
    if (r.tasaDeRebote >= 60) salida.push({ tono: 'atencion', texto: `${coma(r.tasaDeRebote)}% de quienes entran se van en menos de ${SEGUNDOS_PARA_CONTAR_UN_REBOTE} segundos. Completá tu biografía, sumá trabajos realizados y cargá tu horario disponible para que se queden.` });
    else if (r.tasaDeRebote <= 35) salida.push({ tono: 'bien', texto: `Quien entra se queda: solo ${coma(r.tasaDeRebote)}% se va enseguida y el tiempo medio es de ${r.segundosPromedio} segundos.` });
    else salida.push({ tono: 'neutro', texto: `${coma(r.tasaDeRebote)}% de quienes entran se va en menos de ${SEGUNDOS_PARA_CONTAR_UN_REBOTE} segundos; el tiempo medio es de ${r.segundosPromedio} segundos.` });
  } else if (r.clics > 0) {
    salida.push({ tono: 'neutro', texto: `Hay ${r.visitas} ${r.visitas === 1 ? 'visita medida' : 'visitas medidas'} (hacen falta ${MINIMO_PARA_OPINAR} para opinar sobre el rebote y los mensajes).` });
  }
  if (r.visitas >= MINIMO_PARA_OPINAR && r.tasaDeContacto !== null) {
    if (r.contactos === 0) salida.push({ tono: 'atencion', texto: 'Te miran, pero todavía nadie te escribió. Revisá tu biografía, tus rubros y tu horario; contestar rápido ayuda.' });
    else salida.push({ tono: 'bien', texto: `De cada 100 visitas, ${Math.round(r.tasaDeContacto)} terminaron en un mensaje.` });
  }
  if (r.costoPorClic !== null) salida.push({ tono: 'neutro', texto: `Cada clic te costó ${pesos(r.costoPorClic)} (lo que pagaste, con IVA, dividido los clics).` });
  return salida;
}

/** Lo mismo, para EL EQUIPO: qué dicen los totales de todas las promociones sobre el producto y qué se puede probar para mejorarlo. */
export function leerParaElEquipo(r: Rendimiento): Lectura[] {
  if (r.vistas === 0) return [{ tono: 'neutro', texto: 'Todavía no hay promociones mostradas en el período.' }];
  if (r.pocosDatos) return [{ tono: 'neutro', texto: `Son pocas vistas en total (${r.vistas} de ${MINIMO_PARA_OPINAR}): todavía no se puede opinar.` }];
  const salida: Lectura[] = [];
  if (r.ctr !== null) {
    if (r.ctr < 1) salida.push({ tono: 'atencion', texto: `Casi no se toca la tarjeta (${coma(r.ctr)}% de las vistas). Para probar: mostrarla más arriba o más grande, o distinguirla mejor de los trabajos que la rodean.` });
    else salida.push({ tono: r.ctr >= 3 ? 'bien' : 'neutro', texto: `La tarjeta se toca en el ${coma(r.ctr)}% de las vistas.` });
  }
  if (r.visitas >= MINIMO_PARA_OPINAR && r.tasaDeRebote !== null) {
    if (r.tasaDeRebote >= 60) salida.push({ tono: 'atencion', texto: `${coma(r.tasaDeRebote)}% de quienes entran se van enseguida: los perfiles promocionados no retienen. Para probar: pedir un perfil mínimo (biografía, rubros y un trabajo) para poder promocionarse.` });
    else salida.push({ tono: r.tasaDeRebote <= 35 ? 'bien' : 'neutro', texto: `${coma(r.tasaDeRebote)}% se va enseguida y el tiempo medio es de ${r.segundosPromedio} segundos.` });
  } else if (r.clics > 0) {
    salida.push({ tono: 'neutro', texto: `Solo ${r.visitas} ${r.visitas === 1 ? 'visita medida' : 'visitas medidas'}: faltan datos para opinar sobre el rebote y los mensajes.` });
  }
  if (r.visitas >= MINIMO_PARA_OPINAR && r.tasaDeContacto !== null) {
    if (r.contactos === 0) salida.push({ tono: 'atencion', texto: 'Ninguna visita terminó en un mensaje. Para probar: un botón «Escribir» más visible en el perfil, o mostrar el horario y los rubros más arriba.' });
    else salida.push({ tono: r.tasaDeContacto >= 5 ? 'bien' : 'neutro', texto: `${coma(r.tasaDeContacto)}% de las visitas terminó en un mensaje.` });
  }
  if (r.costoPorContacto !== null) salida.push({ tono: 'neutro', texto: `Cada mensaje desde una promoción costó ${pesos(r.costoPorContacto)} a quien pagó.` });
  return salida;
}
