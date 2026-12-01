'use strict';

/**
 * payment_actions admite la devolución de un pago que nunca tuvo contrato (una publicación sin nadie elegido): contract_id puede quedar vacío y
 * entonces la ata el pago, con una sola operación viva por pago. No toca ninguna fila. Espejado en server/config/ensureSchema.ts.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query('ALTER TABLE payment_actions ALTER COLUMN contract_id DROP NOT NULL');
    await queryInterface.sequelize.query(
      "CREATE UNIQUE INDEX IF NOT EXISTS payment_actions_una_por_pago_sin_contrato ON payment_actions (payment_id) WHERE contract_id IS NULL AND status <> 'FAILED'",
    );
  },

  // La columna vuelve a ser obligatoria solo si no hay ninguna devolución sin contrato anotada: esas filas son el rastro de plata que salió.
  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS payment_actions_una_por_pago_sin_contrato');
    await queryInterface.sequelize.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM payment_actions WHERE contract_id IS NULL) THEN
          ALTER TABLE payment_actions ALTER COLUMN contract_id SET NOT NULL;
        END IF;
      END $$;
    `);
  },
};
