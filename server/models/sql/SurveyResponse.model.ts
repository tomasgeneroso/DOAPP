import 'reflect-metadata';
import { DataTypes } from 'sequelize';
import { Table, Column, Model, PrimaryKey, AllowNull, Default } from 'sequelize-typescript';

/**
 * Una respuesta de la encuesta de mercado (`shared/encuesta/preguntas.ts`). Se guarda SIN correo, SIN dirección de internet y con el DÍA (no la hora): así no hay forma de unirla
 * a quien dejó su correo para el regalo, que se guarda aparte (`SurveyGift`). Política de privacidad, 1.6.
 */
@Table({ tableName: 'survey_responses', timestamps: false, underscored: true })
export class SurveyResponse extends Model {
  @PrimaryKey
  @Default(DataTypes.UUIDV4)
  @Column(DataTypes.UUID)
  declare id: string;

  @AllowNull(false)
  @Column(DataTypes.STRING(10))
  surveyVersion!: string;

  @AllowNull(false)
  @Column(DataTypes.JSONB)
  answers!: Record<string, string | string[]>;

  /** Día argentino en que se contestó. */
  @AllowNull(false)
  @Column(DataTypes.DATEONLY)
  day!: string;
}
