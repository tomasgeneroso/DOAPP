/**
 * El tope semanal que comparten los avisos «según lo que la persona hizo» (regla en `shared/momentos/momentos.ts`). Cada aviso enviado deja una marca en
 * `user_moments`; acá está la única forma de contarlas y de reservarlas.
 */
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { DIAS_DEL_TOPE, PREFIJOS_DE_AVISOS_CON_CONTEXTO, TOPE_DE_AVISOS_CON_CONTEXTO_POR_SEMANA } from '../../shared/momentos/momentos.js';

/** Condición SQL: a la persona `columna` todavía le queda lugar esta semana. Usa los reemplazos de `reemplazosDelTope`. */
export const quedaLugarEstaSemana = (columna: string): string => {
  // Se compara el principio de la clave tal cual (sin LIKE, donde el «_» es un comodín y habría que escaparlo).
  const esDeEstosAvisos = PREFIJOS_DE_AVISOS_CON_CONTEXTO.map((p) => `left(t.moment_key, ${p.length}) = '${p}'`).join(' OR ');
  return `(SELECT count(*) FROM user_moments t WHERE t.user_id = ${columna} AND t.seen_at > :desdeElTope AND (${esDeEstosAvisos})) < :topeSemanal`;
};

export const reemplazosDelTope = (ahora: Date) => ({ desdeElTope: new Date(ahora.getTime() - DIAS_DEL_TOPE * 86_400_000).toISOString(), topeSemanal: TOPE_DE_AVISOS_CON_CONTEXTO_POR_SEMANA });

/** Anota que a esta persona se le manda este aviso. false: ya se le había mandado (no se manda de nuevo). */
export async function reservarElAviso(userId: string, clave: string, ahora: Date = new Date()): Promise<boolean> {
  const filas = (await sequelize.query(
    'INSERT INTO user_moments (user_id, moment_key, seen_at) VALUES (:userId, :clave, :ahora) ON CONFLICT DO NOTHING RETURNING moment_key',
    { replacements: { userId, clave, ahora: ahora.toISOString() }, type: QueryTypes.SELECT },
  )) as unknown[];
  return filas.length > 0;
}
