import { describe, it, expect } from '@jest/globals';
import { revisarCampo } from '../shared/jobs/textoPublico.js';

/**
 * QA de staging (2026-12-21): el título «… 18-12-2026 …» se frenaba con «Parece que hay un teléfono en el título ("18-12-2026")». Una fecha
 * escrita con guiones, barras o puntos tiene 8 dígitos y caía en la regla de los teléfonos. Una fecha no es un dato de contacto: pasa.
 * Los teléfonos siguen frenándose igual, también los que se parecen a una fecha pero no lo son.
 */
const telefonos = (t: string) => revisarCampo(t, 'title').filter((h) => h.tipo === 'telefono').map((h) => h.texto);

describe('una fecha no es un teléfono', () => {
  it.each(['Pintura del living 18-12-2026', 'Arreglo el 18/12/2026', 'Mudanza 05.01.2027', 'Desde 2026-12-18 hasta 2026-12-20', 'del 1/2/2027 al 3/2/2027'])(
    '«%s» pasa',
    (t) => {
      expect(telefonos(t)).toEqual([]);
    },
  );

  it.each([
    ['Llamame al 11-2345-6789', '11-2345-6789'],
    ['Whatsapp 1123456789', '1123456789'],
    ['Tel 4567-8901', '4567-8901'],
    ['Número 15 4444 5555', '15 4444 5555'],
    // Con la forma de una fecha pero imposible como fecha (mes 45): es un número.
    ['Contacto 12-45-6789', '12-45-6789'],
  ])('«%s» sigue frenándose', (t, frag) => {
    expect(telefonos(t)).toEqual([frag]);
  });
});
