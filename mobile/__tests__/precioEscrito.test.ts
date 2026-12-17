import { readFileSync } from 'fs';
import { join } from 'path';
import { digitosDelPrecio, precioConMiles } from '../utils/precioEscrito';

/**
 * El precio al crear un trabajo en la app. Antes «15.000» llegaba como 15 (el punto se leía como decimal) y no se veía el punto de miles.
 */
describe('precio escrito al crear un trabajo', () => {
  it('se queda solo con los dígitos, como se escribe en Argentina', () => {
    expect(digitosDelPrecio('15.000')).toBe('15000');
    expect(digitosDelPrecio('2.500.000')).toBe('2500000');
    expect(digitosDelPrecio('$ 30.000')).toBe('30000');
    expect(digitosDelPrecio('Dato 1D2')).toBe('12');
  });

  it('saca los ceros de adelante y corta a 12 cifras', () => {
    expect(digitosDelPrecio('0005000')).toBe('5000');
    expect(digitosDelPrecio('0')).toBe('0');
    expect(digitosDelPrecio('1234567890123456')).toBe('123456789012');
    expect(digitosDelPrecio('')).toBe('');
  });

  it('muestra los miles con punto', () => {
    expect(precioConMiles('150000')).toBe('150.000');
    expect(precioConMiles('2500000')).toBe('2.500.000');
    expect(precioConMiles('999')).toBe('999');
  });

  it('lo que se escribe, se muestra y se manda coincide: «15.000» va como 15000', () => {
    const guardado = digitosDelPrecio('15.000');
    expect(precioConMiles(guardado)).toBe('15.000');
    expect(parseFloat(guardado)).toBe(15000);
  });

  it('la pantalla de crear usa estas dos funciones', () => {
    const s = readFileSync(join(__dirname, '../app/create-job.tsx'), 'utf8');
    expect(s).toContain('value={price ? precioConMiles(price) : \'\'}');
    expect(s).toContain('onChangeText={(v) => setPrice(digitosDelPrecio(v))}');
  });
});
