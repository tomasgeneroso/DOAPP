import { describe, it, expect } from '@jest/globals';
import { existsSync, readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { INVENTARIO_DE_REGLAS, inventarioComoTexto, reglasConPendientes } from '../shared/reglas/inventarioDeReglas';
import { PUERTAS_QUE_ESCRIBEN_EL_CONTRATO } from '../shared/reglas/puertasDelContrato';

/**
 * El inventario de reglas de negocio (shared/reglas/inventarioDeReglas.ts) solo sirve si sigue siendo verdad. Esta guarda abre cada archivo que
 * nombra: si renombraron una función, borraron una puerta o movieron una pantalla, falla y obliga a actualizar la lista. Y fija quién escribe
 * contratos: un archivo nuevo que lo haga no entra sin que alguien lo anote (y mire las reglas que le tocan).
 */
const raiz = process.cwd();
const leer = (archivo: string): string => readFileSync(join(raiz, archivo), 'utf8');

describe('inventario de reglas de negocio', () => {
  it('cada regla tiene un id único, una frase, quién la decidió y al menos una prueba', () => {
    const ids = INVENTARIO_DE_REGLAS.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of INVENTARIO_DE_REGLAS) {
      expect(r.id).toMatch(/^[a-z0-9-]+$/);
      expect(r.regla.trim().length).toBeGreaterThan(20);
      expect(r.decidio).toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(r.pruebas.length).toBeGreaterThan(0);
    }
  });

  it('el archivo donde vive cada regla existe y todavía tiene su marca', () => {
    const rotas = INVENTARIO_DE_REGLAS.filter((r) => !existsSync(join(raiz, r.vive.archivo)) || !leer(r.vive.archivo).includes(r.vive.marca)).map((r) => `${r.id} → ${r.vive.archivo} :: ${r.vive.marca}`);
    expect(rotas).toEqual([]);
  });

  it('cada puerta y cada pantalla nombrada existe y todavía tiene su marca', () => {
    const rotas = INVENTARIO_DE_REGLAS.flatMap((r) =>
      [...r.puertas.map((p) => ({ ...p, de: 'puerta' })), ...r.pantallas.map((p) => ({ ...p, de: 'pantalla' }))]
        .filter((l) => !existsSync(join(raiz, l.archivo)) || !leer(l.archivo).includes(l.marca))
        .map((l) => `${r.id} → ${l.de} ${l.archivo} :: ${l.marca}`),
    );
    expect(rotas).toEqual([]);
  });

  it('cada prueba nombrada existe y tiene casos de verdad', () => {
    const rotas = INVENTARIO_DE_REGLAS.flatMap((r) =>
      r.pruebas.filter((p) => !existsSync(join(raiz, p)) || !/\b(it|test)\s*\(/.test(leer(p))).map((p) => `${r.id} → ${p}`),
    );
    expect(rotas).toEqual([]);
  });

  it('las puertas de una regla no se repiten y ninguna pantalla se nombra dos veces con la misma marca', () => {
    for (const r of INVENTARIO_DE_REGLAS) {
      const claves = [...r.puertas, ...r.pantallas].map((l) => `${l.archivo} :: ${l.marca}`);
      expect(new Set(claves).size).toBe(claves.length);
    }
  });

  it('lo pendiente se dice con palabras (no queda un «pendiente» vacío) y el texto del inventario lo muestra', () => {
    for (const r of reglasConPendientes()) expect((r.pendiente || '').trim().length).toBeGreaterThan(30);
    const texto = inventarioComoTexto();
    for (const r of INVENTARIO_DE_REGLAS) expect(texto).toContain(r.id);
    for (const r of reglasConPendientes()) expect(texto).toContain('pendiente');
  });
});

describe('quién escribe contratos', () => {
  const archivos = (carpeta: string): string[] =>
    readdirSync(join(raiz, carpeta), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (['node_modules', 'scripts', '__tests__', 'dist', 'models'].includes(e.name) ? [] : archivos(`${carpeta}/${e.name}`)) : /\.tsx?$/.test(e.name) ? [`${carpeta}/${e.name}`] : [],
    );

  /** Escribir un contrato: `Contract.update(...)`, `contrato.save()`, `(contract as any).update(...)`, `x.contrato.update(...)`. Las líneas comentadas no cuentan. */
  const ESCRIBE =
    /\bContract\s*\.\s*(update|create|bulkCreate|destroy|upsert|findOrCreate)\s*\(|\b(contract|contrato|oldContract)\s*\.\s*(update|save|set)\s*\(|\(\s*(contract|contrato)\s+as\s+any\s*\)\s*\.\s*(update|save|set)\s*\(/;
  const quienEscribe = (codigo: string): boolean => codigo.split(/\r?\n/).some((l) => ESCRIBE.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l));

  it('la lista de archivos que escriben contratos es exactamente la anotada', () => {
    const hallados = archivos('server').filter((f) => quienEscribe(leer(f))).sort();
    const anotados = PUERTAS_QUE_ESCRIBEN_EL_CONTRATO.map((p) => p.archivo).sort();
    // Un archivo NUEVO que escribe contratos: anotarlo en shared/reglas/puertasDelContrato.ts DESPUÉS de revisar las reglas que le tocan.
    expect(hallados.filter((f) => !anotados.includes(f))).toEqual([]);
    // Un archivo anotado que ya no escribe: sacarlo de la lista.
    expect(anotados.filter((f) => !hallados.includes(f))).toEqual([]);
  });

  it('cada puerta anotada dice quién la dispara y qué toca, y no se repite', () => {
    const nombres = PUERTAS_QUE_ESCRIBEN_EL_CONTRATO.map((p) => p.archivo);
    expect(new Set(nombres).size).toBe(nombres.length);
    for (const p of PUERTAS_QUE_ESCRIBEN_EL_CONTRATO) {
      expect(p.quien.length).toBeGreaterThan(0);
      expect(p.que.trim().length).toBeGreaterThan(15);
    }
  });

  it('solo una puerta crea contratos', () => {
    const crean = archivos('server').filter((f) => /\bContract\s*\.\s*(create|bulkCreate|build|upsert|findOrCreate)\s*\(/.test(leer(f)));
    expect(crean).toEqual(['server/services/contratacion.ts']);
  });

  it('el detector de puertas encuentra de verdad lo que dice (con ejemplos plantados)', () => {
    for (const mala of ['await Contract.update({ status: "x" }, { where: { id } });', 'await contrato.save();', 'await (contract as any).update({ a: 1 });', '  await c.contrato.update({ price: 1 });']) {
      expect(quienEscribe(mala)).toBe(true);
    }
    for (const buena of ['// await contract.save();', ' * contract.update(...)', 'const contractPayment = await Payment.findOne();', 'await paymentContract.update({});']) {
      expect(quienEscribe(buena)).toBe(false);
    }
  });
});
