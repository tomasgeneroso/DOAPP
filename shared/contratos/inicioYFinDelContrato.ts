/**
 * Cómo empieza y cómo termina un contrato (reglas del dueño, 2026-12-04 y 2026-12-05). UNA sola fuente para el servidor, la web y la app.
 *
 *  - SIN emparejamiento: el trabajo se DA POR INICIADO `INICIO_AUTOMATICO_MINUTOS` (10) minutos después de la hora de inicio, salvo que surja alguna objeción dentro del sistema
 *    (un pedido de cambio o de cancelación abierto, un reclamo, un trabajo que ya no está activo, la plata sin asegurar).
 *  - CON emparejamiento (el código que se escriben las dos partes al encontrarse): empieza en el momento en que se emparejan, dentro de la hora de inicio y esos 10 minutos.
 *    Es OPCIONAL y es por seguridad (y para que las personas usen la herramienta): se aconseja a quien contrata y se le cuenta a quien trabaja ANTES de aceptar.
 *  - EMPEZAR ANTES: si la persona llega antes, las DOS partes pueden tocar «Empezar el trabajo antes» desde `EMPEZAR_ANTES_MINUTOS` minutos antes de la hora de inicio. No cambia
 *    nada más: el trabajo termina a la misma hora pactada.
 *  - TERMINAR: al llegar la fecha de fin (con o sin emparejamiento), o antes si las DOS partes tocan «Finalizar antes».
 *  - NO SE PUEDE contratar con la hora de inicio ya pasada: el contrato se crea desde la hora actual en adelante (el trabajo se reprograma primero).
 *
 * El servidor lo aplica en `services/cicloDelContrato.ts` y `services/contratacion.ts`; las pantallas muestran estos textos donde alguien elige o se postula
 * (`AVISO_DE_FOTOS_AL_CONTRATAR` va al lado).
 */
import { POLITICAS } from '../constants/policies.js';

export const MINUTOS_DE_ESPERA_PARA_EMPEZAR: number = POLITICAS.INICIO_AUTOMATICO_MINUTOS;
export const MINUTOS_PARA_EMPEZAR_ANTES: number = POLITICAS.EMPEZAR_ANTES_MINUTOS;

type Momento = Date | string | number;
const aFecha = (valor: Momento): Date => (valor instanceof Date ? valor : new Date(valor));

/** El momento a partir del cual un contrato que nadie empezó se da por iniciado: la hora de inicio más la espera. */
export function momentoEnQueEmpiezaSolo(inicio: Momento): Date {
  return new Date(aFecha(inicio).getTime() + MINUTOS_DE_ESPERA_PARA_EMPEZAR * 60_000);
}

/** ¿Ya llegó el momento de darlo por iniciado? (No mira nada más: la plata y las objeciones las revisa el servidor.) */
export function yaSeDaPorIniciado(inicio: Momento, ahora: Momento = new Date()): boolean {
  return aFecha(ahora).getTime() >= momentoEnQueEmpiezaSolo(inicio).getTime();
}

/** Desde cuándo se puede empezar antes (emparejarse o tocar «Empezar el trabajo antes»): `EMPEZAR_ANTES_MINUTOS` antes de la hora de inicio. */
export function momentoDesdeElQueSePuedeEmpezarAntes(inicio: Momento): Date {
  return new Date(aFecha(inicio).getTime() - MINUTOS_PARA_EMPEZAR_ANTES * 60_000);
}

export function sePuedeEmpezarAntes(inicio: Momento, ahora: Momento = new Date()): boolean {
  return aFecha(ahora).getTime() >= momentoDesdeElQueSePuedeEmpezarAntes(inicio).getTime();
}

/**
 * ¿Terminar ahora es terminar ANTES de la hora de fin? Entonces el botón se llama «Finalizar antes» y se explica que las dos partes tienen que confirmar.
 * Sin hora de fin (fin flexible sin fecha) no hay «antes»: se pasa `null`.
 */
export function terminaAntesDeLaHora(fin: Momento | null | undefined, ahora: Momento = new Date()): boolean {
  if (fin === null || fin === undefined || fin === '') return false;
  return aFecha(ahora).getTime() < aFecha(fin).getTime();
}

/** El nombre del botón de terminar según sea antes o a la hora (la persona que trabaja y quien contrata ven textos distintos, las dos partes confirman). */
export function textoDeTerminar(soyQuienTrabaja: boolean, antes: boolean): string {
  if (antes) return soyQuienTrabaja ? 'Finalizar antes: completé el trabajo' : 'Finalizar antes: el trabajo está terminado';
  return soyQuienTrabaja ? 'Completé el trabajo' : 'El trabajo está terminado: confirmar';
}

/**
 * La confirmación del fin del trabajo, dicha según quién la toca y qué pasa con la plata (informe UX 2026-12-05, hallazgo 13).
 * Antes la misma ficha mostraba «Confirmar y liberar el pago» a las dos partes y además «Confirmar mi trabajo» o «Confirmar trabajo hecho»:
 * no se sabía quién confirmaba qué ni cuándo se movía el dinero. El pago se libera recién con las DOS confirmaciones.
 */
export function confirmacionDelFin(p: { soyQuienTrabaja: boolean; laOtraParteConfirmo: boolean }): { boton: string; efecto: string; titulo: string } {
  if (p.soyQuienTrabaja) {
    return {
      boton: 'Completé el trabajo',
      titulo: 'Confirmar que completaste el trabajo',
      efecto: p.laOtraParteConfirmo
        ? 'Quien contrató ya confirmó: con tu confirmación el contrato se completa y se libera el pago.'
        : 'El pago sigue en custodia: se libera cuando quien contrató también confirme.',
    };
  }
  return p.laOtraParteConfirmo
    ? {
        boton: 'Confirmar y liberar el pago',
        titulo: 'Confirmar el trabajo y liberar el pago',
        efecto: 'El trabajador ya confirmó: con tu confirmación el contrato se completa y el pago se libera al trabajador.',
      }
    : {
        boton: 'El trabajo está terminado: confirmar',
        titulo: 'Confirmar que el trabajo está terminado',
        efecto: 'Falta que confirme el trabajador: el pago sigue en custodia hasta entonces.',
      };
}

/** ¿La hora de inicio ya pasó? Entonces ya no se puede contratar: se reprograma el trabajo y se vuelve a elegir. */
export function laHoraDeInicioYaPaso(inicio: Momento | null | undefined, ahora: Momento = new Date()): boolean {
  if (inicio === null || inicio === undefined || inicio === '') return false;
  return aFecha(inicio).getTime() <= aFecha(ahora).getTime();
}

export const MOTIVO_DE_HORA_DE_INICIO_PASADA =
  'La hora de inicio de este trabajo ya pasó, y un contrato se crea desde la hora actual en adelante. Reprogramá el trabajo con una fecha de inicio futura y elegí de nuevo.';

/** Lo que se le dice a quien quiere postularse (o cotizar) cuando la hora de inicio ya pasó. */
export const MOTIVO_DE_POSTULACION_FUERA_DE_HORA =
  'La hora de inicio de este trabajo ya pasó: no recibe postulaciones nuevas. Si quien lo publicó lo reprograma, vas a poder postularte otra vez.';

const MINUTOS = `${MINUTOS_DE_ESPERA_PARA_EMPEZAR} minutos`;
const ANTES = `${MINUTOS_PARA_EMPEZAR_ANTES} minutos`;
const EXCEPCIONES = 'salvo que surja algún pedido de cambio, de cancelación o un reclamo';

/** Para quien contrata: se lo dice la pantalla donde elige a la persona, ANTES de crear el contrato. */
export const AVISO_DEL_INICIO_PARA_QUIEN_CONTRATA =
  'Te recomendamos usar el emparejamiento: cuando se encuentren, las dos partes se escriben un código, el trabajo empieza en ese momento y queda constancia de que estaban en el lugar, lo que mejora la seguridad. ' +
  `Es opcional: si no lo usan, el trabajo se da por iniciado ${MINUTOS} después de la hora de inicio, ${EXCEPCIONES}. ` +
  `Si quien trabaja llega antes (desde ${ANTES} antes), las dos partes pueden tocar «Empezar el trabajo antes». ` +
  'El trabajo termina a la hora de fin pactada, aunque no se hayan emparejado, o antes si las dos partes tocan «Finalizar antes». ' +
  'Para mover la fecha se pide el cambio desde el contrato y la otra parte lo tiene que aceptar.';

/** Para quien trabaja: se lo dice la pantalla donde se postula (o acepta el contrato), ANTES de aceptar. */
export const AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA =
  'Cómo empieza y termina el trabajo: el emparejamiento (un código que se escriben las dos partes al encontrarse, para dejar constancia de que estaban en el lugar) es opcional, pero lo recomendamos porque mejora la seguridad. ' +
  `Si no se empareja, el trabajo se da por iniciado ${MINUTOS} después de la hora de inicio, ${EXCEPCIONES}. ` +
  `Si llegás antes (desde ${ANTES} antes), las dos partes pueden tocar «Empezar el trabajo antes». ` +
  'El trabajo termina a la hora de fin pactada, aunque no se hayan emparejado, o antes si las dos partes tocan «Finalizar antes». ' +
  'La fecha solo se mueve si aceptás el pedido de cambio.';

/** Lo que dice la sección del código, en el contrato (antes decía que las dos partes tenían que confirmarlo para empezar: ya no es una puerta). */
export const DESCRIPCION_DEL_EMPAREJAMIENTO =
  `Es opcional y recomendado: el trabajo empieza cuando las dos partes lo confirman (desde ${ANTES} antes de la hora de inicio) y queda constancia de que estaban en el lugar. ` +
  `Si no lo usan, el trabajo se da por iniciado ${MINUTOS} después de la hora de inicio.`;

/** Lo que se ve al lado del botón «Empezar el trabajo antes» (la llegada anticipada). */
export const AVISO_DE_EMPEZAR_ANTES =
  `Si ya están los dos en el lugar, pueden empezar antes de la hora pactada: tienen que tocar el botón las dos partes. No cambia nada más: el trabajo termina a la misma hora acordada. Se puede desde ${ANTES} antes de la hora de inicio.`;

/** Lo que se ve al lado del botón «Finalizar antes». */
export const AVISO_DE_FINALIZAR_ANTES =
  'Si terminaron antes de la hora de fin, pueden finalizar antes: las dos partes tienen que confirmar. Hasta que confirmen las dos, el trabajo sigue en curso y termina a la hora de fin pactada.';
