'use strict';

/**
 * contract_change_requests.team_group_id: el cambio «para todo el equipo» (pedido del dueño, 2026-12-05). Quien contrató marca «cambiar para todo el equipo» y se crea una solicitud por cada
 * contrato del trabajo, todas con el mismo grupo: el cambio se aplica a todos juntos cuando aceptan TODAS las personas del equipo, y si una rechaza no se aplica a nadie. Sin la marca cada
 * solicitud es de un solo trabajador, como siempre. Columna nueva y opcional: no toca ninguna fila existente. Espejada en server/config/ensureSchema.ts.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query('ALTER TABLE contract_change_requests ADD COLUMN IF NOT EXISTS team_group_id UUID');
    await queryInterface.sequelize.query('CREATE INDEX IF NOT EXISTS contract_change_requests_team_group_id ON contract_change_requests (team_group_id) WHERE team_group_id IS NOT NULL');
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS contract_change_requests_team_group_id');
    await queryInterface.sequelize.query('ALTER TABLE contract_change_requests DROP COLUMN IF EXISTS team_group_id');
  },
};
