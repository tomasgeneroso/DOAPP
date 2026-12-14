/**
 * H05-race (informe QA del 14/12/2026): al elegir la localidad, la pantalla pide al mapa el código postal de esa zona. Si mientras tanto la persona
 * ESCRIBE su código postal, la respuesta que llega después lo reemplazaba en silencio (escribió J5402DBP y quedó 3400). El contador de turnos de la
 * pantalla no se enteraba de lo que se escribía a mano: el que sí se enteraba era el del hook de coherencia, que es otro.
 *
 * Regla: una consulta al mapa solo completa el código postal si nadie lo escribió a mano desde que se hizo la consulta. Lo demás que trae (barrio,
 * punto del mapa) se sigue completando igual.
 */
export interface GuardiaDelCodigoPostal {
  /** La persona escribió en el campo del código postal. */
  marcarEscrito(): void;
  /** Se toma al hacer la consulta al mapa. */
  marca(): number;
  /** Al llegar la respuesta: ¿se puede completar el código postal con lo que trajo? */
  puedeCompletar(marca: number): boolean;
}

export function crearGuardiaDelCodigoPostal(): GuardiaDelCodigoPostal {
  let escrito = 0;
  return {
    marcarEscrito: () => { escrito += 1; },
    marca: () => escrito,
    puedeCompletar: (marca: number) => marca === escrito,
  };
}
