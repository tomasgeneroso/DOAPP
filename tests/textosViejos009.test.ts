import { describe, it, expect } from '@jest/globals';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

/**
 * Spec 009, T33 (QA de staging del 2026-12-29): ningún texto que vea una persona promete el camino viejo de la plata (que el equipo «paga» o
 * «transfiere» un cobro, «pedir el cobro», elegir «devolver al medio de pago»). Desde 009 todo entra al saldo y sale por un retiro.
 * Se leen las pantallas y los textos de la web, de la app y de `shared/`, sin comentarios.
 */
const VIEJOS = [
  /te lo paga DOAPP/i,
  /se transfiere a tu cuenta/i,
  /is transferred to your account/i,
  /o te los devolvemos/i,
  /listo para pagar al trabajador/i,
  /ped[ií] el cobro|pedir el cobro/i,
  /DOAPP te transfiere/i,
  /devolv[eé]rmelo al medio/i,
];
const CARPETAS = ['client', 'shared', 'mobile/app', 'mobile/components', 'mobile/services', 'mobile/utils'];

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const r = join(dir, n);
    if (n === 'node_modules' || n.startsWith('.')) return [];
    if (statSync(r).isDirectory()) return archivos(r);
    return /\.(tsx?|json)$/.test(n) ? [r] : [];
  });
}
const sinComentarios = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

describe('textos del camino viejo de la plata', () => {
  it('no queda ninguno en la web, la app ni shared', () => {
    const hallados: string[] = [];
    for (const f of CARPETAS.flatMap(archivos)) {
      const texto = sinComentarios(readFileSync(f, 'utf8'));
      for (const v of VIEJOS) if (v.test(texto)) hallados.push(`${f}: ${v}`);
    }
    expect(hallados).toEqual([]);
  });
});
