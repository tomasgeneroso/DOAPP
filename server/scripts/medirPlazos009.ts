/**
 * Spec 009, T1 — mide, sin escribir nada, cuánto difieren hoy los plazos de los contratos terminados de la fecha de fin del formulario
 * (`end_date`), que pasa a ser la única (R8). Solo cuenta: nunca nombres, correos ni montos de nadie.
 *
 *  - Plazo de reclamo de hoy: se cuenta desde `updated_at` (server/routes/disputes.ts).
 *  - Liquidación de hoy: desde `client_confirmed_at`, si no `updated_at` (services/liberacionDeSaldo.ts, pagableDesde).
 *  - Horas reales: `actual_end_date` y `proposed_end_time` (R9: quedan como registro).
 *  - Cuántos esperan en «Pagos a trabajadores» (lo que el dueño marca como pagado en T8).
 *
 * «Distinto» es más de una hora de diferencia. «Más tarde» quiere decir que hoy ese plazo vence DESPUÉS de end_date + 7: con 009 se acorta.
 *
 * Uso: npx tsx server/scripts/medirPlazos009.ts
 */
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export interface MedicionDePlazos {
  terminados: number;
  reclamoDistinto: number;
  reclamoMasTarde: number;
  reclamoMaxDiasDeMas: number;
  liquidacionDistinta: number;
  liquidacionMasTarde: number;
  liquidacionMaxDiasDeMas: number;
  finRealDistinto: number;
  finRealDespuesDelPactado: number;
  finPropuestoDistinto: number;
  esperandoPendingPayout: number;
  esperandoConfirmadoParaPago: number;
  esperandoCobroPendiente: number;
  /** Contratos vigentes o terminados de publicaciones con fin flexible y sin fecha de fin: su `end_date` es una estimación (inicio + duración estimada). */
  flexiblesSinFin: number;
}

const HORA = 3600;

/** `soloContratos` restringe la medición a esos contratos (lo usan las pruebas, que comparten la base). */
export async function medirPlazos009(soloContratos?: string[]): Promise<MedicionDePlazos> {
  const filtro = soloContratos ? `AND c.id IN (:ids)` : '';
  const replacements = { ids: soloContratos && soloContratos.length ? soloContratos : ['00000000-0000-0000-0000-000000000000'] };
  const [m] = await sequelize.query<Record<string, string | number | null>>(
    `SELECT
       count(*) AS terminados,
       count(*) FILTER (WHERE abs(extract(epoch FROM c.updated_at - c.end_date)) > ${HORA}) AS reclamo_distinto,
       count(*) FILTER (WHERE extract(epoch FROM c.updated_at - c.end_date) > ${HORA}) AS reclamo_mas_tarde,
       coalesce(max(greatest(0, extract(epoch FROM c.updated_at - c.end_date)) / 86400), 0) AS reclamo_max,
       count(*) FILTER (WHERE abs(extract(epoch FROM coalesce(c.client_confirmed_at, c.updated_at) - c.end_date)) > ${HORA}) AS liq_distinta,
       count(*) FILTER (WHERE extract(epoch FROM coalesce(c.client_confirmed_at, c.updated_at) - c.end_date) > ${HORA}) AS liq_mas_tarde,
       coalesce(max(greatest(0, extract(epoch FROM coalesce(c.client_confirmed_at, c.updated_at) - c.end_date)) / 86400), 0) AS liq_max,
       count(*) FILTER (WHERE c.actual_end_date IS NOT NULL AND abs(extract(epoch FROM c.actual_end_date - c.end_date)) > ${HORA}) AS real_distinto,
       count(*) FILTER (WHERE c.actual_end_date IS NOT NULL AND extract(epoch FROM c.actual_end_date - c.end_date) > ${HORA}) AS real_despues,
       count(*) FILTER (WHERE c.proposed_end_time IS NOT NULL AND abs(extract(epoch FROM c.proposed_end_time - c.end_date)) > ${HORA}) AS propuesto_distinto
     FROM contracts c
     WHERE c.status::text = 'completed' ${filtro}`,
    { replacements, type: QueryTypes.SELECT },
  );
  const contar = async (sql: string) =>
    Number((await sequelize.query<{ n: string }>(sql, { replacements, type: QueryTypes.SELECT }))[0]?.n ?? 0);
  const filtroC = soloContratos ? `AND c.id IN (:ids)` : '';
  const filtroP = soloContratos ? `AND p.contract_id IN (:ids)` : '';
  const filtroB = soloContratos ? `AND b.related_contract_id IN (:ids)` : '';
  const n = (v: unknown) => Math.round((Number(v) || 0) * 10) / 10;
  return {
    terminados: n(m.terminados),
    reclamoDistinto: n(m.reclamo_distinto),
    reclamoMasTarde: n(m.reclamo_mas_tarde),
    reclamoMaxDiasDeMas: n(m.reclamo_max),
    liquidacionDistinta: n(m.liq_distinta),
    liquidacionMasTarde: n(m.liq_mas_tarde),
    liquidacionMaxDiasDeMas: n(m.liq_max),
    finRealDistinto: n(m.real_distinto),
    finRealDespuesDelPactado: n(m.real_despues),
    finPropuestoDistinto: n(m.propuesto_distinto),
    esperandoPendingPayout: await contar(`SELECT count(*) AS n FROM contracts c WHERE c.payment_status::text = 'pending_payout' ${filtroC}`),
    esperandoConfirmadoParaPago: await contar(`SELECT count(DISTINCT p.contract_id) AS n FROM payments p WHERE p.status::text = 'confirmed_for_payout' AND p.contract_id IS NOT NULL ${filtroP}`),
    esperandoCobroPendiente: await contar(
      `SELECT count(DISTINCT b.related_contract_id) AS n FROM balance_transactions b
        WHERE b.type::text = 'payment' AND b.status::text = 'pending' AND b.related_contract_id IS NOT NULL ${filtroB}`,
    ),
    flexiblesSinFin: await contar(
      `SELECT count(*) AS n FROM contracts c JOIN jobs j ON j.id = c.job_id
        WHERE j.end_date_flexible = true AND j.end_date IS NULL AND c.status::text NOT IN ('cancelled', 'rejected') ${filtroC}`,
    ),
  };
}

async function principal(): Promise<void> {
  const r = await medirPlazos009();
  console.log('Spec 009 · T1 · medición de plazos (solo conteos)');
  console.log(`Contratos terminados: ${r.terminados}`);
  console.log(`Plazo de reclamo de hoy distinto de end_date: ${r.reclamoDistinto} (vence más tarde: ${r.reclamoMasTarde}, hasta ${r.reclamoMaxDiasDeMas} días de más)`);
  console.log(`Liquidación de hoy distinta de end_date: ${r.liquidacionDistinta} (más tarde: ${r.liquidacionMasTarde}, hasta ${r.liquidacionMaxDiasDeMas} días de más)`);
  console.log(`Fin real (actual_end_date) distinto del pactado: ${r.finRealDistinto} (después del pactado: ${r.finRealDespuesDelPactado})`);
  console.log(`Fin propuesto (proposed_end_time) distinto del pactado: ${r.finPropuestoDistinto}`);
  console.log(`Esperando en «Pagos a trabajadores»: pending_payout ${r.esperandoPendingPayout} · confirmados para pago ${r.esperandoConfirmadoParaPago} · cobro pendiente ${r.esperandoCobroPendiente}`);
  console.log(`Contratos de publicaciones con fin flexible y sin fecha de fin: ${r.flexiblesSinFin}`);
  await sequelize.close();
  process.exit(0);
}

if (process.argv[1]?.endsWith('medirPlazos009.ts')) void principal();
