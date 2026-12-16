'use strict';

/**
 * Spec 001, H2 (T6): el DNI pasa a guardarse cifrado y se busca por su huella.
 *
 *  - `dni_hash` en `users` y `banned_identities` (HMAC del DNI con la clave del servidor, la llena el modelo).
 *  - `dni` pasa a TEXT: el texto cifrado (iv:tag:datos en hex) no entra en VARCHAR(20).
 *  - El índice ÚNICO pasa de `dni` a `dni_hash`: el cifrado usa IV al azar, dos DNI iguales dan textos distintos y un índice sobre el texto
 *    cifrado ya no frenaría un repetido. Los índices simples sobre `dni` se borran (no sirven para buscar texto cifrado).
 *
 * Esta migración NO cifra nada: solo prepara el esquema. Cifrar lo que ya está guardado lo hace el servidor al arrancar
 * (`cifrarDnisExistentes`, por lotes e idempotente), con la clave del entorno, que una migración no tiene.
 *
 * `down`: se niega si queda algún DNI cifrado (volver a VARCHAR(20) lo cortaría). Primero `npx tsx server/scripts/descifrarDnis.ts`.
 */
module.exports = {
  async up(queryInterface) {
    const q = queryInterface.sequelize;
    await q.transaction(async (transaction) => {
      const sql = (s) => q.query(s, { transaction });
      await sql(`ALTER TABLE users ADD COLUMN IF NOT EXISTS dni_hash VARCHAR(64)`);
      await sql(`ALTER TABLE users ALTER COLUMN dni TYPE TEXT`);
      await sql(`DROP INDEX IF EXISTS users_dni_unique`);
      await sql(`DROP INDEX IF EXISTS users_dni`);
      await sql(`CREATE UNIQUE INDEX IF NOT EXISTS users_dni_hash_unique ON users (dni_hash) WHERE dni_hash IS NOT NULL`);

      const [hay] = await q.query(`SELECT to_regclass('public.banned_identities') AS t`, { transaction });
      if (hay[0] && hay[0].t) {
        await sql(`ALTER TABLE banned_identities ADD COLUMN IF NOT EXISTS dni_hash VARCHAR(64)`);
        await sql(`ALTER TABLE banned_identities ALTER COLUMN dni TYPE TEXT`);
        await sql(`DROP INDEX IF EXISTS banned_identities_dni`);
        await sql(`CREATE INDEX IF NOT EXISTS banned_identities_dni_hash ON banned_identities (dni_hash)`);
      }
    });
  },

  async down(queryInterface) {
    const q = queryInterface.sequelize;
    await q.transaction(async (transaction) => {
      const sql = (s) => q.query(s, { transaction });
      const [hay] = await q.query(`SELECT to_regclass('public.banned_identities') AS t`, { transaction });
      const conBaneados = !!(hay[0] && hay[0].t);
      const cifrados = `SELECT
          (SELECT count(*) FROM users WHERE dni LIKE '%:%:%')
          ${conBaneados ? "+ (SELECT count(*) FROM banned_identities WHERE dni LIKE '%:%:%')" : ''} AS n`;
      const [filas] = await q.query(cifrados, { transaction });
      if (Number(filas[0].n) > 0) {
        throw new Error(
          `Quedan ${filas[0].n} DNI cifrados: volver a VARCHAR(20) los cortaría. Corré primero «npx tsx server/scripts/descifrarDnis.ts» y después el down.`,
        );
      }
      await sql(`DROP INDEX IF EXISTS users_dni_hash_unique`);
      await sql(`ALTER TABLE users DROP COLUMN IF EXISTS dni_hash`);
      await sql(`ALTER TABLE users ALTER COLUMN dni TYPE VARCHAR(20)`);
      await sql(`CREATE UNIQUE INDEX IF NOT EXISTS users_dni_unique ON users (dni) WHERE dni IS NOT NULL AND dni <> ''`);
      await sql(`CREATE INDEX IF NOT EXISTS users_dni ON users (dni)`);
      if (conBaneados) {
        await sql(`DROP INDEX IF EXISTS banned_identities_dni_hash`);
        await sql(`ALTER TABLE banned_identities DROP COLUMN IF EXISTS dni_hash`);
        await sql(`ALTER TABLE banned_identities ALTER COLUMN dni TYPE VARCHAR(255)`);
        await sql(`CREATE INDEX IF NOT EXISTS banned_identities_dni ON banned_identities (dni)`);
      }
    });
  },
};
