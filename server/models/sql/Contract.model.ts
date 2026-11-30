import 'reflect-metadata';
import crypto from 'crypto';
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
  BeforeValidate,
  BeforeCreate,
  AfterUpdate,
} from 'sequelize-typescript';
import { User } from './User.model.js';
import { Job } from './Job.model.js';
import type { ModoDePago } from '../../../shared/pagos/modoDePago.js';

/**
 * Contract Model - PostgreSQL/Sequelize
 *
 * Modelo de contratos con soporte completo para:
 * - Escrow system (retención de fondos)
 * - Sistema de pareamiento (códigos de inicio)
 * - Confirmación bilateral (cliente + doer)
 * - Extensiones de contrato (máx 1)
 * - Modificaciones de precio con historial
 * - Disputas
 * - Entregas múltiples
 * - Soft delete
 */

export type ContractStatus =
  | 'pending'
  | 'ready'           // Listo - aprobado por admin, esperando aceptación de ambas partes
  | 'accepted'
  | 'rejected'
  | 'in_progress'
  | 'awaiting_confirmation'
  | 'completed'
  | 'cancelled'
  | 'disputed'
  | 'in_review';

export type PaymentStatus = 'pending' | 'held' | 'released' | 'refunded' | 'completed' | 'escrow' | 'pending_payout';
export type DeliveryStatus = 'pending' | 'in_progress' | 'completed' | 'approved' | 'rejected';

/**
 * Una marca de control de un dia del contrato.
 *
 * Se guarda la fecha como AAAA-MM-DD y no como timestamp: lo que se marca es
 * el dia, no un instante, y asi dos zonas horarias no crean dos filas para el
 * mismo dia de trabajo.
 */
interface DailyMark {
  /** AAAA-MM-DD */
  date: string;
  markedByWorkerAt?: string | null;
  markedByClientAt?: string | null;
}

interface Delivery {
  id?: string;
  description: string;
  files?: string[];
  startDate?: Date;
  endDate?: Date;
  status: DeliveryStatus;
  completedAt?: Date;
  notes?: string;
  reviewedBy?: string;
  reviewedAt?: Date;
  feedback?: string;
  submittedBy?: string;
  submittedAt?: Date;
}

interface PendingModification {
  startDate?: Date;
  endDate?: Date;
  price?: number;
  notes?: string;
  requestedBy: string; // UUID
  requestedAt: Date;
  clientApproved?: boolean;
  doerApproved?: boolean;
}

interface PriceModification {
  previousPrice: number;
  newPrice: number;
  modifiedBy: string; // UUID
  modifiedAt: Date;
  reason: string;
  paymentDifference: number;
  transactionId?: string; // UUID
}

interface ExtensionRecord {
  previousEndDate: Date;
  newEndDate: Date;
  extensionDays: number;
  extensionAmount?: number;
  requestedBy: string; // UUID
  requestedAt: Date;
  approvedBy?: string; // UUID
  approvedAt?: Date;
  notes?: string;
  /** Una solicitud queda anotada aunque se rechace: quien la rechazo, cuando y por que no se pierden. */
  status?: 'approved' | 'rejected';
  rejectedBy?: string; // UUID
  rejectedAt?: Date;
  rejectionReason?: string | null;
}

interface ConfirmationHistoryEntry {
  proposedBy: string; // UUID
  proposedAt: Date;
  proposedStartTime: Date;
  proposedEndTime: Date;
  notes?: string;
  action: 'proposed' | 'confirmed' | 'rejected';
  respondedBy?: string; // UUID
  respondedAt?: Date;
  rejectionReason?: string;
}

export type { Delivery, PriceModification, ExtensionRecord, ConfirmationHistoryEntry };

@Table({
  tableName: 'contracts',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['status', 'created_at'] },
    { fields: ['client_id'] },
    { fields: ['doer_id'] },
    { fields: ['job_id'] },
    { fields: ['payment_status'] },
    { fields: ['pairing_code'], unique: true },
    { fields: ['is_deleted'] },
  ],
})
export class Contract extends Model {
  @Column({
    type: DataType.UUID,
    defaultValue: DataType.UUIDV4,
    primaryKey: true,
  })
  declare id: string;

  // ============================================
  // RELATIONSHIPS
  // ============================================

  @ForeignKey(() => Job)
  @AllowNull(false)
  @Index
  @Column(DataType.UUID)
  jobId!: string;

  @BelongsTo(() => Job)
  job!: Job;

  @ForeignKey(() => User)
  @AllowNull(false)
  @Index
  @Column(DataType.UUID)
  clientId!: string;

  @BelongsTo(() => User, 'clientId')
  client!: User;

  @ForeignKey(() => User)
  @AllowNull(false)
  @Index
  @Column(DataType.UUID)
  doerId!: string;

  @BelongsTo(() => User, 'doerId')
  doer!: User;

  // ============================================
  // BASIC CONTRACT INFO
  // ============================================

  @AllowNull(false)
  @Column(DataType.STRING(20))
  type!: 'trabajo' | 'service';

  @AllowNull(false)
  @Column({
    type: DataType.DECIMAL(12, 2),
    validate: {
      min: 0,
    },
  })
  price!: number;

  @Default(0)
  @AllowNull(false)
  @Column({
    type: DataType.DECIMAL(12, 2),
    validate: {
      min: 0,
    },
  })
  commission!: number;

  @AllowNull(false)
  @Column(DataType.DECIMAL(12, 2))
  totalPrice!: number;

  @Default('pending')
  @AllowNull(false)
  @Index
  @Column(DataType.STRING(30))
  status!: ContractStatus;

  // ============================================
  // TERMS & SIGNATURES
  // ============================================

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  termsAccepted!: boolean;

  @Column(DataType.DATE)
  termsAcceptedAt?: Date;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  termsAcceptedByClient!: boolean;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  termsAcceptedByDoer!: boolean;

  @Column(DataType.TEXT)
  clientSignature?: string;

  @Column(DataType.TEXT)
  doerSignature?: string;

  // ============================================
  // SCHEDULING
  // ============================================

  @AllowNull(false)
  @Column(DataType.DATE)
  startDate!: Date;

  @AllowNull(false)
  @Column(DataType.DATE)
  endDate!: Date;

  @Column(DataType.DATE)
  actualStartDate?: Date;

  @Column(DataType.DATE)
  actualEndDate?: Date;

  // ============================================
  // DELIVERIES (JSONB)
  // ============================================

  @Default([])
  @AllowNull(false)
  @Column(DataType.JSONB)
  deliveries!: Delivery[];

  /**
   * Fotos de entrega (pedido del dueño, 2026-11-13): las que deja quien terminó el trabajo para mostrar cómo quedó. Solo las ven las partes del contrato y el
   * equipo. Cada una guarda quién la subió y cuándo (una foto sin autor no sirve de prueba). Hasta `TOPE_DE_FOTOS_DE_ENTREGA` por contrato.
   */
  @Default([])
  @AllowNull(false)
  @Column({ type: DataType.JSONB, field: 'delivery_photos' })
  deliveryPhotos!: Array<{ url: string; nombre: string; bytes: number; subidoPor: 'client' | 'worker'; subidoPorId: string; subidoEl: string }>;

  /**
   * Cuándo las dos partes autorizaron que las fotos del trabajo se publiquen (T&C 6.8: se acepta al contratar). La pone el modelo al crear el contrato.
   * NULL = contrato anterior a la cláusula o cargado a mano por un administrador: ahí se publica solo si las dos lo aceptan.
   */
  @Column({ type: DataType.DATE, field: 'photo_consent_at' })
  photoConsentAt?: Date | null;

  /**
   * Control diario del trabajo, dia por dia.
   *
   * Es opcional a proposito: nadie esta obligado a marcar nada. Sirve para dos
   * cosas y ninguna es burocratica.
   *
   * Primero, frena la alerta de ausencia: cualquier marca reinicia el contador
   * de inactividad, asi que dos partes que se estan entendiendo bien no reciben
   * avisos que no necesitan.
   *
   * Segundo, es evidencia. Un contracargo donde el cliente marco doce dias como
   * trabajados es muy dificil de sostener ante el emisor de la tarjeta.
   *
   * Si marca el trabajador queda pendiente de confirmacion; si marca el
   * cliente queda confirmado, marque o no el trabajador. El cliente es quien
   * recibe el servicio: su palabra alcanza.
   *
   * No influye en pagos, ni en disputas, ni en la reputacion.
   */
  @Default([])
  @AllowNull(false)
  @Column(DataType.JSONB)
  dailyLog!: DailyMark[];

  // ============================================
  // NOTES & CANCELLATION
  // ============================================

  @Column({
    type: DataType.TEXT,
    validate: {
      len: [0, 1000],
    },
  })
  notes?: string;

  @Column({
    type: DataType.TEXT,
    validate: {
      len: [0, 500],
    },
  })
  cancellationReason?: string;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  cancelledBy?: string;

  @BelongsTo(() => User, 'cancelledBy')
  canceller?: User;

  // ============================================
  // PAYMENT & ESCROW
  // ============================================

  @Default('pending')
  @AllowNull(false)
  @Index
  @Column(DataType.STRING(20))
  paymentStatus!: PaymentStatus;

  @Column(DataType.DATE)
  paymentDate?: Date;

  @Default(true)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  escrowEnabled!: boolean;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.DECIMAL(12, 2))
  escrowAmount!: number;

  @Default('pending')
  @AllowNull(false)
  @Column(DataType.STRING(20))
  escrowStatus!: 'pending' | 'held_escrow' | 'released' | 'refunded';

  /**
   * Retencion por alerta de fraude.
   *
   * Es distinta de una disputa y por eso vive aparte. En una disputa hay alguien
   * reclamando; acá hay una sospecha automatica de la pasarela y nadie acusó a
   * nadie. Marcar el contrato como 'disputed' seria decirle al trabajador que
   * el cliente lo denuncio, que es falso y ademas injusto.
   *
   * Frena el pago igual, hasta que un administrador mire el caso y la levante.
   */
  @Column(DataType.DATE)
  fraudHoldAt?: Date;

  @Column(DataType.TEXT)
  fraudHoldReason?: string;

  /** Cuando se levanto. Con fraudHoldAt presente, distingue activa de resuelta. */
  @Column(DataType.DATE)
  fraudHoldClearedAt?: Date;

  @Column(DataType.UUID)
  fraudHoldClearedBy?: string;

  @Column(DataType.STRING)
  escrowPaymentId?: string;

  // Payment verification fields (for admin payout)
  @Column(DataType.STRING)
  paymentProofUrl?: string;

  /** Cuándo el trabajador pidió el cobro de este contrato terminado (solo se puede pedir con el pago liberado; el pago lo hace el equipo). */
  @Column(DataType.DATE)
  payoutRequestedAt?: Date | null;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  paymentProcessedBy?: string;

  @BelongsTo(() => User, 'paymentProcessedBy')
  paymentProcessor?: User;

  @Column(DataType.DATE)
  paymentProcessedAt?: Date;

  @Column(DataType.TEXT)
  paymentAdminNotes?: string;

  // ============================================
  // PAIRING SYSTEM (Match Code)
  // ============================================

  @Index({ unique: true })
  @Column(DataType.STRING(10))
  pairingCode?: string;

  @Column(DataType.DATE)
  pairingGeneratedAt?: Date;

  @Column(DataType.DATE)
  pairingExpiry?: Date;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  clientConfirmedPairing!: boolean;

  @Column(DataType.DATE)
  clientPairingConfirmedAt?: Date;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  doerConfirmedPairing!: boolean;

  @Column(DataType.DATE)
  doerPairingConfirmedAt?: Date;

  // Geolocation captured when each party confirms the pairing code
  @Column(DataType.DECIMAL(10, 7))
  clientPairingLatitude?: number;

  @Column(DataType.DECIMAL(10, 7))
  clientPairingLongitude?: number;

  @Column(DataType.DECIMAL(10, 7))
  doerPairingLatitude?: number;

  @Column(DataType.DECIMAL(10, 7))
  doerPairingLongitude?: number;

  // Distance in meters between client and doer at pairing confirmation
  @Column(DataType.INTEGER)
  pairingDistanceMeters?: number;

  // 'verified' = both within threshold | 'distant' = far apart | 'pending' = not yet both confirmed
  @Default('pending')
  @Column(DataType.STRING(20))
  locationVerificationStatus?: 'pending' | 'verified' | 'distant' | 'skipped' | 'grace_start';

  // ============================================
  // COMPLETION CONFIRMATION
  // ============================================

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  clientConfirmed!: boolean;

  @Column(DataType.DATE)
  clientConfirmedAt?: Date;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  doerConfirmed!: boolean;

  @Column(DataType.DATE)
  doerConfirmedAt?: Date;

  // Timestamp when contract entered awaiting_confirmation status
  // Used for auto-confirm after 2 hours
  @Column(DataType.DATE)
  awaitingConfirmationAt?: Date;

  // Confirmation reminder sent
  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  confirmationReminderSent!: boolean;

  // Who proposed the current hours (UUID of client or doer)
  @Column(DataType.UUID)
  confirmationProposedBy?: string;

  // Proposed actual start/end times
  @Column(DataType.DATE)
  proposedStartTime?: Date;

  @Column(DataType.DATE)
  proposedEndTime?: Date;

  // Notes from the proposer
  @Column(DataType.TEXT)
  confirmationNotes?: string;

  // Rejection reason if the other party rejects
  @Column(DataType.TEXT)
  confirmationRejectionReason?: string;

  // History of confirmation proposals
  @Default([])
  @AllowNull(false)
  @Column(DataType.JSONB)
  confirmationHistory!: ConfirmationHistoryEntry[];

  // ============================================
  // MODIFICATION REQUEST (JSONB)
  // ============================================

  @Column(DataType.JSONB)
  pendingModification?: PendingModification;

  // ============================================
  // REVIEWS
  // ============================================

  @Column(DataType.UUID)
  clientReviewId?: string;

  @Column(DataType.UUID)
  doerReviewId?: string;

  // ============================================
  // CONTRACT EXTENSION
  // ============================================

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  hasBeenExtended!: boolean;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  extensionRequestedBy?: string;

  @BelongsTo(() => User, 'extensionRequestedBy')
  extensionRequester?: User;

  @Column(DataType.DATE)
  extensionRequestedAt?: Date;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  extensionApprovedBy?: string;

  @BelongsTo(() => User, 'extensionApprovedBy')
  extensionApprover?: User;

  @Column(DataType.DATE)
  extensionApprovedAt?: Date;

  @Column(DataType.INTEGER)
  extensionDays?: number;

  @Column(DataType.DECIMAL(12, 2))
  extensionAmount?: number;

  @Column(DataType.TEXT)
  extensionNotes?: string;

  /**
   * El pago de la ampliacion, cuando la extension suma plata.
   *
   * Existe porque aprobar una extension con monto subia contract.price sin
   * cobrarle nada al cliente: la plataforma quedaba debiendole al trabajador
   * mas de lo que tenia retenido, y la diferencia la ponia DOAPP. Ahora los
   * dias se aplican al aprobar y el precio recien sube cuando este pago se
   * acredita.
   */
  @Column(DataType.UUID)
  extensionPaymentId?: string;

  @Column(DataType.DATE)
  originalEndDate?: Date;

  // ============================================
  // PRICE MODIFICATION HISTORY (JSONB Array)
  // ============================================

  @Default([])
  @AllowNull(false)
  @Column(DataType.JSONB)
  priceModificationHistory!: PriceModification[];

  @Column(DataType.DECIMAL(12, 2))
  originalPrice?: number;

  // ============================================
  // EXTENSION HISTORY (JSONB Array)
  // ============================================

  @Default([])
  @AllowNull(false)
  @Column(DataType.JSONB)
  extensionHistory!: ExtensionRecord[];

  // Count of total extensions (for display purposes)
  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  extensionCount!: number;

  // ============================================
  // WORKER PAYMENT ALLOCATION (for multi-worker jobs)
  // ============================================

  // Specific amount allocated to this worker (may differ from equal split)
  @Column(DataType.DECIMAL(12, 2))
  allocatedAmount?: number;

  // Percentage of total job budget allocated to this worker
  @Column(DataType.DECIMAL(5, 2))
  percentageOfBudget?: number;

  /**
   * Con protección de pago o sin ella. Se copia del trabajo al crear el
   * contrato y después no se vuelve a mirar el del trabajo.
   *
   * La copia no es redundancia: si el contrato leyera el modo de la
   * publicación, cambiar esa publicación le cambiaría las reglas a mitad de
   * camino a dos personas que ya se pusieron de acuerdo sobre otras. Lo que
   * acordaron es lo que vale, aunque después el trabajo cambie.
   */
  @Default('escrow')
  @AllowNull(false)
  @Column(DataType.STRING(20))
  paymentMode!: ModoDePago;

  // ============================================
  // TASK CLAIM SYSTEM
  // ============================================

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  hasPendingTaskClaim!: boolean;

  @Column(DataType.DATE)
  taskClaimRequestedAt?: Date;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  taskClaimRequestedBy?: string;

  @BelongsTo(() => User, 'taskClaimRequestedBy')
  taskClaimRequester?: User;

  @Column(DataType.DATE)
  taskClaimNewEndDate?: Date;

  @Column(DataType.TEXT)
  taskClaimReason?: string;

  @Default([])
  @AllowNull(false)
  @Column(DataType.JSONB)
  claimedTaskIds!: string[];

  @Column(DataType.DATE)
  taskClaimRespondedAt?: Date;

  @Column(DataType.STRING(20))
  taskClaimResponse?: 'pending' | 'accepted' | 'rejected';

  @Column(DataType.TEXT)
  taskClaimRejectionReason?: string;

  @Default([])
  @AllowNull(false)
  @Column(DataType.JSONB)
  taskClaimHistory!: Array<{
    claimedTaskIds: string[];
    requestedAt: Date;
    requestedBy: string;
    newEndDate: Date;
    reason: string;
    response?: 'accepted' | 'rejected';
    respondedAt?: Date;
    rejectionReason?: string;
  }>;

  // ============================================
  // DISPUTE
  // ============================================

  @Column(DataType.UUID)
  disputeId?: string;

  @Column(DataType.DATE)
  disputedAt?: Date;

  @Column(DataType.DATE)
  disputeResolvedAt?: Date;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  disputeResolvedBy?: string;

  @BelongsTo(() => User, 'disputeResolvedBy')
  disputeResolver?: User;

  @Column(DataType.TEXT)
  disputeResolution?: string;

  // ============================================
  // SOFT DELETE
  // ============================================

  @Default(false)
  @AllowNull(false)
  @Index
  @Column(DataType.BOOLEAN)
  isDeleted!: boolean;

  @Column(DataType.DATE)
  declare deletedAt?: Date;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  deletedBy?: string;

  @BelongsTo(() => User, 'deletedBy')
  deleter?: User;

  @Column(DataType.TEXT)
  deletionReason?: string;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  infractions!: number;

  @Default(false)
  @AllowNull(false)
  @Column(DataType.BOOLEAN)
  isHidden!: boolean;
  statusHistory: never[] | undefined;

  // ============================================
  // METHODS
  // ============================================

  /**
   * Check if both parties confirmed completion
   */
  isBothPartiesConfirmed(): boolean {
    return this.clientConfirmed && this.doerConfirmed;
  }

  /**
   * Check if contract can be extended
   */
  canBeExtended(): boolean {
    return !this.hasBeenExtended && (this.status === 'in_progress' || this.status === 'accepted');
  }

  /**
   * Check if pairing is complete
   */
  isPairingComplete(): boolean {
    return this.clientConfirmedPairing && this.doerConfirmedPairing;
  }

  /**
   * Check if pairing code is valid
   */
  isPairingCodeValid(): boolean {
    if (!this.pairingCode || !this.pairingExpiry) return false;
    return new Date() < this.pairingExpiry;
  }

  /**
   * Generate pairing code
   */
  generatePairingCode(): string {
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    this.pairingCode = code;
    this.pairingGeneratedAt = new Date();
    this.pairingExpiry = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes
    return code;
  }

  /**
   * Confirm pairing by user
   */
  async confirmPairing(userId: string): Promise<boolean> {
    if (!this.isPairingCodeValid()) return false;

    if (userId === this.clientId) {
      this.clientConfirmedPairing = true;
      this.clientPairingConfirmedAt = new Date();
    } else if (userId === this.doerId) {
      this.doerConfirmedPairing = true;
      this.doerPairingConfirmedAt = new Date();
    } else {
      return false;
    }

    await this.save();
    return this.isPairingComplete();
  }

  /**
   * Add price modification to history
   */
  addPriceModification(
    previousPrice: number,
    newPrice: number,
    modifiedBy: string,
    reason: string,
    transactionId?: string
  ): void {
    if (!this.originalPrice) {
      this.originalPrice = previousPrice;
    }

    this.priceModificationHistory.push({
      previousPrice,
      newPrice,
      modifiedBy,
      modifiedAt: new Date(),
      reason,
      paymentDifference: newPrice - previousPrice,
      transactionId,
    });
  }

  /**
   * Calculate commission
   */
  async calculateCommission(rate: number): Promise<void> {
    const priceNum = typeof this.price === 'string' ? parseFloat(this.price) : this.price;
    this.commission = priceNum * (rate / 100);
    this.totalPrice = priceNum + this.commission;
    await this.save();
  }

  /**
   * Check if contract is active
   */
  isActive(): boolean {
    return this.status === 'in_progress' || this.status === 'accepted';
  }

  /**
   * Check if contract is completed
   */
  isCompleted(): boolean {
    return this.status === 'completed';
  }

  /**
   * Check if contract is cancelled
   */
  isCancelled(): boolean {
    return this.status === 'cancelled';
  }

  /**
   * Release escrow funds
   */
  async releaseEscrow(paymentId?: string): Promise<void> {
    if (this.escrowStatus !== 'held_escrow') {
      throw new Error('Funds are not in escrow');
    }
    this.escrowStatus = 'released';
    if (paymentId) {
      this.escrowPaymentId = paymentId;
    }
    await this.save();
  }

  /**
   * Refund escrow funds
   */
  async refundEscrow(): Promise<void> {
    if (this.escrowStatus !== 'held_escrow') {
      throw new Error('Funds are not in escrow');
    }
    this.escrowStatus = 'refunded';
    await this.save();
  }

  /**
   * Check if pairing is expired
   */
  isPairingExpired(): boolean {
    if (!this.pairingExpiry) return false;
    return new Date() > this.pairingExpiry;
  }

  /**
   * Check if both parties confirmed pairing
   */
  isBothPartiesConfirmedPairing(): boolean {
    return this.clientConfirmedPairing && this.doerConfirmedPairing;
  }

  /**
   * Check if enough time has passed for the doer to confirm (30% of contract duration)
   */
  canDoerConfirm(): boolean {
    if (!this.startDate || !this.endDate) return true;
    const totalDuration = new Date(this.endDate).getTime() - new Date(this.startDate).getTime();
    const elapsed = Date.now() - new Date(this.startDate).getTime();
    return elapsed >= totalDuration * 0.3;
  }

  /**
   * Confirm completion by client or doer (new sequential flow)
   * Step 1: Either party proposes hours → status stays in_progress or goes to awaiting_confirmation
   * Step 2: Other party confirms → completed, or rejects → disputed
   */
  async confirmCompletion(userId: string): Promise<boolean> {
    if (userId === this.clientId) {
      this.clientConfirmed = true;
      this.clientConfirmedAt = new Date();
    } else if (userId === this.doerId) {
      this.doerConfirmed = true;
      this.doerConfirmedAt = new Date();
    } else {
      return false;
    }

    // If both confirmed, mark as completed
    if (this.clientConfirmed && this.doerConfirmed) {
      this.status = 'completed';
      this.actualStartDate = this.proposedStartTime || this.startDate;
      this.actualEndDate = this.proposedEndTime || this.endDate;
    }

    await this.save();
    return this.status === 'completed';
  }

  /**
   * Extend contract
   */
  async extendContract(
    newEndDate: Date,
    reason: string,
    additionalPrice?: number
  ): Promise<void> {
    if (this.hasBeenExtended) {
      throw new Error('Contract has already been extended');
    }

    this.originalEndDate = this.endDate;
    this.endDate = newEndDate;
    this.extensionNotes = reason;
    this.hasBeenExtended = true;
    this.extensionRequestedAt = new Date();

    if (additionalPrice) {
      this.extensionAmount = additionalPrice;
    }

    await this.save();
  }

  /**
   * Calculate extension end date
   */
  getExtensionEndDate(days: number): Date {
    const extensionDate = new Date(this.endDate);
    extensionDate.setDate(extensionDate.getDate() + days);
    return extensionDate;
  }

  /**
   * Modify price
   */
  async modifyPrice(newPrice: number, reason: string, modifiedBy: string): Promise<void> {
    const oldPrice = typeof this.price === 'string' ? parseFloat(this.price) : this.price;

    this.addPriceModification(oldPrice, newPrice, modifiedBy, reason);
    this.price = newPrice;

    // Recalculate commission and total if commission rate is set
    if (this.commission) {
      const rate = (parseFloat(this.commission as any) / oldPrice) * 100;
      await this.calculateCommission(rate);
    }

    await this.save();
  }

  /**
   * Get price modification history
   */
  getPriceHistory(): any[] {
    return this.priceModificationHistory || [];
  }

  /**
   * Add delivery
   */
  async addDelivery(
    description: string,
    files: string[],
    submittedBy: string
  ): Promise<void> {
    if (!this.deliveries) {
      this.deliveries = [];
    }

    const newDelivery: Delivery = {
      id: crypto.randomUUID(),
      description,
      files,
      submittedBy,
      submittedAt: new Date(),
      status: 'pending',
    };

    this.deliveries.push(newDelivery);

    await this.save();
  }

  /**
   * Approve delivery
   */
  async approveDelivery(deliveryId: string, approvedBy: string): Promise<void> {
    const delivery = this.deliveries?.find((d: any) => d.id === deliveryId);
    if (!delivery) {
      throw new Error('Delivery not found');
    }

    delivery.status = 'approved';
    delivery.reviewedBy = approvedBy;
    delivery.reviewedAt = new Date();

    await this.save();
  }

  /**
   * Reject delivery
   */
  async rejectDelivery(
    deliveryId: string,
    rejectedBy: string,
    feedback: string
  ): Promise<void> {
    const delivery = this.deliveries?.find((d: any) => d.id === deliveryId);
    if (!delivery) {
      throw new Error('Delivery not found');
    }

    delivery.status = 'rejected';
    delivery.reviewedBy = rejectedBy;
    delivery.reviewedAt = new Date();
    delivery.feedback = feedback;

    await this.save();
  }

  /**
   * Get pending deliveries
   */
  getPendingDeliveries(): any[] {
    return this.deliveries?.filter((d: any) => d.status === 'pending') || [];
  }

  /**
   * Soft delete contract
   */
  async softDelete(deletedBy?: string): Promise<void> {
    this.isDeleted = true;
    this.deletedAt = new Date();
    if (deletedBy) {
      this.deletedBy = deletedBy;
    }
    await this.save();
  }

  /**
   * Restore contract
   */
  async restore(): Promise<void> {
    this.isDeleted = false;
    this.deletedAt = undefined;
    this.deletedBy = undefined;
    await this.save();
  }

  // ============================================
  // HOOKS
  // ============================================

  /**
   * Validate dates before save
   */
  @BeforeValidate
  static validateDates(instance: Contract) {
    if (instance.endDate && instance.startDate && instance.endDate <= instance.startDate) {
      throw new Error('La fecha de fin debe ser posterior a la fecha de inicio');
    }
  }

  /**
   * Calculate total price
   */
  @BeforeValidate
  static calculateTotalPrice(instance: Contract) {
    if (instance.price !== undefined && instance.commission !== undefined) {
      const priceNum = typeof instance.price === 'string' ? parseFloat(instance.price) : instance.price;
      const commissionNum = typeof instance.commission === 'string' ? parseFloat(instance.commission) : instance.commission;
      instance.totalPrice = priceNum + commissionNum;
    }
  }

  /**
   * El consentimiento de las fotos queda anotado en cada contrato que nace por el camino normal. Quien lo crea sin que las partes hayan contratado en la
   * Plataforma pasa `photoConsentAt: null` y se respeta.
   */
  @BeforeCreate
  static anotarConsentimientoDeFotos(instance: Contract) {
    if (instance.getDataValue('photoConsentAt') === undefined) instance.setDataValue('photoConsentAt', new Date());
  }

  /**
   * Heredar el modo de pago del trabajo.
   *
   * Está en un hook y no en cada sitio que crea contratos porque esos sitios
   * son seis —dos en proposals, tres en contracts, uno en quotes— y el séptimo
   * que alguien escriba no va a acordarse. Un contrato creado sin modo sería
   * un contrato con protección de pago sobre un trabajo que no la tiene: las
   * dos partes creerían cosas distintas sobre dónde está la plata.
   *
   * Si el campo viene puesto explícitamente, se respeta. Si no hay trabajo o
   * no se puede leer, queda 'escrow', que es el modo seguro.
   */
  @BeforeCreate
  static async heredarModoDePago(instance: Contract) {
    if (instance.paymentMode) return;
    if (!instance.jobId) {
      instance.paymentMode = 'escrow';
      return;
    }

    try {
      const trabajo = await Job.findByPk(instance.jobId, { attributes: ['id', 'paymentMode'] });
      instance.paymentMode = (trabajo?.paymentMode as ModoDePago) || 'escrow';
    } catch (e: any) {
      console.warn(`⚠️ No se pudo leer el modo de pago del trabajo ${instance.jobId}: ${e?.message}`);
      instance.paymentMode = 'escrow';
    }
  }

  /**
   * El trabajo sigue al contrato: cuando un contrato pasa a «en curso» (código de emparejamiento, inicio forzado o cualquier ruta que lo
   * guarde), el trabajo publicado pasa a «en curso» en la misma operación. El reloj de inicio usa un UPDATE en bloque y hace lo mismo
   * en `iniciarContratosQueLlegaronASuHora`.
   */
  @AfterUpdate
  static async elTrabajoSigueAlContrato(instance: Contract, opciones?: { transaction?: unknown }) {
    if (!instance.changed('status') || instance.status !== 'in_progress' || !instance.jobId) return;
    await Job.update({ status: 'in_progress' } as never, { where: { id: instance.jobId, status: 'open' } as never, transaction: opciones?.transaction as never });
  }
}

export default Contract;
