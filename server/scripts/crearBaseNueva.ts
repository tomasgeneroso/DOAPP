/**
 * Arma una base de datos NUEVA (vacía) con el esquema actual completo y la deja lista para `db:migrate`.
 *
 * Por qué hace falta: las migraciones no alcanzan para construir la base desde cero. Las primeras tablas (`users`, `payments`, …) las creó
 * `sequelize.sync()` antes de que existieran migraciones, así que en una base vacía la primera migración ya falla («relation "payments" does
 * not exist»). Un servidor nuevo, o una base de prueba, no tenía un camino probado para nacer. Lista de salida 1.7.
 *
 * Qué hace, en este orden:
 *  1. Se niega si la base ya tiene tablas: este script NO toca una base con datos (para eso están las migraciones y los respaldos).
 *  2. Crea todas las tablas desde los modelos (`sync()`, el mismo esquema contra el que corre toda la integración) y lo que agrega
 *     `ensureCriticalSchema`.
 *  3. Aplica Row Level Security (`server/db/rls.cjs`), como hacen las migraciones `*-rls-*`.
 *  4. Anota TODAS las migraciones del disco como aplicadas en `SequelizeMeta`: el esquema de los modelos ya las refleja. Desde ahí
 *     `db:migrate` corre solo las que se agreguen después.
 *
 * Uso:  npx tsx server/scripts/crearBaseNueva.ts            (usa DB_* del entorno)
 * El CI lo corre sobre un Postgres vacío y después exige que `db:migrate` no tenga nada pendiente.
 */
import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const requerir = createRequire(import.meta.url);

async function main() {
  // `initDatabase` sincroniza los modelos solo fuera de producción: este script arma el esquema, no sirve a la app.
  if (process.env.NODE_ENV === 'production') process.env.NODE_ENV = 'development';
  const { sequelize, initDatabase } = await import('../config/database.js');
  const base = (sequelize.config as any).database;

  await sequelize.authenticate();
  const [tablas]: any = await sequelize.query(
    "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_name <> 'SequelizeMeta'",
  );
  if (tablas[0].n > 0) {
    console.error(`La base "${base}" ya tiene ${tablas[0].n} tablas: este script solo arma bases vacías. No se tocó nada.`);
    process.exit(1);
  }

  console.log(`Armando "${base}" desde los modelos…`);
  await initDatabase();
  // `initDatabase` corre `ensureCriticalSchema` ANTES de `sync()`: en una base vacía se saltea casi todo. Ahora que las tablas existen, de nuevo.
  const { ensureCriticalSchema } = await import('../config/ensureSchema.js');
  await ensureCriticalSchema(sequelize);

  const { aplicarRls } = requerir(join(raiz, 'server/db/rls.cjs'));
  const r = await aplicarRls(async (sql: string, escalar?: boolean) => {
    if (!escalar) return sequelize.query(sql);
    const [filas] = (await sequelize.query(sql)) as any[];
    return !!(filas && filas[0] && filas[0].t);
  });
  console.log(`RLS: ${r.protegidas.length} tablas protegidas${r.saltadas.length ? `, saltadas: ${r.saltadas.join(', ')}` : ''}.`);

  const migraciones = readdirSync(join(raiz, 'migrations')).filter((f) => f.endsWith('.cjs') || f.endsWith('.js')).sort();
  await sequelize.query('CREATE TABLE IF NOT EXISTS "SequelizeMeta" ("name" VARCHAR(255) NOT NULL PRIMARY KEY)');
  await sequelize.transaction(async (t) => {
    for (const nombre of migraciones) {
      await sequelize.query('INSERT INTO "SequelizeMeta" ("name") VALUES (:nombre) ON CONFLICT DO NOTHING', { replacements: { nombre }, transaction: t });
    }
  });
  console.log(`Listo: ${migraciones.length} migraciones anotadas como aplicadas. «db:migrate» correrá solo las nuevas.`);
  await sequelize.close();
  // Algún módulo que carga `initDatabase` deja un temporizador vivo: sin esto el proceso no termina.
  process.exit(0);
}

main().catch((e) => {
  console.error('No se pudo armar la base:', e?.message || e);
  process.exit(1);
});
