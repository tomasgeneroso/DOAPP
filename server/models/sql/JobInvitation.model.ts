import 'reflect-metadata';
import { DataTypes } from 'sequelize';
import { Table, Column, Model, PrimaryKey, AllowNull, Default, ForeignKey } from 'sequelize-typescript';
import { User } from './User.model.js';
import { Job } from './Job.model.js';

/**
 * Invitación a postularse (pedido del dueño, 2026-12-10; Política de privacidad 1.8): quien publicó un trabajo invita a una persona que podría hacerlo. Una fila por
 * (trabajo, persona invitada): el índice único lo arbitra la base (dos clics a la vez no mandan dos avisos). Invitar NO elige ni contrata a nadie y no obliga a la persona.
 * Se borra con el trabajo o con cualquiera de las dos cuentas.
 *
 * El índice único y las claves van también acá y no solo en la migración: las pruebas arman las tablas desde los modelos.
 */
@Table({
  tableName: 'job_invitations',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'job_invitations_una_por_persona', unique: true, fields: ['job_id', 'worker_id'] },
    { name: 'job_invitations_del_trabajador', fields: ['worker_id', 'created_at'] },
    { name: 'job_invitations_de_quien_invita', fields: ['invited_by', 'created_at'] },
  ],
})
export class JobInvitation extends Model {
  @PrimaryKey
  @Default(DataTypes.UUIDV4)
  @Column(DataTypes.UUID)
  declare id: string;

  // `references` directo (sin asociación): igual que la migración, para que las tablas armadas desde el modelo lleven las mismas claves foráneas en cascada.
  @ForeignKey(() => Job)
  @AllowNull(false)
  @Column({ type: DataTypes.UUID, field: 'job_id', references: { model: 'jobs', key: 'id' }, onDelete: 'CASCADE' } as any)
  jobId!: string;

  /** La persona a la que se invita. */
  @ForeignKey(() => User)
  @AllowNull(false)
  @Column({ type: DataTypes.UUID, field: 'worker_id', references: { model: 'users', key: 'id' }, onDelete: 'CASCADE' } as any)
  workerId!: string;

  /** Quien publicó el trabajo y la invitó. */
  @ForeignKey(() => User)
  @AllowNull(false)
  @Column({ type: DataTypes.UUID, field: 'invited_by', references: { model: 'users', key: 'id' }, onDelete: 'CASCADE' } as any)
  invitedBy!: string;
}

export default JobInvitation;
