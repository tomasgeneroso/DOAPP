import 'reflect-metadata';
import { VERSION_DE_LOS_TERMINOS } from '../../../shared/legal/version.js';
import { Op } from 'sequelize';
import {
  Table,
  Column,
  Model,
  DataType,
  HasMany,
  BelongsTo,
  ForeignKey,
  BeforeCreate,
  BeforeUpdate,
  Default,
  AllowNull,
  Unique,
  Index,
  DefaultScope,
  Scopes,
} from 'sequelize-typescript';
import * as bcrypt from 'bcryptjs';
import { encryptCBU, decryptCBU, maskCBU, encrypt, decrypt, isEncrypted } from '../../utils/encryption.js';
import { matriculaLeida, matriculaParaGuardar } from '../../utils/matriculaCifrada.js';
import { COMMISSION_RATES } from '../../../shared/constants/membershipPricing.js';
import { limpiarCampos } from '../../utils/limpiarCampos.js';
import { dniLeido, dniParaGuardar } from '../../utils/dniCifrado.js';

/**
 * User Model - PostgreSQL/Sequelize
 *
 * Modelo principal de usuarios con soporte para:
 * - Autenticación (local, Google, Facebook)
 * - Roles y permisos
 * - Sistema de ratings múltiples
 * - 2FA
 * - Membresías PRO
 * - Balance y transacciones
 * - Sistema de referidos
 */

interface NotificationPreferences {
  email: boolean;
  push: boolean;
  sms: boolean;
  newMessage: boolean;
  jobUpdate: boolean;
  contractUpdate: boolean;
  paymentUpdate: boolean;
  marketing: boolean;
  /** Que otras personas lo etiqueten en publicaciones de trabajos terminados (sin valor = sí). Se cambia en Configuración. */
  canBeTagged?: boolean;
}

interface Address {
  street?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
}

interface BankingInfo {
  accountHolder?: string;
  bankType?: 'mercadopago' | 'otro';
  bankName?: string;
  accountType?: 'savings' | 'checking';
  accountNumber?: string;
  cbu?: string;
  alias?: string;
  /** Solo Lemon: el $lemontag. */
  lemonTag?: string;
}

interface LegalInfo {
  idType?: 'dni' | 'passport' | 'cuit' | 'cuil';
  idNumber?: string;
  taxStatus?: 'freelancer' | 'autonomo' | 'monotributo' | 'responsable_inscripto';
  vatNumber?: string;
}

export interface AvailabilitySlot {
  day: number;      // 0=Domingo, 1=Lunes ... 6=Sábado
  start: string;    // HH:mm
  end: string;      // HH:mm
}

export interface AvailabilityException {
  date: string;     // YYYY-MM-DD
  available: boolean;
  reason?: string;
}

export interface AvailabilitySchedule {
  timezone?: string;
  slots: AvailabilitySlot[];
  exceptions?: AvailabilityException[];
}

/**
 * Spec 001, H1 (T3): los secretos no salen en ninguna consulta salvo que se los pida con `User.scope('withSecrets')`.
 * Antes dependía de que cada una de las consultas los sacara a mano con `attributes`.
 */
export const SECRETOS_DEL_MODELO_USER = ['password', 'twoFactorSecret', 'twoFactorBackupCodes', 'verificationToken', 'phoneVerificationCode'] as const;

@DefaultScope(() => ({ attributes: { exclude: [...SECRETOS_DEL_MODELO_USER] } }))
@Scopes(() => ({ withSecrets: {} }))
@Table({
  tableName: 'users',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['email'], unique: true },
    { fields: ['username'], unique: true },
    // El DNI es la clave de la cuenta: no se repite (los que no tienen DNI cargado no cuentan)
    // El DNI va cifrado con IV al azar: el índice único va sobre su huella (spec 001, H2).
    { name: 'users_dni_hash_unique', fields: ['dni_hash'], unique: true, where: { dni_hash: { [Op.ne]: null } } },
    { fields: ['google_id'] },
    { fields: ['facebook_id'] },
    { fields: ['twitter_id'] },
    { fields: ['role'] },
    { fields: ['is_verified'] },
    { fields: ['membership_tier'] },
    { fields: ['referred_by'] },
  ],
})
export class User extends Model {
  /**
   * Spec 001, H1 (T5): segunda capa. Aunque alguien lea la fila con `scope('withSecrets')`, al convertirla en JSON (una respuesta, un
   * registro, un evento del socket) los secretos no salen. Ojo: un User anidado en otro modelo (un `include`) se serializa con
   * `get({ plain: true })` y no pasa por acá; ahí protege el `@DefaultScope`.
   */
  toJSON(): any {
    const valores: any = super.toJSON();
    for (const campo of SECRETOS_DEL_MODELO_USER) delete valores[campo];
    return valores;
  }

  @Column({
    type: DataType.UUID,
    defaultValue: DataType.UUIDV4,
    primaryKey: true,
  })
  declare id: string;

  // ============================================
  // BASIC INFORMATION
  // ============================================

  @AllowNull(false)
  @Column(DataType.STRING)
  name!: string;

  @AllowNull(false)
  @Unique
  @Index
  @Column(DataType.STRING(30))
  username!: string;

  @AllowNull(false)
  @Unique
  @Index
  @Column(DataType.STRING)
  email!: string;

  @Column(DataType.STRING)
  password?: string;

  @Column(DataType.STRING)
  phone?: string;

  // Phone verification: a code is sent (WhatsApp) and the user pastes it back.
  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  phoneVerified!: boolean;

  @Column(DataType.DATE)
  phoneVerifiedAt?: Date;

  @Column(DataType.STRING(10))
  phoneVerificationCode?: string;

  @Column(DataType.DATE)
  phoneVerificationExpires?: Date;

  /**
   * Registro en pasos: la cuenta existe (correo y contraseña, o Google/X) pero todavía no terminó de registrarse: falta verificar la
   * identidad con Didit y completar los datos que salen del documento. Mientras sea true, la web lleva a la persona a ese recorrido.
   */
  @Default(false)
  @AllowNull(false)
  @Column({ type: DataType.BOOLEAN, field: 'registration_pending' })
  registrationPending!: boolean;

  // KYC via Didit (automated identity verification → sets dniVerified on Approved)
  @Column(DataType.STRING)
  diditSessionId?: string;

  @Column(DataType.STRING(20))
  kycStatus?: string; // Approved | Declined | In Review | ...

  @Column(DataType.DATE)
  kycVerifiedAt?: Date;

  // Full Didit decision (document data, liveness/face-match scores, AML, warnings).
  // Sensitive — only exposed to admins, never in public/user responses.
  @Column(DataType.JSONB)
  kycData?: any;

  // Number of Didit sessions that came back Declined. Identity is Didit-only;
  // the manual document upload unlocks once this reaches the retry limit of the
  // Didit workflow itself, so someone the automated flow cannot handle is not
  // left without a way in.
  @Column({ type: DataType.INTEGER, defaultValue: 0 })
  kycAttempts!: number;

  /** Cifrado en la base; se lee en claro (spec 001, H2). Para BUSCAR un DNI se usa `dniHash` (`huellaDeDni`), nunca esta columna. */
  @Column({
    type: DataType.TEXT,
    get(this: User) {
      return dniLeido(this.getDataValue('dni')) as any;
    },
    set(this: User, valor: unknown) {
      const { cifrado, huella } = dniParaGuardar(valor);
      this.setDataValue('dni', cifrado as any);
      this.setDataValue('dniHash', huella as any);
    },
  })
  dni?: string;

  /** Huella del DNI (HMAC con la clave del servidor): con ella se busca y se frena un DNI repetido. La llena el setter de `dni`. */
  @Column({ type: DataType.STRING(64), field: 'dni_hash' })
  dniHash?: string | null;

  @Column(DataType.TEXT)
  dniPhotoFront?: string;

  @Column(DataType.TEXT)
  dniPhotoBack?: string;

  // Selfie (front camera) for identity matching — adds profile credibility.
  @Column(DataType.TEXT)
  selfieUrl?: string;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  dniVerified!: boolean;

  @Column(DataType.TEXT)
  avatar?: string;

  @Column(DataType.TEXT)
  bio?: string;

  // Personal pairing code — fixed per user, used in contract pairing
  @Unique
  @Column(DataType.STRING(8))
  personalPairingCode?: string;

  // ============================================
  // PROFESIÓN Y MATRÍCULA
  // ============================================

  @Column(DataType.STRING(100))
  profession?: string;

  // Se guarda ENCRIPTADO (AES-256-GCM): el get/set lo hace acá para que el resto del código siga viendo el número en
  // claro. Ver server/utils/matriculaCifrada.ts. Por eso la columna es TEXT: lo encriptado es más largo que el número.
  @Column({
    type: DataType.TEXT,
    get(this: any) {
      return matriculaLeida(this.getDataValue("licenseNumber"));
    },
    set(this: any, valor: unknown) {
      this.setDataValue("licenseNumber", matriculaParaGuardar(valor));
    },
  })
  licenseNumber?: string;

  @Column(DataType.STRING(100))
  licenseCategory?: string;

  @Column(DataType.STRING(100))
  licenseCertNumber?: string;

  // Referencia interna al archivo ENCRIPTADO de la matrícula (frente). No es una dirección que se pueda abrir: el
  // archivo se entrega por GET /api/users/:id/license-document/front, que decide quién lo puede ver.
  @Column(DataType.TEXT)
  licenseDocumentUrl?: string;

  // Idem, reverso (opcional).
  @Column(DataType.TEXT)
  licenseDocumentBackUrl?: string;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  licenseVerified!: boolean;

  @Default('pending')
  @Column(DataType.STRING(20))
  licenseVerificationStatus?: 'pending' | 'approved' | 'rejected';

  @Column(DataType.TEXT)
  licenseRejectedReason?: string;

  @Column(DataType.UUID)
  licenseVerifiedBy?: string;

  @Column(DataType.DATE)
  licenseVerifiedAt?: Date;

  // Vencimiento de la matrícula (para recordatorios de renovación)
  @Column(DataType.DATE)
  licenseExpiresAt?: Date;

  // ============================================
  // SEGURO (para profesionales matriculados / autónomos)
  // ============================================

  @Column(DataType.TEXT)
  insuranceDocumentUrl?: string;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  insuranceVerified!: boolean;

  @Default('pending')
  @Column(DataType.STRING(20))
  insuranceVerificationStatus?: 'pending' | 'approved' | 'rejected';

  @Column(DataType.TEXT)
  insuranceRejectedReason?: string;

  @Column(DataType.UUID)
  insuranceVerifiedBy?: string;

  @Column(DataType.DATE)
  insuranceVerifiedAt?: Date;

  @Column(DataType.DATE)
  insuranceExpiresAt?: Date;

  // ============================================
  // RATINGS SYSTEM (Multiple Categories)
  // ============================================

  @Default(0.0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(3, 2))
  rating!: number;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  reviewsCount!: number;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  completedJobs!: number;

  @Default(0.0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(3, 2))
  workQualityRating!: number;

  @Default(0.0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(3, 2))
  workerRating!: number;

  @Default(0.0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(3, 2))
  contractRating!: number;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  workQualityReviewsCount!: number;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  workerReviewsCount!: number;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  contractReviewsCount!: number;

  // ── Reputación separada por rol ──────────────────────────────────────────
  // Al doer se lo puntúa en las seis dimensiones y al cliente sólo en las
  // que le aplican, por eso los promedios no se mezclan.

  /** Promedio recibido como trabajador */
  @Default(0.0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(3, 2))
  doerRating!: number;

  /** Promedio recibido como cliente */
  @Default(0.0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(3, 2))
  clientRating!: number;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  doerReviewsCount!: number;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  clientReviewsCount!: number;

  /**
   * Promedio y cantidad de opiniones por rol y por dimensión:
   * { doer: { rating, count, dimensions: { timeliness: { avg, count } ... } },
   *   client: { ... } }
   *
   * La cantidad permite distinguir "sin datos" de "puntuación baja".
   */
  @Default({})
  @AllowNull(false)
  @Column(DataType.JSONB)
  ratingBreakdown!: any;

  // ── Per-dimension rating averages (global, ambos roles) ──────────────────

  @Default(0.0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(3, 2))
  puntualidadRating!: number;

  @Default(0.0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(3, 2))
  presencialidadRating!: number;

  @Default(0.0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(3, 2))
  comoPersonaRating!: number;

  @Default(0.0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(3, 2))
  precioJustoRating!: number;

  @Default(0.0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(3, 2))
  calidadTrabajoRating!: number;

  @Default(0.0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(3, 2))
  profesionalidadRating!: number;

  // ============================================
  // AUTHENTICATION
  // ============================================

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  termsAccepted!: boolean;

  @Column(DataType.DATE)
  termsAcceptedAt?: Date;

  /**
   * Spec 009, T27: la versión de los Términos que aceptó (`shared/legal/version.ts`). Una cuenta nueva nace con la vigente, porque registrarse exige
   * aceptarlos. En la base no hay valor por defecto: las que ya existían quedan en nulo y la aceptan al entrar.
   */
  @Default(VERSION_DE_LOS_TERMINOS)
  @Column(DataType.STRING(20))
  termsVersion?: string | null;

  @Default('user')
  @AllowNull(false)
  @Index
  @Column(DataType.STRING(20))
  role!: 'user' | 'client' | 'doer' | 'both';

  @Column(DataType.STRING(50))
  /**
   * 'analista': colabora en el presupuesto y el análisis del negocio, y NO ve
   * el panel de administración.
   *
   * Existe porque hay gente que ayuda a proyectar los números y no tiene por
   * qué poder ver usuarios, pagos, disputas ni documentación de identidad.
   * Darle 'admin' para que entre a dos pantallas sería darle acceso a treinta,
   * y el principio acá es el mismo que en el resto de la app: el acceso se
   * concede por lo que la persona necesita hacer, no por comodidad de quien lo
   * concede.
   */
  adminRole?: 'owner' | 'super_admin' | 'admin' | 'support' | 'marketing' | 'dpo' | 'analista';

  @Default([])
  @AllowNull(false)
  @Column(DataType.ARRAY(DataType.TEXT))
  permissions!: string[];

  @Default(false)
  @AllowNull(false)
  @Index
  @Column(DataType.BOOLEAN)
  isVerified!: boolean;

  @Column(DataType.STRING)
  verificationToken?: string;

  @Column(DataType.DATE)
  verificationTokenExpiry?: Date;

  @Index
  @Column(DataType.STRING)
  googleId?: string;

  @Index
  @Column(DataType.STRING)
  facebookId?: string;

  @Index
  @Column(DataType.STRING)
  twitterId?: string;

  // ============================================
  // TWO-FACTOR AUTHENTICATION
  // ============================================

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  twoFactorEnabled!: boolean;

  @Column(DataType.STRING)
  twoFactorSecret?: string;

  @Default([])
  @Column(DataType.ARRAY(DataType.TEXT))
  twoFactorBackupCodes?: string[];

  // ============================================
  // SECURITY
  // ============================================

  @Column(DataType.DATE)
  lastLogin?: Date;

  @Column(DataType.STRING(45))
  lastLoginIp?: string;

  @Column(DataType.DATE)
  lastActivity?: Date;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  isBanned!: boolean;

  @Column(DataType.TEXT)
  banReason?: string;

  @Column(DataType.DATE)
  bannedAt?: Date;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  bannedBy?: string;

  @BelongsTo(() => User, 'bannedBy')
  banningAdmin?: User;

  @Column(DataType.DATE)
  banExpiresAt?: Date;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  infractions!: number;

  @Default(100)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  trustScore!: number;

  @Default('none')
  @AllowNull(false)
  @Column(DataType.STRING(20))
  verificationLevel!: 'none' | 'email' | 'phone' | 'document' | 'full';

  // ============================================
  // NOTIFICATIONS
  // ============================================

  @Default([])
  @AllowNull(false)
  @Column(DataType.ARRAY(DataType.TEXT))
  fcmTokens!: string[];

  @Column(DataType.JSONB)
  notificationPreferences?: NotificationPreferences;

  // ============================================
  // PROFILE
  // ============================================

  @Default([])
  @AllowNull(false)
  @Column(DataType.ARRAY(DataType.TEXT))
  interests!: string[];

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  onboardingCompleted!: boolean;

  @Column(DataType.JSONB)
  address?: Address;

  /** Rubros que ofrece como trabajador (ids de `JOB_CATEGORIES`); vacío + `workAnyCategory` = cualquier rubro. */
  @Default([])
  @AllowNull(false)
  @Column(DataType.ARRAY(DataType.TEXT))
  workCategories!: string[];

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  workAnyCategory!: boolean;

  /** Otras zonas de trabajo, además de la del domicilio: [{ name, radiusKm? }]. */
  @Default([])
  @AllowNull(false)
  @Column(DataType.JSONB)
  workZones!: Array<{ name: string; radiusKm?: number; area?: import("../../../shared/perfiles/zonaDeTrabajo.js").AreaEnMapa }>;

  /** Radio de trabajo en km desde el domicilio. */
  @AllowNull(true)
  @Column(DataType.INTEGER)
  workRadiusKm?: number | null;

  /** Punto base de la zona de trabajo (el domicilio, redondeado a ~1 km: no es la dirección exacta). Privado: solo lo ve la propia persona y sirve para filtrar el muro por radio. */
  @AllowNull(true)
  @Column(DataType.DOUBLE)
  workLatitude?: number | null;

  @AllowNull(true)
  @Column(DataType.DOUBLE)
  workLongitude?: number | null;

  /**
   * Experiencia laboral y currículum del perfil (pedido del dueño, 2026-12-08: «para IT u otros profesionales»). Es opcional y la persona decide mostrarlo
   * desde el engranaje de su perfil (`showExperience`). Reglas y límites: shared/perfil/experiencia.ts. Política de privacidad 1.7.
   */
  @Default([])
  @AllowNull(false)
  @Column(DataType.JSONB)
  profileExperience!: import("../../../shared/perfil/experiencia.js").PuestoDeExperiencia[];

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  showExperience!: boolean;

  /** Nombre del PDF del currículum dentro de `uploads/cv` (carpeta privada: se descarga solo por GET /api/users/:id/curriculum). */
  @AllowNull(true)
  @Column(DataType.STRING(255))
  cvFile?: string | null;

  @AllowNull(true)
  @Column(DataType.DATE)
  cvUploadedAt?: Date | null;

  @Column(DataType.JSONB)
  bankingInfo?: BankingInfo;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  dontAskBankingInfo!: boolean;

  @Column(DataType.JSONB)
  legalInfo?: LegalInfo;

  // ============================================
  // AVAILABILITY SCHEDULE
  // ============================================

  @Column(DataType.JSONB)
  availabilitySchedule?: AvailabilitySchedule;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  isAvailabilityPublic!: boolean;

  // ============================================
  // MEMBERSHIP
  // ============================================

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  hasMembership!: boolean;

  @Index
  @Column(DataType.STRING(20))
  membershipTier?: 'free' | 'pro' | 'super_pro';

  @Column(DataType.DATE)
  membershipExpiresAt?: Date;

  // ============================================
  // FISCAL (Argentina) — Centro Profesional SUPER PRO
  // ============================================

  @Column(DataType.STRING(30))
  fiscalCondition?: 'monotributo' | 'responsable_inscripto' | 'particular';

  @Column(DataType.STRING(5))
  monotributoCategory?: string;

  // Tope anual de facturación (lo ingresa el usuario según su categoría AFIP)
  @Column(DataType.DECIMAL(14, 2))
  monotributoAnnualLimit?: number;

  // Meta de facturación mensual (opcional, para seguimiento en el panel)
  @Column(DataType.DECIMAL(14, 2))
  monthlyBillingGoal?: number;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  isPremiumVerified!: boolean;

  @Default(COMMISSION_RATES.free)
  @AllowNull(false)
  @Column(DataType.DECIMAL(5, 2))
  currentCommissionRate!: number;

  // Contador de contratos libres de comisión: lo suman el contrato libre del beneficio de lanzamiento (una sola vez, `launchBenefitGrantedAt`) y los PREMIOS
  // (referidos). El contrato libre del mes de la membresía PRO no pasa por acá (`freeMonthlyProUsedAt`). Ver services/exencionDeComision.ts. Antes toda cuenta nacía con 3.
  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  freeContractsRemaining!: number;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  proContractsUsedThisMonth!: number;

  // ============================================
  // BALANCE
  // ============================================

  @Default(0.0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(12, 2))
  balanceArs!: number;

  /**
   * Cuando se cambio el CBU por ultima vez.
   *
   * Habilita el enfriamiento previo a un retiro. El ataque contra el que
   * defiende es siempre igual: alguien entra con la contraseña robada, cambia
   * la cuenta de destino y retira. Sin demora, entre esas dos cosas pasan
   * segundos.
   */
  @Column(DataType.DATE)
  bankingInfoUpdatedAt?: Date;

  /**
   * Escalera de cancelaciones del trabajador.
   *
   * cancellationMarkUntil: hasta cuando el perfil muestra la marca de "cancelo
   * trabajos aceptados". Es visible para los clientes: es la segunda
   * consecuencia de la escalera, y la que mas disuade porque afecta el trabajo
   * futuro sin cobrar un peso.
   *
   * suspendedFromApplyingUntil: hasta cuando no puede postularse. Tercer
   * escalon. Los contratos en curso no se tocan: suspender lo que ya esta
   * andando castigaria al cliente de ese contrato, que no hizo nada.
   */
  @Column(DataType.DATE)
  cancellationMarkUntil?: Date;

  @Column(DataType.DATE)
  suspendedFromApplyingUntil?: Date;

  // ============================================
  // REFERRALS
  // ============================================

  @Unique
  @Index
  @Column(DataType.STRING(8))
  referralCode?: string;

  @ForeignKey(() => User)
  @Index
  @Column(DataType.UUID)
  referredBy?: string;

  @BelongsTo(() => User, 'referredBy')
  referrer?: User;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  referralBonusAwarded!: boolean;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  referralTier!: number;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  totalReferrals!: number;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  completedReferrals!: number;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  isEarlyUser!: boolean;

  @Column(DataType.INTEGER)
  earlyUserNumber?: number;

  // HEREDADO: era la última vez que gastó el contrato libre «del mes» de las primeras cuentas (regla anterior al 2026-11-06). Ya no se lee ni se escribe: el beneficio
  // de lanzamiento es un contrato libre único en `freeContractsRemaining`. La columna se conserva por el historial.
  @Column(DataType.DATE)
  freeMonthlyUsedAt?: Date | null;

  // Última vez que gastó el contrato libre del mes de la membresía PRO (POLITICAS.CONTRATOS_LIBRES_POR_MES). El mes que no se usa no se acumula.
  @Column(DataType.DATE)
  freeMonthlyProUsedAt?: Date | null;

  /**
   * Huella (HMAC) de «primer apellido + primer nombre + fecha de nacimiento» leídos del documento verificado: lo que comparten todos los documentos de una
   * persona (DNI y pasaporte argentinos, DNI y pasaporte italianos). NO es única: una coincidencia avisa a administración, no frena nada
   * (`services/identidadDePersona.ts`, `shared/identidad/clavePersona.ts`).
   */
  @Column({ type: DataType.STRING(64), field: 'identity_key' })
  identityKey?: string | null;

  /** Si la cuenta se unificó con otra (la misma persona con dos documentos): a cuál. Una cuenta unificada no inicia sesión (`services/unionDeCuentas.ts`). */
  @Column({ type: DataType.UUID, field: 'merged_into_id' })
  mergedIntoId?: string | null;

  @Column({ type: DataType.DATE, field: 'merged_at' })
  mergedAt?: Date | null;

  @Column({ type: DataType.UUID, field: 'merged_by' })
  mergedBy?: string | null;

  /** Cuándo se dio de baja de los correos del módulo de correos (enlace del pie). Mientras tenga fecha, no recibe campañas (services/bajaDeCorreos.ts). */
  @Column({ type: DataType.DATE, field: 'marketing_emails_unsubscribed_at' })
  marketingEmailsUnsubscribedAt?: Date | null;

  /** Desde cuándo valen los tokens de sesión: «cerrar todas las sesiones», restablecer o cambiar la contraseña lo ponen en «ahora» (services/vigenciaDeSesion.ts). */
  @Column({ type: DataType.DATE, field: 'tokens_valid_after' })
  tokensValidAfter?: Date | null;

  /** Cuándo se le dio el beneficio de lanzamiento (contrato libre de comisión y mes de PRO de las primeras cuentas verificadas). Una sola vez. */
  @Column({ type: DataType.DATE, field: 'launch_benefit_granted_at' })
  launchBenefitGrantedAt?: Date | null;

  /**
   * Cuándo el equipo le QUITÓ el PRO a mano (`POST /api/admin/users/:id/membership` con «free»). Mientras esté puesta, el barrido que corre el mes de PRO del
   * lanzamiento (`correrElProDeLanzamientoAlLanzamiento`) no se lo devuelve: lo que se quitó a mano se respeta siempre (pedido del dueño, 2026-12-11). Nada la borra
   * sola; si el dueño quiere darle PRO de nuevo, lo asigna a mano.
   */
  @Column({ type: DataType.DATE, field: 'launch_pro_revoked_at' })
  launchProRevokedAt?: Date | null;

  @Default(3)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  invitationCodesRemaining!: number;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  invitationCodesUsed!: number;

  // Fecha en que expira el descuento de comisión por referido (3% por 1 mes)
  // Después de esta fecha, vuelve a la tasa estándar (COMMISSION_RATES.free)
  @Column(DataType.DATE)
  referralDiscountExpiresAt?: Date;

  // Indica si el usuario ganó el descuento permanente (3%) por completar 3 referidos
  // NOTA: Este descuento ahora dura solo 1 mes desde que se otorga
  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  hasReferralDiscount!: boolean;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  referralBenefitsUsed!: number;

  // ============================================
  // FAMILY/FRIENDS PLAN
  // ============================================

  @Index
  @Column(DataType.UUID)
  familyCodeId?: string;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  hasFamilyPlan!: boolean;

  // Invitación de creador de contenido (T&C 7.11): hasta cuándo no paga la comisión de la Plataforma como Cliente, y la
  // invitación que canjeó (una por cuenta). La lee services/commissionService.ts.
  @Column(DataType.DATE)
  commissionFreeUntil?: Date;

  @Column(DataType.UUID)
  influencerInviteId?: string;

  // ============================================
  // PROFILE SHARE STATS (for PRO users dashboard)
  // ============================================

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  profileSharesCount!: number;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  profileSharesViaLink!: number;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  profileSharesViaMessage!: number;

  @Column(DataType.DATE)
  lastProfileShareAt?: Date;

  // ============================================
  // METHODS
  // ============================================

  /**
   * Compare password with hashed password
   */
  async comparePassword(candidatePassword: string): Promise<boolean> {
    if (!this.password) return false;
    try {
      // bcryptjs might export compare differently in ESM
      const compareFunc = bcrypt.compare || (bcrypt as any).default?.compare;
      if (!compareFunc) {
        console.error('bcrypt.compare is undefined:', typeof bcrypt, Object.keys(bcrypt));
        return false;
      }
      return await compareFunc(candidatePassword, this.password);
    } catch (error) {
      console.error('Error in comparePassword:', error);
      return false;
    }
  }

  /**
   * Get full name (alias for name)
   */
  getFullName(): string {
    return this.name;
  }

  /**
   * Check if user is admin
   */
  isAdmin(): boolean {
    return !!this.adminRole;
  }

  /**
   * Check if user has specific permission
   */
  hasPermission(permission: string): boolean {
    return this.permissions.includes(permission);
  }

  /**
   * Get user's membership status
   */
  getMembershipStatus(): 'active' | 'expired' | 'none' {
    if (!this.hasMembership || !this.membershipExpiresAt) return 'none';
    return new Date() < this.membershipExpiresAt ? 'active' : 'expired';
  }

  /**
   * Activate membership
   */
  async activateMembership(tier: 'pro' | 'super_pro', startDate?: Date, endDate?: Date): Promise<void> {
    this.hasMembership = true;
    this.membershipTier = tier;
    this.membershipExpiresAt = endDate || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // Default 30 days
    // Set commission rate based on tier
    // La tasa sale de COMMISSION_RATES (PRO paga menos comisión)
    this.currentCommissionRate = tier === 'pro' ? COMMISSION_RATES.pro : COMMISSION_RATES.super_pro;
    await this.save();
  }

  /**
   * Deactivate membership
   */
  async deactivateMembership(opciones: { aMano?: boolean } = {}): Promise<void> {
    this.hasMembership = false;
    // Con `undefined` Sequelize no escribe nada: la cuenta quedaba con `membership_tier = 'pro'` y su fecha, y la comisión (que se decide por el nivel guardado)
    // seguía siendo la de PRO. Se escribe «free» y sin vencimiento, igual que cuando termina solo el mes de lanzamiento.
    this.membershipTier = 'free';
    this.set({ membershipExpiresAt: null } as never);
    this.currentCommissionRate = COMMISSION_RATES.free; // Reset to the standard rate
    // Quitado por una persona del equipo: queda anotado para que el barrido del PRO de lanzamiento no lo devuelva (ver `launchProRevokedAt`).
    if (opciones.aMano) this.launchProRevokedAt = new Date();
    await this.save();
  }

  /**
   * Check if membership is active
   */
  hasMembershipActive(): boolean {
    if (!this.hasMembership || !this.membershipExpiresAt) return false;
    return new Date() < this.membershipExpiresAt;
  }

  /**
   * Increase trust score
   */
  async increaseTrustScore(amount: number): Promise<void> {
    this.trustScore = Math.min(100, this.trustScore + amount);
    await this.save();
  }

  /**
   * Decrease trust score
   */
  async decreaseTrustScore(amount: number): Promise<void> {
    this.trustScore = Math.max(0, this.trustScore - amount);
    await this.save();
  }

  /**
   * Check if user is verified (method version)
   */
  isVerifiedUser(): boolean {
    return this.isVerified;
  }

  /**
   * Progressive credibility ladder (0–4):
   *   1 = identity verified (DNI)
   *   2 = phone + email verified
   *   3 = professional license (matrícula) approved
   *   4 = insurance (seguro) approved
   * A normal user tops out at 2; a professional (has profession/license) can reach 4.
   * Higher tiers require the lower ones (you can't be level 3 without level 2).
   */
  /**
   * `exigeTelefono` (por defecto sí): en la beta el teléfono no se puede verificar (se activa con la versión real), así que
   * ahí el escalón 2 pide solo el correo. Lo decide quien llama según la fase (`telefonoCuentaParaLaCredibilidad`).
   */
  getCredibilityInfo(opciones: { exigeTelefono?: boolean } = {}): {
    score: number;
    max: number;
    isProfessional: boolean;
    breakdown: Array<{ level: number; label: string; achieved: boolean }>;
  } {
    const isProfessional = !!(this.profession || this.licenseNumber || this.licenseDocumentUrl);
    const idOk = !!this.dniVerified;
    const exigeTelefono = opciones.exigeTelefono !== false;
    const contactOk = (!exigeTelefono || !!this.phoneVerified) && !!this.isVerified;
    const licenseOk = !!this.licenseVerified;
    const insuranceOk = !!this.insuranceVerified;

    let score = 0;
    if (idOk) score = 1;
    if (score === 1 && contactOk) score = 2;
    if (isProfessional && score === 2 && licenseOk) score = 3;
    if (isProfessional && score === 3 && insuranceOk) score = 4;

    const breakdown = [
      { level: 1, label: 'Identidad comprobada', achieved: idOk },
      { level: 2, label: exigeTelefono ? 'Teléfono y correo' : 'Correo', achieved: contactOk },
    ];
    if (isProfessional) {
      // "Declarada"/"declarado": levels 3 and 4 rest on a records check, not on
      // any official registry, so the ladder must not imply DOAPP verified them.
      breakdown.push({ level: 3, label: 'Matrícula declarada', achieved: licenseOk });
      breakdown.push({ level: 4, label: 'Seguro declarado', achieved: insuranceOk });
    }

    return { score, max: isProfessional ? 4 : 2, isProfessional, breakdown };
  }

  /**
   * Update rating for specific category
   */
  async updateRating(newRating: number, category: 'workQuality' | 'worker' | 'contract'): Promise<void> {
    const categoryMap = {
      workQuality: { rating: 'workQualityRating', count: 'workQualityReviewsCount' },
      worker: { rating: 'workerRating', count: 'workerReviewsCount' },
      contract: { rating: 'contractRating', count: 'contractReviewsCount' },
    };

    const { rating: ratingField, count: countField } = categoryMap[category];
    const currentRating = parseFloat(this[ratingField as keyof User] as string) || 0;
    const currentCount = this[countField as keyof User] as number;

    // Calculate new average rating
    const totalRating = currentRating * currentCount + newRating;
    const newCount = currentCount + 1;
    const newAverage = totalRating / newCount;

    (this as any)[ratingField] = newAverage;
    (this as any)[countField] = newCount;

    // Update overall rating
    this.reviewsCount = newCount;

    await this.save();
  }

  /**
   * Calculate overall rating from all categories
   */
  calculateOverallRating(): number {
    const ratings = [
      { rating: parseFloat(this.workQualityRating as any) || 0, count: this.workQualityReviewsCount },
      { rating: parseFloat(this.workerRating as any) || 0, count: this.workerReviewsCount },
      { rating: parseFloat(this.contractRating as any) || 0, count: this.contractReviewsCount },
    ];

    let totalWeightedRating = 0;
    let totalCount = 0;

    ratings.forEach(({ rating, count }) => {
      totalWeightedRating += rating * count;
      totalCount += count;
    });

    return totalCount > 0 ? totalWeightedRating / totalCount : 0;
  }

  /**
   * Ban user
   */
  async ban(adminId: string, reason: string): Promise<void> {
    this.isBanned = true;
    this.bannedBy = adminId;
    this.banReason = reason;
    this.bannedAt = new Date();
    await this.save();
  }

  /**
   * Unban user
   */
  async unban(): Promise<void> {
    this.isBanned = false;
    limpiarCampos(this, 'bannedBy', 'banReason', 'bannedAt', 'banExpiresAt');
    await this.save();
  }

  /**
   * Enable 2FA
   */
  async enable2FA(secret: string, backupCodes: string[]): Promise<void> {
    this.twoFactorEnabled = true;
    this.twoFactorSecret = secret;
    this.twoFactorBackupCodes = backupCodes;
    await this.save();
  }

  /**
   * Disable 2FA
   */
  async disable2FA(): Promise<void> {
    this.twoFactorEnabled = false;
    this.twoFactorSecret = undefined;
    this.twoFactorBackupCodes = [];
    await this.save();
  }

  /**
   * Use a backup code
   */
  async useBackupCode(code: string): Promise<boolean> {
    if (!this.twoFactorBackupCodes) {
      this.twoFactorBackupCodes = [];
    }

    const index = this.twoFactorBackupCodes.indexOf(code);
    if (index === -1) {
      return false;
    }

    this.twoFactorBackupCodes.splice(index, 1);
    await this.save();
    return true;
  }

  /**
   * Add to balance
   */
  async addBalance(amount: number): Promise<void> {
    const currentBalance = parseFloat(this.balanceArs as any) || 0;
    this.balanceArs = (currentBalance + amount) as any;
    await this.save();
  }

  /**
   * Subtract from balance
   */
  async subtractBalance(amount: number): Promise<void> {
    const currentBalance = parseFloat(this.balanceArs as any) || 0;
    if (currentBalance < amount) {
      throw new Error('Insufficient balance');
    }
    this.balanceArs = (currentBalance - amount) as any;
    await this.save();
  }

  /**
   * Check if user has sufficient balance
   */
  hasSufficientBalance(amount: number): boolean {
    const currentBalance = parseFloat(this.balanceArs as any) || 0;
    return currentBalance >= amount;
  }

  /**
   * Get decrypted CBU for payment processing
   * ONLY use this when actually sending money to the user
   */
  getDecryptedCBU(): string | null {
    if (!this.bankingInfo?.cbu) return null;

    try {
      return decryptCBU(this.bankingInfo.cbu);
    } catch (error) {
      console.error('Error decrypting CBU:', error);
      return null;
    }
  }

  /**
   * Get masked CBU for display (shows only last 4 digits)
   */
  getMaskedCBU(): string | null {
    if (!this.bankingInfo?.cbu) return null;

    try {
      const decryptedCBU = decryptCBU(this.bankingInfo.cbu);
      return maskCBU(decryptedCBU);
    } catch (error) {
      console.error('Error processing CBU:', error);
      return null;
    }
  }

  // ============================================
  // HOOKS
  // ============================================

  /**
   * Normalize and validate data before creating user
   */
  @BeforeCreate
  static normalizeAndValidate(instance: User) {
    // Normalize email to lowercase
    if (instance.email) {
      instance.email = instance.email.toLowerCase().trim();
    }

    // Trim name
    if (instance.name) {
      instance.name = instance.name.trim();
    }

    // Normalize and validate username
    if (instance.username) {
      instance.username = instance.username.toLowerCase().trim();

      // Username validation: 3-30 chars, alphanumeric, dots, underscores
      const usernameRegex = /^[a-z0-9._]{3,30}$/;
      if (!usernameRegex.test(instance.username)) {
        throw new Error('El nombre de usuario debe tener entre 3-30 caracteres y solo puede contener letras, números, puntos y guiones bajos');
      }

      // Cannot start or end with dot/underscore
      if (/^[._]|[._]$/.test(instance.username)) {
        throw new Error('El nombre de usuario no puede empezar ni terminar con punto o guión bajo');
      }

      // Cannot have consecutive dots/underscores
      if (/[._]{2,}/.test(instance.username)) {
        throw new Error('El nombre de usuario no puede tener puntos o guiones bajos consecutivos');
      }
    }

    // Validate email format
    if (instance.email) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(instance.email)) {
        throw new Error('Invalid email format');
      }
    }
  }

  /**
   * Hash password before creating user
   */
  @BeforeCreate
  static async hashPassword(instance: User) {
    if (instance.password) {
      const salt = await bcrypt.genSalt(12);
      instance.password = await bcrypt.hash(instance.password, salt);
    }
  }

  /**
   * Generate unique referral code before creating user
   */
  @BeforeCreate
  static async generateReferralCode(instance: User) {
    if (!instance.referralCode) {
      let code: string;
      let isUnique = false;
      let attempts = 0;
      const maxAttempts = 10;

      while (!isUnique && attempts < maxAttempts) {
        code = User.createReferralCode();
        const existing = await User.findOne({ where: { referralCode: code } });
        if (!existing) {
          instance.referralCode = code;
          isUnique = true;
        }
        attempts++;
      }

      if (!isUnique) {
        throw new Error('Failed to generate unique referral code');
      }
    }
  }

  /**
   * Generate unique personal pairing code before creating user (6 uppercase alpha-numeric)
   */
  @BeforeCreate
  static async generatePersonalPairingCode(instance: User) {
    if (!instance.personalPairingCode) {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      let isUnique = false;
      let attempts = 0;
      while (!isUnique && attempts < 15) {
        let code = '';
        for (let i = 0; i < 6; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));
        const existing = await User.findOne({ where: { personalPairingCode: code } });
        if (!existing) {
          instance.personalPairingCode = code;
          isUnique = true;
        }
        attempts++;
      }
    }
  }

  /**
   * Static helper: Generate random 8-character alphanumeric code
   */
  static createReferralCode(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code = '';
    for (let i = 0; i < 8; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  /**
   * Normalize and validate data before updating user
   */
  @BeforeUpdate
  static normalizeAndValidateOnUpdate(instance: User) {
    // Normalize email to lowercase if changed
    if (instance.changed('email') && instance.email) {
      instance.email = instance.email.toLowerCase().trim();

      // Validate email format
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(instance.email)) {
        throw new Error('Invalid email format');
      }
    }

    // Trim name if changed
    if (instance.changed('name') && instance.name) {
      instance.name = instance.name.trim();
    }
  }

  /**
   * Hash password before updating if password changed
   */
  @BeforeUpdate
  static async hashPasswordOnUpdate(instance: User) {
    if (instance.changed('password') && instance.password) {
      const salt = await bcrypt.genSalt(12);
      instance.password = await bcrypt.hash(instance.password, salt);
    }
  }

  /**
   * Set default notification preferences
   */
  @BeforeCreate
  static setDefaultPreferences(instance: User) {
    if (!instance.notificationPreferences) {
      instance.notificationPreferences = {
        email: true,
        push: true,
        sms: false,
        newMessage: true,
        jobUpdate: true,
        contractUpdate: true,
        paymentUpdate: true,
        marketing: false,
      };
    }
  }

  /**
   * Encrypt CBU before saving (CREATE)
   */
  @BeforeCreate
  static async encryptBankingInfoOnCreate(instance: User) {
    if (instance.bankingInfo?.cbu) {
      try {
        // Only encrypt if not already encrypted (check format)
        const cbu = instance.bankingInfo.cbu;
        if (/^\d{22}$/.test(cbu)) {
          instance.bankingInfo.cbu = encryptCBU(cbu);
          console.log('✅ CBU encrypted on user creation');
        }
      } catch (error) {
        console.error('❌ Error encrypting CBU on create:', error);
        throw new Error('Failed to encrypt banking information');
      }
    }
  }

  /**
   * Encrypt CBU before updating (UPDATE)
   */
  @BeforeUpdate
  static async encryptBankingInfoOnUpdate(instance: User) {
    if (instance.changed('bankingInfo') && instance.bankingInfo?.cbu) {
      try {
        const cbu = instance.bankingInfo.cbu;
        if (/^\d{22}$/.test(cbu)) {
          instance.bankingInfo.cbu = encryptCBU(cbu);
          console.log('✅ CBU encrypted on user update');
        }
      } catch (error) {
        console.error('❌ Error encrypting CBU on update:', error);
        throw new Error('Failed to encrypt banking information');
      }
    }
  }

  /**
   * Encrypt legalInfo.idNumber (DNI/CUIL/CUIT) before creating user
   */
  @BeforeCreate
  static encryptLegalInfoOnCreate(instance: User) {
    if (instance.legalInfo?.idNumber && !isEncrypted(instance.legalInfo.idNumber)) {
      try {
        instance.legalInfo = {
          ...instance.legalInfo,
          idNumber: encrypt(instance.legalInfo.idNumber),
        };
      } catch (error) {
        console.error('❌ Error encrypting legalInfo on create:', error);
        throw new Error('Failed to encrypt legal information');
      }
    }
  }

  /**
   * Encrypt legalInfo.idNumber (DNI/CUIL/CUIT) before updating user
   */
  @BeforeUpdate
  static encryptLegalInfoOnUpdate(instance: User) {
    if (instance.changed('legalInfo') && instance.legalInfo?.idNumber && !isEncrypted(instance.legalInfo.idNumber)) {
      try {
        instance.legalInfo = {
          ...instance.legalInfo,
          idNumber: encrypt(instance.legalInfo.idNumber),
        };
      } catch (error) {
        console.error('❌ Error encrypting legalInfo on update:', error);
        throw new Error('Failed to encrypt legal information');
      }
    }
  }

  /**
   * Get decrypted legal ID number (use only when strictly needed, e.g. identity verification)
   */
  getDecryptedIdNumber(): string | null {
    if (!this.legalInfo?.idNumber) return null;
    try {
      if (!isEncrypted(this.legalInfo.idNumber)) return this.legalInfo.idNumber;
      return decrypt(this.legalInfo.idNumber);
    } catch {
      return null;
    }
  }
}

export default User;
