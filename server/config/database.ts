// PRIMERO: la hora de Argentina (los scripts entran por acá).
import './horaArgentina.js';
import 'reflect-metadata';
import { config } from 'dotenv';
import { Sequelize } from 'sequelize-typescript';
import { instalarRls } from '../db/contextoRls.js';
import { verificarBaseDeStaging } from './guardaDeStaging.js';

// CRITICAL: Load .env FIRST before anything else
// This ensures all environment variables are available when Sequelize initializes
config();

// Staging con la base de producción: no arranca (ver guardaDeStaging.ts)
verificarBaseDeStaging();

// Load test env if needed
if (process.env.NODE_ENV === 'test' && !process.env.DB_PASSWORD) {
  config({ path: '.env.test' });
}

/**
 * PostgreSQL Database Configuration
 *
 * Configuración de Sequelize para PostgreSQL con soporte para:
 * - Connection pooling
 * - SSL en producción
 * - Logging en desarrollo
 * - Retry logic
 * - Timezone UTC
 */

const isProduction = process.env.NODE_ENV === 'production';

// Ensure password is ALWAYS a string (critical for PostgreSQL SASL auth)
const dbPassword = String(process.env.DB_PASSWORD || '');

export const sequelize = new Sequelize({
  dialect: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME || 'doapp',
  username: process.env.DB_USER || 'postgres',
  password: dbPassword,

  // Connection pool configuration
  pool: {
    max: parseInt(process.env.DB_POOL_MAX || '20'),
    min: parseInt(process.env.DB_POOL_MIN || '5'),
    acquire: parseInt(process.env.DB_POOL_ACQUIRE || '30000'),
    idle: parseInt(process.env.DB_POOL_IDLE || '10000'),
  },

  // Logging - solo mostrar en caso de error
  logging: false,

  // SSL Configuration for production
  dialectOptions: {
    ssl: process.env.DB_SSL === 'true' ? {
      require: true,
      rejectUnauthorized: false,
    } : false,
    // Force UTF-8 client encoding to prevent garbled characters (ñ, tildes)
    client_encoding: 'UTF8',
  },

  // Timezone
  // La sesión de la base cuenta los días («::date», «date_trunc») en hora argentina. Lo guardado es el instante exacto (todas las columnas son
  // «con zona»): cambiar esto no corre ningún dato.
  timezone: 'America/Argentina/Buenos_Aires',

  // Retry configuration
  retry: {
    max: 3,
    match: [
      /SequelizeConnectionError/,
      /SequelizeConnectionRefusedError/,
      /SequelizeHostNotFoundError/,
      /SequelizeHostNotReachableError/,
      /SequelizeInvalidConnectionError/,
      /SequelizeConnectionTimedOutError/,
    ],
  },

  // Define models directory
  // NOTE: Models are registered in models/sql/index.ts instead
  models: [],

  // Benchmarking
  benchmark: !isProduction,
});

// Row Level Security: el gancho que le dice a la base quién pide, cada vez que una conexión sale del pool. No hace nada hasta que
// `activarRls()` se llama (ver server/index.ts y server/db/contextoRls.ts).
instalarRls(sequelize);

/**
 * Initialize database connection
 */
export async function initDatabase() {
  try {
    // Register models
    await registerModels();

    await sequelize.authenticate();
    console.log('✅ PostgreSQL connection established successfully');

    // Idempotent safety net: guarantee drift-prone tables/columns exist even when
    // a migration didn't run (production doesn't sync — it relies on migrations).
    try {
      const { ensureCriticalSchema } = await import('./ensureSchema.js');
      await ensureCriticalSchema(sequelize);
    } catch (err: any) {
      console.warn('⚠️  ensureCriticalSchema failed (non-fatal):', err?.message);
    }

    // Producción no sincroniza los modelos: una tabla que ninguna migración creó (un modelo agregado sin su migración) rompía con «relation does not exist». Se crean
    // desde los modelos SOLO las que faltan; nunca se toca una tabla existente. En desarrollo y pruebas lo hace `sync()` (más abajo).
    if (isProduction) {
      try {
        const { crearTablasQueFaltan } = await import('./ensureSchema.js');
        await crearTablasQueFaltan(sequelize);
      } catch (err: any) {
        console.warn('⚠️  crearTablasQueFaltan failed (non-fatal):', err?.message);
      }
    }

    // Matrícula profesional: encripta lo que quedó guardado en claro antes de que el cifrado existiera (número y archivos).
    // Idempotente (lo ya encriptado no se toca) y no fatal: un problema se informa pero no impide arrancar.
    try {
      const { encriptarMatriculasExistentes } = await import('../services/matricula.js');
      const r = await encriptarMatriculasExistentes();
      if (r.numeros || r.archivos || r.errores) {
        console.log(`🔐 Matrículas: ${r.numeros} números y ${r.archivos} archivos encriptados${r.errores ? `, ${r.errores} con problemas` : ''}`);
      }
    } catch (err: any) {
      console.warn('⚠️  No se pudo encriptar lo anterior de las matrículas (no fatal):', err?.message);
    }

    // Spec 001, H2: cifra los DNI que quedaron en claro y completa su huella. Idempotente; un problema se informa pero no impide arrancar
    // (el modelo lee igual lo que todavía está en claro). Va DESPUÉS de crear las tablas en desarrollo: por eso corre también tras el sync.
    const cifrarDnis = async () => {
      try {
        const { cifrarDnisExistentes } = await import('../services/dniExistentes.js');
        const r = await cifrarDnisExistentes();
        if (r.cifrados || r.huellas || r.choques.length) {
          console.log(`🔐 DNI: ${r.cifrados} cifrados, ${r.huellas} huellas${r.choques.length ? `; ${r.choques.length} con el mismo DNI que otra cuenta (sin huella, revisar): ${r.choques.join(', ')}` : ''}`);
        }
      } catch (err: any) {
        console.warn('⚠️  No se pudieron cifrar los DNI existentes (no fatal):', err?.message);
      }
    };
    if (isProduction) await cifrarDnis();

    // Sync models in development (use migrations in production)
    if (!isProduction) {
      await sequelize.sync({ force: false, alter: false });
      console.log('✅ Database models synchronized');
      await cifrarDnis();
    }

    return sequelize;
  } catch (error) {
    console.error('❌ Unable to connect to PostgreSQL database:', error);
    throw error;
  }
}

/**
 * Register all models with Sequelize. Exportada para los scripts de solo lectura (spec 009, T8): registran los modelos sin lo que hace
 * `initDatabase` al arrancar el servidor (completar el esquema, cifrar lo que quedó en claro, sincronizar), que escribe en la base.
 */
export async function registerModels() {
  // Import all models
  const { default: User } = await import('../models/sql/User.model.js');
  const { default: Job } = await import('../models/sql/Job.model.js');
  const { JobTask } = await import('../models/sql/JobTask.model.js');
  const { default: Contract } = await import('../models/sql/Contract.model.js');
  const { default: Payment } = await import('../models/sql/Payment.model.js');
  const { default: Proposal } = await import('../models/sql/Proposal.model.js');
  const { default: Review } = await import('../models/sql/Review.model.js');
  const { default: ChatMessage } = await import('../models/sql/ChatMessage.model.js');
  const { default: Conversation } = await import('../models/sql/Conversation.model.js');
  const { default: Notification } = await import('../models/sql/Notification.model.js');
  const { default: Dispute } = await import('../models/sql/Dispute.model.js');
  const { default: Ticket } = await import('../models/sql/Ticket.model.js');
  const { default: Portfolio } = await import('../models/sql/Portfolio.model.js');
  const { default: Role } = await import('../models/sql/Role.model.js');
  const { default: ContractChangeRequest } = await import('../models/sql/ContractChangeRequest.model.js');
  const { ContractCancellationRequest } = await import('../models/sql/ContractCancellationRequest.model.js');
  const { RefundRequest } = await import('../models/sql/RefundRequest.model.js');
  const { default: Membership } = await import('../models/sql/Membership.model.js');
  const { default: Referral } = await import('../models/sql/Referral.model.js');
  const { default: BalanceTransaction } = await import('../models/sql/BalanceTransaction.model.js');
  const { default: WithdrawalRequest } = await import('../models/sql/WithdrawalRequest.model.js');
  const { default: RefreshToken } = await import('../models/sql/RefreshToken.model.js');
  const { default: PasswordResetToken } = await import('../models/sql/PasswordResetToken.model.js');
  const { LoginDevice } = await import('../models/sql/LoginDevice.model.js');
  const { default: Advertisement } = await import('../models/sql/Advertisement.model.js');
  const { default: Promoter } = await import('../models/sql/Promoter.model.js');
  const { default: UserAnalytics } = await import('../models/sql/UserAnalytics.model.js');
  const { ConsentLog } = await import('../models/sql/ConsentLog.model.js');
  const { DataAccessLog } = await import('../models/sql/DataAccessLog.model.js');
  const { AuditLog } = await import('../models/sql/AuditLog.model.js');
  const { MatchingCode } = await import('../models/sql/MatchingCode.model.js');
  const { ContractNegotiation } = await import('../models/sql/ContractNegotiation.model.js');
  const { Post } = await import('../models/sql/Post.model.js');
  const { PostComment } = await import('../models/sql/PostComment.model.js');
  const { BlogPost } = await import('../models/sql/BlogPost.model.js');
  const { ContactMessage } = await import('../models/sql/ContactMessage.model.js');
  const { default: PaymentProof } = await import('../models/sql/PaymentProof.model.js');
  const { FamilyCode } = await import('../models/sql/FamilyCode.model.js');
  const { EmailTemplate } = await import('../models/sql/EmailTemplate.model.js');
  const { EmailAudience } = await import('../models/sql/EmailAudience.model.js');
  const { EmailCampaign } = await import('../models/sql/EmailCampaign.model.js');
  const { EmailCampaignRecipient } = await import('../models/sql/EmailCampaignRecipient.model.js');
  const { InfluencerInvite } = await import('../models/sql/InfluencerInvite.model.js');
  const { Invoice } = await import('../models/sql/Invoice.model.js');
  const { Quote } = await import('../models/sql/Quote.model.js');
  const { BlacklistEntry } = await import('../models/sql/BlacklistEntry.model.js');
  const { BannedIdentity } = await import('../models/sql/BannedIdentity.model.js');
  const ModuleConfig = (await import('../models/sql/ModuleConfig.model.js')).default;
  const { AppSetting } = await import('../models/sql/AppSetting.model.js');
  const { ActionPassword } = await import('../models/sql/ActionPassword.model.js');
  const { BusinessPlan } = await import('../models/sql/BusinessPlan.model.js');
  const { PaymentAction } = await import('../models/sql/PaymentAction.model.js');
  const { TeamMoneyOutflow } = await import('../models/sql/TeamMoneyOutflow.model.js');
  const { JobTaskChange } = await import('../models/sql/JobTaskChange.model.js');
  const { JobChange } = await import('../models/sql/JobChange.model.js');
  const { ActivityDay } = await import('../models/sql/ActivityDay.model.js');
  const { UsageCounter } = await import('../models/sql/UsageCounter.model.js');
  const { SearchTerm } = await import('../models/sql/SearchTerm.model.js');
  const { JobInvitation } = await import('../models/sql/JobInvitation.model.js');
  const { UserMoment } = await import('../models/sql/UserMoment.model.js');
  const { AdminPanelKey } = await import('../models/sql/AdminPanelKey.model.js');
  const { BeforeAfterShare } = await import('../models/sql/BeforeAfterShare.model.js');
  const { SurveyResponse } = await import('../models/sql/SurveyResponse.model.js');
  const { SurveyGift } = await import('../models/sql/SurveyGift.model.js');

  // Add models to sequelize
  sequelize.addModels([
    User,
    Job,
    JobTask,
    Contract,
    Payment,
    PaymentProof,
    Proposal,
    Review,
    ChatMessage,
    Conversation,
    Notification,
    Dispute,
    Ticket,
    Portfolio,
    Role,
    ContractChangeRequest,
    ContractCancellationRequest,
    RefundRequest,
    Membership,
    Referral,
    BalanceTransaction,
    WithdrawalRequest,
    RefreshToken,
    PasswordResetToken,
    LoginDevice,
    Advertisement,
    Promoter,
    UserAnalytics,
    ConsentLog,
    DataAccessLog,
    AuditLog,
    MatchingCode,
    ContractNegotiation,
    Post,
    PostComment,
    BlogPost,
    ContactMessage,
    FamilyCode,
    EmailTemplate,
    EmailAudience,
    EmailCampaign,
    EmailCampaignRecipient,
    InfluencerInvite,
    Invoice,
    Quote,
    BlacklistEntry,
    BannedIdentity,
    ModuleConfig,
    AppSetting,
    ActionPassword,
    BusinessPlan,
    PaymentAction,
    TeamMoneyOutflow,
    JobTaskChange,
    JobChange,
    ActivityDay,
    UsageCounter,
    SearchTerm,
    JobInvitation,
    UserMoment,
    AdminPanelKey,
    BeforeAfterShare,
    SurveyResponse,
    SurveyGift,
  ]);

  normalizeIndexFields();

  // Una cuenta nueva acepta las políticas vigentes al registrarse: nace con el último cambio marcado como visto y no recibe el cartel. Se anota DESPUÉS de
  // confirmar el alta (si fallara dentro de la transacción, Postgres la anularía entera) y nunca la frena.
  const { cambioVigente, claveDelCambio } = await import('../../shared/legal/cambiosDePoliticas.js');
  User.addHook('afterCreate', 'politicasVigentesVistas', (usuario: any, opciones: any) => {
    const anotar = () =>
      UserMoment.bulkCreate([{ userId: usuario.id, momentKey: claveDelCambio(cambioVigente().version), seenAt: new Date() }] as any, { ignoreDuplicates: true })
        .then(() => undefined)
        .catch((e: any) => console.error('No se pudo marcar el cambio de políticas de una cuenta nueva:', e?.message));
    if (opciones?.transaction) opciones.transaction.afterCommit(anotar);
    else return anotar();
    return undefined;
  });
}

/**
 * Map index field names from model attribute names to their real DB column names.
 *
 * sequelize-typescript's `@Index` decorator records the camelCase *attribute*
 * name, but with `underscored: true` the actual column is snake_case. On a fresh
 * `sync()` this emits e.g. CREATE INDEX ... ("userId") which fails because the
 * column is `user_id`. Production never hits this (schema grows via migrations),
 * but a clean sync — and the model test suite — does. Rewriting the field names
 * to the attributes' resolved `field` keeps every index valid; entries that are
 * already snake_case (not attribute names) are left untouched.
 */
function normalizeIndexFields() {
  for (const model of Object.values(sequelize.models)) {
    const attrs: Record<string, any> = (model as any).rawAttributes || {};
    const mapField = (f: any) => {
      if (typeof f === 'string') return attrs[f]?.field ?? f;
      if (f && typeof f === 'object' && typeof f.name === 'string') {
        return { ...f, name: attrs[f.name]?.field ?? f.name };
      }
      return f;
    };
    for (const bucket of [(model as any).options?.indexes, (model as any)._indexes]) {
      if (!Array.isArray(bucket)) continue;
      for (const idx of bucket) {
        if (Array.isArray(idx?.fields)) idx.fields = idx.fields.map(mapField);
      }
    }
  }
}

/**
 * Close database connection
 */
export async function closeDatabase() {
  try {
    await sequelize.close();
    console.log('✅ PostgreSQL connection closed successfully');
  } catch (error) {
    console.error('❌ Error closing PostgreSQL connection:', error);
    throw error;
  }
}

// Default export for backward compatibility
export default initDatabase;
