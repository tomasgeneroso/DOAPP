/**
 * Investiga un movimiento de saldo o una publicación: qué es, quién lo hizo, qué pago lo respalda y qué quedó en la auditoría. Solo LEE.
 *
 * Reúne en una salida lo que antes había que buscar a mano en la base (y con los nombres de columna que tiene cada tabla).
 *
 * Uso (en el servidor, desde la carpeta de la app):
 *   npx tsx server/scripts/investigarMovimiento.ts --movimiento=<id del asiento>
 *   npx tsx server/scripts/investigarMovimiento.ts --publicacion=<id de la publicación>
 *   npx tsx server/scripts/investigarMovimiento.ts --email=alguien@correo.com        (todos los movimientos de esa cuenta)
 *   npx tsx server/scripts/investigarMovimiento.ts --pago-al-trabajador=<id de un pago, un contrato o una publicación>
 *     (lo que mira el panel para decir «falta pagar al trabajador», SIN nombres ni correos: la salida se puede pegar en una conversación)
 */
import { Op } from 'sequelize';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDatabase } from '../config/database.js';
import { esPermisoDenegado, explicarPermisoDenegado } from '../services/permisosDeLaBase.js';
import { idCompletoDePublicacion } from '../services/vinculosDeId.js';
import { User } from '../models/sql/User.model.js';
import { Job } from '../models/sql/Job.model.js';
import { Payment } from '../models/sql/Payment.model.js';
import { AuditLog } from '../models/sql/AuditLog.model.js';
import BalanceTransaction from '../models/sql/BalanceTransaction.model.js';
import { quienConfirmoElPago } from '../services/controlesDeDinero.js';

const carpeta = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(carpeta, '../../.env') });

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const pesos = (n: unknown) => `$${(Number(n) || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ES_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const quien = async (id?: string | null) => {
  if (!id) return '(nadie anotado)';
  // Un asiento hecho por el sistema trae `actor.id = 'system'` (no es una cuenta): buscarlo como id daba «invalid input syntax for type uuid» y cortaba toda la salida.
  if (!ES_ID.test(String(id))) return `${id} (automático, no es una cuenta)`;
  const u: any = await User.findByPk(id, { attributes: ['id', 'name', 'email', 'role'] });
  return u ? `${u.name} <${u.email}> [${u.role}]` : `usuario ${id} (ya no existe)`;
};

async function mostrarPublicacion(jobId: string) {
  const j: any = await Job.findByPk(jobId);
  if (!j) return console.log(`\nPublicación ${jobId}: no existe`);
  console.log(`\n== Publicación "${j.title}" (${j.id}) ==`);
  console.log(`   estado: ${j.status} · precio: ${pesos(j.price)} · dueño: ${await quien(j.clientId)}`);
  // La «marca de pagada» (publication_paid) es solo un indicador de la publicación: puede estar en «no» aunque exista un pago registrado (por ejemplo, después de
  // una cancelación o una reprogramación). Lo que importa es el pago registrado y quién lo confirmó.
  console.log(`   marca «pagada» de la publicación (publication_paid): ${j.publicationPaid ? 'sí' : 'no'} · pago registrado: ${j.publicationPaymentId || 'NINGUNO'} · crédito vinculado: ${pesos(j.publicationCredit)}`);
  console.log(`   cancelada por: ${await quien(j.cancelledById)} (rol: ${j.cancelledByRole || '-'}) el ${j.cancelledAt ? new Date(j.cancelledAt).toLocaleString('es-AR') : '-'}`);
  console.log(`   motivo: ${j.cancellationReason || '-'}`);
  console.log(`   revisada/aprobada por: ${await quien(j.reviewedBy)} el ${j.reviewedAt ? new Date(j.reviewedAt).toLocaleString('es-AR') : '-'}`);
  if (j.publicationPaymentId) {
    const p: any = await Payment.findByPk(j.publicationPaymentId);
    console.log(p ? `   pago: ${pesos(p.amount)} ${p.currency} · estado ${p.status} · medio ${p.paymentMethod} · MP: ${p.mercadopagoStatus || '-'}` : '   pago: el registro no existe');
    if (p) {
      console.log(`   pagó: ${await quien(p.payerId)}`);
      console.log(`   aprobado por: ${await quien(p.approvedBy)}${p.approvedBy && String(p.approvedBy) === String(p.payerId) ? '   ⚠ LA MISMA CUENTA QUE PAGÓ' : ''}`);
      const conf = quienConfirmoElPago(p);
      console.log(`   confirmación: ${conf ?? 'nadie'}${(conf ?? '').startsWith('por un administrador') ? ' (a mano: ninguna pasarela comprobó que el dinero entró)' : ''}`);
    }
  } else {
    console.log('   ⚠ No hay pago registrado: nunca entró plata por esta publicación (contrato libre de comisión, de prueba o cargada a mano).');
  }
  // El registro de acciones apunta a lo que se tocó: la publicación y SU PAGO (ahí queda quién lo aprobó).
  const ids = [jobId, ...(j.publicationPaymentId ? [String(j.publicationPaymentId)] : [])];
  const logs: any[] = await AuditLog.findAll({ where: { targetId: ids } as any, order: [['createdAt', 'ASC']], limit: 100 });
  console.log(`   auditoría (${logs.length}):`);
  for (const l of logs) console.log(`     ${new Date(l.createdAt).toLocaleString('es-AR')} · ${l.targetModel} · ${l.action} · ${await quien(l.performedBy)} · ${l.description}`);

  // TODOS los pagos del trabajo, no solo el que figura como «de la publicación»: un trabajo que se canceló y se volvió a pagar tiene uno por cada intento, y
  // sin verlos juntos no se distingue un pago doble de un pago nuevo después de una devolución.
  const pagos: any[] = await Payment.findAll({
    where: { [Op.or]: [{ jobId }, ...(j.publicationPaymentId ? [{ id: j.publicationPaymentId }] : [])] } as any,
    attributes: ['id', 'paymentType', 'status', 'amount', 'currency', 'paymentMethod', 'createdAt', 'refundedAmount'],
    order: [['createdAt', 'ASC']],
  });
  console.log(`   pagos del trabajo (${pagos.length}):`);
  for (const p of pagos) {
    const vigente = String(p.id) === String(j.publicationPaymentId) ? ' ← el que figura en la publicación' : '';
    console.log(`     ${new Date(p.createdAt).toLocaleString('es-AR')} · ${p.id} · ${p.paymentType} · ${p.status} · ${pesos(p.amount)} ${p.currency || ''} · ${p.paymentMethod || '-'}${Number(p.refundedAmount) > 0 ? ` · devuelto ${pesos(p.refundedAmount)}` : ''}${vigente}`);
  }
  // Y el libro de saldo de quien publicó que nombra este trabajo: se ve qué se acreditó y qué se descontó por cada intento.
  const idsDePagos = new Set(pagos.map((p) => String(p.id)));
  const libro: any[] = await BalanceTransaction.findAll({ where: { userId: j.clientId } as any, order: [['createdAt', 'ASC']], limit: 500 });
  const delTrabajo = libro.filter((m) => String(m.metadata?.jobId ?? '') === String(jobId) || String(m.metadata?.relatedId ?? '') === String(jobId) || idsDePagos.has(String(m.metadata?.pagoId ?? '')) || idsDePagos.has(String(m.metadata?.pagoOrigenId ?? '')));
  console.log(`   movimientos de saldo de quien publicó que nombran este trabajo (${delTrabajo.length}):`);
  for (const m of delTrabajo) console.log(`     ${new Date(m.createdAt).toLocaleString('es-AR')} · ${m.id} · ${m.type} · ${m.status} · ${pesos(m.amount)} · saldo ${pesos(m.balanceBefore)} → ${pesos(m.balanceAfter)} · ${m.description}`);
}

async function mostrarMovimiento(m: any) {
  console.log(`\n== Movimiento ${m.id} ==`);
  console.log(`   ${new Date(m.createdAt).toLocaleString('es-AR')} · tipo ${m.type} · ${pesos(m.amount)} · estado ${m.status}`);
  console.log(`   saldo antes → después: ${pesos(m.balanceBefore)} → ${pesos(m.balanceAfter)}`);
  console.log(`   cuenta: ${await quien(m.userId)}`);
  console.log(`   detalle: ${m.description}`);
  const meta = m.metadata || {};
  if (meta.actor) console.log(`   lo hizo: ${meta.actor.tipo} · ${await quien(meta.actor.id)}`);
  console.log(`   origen: ${meta.origen || '-'} · pago anotado: ${meta.pagoId || 'NINGUNO'}`);
  console.log(`   metadata completa: ${JSON.stringify(meta)}`);
  if (meta.jobId) await mostrarPublicacion(String(meta.jobId));
}

/**
 * «Ya le pagué al trabajador y en Pagos sigue diciendo que falta» (pedido del dueño, 2026-12-07). Con cualquier id (pago, contrato o publicación) muestra lo que
 * mira el panel: el estado de la publicación y de cada contrato, el cobro en el libro, si está en «Pagos a trabajadores» y por qué, y los pagos del trabajo.
 * No imprime nombres, correos ni datos bancarios.
 */
async function mostrarPagoAlTrabajador(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Pegá el id completo (36 caracteres) de un pago, un contrato o una publicación.');
  const { Contract } = await import('../models/sql/Contract.model.js');
  const { resumenesDeTrabajos } = await import('../services/panelDePublicaciones.js');
  const { explicarPagoAlTrabajador } = await import('../services/pagosAlTrabajador.js');
  const corto = (x: unknown) => (x ? String(x).slice(0, 8) : '-');
  const fecha = (x: unknown) => new Date(String(x)).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });

  const pago: any = await Payment.findByPk(id, { attributes: ['id', 'jobId', 'contractId', 'metadata'] });
  const contrato: any = await Contract.findByPk(String(pago?.contractId ?? id), { attributes: ['id', 'jobId'] });
  const jobId = contrato?.jobId ?? pago?.jobId ?? pago?.metadata?.jobId ?? id;
  const j: any = await Job.findByPk(String(jobId), { paranoid: false, attributes: ['id', 'status', 'maxWorkers', 'publicationPaid', 'publicationPaymentId', 'cancellationRequestedAt'] });
  if (!j) throw new Error(`«${id}» no es un pago, un contrato ni una publicación (o no tiene publicación).`);

  console.log(`\n== Pago al trabajador · publicación ${j.id} ==`);
  console.log(`   lo buscado es ${pago ? 'un pago' : contrato && String(contrato.id) === id ? 'un contrato' : 'la publicación'}`);
  console.log(`   publicación: estado ${j.status} · lugares ${Number(j.maxWorkers) || 1} · pagada ${j.publicationPaid ? 'sí' : 'no'} · su pago ${corto(j.publicationPaymentId)}`);
  const resumen = (await resumenesDeTrabajos([j])).get(String(j.id));
  if (resumen) console.log(`   el panel dice: «${resumen.estadoFinal.rotulo}» · contrato «${resumen.contrato.rotulo}» · pago «${resumen.pago.rotulo}»${resumen.alerta ? ` · alerta: ${resumen.alerta}` : ''}`);

  const contratos: any[] = await Contract.findAll({ where: { jobId: j.id } as any, attributes: ['id', 'status', 'paymentStatus', 'paymentProcessedAt'], order: [['createdAt', 'ASC']] });
  for (const c of contratos) {
    console.log(`   contrato ${c.id}: estado ${c.status} · pago al trabajador «${c.paymentStatus}» · marcado como pagado: ${c.paymentProcessedAt ? fecha(c.paymentProcessedAt) : 'no'}`);
    const asientos: any[] = await BalanceTransaction.findAll({ where: { relatedContractId: c.id, type: 'payment' } as any, attributes: ['status', 'amount', 'metadata'] });
    for (const a of asientos) {
      const como = a.metadata?.fueraDelSaldo ? 'transferido por el equipo (fuera del saldo)' : a.status === 'completed' ? 'acreditado a su saldo' : 'pendiente de transferir';
      console.log(`      cobro en el libro: ${a.status} · ${pesos(a.amount)} · ${como}${a.metadata?.disponibleDesde ? ` · retirable desde ${fecha(a.metadata.disponibleDesde)}` : ''}`);
    }
    try {
      const e = await explicarPagoAlTrabajador(String(c.id));
      console.log(`      en «Pagos a trabajadores»: ${e.enLaLista ? 'SÍ' : 'no'}. ${e.motivos.join(' ')}${e.pagableDesde ? ` Se puede transferir desde ${fecha(e.pagableDesde)}.` : ''}`);
    } catch (err: any) {
      console.log(`      en «Pagos a trabajadores»: no se pudo explicar (${err?.message || err})`);
    }
  }

  const pagos: any[] = await Payment.findAll({
    where: { [Op.or]: [{ jobId: j.id }, ...(contratos.length ? [{ contractId: { [Op.in]: contratos.map((c) => c.id) } }] : []), ...(j.publicationPaymentId ? [{ id: j.publicationPaymentId }] : [])] } as any,
    attributes: ['id', 'paymentType', 'status', 'contractId', 'amount', 'paymentMethod', 'moneyReleaseDate'],
    order: [['createdAt', 'ASC']],
  });
  for (const p of pagos) {
    console.log(`   pago ${p.id}: ${p.paymentType} · ${p.status} · ${pesos(p.amount)} · ${p.paymentMethod || '-'} · contrato ${corto(p.contractId)}${p.moneyReleaseDate ? ` · Mercado Pago lo libera ${fecha(p.moneyReleaseDate)}` : ''}`);
  }
}

async function main() {
  await initDatabase();
  const alTrabajador = arg('pago-al-trabajador');
  if (alTrabajador) return mostrarPagoAlTrabajador(alTrabajador.trim());
  const movimiento = arg('movimiento');
  const publicacion = arg('publicacion') ? await idCompletoDePublicacion(arg('publicacion')!) : undefined;
  const email = arg('email');
  if (movimiento) {
    const m = await BalanceTransaction.findByPk(movimiento);
    if (!m) throw new Error('No existe ese movimiento');
    await mostrarMovimiento(m);
  } else if (publicacion) {
    await mostrarPublicacion(publicacion);
    const filas: any[] = await BalanceTransaction.findAll({ where: { type: 'refund' } as any, order: [['createdAt', 'ASC']] });
    for (const m of filas.filter((f) => f.metadata?.jobId === publicacion)) await mostrarMovimiento(m);
  } else if (email) {
    const u: any = await User.findOne({ where: { email: email.toLowerCase() }, attributes: ['id', 'name', 'email', 'balanceArs'] });
    if (!u) throw new Error('No existe ese usuario');
    console.log(`Cuenta: ${u.name} <${u.email}> · saldo ${pesos(u.balanceArs)}`);
    const filas: any[] = await BalanceTransaction.findAll({ where: { userId: u.id } as any, order: [['createdAt', 'ASC']] });
    for (const m of filas) await mostrarMovimiento(m);
  } else {
    throw new Error('Usá --movimiento=<id>, --publicacion=<id>, --email=<correo> o --pago-al-trabajador=<id>');
  }
}

main()
  .catch(async (e) => {
    console.error('Error:', esPermisoDenegado(e) ? await explicarPermisoDenegado(e) : e?.message || e);
    process.exitCode = 1;
  })
  .finally(() => setTimeout(() => process.exit(), 500));
