'use strict';

/**
 * Rendimiento de las promociones de perfil (pedido del dueño, 2026-12-02): además de las vistas y los clics de cada día de promoción, se cuentan las VISITAS al perfil que
 * vinieron de esa tarjeta, cuántas se fueron enseguida (rebote), cuántos segundos se quedaron y cuántas terminaron en un mensaje a la persona. Son contadores por día de
 * promoción, SIN personas (ni ids, ni direcciones de internet): lo dice la Política de Privacidad, punto 1.5. Espejado en server/config/ensureSchema.ts.
 */
module.exports = {
  async up(queryInterface) {
    for (const columna of ['visits', 'bounces', 'visit_seconds', 'contacts']) {
      await queryInterface.sequelize.query(`ALTER TABLE advertisements ADD COLUMN IF NOT EXISTS ${columna} INTEGER NOT NULL DEFAULT 0`);
    }
  },

  async down(queryInterface) {
    for (const columna of ['visits', 'bounces', 'visit_seconds', 'contacts']) {
      await queryInterface.sequelize.query(`ALTER TABLE advertisements DROP COLUMN IF EXISTS ${columna}`);
    }
  },
};
