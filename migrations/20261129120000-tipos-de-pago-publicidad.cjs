'use strict';

/**
 * payments.payment_type suma 'profile_promotion' y 'advertisement' (los pagos de publicidad).
 *
 * Según cómo haya quedado la tabla en cada entorno, payment_type puede ser un ENUM de Postgres o un VARCHAR: se busca el tipo y, si no es un ENUM,
 * no hay nada que agregar. Espejado en server/config/ensureSchema.ts.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      DO $$
      DECLARE nombre_tipo text;
      BEGIN
        SELECT t.typname INTO nombre_tipo
        FROM pg_type t
        JOIN pg_attribute a ON a.atttypid = t.oid
        JOIN pg_class c ON c.oid = a.attrelid
        WHERE c.relname = 'payments' AND a.attname = 'payment_type' AND t.typtype = 'e';

        IF nombre_tipo IS NOT NULL THEN
          EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', nombre_tipo, 'profile_promotion');
          EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', nombre_tipo, 'advertisement');
        END IF;
      END $$;
    `);
  },

  // Postgres no permite quitar un valor de un ENUM sin recrear el tipo; un valor de más no molesta.
  async down() {},
};
