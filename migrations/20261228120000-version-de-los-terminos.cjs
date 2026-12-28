'use strict';

/**
 * Spec 009, T27 (R5): la versión de los Términos que aceptó cada cuenta. Admite nulos: las cuentas que ya existían quedan sin versión y aceptan la
 * vigente al entrar. Las nuevas la reciben al registrarse (valor por defecto del modelo). Espejo en server/config/ensureSchema.ts. Aditiva: el código
 * anterior la ignora. Se puede repetir.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_version VARCHAR(20)');
  },
  async down(queryInterface) {
    await queryInterface.sequelize.query('ALTER TABLE users DROP COLUMN IF EXISTS terms_version');
  },
};
