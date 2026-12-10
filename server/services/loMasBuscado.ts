import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { diaArgentino } from '../../shared/fechas/zonaArgentina.js';
import { DIAS_QUE_SE_GUARDA_EL_USO } from '../../shared/metricas/definiciones.js';

/**
 * Lo más buscado en el buscador, para el dueño y marketing (`/admin/metricas`, «Búsqueda»). Sale de `search_terms`: texto, tipo, cuántas veces y cuántas no encontró nada,
 * SIN personas, dirección de internet ni hora (no existen en la tabla). Política de privacidad 1.8.
 */
export const VENTANAS_EN_DIAS = [7, 30, 90, DIAS_QUE_SE_GUARDA_EL_USO] as const;
export const MAXIMO_DE_TERMINOS_QUE_SE_MUESTRAN = 100;

export interface TerminoBuscado {
  texto: string;
  tipo: 'perfiles' | 'trabajos';
  veces: number;
  sinResultados: number;
}

export interface LoMasBuscado {
  desde: string;
  hasta: string;
  dias: number;
  terminos: TerminoBuscado[];
  /** Total de búsquedas con texto guardado en la ventana (no solo las que se muestran). */
  busquedasGuardadas: number;
}

export interface OpcionesDeLoMasBuscado {
  dias?: unknown;
  tipo?: unknown;
  soloSinResultados?: unknown;
}

/** Los días pedidos: el más cercano de los permitidos (un valor raro no rompe nada). */
export function ventanaPedida(dias: unknown): number {
  const n = Number(dias);
  if (!Number.isFinite(n)) return 30;
  return VENTANAS_EN_DIAS.reduce((mejor, v) => (Math.abs(v - n) < Math.abs(mejor - n) ? v : mejor), 30 as number);
}

export async function loMasBuscado(opciones: OpcionesDeLoMasBuscado = {}, ahora: Date = new Date()): Promise<LoMasBuscado> {
  const dias = ventanaPedida(opciones.dias);
  const hasta = diaArgentino(ahora);
  const desde = diaArgentino(new Date(ahora.getTime() - (dias - 1) * 86_400_000));
  const tipo = opciones.tipo === 'perfiles' || opciones.tipo === 'trabajos' ? opciones.tipo : null;
  const soloVacias = opciones.soloSinResultados === true || opciones.soloSinResultados === '1' || opciones.soloSinResultados === 'true';

  const replacements = { desde, hasta, tipo, limite: MAXIMO_DE_TERMINOS_QUE_SE_MUESTRAN };
  const filtro = `day BETWEEN :desde AND :hasta ${tipo ? 'AND kind = :tipo' : ''}`;
  const filas = (await sequelize.query(
    `SELECT term AS texto, kind AS tipo, SUM(total)::int AS veces, SUM(without_results)::int AS "sinResultados"
       FROM search_terms
      WHERE ${filtro}
      GROUP BY term, kind
     ${soloVacias ? 'HAVING SUM(without_results) > 0' : ''}
      ORDER BY ${soloVacias ? 'SUM(without_results)' : 'SUM(total)'} DESC, term ASC
      LIMIT :limite`,
    { replacements, type: QueryTypes.SELECT },
  )) as TerminoBuscado[];
  const [suma] = (await sequelize.query(`SELECT COALESCE(SUM(total), 0)::int AS total FROM search_terms WHERE ${filtro}`, { replacements, type: QueryTypes.SELECT })) as Array<{ total: number }>;
  return { desde, hasta, dias, terminos: filas.map((f) => ({ ...f, veces: Number(f.veces), sinResultados: Number(f.sinResultados) })), busquedasGuardadas: Number(suma?.total ?? 0) };
}
