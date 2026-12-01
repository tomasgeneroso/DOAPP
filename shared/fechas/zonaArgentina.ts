/**
 * DOAPP funciona en la hora de Argentina, corra donde corra y la mire quien la mire (pedido del dueño, 2026-12-01: «sincronizar todo con hora
 * argentina siempre; puedo programar desde cualquier lado, pero la app va a funcionar en Argentina»).
 *
 * Cómo se cumple:
 *  - Servidor: `server/config/horaArgentina.ts` fija la zona del proceso al arrancar y la sesión de la base usa la misma.
 *  - Web y app: el aparato no deja cambiar su zona. Lo que se MUESTRA pasa por `mostrarSiempreEnHoraArgentina()` y lo que se ESCRIBE en un
 *    formulario o un calendario pasa por las funciones de acá.
 *  - «Qué día es» se pregunta con `diaArgentino`, nunca recortando `toISOString()` (a las 21:00 ya dice mañana).
 *
 * Argentina no cambia la hora: siempre son tres horas menos que la universal.
 */
export const ZONA_ARGENTINA = 'America/Argentina/Buenos_Aires';
const TRES_HORAS = 3 * 3_600_000;
const SOLO_EL_DIA = /^\d{4}-\d{2}-\d{2}$/;

type Instante = Date | string | number;

const corrida = (instante: Instante): Date => new Date(new Date(instante).getTime() - TRES_HORAS);

/** «2026-11-30»: el día del calendario argentino de un instante. */
export const diaArgentino = (instante: Instante = new Date()): string => corrida(instante).toISOString().slice(0, 10);

/** «2026-11»: el mes argentino de un instante. */
export const mesArgentino = (instante: Instante = new Date()): string => diaArgentino(instante).slice(0, 7);

/** «14:05»: la hora de reloj argentina de un instante. */
export const horaArgentina = (instante: Instante): string => corrida(instante).toISOString().slice(11, 16);

/** Las 00:00 argentinas del día de ese instante. */
export const inicioDelDiaArgentino = (instante: Instante = new Date()): Date => new Date(`${diaArgentino(instante)}T00:00:00-03:00`);

/**
 * Una fecha que llega de afuera (un filtro, un campo de formulario). «2026-11-30» es ese día EN ARGENTINA: su comienzo, o su final si es el
 * «hasta» de un rango. (`new Date('2026-11-30')` es la medianoche universal: en Argentina, el 29 a las 21:00.) Lo que ya trae hora se respeta;
 * lo que trae hora sin zona se lee como hora argentina. Devuelve `null` si no se entiende.
 */
export function fechaDeEntrada(valor: unknown, borde: 'comienzo' | 'final' | 'mediodia' = 'comienzo'): Date | null {
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor;
  if (typeof valor === 'number') return Number.isNaN(new Date(valor).getTime()) ? null : new Date(valor);
  if (typeof valor !== 'string' || !valor.trim()) return null;
  const texto = valor.trim();
  const completo = SOLO_EL_DIA.test(texto)
    ? `${texto}T${borde === 'final' ? '23:59:59.999' : borde === 'mediodia' ? '12:00:00' : '00:00:00'}-03:00`
    : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(texto)
      ? `${texto}-03:00`
      : texto;
  const fecha = new Date(completo);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

/**
 * Lo mismo para reemplazar un `new Date(loQueLlegoEnElPedido)`: si no se entiende devuelve una fecha inválida, como hacía `new Date`, y los
 * controles que ya había siguen valiendo. En el servidor, una fecha que llega de afuera se lee SIEMPRE con esto (`tests/horaArgentina.test.ts`).
 */
export const fechaDelPedido = (valor: unknown, borde: 'comienzo' | 'final' | 'mediodia' = 'comienzo'): Date => fechaDeEntrada(valor, borde) ?? new Date(NaN);

/** Un día sin hora («2026-11-30») para mostrarlo: se ubica al mediodía argentino, así ningún reloj lo corre de día. */
export const diaParaMostrar = (dia: string): Date => fechaDeEntrada(dia.slice(0, 10), 'mediodia') ?? new Date(NaN);

/**
 * Para los calendarios: cuentan con el reloj del aparato. Devuelve una fecha cuyo reloj LOCAL marca lo mismo que el reloj de Argentina en ese
 * instante. La vuelta es `instanteDelReloj`. En un aparato con hora argentina no cambia nada.
 */
export function relojArgentino(instante: Instante): Date {
  const a = corrida(instante);
  return new Date(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate(), a.getUTCHours(), a.getUTCMinutes(), a.getUTCSeconds(), a.getUTCMilliseconds());
}

/** Lo elegido en un calendario (reloj del aparato) leído como hora argentina: el instante exacto. */
export function instanteDelReloj(elegido: Date): Date {
  return new Date(Date.UTC(elegido.getFullYear(), elegido.getMonth(), elegido.getDate(), elegido.getHours(), elegido.getMinutes(), elegido.getSeconds(), elegido.getMilliseconds()) + TRES_HORAS);
}

/**
 * El texto de una fecha que YA está en el reloj del calendario (un casillero, el mes que se mira, lo que devuelve `relojArgentino`): se escribe
 * con ese mismo reloj. Pasarla por `toLocale…` a secas la convertiría dos veces.
 */
export const textoDelCalendario = (d: Date, opciones: Intl.DateTimeFormatOptions = {}, idioma = 'es-AR'): string => d.toLocaleString(idioma, { ...opciones, timeZone: undefined });

const MARCA = '__mostrarEnHoraArgentina';
const METODOS = ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'] as const;

/**
 * Para la web y la app, una sola vez al arrancar: toda fecha mostrada con `toLocale…` sale en hora argentina aunque el aparato esté en otro país.
 * Quien pida otra zona la recibe (`timeZone` en las opciones; `timeZone: undefined` = la del aparato, para dibujar un calendario).
 * No toca los números ni cambia nada en un aparato con hora argentina.
 */
export function mostrarSiempreEnHoraArgentina(prototipo: any = Date.prototype): void {
  for (const metodo of METODOS) {
    const original = prototipo[metodo];
    if (typeof original !== 'function' || original[MARCA]) continue;
    const enArgentina = function (this: Date, idioma?: any, opciones?: any): string {
      return original.call(this, idioma, { timeZone: ZONA_ARGENTINA, ...(opciones || {}) });
    };
    (enArgentina as any)[MARCA] = true;
    Object.defineProperty(prototipo, metodo, { value: enArgentina, configurable: true, writable: true });
  }
}
