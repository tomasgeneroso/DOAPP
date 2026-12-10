import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  armarComprobanteDelCliente,
  armarComprobanteDelTrabajador,
  NOTA_DEL_COMPROBANTE_DEL_TRABAJADOR,
} from '../shared/pagos/comprobanteDelPago.js';
import { termsEs } from '../shared/legal/terms.es.js';

/**
 * Pedido del dueño (2026-12-10): «una respuesta de la FAQ todavía presenta el 10 % como regla general. Falta alinear esa redacción con Términos y verificar que el checkout y
 * el comprobante apliquen la misma regla».
 *
 * La regla (Términos 7.3, 7.10 y 7.16):
 *  - durante la beta no hay comisión; después rige la tasa del plan (gratuito / PRO), a cargo de quien contrata;
 *  - el IVA y el costo de procesamiento se suman SIEMPRE, también en la beta;
 *  - quien trabaja recibe el precio íntegro.
 * Lo que cada texto o comprobante dice tiene que ser eso, en ese orden: la beta primero, la tasa después.
 */
const raiz = process.cwd();
const leer = (ruta: string) => readFileSync(join(raiz, ruta), 'utf8').replace(/\r\n/g, '\n');
const r2 = (n: number) => Math.round(n * 100) / 100;

describe('el comprobante de quien contrata suma la comisión, no la descuenta', () => {
  it('en la beta (sin comisión) el precio es el total menos el procesamiento con IVA', () => {
    const c = armarComprobanteDelCliente({ total: 10_363, comision: 0, tasaDeComision: null, procesamientoSinIva: 300 });
    // 300 × 1,21 = 363 → precio 10.000
    expect(c.precio).toBe(10_000);
    expect(c.suma.map((r) => r.monto)).toEqual([0, 363]);
    expect(c.suma[0].rotulo).toMatch(/sin comisión/i);
    expect(c.suma[1].rotulo).toMatch(/procesamiento/i);
  });

  it('con comisión: precio + comisión + IVA de la comisión + procesamiento = total, todo en positivo', () => {
    const c = armarComprobanteDelCliente({ total: 11_573, comision: 1_000, tasaDeComision: 10, procesamientoSinIva: 300 });
    expect(c.precio).toBe(10_000);
    expect(c.suma.every((r) => r.monto >= 0)).toBe(true);
    expect(c.suma.map((r) => r.monto)).toEqual([1_000, 210, 363]);
    expect(c.suma[0].rotulo).toContain('10 %');
    expect(r2(c.precio + c.suma.reduce((s, r) => s + r.monto, 0))).toBe(11_573);
  });

  it('un pago viejo sin procesamiento (o con saldo) también cierra', () => {
    const c = armarComprobanteDelCliente({ total: 12_100, comision: 1_000, tasaDeComision: 10, procesamientoSinIva: null });
    expect(c.precio).toBe(10_890);
    expect(r2(c.precio + c.suma.reduce((s, r) => s + r.monto, 0))).toBe(12_100);
  });

  it('importes raros no rompen la cuenta', () => {
    const c = armarComprobanteDelCliente({ total: Number('x'), comision: -5, tasaDeComision: null, procesamientoSinIva: Number('y') });
    expect(Number.isFinite(c.precio)).toBe(true);
    expect(c.suma.every((r) => Number.isFinite(r.monto))).toBe(true);
  });
});

describe('el comprobante de quien trabaja es el precio íntegro', () => {
  it('no resta comisión ni IVA ni procesamiento', () => {
    const c = armarComprobanteDelTrabajador({ parte: 10_000, devueltoAQuienContrato: 0 });
    expect(c.total).toBe(10_000);
    expect(c.resta).toEqual([]);
    expect(c.nota).toBe(NOTA_DEL_COMPROBANTE_DEL_TRABAJADOR);
    expect(c.nota).toMatch(/no se descuentan/);
  });

  it('solo baja lo devuelto a quien contrató por un reclamo parcial', () => {
    const c = armarComprobanteDelTrabajador({ parte: 10_000, devueltoAQuienContrato: 2_500 });
    expect(c.total).toBe(7_500);
    expect(c.resta).toEqual([{ rotulo: 'Devuelto a quien contrató por un reclamo', monto: -2_500 }]);
  });

  it('lo devuelto nunca deja un cobro negativo', () => {
    expect(armarComprobanteDelTrabajador({ parte: 100, devueltoAQuienContrato: 500 }).total).toBe(0);
  });

  it('el servicio de facturas usa la cuenta del pago real y ya no resta la comisión', () => {
    const fuente = leer('server/services/invoiceService.ts');
    expect(fuente).toContain('montoParaElTrabajador(');
    expect(fuente).toContain('armarComprobanteDelTrabajador(');
    expect(fuente).toContain('armarComprobanteDelCliente(');
    expect(fuente).not.toMatch(/allocatedAmount\s*-\s*commission/);
    // la comisión no se imprime como descuento en ningún comprobante
    expect(fuente).not.toMatch(/commissionRate:/);
  });
});

describe('los Términos y las respuestas de la FAQ dicen lo mismo', () => {
  it('los Términos fijan la regla: beta sin comisión, IVA y procesamiento siempre, precio íntegro al trabajador', () => {
    expect(termsEs.s7p3).toMatch(/comisión es del 0%/);
    expect(termsEs.s7p3).toMatch(/se cobra también durante la beta/);
    expect(termsEs.s7p16).toMatch(/siempre y sin excepción/);
    expect(termsEs.s7p16).toMatch(/precio íntegro/);
  });

  /** Respuestas de comisión de la FAQ pública, en el orden de la regla. */
  const respuestas: Array<{ donde: string; texto: () => string }> = [
    {
      donde: 'index.html (JSON-LD de la FAQ)',
      texto: () => {
        const html = leer('index.html');
        const i = html.indexOf('¿Cuál es la comisión de DoApp?');
        expect(i).toBeGreaterThan(-1);
        return html.slice(i, html.indexOf('}', html.indexOf('"text"', i)));
      },
    },
    { donde: 'public/llms.txt', texto: () => leer('public/llms.txt').slice(0, leer('public/llms.txt').indexOf('DoApp verifica')) },
    { donde: 'es.json (FAQ de Configuración)', texto: () => JSON.parse(leer('client/i18n/locales/es.json')).settings.faq.commissionsAnswer },
  ];

  it.each(respuestas)('$donde: primero la beta, después la tasa, y siempre IVA y procesamiento', ({ texto }) => {
    const t = texto();
    const beta = t.search(/beta/i);
    const tasa = t.search(/10%|\{\{comision\}\}%/);
    expect(beta).toBeGreaterThan(-1);
    expect(tasa).toBeGreaterThan(-1);
    // la tasa nunca se presenta antes de decir que durante la beta no se cobra
    expect(beta).toBeLessThan(tasa);
    expect(t).toMatch(/no cobra comisión|no se cobra comisión/);
    expect(t).toMatch(/IVA/);
    expect(t).toMatch(/procesamiento/);
    expect(t).toMatch(/íntegro|completo/);
  });

  it('la versión en inglés de la FAQ también empieza por la beta', () => {
    const en: string = JSON.parse(leer('client/i18n/locales/en.json')).settings.faq.commissionsAnswer;
    expect(en.search(/beta/i)).toBeLessThan(en.indexOf('{{comision}}'));
    expect(en).toMatch(/charges no commission/);
    expect(en).toMatch(/processing cost and VAT are always added/);
  });

  it('el checkout de la publicación explica la beta y no muestra un «0 %» sin motivo', () => {
    const fuente = leer('client/pages/JobPayment.tsx');
    expect(fuente).toContain('Durante la <strong>beta</strong> DOAPP no cobra comisión');
    expect(fuente).toContain('Con o sin comisión, se suman siempre el costo de procesamiento del pago y su IVA');
  });
});
