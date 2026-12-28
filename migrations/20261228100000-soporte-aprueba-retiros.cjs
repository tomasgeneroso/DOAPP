'use strict';

/**
 * Spec 009, T21 (C6): soporte también aprueba y rechaza retiros. Vuelve a aplicar la seguridad por filas de la tanda «dinero» con la política nueva
 * de `withdrawal_requests` (soporte la lee y la actualiza; insertar y borrar siguen igual). Los asientos (`balance_transactions`) no cambian:
 * soporte sigue sin verlos. Idempotente, como 20261017100000-rls-tablas-de-dinero.cjs: si el usuario de la base no puede crear roles, avisa y no
 * frena el deploy.
 */
const { aplicarRls } = require('../server/db/rls.cjs');

const ejecutarCon = (q) => async (sql, escalar) => {
  if (!escalar) return q.query(sql);
  const [filas] = await q.query(sql);
  return !!(filas && filas[0] && filas[0].t);
};

module.exports = {
  async up(queryInterface) {
    try {
      const r = await aplicarRls(ejecutarCon(queryInterface.sequelize), { tandas: ['dinero'] });
      console.log(`[rls] protegidas: ${r.protegidas.join(', ') || '(ninguna)'}`);
    } catch (e) {
      console.warn(`[rls] NO se aplicó (la app sigue como estaba): ${e && e.message}`);
    }
  },

  // Volver atrás: la política anterior, donde soporte no ve ni toca los retiros.
  async down(queryInterface) {
    const q = queryInterface.sequelize;
    const cond = 'app_sistema() OR app_es_admin() OR user_id = app_usuario()';
    await q.query(`DROP POLICY IF EXISTS withdrawal_requests_select ON withdrawal_requests`);
    await q.query(`DROP POLICY IF EXISTS withdrawal_requests_update ON withdrawal_requests`);
    await q.query(`CREATE POLICY withdrawal_requests_select ON withdrawal_requests FOR SELECT USING (${cond})`);
    await q.query(`CREATE POLICY withdrawal_requests_update ON withdrawal_requests FOR UPDATE USING (${cond}) WITH CHECK (${cond})`);
  },
};
