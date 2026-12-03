import { Table, Column, Model, DataType, Default, AllowNull, PrimaryKey } from 'sequelize-typescript';
import type { CambiosPedidos, DatosDeLaTarea, EstadoDelCambio, RolEnElCambio, TipoDeCambio } from '../../../shared/jobs/cambiosDeTareas.js';

export interface RespuestaGuardada {
  userId: string;
  acepta: boolean;
  el: string;
  motivo?: string | null;
}

/**
 * Cada vez que se cambia o se quita una tarea queda una fila (pedido del dueño, 2026-12-03): es la cronología que ven quien contrató, quien trabaja y el equipo. Con alguien elegido el
 * cambio se PIDE (`pending`) y lo aplica la aceptación de la otra parte (`applied`); si lo rechazan (`rejected`) o lo retira quien lo pidió (`cancelled`) la tarea queda como estaba. Sin
 * nadie elegido se aplica directo (`direct`). La regla está en `shared/jobs/cambiosDeTareas.ts`.
 *
 * `previousData` guarda cómo era la tarea: al quitarla la fila de `job_tasks` desaparece y esto es lo único que dice cuál era. Sin clave foránea a propósito: el rastro no se pierde si se borra
 * la tarea, el trabajo o una cuenta.
 */
@Table({
  tableName: 'job_task_changes',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'job_task_changes_por_trabajo', fields: ['job_id', 'created_at'] },
    // Un solo pedido pendiente por tarea: lo arbitra la base.
    { name: 'job_task_changes_una_pendiente_por_tarea', unique: true, fields: ['task_id'], where: { status: 'pending' } },
  ],
})
export class JobTaskChange extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column(DataType.UUID)
  declare id: string;

  @AllowNull(false)
  @Column(DataType.UUID)
  jobId!: string;

  @AllowNull(false)
  @Column(DataType.UUID)
  taskId!: string;

  @AllowNull(false)
  @Column(DataType.STRING(10))
  kind!: TipoDeCambio;

  @AllowNull(false)
  @Default('pending')
  @Column(DataType.STRING(16))
  status!: EstadoDelCambio;

  @AllowNull(false)
  @Column(DataType.UUID)
  requestedBy!: string;

  @AllowNull(false)
  @Column(DataType.STRING(10))
  requestedByRole!: RolEnElCambio;

  /** Cómo era la tarea antes del cambio. */
  @AllowNull(false)
  @Column(DataType.JSONB)
  previousData!: DatosDeLaTarea;

  /** Lo que se pide para una edición (solo los campos que se piden); null al quitar. */
  @AllowNull(true)
  @Column(DataType.JSONB)
  proposedData?: CambiosPedidos | null;

  @AllowNull(true)
  @Column(DataType.TEXT)
  reason?: string | null;

  /** Quiénes tienen que aceptar (los que eran al pedirlo). Vacío si se hizo directo. */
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

export default JobTaskChange;
