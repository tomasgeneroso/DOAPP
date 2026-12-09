'use strict';

/**
 * Experiencia laboral y currículum del perfil (pedido del dueño, 2026-12-08: «poder añadir experiencia y currículum descargable para el caso de IT u otros
 * profesionales; esta opción puede configurarse desde un engranaje»). Cuatro columnas nuevas y opcionales en `users`: no tocan ninguna fila existente
 * (la experiencia nace vacía y oculta). Espejadas en server/config/ensureSchema.ts. Política de privacidad 1.7.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_experience JSONB NOT NULL DEFAULT '[]'::jsonb`);
    await queryInterface.sequelize.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS show_experience BOOLEAN NOT NULL DEFAULT false');
    await queryInterface.sequelize.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS cv_file VARCHAR(255)');
    await queryInterface.sequelize.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS cv_uploaded_at TIMESTAMPTZ');
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('ALTER TABLE users DROP COLUMN IF EXISTS cv_uploaded_at');
    await queryInterface.sequelize.query('ALTER TABLE users DROP COLUMN IF EXISTS cv_file');
    await queryInterface.sequelize.query('ALTER TABLE users DROP COLUMN IF EXISTS show_experience');
    await queryInterface.sequelize.query('ALTER TABLE users DROP COLUMN IF EXISTS profile_experience');
  },
};
