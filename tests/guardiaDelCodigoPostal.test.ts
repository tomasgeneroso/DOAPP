import { describe, it, expect } from '@jest/globals';
import { crearGuardiaDelCodigoPostal } from '../shared/geo/guardiaDelCodigoPostal';

/**
 * H05-race (informe QA del 14/12/2026): elegir Corrientes y escribir el código postal antes de que el mapa respondiera dejaba el código de la zona
 * (3400) en lugar del escrito (J5402DBP), sin aviso. Se simula la secuencia de la pantalla: consulta al mapa → la persona escribe → llega la respuesta.
 */
describe('guardia del código postal', () => {
  /** Lo que hace la pantalla: elige el lugar, consulta el mapa y, cuando responde, completa el código si la guardia lo permite. */
  function pantalla() {
    const guardia = crearGuardiaDelCodigoPostal();
    let codigoPostal = '';
    return {
      escribir(v: string) { guardia.marcarEscrito(); codigoPostal = v; },
      consultarAlMapa() {
        const marca = guardia.marca();
        return { responde(codigoDelMapa: string) { if (guardia.puedeCompletar(marca)) codigoPostal = codigoDelMapa; } };
      },
      get codigoPostal() { return codigoPostal; },
    };
  }

  it('la respuesta que llega DESPUÉS de que la persona escribió no pisa lo escrito', () => {
    const p = pantalla();
    const consulta = p.consultarAlMapa(); // eligió «Corrientes»
    p.escribir('J5402DBP'); // escribe antes de que responda el mapa
    consulta.responde('3400');
    expect(p.codigoPostal).toBe('J5402DBP');
  });

  it('sin nada escrito en el medio, el mapa completa el código postal como siempre', () => {
    const p = pantalla();
    const consulta = p.consultarAlMapa();
    consulta.responde('W3400AID');
    expect(p.codigoPostal).toBe('W3400AID');
  });

  it('lo escrito ANTES de elegir el lugar sí lo completa el mapa (la elección es posterior a lo escrito)', () => {
    const p = pantalla();
    p.escribir('J5402DBP');
    const consulta = p.consultarAlMapa();
    consulta.responde('3400');
    expect(p.codigoPostal).toBe('3400');
  });

  it('una consulta nueva hecha después de escribir vuelve a poder completar', () => {
    const p = pantalla();
    const vieja = p.consultarAlMapa();
    p.escribir('J5402DBP');
    vieja.responde('3400');
    const nueva = p.consultarAlMapa();
    nueva.responde('W3400AID');
    expect(p.codigoPostal).toBe('W3400AID');
  });
});
