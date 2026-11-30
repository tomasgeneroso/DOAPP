import 'reflect-metadata';
import {
  Table,
  Column,
  Model,
  DataType,
  ForeignKey,
  BelongsTo,
  HasMany,
  Default,
  Index,
  AllowNull,
  BeforeSave,
} from 'sequelize-typescript';
import { conSistema } from '../../db/contextoRls.js';
import { User } from './User.model.js';
import { Contract } from './Contract.model.js';
import { PaymentProof } from './PaymentProof.model.js';

/**
 * Payment Model - PostgreSQL/Sequelize
 *
 * Modelo de pagos con soporte completo para:
 * - MercadoPago (principal para Argentina)
 * - PayPal (legacy, solo usuarios antiguos)
 * - Sistema de escrow (retención de fondos)
 * - Confirmación bilateral
 * - Disputas
 * - Reembolsos
 * - Pagos de membresía y publicación de trabajos
 */

export type PaymentStatus =
  | 'pending'
  | 'pending_verification'
  | 'verified'
  | 'processing'
  | 'held_escrow'
  | 'confirmed_for_payout'  // Admin confirmed escrow, ready for worker payout
  | 'awaiting_confirmation'
  | 'disputed'
  | 'completed'
  | 'approved'
  | 'failed'
  | 'rejected'
  | 'refunded'
  | 'cancelled';

/**
 * Statuses meaning an admin already dealt with the payment. Everything else
 * -- whatever it ends up being called -- is still waiting for verification.
 *
 * Defined by exclusion on purpose. The admin panel used to name the pending
 * statuses instead, so a payment in any of the other nine states belonged to
 * no filter tab and was invisible outside "Todos".
 */
export const RESOLVED_PAYMENT_STATUSES: PaymentStatus[] = [
  'verified',
  'held_escrow',
  'confirmed_for_payout',
  'completed',
  'disputed',
  'rejected',
  'refunded',
  'cancelled',
  'failed',
];

/** True when the payment still needs an admin to look at it. */
export const needsVerification = (status: string): boolean =>
  !RESOLVED_PAYMENT_STATUSES.includes(status as PaymentStatus);

export type PaymentType =
  | 'contract_payment'
  | 'escrow_deposit'
  | 'escrow_release'
  | 'refund'
  | 'membership'
  | 'job_publication'
  | 'contract'
  | 'budget_increase'
  | 'quote_payment'
  /** Días de promoción del perfil (se paga con Mercado Pago; al confirmarse activa los días reservados). */
  | 'profile_promotion'
  /** El aviso de un anunciante (se paga después de aprobado; al confirmarse se publica). */
  | 'advertisement'
  /**
   * La orden de pago del modo sin protección: se crea cuando el trabajo
   * termina y el cliente la paga ahí. Es una fila de payments como cualquier
   * otra —así hereda comprobantes, comisión, cargo de procesamiento y
   * webhook— pero con `isEscrow` en false, porque nunca hubo nada retenido.
   */
  | 'on_completion';

export type PaymentMethod = 'paypal' | 'mercadopago' | 'astropay' | 'bank_transfer' | 'binance' | 'balance';

@Table({
  tableName: 'payments',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['status', 'created_at'] },
    { fields: ['payer_id'] },
    { fields: ['recipient_id'] },
    { fields: ['contract_id'] },
    { fields: ['payment_type'] },
    { fields: ['payment_method'] },
    { fields: ['mercadopago_payment_id'], unique: true },
    { fields: ['paypal_order_id'], unique: true },
  ],
})
export class Payment extends Model {
  @Column({
    type: DataType.UUID,
    defaultValue: DataType.UUIDV4,
    primaryKey: true,
  })
  declare id: string;

  // ============================================
  // RELATIONSHIPS
  // ============================================

  @ForeignKey(() => Contract)
  @Index
  @Column(DataType.UUID)
  contractId?: string; // Opcional para membresías y publicaciones

  @BelongsTo(() => Contract)
  contract?: Contract;

  /**
   * De qué TRABAJO es este pago. Lo completa solo `vincularConElTrabajo` al guardar (desde el contrato, la propuesta o la metadata) y el propio trabajo al fijar su pago
   * de publicación (`Job.vincularElPagoDeLaPublicacion`). Sin esto un pago llegaba al trabajo por un puntero débil que además se pisaba (migración 20261109120000).
   */
  @Index
  @Column(DataType.UUID)
  jobId?: string;

  @Column(DataType.UUID)
  quoteId?: string;

  @ForeignKey(() => User)
  @AllowNull(false)
  @Index
  @Column(DataType.UUID)
  payerId!: string;

  @BelongsTo(() => User, 'payerId')
  payer!: User;

  @ForeignKey(() => User)
  @Index
  @Column(DataType.UUID)
  recipientId?: string; // Opcional para membresías y publicaciones

  @BelongsTo(() => User, 'recipientId')
  recipient?: User;

  @HasMany(() => PaymentProof)
  proofs?: PaymentProof[];

  // ============================================
  // AMOUNT & CURRENCY
  // ============================================

  @Column({
    type: DataType.DECIMAL(12, 2),
    allowNull: false,
  })
  amount!: number;

  @Default('ARS')
  @AllowNull(false)
  @Column(DataType.STRING(10))
  currency!: string;

  @Column(DataType.DECIMAL(12, 2))
  amountUsd?: number;

  @Column(DataType.DECIMAL(12, 2))
  amountArs?: number;

  @Column(DataType.DECIMAL(10, 4))
  exchangeRate?: number;

  // ============================================
  // PLATFORM FEE (Commission)
  // ============================================

  @Default(0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(12, 2))
  platformFee!: number;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(5, 2))
  platformFeePercentage!: number;

  // ============================================
  // STATUS & TYPE
  // ============================================

  @Default('pending')
  @AllowNull(false)
  @Index
  @Column(DataType.STRING(30))
  status!: PaymentStatus;

  @AllowNull(false)
  @Index
  @Column(DataType.STRING(30))
  paymentType!: PaymentType;

  @Default('mercadopago')
  @AllowNull(false)
  @Index
  @Column(DataType.STRING(20))
  paymentMethod!: PaymentMethod;

  // ============================================
  // PAYPAL FIELDS (Legacy)
  // ============================================

  @Index({ unique: true })
  @Column(DataType.STRING(255))
  paypalOrderId?: string;

  @Column(DataType.STRING(255))
  paypalCaptureId?: string;

  @Column(DataType.STRING(255))
  paypalPayerId?: string;

  @Column(DataType.STRING(255))
  paypalPayerEmail?: string;

  // ============================================
  // MERCADOPAGO FIELDS (Principal)
  // ============================================

  @Index({ unique: true })
  @Column(DataType.STRING(255))
  mercadopagoPaymentId?: string;

  @Column(DataType.STRING(255))
  mercadopagoPreferenceId?: string;

  @Column(DataType.STRING(50))
  mercadopagoStatus?: string;

  @Column(DataType.STRING(100))
  mercadopagoStatusDetail?: string;

  // ============================================
  // ASTROPAY FIELDS (Argentina alternative)
  // ============================================

  @Index({ unique: true })
  @Column(DataType.STRING(255))
  astropayDepositId?: string;

  @Column(DataType.STRING(50))
  astropayStatus?: string;

  // ============================================
  // PAYMENT METHOD DETAILS
  // ============================================

  @Column(DataType.STRING(50))
  paymentTypeId?: string; // credit_card, debit_card, bank_transfer, account_money, etc.

  @Column(DataType.STRING(50))
  paymentMethodId?: string; // visa, master, amex, etc.

  @Column(DataType.STRING(4))
  cardLastFourDigits?: string; // Last 4 digits of card

  @Column(DataType.STRING(50))
  cardBrand?: string; // Visa, Mastercard, American Express, etc.

  // ============================================
  // ESCROW MANAGEMENT
  // ============================================

  @Default(true) // Por defecto todos los pagos en Argentina van a escrow
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  isEscrow!: boolean;

  @Column(DataType.DATE)
  escrowReleasedAt?: Date;

  // For multi-worker jobs: the specific amount to pay this worker
  // May differ from the total payment amount when split between workers
  @Column(DataType.DECIMAL(12, 2))
  workerPaymentAmount?: number;

  /**
   * Lo que la pasarela cobro DE VERDAD en esta operacion, IVA incluido, leido
   * de `fee_details` del pago aprobado. El cliente elige el medio en el
   * checkout (tarjeta, dinero en cuenta, cuotas) y la tarifa cambia con el
   * medio; asumir una tarifa fija le descontaba al trabajador un numero que
   * no era el real. Si es null, todavia no llego el webhook o el proveedor no
   * lo informa, y se usa la tarifa configurada como respaldo.
   */
  @Column(DataType.DECIMAL(12, 2))
  processingFee?: number | null;

  /**
   * Lo que se le cobro al CLIENTE por procesamiento, sin IVA (shared/pricing/
   * processingCost.ts). Es ingreso de DOAPP y cubre processingFee. Entra en
   * `amount` junto con su IVA, asi que para reconstruir el precio del trabajo
   * desde el pago hay que restarlo: amount - platformFee - IVA - processingCharge
   * x 1,21. Null en pagos anteriores a este cargo (la pasarela la absorbia el
   * trabajador) y en pagos con saldo, que no pasan por la pasarela.
   */
  @Column(DataType.DECIMAL(12, 2))
  processingCharge?: number | null;

  /** Lo que MP dice que nos acredita neto: transaction_details.net_received_amount. */
  @Column(DataType.DECIMAL(12, 2))
  netReceivedAmount?: number | null;

  /**
   * Cuando MP libera la plata de este pago (money_release_date). Es la fecha
   * real, no la calculada con PAYMENT_RELEASE_DAYS: hasta entonces no hay
   * saldo para transferirle al trabajador.
   */
  @Column(DataType.DATE)
  moneyReleaseDate?: Date | null;

  /**
   * Cuándo vence esta fila, si vence.
   *
   * Sólo la usan las órdenes de pago al terminar (`paymentType:
   * 'on_completion'`): una orden abierta para siempre es un contrato que nunca
   * cierra y plata que nadie reclama. El resto de los pagos la deja en null.
   */
  @Column(DataType.DATE)
  expiresAt?: Date | null;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  escrowReleasedBy?: string;

  @BelongsTo(() => User, 'escrowReleasedBy')
  releaser?: User;

  // ============================================
  // BILATERAL CONFIRMATION
  // ============================================

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  payerConfirmed!: boolean;

  @Column(DataType.DATE)
  payerConfirmedAt?: Date;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  recipientConfirmed!: boolean;

  @Column(DataType.DATE)
  recipientConfirmedAt?: Date;

  // ============================================
  // DISPUTE
  // ============================================

  @Column(DataType.UUID)
  disputeId?: string;

  @Column(DataType.DATE)
  disputedAt?: Date;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  disputedBy?: string;

  @BelongsTo(() => User, 'disputedBy')
  disputer?: User;

  @Column(DataType.TEXT)
  disputeReason?: string;

  // ============================================
  // REFUND
  // ============================================

  @Column(DataType.TEXT)
  refundReason?: string;

  @Column(DataType.DATE)
  refundedAt?: Date;

  /**
   * Cuanto se devolvio en total de este pago.
   *
   * Es el techo contra el que se verifica cada devolucion nueva. El libro mayor
   * ya impide una segunda operacion terminal sobre el mismo contrato, pero eso
   * no alcanza para una devolucion hecha desde el panel de MercadoPago: esa
   * ocurre sin pasar por nuestro codigo. Con el acumulado, la conciliacion puede
   * comparar contra lo que dice MercadoPago y avisar.
   *
   * Se lee y escribe SIEMPRE con la fila bloqueada. Leerlo, sumarle y guardarlo
   * sin bloqueo es exactamente como se devuelve dos veces cuando dos pedidos
   * llegan juntos.
   */
  @Default(0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(12, 2))
  refundedAmount!: number;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  refundedBy?: string;

  @BelongsTo(() => User, 'refundedBy')
  refunder?: User;

  // ============================================
  // ADMIN VERIFICATION
  // ============================================

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  pendingVerification!: boolean;

  @Column(DataType.DATE)
  mercadopagoVerifiedAt?: Date;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  approvedBy?: string;

  @BelongsTo(() => User, 'approvedBy')
  approver?: User;

  @Column(DataType.DATE)
  approvedAt?: Date;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  escrowVerifiedBy?: string;

  @BelongsTo(() => User, 'escrowVerifiedBy')
  escrowVerifier?: User;

  @Column(DataType.DATE)
  escrowVerifiedAt?: Date;

  @Column(DataType.TEXT)
  adminNotes?: string;

  @Column(DataType.DATE)
  paidAt?: Date;

  // ============================================
  // METADATA
  // ============================================

  @Column(DataType.TEXT)
  description?: string;

  @Column(DataType.JSONB)
  metadata?: Record<string, any>;

  /**
   * Antes de guardar, si el pago todavía no tiene trabajo, se lo busca por lo que SÍ sabe de él: su contrato, la propuesta de una cotización pagada o el `jobId` de la
   * metadata. Un fallo acá nunca puede impedir guardar un pago: sin trabajo queda como estaba (y la búsqueda sigue encontrándolo por los otros punteros).
   */
  /** Al pasar «en disputa» queda anotado cómo estaba: es a lo que vuelve si el reclamo se cierra sin decidir sobre la plata (services/disputeResolution.ts). */
  @BeforeSave
  static anotarElEstadoAntesDelReclamo(pago: Payment): void {
    if (pago.isNewRecord || String(pago.status) !== 'disputed' || !pago.changed('status')) return;
    const antes = pago.previous('status');
    if (antes && String(antes) !== 'disputed') pago.metadata = { ...(pago.metadata || {}), estadoAntesDelReclamo: String(antes) };
  }

  @BeforeSave
  static async vincularConElTrabajo(pago: Payment, opciones?: { transaction?: unknown }): Promise<void> {
    try {
      if (pago.jobId) return;
      const modelos = Payment.sequelize?.models;
      if (!modelos) return;
      const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const transaction = opciones?.transaction as never;
      let jobId: string | null = null;
      await conSistema(async () => {
        if (pago.contractId && modelos.Contract) {
          const contrato: any = await modelos.Contract.findByPk(pago.contractId, { attributes: ['id', 'jobId'], transaction });
          jobId = contrato?.jobId ? String(contrato.jobId) : null;
        }
        const propuestaId = pago.metadata?.proposalId;
        if (!jobId && propuestaId && UUID.test(String(propuestaId)) && modelos.Proposal) {
          const propuesta: any = await modelos.Proposal.findByPk(String(propuestaId), { attributes: ['id', 'jobId'], transaction });
          jobId = propuesta?.jobId ? String(propuesta.jobId) : null;
        }
        const deLaMetadata = pago.metadata?.jobId;
        if (!jobId && deLaMetadata && UUID.test(String(deLaMetadata)) && modelos.Job) {
          const trabajo: any = await modelos.Job.findByPk(String(deLaMetadata), { attributes: ['id'], transaction });
          jobId = trabajo?.id ? String(trabajo.id) : null;
        }
      });
      if (jobId) pago.jobId = jobId;
    } catch {
      /* el vínculo es una ayuda para buscar: nunca puede frenar el guardado de un pago */
    }
  }

  // ============================================
  // METHODS
  // ============================================

  /**
   * Check if both parties confirmed
   */
  isBothPartiesConfirmed(): boolean {
    return this.payerConfirmed && this.recipientConfirmed;
  }

  /**
   * Check if payment is in escrow
   */
  isInEscrow(): boolean {
    return this.isEscrow && this.status === 'held_escrow' && !this.escrowReleasedAt;
  }

  /**
   * Check if payment can be released
   */
  canBeReleased(): boolean {
    return this.isInEscrow() && this.isBothPartiesConfirmed();
  }

  /**
   * Check if payment is completed
   */
  isCompleted(): boolean {
    return this.status === 'completed';
  }

  /**
   * Check if payment is refunded
   */
  isRefunded(): boolean {
    return this.status === 'refunded';
  }

  /**
   * Check if payment is disputed
   */
  isDisputed(): boolean {
    return this.status === 'disputed' || !!this.disputeId;
  }

  /**
   * Confirm payment by user
   */
  async confirmPayment(userId: string): Promise<boolean> {
    if (userId === this.payerId) {
      this.payerConfirmed = true;
      this.payerConfirmedAt = new Date();
    } else if (userId === this.recipientId) {
      this.recipientConfirmed = true;
      this.recipientConfirmedAt = new Date();
    } else {
      return false;
    }

    await this.save();

    // Auto-release if both confirmed and in escrow
    if (this.canBeReleased()) {
      await this.releaseEscrow();
    }

    return this.isBothPartiesConfirmed();
  }

  /**
   * Release funds from escrow
   */
  async releaseEscrow(releasedBy?: string): Promise<void> {
    if (!this.isInEscrow()) {
      throw new Error('Payment is not in escrow');
    }

    this.escrowReleasedAt = new Date();
    this.escrowReleasedBy = releasedBy;
    this.status = 'completed';
    await this.save();
  }

  /**
   * Process refund
   */
  async processRefund(reason: string, refundedBy: string): Promise<void> {
    if (this.status === 'refunded') {
      throw new Error('Payment already refunded');
    }

    this.refundReason = reason;
    this.refundedAt = new Date();
    this.refundedBy = refundedBy;
    this.status = 'refunded';
    await this.save();
  }

  /**
   * Mark as disputed
   */
  async markAsDisputed(disputedBy: string, reason: string, disputeId: string): Promise<void> {
    this.status = 'disputed';
    this.disputedAt = new Date();
    this.disputedBy = disputedBy;
    this.disputeReason = reason;
    this.disputeId = disputeId;
    await this.save();
  }

  /**
   * Get payment provider name
   */
  getProviderName(): string {
    return this.paymentMethod === 'paypal' ? 'PayPal' : 'MercadoPago';
  }

  /**
   * Get external payment ID
   */
  getExternalPaymentId(): string | undefined {
    return this.paymentMethod === 'paypal' ? this.paypalOrderId : this.mercadopagoPaymentId;
  }
}

export default Payment;
