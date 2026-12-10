'use strict';

/**
 * Invitaciones a postularse (pedido del dueño, 2026-12-10): quien publicó un trabajo invita a una persona que podría hacerlo (carrusel «Personas que podrían hacer este trabajo»).
 * Una fila por (trabajo, persona invitada): es lo que impide invitar dos veces, lo que muestra «Invitado» en el carrusel y lo que cuenta los topes del día. Se borra con el trabajo
 * o con cualquiera de las dos cuentas (Política de privacidad 1.8). Espejo en server/config/ensureSchema.ts. Aditiva: el código anterior la ignora.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      'CREATE TABLE IF NOT EXISTS job_invitations (id UUID PRIMARY KEY, job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, worker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, invited_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())',
    );
    await queryInterface.sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS job_invitations_una_por_persona ON job_invitations (job_id, worker_id)');
    await queryInterface.sequelize.query('CREATE INDEX IF NOT EXISTS job_invitations_del_trabajador ON job_invitations (worker_id, created_at)');
    await queryInterface.sequelize.query('CREATE INDEX IF NOT EXISTS job_invitations_de_quien_invita ON job_invitations (invited_by, created_at)');
  },
  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS job_invitations');
  },
};
