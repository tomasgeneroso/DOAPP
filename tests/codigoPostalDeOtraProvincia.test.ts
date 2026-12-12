import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { ubicarCodigoPostal as ubicar } from '../shared/geo/coherenciaDeDireccion';

/**
 * Informe QA 006, QA-006-06: una dirección de Corrientes se guardó como San Juan con CP J5402DBP. El código se buscaba por sus cuatro dígitos y,
 * si no aparecía en la zona, en todo el país: el 5402 existe en San Juan. La letra del CPA fija la provincia.
 */
const buscarLugares = jest.fn<(...a: any[]) => Promise<any[]>>();
const detallesDeUbicacion = jest.fn<(...a: any[]) => Promise<any>>();
// Sin red: la búsqueda y el mapa se pasan a mano.
const ubicarCodigoPostal = (codigo: string, zona: any) => ubicar(codigo, zona, { buscar: buscarLugares as any, detalles: detallesDeUbicacion as any });
import { codigoPostalDeLaProvincia, direccionDeOtraZona, letraDeLaProvincia, mismaProvincia, motivoDeCodigoPostalDeOtraProvincia, provinciaDelCodigoPostal } from '../shared/geo/provinciaDelCodigoPostal';

const sanJuan = { lat: -31.53, lon: -68.52, ciudad: 'San Juan', provincia: 'San Juan', barrio: '', codigoPostal: 'J5402DBP' };
const corrientes = { lat: -27.47, lon: -58.83, ciudad: 'Corrientes', provincia: 'Corrientes', barrio: 'Centro', codigoPostal: 'W3400' };

describe('el código postal no cambia la provincia (QA-006-06)', () => {
  beforeEach(() => {
    buscarLugares.mockReset();
    detallesDeUbicacion.mockReset();
  });

  it('la letra del CPA dice la provincia', () => {
    expect(provinciaDelCodigoPostal('J5402DBP')).toBe('San Juan');
    expect(provinciaDelCodigoPostal('W3400')).toBe('Corrientes');
    expect(provinciaDelCodigoPostal('3400')).toBeNull();
    expect(letraDeLaProvincia('Provincia de Corrientes')).toBe('W');
    expect(letraDeLaProvincia('CABA')).toBe('C');
    expect(letraDeLaProvincia('Córdoba')).toBe('X');
    expect(codigoPostalDeLaProvincia('J5402DBP', 'Corrientes')).toBe(false);
    expect(codigoPostalDeLaProvincia('5402', 'Corrientes')).toBe(true); // sin letra no se sabe
    expect(mismaProvincia('Entre Rios', 'Entre Ríos')).toBe(true);
    // «Buenos Aires» a secas puede ser la Ciudad o la provincia.
    expect(codigoPostalDeLaProvincia('C1425', 'Buenos Aires')).toBe(true);
    expect(codigoPostalDeLaProvincia('B1636', 'Buenos Aires')).toBe(true);
    expect(codigoPostalDeLaProvincia('C1425', 'Provincia de Buenos Aires')).toBe(false);
    expect(mismaProvincia('Buenos Aires', 'Ciudad Autónoma de Buenos Aires')).toBe(true);
    expect(mismaProvincia('Córdoba', 'Ciudad Autónoma de Buenos Aires')).toBe(false);
  });

  it('con la zona en Corrientes, un código de San Juan no se ubica ni se busca', async () => {
    buscarLugares.mockResolvedValue([sanJuan]);
    expect(await ubicarCodigoPostal('J5402DBP', { ciudad: 'Corrientes', provincia: 'Corrientes' })).toBeNull();
    expect(buscarLugares).not.toHaveBeenCalled();
  });

  it('un código sin letra que solo existe en otra provincia no se toma de la búsqueda nacional', async () => {
    buscarLugares.mockResolvedValue([sanJuan]);
    detallesDeUbicacion.mockResolvedValue({ provincia: 'San Juan', ciudad: 'San Juan', barrio: '', codigoPostal: 'J5402DBP' });
    expect(await ubicarCodigoPostal('5402', { ciudad: 'Corrientes', provincia: 'Corrientes' })).toBeNull();
    // La búsqueda amplia se hace dentro de la provincia, no en todo el país.
    expect(buscarLugares.mock.calls.map((c) => c[0])).toEqual(['5402, Corrientes, Corrientes', '5402, Corrientes, Argentina']);
  });

  it('un código de la misma provincia se ubica como antes', async () => {
    buscarLugares.mockResolvedValue([sanJuan, corrientes]);
    detallesDeUbicacion.mockResolvedValue({ provincia: 'Corrientes', ciudad: 'Corrientes', barrio: 'Centro', codigoPostal: 'W3400' });
    const z = await ubicarCodigoPostal('W3400', { ciudad: 'Corrientes', provincia: 'Corrientes' });
    expect(z?.provincia).toBe('Corrientes');
    expect(z?.lat).toBe(corrientes.lat);
  });

  it('el caso del informe: «Corrientes» escrito y la calle San Martín 100 de San Juan elegida no se aplica', () => {
    expect(direccionDeOtraZona('Corrientes', { ciudad: 'San Juan', provincia: 'San Juan' })).toBe(true);
    expect(direccionDeOtraZona('Corrientes', { ciudad: 'Corrientes', provincia: 'Corrientes' })).toBe(false);
    expect(direccionDeOtraZona('Corrientes, Corrientes', { ciudad: 'Goya', provincia: 'Corrientes' })).toBe(false);
    expect(direccionDeOtraZona('', { ciudad: 'San Juan', provincia: 'San Juan' })).toBe(false);
    expect(direccionDeOtraZona('Palermo, CABA', { ciudad: 'Buenos Aires', provincia: 'Ciudad Autónoma de Buenos Aires' })).toBe(false);
  });

  it('el servidor no guarda una ubicación de Corrientes con un CP de San Juan', () => {
    expect(motivoDeCodigoPostalDeOtraProvincia('Corrientes', 'J5402DBP')).toContain('San Juan');
    expect(motivoDeCodigoPostalDeOtraProvincia('Centro, Corrientes', '3400')).toBeNull();
    expect(motivoDeCodigoPostalDeOtraProvincia('Rosario', 'J5402DBP')).toBeNull(); // sin provincia reconocible no se puede saber
  });
});
