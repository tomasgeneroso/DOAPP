'use strict';

/**
 * Spec 001, H4 (T9): `quotes` y `module_configs` dejan de aceptar filas incompletas.
 *
 * Antes de poner NOT NULL se miran los nulos de cada columna (el plan lo pide: una fila vieja que viole la restricción frenaría la
 * migración y con ella el deploy):
 *  - Si la columna tiene un valor por defecto obvio (estado «sent», listas vacías, IVA 21, 0 revisiones, módulo activo), los nulos se
 *    completan con él.
 *  - Si no lo tiene (quién manda, a quién, el título, los montos) y hay nulos, esa columna se SALTEA con un aviso: no se inventa un dato.
 *    Queda para revisar a mano; las demás columnas se protegen igual.
 */
const COLUMNAS = {
  quotes: {
    quote_number: null,
    status: `'sent'`,
    sender_id: null,
    recipient_id: null,
    title: null,
    items: `'[]'::jsonb`,
    subtotal: null,
    tax_rate: '21',
    tax_amount: null,
    other_taxes: `'[]'::jsonb`,
    total: null,
    revision_count: '0',
  },
  module_configs: {
    category: null,
    name: null,
    is_active: 'true',
  },
};

async function existe(q, tabla, columna, transaction) {
  const [f] = await q.query(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = :tabla AND column_name = :columna`,
    { replacements: { tabla, columna }, transaction },
  );
  return f.length > 0;
}

module.exports = {
  async up(queryInterface) {
    const q = queryInterface.sequelize;
    await q.transaction(async (transaction) => {
      for (const [tabla, columnas] of Object.entries(COLUMNAS)) {
        for (const [columna, porDefecto] of Object.entries(columnas)) {
          if (!(await existe(q, tabla, columna, transaction))) continue;
          const [[{ n }]] = await q.query(`SELECT count(*)::int AS n FROM "${tabla}" WHERE "${columna}" IS NULL`, { transaction });
          if (n > 0 && porDefecto === null) {
            console.warn(`[001-T9] ${tabla}.${columna}: ${n} filas sin dato y sin un valor por defecto que se pueda suponer. Se deja como estaba; revisar a mano.`);
            continue;
          }
          if (n > 0) {
            await q.query(`UPDATE "${tabla}" SET "${columna}" = ${porDefecto} WHERE "${columna}" IS NULL`, { transaction });
            console.log(`[001-T9] ${tabla}.${columna}: ${n} filas completadas con ${porDefecto}.`);
          }
          await q.query(`ALTER TABLE "${tabla}" ALTER COLUMN "${columna}" SET NOT NULL`, { transaction });
        }
      }
    });
  },

  async down(queryInterface) {
    const q = queryInterface.sequelize;
    await q.transaction(async (transaction) => {
      for (const [tabla, columnas] of Object.entries(COLUMNAS)) {
        for (const columna of Object.keys(columnas)) {
          if (!(await existe(q, tabla, columna, transaction))) continue;
          await q.query(`ALTER TABLE "${tabla}" ALTER COLUMN "${columna}" DROP NOT NULL`, { transaction });
        }
      }
    });
  },
};
