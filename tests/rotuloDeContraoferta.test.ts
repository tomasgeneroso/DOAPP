import { describe, it, expect } from '@jest/globals';
import { pesosArgentinos, rotuloDelPrecioPropuesto } from '../shared/pagos/pesos';

/** Informe QA 006, QA-006-10: al cliente que RECIBE una contraoferta se le mostraba «Tu Contraoferta», y los montos sin formato argentino. */
describe('rótulo de la contraoferta y formato de pesos (QA-006-10)', () => {
  it('quien publicó la recibe; solo quien la mandó la ve como suya', () => {
    expect(rotuloDelPrecioPropuesto({ esContraoferta: true, laMandeYo: false })).toBe('Contraoferta recibida');
    expect(rotuloDelPrecioPropuesto({ esContraoferta: true, laMandeYo: true })).toBe('Tu contraoferta');
    expect(rotuloDelPrecioPropuesto({ esContraoferta: false, laMandeYo: false })).toBe('Precio propuesto');
  });

  it('formato argentino único: $15.000,00', () => {
    expect(pesosArgentinos(15000)).toBe('$15.000,00');
    expect(pesosArgentinos('15841.48')).toBe('$15.841,48');
    expect(pesosArgentinos(0.005)).toBe('$0,01');
    expect(pesosArgentinos(null)).toBe('$0,00');
  });
});
