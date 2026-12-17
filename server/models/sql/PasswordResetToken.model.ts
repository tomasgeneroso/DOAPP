import 'reflect-metadata';
import {
  Table,
  Column,
  Model,
  DataType,
  ForeignKey,
  BelongsTo,
  Default,
  AllowNull,
  Index,
  DefaultScope,
  Scopes,
} from 'sequelize-typescript';
// `Op` importado: el servidor corre como módulo ES y ahí `require` no existe (antes, `require('sequelize').Op` acá adentro tiraba
// «require is not defined» si alguien llamaba a esta función; las pruebas de modelos corren como CommonJS y no lo veían).
import { Op } from 'sequelize';
import { User } from './User.model.js';
import crypto from 'crypto';

/**
 * PasswordResetToken Model - PostgreSQL/Sequelize
 *
 * Sistema de tokens para reseteo de contraseña con:
 * - Tokens seguros generados con crypto
 * - Expiración de 24 horas
 * - Tracking de uso
 * - IP y user agent para seguridad
 * - Invalidación automática de tokens previos
 */

/**
 * Spec 001, H1 (T3): los secretos no salen en ninguna consulta salvo que se los pida con `PasswordResetToken.scope('withSecrets')`.
 * Antes dependía de que cada una de las consultas los sacara a mano con `attributes`.
 */
export const SECRETOS_DEL_MODELO_PASSWORDRESETTOKEN = ['token'] as const;

@DefaultScope(() => ({ attributes: { exclude: [...SECRETOS_DEL_MODELO_PASSWORDRESETTOKEN] } }))
@Scopes(() => ({ withSecrets: {} }))
@Table({
  tableName: 'password_reset_tokens',
  timestamps: false, // Solo usamos createdAt custom
  underscored: true,
  indexes: [
    { fields: ['token'], unique: true },
    { fields: ['user_id'] },
    { fields: ['used'] },
    { fields: ['expires_at'] },
    { fields: ['created_at'] },
  ],
})
export class PasswordResetToken extends Model {
  /**
   * Spec 001, H1 (T5): segunda capa. Aunque alguien lea la fila con `scope('withSecrets')`, al convertirla en JSON (una respuesta, un
   * registro, un evento del socket) los secretos no salen. Ojo: un PasswordResetToken anidado en otro modelo (un `include`) se serializa con
   * `get({ plain: true })` y no pasa por acá; ahí protege el `@DefaultScope`.
   */
  toJSON(): any {
    const valores: any = super.toJSON();
    for (const campo of SECRETOS_DEL_MODELO_PASSWORDRESETTOKEN) delete valores[campo];
    return valores;
  }

  @Column({
    type: DataType.UUID,
    defaultValue: DataType.UUIDV4,
    primaryKey: true,
  })
  declare id: string;

  // ============================================
  // RELATIONSHIPS
  // ============================================

  @ForeignKey(() => User)
  @AllowNull(false)
  @Index
  @Column(DataType.UUID)
  userId!: string;

  @BelongsTo(() => User)
  user!: User;

  // ============================================
  // TOKEN INFO
  // ============================================

  @AllowNull(false)
  @Index({ unique: true })
  @Column(DataType.STRING(64))
  token!: string; // 32 bytes hex = 64 chars

  @AllowNull(false)
  @Index
  @Column(DataType.DATE)
  expiresAt!: Date;

  // ============================================
  // USAGE TRACKING
  // ============================================

  @Default(false)
  @Index
  @Column(DataType.BOOLEAN)
  used!: boolean;

  @Column(DataType.DATE)
  usedAt?: Date;

  // ============================================
  // SECURITY TRACKING
  // ============================================

  @Column(DataType.STRING(45))
  ipAddress?: string;

  @Column(DataType.TEXT)
  userAgent?: string;

  @Default(() => new Date())
  @Index
  @Column(DataType.DATE)
  declare createdAt: Date;

  // ============================================
  // METHODS
  // ============================================

  /**
   * Check if token is expired
   */
  isExpired(): boolean {
    return Date.now() >= this.expiresAt.getTime();
  }

  /**
   * Check if token is valid (not used and not expired)
   */
  isValid(): boolean {
    return !this.used && !this.isExpired();
  }

  /**
   * Mark token as used
   */
  async markAsUsed(): Promise<void> {
    if (this.used) {
      throw new Error('Token is already used');
    }

    if (this.isExpired()) {
      throw new Error('Token has expired');
    }

    this.used = true;
    this.usedAt = new Date();

    await this.save();
  }

  /**
   * Get hours until expiration
   */
  getHoursUntilExpiration(): number {
    const now = new Date();
    const diffTime = this.expiresAt.getTime() - now.getTime();
    return Math.ceil(diffTime / (1000 * 60 * 60));
  }

  /**
   * Get token age in hours
   */
  getAgeInHours(): number {
    const now = new Date();
    const created = this.createdAt;
    const diffTime = Math.abs(now.getTime() - created.getTime());
    return Math.floor(diffTime / (1000 * 60 * 60));
  }

  /**
   * Static: Generate new reset token for user
   */
  static async generateToken(
    userId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ token: string; expiresAt: Date }> {
    // Invalidate any existing unused tokens for this user
    await PasswordResetToken.update(
      {
        used: true,
        usedAt: new Date(),
      },
      {
        where: {
          userId,
          used: false,
        },
      }
    );

    // Generate secure random token
    const token = crypto.randomBytes(32).toString('hex');

    // El enlace vale 1 hora (antes 24): quien lo recibe lo usa enseguida y un correo viejo no queda como llave.
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    // En la base se guarda SOLO el hash del token (SHA-256, 64 caracteres: entra en la misma columna). Quien llevara una copia de la base no podía restablecer
    // cuentas, y antes el token entero estaba a la vista (auditoría de seguridad, 2026-11-24). El token en claro solo viaja en el correo.
    await PasswordResetToken.create({
      userId,
      token: PasswordResetToken.hashDelToken(token),
      expiresAt,
      ipAddress,
      userAgent,
      createdAt: new Date(),
    });

    return {
      token,
      expiresAt,
    };
  }

  /**
   * Static: Verify token and return token object with user
   */
  /** SHA-256 en hexadecimal: lo que se guarda en lugar del token. */
  static hashDelToken(token: string): string {
    return crypto.createHash('sha256').update(String(token)).digest('hex');
  }

  static async verifyToken(token: string): Promise<PasswordResetToken | null> {
    const resetToken = await PasswordResetToken.findOne({
      where: {
        token: PasswordResetToken.hashDelToken(token),
        used: false,
      },
      include: [User],
    });

    if (!resetToken || resetToken.isExpired()) {
      return null;
    }

    return resetToken;
  }

  /**
   * Static: Find valid token for user
   */
  static async findValidTokenForUser(userId: string): Promise<PasswordResetToken | null> {
    const token = await PasswordResetToken.findOne({
      where: {
        userId,
        used: false,
      },
      order: [['createdAt', 'DESC']],
    });

    if (!token || token.isExpired()) {
      return null;
    }

    return token;
  }

  /**
   * Static: Clean up expired and used tokens older than 7 days
   */
  static async cleanupOldTokens(): Promise<number> {
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const result = await PasswordResetToken.destroy({
      where: {
        createdAt: {
          [Op.lt]: sevenDaysAgo,
        },
      },
    });

    return result;
  }

  /**
   * Static: Count active tokens for user
   */
  static async countActiveTokensForUser(userId: string): Promise<number> {
    return await PasswordResetToken.count({
      where: {
        userId,
        used: false,
        expiresAt: {
          [Op.gt]: new Date(),
        },
      },
    });
  }

  /**
   * Static: Revoke all tokens for user
   */
  static async revokeAllForUser(userId: string): Promise<number> {
    const result = await PasswordResetToken.update(
      {
        used: true,
        usedAt: new Date(),
      },
      {
        where: {
          userId,
          used: false,
        },
      }
    );

    return result[0]; // Number of affected rows
  }

  /**
   * Static: Generate secure token string
   */
  static generateTokenString(): string {
    return crypto.randomBytes(32).toString('hex');
  }
}

export default PasswordResetToken;
