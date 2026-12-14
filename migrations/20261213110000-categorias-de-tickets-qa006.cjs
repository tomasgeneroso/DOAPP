'use strict';
// Equivalencias aprobadas por el dueño 13/12/2026.
// Copia exacta de la categoría original por UUID; los conteos se informan al desplegar.
module.exports = {
  async up(q) {
    await q.sequelize.transaction(async transaction => {
      await q.sequelize.query(`CREATE TABLE IF NOT EXISTS qa006_ticket_category_backup (
        ticket_id uuid PRIMARY KEY, original_category varchar(30) NOT NULL, new_category varchar(30) NOT NULL
      )`, { transaction });
      await q.sequelize.query(`INSERT INTO qa006_ticket_category_backup
        SELECT id, category, CASE category WHEN 'technical' THEN 'support' WHEN 'billing' THEN 'payment'
          WHEN 'account' THEN 'support' WHEN 'general' THEN 'other' END
        FROM tickets WHERE category IN ('technical','billing','account','general')
        ON CONFLICT (ticket_id) DO NOTHING`, { transaction });
      const [counts] = await q.sequelize.query(`WITH changed AS (
        UPDATE tickets t SET category=b.new_category FROM qa006_ticket_category_backup b
        WHERE t.id=b.ticket_id AND t.category=b.original_category RETURNING b.original_category,b.new_category
      ) SELECT mapping.original_category,mapping.new_category,count(changed.original_category)::integer AS changed
        FROM (VALUES ('technical','support'),('billing','payment'),('account','support'),('general','other')) mapping(original_category,new_category)
        LEFT JOIN changed USING(original_category,new_category) GROUP BY 1,2 ORDER BY 1`, { transaction });
      console.log('[QA006 categorías migradas]', JSON.stringify(counts));
    });
  },
  async down(q) {
    await q.sequelize.transaction(async transaction => {
      await q.sequelize.query(`DO $$ BEGIN
        IF EXISTS(SELECT 1 FROM tickets t JOIN qa006_ticket_category_backup b ON t.id=b.ticket_id WHERE t.category IS DISTINCT FROM b.new_category)
        THEN RAISE EXCEPTION 'Categoría modificada luego de migración; rollback requiere revisión manual'; END IF;
      END $$`, { transaction });
      await q.sequelize.query(`UPDATE tickets t SET category=b.original_category FROM qa006_ticket_category_backup b WHERE t.id=b.ticket_id`, { transaction });
      await q.sequelize.query('DROP TABLE qa006_ticket_category_backup', { transaction });
    });
  }
};
