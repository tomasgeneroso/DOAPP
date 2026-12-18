import 'reflect-metadata';
import {
  Table,
  Column,
  Model,
  DataType,
  ForeignKey,
  BelongsTo,
  Default,
  Index,
  BeforeCreate,
  BeforeUpdate,
} from 'sequelize-typescript';
import { User } from './User.model.js';
import { Payment } from './Payment.model.js';
import { encryptBinanceId, decryptBinanceId, isEncrypted, maskBinanceId } from '../../utils/encryption.js';
import { huellaDeOperacionDeBinance } from '../../utils/operacionDeBinance.js';

/**
 * PaymentProof Model - PostgreSQL/Sequelize
 *
 * Modelo para comprobantes de pago (transferencias bancarias, efectivo, etc.)
 * Permite a los usuarios subir evidencia de pagos realizados fuera de la plataforma
 */

export type PaymentProofFileType = 'pdf' | 'png' | 'jpeg' | 'jpg';
export type PaymentProofStatus = 'pending' | 'approved' | 'rejected';

@Table({
  tableName: 'payment_proofs',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['payment_id'] },
    { fields: ['user_id'] },
    { fields: ['status'] },
    { fields: ['is_active'] },
    { fields: ['payment_id', 'is_active'], name: 'payment_active_proof_index' },
    { fields: ['binance_transaction_hash'], name: 'payment_proofs_binance_transaction_hash' },
  ],
})
export class PaymentProof extends Model {
  @Column({
    type: DataType.UUID,
    defaultValue: DataType.UUIDV4,
    primaryKey: true,
  })
  declare id: string;

  // ============================================
  // RELATIONSHIPS
  // ============================================

  @ForeignKey(() => Payment)
  @Index
  @Column({
    type: DataType.UUID,
    allowNull: false,
  })
  paymentId!: string;

  // Type loosened to `any` to avoid an eager `Payment` reference in the emitted
  // decorator metadata, which caused a circular-import TDZ under Jest's module
  // loader (Payment <-> PaymentProof). The association is defined by the lazy
  // `() => Payment` above, so runtime behavior is unchanged.
  @BelongsTo(() => Payment, { onDelete: 'CASCADE' })
  payment?: any;

  @ForeignKey(() => User)
  @Index
  @Column({
    type: DataType.UUID,
    allowNull: false,
  })
  userId!: string;

  @BelongsTo(() => User, 'userId')
  user?: User;

  @ForeignKey(() => User)
  @Index
  @Column({
    type: DataType.UUID,
    allowNull: true,
  })
  verifiedBy?: string;

  @BelongsTo(() => User, 'verifiedBy')
  verifier?: User;

  // ============================================
  // FILE INFORMATION
  // ============================================

  // Nullable so a note-kind entry can be text-only (no attachment).
  @Column({
    type: DataType.STRING(500),
    allowNull: true,
  })
  fileUrl?: string;

  @Column({
    type: DataType.ENUM('pdf', 'png', 'jpeg', 'jpg'),
    allowNull: true,
  })
  fileType?: PaymentProofFileType;

  @Column({
    type: DataType.STRING(255),
    allowNull: true,
  })
  fileName?: string;

  @Column({
    type: DataType.INTEGER,
    allowNull: false,
    comment: 'File size in bytes',
  })
  fileSize!: number;

  // ============================================
  // PAYMENT DETAILS (for manual transfers)
  // ============================================

  @Column({
    type: DataType.STRING(255),
    allowNull: true,
    comment: 'Binance nickname for crypto transfers',
  })
  binanceNickname?: string;

  @Column({
    type: DataType.STRING(255),
    allowNull: true,
    comment: 'Transaction ID or hash from Binance/blockchain',
  })
  binanceTransactionId?: string;

  /** Huella del ID de la operación de Binance (spec 008, T18f): con ella se frena un comprobante que repite una operación. La llenan los ganchos. */
  @Column({ type: DataType.STRING(64), allowNull: true, field: 'binance_transaction_hash' })
  binanceTransactionHash?: string | null;

  @Column({
    type: DataType.STRING(255),
    allowNull: true,
    comment: 'Sender Binance ID or nickname (who sent the payment)',
  })
  binanceSenderUserId?: string;

  @Column({
    type: DataType.DECIMAL(20, 8),
    allowNull: true,
    comment: 'Amount transferred (e.g., USDT amount for Binance)',
  })
  transferAmount?: number;

  @Column({
    type: DataType.STRING(10),
    allowNull: true,
    comment: 'Currency of the transfer (e.g., USDT, ARS)',
  })
  transferCurrency?: string;

  // ============================================
  // BANK TRANSFER DETAILS
  // ============================================

  @Default(true)
  @Column({
    type: DataType.BOOLEAN,
    allowNull: true,
    comment: 'Whether the bank account belongs to the user or a third party',
  })
  isOwnBankAccount?: boolean;

  @Column({
    type: DataType.STRING(255),
    allowNull: true,
    comment: 'Name of the third party account holder if isOwnBankAccount is false',
  })
  thirdPartyAccountHolder?: string;

  @Column({
    type: DataType.STRING(255),
    allowNull: true,
    comment: 'Name of the bank from which the transfer was made',
  })
  senderBankName?: string;

  // ============================================
  // STATUS AND VERIFICATION
  // ============================================

  @Default('pending')
  @Column({
    type: DataType.ENUM('pending', 'approved', 'rejected'),
    allowNull: false,
  })
  status!: PaymentProofStatus;

  @Column({
    type: DataType.TEXT,
    allowNull: true,
  })
  rejectionReason?: string;

  @Column({
    type: DataType.TEXT,
    allowNull: true,
    comment: 'Admin notes about the verification / caption for note-kind entries',
  })
  notes?: string;

  // ============================================
  // CLASSIFICATION & PROVENANCE
  // ============================================

  // 'client_receipt' = receipt uploaded by the client
  // 'admin_verification' = receipt uploaded by the admin when verifying
  // 'note' = extra evidence/note attached by an admin (may have a caption in `notes`)
  @Default('client_receipt')
  @Column({
    type: DataType.STRING(32),
    allowNull: false,
  })
  kind!: string;

  // Upload order for this payment (1 = first uploaded, 2 = second, ...)
  @Column({
    type: DataType.INTEGER,
    allowNull: true,
  })
  sequence?: number;

  // Who uploaded it: 'client' | 'admin'
  @Column({
    type: DataType.STRING(16),
    allowNull: true,
  })
  uploadedByRole?: string;

  // Nº de operación / ID de transacción (para detectar comprobantes reusados)
  @Column({
    type: DataType.STRING(120),
    allowNull: true,
  })
  bankReference?: string;

  // «Ya pagué»: quién hizo la transferencia (nombre y documento) y cuándo, para cruzar el comprobante con el extracto.
  @Column({ type: DataType.STRING(160), allowNull: true, field: 'sender_name' })
  senderName?: string;

  @Column({ type: DataType.STRING(20), allowNull: true, field: 'sender_document' })
  senderDocument?: string;

  @Column({ type: DataType.DATEONLY, allowNull: true, field: 'transfer_date' })
  transferDate?: string;

  // ============================================
  // TIMESTAMPS
  // ============================================

  @Default(DataType.NOW)
  @Column({
    type: DataType.DATE,
    allowNull: false,
  })
  uploadedAt!: Date;

  @Column({
    type: DataType.DATE,
    allowNull: true,
  })
  verifiedAt?: Date;

  // ============================================
  // FLAGS
  // ============================================

  @Default(true)
  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    comment: 'Only the latest proof for a payment should be active',
  })
  isActive!: boolean;

  // ============================================
  // METHODS
  // ============================================

  /**
   * Get masked Binance nickname for display
   */
  getMaskedBinanceNickname(): string | null {
    if (!this.binanceNickname) return null;
    try {
      const decrypted = isEncrypted(this.binanceNickname)
        ? decryptBinanceId(this.binanceNickname)
        : this.binanceNickname;
      return maskBinanceId(decrypted);
    } catch {
      return '********';
    }
  }

  /**
   * Get masked Binance transaction ID for display
   */
  getMaskedTransactionId(): string | null {
    if (!this.binanceTransactionId) return null;
    try {
      const decrypted = isEncrypted(this.binanceTransactionId)
        ? decryptBinanceId(this.binanceTransactionId)
        : this.binanceTransactionId;
      return maskBinanceId(decrypted);
    } catch {
      return '********';
    }
  }

  /**
   * Get decrypted Binance data (ONLY for admin verification)
   */
  getDecryptedBinanceData(): { nickname?: string; transactionId?: string; senderUserId?: string } {
    try {
      return {
        nickname: this.binanceNickname && isEncrypted(this.binanceNickname)
          ? decryptBinanceId(this.binanceNickname)
          : this.binanceNickname,
        transactionId: this.binanceTransactionId && isEncrypted(this.binanceTransactionId)
          ? decryptBinanceId(this.binanceTransactionId)
          : this.binanceTransactionId,
        senderUserId: this.binanceSenderUserId && isEncrypted(this.binanceSenderUserId)
          ? decryptBinanceId(this.binanceSenderUserId)
          : this.binanceSenderUserId,
      };
    } catch (error) {
      console.error('Error decrypting Binance data:', error);
      return {};
    }
  }

  // ============================================
  // HOOKS
  // ============================================

  /**
   * Encrypt sensitive Binance data before creating
   */
  @BeforeCreate
  static async encryptBinanceDataOnCreate(instance: PaymentProof) {
    try {
      if (instance.binanceNickname && !isEncrypted(instance.binanceNickname)) {
        instance.binanceNickname = encryptBinanceId(instance.binanceNickname);
      }
      instance.binanceTransactionHash = huellaDeOperacionDeBinance(instance.binanceTransactionId);
      if (instance.binanceTransactionId && !isEncrypted(instance.binanceTransactionId)) {
        instance.binanceTransactionId = encryptBinanceId(instance.binanceTransactionId);
      }
      if (instance.binanceSenderUserId && !isEncrypted(instance.binanceSenderUserId)) {
        instance.binanceSenderUserId = encryptBinanceId(instance.binanceSenderUserId);
      }
    } catch (error) {
      console.error('Error encrypting Binance data on create:', error);
      throw new Error('Failed to encrypt payment proof data');
    }
  }

  /**
   * Encrypt sensitive Binance data before updating
   */
  @BeforeUpdate
  static async encryptBinanceDataOnUpdate(instance: PaymentProof) {
    try {
      if (instance.changed('binanceNickname') && instance.binanceNickname && !isEncrypted(instance.binanceNickname)) {
        instance.binanceNickname = encryptBinanceId(instance.binanceNickname);
      }
      if (instance.changed('binanceTransactionId')) {
        instance.binanceTransactionHash = huellaDeOperacionDeBinance(instance.binanceTransactionId);
      }
      if (instance.changed('binanceTransactionId') && instance.binanceTransactionId && !isEncrypted(instance.binanceTransactionId)) {
        instance.binanceTransactionId = encryptBinanceId(instance.binanceTransactionId);
      }
      if (instance.changed('binanceSenderUserId') && instance.binanceSenderUserId && !isEncrypted(instance.binanceSenderUserId)) {
        instance.binanceSenderUserId = encryptBinanceId(instance.binanceSenderUserId);
      }
    } catch (error) {
      console.error('Error encrypting Binance data on update:', error);
      throw new Error('Failed to encrypt payment proof data');
    }
  }
}

export default PaymentProof;
