/**
 * Spec 009, T8b — los contratos que el listado de T8 da como «esperando» y que el panel no deja marcar: trabajos de VARIOS lugares. Con la regla
 * anterior a 009 su cobro se acreditaba al saldo del trabajador al terminar, pero el contrato quedaba en `pending_payout` igual (el estado no se
 * cerraba nunca). «Pagos a trabajadores» no los muestra porque pagarlos ahí sería pagarlos dos veces.
 *
 * Por cada uno mira si el cobro ya entró al saldo del trabajador y dice qué corresponde:
 *  - `ya_cobro`: hay UN crédito al saldo por el monto que se le debe → solo falta cerrar el estado (contrato y pago a `completed`). No mueve plata.
 *  - `acreditar`: no hay ningún crédito → se acredita por el mismo camino que un cierre de hoy (services/cobroAlTerminar.ts, con su fecha de liquidación).
 *  - `revisar`: dos o más créditos, o un monto distinto → no se toca: lo mira el dueño.
 *
 * Sin `--aplicar` solo lee. Con `--aplicar` hace lo de `ya_cobro` y `acreditar`, deja cada cambio en la auditoría de dinero y nunca toca `revisar`.
 *
 * Uso: npx tsx server/scripts/cerrarEsperasDeVariosLugares009.ts [--aplicar]
 */
import { QueryTypes } from 'sequelize';
import { sequelize, registerModels } from '../config/database.js';

export type AccionDeLaEspera = 'ya_cobro' | 'acreditar' | 'revisar';

export interface EsperaDeVariosLugares {
  contratoId: string;
  trabajo: string;
  /** Lo que se le debe (payoutAmount.ts, la misma cuenta que el cierre). */
  monto: number;
  creditos: Array<{ id: string; monto: number; fecha: string }>;
  accion: AccionDeLaEspera;
  motivo: string;
  aplicado: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** `soloContratos` restringe la revisión a esos contratos (lo usan las pruebas, que comparten la base). */
export async function cerrarEsperasDeVariosLugares009(opciones: { aplicar?: boolean; soloContratos?: string[] } = {}): Promise<EsperaDeVariosLugares[]> {
  const filtro = opciones.soloContratos ? 'AND c.id IN (:ids)' : '';
  const replacements = { ids: opciones.soloContratos && opciones.soloContratos.length ? opciones.soloContratos : ['00000000-0000-0000-0000-000000000000'] };
  const contratos = await sequelize.query<{ id: string; titulo: string | null; doer: string }>(
    `SELECT c.id, j.title AS titulo, c.doer_id AS doer
       FROM contracts c JOIN jobs j ON j.id = c.job_id
      WHERE c.status::text = 'completed' AND c.payment_status::text = 'pending_payout' AND coalesce(j.max_workers, 1) > 1 ${filtro}
      ORDER BY c.updated_at ASC`,
    { replacements, type: QueryTypes.SELECT },
  );

  const { Contract } = await import('../models/sql/Contract.model.js');
  const { Payment } = await import('../models/sql/Payment.model.js');
  const { Job } = await import('../models/sql/Job.model.js');
  const { montoParaElTrabajador } = await import('../services/payoutAmount.js');
  const { acreditarElCobroAlTerminar } = await import('../services/cobroAlTerminar.js');
  const { logMoneyEvent } = await import('../utils/auditLog.js');
  const { conSistema } = await import('../db/contextoRls.js');
  const { Op } = await import('sequelize');

  const salida: EsperaDeVariosLugares[] = [];
  for (const c of contratos) {
    // Un crédito al saldo del trabajador por este contrato, con cualquiera de las formas con que se anotó (antes de related_contract_id iba en la metadata).
    const creditos = await sequelize.query<{ id: string; amount: string; created_at: Date }>(
      `SELECT id, amount, created_at FROM balance_transactions
        WHERE user_id = :doer AND type::text = 'payment' AND status::text = 'completed' AND amount > 0
          AND coalesce(metadata->>'fueraDelSaldo', 'false') <> 'true'
          AND (related_contract_id = :id OR metadata->>'contractId' = :id::text OR (metadata->>'relatedModel' = 'Contract' AND metadata->>'relatedId' = :id::text))
        ORDER BY created_at ASC`,
      { replacements: { doer: c.doer, id: c.id }, type: QueryTypes.SELECT },
    );
    const datos = await conSistema(async () => {
      const contrato: any = await Contract.findByPk(String(c.id));
      const pago: any = await Payment.findOne({ where: { contractId: String(c.id) } as any, order: [['createdAt', 'ASC']] });
      const job: any = await Job.findByPk(String(contrato.jobId), { attributes: ['id', 'title', 'maxWorkers', 'price'] });
      return { contrato, pago, job, monto: r2(montoParaElTrabajador(contrato, pago).neto) };
    });
    const lista = creditos.map((x) => ({ id: String(x.id), monto: r2(Number(x.amount)), fecha: new Date(x.created_at).toISOString() }));

    let accion: AccionDeLaEspera;
    let motivo: string;
    if (lista.length === 0) {
      accion = 'acreditar';
      motivo = 'No hay ningún crédito al saldo del trabajador por este contrato: nunca cobró.';
    } else if (lista.length === 1 && Math.abs(lista[0].monto - datos.monto) < 0.01) {
      accion = 'ya_cobro';
      motivo = `Ya cobró por su saldo el ${new Date(lista[0].fecha).toLocaleDateString('es-AR')}: solo falta cerrar el estado.`;
    } else if (lista.length === 1) {
      accion = 'revisar';
      motivo = `Hay un crédito de $${lista[0].monto} y se le deben $${datos.monto}: los montos no coinciden.`;
    } else {
      accion = 'revisar';
      motivo = `Hay ${lista.length} créditos al saldo por este contrato (suman $${r2(lista.reduce((s, x) => s + x.monto, 0))}): puede haber cobrado de más.`;
    }

    let aplicado = false;
    if (opciones.aplicar && accion === 'ya_cobro') {
      await conSistema(async () => {
        await Contract.update({ paymentStatus: 'completed' } as any, { where: { id: String(c.id), paymentStatus: 'pending_payout' } as any });
        await Payment.update({ status: 'completed' } as any, { where: { contractId: String(c.id), status: { [Op.in]: ['held_escrow', 'confirmed_for_payout'] } } as any });
      });
      await logMoneyEvent({ action: 'MULTIWORKER_PAYOUT_STATUS_CLOSED', actor: 'script:cerrarEsperasDeVariosLugares009', severity: 'low', description: 'Contrato de varios lugares ya cobrado por saldo: se cerró el estado que había quedado en pending_payout (no mueve plata)', contractId: String(c.id), userId: String(c.doer), monto: datos.monto, moneda: 'ARS', metadata: { credito: lista[0].id } });
      aplicado = true;
    } else if (opciones.aplicar && accion === 'acreditar') {
      const r = await acreditarElCobroAlTerminar({ contract: datos.contrato, payment: datos.pago, job: datos.job, monto: datos.monto });
      await logMoneyEvent({ action: 'MULTIWORKER_PAYOUT_CREDITED', actor: 'script:cerrarEsperasDeVariosLugares009', severity: 'high', description: 'Contrato de varios lugares sin ningún crédito al saldo: se acreditó por el cierre de 009', contractId: String(c.id), userId: String(c.doer), monto: datos.monto, moneda: 'ARS', metadata: { resultado: r } });
      aplicado = true;
    }

    salida.push({ contratoId: String(c.id), trabajo: String(c.titulo || 'Trabajo'), monto: datos.monto, creditos: lista, accion, motivo, aplicado });
  }
  return salida;
}

async function principal(): Promise<void> {
  const aplicar = process.argv.includes('--aplicar');
  await registerModels();
  await sequelize.authenticate();
  const filas = await cerrarEsperasDeVariosLugares009({ aplicar });
  console.log(`Spec 009 · T8b · contratos de varios lugares en pending_payout: ${filas.length} ${aplicar ? '(APLICANDO)' : '(solo lectura; con --aplicar se corrigen)'}`);
  for (const f of filas) {
    console.log('');
    console.log(`• Contrato ${f.contratoId} — «${f.trabajo}» · se le debe $${f.monto}`);
    console.log(`  ${f.accion}: ${f.motivo}${f.aplicado ? ' → HECHO' : ''}`);
    for (const x of f.creditos) console.log(`    - crédito ${x.id.slice(0, 8)} de $${x.monto} el ${new Date(x.fecha).toLocaleDateString('es-AR')}`);
  }
  await sequelize.close();
  process.exit(0);
}

if (process.argv[1]?.endsWith('cerrarEsperasDeVariosLugares009.ts')) void principal();
