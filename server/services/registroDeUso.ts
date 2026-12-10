import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { CONTADORES_DE_BUSQUEDA, DIAS_QUE_SE_GUARDA_EL_USO, MINUTOS_PARA_VISITA_NUEVA, MS_DE_BUSQUEDA_LENTA, MS_DE_BUSQUEDA_RAPIDA, SEGUNDOS_MAXIMOS_SUMADOS } from '../../shared/metricas/definiciones.js';
import { diaArgentino } from '../../shared/fechas/zonaArgentina.js';

/** El día en hora argentina (UTC−3, sin horario de verano). */
export { diaArgentino };

export const PLATAFORMAS = ['web', 'android', 'ios'] as const;
export type Plataforma = (typeof PLATAFORMAS)[number];

/**
 * Un latido de uso. Se resuelve en UNA sola sentencia (dos pestañas a la vez no duplican la fila ni se pisan): el primer latido del día crea la fila con una
 * visita; los siguientes suman el tiempo si llegan seguidos, y cuentan una visita nueva si pasaron más de 30 minutos.
 */
export async function anotarLatido(userId: string, plataforma: Plataforma, ahora: Date = new Date()): Promise<void> {
  await sequelize.query(
    `INSERT INTO activity_days (user_id, day, platform, sessions, seconds, first_seen_at, last_seen_at)
     VALUES (:userId, :dia, :plataforma, 1, 0, :ahora, :ahora)
     ON CONFLICT (user_id, day, platform) DO UPDATE SET
       sessions = activity_days.sessions + CASE WHEN EXTRACT(EPOCH FROM (EXCLUDED.last_seen_at - activity_days.last_seen_at)) > :silencio THEN 1 ELSE 0 END,
       seconds = activity_days.seconds + CASE WHEN EXTRACT(EPOCH FROM (EXCLUDED.last_seen_at - activity_days.last_seen_at)) BETWEEN 0 AND :tope
         THEN ROUND(EXTRACT(EPOCH FROM (EXCLUDED.last_seen_at - activity_days.last_seen_at)))::int ELSE 0 END,
       last_seen_at = GREATEST(activity_days.last_seen_at, EXCLUDED.last_seen_at)`,
    { replacements: { userId, plataforma, dia: diaArgentino(ahora), ahora: ahora.toISOString(), silencio: MINUTOS_PARA_VISITA_NUEVA * 60, tope: SEGUNDOS_MAXIMOS_SUMADOS }, type: QueryTypes.INSERT },
  );
}

export async function sumarAlContador(nombre: 'apk_download' | 'app_first_open', ahora: Date = new Date()): Promise<void> {
  await sequelize.query(
    `INSERT INTO usage_counters (day, name, total) VALUES (:dia, :nombre, 1)
     ON CONFLICT (day, name) DO UPDATE SET total = usage_counters.total + 1`,
    { replacements: { dia: diaArgentino(ahora), nombre }, type: QueryTypes.INSERT },
  );
}

export interface BusquedaParaContar {
  tipo: 'perfiles' | 'trabajos';
  /** No devolvió ningún resultado. */
  sinResultados: boolean;
  /** Solo se encontró algo corrigiendo un error de tipeo (solo perfiles). */
  corregida?: boolean;
  /** Lo que tardó el servidor en contestar. */
  ms: number;
}

/** Qué contadores suma una búsqueda. Pura (se prueba sin base). Nunca lleva el texto buscado: ni nombre, ni persona, ni IP. */
export function contadoresDeUnaBusqueda(b: BusquedaParaContar): string[] {
  const C = CONTADORES_DE_BUSQUEDA;
  const nombres: string[] = [b.tipo === 'perfiles' ? C.perfiles : C.trabajos];
  if (b.sinResultados) nombres.push(b.tipo === 'perfiles' ? C.perfilesSinResultados : C.trabajosSinResultados);
  if (b.corregida && b.tipo === 'perfiles') nombres.push(C.perfilesCorregidas);
  nombres.push(b.ms >= MS_DE_BUSQUEDA_LENTA ? C.lenta : b.ms >= MS_DE_BUSQUEDA_RAPIDA ? C.normal : C.rapida);
  return nombres;
}

/**
 * Anota UNA búsqueda en los contadores del día (una sola sentencia). Es una medición: si falla no puede romper la búsqueda, así que quien la llama no espera el
 * resultado ni se entera del error (se traga acá a propósito).
 */
export async function anotarBusqueda(b: BusquedaParaContar, ahora: Date = new Date()): Promise<void> {
  try {
    const nombres = contadoresDeUnaBusqueda(b);
    const valores = nombres.map((_, i) => `(:dia, :n${i}, 1)`).join(', ');
    const replacements: Record<string, string> = { dia: diaArgentino(ahora) };
    nombres.forEach((n, i) => { replacements[`n${i}`] = n; });
    await sequelize.query(
      `INSERT INTO usage_counters (day, name, total) VALUES ${valores}
       ON CONFLICT (day, name) DO UPDATE SET total = usage_counters.total + 1`,
      { replacements, type: QueryTypes.INSERT },
    );
  } catch {
    // Medir no puede romper buscar.
  }
}

/** Borra el registro de uso más viejo que lo que se guarda (13 meses). */
export async function borrarUsoViejo(ahora: Date = new Date()): Promise<void> {
  const limite = diaArgentino(new Date(ahora.getTime() - DIAS_QUE_SE_GUARDA_EL_USO * 86_400_000));
  await sequelize.query('DELETE FROM activity_days WHERE day < :limite', { replacements: { limite } });
}
