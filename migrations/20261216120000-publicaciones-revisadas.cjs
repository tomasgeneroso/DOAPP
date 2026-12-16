'use strict';

/**
 * Spec 008, T10: la marca «revisada» de las publicaciones.
 *
 * No hacen falta columnas nuevas: `jobs.reviewed_at` y `jobs.reviewed_by` ya existen (las llena el administrador al aprobar, rechazar o con
 * «marcar revisor» en el panel). Desde la spec 008 una publicación pagada por Mercado Pago se publica sola y queda SIN revisar
 * (`reviewed_at` nulo) hasta que un administrador la mira. Para que esa lista arranque vacía y no con todo lo viejo, esta migración marca como
 * revisadas las publicaciones que ya pasaron por la publicación (abiertas, en curso, terminadas, pausadas o suspendidas).
 *
 * Se rellena con `reviewed_at = created_at` y `reviewed_by` nulo, a propósito: las métricas y el aviso de «sin postulaciones» leen
 * `COALESCE(reviewed_at, created_at)` como el momento de publicación, así que con la fecha de creación ese valor no cambia. Las canceladas no se
 * tocan: las métricas cuentan una cancelada como «llegó a publicarse» cuando tiene `reviewed_at`.
 *
 * `down` deshace exactamente lo que hizo `up` (las filas sin revisor con `reviewed_at` igual a `created_at`). Se puede repetir.
 */
const ESTADOS = `('open', 'in_progress', 'completed', 'paused', 'suspended')`;

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `UPDATE jobs SET reviewed_at = created_at WHERE reviewed_at IS NULL AND reviewed_by IS NULL AND status IN ${ESTADOS}`,
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(
      `UPDATE jobs SET reviewed_at = NULL WHERE reviewed_by IS NULL AND reviewed_at = created_at AND status IN ${ESTADOS}`,
    );
  },
};
