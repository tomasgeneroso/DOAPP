/**
 * Spec 009, T8 (R7) — lista, sin escribir nada, los contratos que todavía esperan en «Pagos a trabajadores», para que el dueño los marque como
 * pagados con «Marcar como pagado» antes de cortar las salidas viejas (bloque C). Un contrato espera si cumple una de estas:
 *  - `pending_payout`: el contrato terminó y nadie le pagó al trabajador;
 *  - `pago_confirmado_para_pagar`: su pago está «confirmado para pagar» (`confirmed_for_payout`);
 *  - `cobro_pendiente`: hay un asiento de cobro «pending» del contrato (el camino viejo de un solo lugar).
 *
 * De cada uno dice si aparece en la lista del panel (y si no, por qué: lo explica `explicarPagoAlTrabajador`), el trabajo y el monto que se le debe.
 * No muestra nombres ni correos: el dueño los ve al abrir el contrato en el panel.
 *
 * El bloque C no empieza hasta que esto dé cero en staging.
 *
 * Uso: npx tsx server/scripts/listarPagosEnEspera009.ts
 */
import { QueryTypes } from 'sequelize';
import { sequelize, registerModels } from '../config/database.js';

export type MotivoDeEspera = 'pending_payout' | 'pago_confirmado_para_pagar' | 'cobro_pendiente';

export interface ContratoEnEspera {
  contratoId: string;
  trabajo: string;
  estadoDelContrato: string;
  estadoDelPago: string;
  terminoEl: string | null;
  esperaPor: MotivoDeEspera[];
  /** Lo que se le debe al trabajador (la misma cuenta que usa «Marcar como pagado»: payoutAmount.ts). */
  monto: number;
  /** ¿Lo encuentra en «Pagos a trabajadores» para marcarlo? */
  enLaLista: boolean;
  motivos: string[];
}

interface Fila {
  id: string;
  titulo: string | null;
  estado: string;
  pago: string;
  termino: Date | null;
  pp: boolean;
  conf: boolean;
  asiento: boolean;
}

const HAY_PAGO_CONFIRMADO = `EXISTS (SELECT 1 FROM payments p WHERE p.contract_id = c.id AND p.status::text = 'confirmed_for_payout')`;
const HAY_COBRO_PENDIENTE = `EXISTS (SELECT 1 FROM balance_transactions b WHERE b.related_contract_id = c.id AND b.type::text = 'payment' AND b.status::text = 'pending')`;

/** `soloContratos` restringe el listado a esos contratos (lo usan las pruebas, que comparten la base). */
export async function listarPagosEnEspera009(soloContratos?: string[]): Promise<ContratoEnEspera[]> {
  const filtro = soloContratos ? 'AND c.id IN (:ids)' : '';
  const replacements = { ids: soloContratos && soloContratos.length ? soloContratos : ['00000000-0000-0000-0000-000000000000'] };
  const filas = await sequelize.query<Fila>(
    `SELECT c.id, j.title AS titulo, c.status::text AS estado, c.payment_status::text AS pago,
            coalesce(c.client_confirmed_at, c.end_date) AS termino,
            (c.payment_status::text = 'pending_payout') AS pp,
            ${HAY_PAGO_CONFIRMADO} AS conf,
            ${HAY_COBRO_PENDIENTE} AS asiento
       FROM contracts c LEFT JOIN jobs j ON j.id = c.job_id
      WHERE (c.payment_status::text = 'pending_payout' OR ${HAY_PAGO_CONFIRMADO} OR ${HAY_COBRO_PENDIENTE})
        ${filtro}
      ORDER BY termino ASC NULLS LAST`,
    { replacements, type: QueryTypes.SELECT },
  );

  const { explicarPagoAlTrabajador } = await import('../services/pagosAlTrabajador.js');
  const { montoParaElTrabajador } = await import('../services/payoutAmount.js');
  const { Contract } = await import('../models/sql/Contract.model.js');
  const { Payment } = await import('../models/sql/Payment.model.js');
  const { conSistema } = await import('../db/contextoRls.js');

  const salida: ContratoEnEspera[] = [];
  for (const f of filas) {
    const esperaPor: MotivoDeEspera[] = [];
    if (f.pp) esperaPor.push('pending_payout');
    if (f.conf) esperaPor.push('pago_confirmado_para_pagar');
    if (f.asiento) esperaPor.push('cobro_pendiente');
    const explicacion = await explicarPagoAlTrabajador(String(f.id));
    const monto = await conSistema(async () => {
      const contrato: any = await Contract.findByPk(String(f.id));
      const pago: any = await Payment.findOne({ where: { contractId: String(f.id) } as any, order: [['createdAt', 'ASC']] });
      return montoParaElTrabajador(contrato, pago).neto;
    });
    salida.push({
      contratoId: String(f.id),
      trabajo: String(f.titulo || 'Trabajo'),
      estadoDelContrato: f.estado,
      estadoDelPago: f.pago,
      terminoEl: f.termino ? new Date(f.termino).toISOString() : null,
      esperaPor,
      monto: Math.round(Number(monto) * 100) / 100,
      enLaLista: explicacion.enLaLista,
      motivos: explicacion.motivos,
    });
  }
  return salida;
}

const pesos = (n: number) => '$' + n.toLocaleString('es-AR', { minimumFractionDigits: 2 });

async function principal(): Promise<void> {
  // Solo registra los modelos: `initDatabase` escribe en la base al arrancar y este script solo lee.
  await registerModels();
  await sequelize.authenticate();
  const filas = await listarPagosEnEspera009();
  console.log(`Spec 009 · T8 · contratos que esperan el pago al trabajador: ${filas.length}`);
  for (const f of filas) {
    console.log('');
    console.log(`• Contrato ${f.contratoId} — «${f.trabajo}»`);
    const termino = f.terminoEl ? new Date(f.terminoEl).toLocaleDateString('es-AR') : '—';
    console.log(`  Terminó: ${termino} · contrato ${f.estadoDelContrato} · pago ${f.estadoDelPago} · espera por: ${f.esperaPor.join(', ')}`);
    console.log(`  Se le debe al trabajador: ${pesos(f.monto)}`);
    console.log(f.enLaLista ? '  Está en «Pagos a trabajadores»: se marca desde ahí.' : '  NO está en «Pagos a trabajadores»:');
    for (const m of f.motivos) console.log(`    - ${m}`);
  }
  await sequelize.close();
  process.exit(0);
}

if (process.argv[1]?.endsWith('listarPagosEnEspera009.ts')) void principal();
