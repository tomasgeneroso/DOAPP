import { Table, Column, Model, DataType, Default, AllowNull, PrimaryKey } from 'sequelize-typescript';
import type { EstadoDelCambio } from '../../../shared/jobs/cambiosDeTareas.js';
import type { RespuestaGuardada } from './JobTaskChange.model.js';

export interface LineaGuardada {
  clave: string;
  etiqueta: string;
  de: string;
  a: string;
}

/**
 * Los pedidos de cambio del TRABAJO con alguien elegido (pedido del dueño, 2026-12-03): descripción, lugar y demás lo acordado no se cambian solos; quien contrató lo PIDE (`pending`) y lo
 * aplica la aceptación de TODAS las personas elegidas (`applied`); si alguien rechaza (`rejected`), lo retira quien lo pidió (`cancelled`) o termina el contrato sin respuesta (`expired`), el
 * trabajo queda como estaba. La regla está en `shared/jobs/cambiosDelTrabajo.ts`.
 *
 * `previousData` guarda las columnas como eran y `proposedData` las nuevas (las que se aplican al aceptar); `summary` guarda el texto «antes → después» de ese momento, que es lo que muestra
 * el historial aunque el trabajo siga cambiando. Sin clave foránea a propósito: el rastro no se pierde si se borra el trabajo o una cuenta.
 */
@Table({
  tableName: 'job_changes',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'job_changes_por_trabajo', fields: ['job_id', 'created_at'] },
    // Un solo pedido pendiente por trabajo: lo arbitra la base.
    { name: 'job_changes_uno_pendiente_por_trabajo', unique: true, fields: ['job_id'], where: { status: 'pending' } },
  ],
})
export class JobChange extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column(DataType.UUID)
  declare id: string;

  @AllowNull(false)
  @Column(DataType.UUID)
  jobId!: string;

  @AllowNull(false)
  @Default('pending')
  @Column(DataType.STRING(16))
  status!: EstadoDelCambio;

  @AllowNull(false)
  @Column(DataType.UUID)
  requestedBy!: string;

  /** Las columnas del trabajo como eran. */
  @AllowNull(false)
  @Column(DataType.JSONB)
  previousData!: Record<string, unknown>;

  /** Las columnas con los valores nuevos: lo que se aplica al aceptar. */
  @AllowNull(false)
  @Column(DataType.JSONB)
  proposedData!: Record<string, unknown>;

  /** El texto «antes → después» de cada cosa que cambia, tal como se leía al pedirlo. */
  @AllowNull(false)
  @Default([])
  @Column(DataType.JSONB)
  summary!: LineaGuardada[];

  /** Quiénes tienen que aceptar (las personas elegidas al pedirlo). */
  @AllowNull(false)
  @Default([])
  @Column(DataType.JSONB)
  mustAnswer!: string[];

  @AllowNull(false)
  @Default([])
  @Column(DataType.JSONB)
  responses!: RespuestaGuardada[];

  @AllowNull(true)
  @Column(DataType.DATE)
  resolvedAt?: Date | null;
}

export default JobChange;
