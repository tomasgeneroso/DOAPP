'use strict';
// Snapshot of only affected tickets; rollback compares exactly the migrated messages,
// refusing to overwrite any later conversation. No live migration is run by this PR.
module.exports = {
  async up(q) {
    await q.sequelize.transaction(async transaction => {
      await q.sequelize.query(`CREATE TABLE IF NOT EXISTS qa006_ticket_messages_backup (
        ticket_id uuid PRIMARY KEY, before_messages jsonb NOT NULL, after_messages jsonb NOT NULL
      )`, { transaction });
      await q.sequelize.query(`INSERT INTO qa006_ticket_messages_backup
        SELECT t.id, t.messages, (
          SELECT jsonb_agg(
            (m - 'sender') || CASE WHEN NOT (m ? 'author') AND m ? 'sender' THEN jsonb_build_object('author', m->'sender') ELSE '{}'::jsonb END
              || CASE WHEN m->>'createdAt' IS NULL THEN jsonb_build_object('createdAt', t.created_at) ELSE '{}'::jsonb END
            ORDER BY ord)
          FROM jsonb_array_elements(t.messages) WITH ORDINALITY AS x(m, ord)
        )
        FROM tickets t WHERE jsonb_typeof(t.messages) = 'array'
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(t.messages) m WHERE m ? 'sender' OR m->>'createdAt' IS NULL)
        ON CONFLICT (ticket_id) DO NOTHING`, { transaction });
      await q.sequelize.query(`UPDATE tickets t SET messages=b.after_messages FROM qa006_ticket_messages_backup b
        WHERE t.id=b.ticket_id AND t.messages=b.before_messages`, { transaction });
    });
  },
  async down(q) {
    await q.sequelize.transaction(async transaction => {
      await q.sequelize.query(`DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM tickets t JOIN qa006_ticket_messages_backup b ON t.id=b.ticket_id WHERE t.messages IS DISTINCT FROM b.after_messages)
        THEN RAISE EXCEPTION 'Ticket modificado después de la migración; rollback requiere revisión manual'; END IF;
      END $$`, { transaction });
      await q.sequelize.query(`UPDATE tickets t SET messages=b.before_messages FROM qa006_ticket_messages_backup b WHERE t.id=b.ticket_id`, { transaction });
      await q.sequelize.query('DROP TABLE qa006_ticket_messages_backup', { transaction });
    });
  },
};
