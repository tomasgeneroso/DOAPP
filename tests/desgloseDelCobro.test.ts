import { describe, it, expect } from '@jest/globals';
import { armarDesgloseDelCobro, pesosDelDesglose, TEXTO_SIN_DESCUENTOS } from '../shared/pagos/desgloseDelCobro';

/**
 * Hallazgo 21 del informe UX (2026-12-05), pedido del dueño el 2026-12-10: la ficha decía $15.000 y el historial «Pagado por DOAPP a tu cuenta $10.377» sin explicar la
 * diferencia, y un pago parcial se leía como el total. El desglose junta las tres cifras (parte, lo que corresponde, lo registrado) y dice la diferencia con números.
 */
describe('desglose del cobro de quien trabaja', () => {
  it('el caso del informe: $15.000 de parte y $10.377 registrados → faltan $4.623 y NO es el total', () => {
    const d = armarDesgloseDelCobro({ parte: 15000, devueltoAQuienContrato: 0, correspondeCobrar: 15000, registrado: 10377, situacion: 'pagado_a_tu_cuenta' });
    expect(d.renglones.map((r) => [r.clave, r.monto])).toEqual([
      ['parte', 15000],
      ['corresponde', 15000],
      ['registrado', 10377],
    ]);
    expect(d.diferencia).toBe(-4623);
    expect(d.aviso).toContain('faltan $4.623');
    expect(d.aviso).toContain('pago parcial, no el total');
    expect(d.aviso).toContain('soporte');
  });

  it('cuando coincide no hay aviso, y el rótulo dice cómo está el cobro', () => {
    const casos = [
      ['pendiente', 'Anotado, pendiente de pago'],
      ['pagado_a_tu_cuenta', 'Pagado por DOAPP a tu cuenta'],
      ['en_tu_saldo', 'Acreditado en tu saldo'],
    ] as const;
    for (const [situacion, rotulo] of casos) {
      const d = armarDesgloseDelCobro({ parte: 7500, devueltoAQuienContrato: 0, correspondeCobrar: 7500, registrado: 7500, situacion });
      expect(d.aviso).toBeNull();
      expect(d.diferencia).toBe(0);
      expect(d.renglones.find((r) => r.clave === 'registrado')?.rotulo).toBe(rotulo);
    }
  });

  it('un reclamo parcial baja el cobro y se ve como una línea con signo menos; con eso, lo registrado coincide', () => {
    const d = armarDesgloseDelCobro({ parte: 15000, devueltoAQuienContrato: 4623, correspondeCobrar: 10377, registrado: 10377, situacion: 'pagado_a_tu_cuenta' });
    expect(d.renglones.map((r) => [r.clave, r.monto])).toEqual([
      ['parte', 15000],
      ['devuelto', -4623],
      ['corresponde', 10377],
      ['registrado', 10377],
    ]);
    expect(d.aviso).toBeNull();
  });

  it('sin movimiento todavía: solo parte y lo que corresponde (no se inventa un registrado)', () => {
    const d = armarDesgloseDelCobro({ parte: 5000, devueltoAQuienContrato: 0, correspondeCobrar: 5000, registrado: null, situacion: 'sin_registro' });
    expect(d.renglones.map((r) => r.clave)).toEqual(['parte', 'corresponde']);
    expect(d.aviso).toBeNull();
  });

  it('lo registrado de MÁS también se avisa (con la diferencia)', () => {
    const d = armarDesgloseDelCobro({ parte: 5000, devueltoAQuienContrato: 0, correspondeCobrar: 5000, registrado: 5200, situacion: 'en_tu_saldo' });
    expect(d.diferencia).toBe(200);
    expect(d.aviso).toContain('más de lo que te corresponde');
    expect(d.aviso).toContain('$200');
  });

  it('un centavo de redondeo no es una diferencia', () => {
    const d = armarDesgloseDelCobro({ parte: 100.005, devueltoAQuienContrato: 0, correspondeCobrar: 100.01, registrado: 100.01, situacion: 'en_tu_saldo' });
    expect(d.aviso).toBeNull();
  });

  it('dice siempre que no se descuenta comisión, IVA ni medio de pago, y los importes salen en pesos argentinos', () => {
    const d = armarDesgloseDelCobro({ parte: 1, devueltoAQuienContrato: 0, correspondeCobrar: 1, registrado: null, situacion: 'sin_registro' });
    expect(d.sinDescuentos).toBe(TEXTO_SIN_DESCUENTOS);
    expect(TEXTO_SIN_DESCUENTOS).toMatch(/comisión, IVA ni costo del medio de pago/);
    expect(pesosDelDesglose(10377)).toBe('$10.377');
    expect(pesosDelDesglose(10377.5)).toBe('$10.377,50');
  });
});
