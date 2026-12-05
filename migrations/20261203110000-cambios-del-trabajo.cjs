'use strict';

/**
 * job_changes: los pedidos de cambio del trabajo con alguien elegido (pedido del dueño, 2026-12-03). Quien contrató pide cambiar descripción, lugar y demás lo acordado y tienen que aceptar
 * todas las personas elegidas; cada pedido deja una fila (cronología). No toca ninguna fila existente. Espejado en server/config/ensureSchema.ts.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE IF NOT EXISTS job_changes (
        id UUID PRIMARY KEY,
        job_id UUID NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'pending',
        requested_by UUID NOT NULL,
        previous_data JSONB NOT NULL,
        proposed_data JSONB NOT NULL,
        summary JSONB NOT NULL DEFAULT '[]'::jsonb,
        must_answer JSONB NOT NULL DEFAULT '[]'::jsonb,
        responses JSONB NOT NULL DEFAULT '[]'::jsonb,
        resolved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      );
    `);
    await queryInterface.sequelize.query('CREATE INDEX IF NOT EXISTS job_changes_por_trabajo ON job_changes (job_id, created_at)');
    await queryInterface.sequelize.query("CREATE UNIQUE INDEX IF NOT EXISTS job_changes_uno_pendiente_por_trabajo ON job_changes (job_id) WHERE status = 'pending'");
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS job_changes');
  },
};
