'use strict';

/**
 * job_task_changes: la cronología de los cambios de las tareas de un trabajo (pedido del dueño, 2026-12-03). Con alguien elegido, cambiar o quitar una tarea se PIDE y lo acepta la otra
 * parte; sin nadie elegido se hace directo. Cada cambio deja una fila con cómo era la tarea. No toca ninguna fila existente. Espejado en server/config/ensureSchema.ts.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE IF NOT EXISTS job_task_changes (
        id UUID PRIMARY KEY,
        job_id UUID NOT NULL,
        task_id UUID NOT NULL,
        kind VARCHAR(10) NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'pending',
        requested_by UUID NOT NULL,
        requested_by_role VARCHAR(10) NOT NULL,
        previous_data JSONB NOT NULL,
        proposed_data JSONB,
        reason TEXT,
        must_answer JSONB NOT NULL DEFAULT '[]'::jsonb,
        responses JSONB NOT NULL DEFAULT '[]'::jsonb,
        resolved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      );
    `);
    await queryInterface.sequelize.query('CREATE INDEX IF NOT EXISTS job_task_changes_por_trabajo ON job_task_changes (job_id, created_at)');
    await queryInterface.sequelize.query("CREATE UNIQUE INDEX IF NOT EXISTS job_task_changes_una_pendiente_por_tarea ON job_task_changes (task_id) WHERE status = 'pending'");
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS job_task_changes');
  },
};
