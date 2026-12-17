'use strict';

/**
 * Spec 008, T17: borra las columnas de las modalidades que ya no existen.
 *   - `jobs.pricing_mode`  («a cotizar»: toda publicación tiene precio desde la 008, T6–T8).
 *   - `jobs.payment_mode` y `contracts.payment_mode` («pago al terminar»: todo es con protección de pago desde la 008, T9).
 *
 * Va en un despliegue APARTE, después de que el código que ya no lee estas columnas (A–H) esté en staging y en producción: así el código viejo nunca
 * corre contra una base sin ellas. El esquema al arrancar (`server/config/ensureSchema.ts`) dejó de crearlas en el mismo cambio.
 *
 * **Se niega a correr** si queda alguna publicación a cotizar o algún trabajo o contrato con pago al terminar: primero hay que terminarlos o
 * borrarlos (en staging, `server/scripts/borrarACotizarDeStaging.ts`; para contar, `server/scripts/contarModalidadesViejas.ts`).
 *
 * El valor 'on_completion' del tipo de pago (si `payments.payment_type` es un ENUM) queda: Postgres no saca valores de un ENUM sin recrear el
 * tipo, y los pagos viejos de ese tipo (si los hubiera) lo siguen usando.
 *
 * Se puede repetir: lo que ya no está no se vuelve a borrar. `down` las vuelve a crear con el valor de siempre ('fixed' y 'escrow').
 */
const COLUMNAS = [
  { tabla: 'jobs', columna: 'pricing_mode', viejo: "pricing_mode = 'quote'", que: 'publicaciones a cotizar', tipo: "VARCHAR(10) NOT NULL DEFAULT 'fixed'" },
  { tabla: 'jobs', columna: 'payment_mode', viejo: "payment_mode <> 'escrow'", que: 'trabajos con pago al terminar', tipo: "VARCHAR(20) NOT NULL DEFAULT 'escrow'" },
  { tabla: 'contracts', columna: 'payment_mode', viejo: "payment_mode <> 'escrow'", que: 'contratos con pago al terminar', tipo: "VARCHAR(20) NOT NULL DEFAULT 'escrow'" },
];

async function existe(sequelize, tabla, columna) {
  const [filas] = await sequelize.query(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = :tabla AND column_name = :columna`,
    { replacements: { tabla, columna } },
  );
  return filas.length > 0;
}

module.exports = {
  async up(queryInterface) {
    const { sequelize } = queryInterface;
    const quedan = [];
    for (const c of COLUMNAS) {
      if (!(await existe(sequelize, c.tabla, c.columna))) continue;
      const [[{ n }]] = await sequelize.query(`SELECT count(*)::int AS n FROM ${c.tabla} WHERE ${c.viejo}`);
      if (n > 0) quedan.push(`${n} ${c.que}`);
    }
    if (quedan.length > 0) {
      throw new Error(
        `No se borran las columnas viejas: quedan ${quedan.join(', ')}. Primero hay que terminarlos o borrarlos ` +
          '(contar con server/scripts/contarModalidadesViejas.ts). No se cambió nada.',
      );
    }
    // Las tres juntas o ninguna (en Postgres los cambios de tabla van dentro de la transacción).
    await sequelize.transaction(async (transaction) => {
      for (const c of COLUMNAS) {
        await sequelize.query(`ALTER TABLE ${c.tabla} DROP COLUMN IF EXISTS ${c.columna}`, { transaction });
      }
    });
  },

  async down(queryInterface) {
    for (const c of COLUMNAS) {
      await queryInterface.sequelize.query(`ALTER TABLE ${c.tabla} ADD COLUMN IF NOT EXISTS ${c.columna} ${c.tipo}`);
    }
  },
};
