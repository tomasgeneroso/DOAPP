'use strict';

/**
 * team_money_outflows: la plata que sale por la mano de una persona del equipo y no pasa por payment_actions (completar un retiro, reembolsar una
 * transferencia, aprobar una cancelación). El tope diario del rol suma estas filas. Espejado en server/config/ensureSchema.ts.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE IF NOT EXISTS team_money_outflows (
        id UUID PRIMARY KEY,
        admin_id UUID NOT NULL,
        kind VARCHAR(16) NOT NULL,
        source VARCHAR(32) NOT NULL,
        reference VARCHAR(160) NOT NULL,
        amount NUMERIC(14,2) NOT NULL,
        released_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      );
    `);
    await queryInterface.sequelize.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS team_money_outflows_una_por_operacion ON team_money_outflows (source, reference, admin_id) WHERE released_at IS NULL',
    );
    await queryInterface.sequelize.query('CREATE INDEX IF NOT EXISTS team_money_outflows_cuenta_del_dia ON team_money_outflows (admin_id, created_at)');
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS team_money_outflows');
  },
};
