/**
 * Spec 008, T2 — cuenta lo que queda de «a cotizar» y de «pago al terminar», sin escribir nada. Solo números: nunca nombres, correos ni montos
 * de nadie. Se corre en staging y en producción antes de borrar las columnas (T17): si producción da algo distinto de 0, se para.
 *
 * Uso: npx tsx server/scripts/contarModalidadesViejas.ts
 */
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

type Fila = { clave: string | null; n: string | number };

async function columnaExiste(tabla: string, columna: string): Promise<boolean> {
  const [r] = await sequelize.query<{ n: string }>(
    `SELECT count(*) AS n FROM information_schema.columns WHERE table_name = :tabla AND column_name = :columna`,
    { replacements: { tabla, columna }, type: QueryTypes.SELECT },
  );
  return Number(r.n) > 0;
}

async function porGrupo(titulo: string, sql: string): Promise<number> {
  const filas = await sequelize.query<Fila>(sql, { type: QueryTypes.SELECT });
  const total = filas.reduce((s, f) => s + Number(f.n), 0);
  console.log(`${titulo}: ${total}${filas.length ? ' (' + filas.map((f) => `${f.clave ?? '—'}: ${f.n}`).join(', ') + ')' : ''}`);
  return total;
}

export async function contarModalidadesViejas(): Promise<Record<string, number>> {
  const r: Record<string, number> = {};
  r.publicacionesACotizar = (await columnaExiste('jobs', 'pricing_mode'))
    ? await porGrupo('Publicaciones a cotizar, por estado', `SELECT status::text AS clave, count(*) AS n FROM jobs WHERE pricing_mode = 'quote' GROUP BY 1 ORDER BY 1`)
    : (console.log('Publicaciones a cotizar: la columna ya no existe'), 0);
  r.trabajosPagoAlTerminar = (await columnaExiste('jobs', 'payment_mode'))
    ? await porGrupo('Trabajos con pago al terminar, por estado', `SELECT status::text AS clave, count(*) AS n FROM jobs WHERE payment_mode = 'on_completion' GROUP BY 1 ORDER BY 1`)
    : (console.log('Trabajos con pago al terminar: la columna ya no existe'), 0);
  r.contratosPagoAlTerminar = (await columnaExiste('contracts', 'payment_mode'))
    ? await porGrupo('Contratos con pago al terminar, por estado', `SELECT status::text AS clave, count(*) AS n FROM contracts WHERE payment_mode = 'on_completion' GROUP BY 1 ORDER BY 1`)
    : (console.log('Contratos con pago al terminar: la columna ya no existe'), 0);
  r.pagosPagoAlTerminar = await porGrupo('Pagos de órdenes de pago al terminar, por estado', `SELECT status::text AS clave, count(*) AS n FROM payments WHERE payment_type::text = 'on_completion' GROUP BY 1 ORDER BY 1`);
  const [modulo] = await sequelize.query<{ activo: boolean }>(`SELECT is_active AS activo FROM module_configs WHERE module_id = 'payment:on_completion'`, { type: QueryTypes.SELECT }).catch(() => [] as any[]);
  console.log(`Módulo «pago al terminar»: ${modulo ? (modulo.activo ? 'ENCENDIDO' : 'apagado') : 'sin fila (apagado por defecto)'}`);
  r.moduloEncendido = modulo?.activo ? 1 : 0;
  return r;
}

async function principal(): Promise<void> {
  const r = await contarModalidadesViejas();
  const total = Object.values(r).reduce((s, n) => s + n, 0);
  console.log(total === 0 ? '✅ No queda nada de las modalidades viejas.' : '⚠️  Queda algo: revisar antes de borrar las columnas (spec 008, T17).');
  await sequelize.close();
  process.exit(0);
}

if (process.argv[1]?.endsWith('contarModalidadesViejas.ts')) void principal();
