import { describe, it, expect } from '@jest/globals';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { NOMBRE_DEL_TIPO_DE_PAGO, resumenPorTipoDePago, nombreDelTipoDePago } from '../shared/pagos/tiposDePago';
import { despuesDePagar, TIPOS_QUE_VUELVEN_DE_PAGAR } from '../shared/pagos/despuesDePagar';

const raiz = process.cwd();
const leer = (ruta: string) => readFileSync(join(raiz, ruta), 'utf8');

describe('el «día» de los topes es el de Argentina', () => {
  it('a las 22:30 de Argentina todavía es hoy', async () => {
    const { inicioDelDiaArgentino } = await import('../server/services/paymentSafeguards.js');
    expect(inicioDelDiaArgentino(new Date('2026-11-30T01:30:00Z')).toISOString()).toBe('2026-11-29T03:00:00.000Z');
    expect(inicioDelDiaArgentino(new Date('2026-11-30T03:00:00Z')).toISOString()).toBe('2026-11-30T03:00:00.000Z');
  });
});

describe('cada tipo de pago tiene nombre', () => {
  it('todos los del modelo están en la lista', () => {
    const union = leer('server/models/sql/Payment.model.ts').split('export type PaymentType =')[1].split(';')[0];
    const tipos = [...union.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(tipos.length).toBeGreaterThan(8);
    expect(tipos.filter((t) => !NOMBRE_DEL_TIPO_DE_PAGO[t])).toEqual([]);
  });

  it('el resumen cuenta por nombre, de más a menos', () => {
    expect(resumenPorTipoDePago(['job_publication', 'profile_promotion', 'job_publication'])).toBe('Publicación de un trabajo (2), Promoción de perfil (1)');
    expect(nombreDelTipoDePago('algo_raro')).toBe('Otro pago');
  });
});

describe('al volver de pagar, los botones son los de lo que se pagó', () => {
  it('la promoción ofrece ver la tarjeta en el muro y volver a promocionar (pedido del dueño)', () => {
    const d = despuesDePagar('profile_promotion', { dias: 2 });
    expect(d.quePagaste).toBe('Promoción de perfil · 2 días');
    expect(d.principal).toEqual({ texto: 'Ver mi promoción en el muro', ruta: '/?mi-promocion=1' });
    expect(d.secundario).toEqual({ texto: 'Volver a promocionar mi perfil', ruta: '/settings?tab=promotion' });
  });

  it('cada dirección de vuelta que arma el servidor tiene sus botones, y llevan a pantallas que existen', () => {
    const rutas = join(raiz, 'server/routes');
    const enElServidor = new Set(
      readdirSync(rutas, { recursive: true } as any).map(String).filter((f) => f.endsWith('.ts'))
        .flatMap((f) => [...readFileSync(join(rutas, f), 'utf8').matchAll(/\/payment\/success\?type=(\w+)/g)].map((m) => m[1])),
    );
    expect(enElServidor.size).toBeGreaterThan(3);
    expect([...enElServidor].filter((t) => !(TIPOS_QUE_VUELVEN_DE_PAGAR as readonly string[]).includes(t))).toEqual([]);

    const declaradas = [...leer('client/App.tsx').matchAll(/path="([^"]+)"/g)].map((m) => m[1]);
    const existe = (ruta: string) => {
      const sola = ruta.split('?')[0];
      return sola === '/' || declaradas.some((d) => new RegExp(`^${d.replace(/:\w+/g, '[^/]+')}$`).test(sola));
    };
    for (const tipo of TIPOS_QUE_VUELVEN_DE_PAGAR) {
      const d = despuesDePagar(tipo, { jobId: 'abc', contractId: 'def' });
      expect([tipo, d.principal.ruta, existe(d.principal.ruta)]).toEqual([tipo, d.principal.ruta, true]);
      expect([tipo, d.secundario.ruta, existe(d.secundario.ruta)]).toEqual([tipo, d.secundario.ruta, true]);
      // Solo quien publicó un trabajo ve «Ver mis trabajos».
      if (tipo !== 'job_publication') expect([d.principal.texto, d.secundario.texto]).not.toContain('Ver mis trabajos');
    }
  });
});
