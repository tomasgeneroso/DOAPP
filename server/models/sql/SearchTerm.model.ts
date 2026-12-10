import 'reflect-metadata';
import { DataTypes } from 'sequelize';
import { Table, Column, Model, PrimaryKey, AllowNull, Default } from 'sequelize-typescript';

/**
 * Lo que la gente escribió en el buscador, agrupado por día (decisión del dueño, 2026-12-10; Política de privacidad 1.8): el texto (`term`, ya en minúsculas y sin tildes,
 * ver `terminoParaGuardar`), cuántas veces se buscó y cuántas no encontró nada. NO hay persona, dirección de internet ni hora: no se puede saber quién buscó qué. Se borra a
 * los 400 días. La clave es (día, tipo, texto) y por eso una fila por búsqueda distinta y por día.
 */
@Table({ tableName: 'search_terms', timestamps: false, underscored: true })
export class SearchTerm extends Model {
  @PrimaryKey
  @AllowNull(false)
  @Column(DataTypes.DATEONLY)
  day!: string;

  /** `perfiles` o `trabajos`. */
  @PrimaryKey
  @AllowNull(false)
  @Column(DataTypes.STRING(10))
  kind!: string;

  @PrimaryKey
  @AllowNull(false)
  @Column(DataTypes.STRING(60))
  term!: string;

  @Default(0)
  @AllowNull(false)
  @Column(DataTypes.INTEGER)
  total!: number;

  @Default(0)
  @AllowNull(false)
  @Column(DataTypes.INTEGER)
  withoutResults!: number;
}
