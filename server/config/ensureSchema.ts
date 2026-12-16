import type { Sequelize } from 'sequelize-typescript';
import { QueryTypes, type Transaction } from 'sequelize';
import { avisosAlDuenoActivos } from '../services/avisosAlDuenoActivos.js';

/**
 * Idempotent "ensure schema" safety net.
 *
 * Production does NOT run `sequelize.sync()` (see database.ts) — it relies on
 * migrations. When a migration fails to run (drifted queue, deploy without
 * `db:migrate`, etc.) a table/column can be missing and queries crash with
 * `relation "..." does not exist` / `column "..." does not exist`.
 *
 * This runs a curated list of IDEMPOTENT DDL statements on startup so those
 * drift-prone tables/columns are guaranteed to exist, independent of the
 * migration queue. Every statement is `IF NOT EXISTS` (or a no-op when already
 * applied) and wrapped in try/catch, so it is safe to run on every boot and a
 * single failure never blocks the rest.
 *
 * When you add a migration for a NEW table/column that prod must have, mirror it
 * here as an idempotent statement.
 */
/**
 * Se exporta para que un test pueda comprobar que cada sentencia nombra
 * columnas que los modelos realmente esperan.
 *
 * Hace falta porque estas sentencias corren envueltas en try/catch: una que
 * nombra mal una columna no rompe el arranque, sólo imprime un aviso que nadie
 * mira. Así estuvo roto el registro de movimientos de dinero durante días.
 */
export const STATEMENTS: Array<{ label: string; sql: string }> = [
  // --- número de ticket de una secuencia (ver services/numeroDeTicket.ts y la migración 20261025120000) ---
  { label: 'tickets_numero_seq', sql: `CREATE SEQUENCE IF NOT EXISTS tickets_numero_seq` },
  { label: 'quotes_numero_seq', sql: `CREATE SEQUENCE IF NOT EXISTS quotes_numero_seq` },
  { label: 'quotes_numero_seq arranca después del último', sql: `SELECT setval('quotes_numero_seq', GREATEST((SELECT COALESCE(MAX(SUBSTRING(quote_number FROM 5)::bigint), 0) FROM quotes WHERE quote_number ~ '^COT-[0-9]+$'), (SELECT last_value FROM quotes_numero_seq)), true)` },
  { label: 'tickets_numero_seq arranca después del último', sql: `SELECT setval('tickets_numero_seq', GREATEST((SELECT COALESCE(MAX(SUBSTRING(ticket_number FROM 4)::bigint), 0) FROM tickets WHERE ticket_number ~ '^TK-[0-9]+$'), (SELECT last_value FROM tickets_numero_seq)), true)` },
  // --- memberships: precio de lista en euros ---
  { label: 'users.work_categories', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS work_categories TEXT[] NOT NULL DEFAULT '{}'` },
  { label: 'users.work_any_category', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS work_any_category BOOLEAN NOT NULL DEFAULT FALSE` },
  { label: 'users.work_zones', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS work_zones JSONB NOT NULL DEFAULT '[]'::jsonb` },
  { label: 'users.work_radius_km', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS work_radius_km INTEGER` },
  { label: 'users.work_latitude', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS work_latitude DOUBLE PRECISION` },
  { label: 'users.work_longitude', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS work_longitude DOUBLE PRECISION` },
  { label: 'quotes.counter_offer_amount', sql: `ALTER TABLE IF EXISTS quotes ADD COLUMN IF NOT EXISTS counter_offer_amount NUMERIC(12,2)` },
  { label: 'quotes.counter_offer_note', sql: `ALTER TABLE IF EXISTS quotes ADD COLUMN IF NOT EXISTS counter_offer_note TEXT` },
  { label: 'memberships.price_eur', sql: `ALTER TABLE memberships ADD COLUMN IF NOT EXISTS price_eur NUMERIC(10,2)` },
  // --- auditoría: eventos de dinero que no dispara una persona ---
  // Sin esto, logMoneyEvent falla contra la restricción NOT NULL y los
  // movimientos automáticos (contracargos, pagos bloqueados) no se registran.
  // Es justo lo que hay que poder reconstruir cuando se discute plata.
  // OJO: audit_logs es de las pocas tablas SIN `underscored: true`, así que sus
  // columnas son camelCase y en Postgres necesitan comillas dobles. Sin ellas,
  // "performedBy" se lee como performedby y el ALTER no encuentra nada — falla
  // en silencio, que es cómo esto estuvo roto en producción sin que se notara.
  { label: 'audit_logs.performedBy nullable', sql: `ALTER TABLE audit_logs ALTER COLUMN "performedBy" DROP NOT NULL` },
  { label: 'audit_logs.adminRole nullable', sql: `ALTER TABLE audit_logs ALTER COLUMN "adminRole" DROP NOT NULL` },
  { label: 'audit_logs.actor', sql: `ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS actor VARCHAR(60)` },
  { label: 'audit_logs.metadataGz', sql: `ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS "metadataGz" BYTEA` },
  // --- controles sobre el dinero ---
  // Sin fraud_hold_*, una alerta de fraude no puede retener el pago y el escrow
  // se libera solo a las dos horas. Sin banking_info_updated_at no hay
  // enfriamiento y una cuenta tomada se vacía en segundos.
  { label: 'contracts.fraud_hold_at', sql: `ALTER TABLE contracts ADD COLUMN IF NOT EXISTS fraud_hold_at TIMESTAMPTZ` },
  { label: 'contracts.fraud_hold_reason', sql: `ALTER TABLE contracts ADD COLUMN IF NOT EXISTS fraud_hold_reason TEXT` },
  { label: 'contracts.fraud_hold_cleared_at', sql: `ALTER TABLE contracts ADD COLUMN IF NOT EXISTS fraud_hold_cleared_at TIMESTAMPTZ` },
  { label: 'contracts.fraud_hold_cleared_by', sql: `ALTER TABLE contracts ADD COLUMN IF NOT EXISTS fraud_hold_cleared_by UUID` },
  // --- invitaciones de creadores de contenido (ver migración 20261012110000) ---
  { label: 'influencer_invites', sql: `CREATE TABLE IF NOT EXISTS influencer_invites (id UUID PRIMARY KEY, code VARCHAR(24) NOT NULL, batch_id UUID NOT NULL, influencer_name VARCHAR(120) NOT NULL, influencer_handle VARCHAR(160), free_days INTEGER NOT NULL, is_active BOOLEAN NOT NULL DEFAULT TRUE, expires_at TIMESTAMPTZ, redeemed_by_id UUID REFERENCES users(id) ON DELETE SET NULL, redeemed_at TIMESTAMPTZ, benefit_ends_at TIMESTAMPTZ, created_by_id UUID NOT NULL REFERENCES users(id), notes TEXT, deactivated_reason TEXT, deactivated_at TIMESTAMPTZ, deactivated_by_id UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())` },
  { label: 'influencer_invites.code unique', sql: `CREATE UNIQUE INDEX IF NOT EXISTS influencer_invites_code_unique ON influencer_invites (code)` },
  { label: 'contract_change_requests', sql: `CREATE TABLE IF NOT EXISTS contract_change_requests (id UUID PRIMARY KEY, contract_id UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE, requested_by UUID NOT NULL REFERENCES users(id), responded_by UUID REFERENCES users(id), support_ticket_id UUID, type VARCHAR(20) NOT NULL, reason TEXT NOT NULL, status VARCHAR(30) NOT NULL DEFAULT 'pending', new_terms JSONB, responded_at TIMESTAMPTZ, escalated_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())` },
  { label: 'contract_change_requests.contract_id,status', sql: `CREATE INDEX IF NOT EXISTS contract_change_requests_contract_id_status ON contract_change_requests (contract_id, status)` },
  { label: 'contract_change_requests.status', sql: `CREATE INDEX IF NOT EXISTS contract_change_requests_status ON contract_change_requests (status)` },
  { label: 'contract_change_requests.requested_by', sql: `CREATE INDEX IF NOT EXISTS contract_change_requests_requested_by ON contract_change_requests (requested_by)` },
  { label: 'contract_change_requests.created_at', sql: `CREATE INDEX IF NOT EXISTS contract_change_requests_created_at ON contract_change_requests (created_at)` },
  { label: 'contract_change_requests one pending', sql: `CREATE UNIQUE INDEX IF NOT EXISTS contract_change_requests_one_pending ON contract_change_requests (contract_id) WHERE status = 'pending'` },
  // --- cambio «para todo el equipo» (migración 20261205100000) ---
  { label: 'contract_change_requests.team_group_id', sql: `ALTER TABLE contract_change_requests ADD COLUMN IF NOT EXISTS team_group_id UUID` },
  { label: 'contract_change_requests.team_group_id index', sql: `CREATE INDEX IF NOT EXISTS contract_change_requests_team_group_id ON contract_change_requests (team_group_id) WHERE team_group_id IS NOT NULL` },
  // --- experiencia y currículum del perfil (migración 20261208100000) ---
  { label: 'users.profile_experience', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_experience JSONB NOT NULL DEFAULT '[]'::jsonb` },
  { label: 'users.show_experience', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS show_experience BOOLEAN NOT NULL DEFAULT false` },
  { label: 'users.cv_file', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS cv_file VARCHAR(255)` },
  { label: 'users.cv_uploaded_at', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS cv_uploaded_at TIMESTAMPTZ` },
  // El DNI no se repite (si hoy hubiera repetidos, el índice no se crea y la corrida lo anota en el log; nada se borra)
  // El DNI va cifrado con IV al azar (spec 001, H2): la unicidad la da su huella. La migración 20261216100000 borra el índice viejo sobre `dni`.
  { label: 'users.dni_hash column', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS dni_hash VARCHAR(64)` },
  { label: 'users.dni_hash unique', sql: `CREATE UNIQUE INDEX IF NOT EXISTS users_dni_hash_unique ON users (dni_hash) WHERE dni_hash IS NOT NULL` },
  { label: 'influencer_invites.batch_id', sql: `CREATE INDEX IF NOT EXISTS influencer_invites_batch_id ON influencer_invites (batch_id)` },
  { label: 'users.commission_free_until', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS commission_free_until TIMESTAMPTZ` },
  { label: 'users.influencer_invite_id', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS influencer_invite_id UUID` },
  // --- identidad de la persona y unión de cuentas (ver migración 20261106120000) ---
  { label: 'users.identity_key', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS identity_key VARCHAR(64)` },
  { label: 'users.merged_into_id', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS merged_into_id UUID REFERENCES users(id)` },
  { label: 'users.merged_at', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS merged_at TIMESTAMPTZ` },
  { label: 'users.merged_by', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS merged_by UUID` },
  { label: 'users.launch_benefit_granted_at', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS launch_benefit_granted_at TIMESTAMPTZ` },
  { label: 'users.launch_pro_revoked_at', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS launch_pro_revoked_at TIMESTAMPTZ` },
  { label: 'users.tokens_valid_after', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS tokens_valid_after TIMESTAMPTZ` },
  { label: 'users.identity_key index', sql: `CREATE INDEX IF NOT EXISTS users_identity_key ON users (identity_key) WHERE identity_key IS NOT NULL` },
  // --- registro de uso propio para los índices del panel (migración 20261126100000) ---
  { label: 'activity_days', sql: `CREATE TABLE IF NOT EXISTS activity_days (user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, day DATE NOT NULL, platform VARCHAR(10) NOT NULL, sessions INTEGER NOT NULL DEFAULT 1, seconds INTEGER NOT NULL DEFAULT 0, first_seen_at TIMESTAMPTZ NOT NULL, last_seen_at TIMESTAMPTZ NOT NULL, PRIMARY KEY (user_id, day, platform))` },
  { label: 'activity_days.day', sql: `CREATE INDEX IF NOT EXISTS activity_days_day ON activity_days (day)` },
  { label: 'usage_counters', sql: `CREATE TABLE IF NOT EXISTS usage_counters (day DATE NOT NULL, name VARCHAR(40) NOT NULL, total INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, name))` },
  // --- lo que se escribe en el buscador, por día y sin personas (migración 20261210100000) ---
  { label: 'search_terms', sql: `CREATE TABLE IF NOT EXISTS search_terms (day DATE NOT NULL, kind VARCHAR(10) NOT NULL, term VARCHAR(60) NOT NULL, total INTEGER NOT NULL DEFAULT 0, without_results INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, kind, term))` },
  { label: 'search_terms.day', sql: `CREATE INDEX IF NOT EXISTS search_terms_day ON search_terms (day)` },
  // --- invitaciones a postularse (migración 20261210110000) ---
  { label: 'job_invitations', sql: `CREATE TABLE IF NOT EXISTS job_invitations (id UUID PRIMARY KEY, job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, worker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, invited_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())` },
  { label: 'job_invitations una por persona', sql: `CREATE UNIQUE INDEX IF NOT EXISTS job_invitations_una_por_persona ON job_invitations (job_id, worker_id)` },
  { label: 'job_invitations del trabajador', sql: `CREATE INDEX IF NOT EXISTS job_invitations_del_trabajador ON job_invitations (worker_id, created_at)` },
  { label: 'job_invitations de quien invita', sql: `CREATE INDEX IF NOT EXISTS job_invitations_de_quien_invita ON job_invitations (invited_by, created_at)` },
  // --- encuesta de mercado y su regalo (migración 20261205110000) ---
  { label: 'survey_responses', sql: `CREATE TABLE IF NOT EXISTS survey_responses (id UUID PRIMARY KEY, survey_version VARCHAR(10) NOT NULL, answers JSONB NOT NULL, day DATE NOT NULL)` },
  { label: 'survey_responses.day', sql: `CREATE INDEX IF NOT EXISTS survey_responses_day ON survey_responses (day)` },
  { label: 'survey_gifts', sql: `CREATE TABLE IF NOT EXISTS survey_gifts (id UUID PRIMARY KEY, email_key VARCHAR(64) NOT NULL, email VARCHAR(254), code_hash VARCHAR(64) NOT NULL, send_attempts INTEGER NOT NULL DEFAULT 0, sent_at TIMESTAMPTZ, expires_at TIMESTAMPTZ NOT NULL, redeemed_by UUID REFERENCES users(id) ON DELETE SET NULL, redeemed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now())` },
  { label: 'survey_gifts.email_key', sql: `CREATE UNIQUE INDEX IF NOT EXISTS survey_gifts_email_key ON survey_gifts (email_key)` },
  { label: 'survey_gifts.code_hash', sql: `CREATE UNIQUE INDEX IF NOT EXISTS survey_gifts_code_hash ON survey_gifts (code_hash)` },
  { label: 'survey_gifts.one_per_user', sql: `CREATE UNIQUE INDEX IF NOT EXISTS survey_gifts_one_per_user ON survey_gifts (redeemed_by) WHERE redeemed_by IS NOT NULL` },
  // --- momentos importantes (migración 20261126110000) ---
  { label: 'admin_panel_keys', sql: "CREATE TABLE IF NOT EXISTS admin_panel_keys (user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, key_hash VARCHAR(100), stamp VARCHAR(32), failed_attempts INTEGER NOT NULL DEFAULT 0, locked_until TIMESTAMPTZ, reset_code_hash VARCHAR(64), reset_expires_at TIMESTAMPTZ, key_set_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())" },
  { label: 'user_moments', sql: "CREATE TABLE IF NOT EXISTS user_moments (user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, moment_key VARCHAR(80) NOT NULL, seen_at TIMESTAMPTZ NOT NULL, PRIMARY KEY (user_id, moment_key))" },
  // --- tope diario del equipo: la plata que no pasa por payment_actions (migración 20261201100000) ---
  { label: 'team_money_outflows', sql: 'CREATE TABLE IF NOT EXISTS team_money_outflows (id UUID PRIMARY KEY, admin_id UUID NOT NULL, kind VARCHAR(16) NOT NULL, source VARCHAR(32) NOT NULL, reference VARCHAR(160) NOT NULL, amount NUMERIC(14,2) NOT NULL, released_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ NOT NULL)' },
  { label: 'team_money_outflows una por operación', sql: 'CREATE UNIQUE INDEX IF NOT EXISTS team_money_outflows_una_por_operacion ON team_money_outflows (source, reference, admin_id) WHERE released_at IS NULL' },
  { label: 'team_money_outflows cuenta del día', sql: 'CREATE INDEX IF NOT EXISTS team_money_outflows_cuenta_del_dia ON team_money_outflows (admin_id, created_at)' },
  { label: 'before_after_shares', sql: "CREATE TABLE IF NOT EXISTS before_after_shares (id UUID PRIMARY KEY, contract_id UUID NOT NULL UNIQUE REFERENCES contracts(id) ON DELETE CASCADE, proposed_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, status VARCHAR(20) NOT NULL DEFAULT 'pending', photos JSONB NOT NULL, caption VARCHAR(300), answered_by UUID, answered_at TIMESTAMPTZ, post_id UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())" },
  // --- matrícula profesional encriptada (ver migración 20261012100000) ---
  { label: 'users.license_number text', sql: `ALTER TABLE users ALTER COLUMN license_number TYPE TEXT` },
  { label: 'users.license_document_back_url', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS license_document_back_url TEXT` },
  { label: 'users.banking_info_updated_at', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS banking_info_updated_at TIMESTAMPTZ` },
  // Sin esta columna no hay techo contra el que verificar una devolución, y la
  // protección contra devoluciones dobles deja de existir. Se me había pasado
  // espejarla acá cuando escribí su migración.
  { label: 'payments.refunded_amount', sql: `ALTER TABLE payments ADD COLUMN IF NOT EXISTS refunded_amount NUMERIC(12,2) NOT NULL DEFAULT 0` },
  { label: 'payments.processing_fee', sql: `ALTER TABLE payments ADD COLUMN IF NOT EXISTS processing_fee NUMERIC(12,2)` },
  { label: 'payments.net_received_amount', sql: `ALTER TABLE payments ADD COLUMN IF NOT EXISTS net_received_amount NUMERIC(12,2)` },
  { label: 'payments.money_release_date', sql: `ALTER TABLE payments ADD COLUMN IF NOT EXISTS money_release_date TIMESTAMPTZ` },
  // Lo que se le cobro al cliente por procesamiento (sin IVA). Sin esta columna
  // el precio del trabajo no se puede reconstruir desde el pago.
  { label: 'payments.processing_charge', sql: `ALTER TABLE payments ADD COLUMN IF NOT EXISTS processing_charge NUMERIC(12,2)` },
  // De qué TRABAJO es el pago (migración 20261109120000): lo completa el modelo al guardar; permite buscar todo lo de una publicación por cualquier id.
  { label: 'payments.job_id', sql: `ALTER TABLE payments ADD COLUMN IF NOT EXISTS job_id UUID` },
  { label: 'payments.job_id index', sql: `CREATE INDEX IF NOT EXISTS payments_job_id ON payments (job_id) WHERE job_id IS NOT NULL` },
  // Pedidos de reembolso de pagos por transferencia (migración 20261109130000): un solo pedido pendiente por pago.
  { label: 'refund_requests', sql: `CREATE TABLE IF NOT EXISTS refund_requests (id UUID PRIMARY KEY, payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE, requested_by UUID NOT NULL REFERENCES users(id), amount NUMERIC(12,2), reason TEXT NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'pending', destination VARCHAR(10), resolved_amount NUMERIC(12,2), resolved_by UUID REFERENCES users(id), resolved_at TIMESTAMPTZ, resolution_note TEXT, proof_url TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())` },
  { label: 'refund_requests.payment_id', sql: `CREATE INDEX IF NOT EXISTS refund_requests_payment_id ON refund_requests (payment_id)` },
  { label: 'refund_requests.requested_by', sql: `CREATE INDEX IF NOT EXISTS refund_requests_requested_by ON refund_requests (requested_by)` },
  { label: 'refund_requests.status', sql: `CREATE INDEX IF NOT EXISTS refund_requests_status ON refund_requests (status)` },
  // Portafolio del perfil (migración 20261109140000): nunca tuvo migración y en producción daba «relation "portfolio_items" does not exist».
  { label: 'portfolio_items', sql: `CREATE TABLE IF NOT EXISTS portfolio_items (id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, linked_contract UUID REFERENCES contracts(id) ON DELETE SET NULL, linked_job UUID REFERENCES jobs(id) ON DELETE SET NULL, title VARCHAR(100) NOT NULL, description TEXT NOT NULL, category VARCHAR(50) NOT NULL, price NUMERIC(12,2), images TEXT[] DEFAULT ARRAY[]::TEXT[], videos TEXT[] DEFAULT ARRAY[]::TEXT[], documents TEXT[] DEFAULT ARRAY[]::TEXT[], tags VARCHAR(255)[] DEFAULT ARRAY[]::VARCHAR(255)[], completed_at TIMESTAMPTZ, client_name VARCHAR(100), project_duration VARCHAR(100), featured BOOLEAN DEFAULT FALSE, views INTEGER DEFAULT 0, likes UUID[] DEFAULT ARRAY[]::UUID[], contract_rating NUMERIC(3,2), contract_review TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())` },
  { label: 'portfolio_items.user_id+created_at', sql: `CREATE INDEX IF NOT EXISTS portfolio_items_user_id_created_at ON portfolio_items (user_id, created_at)` },
  { label: 'portfolio_items.category+featured', sql: `CREATE INDEX IF NOT EXISTS portfolio_items_category_featured ON portfolio_items (category, featured)` },
  { label: 'portfolio_items.views', sql: `CREATE INDEX IF NOT EXISTS portfolio_items_views ON portfolio_items (views)` },
  { label: 'portfolio_items.featured+created_at', sql: `CREATE INDEX IF NOT EXISTS portfolio_items_featured_created_at ON portfolio_items (featured, created_at)` },
  { label: 'portfolio_items.user_id+category', sql: `CREATE INDEX IF NOT EXISTS portfolio_items_user_id_category ON portfolio_items (user_id, category)` },
  { label: 'refund_requests one pending', sql: `CREATE UNIQUE INDEX IF NOT EXISTS refund_requests_one_pending ON refund_requests (payment_id) WHERE status = 'pending'` },
  // Módulo de correos a usuarios (migración 20261111120000). La columna de baja la lee CADA consulta de usuarios (el modelo la pide siempre): si faltara, nada de usuarios andaría.
  { label: 'users.marketing_emails_unsubscribed_at', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS marketing_emails_unsubscribed_at TIMESTAMPTZ` },
  { label: 'email_templates', sql: `CREATE TABLE IF NOT EXISTS email_templates (id UUID PRIMARY KEY, name VARCHAR(80) NOT NULL, category VARCHAR(20) NOT NULL DEFAULT 'servicio', subject VARCHAR(150) NOT NULL, body TEXT NOT NULL, button_label VARCHAR(40), button_url VARCHAR(300), created_by_id UUID REFERENCES users(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())` },
  { label: 'email_audiences', sql: `CREATE TABLE IF NOT EXISTS email_audiences (id UUID PRIMARY KEY, name VARCHAR(80) NOT NULL, description VARCHAR(300), filters JSONB NOT NULL DEFAULT '{}'::jsonb, created_by_id UUID REFERENCES users(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())` },
  { label: 'email_campaigns', sql: `CREATE TABLE IF NOT EXISTS email_campaigns (id UUID PRIMARY KEY, name VARCHAR(120) NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'draft', category VARCHAR(20) NOT NULL DEFAULT 'servicio', template_id UUID REFERENCES email_templates(id) ON DELETE SET NULL, audience_id UUID REFERENCES email_audiences(id) ON DELETE SET NULL, template_name VARCHAR(80), audience_name VARCHAR(80), subject VARCHAR(150) NOT NULL, body TEXT NOT NULL, button_label VARCHAR(40), button_url VARCHAR(300), filters JSONB NOT NULL DEFAULT '{}'::jsonb, pace VARCHAR(10) NOT NULL DEFAULT 'normal', total_recipients INTEGER NOT NULL DEFAULT 0, sent_count INTEGER NOT NULL DEFAULT 0, failed_count INTEGER NOT NULL DEFAULT 0, skipped_count INTEGER NOT NULL DEFAULT 0, created_by_id UUID REFERENCES users(id) ON DELETE SET NULL, started_at TIMESTAMPTZ, finished_at TIMESTAMPTZ, cancelled_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())` },
  { label: 'email_campaigns.status', sql: `CREATE INDEX IF NOT EXISTS email_campaigns_status ON email_campaigns (status)` },
  { label: 'email_campaign_recipients', sql: `CREATE TABLE IF NOT EXISTS email_campaign_recipients (id UUID PRIMARY KEY, campaign_id UUID NOT NULL REFERENCES email_campaigns(id) ON DELETE CASCADE, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, status VARCHAR(10) NOT NULL DEFAULT 'pending', error VARCHAR(300), sent_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())` },
  { label: 'email_campaign_recipients unique', sql: `CREATE UNIQUE INDEX IF NOT EXISTS email_campaign_recipients_campaign_user ON email_campaign_recipients (campaign_id, user_id)` },
  { label: 'email_campaign_recipients status', sql: `CREATE INDEX IF NOT EXISTS email_campaign_recipients_campaign_status ON email_campaign_recipients (campaign_id, status)` },
  // Parte de un aumento de precio reservada del saldo a favor hasta que se
  // acredita el pago del resto. Se escribia sin columna: se perdia.
  { label: 'jobs.pending_balance_deduction', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS pending_balance_deduction NUMERIC(12,2) NOT NULL DEFAULT 0` },
  // Saldo a favor que volvio de ESTA publicacion cancelada (sirve para reprogramarla pagando con el). Si se retira, baja.
  { label: 'jobs.publication_credit', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS publication_credit NUMERIC(12,2) NOT NULL DEFAULT 0` },
  // La pauso un administrador (estado `paused`): el cron de fechas flexibles no la toca y el dueño la edita y la vuelve a publicar.
  { label: 'jobs.paused_by_admin', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS paused_by_admin BOOLEAN NOT NULL DEFAULT false` },
  // Las fechas de antes de la ultima reprogramacion (el panel de admin muestra de donde viene la fecha nueva).
  { label: 'jobs.rescheduled_from', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS rescheduled_from JSONB` },
  // Un trabajo para varios trabajadores: ¿puede empezar con menos de los pedidos? Lo decide el dueño al crear.
  { label: 'jobs.partial_start_allowed', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS partial_start_allowed BOOLEAN NOT NULL DEFAULT true` },
  // Por donde eligio el cliente que vuelva su plata si se cancela.
  { label: 'jobs.cancellation_refund_preference', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS cancellation_refund_preference VARCHAR(20)` },
  // El cliente pidio cancelar mientras esperaba aprobacion: sale de una cola y entra a otra.
  { label: 'jobs.cancellation_requested_at', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS cancellation_requested_at TIMESTAMPTZ` },
  /**
   * Modo de pago: 'escrow' (con proteccion, el normal) u 'on_completion' (sin
   * retencion, se paga al terminar). Va en las dos tablas a proposito: el
   * contrato copia el modo del trabajo al crearse y no lo mira mas, para que
   * cambiar el modo de una publicacion no le cambie las reglas a mitad de
   * camino a un contrato vivo.
   */
  { label: 'jobs.payment_mode', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(20) NOT NULL DEFAULT 'escrow'` },
  { label: 'contracts.payout_requested_at', sql: `ALTER TABLE contracts ADD COLUMN IF NOT EXISTS payout_requested_at TIMESTAMPTZ` },
  { label: 'contracts.delivery_photos', sql: `ALTER TABLE contracts ADD COLUMN IF NOT EXISTS delivery_photos JSONB NOT NULL DEFAULT '[]'::jsonb` },
  { label: 'contracts.photo_consent_at', sql: `ALTER TABLE contracts ADD COLUMN IF NOT EXISTS photo_consent_at TIMESTAMPTZ` },
  { label: 'contracts.payment_mode', sql: `ALTER TABLE contracts ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(20) NOT NULL DEFAULT 'escrow'` },
  // Vencimiento de la orden de pago al terminar. Una orden abierta para siempre
  // es plata que nadie reclama y un contrato que nunca cierra.
  { label: 'payments.expires_at', sql: `ALTER TABLE payments ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ` },
  /**
   * 'on_completion' como tipo de pago: la orden que se crea cuando el trabajo
   * termina, en el modo sin retencion.
   *
   * Se busca el nombre del tipo en vez de escribirlo: segun como haya quedado
   * la tabla en cada entorno, payment_type puede ser un ENUM de Postgres o un
   * VARCHAR, y un ALTER TYPE sobre un VARCHAR revienta. Si no es un enum, no
   * hay nada que agregar y el bloque no hace nada.
   */
  {
    label: "payments.payment_type += 'on_completion'",
    sql: `
      DO $$
      DECLARE nombre_tipo text;
      BEGIN
        SELECT t.typname INTO nombre_tipo
        FROM pg_type t
        JOIN pg_attribute a ON a.atttypid = t.oid
        JOIN pg_class c ON c.oid = a.attrelid
        WHERE c.relname = 'payments' AND a.attname = 'payment_type' AND t.typtype = 'e';

        IF nombre_tipo IS NOT NULL THEN
          EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', nombre_tipo, 'on_completion');
        END IF;
      END $$;
    `,
  },
  // Los pagos de publicidad como tipo de pago (solo hace algo donde payment_type sea un ENUM; en un VARCHAR no hay nada que agregar).
  {
    label: "payments.payment_type += 'profile_promotion' y 'advertisement'",
    sql: `
      DO $$
      DECLARE nombre_tipo text;
      BEGIN
        SELECT t.typname INTO nombre_tipo
        FROM pg_type t
        JOIN pg_attribute a ON a.atttypid = t.oid
        JOIN pg_class c ON c.oid = a.attrelid
        WHERE c.relname = 'payments' AND a.attname = 'payment_type' AND t.typtype = 'e';

        IF nombre_tipo IS NOT NULL THEN
          EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', nombre_tipo, 'profile_promotion');
          EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', nombre_tipo, 'advertisement');
        END IF;
      END $$;
    `,
  },
  // Registro en pasos: la cuenta existe pero falta verificar la identidad y completar los datos.
  { label: 'users.registration_pending', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS registration_pending BOOLEAN NOT NULL DEFAULT false` },
  // Contratos libres de comisión: se gasta un cupo una sola vez por trabajo.
  { label: 'jobs.commission_free_applied', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS commission_free_applied BOOLEAN NOT NULL DEFAULT false` },
  // Contrato libre de comisión del mes (primeras 1000 cuentas): cuándo se gastó por última vez.
  { label: 'users.free_monthly_used_at', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS free_monthly_used_at TIMESTAMPTZ` },
  { label: 'users.free_monthly_pro_used_at', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS free_monthly_pro_used_at TIMESTAMPTZ` },
  // Una sesión de verificación de Didit pertenece a UNA sola cuenta.
  { label: 'users.didit_session_id único', sql: `CREATE UNIQUE INDEX IF NOT EXISTS users_didit_session_id_unico ON users (didit_session_id) WHERE didit_session_id IS NOT NULL` },
  /**
   * Postularse a un trabajo fallaba en producción con «null value in column "doer_id" of relation "proposals" violates not-null
   * constraint»: la tabla conservaba una columna de un esquema viejo (doer_id, NOT NULL) que el modelo actual (freelancer_id) no
   * escribe. Se vuelven opcionales las columnas heredadas y se rellena doer_id con freelancer_id.
   */
  { label: 'proposals: columnas heredadas sin NOT NULL', sql: `
      DO $$
      DECLARE col record;
      BEGIN
        -- Columnas heredadas de un esquema viejo (por ejemplo doer_id) que el modelo ya no escribe: si siguen NOT NULL sin valor por
        -- defecto, cada propuesta nueva revienta con «null value in column "doer_id" … violates not-null constraint».
        FOR col IN
          SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'proposals'
            AND is_nullable = 'NO' AND column_default IS NULL
            AND column_name NOT IN ('id', 'freelancer_id', 'client_id', 'cover_letter', 'proposed_price', 'estimated_duration', 'status', 'created_at', 'updated_at')
        LOOP
          EXECUTE format('ALTER TABLE proposals ALTER COLUMN %I DROP NOT NULL', col.column_name);
        END LOOP;

        -- Lo que el esquema viejo llamaba doer_id es hoy freelancer_id: las filas que quedaron sin valor lo toman de ahí.
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'proposals' AND column_name = 'doer_id') THEN
          EXECUTE 'UPDATE proposals SET doer_id = freelancer_id WHERE doer_id IS NULL';
        END IF;
      END $$;
    ` },
  // Reclamo directo antes de la disputa: plazo, propuesta de acuerdo, por que escalo, y a que estado vuelve el contrato.
  { label: 'disputes.negotiation_deadline', sql: `ALTER TABLE disputes ADD COLUMN IF NOT EXISTS negotiation_deadline TIMESTAMPTZ` },
  { label: 'disputes.agreement_proposal', sql: `ALTER TABLE disputes ADD COLUMN IF NOT EXISTS agreement_proposal JSONB` },
  { label: 'disputes.escalation_reason', sql: `ALTER TABLE disputes ADD COLUMN IF NOT EXISTS escalation_reason VARCHAR(40)` },
  { label: 'disputes.contract_status_before', sql: `ALTER TABLE disputes ADD COLUMN IF NOT EXISTS contract_status_before VARCHAR(40)` },
  // Un acuerdo aceptado espera a que un admin ejecute la transaccion.
  { label: 'disputes.agreement_accepted_at', sql: `ALTER TABLE disputes ADD COLUMN IF NOT EXISTS agreement_accepted_at TIMESTAMPTZ` },
  { label: 'disputes.agreement_accepted_by', sql: `ALTER TABLE disputes ADD COLUMN IF NOT EXISTS agreement_accepted_by UUID` },
  // Reseña: nota privada que solo lee el reseñado y administracion.
  { label: 'reviews.private_comment', sql: `ALTER TABLE reviews ADD COLUMN IF NOT EXISTS private_comment TEXT` },
  // Escalera de cancelaciones del trabajador.
  { label: 'users.cancellation_mark_until', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS cancellation_mark_until TIMESTAMPTZ` },
  { label: 'users.suspended_from_applying_until', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_from_applying_until TIMESTAMPTZ` },
  // Portafolio: la puntuación que se dejó a cada trabajador al terminar el trabajo.
  { label: 'posts.contract_ratings', sql: `ALTER TABLE posts ADD COLUMN IF NOT EXISTS contract_ratings JSONB NOT NULL DEFAULT '[]'::jsonb` },
  { label: 'portfolio_items.contract_ratings', sql: `ALTER TABLE portfolio_items ADD COLUMN IF NOT EXISTS contract_ratings JSONB NOT NULL DEFAULT '[]'::jsonb` },
  // Trabajos eliminados: se guardan, no se borran (papelera de 30 días para quien publicó; el equipo los ve siempre).
  { label: 'jobs.deleted_at', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ` },
  { label: 'jobs.deleted_by', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS deleted_by UUID` },
  // Quién aceptó cada postulación, pie de las fotos de un trabajo y dirección de destino (2026-11-27).
  { label: 'proposals.approved_by', sql: `ALTER TABLE proposals ADD COLUMN IF NOT EXISTS approved_by VARCHAR(12)` },
  { label: 'proposals.approved_at', sql: `ALTER TABLE proposals ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ` },
  // QA-006-05: ronda de la postulación. Espejo de migrations/20261212100000-ronda-de-la-postulacion.cjs.
  { label: 'proposals.round', sql: `ALTER TABLE proposals ADD COLUMN IF NOT EXISTS round INTEGER NOT NULL DEFAULT 1` },
  { label: 'jobs.image_captions', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS image_captions JSONB NOT NULL DEFAULT '{}'::jsonb` },
  { label: 'jobs.destination', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS destination JSONB` },
  // Pedido de cambio de presupuesto que espera la respuesta de las personas elegidas (2026-11-27).
  { label: 'jobs.budget_change_request', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS budget_change_request JSONB` },
  // Publicaciones de trabajos terminados: a quién se etiquetó.
  { label: 'posts.tagged_users', sql: `ALTER TABLE posts ADD COLUMN IF NOT EXISTS tagged_users JSONB NOT NULL DEFAULT '[]'::jsonb` },
  // --- blog: agent authorship, review gate and answer-engine blocks ---
  { label: 'blog_posts.generated_by', sql: `ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS generated_by VARCHAR(16) NOT NULL DEFAULT 'human'` },
  { label: 'blog_posts.reviewed_by', sql: `ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS reviewed_by UUID` },
  { label: 'blog_posts.reviewed_at', sql: `ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ` },
  { label: 'blog_posts.rejection_reason', sql: `ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS rejection_reason TEXT` },
  { label: 'blog_posts.faq', sql: `ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS faq JSONB NOT NULL DEFAULT '[]'::jsonb` },
  { label: 'blog_posts.key_takeaways', sql: `ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS key_takeaways JSONB NOT NULL DEFAULT '[]'::jsonb` },
  // --- owner-controlled runtime settings + per-action passwords ---
  {
    label: 'app_settings table',
    sql: `CREATE TABLE IF NOT EXISTS app_settings (
      key VARCHAR(64) PRIMARY KEY,
      value JSONB NOT NULL,
      updated_by UUID,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`,
  },
  {
    label: 'action_passwords table',
    sql: `CREATE TABLE IF NOT EXISTS action_passwords (
      action VARCHAR(64) PRIMARY KEY,
      password_hash VARCHAR(255) NOT NULL,
      created_by UUID,
      reset_token_hash VARCHAR(255),
      reset_token_expires TIMESTAMPTZ,
      last_used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`,
  },
  // --- user_analytics table (relation "user_analytics" does not exist) ---
  {
    label: 'user_analytics table',
    sql: `CREATE TABLE IF NOT EXISTS user_analytics (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL,
      profile_views_total INTEGER NOT NULL DEFAULT 0,
      profile_views_unique INTEGER NOT NULL DEFAULT 0,
      profile_views_history JSONB NOT NULL DEFAULT '[]'::jsonb,
      conversations_total INTEGER NOT NULL DEFAULT 0,
      conversations_with_completed_contract INTEGER NOT NULL DEFAULT 0,
      conversation_partners JSONB NOT NULL DEFAULT '[]'::jsonb,
      contracts_total_completed INTEGER NOT NULL DEFAULT 0,
      contracts_total_earnings NUMERIC(12,2) NOT NULL DEFAULT 0,
      contracts_average_rating NUMERIC(3,2) NOT NULL DEFAULT 0,
      contracts_repeat_clients INTEGER NOT NULL DEFAULT 0,
      contracts_success_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
      contracts_average_completion_time NUMERIC(10,2) NOT NULL DEFAULT 0,
      contracts_by_category JSONB NOT NULL DEFAULT '[]'::jsonb,
      contracts_monthly_stats JSONB NOT NULL DEFAULT '[]'::jsonb,
      search_appearances_total INTEGER NOT NULL DEFAULT 0,
      search_clicked_from_search INTEGER NOT NULL DEFAULT 0,
      search_click_through_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
      engagement_proposals_sent INTEGER NOT NULL DEFAULT 0,
      engagement_proposals_accepted INTEGER NOT NULL DEFAULT 0,
      engagement_acceptance_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
      engagement_average_response_time NUMERIC(10,2) NOT NULL DEFAULT 0,
      engagement_jobs_posted INTEGER NOT NULL DEFAULT 0,
      engagement_jobs_completed INTEGER NOT NULL DEFAULT 0,
      peak_activity_most_active_day VARCHAR(20),
      peak_activity_most_active_hour INTEGER,
      peak_activity_most_active_month VARCHAR(20),
      last_calculated TIMESTAMPTZ NOT NULL DEFAULT now(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`,
  },
  { label: 'user_analytics user_id unique index', sql: `CREATE UNIQUE INDEX IF NOT EXISTS user_analytics_user_id_unique ON user_analytics (user_id)` },
  { label: 'user_analytics last_calculated index', sql: `CREATE INDEX IF NOT EXISTS user_analytics_last_calculated ON user_analytics (last_calculated)` },

  // --- jobs.allow_counter_offers ---
  { label: 'jobs.allow_counter_offers', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS allow_counter_offers BOOLEAN NOT NULL DEFAULT true` },

  // --- publicacion a cotizar y pausa por inactividad ---
  { label: 'jobs.pricing_mode', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS pricing_mode VARCHAR(10) NOT NULL DEFAULT 'fixed'` },
  { label: 'jobs.paused_for_inactivity_at', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS paused_for_inactivity_at TIMESTAMPTZ` },
  { label: 'jobs.resumed_at', sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS resumed_at TIMESTAMPTZ` },

  // --- payment_proofs classification / provenance (notas de comprobante) ---
  { label: 'payment_proofs.kind', sql: `ALTER TABLE payment_proofs ADD COLUMN IF NOT EXISTS kind VARCHAR(32) NOT NULL DEFAULT 'client_receipt'` },
  { label: 'payment_proofs.sequence', sql: `ALTER TABLE payment_proofs ADD COLUMN IF NOT EXISTS sequence INTEGER` },
  { label: 'payment_proofs.uploaded_by_role', sql: `ALTER TABLE payment_proofs ADD COLUMN IF NOT EXISTS uploaded_by_role VARCHAR(16)` },
  { label: 'payment_proofs.bank_reference', sql: `ALTER TABLE payment_proofs ADD COLUMN IF NOT EXISTS bank_reference VARCHAR(120)` },
  { label: 'payment_proofs.sender_name', sql: `ALTER TABLE payment_proofs ADD COLUMN IF NOT EXISTS sender_name VARCHAR(160)` },
  { label: 'payment_proofs.sender_document', sql: `ALTER TABLE payment_proofs ADD COLUMN IF NOT EXISTS sender_document VARCHAR(20)` },
  { label: 'payment_proofs.transfer_date', sql: `ALTER TABLE payment_proofs ADD COLUMN IF NOT EXISTS transfer_date DATE` },
  { label: 'payment_proofs bank_reference index', sql: `CREATE INDEX IF NOT EXISTS payment_proofs_bank_reference ON payment_proofs (bank_reference)` },

  // --- payment_proofs: file columns nullable for text-only notes ---
  { label: 'payment_proofs.file_url nullable', sql: `ALTER TABLE payment_proofs ALTER COLUMN file_url DROP NOT NULL` },
  { label: 'payment_proofs.file_type nullable', sql: `ALTER TABLE payment_proofs ALTER COLUMN file_type DROP NOT NULL` },
  { label: 'payment_proofs.file_name nullable', sql: `ALTER TABLE payment_proofs ALTER COLUMN file_name DROP NOT NULL` },

  // --- banned_identities: permanent email+dni history of banned users ---
  {
    label: 'banned_identities table',
    sql: `CREATE TABLE IF NOT EXISTS banned_identities (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      email VARCHAR(255) NOT NULL,
      dni TEXT,
      dni_hash VARCHAR(64),
      user_id UUID,
      name VARCHAR(255),
      reason TEXT NOT NULL,
      banned_by UUID,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`,
  },
  { label: 'banned_identities email index', sql: `CREATE INDEX IF NOT EXISTS banned_identities_email ON banned_identities (email)` },
  { label: 'banned_identities.dni_hash column', sql: `ALTER TABLE banned_identities ADD COLUMN IF NOT EXISTS dni_hash VARCHAR(64)` },
  { label: 'banned_identities dni_hash index', sql: `CREATE INDEX IF NOT EXISTS banned_identities_dni_hash ON banned_identities (dni_hash)` },

  // --- profile credibility ladder: phone verification, selfie, insurance ---
  { label: 'users.phone_verified', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT false` },
  { label: 'users.phone_verified_at', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ` },
  { label: 'users.phone_verification_code', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verification_code VARCHAR(10)` },
  { label: 'users.phone_verification_expires', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verification_expires TIMESTAMPTZ` },
  { label: 'users.selfie_url', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS selfie_url TEXT` },
  { label: 'users.insurance_document_url', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS insurance_document_url TEXT` },
  { label: 'users.insurance_verified', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS insurance_verified BOOLEAN NOT NULL DEFAULT false` },
  { label: 'users.insurance_verification_status', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS insurance_verification_status VARCHAR(20) DEFAULT 'pending'` },
  { label: 'users.insurance_rejected_reason', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS insurance_rejected_reason TEXT` },
  { label: 'users.insurance_verified_by', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS insurance_verified_by UUID` },
  { label: 'users.insurance_verified_at', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS insurance_verified_at TIMESTAMPTZ` },
  { label: 'users.insurance_expires_at', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS insurance_expires_at TIMESTAMPTZ` },

  // --- Didit KYC ---
  { label: 'users.didit_session_id', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS didit_session_id VARCHAR(255)` },
  { label: 'users.kyc_status', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS kyc_status VARCHAR(20)` },
  { label: 'users.kyc_verified_at', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS kyc_verified_at TIMESTAMPTZ` },
  { label: 'users.kyc_data', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS kyc_data JSONB` },
  { label: 'users.kyc_attempts', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS kyc_attempts INTEGER NOT NULL DEFAULT 0` },
  // Reputacion separada por rol (migracion 20260821120000). Las columnas son
  // NOT NULL, asi que si la migracion no corrio la app arranca y revienta en
  // el primer SELECT de users.
  { label: 'users.doer_rating', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS doer_rating NUMERIC(3,2) NOT NULL DEFAULT 0` },
  { label: 'users.client_rating', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS client_rating NUMERIC(3,2) NOT NULL DEFAULT 0` },
  { label: 'users.doer_reviews_count', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS doer_reviews_count INTEGER NOT NULL DEFAULT 0` },
  { label: 'users.client_reviews_count', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS client_reviews_count INTEGER NOT NULL DEFAULT 0` },
  { label: 'users.rating_breakdown', sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS rating_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb` },

  // Puntuacion post-trabajo (migracion 20260820120000).
  { label: 'reviews.reviewed_role', sql: `ALTER TABLE reviews ADD COLUMN IF NOT EXISTS reviewed_role VARCHAR(10)` },
  { label: 'reviews.recommends_app', sql: `ALTER TABLE reviews ADD COLUMN IF NOT EXISTS recommends_app BOOLEAN` },
  { label: 'reviews.source', sql: `ALTER TABLE reviews ADD COLUMN IF NOT EXISTS source VARCHAR(16) NOT NULL DEFAULT 'full'` },

  // Plan de negocio del owner (migracion 20260826120000).
  {
    label: 'business_plans',
    sql: `CREATE TABLE IF NOT EXISTS business_plans (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      slug VARCHAR(60) NOT NULL UNIQUE,
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_by_id UUID REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  // Libro de acciones financieras. El indice parcial es la regla de negocio:
  // un solo resultado terminal por contrato (o se paga, o se devuelve).
  {
    label: 'payment_actions',
    sql: `CREATE TABLE IF NOT EXISTS payment_actions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      contract_id UUID NOT NULL REFERENCES contracts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      payment_id UUID,
      provider VARCHAR(24) NOT NULL,
      action_type VARCHAR(24) NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'CREATED',
      amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
      currency VARCHAR(8) NOT NULL DEFAULT 'ARS',
      external_reference VARCHAR(120),
      idempotency_key VARCHAR(160) NOT NULL UNIQUE,
      request_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      provider_resource_id VARCHAR(120),
      error_detail TEXT,
      executed_by_id UUID,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  {
    label: 'payment_actions.one_terminal_per_contract',
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS payment_actions_one_terminal_per_contract
      ON payment_actions (contract_id)
      WHERE action_type IN ('PAYOUT', 'REFUND_TOTAL', 'REFUND_PARTIAL')
        AND status <> 'FAILED'`,
  },
  // La devolución de un pago que nunca tuvo contrato (migración 20261201110000).
  {
    label: 'payment_actions.contract_id nullable',
    sql: `ALTER TABLE payment_actions ALTER COLUMN contract_id DROP NOT NULL`,
  },
  {
    label: 'payment_actions.una_por_pago_sin_contrato',
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS payment_actions_una_por_pago_sin_contrato
      ON payment_actions (payment_id)
      WHERE contract_id IS NULL AND status <> 'FAILED'`,
  },
  // Un aviso de perfil no trae imagen ni link propios: la tarjeta se arma con
  // los datos del usuario. Sin esto, promocionarse falla con un NOT NULL.
  {
    label: 'advertisements.image_url nullable',
    sql: `ALTER TABLE advertisements ALTER COLUMN image_url DROP NOT NULL`,
  },
  {
    label: 'advertisements.target_url nullable',
    sql: `ALTER TABLE advertisements ALTER COLUMN target_url DROP NOT NULL`,
  },
  // La ampliacion de contrato ahora se cobra antes de aplicarse.
  {
    label: 'contracts.extension_payment_id',
    sql: `ALTER TABLE contracts ADD COLUMN IF NOT EXISTS extension_payment_id UUID`,
  },
  // Control diario del contrato.
  {
    label: 'contracts.daily_log',
    sql: `ALTER TABLE contracts ADD COLUMN IF NOT EXISTS daily_log JSONB NOT NULL DEFAULT '[]'::jsonb`,
  },
  // Cronología de los cambios de las tareas (pedir, aceptar y anotar cambios con alguien elegido).
  { label: 'job_task_changes', sql: "CREATE TABLE IF NOT EXISTS job_task_changes (id UUID PRIMARY KEY, job_id UUID NOT NULL, task_id UUID NOT NULL, kind VARCHAR(10) NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'pending', requested_by UUID NOT NULL, requested_by_role VARCHAR(10) NOT NULL, previous_data JSONB NOT NULL, proposed_data JSONB, reason TEXT, must_answer JSONB NOT NULL DEFAULT '[]'::jsonb, responses JSONB NOT NULL DEFAULT '[]'::jsonb, resolved_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ NOT NULL)" },
  { label: 'job_task_changes por trabajo', sql: 'CREATE INDEX IF NOT EXISTS job_task_changes_por_trabajo ON job_task_changes (job_id, created_at)' },
  { label: 'job_task_changes una pendiente por tarea', sql: "CREATE UNIQUE INDEX IF NOT EXISTS job_task_changes_una_pendiente_por_tarea ON job_task_changes (task_id) WHERE status = 'pending'" },
  // Pedidos de cambio del TRABAJO con alguien elegido (lo acuerdan todas las personas elegidas).
  { label: 'job_changes', sql: "CREATE TABLE IF NOT EXISTS job_changes (id UUID PRIMARY KEY, job_id UUID NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'pending', requested_by UUID NOT NULL, previous_data JSONB NOT NULL, proposed_data JSONB NOT NULL, summary JSONB NOT NULL DEFAULT '[]'::jsonb, must_answer JSONB NOT NULL DEFAULT '[]'::jsonb, responses JSONB NOT NULL DEFAULT '[]'::jsonb, resolved_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ NOT NULL)" },
  { label: 'job_changes por trabajo', sql: 'CREATE INDEX IF NOT EXISTS job_changes_por_trabajo ON job_changes (job_id, created_at)' },
  { label: 'job_changes uno pendiente por trabajo', sql: "CREATE UNIQUE INDEX IF NOT EXISTS job_changes_uno_pendiente_por_trabajo ON job_changes (job_id) WHERE status = 'pending'" },
  // Rendimiento de las promociones de perfil: visitas que vinieron de la tarjeta, rebotes, segundos y mensajes (contadores por día, sin personas).
  {
    label: 'advertisements.visits',
    sql: `ALTER TABLE advertisements ADD COLUMN IF NOT EXISTS visits INTEGER NOT NULL DEFAULT 0`,
  },
  {
    label: 'advertisements.bounces',
    sql: `ALTER TABLE advertisements ADD COLUMN IF NOT EXISTS bounces INTEGER NOT NULL DEFAULT 0`,
  },
  {
    label: 'advertisements.visit_seconds',
    sql: `ALTER TABLE advertisements ADD COLUMN IF NOT EXISTS visit_seconds INTEGER NOT NULL DEFAULT 0`,
  },
  {
    label: 'advertisements.contacts',
    sql: `ALTER TABLE advertisements ADD COLUMN IF NOT EXISTS contacts INTEGER NOT NULL DEFAULT 0`,
  },
];

/**
 * Columnas HEREDADAS de un esquema viejo que el modelo actual ya no escribe.
 *
 * Producción no hace `sync()`: las tablas se crearon con modelos anteriores y conservan columnas que hoy nadie escribe. Si una de ellas sigue `NOT NULL` y sin
 * valor por defecto, cada alta de esa tabla revienta con «null value in column "x" … violates not-null constraint»: así falló `proposals.doer_id` (postularse) y
 * `reviews.reviewee_id` (escribir una reseña después del trabajo). En vez de descubrir una por una, al arrancar se relaja ESA restricción en toda columna que:
 * es `NOT NULL`, no tiene valor por defecto, no es una identidad y NO figura en el modelo de su tabla. Quitar el `NOT NULL` de una columna que nadie escribe no
 * rompe ninguna lectura. Devuelve «tabla.columna» de cada una que relajó.
 */
export async function relajarColumnasHeredadas(sequelize: Sequelize, transaction?: Transaction): Promise<string[]> {
  const relajadas: string[] = [];
  for (const modelo of Object.values(sequelize.models)) {
    try {
      const nombre = modelo.getTableName() as unknown as string | { tableName: string };
      const tabla = typeof nombre === 'string' ? nombre : nombre.tableName;
      const propias = new Set(
        Object.values(modelo.getAttributes()).map((a: any) => String(a.field || a.fieldName)),
      );
      const [filas] = (await sequelize.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = :tabla
            AND is_nullable = 'NO' AND column_default IS NULL
            AND is_identity = 'NO' AND is_generated = 'NEVER'`,
        { replacements: { tabla }, transaction },
      )) as [Array<{ column_name: string }>, unknown];
      for (const { column_name } of filas) {
        if (propias.has(column_name)) continue;
        try {
          await sequelize.query(`ALTER TABLE "${tabla}" ALTER COLUMN "${column_name}" DROP NOT NULL`, { transaction });
          relajadas.push(`${tabla}.${column_name}`);
        } catch (e: any) {
          console.warn(`⚠️  [ensureSchema] no se pudo relajar ${tabla}.${column_name}: ${e?.message}`);
        }
      }
    } catch (e: any) {
      console.warn(`⚠️  [ensureSchema] columnas heredadas: se salteó un modelo: ${e?.message}`);
    }
  }
  return relajadas;
}

export async function ensureCriticalSchema(sequelize: Sequelize): Promise<void> {
  let ok = 0;
  let failed = 0;
  for (const { label, sql } of STATEMENTS) {
    try {
      await sequelize.query(sql);
      ok++;
    } catch (err: any) {
      failed++;
      // Non-fatal: a single statement failing must not block startup or the rest.
      console.warn(`⚠️  [ensureSchema] "${label}" skipped: ${err?.message}`);
    }
  }
  /**
   * Cero exitos con fallos no es "algunos saltados": es la red de seguridad
   * entera sin correr.
   *
   * Hasta acá esto imprimía ✅ igual. Si algún día se llama con la conexión
   * equivocada —o sin conexión, que es como lo descubrí— el arranque diría que
   * todo bien mientras ninguna de las columnas propensas a desfasarse existe,
   * y el error saldría después, en una request, como "column does not exist".
   * Este archivo existe justamente para que eso no pase.
   */
  if (ok === 0 && failed > 0) {
    console.error(
      `❌ ensureCriticalSchema NO aplicó nada: los ${failed} enunciados fallaron. ` +
        'Revisá la conexión a la base antes de seguir: el esquema no está garantizado.',
    );
    return;
  }

  console.log(`✅ ensureCriticalSchema: ${ok} ok${failed ? `, ${failed} skipped` : ''}`);

  // Después de las sentencias (que pueden haber creado columnas): las heredadas que impedirían un alta.
  const relajadas = await relajarColumnasHeredadas(sequelize);
  if (relajadas.length > 0) console.log(`🧹 ensureSchema: columnas heredadas que ya no exigen valor: ${relajadas.join(', ')}`);
}

/**
 * Las tablas de los modelos que NO existen, dado el conjunto de las que sí. Pura: se prueba sin base de datos.
 * `modelos`: nombre de la tabla de cada modelo. Devuelve los que faltan, sin repetir.
 */
export function tablasQueFaltan(modelos: string[], existentes: Set<string>): string[] {
  return [...new Set(modelos)].filter((t) => !existentes.has(t)).sort();
}

/**
 * Crea, a partir de los modelos, las tablas que NO existen en la base (regla del dueño, 2026-11-11: «asegurarse que existan todas las tablas»).
 *
 * Producción no sincroniza los modelos: vive de migraciones. Un modelo agregado sin su migración funciona en desarrollo (donde `sync()` crea la tabla) y rompe en producción
 * con `relation "..." does not exist` (pasó con `portfolio_items`, el portafolio del perfil). Esto es la red de seguridad: al arrancar, cada tabla que falta se crea con
 * `Model.sync()` — que es `CREATE TABLE IF NOT EXISTS` más sus índices —, y NUNCA toca una tabla que ya existe (no altera columnas, no borra nada).
 *
 * Varias pasadas: una tabla puede apuntar con una clave foránea a otra que también falta; se reintenta hasta que no haya nada más para crear. Lo que no se pudo crear
 * se avisa en voz alta (queda faltando y la función que la usa va a fallar). Devuelve las tablas creadas.
 */
export async function crearTablasQueFaltan(sequelize: Sequelize): Promise<{ creadas: string[]; siguenFaltando: string[] }> {
  const nombreDeTabla = (m: { getTableName: () => unknown }): string => {
    const t = m.getTableName() as string | { tableName: string };
    return typeof t === 'string' ? t : t.tableName;
  };
  const modelos = Object.values(sequelize.models) as Array<{ getTableName: () => unknown; sync: () => Promise<unknown> }>;
  // Con `type: SELECT` siempre vuelven filas con nombre (sin él, esta conexión devolvía otra forma y la lista de existentes quedaba vacía: se «creaba» todo).
  // Se mira el catálogo (pg_class), no information_schema: éste solo muestra las tablas sobre las que el usuario tiene algún permiso, y una tabla sin permisos pasaría por «faltante».
  const filas = (await sequelize.query(`SELECT c.relname AS table_name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')`, { type: QueryTypes.SELECT })) as Array<{ table_name: string }>;
  const existentes = new Set(filas.map((f) => String(Array.isArray(f) ? f[0] : f.table_name)));

  const creadas: string[] = [];
  let pendientes = tablasQueFaltan(modelos.map(nombreDeTabla), existentes);
  for (let pasada = 0; pendientes.length > 0 && pasada < 4; pasada++) {
    const antes = pendientes.length;
    for (const tabla of pendientes) {
      const modelo = modelos.find((m) => nombreDeTabla(m) === tabla);
      if (!modelo) continue;
      try {
        await modelo.sync();
        creadas.push(tabla);
        existentes.add(tabla);
      } catch (err: any) {
        // Probablemente apunta a una tabla que todavía no existe: se reintenta en la pasada siguiente.
        if (pasada === 3) console.warn(`⚠️  [ensureSchema] no se pudo crear la tabla ${tabla}: ${err?.message}`);
      }
    }
    pendientes = tablasQueFaltan(pendientes, existentes);
    if (pendientes.length === antes && pasada > 0) break;
  }

  if (creadas.length > 0) console.log(`🧱 ensureSchema: tablas que faltaban y se crearon desde los modelos: ${creadas.join(', ')}`);
  if (pendientes.length > 0) console.error(`❌ ensureSchema: siguen faltando ${pendientes.length} tabla(s): ${pendientes.join(', ')}. Hay que crearlas con una migración.`);
  // Por correo al dueño (una vez por cada conjunto): faltaban tablas (ya se crearon) o siguen faltando (esas sí hay que atender).
  if ((creadas.length > 0 || pendientes.length > 0) && avisosAlDuenoActivos()) {
    void import('../services/avisoAlDueno.js')
      .then((m) =>
        m.avisarAlDuenoPorCorreo(
          pendientes.length > 0
            ? {
                clave: `tablas-faltan:${pendientes.join(',')}`,
                asunto: `Siguen faltando ${pendientes.length} tabla(s) en la base`,
                quePaso: `La app no pudo crear estas tablas de sus modelos: ${pendientes.join(', ')}. Las pantallas que las usan dan error.`,
                queHacer: 'Hay que escribir la migración de cada una (migrations/, con su espejo en ensureSchema) y correr npx sequelize-cli db:migrate.',
              }
            : {
                clave: `tablas-creadas:${creadas.join(',')}`,
                asunto: `Se crearon ${creadas.length} tabla(s) que faltaban en la base`,
                quePaso: `Al arrancar, la app encontró modelos sin su tabla en la base y las creó: ${creadas.join(', ')}. Ya funcionan; es un aviso para que quede escrito.`,
                queHacer: 'Nada urgente. Si querés, agregá su migración para que quede en el historial: sin ella, otra base nueva dependería de este arranque.',
              },
        ),
      )
      .catch(() => undefined);
  }
  return { creadas, siguenFaltando: pendientes };
}
