/**
 * Spec 008, T8 — borra de STAGING las publicaciones «a cotizar» que quedaron de antes (decisión del dueño, C3/C9: «borralas, son todas de
 * staging»). En producción no hay ninguna y nada se borra ahí: el script se niega a correr contra la base de producción.
 *
 * Qué borra, por cada publicación con `pricing_mode = 'quote'`: sus cotizaciones, postulaciones, conversaciones (con sus mensajes), tareas,
 * cambios e invitaciones, y la publicación. Una publicación a cotizar que tenga un contrato o un pago NO se borra: se lista aparte y se deja
 * (no debería existir: al aceptar una cotización el trabajo pasaba a precio fijo).
 *
 * Uso:
 *   npx tsx server/scripts/borrarACotizarDeStaging.ts            solo lista (no escribe nada)
 *   npx tsx server/scripts/borrarACotizarDeStaging.ts --borrar   borra lo listado, todo junto (si algo falla, no borra nada)
 *
 * Solo números e identificadores de publicación: nunca nombres, correos ni montos de nadie.
 */
import { QueryTypes, Transaction } from 'sequelize';
import { sequelize } from '../config/database.js';
import { BASE_DE_PRODUCCION } from '../config/guardaDeStaging.js';

/** Bases en las que se permite: la de staging y las de pruebas. Cualquier otra (en especial la de producción) se rechaza. */
export function baseHabilitada(nombre: string): boolean {
  const base = nombre.trim().toLowerCase();
  if (!base || base === BASE_DE_PRODUCCION) return false;
  return /staging|test|e2e|ci\b|_ci$/.test(base);
}

export interface ResultadoDeLaLimpieza {
  base: string;
  aBorrar: string[];
  conContratoOPago: string[];
  borradas: number;
}

async function columnaExiste(tabla: string, columna: string, t?: Transaction): Promise<boolean> {
  const [r] = await sequelize.query<{ n: string }>(
    `SELECT count(*) AS n FROM information_schema.columns WHERE table_name = :tabla AND column_name = :columna`,
    { replacements: { tabla, columna }, type: QueryTypes.SELECT, transaction: t },
  );
  return Number(r.n) > 0;
}

async function tablaExiste(tabla: string, t?: Transaction): Promise<boolean> {
  const [r] = await sequelize.query<{ n: string }>(`SELECT count(*) AS n FROM information_schema.tables WHERE table_name = :tabla`, {
    replacements: { tabla },
    type: QueryTypes.SELECT,
    transaction: t,
  });
  return Number(r.n) > 0;
}

export async function borrarACotizarDeStaging(opciones: { borrar: boolean; base?: string }): Promise<ResultadoDeLaLimpieza> {
  const base = opciones.base ?? String(sequelize.getDatabaseName());
  if (!baseHabilitada(base)) {
    throw new Error(`Se niega a correr contra la base «${base}»: solo staging o pruebas (spec 008, T8). En producción no se borra nada.`);
  }
  const vacio: ResultadoDeLaLimpieza = { base, aBorrar: [], conContratoOPago: [], borradas: 0 };
  if (!(await columnaExiste('jobs', 'pricing_mode'))) return vacio;

  const candidatas = await sequelize.query<{ id: string; atada: boolean }>(
    `SELECT j.id,
            (EXISTS (SELECT 1 FROM contracts c WHERE c.job_id = j.id) OR EXISTS (SELECT 1 FROM payments p WHERE p.job_id = j.id)) AS atada
       FROM jobs j WHERE j.pricing_mode = 'quote' ORDER BY j.created_at`,
    { type: QueryTypes.SELECT },
  );
  const aBorrar = candidatas.filter((c) => !c.atada).map((c) => c.id);
  const conContratoOPago = candidatas.filter((c) => c.atada).map((c) => c.id);
  if (!opciones.borrar || aBorrar.length === 0) return { base, aBorrar, conContratoOPago, borradas: 0 };

  const borradas = await sequelize.transaction(async (t) => {
    const ids = { replacements: { ids: aBorrar }, transaction: t };
    // Lo que apunta a la publicación sin borrarse solo: primero los hijos, después la publicación.
    for (const tabla of ['quotes', 'proposals', 'job_task_changes', 'job_tasks', 'job_changes', 'job_invitations']) {
      if (await tablaExiste(tabla, t)) await sequelize.query(`DELETE FROM ${tabla} WHERE job_id IN (:ids)`, ids);
    }
    if (await tablaExiste('conversations', t)) {
      if (await tablaExiste('chat_messages', t)) {
        await sequelize.query(`DELETE FROM chat_messages WHERE conversation_id IN (SELECT id FROM conversations WHERE job_id IN (:ids))`, ids);
      }
      await sequelize.query(`DELETE FROM conversations WHERE job_id IN (:ids)`, ids);
    }
    if (await columnaExiste('portfolio_items', 'linked_job', t)) {
      await sequelize.query(`UPDATE portfolio_items SET linked_job = NULL WHERE linked_job IN (:ids)`, ids);
    }
    const [, n] = await sequelize.query(`DELETE FROM jobs WHERE id IN (:ids) AND pricing_mode = 'quote'`, ids);
    return Number((n as any)?.rowCount ?? n ?? 0);
  });
  return { base, aBorrar, conContratoOPago, borradas };
}

async function principal(): Promise<void> {
  const borrar = process.argv.includes('--borrar');
  try {
    const r = await borrarACotizarDeStaging({ borrar });
    console.log(`Base: ${r.base}`);
    console.log(`Publicaciones a cotizar para borrar: ${r.aBorrar.length}${r.aBorrar.length ? ' (' + r.aBorrar.join(', ') + ')' : ''}`);
    if (r.conContratoOPago.length) console.log(`⚠️  A cotizar con contrato o pago (NO se borran, revisar a mano): ${r.conContratoOPago.join(', ')}`);
    console.log(borrar ? `🗑️  Borradas: ${r.borradas}` : 'Solo listado: no se borró nada (para borrar, agregar --borrar).');
    await sequelize.close();
    process.exit(0);
  } catch (e: any) {
    console.error(`❌ ${e.message}`);
    await sequelize.close();
    process.exit(1);
  }
}

if (process.argv[1]?.endsWith('borrarACotizarDeStaging.ts')) void principal();
