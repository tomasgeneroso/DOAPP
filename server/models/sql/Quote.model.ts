import 'reflect-metadata';
import {
  Table,
  Column,
  Model,
  DataType,
  Default,
  AllowNull,
  Index,
  ForeignKey,
  BelongsTo,
  BeforeCreate,
} from 'sequelize-typescript';
import { User } from './User.model.js';
import { Job } from './Job.model.js';

export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired' | 'cancelled';

export interface QuoteItem {
  qty: number;
  description: string;
  unitPrice: number;
  amount: number;
}

export interface QuotePartyInfo {
  name: string;
  address?: string;
  city?: string;
  cuit?: string;
  email?: string;
  phone?: string;
}

@Table({
  tableName: 'quotes',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['sender_id', 'status'] },
    { fields: ['recipient_id', 'status'] },
    { fields: ['job_id'] },
    { fields: ['conversation_id'] },
    { fields: ['status'] },
  ],
})
export class Quote extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  // Obligatorio en la BASE (migración 20261216110000), no en el modelo: lo pone el hook @BeforeCreate, que corre DESPUÉS de validar.
  @Column({ type: DataType.STRING(20), unique: true })
  quoteNumber!: string;

  @Default('sent')
  @AllowNull(false)
  @Column(DataType.STRING(20))
  status!: QuoteStatus;

  @ForeignKey(() => User)
  @AllowNull(false)
  @Column(DataType.UUID)
  senderId!: string;

  @BelongsTo(() => User, 'senderId')
  sender!: User;

  @ForeignKey(() => User)
  @AllowNull(false)
  @Column(DataType.UUID)
  recipientId!: string;

  @BelongsTo(() => User, 'recipientId')
  recipient!: User;

  @AllowNull(true)
  @ForeignKey(() => Job)
  @Column(DataType.UUID)
  jobId?: string;

  @BelongsTo(() => Job)
  job?: Job;

  @AllowNull(true)
  @Column(DataType.UUID)
  proposalId?: string;

  @AllowNull(true)
  @Column(DataType.UUID)
  conversationId?: string;

  @AllowNull(false)
  @Column(DataType.STRING(200))
  title!: string;

  @Default([])
  @AllowNull(false)
  @Column(DataType.JSONB)
  items!: QuoteItem[];

  @AllowNull(false)
  @Column(DataType.DECIMAL(12, 2))
  subtotal!: number;

  @Default(21)
  @AllowNull(false)
  @Column(DataType.DECIMAL(5, 2))
  taxRate!: number;

  @AllowNull(false)
  @Column(DataType.DECIMAL(12, 2))
  taxAmount!: number;

  @Default([])
  @AllowNull(false)
  @Column(DataType.JSONB)
  otherTaxes!: Array<{ name: string; rate: number; amount: number }>;

  @AllowNull(false)
  @Column(DataType.DECIMAL(12, 2))
  total!: number;

  @AllowNull(true)
  @Column(DataType.TEXT)
  notes?: string;

  @AllowNull(true)
  @Column(DataType.STRING(200))
  paymentTerms?: string;

  @AllowNull(true)
  @Column(DataType.DATE)
  validUntil?: Date;

  @AllowNull(true)
  @Column(DataType.TEXT)
  rejectionReason?: string;

  @Default(0)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  revisionCount!: number;

  /** Contraoferta de quien recibió la cotización: el TOTAL que propone pagar (la cotización queda «rechazada» hasta que el emisor la acepte o la edite). */
  @AllowNull(true)
  @Column(DataType.DECIMAL(12, 2))
  counterOfferAmount?: number | null;

  @AllowNull(true)
  @Column(DataType.TEXT)
  counterOfferNote?: string | null;

  @AllowNull(true)
  @Column(DataType.JSONB)
  senderInfo?: QuotePartyInfo;

  @AllowNull(true)
  @Column(DataType.JSONB)
  recipientInfo?: QuotePartyInfo;

  @BeforeCreate
  static async generateQuoteNumber(instance: Quote): Promise<void> {
    // De una secuencia de la base, no de un conteo: con RLS cada persona ve solo sus cotizaciones y el conteo repetía números (ver services/numeroDeTicket.ts).
    const { siguienteNumeroDeCotizacion } = await import('../../services/numeroDeTicket.js');
    instance.quoteNumber = await siguienteNumeroDeCotizacion(Quote.sequelize as any);
  }
}

export default Quote;
