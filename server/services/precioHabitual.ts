import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { conSistema } from '../db/contextoRls.js';
import { MESES_PARA_EL_PRECIO_HABITUAL, MINIMO_DE_TRABAJOS_PARA_PRECIO_HABITUAL } from '../../shared/busqueda/ajuste.js';

/**
 * El precio habitual de cada persona: la MEDIANA de lo que cobró en sus contratos terminados de los últimos 24 meses (de los rubros pedidos, si se sabe cuáles). Con menos de
 * 2 trabajos no hay precio habitual: es un solo dato, no un hábito. Sirve solo para ORDENAR una búsqueda con presupuesto (`shared/busqueda/ajuste.ts`): el número no sale
 * de acá hacia ninguna pantalla.
 *
 * Los contratos son privados de sus partes (RLS): se leen como sistema, porque esta es una consulta pública y solo devuelve una mediana por persona.
 */
export async function preciosHabituales(ids: string[], rubros: string[]): Promise<Map<string, number>> {
  const salida = new Map<string, number>();
  if (ids.length === 0) return salida;
  const filas = (await conSistema(() =>
    sequelize.query(
      `SELECT c.doer_id AS id, percentile_cont(0.5) WITHIN GROUP (ORDER BY c.price)::float AS mediana
         FROM contracts c
         JOIN jobs j ON j.id = c.job_id
        WHERE c.doer_id IN (:ids)
          AND c.status = 'completed'
          AND c.price > 0
          AND j.deleted_at IS NULL
          AND c.created_at >= NOW() - (:meses * INTERVAL '1 month')
          ${rubros.length > 0 ? 'AND j.category IN (:rubros)' : ''}
        GROUP BY c.doer_id
       HAVING COUNT(*) >= :minimo`,
      { replacements: { ids, rubros, meses: MESES_PARA_EL_PRECIO_HABITUAL, minimo: MINIMO_DE_TRABAJOS_PARA_PRECIO_HABITUAL }, type: QueryTypes.SELECT },
    ),
  )) as Array<{ id: string; mediana: number }>;
  for (const f of filas) if (Number.isFinite(f.mediana) && f.mediana > 0) salida.set(String(f.id), f.mediana);
  return salida;
}
