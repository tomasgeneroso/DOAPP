'use strict';

/**
 * Lo que la gente escribe en el buscador, agrupado por día y SIN personas (decisión del dueño, 2026-12-10; Política de privacidad 1.8): una fila por (día, tipo, texto) con
 * cuántas veces se buscó y cuántas no encontró nada. Espejo en server/config/ensureSchema.ts. Aditiva: el código anterior la ignora.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      'CREATE TABLE IF NOT EXISTS search_terms (day DATE NOT NULL, kind VARCHAR(10) NOT NULL, term VARCHAR(60) NOT NULL, total INTEGER NOT NULL DEFAULT 0, without_results INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, kind, term))',
    );
    await queryInterface.sequelize.query('CREATE INDEX IF NOT EXISTS search_terms_day ON search_terms (day)');
  },
  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS search_terms');
  },
};
