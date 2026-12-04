import 'reflect-metadata';
import { DataTypes, Op } from 'sequelize';
import { Table, Column, Model, PrimaryKey, AllowNull, Default } from 'sequelize-typescript';

/**
 * El regalo por terminar la encuesta de mercado: UNA publicación libre de comisión (suma uno a `users.free_contracts_remaining` al canjearse), de uso único, con un código que se manda
 * por correo y que sirve por el enlace o escrito. Política de privacidad, 1.6.
 *  - `codeHash`: huella del código (el código en sí solo viaja en el correo).
 *  - `emailKey`: huella del correo normalizado (sin puntos de Gmail ni «+etiqueta»): impide mandar dos regalos a la misma casilla y no permite recuperar el correo.
 *  - `email`: el correo, solo mientras haga falta para mandar el regalo: se borra al canjear, al vencer o a los pocos días de un envío que no salió.
 *  - `redeemedBy`: la cuenta que lo canjeó (un índice único: a lo sumo UN regalo de la encuesta por cuenta).
 *
 * Los tres índices únicos son lo que hace cumplir las reglas aunque dos pedidos lleguen a la vez (la migración y `ensureSchema` crean los mismos): se declaran también acá porque
 * las pruebas y el desarrollo arman las tablas desde los modelos.
 */
@Table({
  tableName: 'survey_gifts',
  timestamps: false,
  underscored: true,
  indexes: [
    { name: 'survey_gifts_email_key', fields: ['email_key'], unique: true },
    { name: 'survey_gifts_code_hash', fields: ['code_hash'], unique: true },
    { name: 'survey_gifts_one_per_user', fields: ['redeemed_by'], unique: true, where: { redeemed_by: { [Op.ne]: null } } },
  ],
})
export class SurveyGift extends Model {
  @PrimaryKey
  @Default(DataTypes.UUIDV4)
  @Column(DataTypes.UUID)
  declare id: string;

  @AllowNull(false)
  @Column(DataTypes.STRING(64))
  emailKey!: string;

  @Column(DataTypes.STRING(254))
  email?: string | null;

  @AllowNull(false)
  @Column(DataTypes.STRING(64))
  codeHash!: string;

  @Default(0)
  @AllowNull(false)
  @Column(DataTypes.INTEGER)
  sendAttempts!: number;

  @Column(DataTypes.DATE)
  sentAt?: Date | null;

  @AllowNull(false)
  @Column(DataTypes.DATE)
  expiresAt!: Date;

  // `references` directo (sin asociación): igual que la migración, para que las tablas armadas desde el modelo lleven la misma clave foránea.
  @Column({ type: DataTypes.UUID, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' })
  redeemedBy?: string | null;

  @Column(DataTypes.DATE)
  redeemedAt?: Date | null;

  @Default(DataTypes.NOW)
  @AllowNull(false)
  @Column(DataTypes.DATE)
  declare createdAt: Date;
}
