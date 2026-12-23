import { describe, it, expect } from '@jest/globals';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

/**
 * Los DECIMAL de la base (puntaje, montos, precios, comisiones) llegan de la API como TEXTO («4.50», «76.68»). `.toFixed` sobre un texto rompe la
 * pantalla entera («(intermediate value) || 0).toFixed is not a function», regresión del 2026-12-23 al elegir un trabajador) y `+` lo concatena
 * («$76.6860»). Esta prueba revisa el cliente: estos campos pasan por `Number(...)` antes de formatearse.
 */
const CAMPOS = '(rating|amount|price|commission|platformFee|balanceArs|totalPrice)';
const PELIGROSOS = [
  // (x.rating || 0).toFixed(…)  — sin Number()
  new RegExp(String.raw`(?<!Number)\((?!\s*Number\()[\w.?\s()]*?\.${CAMPOS}\s*\|\|\s*0\s*\)\.toFixed\(`),
  // x.rating.toFixed(…) / x.rating?.toFixed(…)
  new RegExp(String.raw`\.${CAMPOS}\??\.toFixed\(`),
];

const archivos = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? archivos(p) : /\.(tsx|ts)$/.test(n) ? [p] : [];
  });

describe('números que llegan como texto', () => {
  it('ningún puntaje o monto se formatea con .toFixed sin pasar antes por Number()', () => {
    const hallazgos: string[] = [];
    for (const f of archivos('client')) {
      readFileSync(f, 'utf8').split('\n').forEach((linea, i) => {
        if (PELIGROSOS.some((r) => r.test(linea))) hallazgos.push(`${f}:${i + 1}: ${linea.trim()}`);
      });
    }
    expect(hallazgos).toEqual([]);
  });
});
