/**
 * La historia de una publicación, en orden y con la hora argentina: cuándo se postuló cada quien, cuándo se creó cada contrato, cada pago y cada movimiento de saldo.
 * Sirve para decidir con las fechas a la vista (por ejemplo, si un precio se bajó con alguien ya elegido). Solo lee y no escribe nombres ni correos: ids cortos.
 */
import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Contract } from '../models/sql/Contract.model.js';
import { Proposal } from '../models/sql/Proposal.model.js';
import { Payment } from '../models/sql/Payment.model.js';
import { Notification } from '../models/sql/Notification.model.js';
import { conSistema } from '../db/contextoRls.js';
import { limpiarTextoLibre } from '../../shared/seguridad/datosPersonales.js';

export const fechaYHoraArgentina = (d: Date | string) => new Date(d).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour12: false });
const pesos = (n: unknown) => `$${(Number(n) || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const corto = (id: unknown) => String(id).slice(0, 8);
const QUIEN_APROBO: Record<string, string> = { cliente: 'la eligió quien publicó', automatica: 'selección automática', directa: 'aceptación directa' };

export async function datosDeLaPublicacion(trabajo: any) {
  const jobId = String(trabajo.id);
  const [contratos, postulaciones, pagos, movimientos] = await conSistema(() =>
    Promise.all([
      Contract.findAll({ where: { jobId } as any }),
      Proposal.findAll({ where: { jobId } as any }),
      Payment.findAll({ where: { [Op.or]: [{ jobId }, ...(trabajo.publicationPaymentId ? [{ id: trabajo.publicationPaymentId }] : [])] } as any }),
      sequelize.query(
        `SELECT id, amount, type::text AS type, status::text AS status, created_at::timestamptz AS "creadoEl", metadata FROM balance_transactions
          WHERE user_id = :cliente AND (metadata->>'relatedId' = :trabajo OR metadata->>'jobId' = :trabajo OR metadata->>'corrigeLaPublicacion' = :trabajo)
          ORDER BY created_at ASC`,
        { replacements: { cliente: String(trabajo.clientId), trabajo: jobId }, type: QueryTypes.SELECT },
      ),
    ]),
  );
  // Los avisos que se mandaron sobre esta publicación: tienen hora y cuentan qué pasó (solo el título; nunca a quién ni el texto).
  const referidos = [jobId, ...(postulaciones as any[]).map((p) => String(p.id)), ...(contratos as any[]).map((c) => String(c.id))];
  const avisos = await conSistema(() =>
    Notification.findAll({ where: { [Op.or]: [{ relatedId: { [Op.in]: referidos } }, { data: { jobId } }] } as any, attributes: ['title', 'createdAt'], order: [['createdAt', 'ASC']], limit: 200 }),
  );
  return { contratos: contratos as any[], postulaciones: postulaciones as any[], pagos: pagos as any[], movimientos: movimientos as any[], avisos: avisos as any[] };
}

export function lineasDeLaCronologia(trabajo: any, datos: Awaited<ReturnType<typeof datosDeLaPublicacion>>): string[] {
  const eventos: Array<{ en: number; texto: string }> = [];
  const anotar = (en: unknown, texto: string) => {
    if (en) eventos.push({ en: new Date(en as any).getTime(), texto });
  };

  anotar(trabajo.createdAt, 'Se creó la publicación');
  for (const p of datos.postulaciones) {
    anotar(p.createdAt, `Postulación ${corto(p.id)} recibida (estado hoy: ${p.status})`);
    anotar(p.approvedAt, `Postulación ${corto(p.id)} ELEGIDA: ${QUIEN_APROBO[p.approvedBy] || 'sin dato de quién'}`);
    if (p.updatedAt && new Date(p.updatedAt).getTime() - new Date(p.createdAt).getTime() > 1000) anotar(p.updatedAt, `Postulación ${corto(p.id)}: último cambio (quedó como ${p.status})`);
  }
  for (const c of datos.contratos) {
    anotar(c.createdAt, `Contrato ${corto(c.id)} creado (hoy: ${c.status}, ${pesos(c.price)})`);
  }
  // La asignación guarda el monto de HOY: lo que valía al elegirla es lo anterior al primer cambio de su contrato, si hubo alguno.
  const montoAlElegir = (workerId: unknown): unknown => datos.contratos.find((c: any) => String(c.doerId) === String(workerId))?.priceModificationHistory?.[0]?.previousPrice;
  for (const a of Array.isArray(trabajo.workerAllocations) ? trabajo.workerAllocations : []) anotar(a.allocatedAt, `Se le asignó ${pesos(montoAlElegir(a.workerId) ?? a.allocatedAmount)} del presupuesto a la persona ${corto(a.workerId)} (esto pasa al elegirla)`);
  // Los avisos iguales y del mismo segundo (uno por persona del equipo) se muestran una vez.
  const vistos = new Set<string>();
  for (const n of datos.avisos) {
    const clave = `${n.title}|${Math.floor(new Date(n.createdAt).getTime() / 1000)}`;
    if (!vistos.has(clave)) anotar(n.createdAt, `Aviso enviado: «${limpiarTextoLibre(String(n.title))}»`);
    vistos.add(clave);
  }
  for (const p of datos.pagos) anotar(p.createdAt, `Pago ${corto(p.id)}: ${p.paymentType}, ${p.paymentMethod || 'sin método'}, ${pesos(p.amount)} (estado hoy: ${p.status})`);
  for (const m of datos.movimientos) {
    const meta = m.metadata || {};
    const bajaDePrecio = String(meta.reason || '').startsWith('price_decrease');
    const donde = m.status === 'completed' ? 'ya en el saldo' : m.status === 'pending' ? 'pendiente: todavía no es saldo porque la pasarela no liberó el pago; no tiene que ver con elegir a alguien' : m.status;
    anotar(
      m.creadoEl,
      bajaDePrecio
        ? `BAJA DE PRECIO ${pesos(meta.oldPrice)} → ${pesos(meta.newPrice)}: dejó ${pesos(m.amount)} a favor (${donde})${meta.revertidaPor ? ', ya revertida' : ''}`
        : `Movimiento de saldo (${m.type}, ${m.status}): ${pesos(m.amount)}`,
    );
  }

  const elegidos = (trabajo.selectedWorkers || []).length;
  return [
    `Cronología (hora argentina). Hoy: estado ${trabajo.status}, ${pesos(trabajo.price)}, ${elegidos} de ${trabajo.maxWorkers || 1} lugares en la lista de elegidos, ${trabajo.doerId ? `persona asignada: ${corto(trabajo.doerId)}` : 'sin persona asignada'}, ${datos.contratos.length} contrato(s).`,
    ...eventos.sort((a, b) => a.en - b.en).map((e) => `  ${fechaYHoraArgentina(new Date(e.en))}  ${e.texto}`),
  ];
}
