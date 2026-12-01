import { Table, Column, Model, DataType, Default, AllowNull, PrimaryKey } from 'sequelize-typescript';

/** Por qué puerta salió. Los pagos y devoluciones que ya pasan por el libro de acciones (`payment_actions`) no se anotan acá: esas filas cuentan solas. */
export type OrigenDelEgreso = 'retiro' | 'reembolso_transferencia' | 'cancelacion';

export type TipoDeEgreso = 'pago' | 'devolucion';

/**
 * La plata que salió por la mano de una persona del equipo y no pasa por `payment_actions` (que es por contrato: un retiro o un reembolso no entran).
 * Es lo que hace que el tope diario del rol la sume. Una fila con `releasedAt` es una operación que no se llegó a hacer: no cuenta, y queda como rastro.
 */
@Table({
  tableName: 'team_money_outflows',
  timestamps: true,
  underscored: true,
  indexes: [
    // La misma operación apretada dos veces por la misma persona cuenta una vez: lo arbitra la base.
    { name: 'team_money_outflows_una_por_operacion', unique: true, fields: ['source', 'reference', 'admin_id'], where: { released_at: null } },
    { name: 'team_money_outflows_cuenta_del_dia', fields: ['admin_id', 'created_at'] },
  ],
})
export class TeamMoneyOutflow extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column(DataType.UUID)
  declare id: string;

  /** Sin clave foránea a propósito: el rastro de la plata no se pierde ni traba el borrado de una cuenta. */
  @AllowNull(false)
  @Column(DataType.UUID)
  adminId!: string;

  @AllowNull(false)
  @Column(DataType.STRING(16))
  kind!: TipoDeEgreso;

  @AllowNull(false)
  @Column(DataType.STRING(32))
  source!: OrigenDelEgreso;

  /** El id del retiro, del pedido de cancelación o del reembolso. */
  @AllowNull(false)
  @Column(DataType.STRING(160))
  reference!: string;

  @AllowNull(false)
  @Column(DataType.DECIMAL(14, 2))
  amount!: number;

  @AllowNull(true)
  @Column(DataType.DATE)
  releasedAt?: Date | null;
}

export default TeamMoneyOutflow;
