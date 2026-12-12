'use strict';

/**
 * Ronda de la postulación (informe QA 006, QA-006-05). Hay una sola postulación por trabajo y trabajador; volver a postularse la reabre y suma 1 a la
 * ronda. Cada tarjeta del chat guarda su ronda (metadata.ronda): así una tarjeta vieja no puede aceptar, rechazar ni retirar la ronda vigente, y
 * conserva el estado con el que terminó. Las filas existentes quedan en la ronda 1 (no se reescribe el historial). Espejo en server/config/ensureSchema.ts.
 * Aditiva: el código anterior la ignora.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query('ALTER TABLE proposals ADD COLUMN IF NOT EXISTS round INTEGER NOT NULL DEFAULT 1');
  },
  async down(queryInterface) {
    await queryInterface.sequelize.query('ALTER TABLE proposals DROP COLUMN IF EXISTS round');
  },
};
