'use strict';

/**
 * PRO quitado a mano (pedido del dueño, 2026-12-11: «que respete el quitado a mano siempre»). El barrido que corre el mes de PRO del lanzamiento
 * (`correrElProDeLanzamientoAlLanzamiento`, cada hora) le da PRO a toda cuenta con el beneficio de lanzamiento; sin una marca, un PRO que el equipo quitó
 * a mano volvía solo. Una columna nueva y opcional en `users`: no toca ninguna fila existente (nace vacía). Espejada en server/config/ensureSchema.ts.
 * No es un dato nuevo de la persona (es una decisión del equipo sobre su plan); queda en el registro de auditoría de la acción.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS launch_pro_revoked_at TIMESTAMPTZ');
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('ALTER TABLE users DROP COLUMN IF EXISTS launch_pro_revoked_at');
  },
};
