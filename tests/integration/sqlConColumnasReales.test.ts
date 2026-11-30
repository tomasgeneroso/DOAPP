import { describe, it, expect } from '@jest/globals';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../../server/config/database.js';

/**
 * El SQL escrito a mano no lo revisa nadie hasta que corre: el 2026-11-30 una consulta nueva pidió `contracts.completed_at`, que no existe (el modelo tiene un
 * `completedAt` que no es columna). Acá cada `alias.columna` de las consultas del servidor se compara con las columnas REALES de la base, haya o no una prueba
 * que ejecute esa consulta.
 */
const PALABRAS = new Set(['where', 'on', 'set', 'left', 'right', 'inner', 'outer', 'cross', 'full', 'lateral', 'join', 'group', 'order', 'limit', 'returning', 'using', 'values', 'select', 'union', 'as', 'and', 'or', 'for', 'having', 'offset', 'when', 'from']);

/** Los «alias.columna» de una consulta que no existen en la tabla de ese alias. Solo mira tablas que la base tiene (los nombres intermedios se saltean). */
export function columnasQueNoExisten(consulta: string, columnasPorTabla: Map<string, Set<string>>): string[] {
  const sql = consulta.replace(/\$\{[^}]*\}/g, ' ');
  const alias = new Map<string, Set<string>>();
  for (const m of sql.matchAll(/\b(?:from|join|update|into)\s+"?([a-z_][a-z0-9_]*)"?(?:\s+(?:as\s+)?([a-z_][a-z0-9_]*))?/gi)) {
    const tabla = m[1].toLowerCase();
    const columnas = columnasPorTabla.get(tabla);
    if (!columnas) continue;
    const nombre = m[2] && !PALABRAS.has(m[2].toLowerCase()) ? m[2].toLowerCase() : tabla;
    // El mismo alias para dos tablas (subconsultas): se aceptan las columnas de cualquiera.
    alias.set(nombre, new Set([...(alias.get(nombre) || []), ...columnas]));
  }
  const sinTexto = sql.replace(/'(?:[^']|'')*'/g, "''");
  const malas = new Set<string>();
  for (const [nombre, columnas] of alias) {
    for (const m of sinTexto.matchAll(new RegExp(`(?<![\\w.])${nombre}\\.([a-z_][a-z0-9_]*)\\b`, 'gi'))) if (!columnas.has(m[1].toLowerCase())) malas.add(`${nombre}.${m[1]}`);
  }
  return [...malas];
}

const archivos = (carpeta: string): string[] =>
  readdirSync(join(process.cwd(), carpeta), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? archivos(`${carpeta}/${e.name}`) : e.name.endsWith('.ts') ? [`${carpeta}/${e.name}`] : []));

const consultasDe = (codigo: string): string[] =>
  [...codigo.matchAll(/`([^`]*)`/g)].map((m) => m[1]).filter((t) => /\b(select\s[\s\S]*\bfrom|update\s+\w+[\s\S]*\bset|insert\s+into|delete\s+from)\b/i.test(t));

describe('el SQL escrito a mano usa columnas que existen', () => {
  const leerEsquema = async () => {
    const filas = (await sequelize.query('SELECT table_name AS tabla, column_name AS columna FROM information_schema.columns WHERE table_schema = current_schema()', { type: QueryTypes.SELECT })) as Array<{ tabla: string; columna: string }>;
    const mapa = new Map<string, Set<string>>();
    for (const f of filas) (mapa.get(f.tabla) || mapa.set(f.tabla, new Set()).get(f.tabla)!).add(f.columna);
    return mapa;
  };

  it('el revisor encuentra una columna inventada y deja pasar las reales', async () => {
    const esquema = await leerEsquema();
    expect(columnasQueNoExisten('SELECT c.id FROM contracts c WHERE c.completed_at <= :ya', esquema)).toEqual(['c.completed_at']);
    expect(columnasQueNoExisten("SELECT c.id, u.id FROM contracts AS c JOIN users u ON u.id = c.client_id WHERE u.notification_preferences->>'x.y' = 'a.b'", esquema)).toEqual([]);
  });

  it('ninguna consulta del servidor pide una columna que no está en la base', async () => {
    const esquema = await leerEsquema();
    expect(esquema.size).toBeGreaterThan(30);
    let revisadas = 0;
    const malas: string[] = [];
    for (const ruta of [...archivos('server/services'), ...archivos('server/routes'), ...archivos('server/jobs'), ...archivos('server/utils'), ...archivos('server/middleware')]) {
      for (const consulta of consultasDe(readFileSync(join(process.cwd(), ruta), 'utf8'))) {
        revisadas++;
        for (const col of columnasQueNoExisten(consulta, esquema)) malas.push(`${ruta}: ${col}`);
      }
    }
    expect(revisadas).toBeGreaterThan(20);
    expect(malas).toEqual([]);
  });
});
