import { describe, it, expect } from '@jest/globals';

/**
 * La migración 20261210100000 (lo que se busca, sin personas) corre de verdad contra la base, deja las mismas columnas que el modelo, se puede repetir (staging y
 * producción pueden tener ya la tabla por `ensureSchema`) y se puede deshacer. Las demás pruebas arman la base desde los modelos y no la ejecutan.
 */
import { sequelize } from '../../server/config/database.js';
import { SearchTerm } from '../../server/models/sql/SearchTerm.model.js';
import { anotarBusqueda, borrarUsoViejo } from '../../server/services/registroDeUso.js';
import { duenoDelEsquema } from '../helpers/ddl.js';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const migracion = require('../../migrations/20261210100000-terminos-de-busqueda.cjs');

const columnas = async (tabla: string): Promise<string[]> => {
  const [filas]: any = await sequelize.query('SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = :tabla ORDER BY column_name', { replacements: { tabla } });
  return filas.map((f: any) => f.column_name);
};
const delModelo = (m: any): string[] => Object.values(m.rawAttributes).map((a: any) => a.field).sort();
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('migración de lo que se busca', () => {
  it('down y up corren; las columnas coinciden con el modelo; repetir up no falla; anotar y borrar lo viejo andan sobre esa tabla', async () => {
    const interfaz = { sequelize: duenoDelEsquema() };
    await migracion.down(interfaz);
    expect(await columnas('search_terms')).toEqual([]);

    await migracion.up(interfaz);
    await migracion.up(interfaz);
    expect(await columnas('search_terms')).toEqual(delModelo(SearchTerm));

    const texto = `prueba migracion ${Date.now().toString(36)}`;
    await anotarBusqueda({ tipo: 'perfiles', sinResultados: true, ms: 50, texto });
    await anotarBusqueda({ tipo: 'perfiles', sinResultados: false, ms: 50, texto });
    await pausa(400);
    const fila = await SearchTerm.findOne({ where: { term: texto } });
    expect([fila?.kind, fila?.total, fila?.withoutResults]).toEqual(['perfiles', 2, 1]);

    // A los 400 días se borra solo lo viejo y lo de hoy queda.
    await sequelize.query(`INSERT INTO search_terms (day, kind, term, total, without_results) VALUES (CURRENT_DATE - 401, 'perfiles', 'termino viejo', 1, 0)`);
    await borrarUsoViejo();
    expect(await SearchTerm.count({ where: { term: 'termino viejo' } })).toBe(0);
    expect(await SearchTerm.count({ where: { term: texto } })).toBe(1);
  });
});
