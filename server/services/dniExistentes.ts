import { sequelize } from '../config/database.js';
import { isEncrypted, decrypt } from '../utils/encryption.js';
import { dniParaGuardar } from '../utils/dniCifrado.js';

/**
 * Backfill de spec 001, H2 (T7): cifra los DNI que quedaron en claro y completa la huella que falte, en `users` y `banned_identities`.
 *
 * Corre al arrancar el servidor (como el de las matrículas): la clave de cifrado está en el entorno del servidor, no en una migración.
 *  - Por lotes de 500, hasta que no quede nada.
 *  - Idempotente: lo ya cifrado no se vuelve a cifrar (`isEncrypted`); correrlo dos veces no cambia nada.
 *  - Se cuentan las filas con DNI antes y después: si no dan igual, se avisa y se corta.
 *  - Dos cuentas con el MISMO DNI escrito distinto («12.345.678» y «12345678») chocan en el índice único de la huella: la segunda queda
 *    cifrada pero sin huella y se avisa, para que un admin las revise (no se borra ni se une nada solo).
 */
const LOTE = 500;
const TABLAS = ['users', 'banned_identities'] as const;

export interface ResultadoDelBackfill {
  cifrados: number;
  huellas: number;
  choques: string[];
}

async function existe(tabla: string): Promise<boolean> {
  const [f]: any = await sequelize.query(`SELECT to_regclass('public.${tabla}') AS t, (SELECT count(*) FROM information_schema.columns WHERE table_name = '${tabla}' AND column_name = 'dni_hash')::int AS c`);
  return !!(f[0]?.t && f[0]?.c);
}

const conDni = async (tabla: string): Promise<number> =>
  Number(((await sequelize.query(`SELECT count(*)::int AS n FROM ${tabla} WHERE dni IS NOT NULL AND dni <> ''`)) as any)[0][0].n);

export async function cifrarDnisExistentes(): Promise<ResultadoDelBackfill> {
  const r: ResultadoDelBackfill = { cifrados: 0, huellas: 0, choques: [] };
  for (const tabla of TABLAS) {
    if (!(await existe(tabla))) continue;
    const antes = await conDni(tabla);
    const vistos = new Set<string>();
    for (;;) {
      // Lo que falta: en claro (sin el formato iv:tag:datos) o sin huella. Las que chocaron se saltean (`vistos`) para no repetirlas en cada lote.
      const [filas]: any = await sequelize.query(
        `SELECT id, dni FROM ${tabla} WHERE dni IS NOT NULL AND dni <> '' AND (dni_hash IS NULL OR dni NOT LIKE '%:%:%') AND id::text NOT IN (:vistos) ORDER BY id LIMIT ${LOTE}`,
        { replacements: { vistos: [...vistos, '00000000-0000-0000-0000-000000000000'] } },
      );
      if (!filas.length) break;
      for (const f of filas) {
        vistos.add(String(f.id));
        const yaCifrado = isEncrypted(String(f.dni));
        const { cifrado, huella } = dniParaGuardar(f.dni);
        try {
          await sequelize.query(`UPDATE ${tabla} SET dni = :cifrado, dni_hash = :huella WHERE id = :id`, { replacements: { cifrado, huella, id: f.id } });
          if (!yaCifrado) r.cifrados++;
          if (huella) r.huellas++;
        } catch (e: any) {
          if (e?.name !== 'SequelizeUniqueConstraintError' && !/unique|duplicad/i.test(String(e?.original?.message || e?.message))) throw e;
          await sequelize.query(`UPDATE ${tabla} SET dni = :cifrado, dni_hash = NULL WHERE id = :id`, { replacements: { cifrado, id: f.id } });
          if (!yaCifrado) r.cifrados++;
          r.choques.push(`${tabla}:${f.id}`);
        }
      }
    }
    const despues = await conDni(tabla);
    if (antes !== despues) throw new Error(`[dni] ${tabla}: había ${antes} filas con DNI y quedaron ${despues}. Se corta.`);
  }
  return r;
}

/** Para volver atrás (antes del `down` de la migración 20261216100000): deja los DNI en claro. Idempotente. */
export async function descifrarDnis(): Promise<number> {
  let n = 0;
  for (const tabla of TABLAS) {
    if (!(await existe(tabla))) continue;
    for (;;) {
      const [filas]: any = await sequelize.query(`SELECT id, dni FROM ${tabla} WHERE dni LIKE '%:%:%' ORDER BY id LIMIT ${LOTE}`);
      if (!filas.length) break;
      for (const f of filas) {
        await sequelize.query(`UPDATE ${tabla} SET dni = :claro WHERE id = :id`, { replacements: { claro: decrypt(String(f.dni)), id: f.id } });
        n++;
      }
    }
  }
  return n;
}
