'use strict';

/**
 * Encuesta de mercado de DOAPP (pedido del 2026-12-05):
 *  - survey_responses: las respuestas, SIN correo, SIN dirección de internet y con el día (no la hora) para que no se puedan unir a nadie;
 *  - survey_gifts: el regalo por terminar la encuesta (una publicación libre de comisión, uso único). Guarda el código como huella, una huella del correo para no repetir el regalo,
 *    el correo mientras haga falta para mandarlo (se borra al canjear o vencer) y quién lo canjeó (a lo sumo UN regalo por cuenta).
 * Espejo en server/config/ensureSchema.ts. Aditiva: el código anterior las ignora.
 */
module.exports = {
  async up(queryInterface) {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q(
      `CREATE TABLE IF NOT EXISTS survey_responses (id UUID PRIMARY KEY, survey_version VARCHAR(10) NOT NULL, answers JSONB NOT NULL, day DATE NOT NULL)`,
    );
    await q('CREATE INDEX IF NOT EXISTS survey_responses_day ON survey_responses (day)');
    await q(
      `CREATE TABLE IF NOT EXISTS survey_gifts (id UUID PRIMARY KEY, email_key VARCHAR(64) NOT NULL, email VARCHAR(254), code_hash VARCHAR(64) NOT NULL, send_attempts INTEGER NOT NULL DEFAULT 0, sent_at TIMESTAMPTZ, expires_at TIMESTAMPTZ NOT NULL, redeemed_by UUID REFERENCES users(id) ON DELETE SET NULL, redeemed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
    );
    await q('CREATE UNIQUE INDEX IF NOT EXISTS survey_gifts_email_key ON survey_gifts (email_key)');
    await q('CREATE UNIQUE INDEX IF NOT EXISTS survey_gifts_code_hash ON survey_gifts (code_hash)');
    // A lo sumo un regalo de la encuesta por cuenta: dos canjes seguidos de la misma persona no suman dos.
    await q('CREATE UNIQUE INDEX IF NOT EXISTS survey_gifts_one_per_user ON survey_gifts (redeemed_by) WHERE redeemed_by IS NOT NULL');
  },
  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS survey_gifts');
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS survey_responses');
  },
};
