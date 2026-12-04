/**
 * Cómo empieza y cómo termina un contrato (regla del dueño, 2026-12-04). UNA sola fuente para el servidor, la web y la app.
 *
 *  - El EMPAREJAMIENTO (el código que se escriben las dos partes al encontrarse) es OPCIONAL. Se aconseja a quien contrata y se le cuenta a quien trabaja ANTES de aceptar,
 *    porque deja constancia de que las dos partes estaban en el lugar y mejora la seguridad.
 *  - Sin emparejar, el trabajo se DA POR INICIADO `INICIO_AUTOMATICO_MINUTOS` minutos después de la hora de inicio, salvo que surja alguna objeción dentro del sistema
 *    (un pedido de cambio o de cancelación abierto, un reclamo, un trabajo que ya no está activo, la plata sin asegurar).
 *  - El contrato TERMINA al llegar la fecha de fin, aunque no se hayan emparejado (pasa a «esperando confirmación»).
 *  - Un contrato creado DESPUÉS de su hora de inicio empieza al crearse (regla del 2026-11-27).
 *
 * El servidor lo aplica en `services/cicloDelContrato.ts`; las pantallas muestran estos textos donde alguien elige o se postula (`AVISO_DE_FOTOS_AL_CONTRATAR` va al lado).
 */
import { POLITICAS } from '../constants/policies.js';

export const MINUTOS_DE_ESPERA_PARA_EMPEZAR: number = POLITICAS.INICIO_AUTOMATICO_MINUTOS;

type Momento = Date | string | number;
const aFecha = (valor: Momento): Date => (valor instanceof Date ? valor : new Date(valor));

/**
 * El momento a partir del cual un contrato que nadie empezó se da por iniciado: la hora de inicio más la espera. Si se creó DESPUÉS de su hora de inicio, ese momento
 * ya pasó: empieza cuando se creó.
 */
export function momentoEnQueEmpiezaSolo(inicio: Momento, creado?: Momento | null): Date {
  const hora = aFecha(inicio);
  if (creado !== undefined && creado !== null) {
    const alCrearse = aFecha(creado);
    if (alCrearse.getTime() > hora.getTime()) return alCrearse;
  }
  return new Date(hora.getTime() + MINUTOS_DE_ESPERA_PARA_EMPEZAR * 60_000);
}

/** ¿Ya llegó el momento de darlo por iniciado? (No mira nada más: la plata y las objeciones las revisa el servidor.) */
export function yaSeDaPorIniciado(inicio: Momento, creado: Momento | null | undefined, ahora: Momento = new Date()): boolean {
  return aFecha(ahora).getTime() >= momentoEnQueEmpiezaSolo(inicio, creado).getTime();
}

const MINUTOS = `${MINUTOS_DE_ESPERA_PARA_EMPEZAR} minutos`;
const EXCEPCIONES = 'salvo que surja algún pedido de cambio, de cancelación o un reclamo';

/** Para quien contrata: se lo dice la pantalla donde elige a la persona, ANTES de crear el contrato. */
export const AVISO_DEL_INICIO_PARA_QUIEN_CONTRATA =
  'Te recomendamos usar el emparejamiento: cuando se encuentren, las dos partes se escriben un código y queda constancia de que estaban en el lugar, lo que mejora la seguridad. ' +
  `Es opcional: si no lo usan, el trabajo se da por iniciado ${MINUTOS} después de la hora de inicio y se da por terminado al llegar la fecha de fin, ${EXCEPCIONES}. ` +
  'Para mover la fecha se pide el cambio desde el contrato y la otra parte lo tiene que aceptar.';

/** Para quien trabaja: se lo dice la pantalla donde se postula (o acepta el contrato), ANTES de aceptar. */
export const AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA =
  'Cómo empieza y termina el trabajo: el emparejamiento (un código que se escriben las dos partes al encontrarse, para dejar constancia de que estaban en el lugar) es opcional, pero lo recomendamos porque mejora la seguridad. ' +
  `Si no se empareja, el trabajo se da por iniciado ${MINUTOS} después de la hora de inicio y se da por terminado al llegar la fecha de fin, ${EXCEPCIONES}. ` +
  'La fecha solo se mueve si aceptás el pedido de cambio.';

/** Lo que dice la sección del código, en el contrato (antes decía que las dos partes tenían que confirmarlo para empezar: ya no es una puerta). */
export const DESCRIPCION_DEL_EMPAREJAMIENTO =
  `Es opcional y recomendado: deja constancia de que las dos partes estaban en el lugar. Si no lo usan, el trabajo se da por iniciado ${MINUTOS} después de la hora de inicio.`;
