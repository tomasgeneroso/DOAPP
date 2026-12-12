import { describe, it, expect } from '@jest/globals';
import { avisoDeCancelacion, reglaDelAviso } from '../shared/jobs/avisoDeCancelacion';
import { liquidarCancelacion } from '../shared/pricing/processingCost';
import { POLITICAS } from '../shared/constants/policies';

/** Informe QA 006, QA-006-03: L2755, 0 de 2 elegidos y menos de 24 h, decía «ya hay un trabajador seleccionado». */
const H = POLITICAS.CANCELACION_CLIENTE_HORAS_ANTES;
const base = { lugares: 2, hayPlataRetenida: true };

describe('aviso de cancelación de la ficha (QA-006-03)', () => {
  it('0 elegidos dentro del umbral: no dice que hay un trabajador ni promete la mitad para nadie', () => {
    const t = avisoDeCancelacion({ ...base, elegidos: 0, horasHastaInicio: 5 })!;
    expect(t).toContain('0 de 2');
    expect(t).not.toMatch(/ya hay (un|\d+) trabajador/);
    expect(t).not.toMatch(/se le paga a él|mitad del precio/);
  });

  it('1 elegido dentro del umbral: la mitad para él; N elegidos: se reparte entre ellos', () => {
    expect(avisoDeCancelacion({ ...base, elegidos: 1, horasHastaInicio: 5 })).toContain('ya hay un trabajador seleccionado');
    const n = avisoDeCancelacion({ ...base, elegidos: 2, horasHastaInicio: 5 })!;
    expect(n).toContain('ya hay 2 trabajadores seleccionados');
    expect(n).toContain('se reparte entre ellos');
  });

  it('sin plata retenida (a cotizar, sin pagar): no promete devolución ni reparto', () => {
    for (const elegidos of [0, 1, 3]) {
      const t = avisoDeCancelacion({ ...base, elegidos, horasHastaInicio: 5, hayPlataRetenida: false })!;
      expect(t).toContain('no hay dinero que devolver ni que repartir');
      expect(t).not.toMatch(/mitad|a tu favor/);
    }
  });

  it('el umbral: justo en 24 h es tardía (como el servidor, <=); un segundo antes de entrar, no', () => {
    expect(reglaDelAviso({ ...base, elegidos: 1, horasHastaInicio: H })).toBe('tardia_con_trabajador');
    expect(reglaDelAviso({ ...base, elegidos: 1, horasHastaInicio: H + 1 / 3600 })).toBe('con_tiempo');
    expect(avisoDeCancelacion({ ...base, elegidos: 1, horasHastaInicio: H + 1 / 3600 })).toBeNull();
    expect(avisoDeCancelacion({ ...base, elegidos: 0, horasHastaInicio: H + 1 / 3600 })).toBeNull();
  });

  it('coincide con la liquidación: la regla del aviso es la misma que la de liquidarCancelacion', () => {
    for (const elegidos of [0, 1, 3]) {
      for (const horas of [2, H, H + 1, 72]) {
        const tardia = horas <= H;
        const liq = liquidarCancelacion({ precio: 15000, comision: 1500, iva: 315, aprobada: true, hayTrabajador: elegidos > 0, tardia });
        const aviso = reglaDelAviso({ ...base, elegidos, horasHastaInicio: horas });
        expect(aviso).toBe(liq.regla);
        // Lo que el aviso promete al trabajador existe en la liquidación, y viceversa.
        expect(liq.aTrabajador > 0).toBe(aviso === 'tardia_con_trabajador');
      }
    }
  });
});
