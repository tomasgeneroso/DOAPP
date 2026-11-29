/**
 * La historia de una publicación, en orden y con la hora argentina: cuándo se postuló cada quien, cuándo se creó cada contrato, cada pago y cada movimiento de saldo.
 * Sirve para decidir con las fechas a la vista (por ejemplo, si un precio se bajó con alguien ya elegido). Solo lee y no escribe nombres ni correos: ids cortos.
 */
import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Contract } from '../models/sql/Contract.model.js';
import { Proposal } from '../models/sql/Proposal.model.js';
import { Payment } from '../models/sql/Payment.model.js';
import { conSistema } from '../db/contextoRls.js';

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
  return { contratos: contratos as any[], postulaciones: postulaciones as any[], pagos: pagos as any[], movimientos: movimientos as any[] };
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
  }
  for (const c of datos.contratos) {
    anotar(c.createdAt, `Contrato ${corto(c.id)} creado (hoy: ${c.status}, ${pesos(c.price)})`);
  }
  for (const p of datos.pagos) anotar(p.createdAt, `Pago ${corto(p.id)}: ${p.paymentType}, ${p.paymentMethod || 'sin método'}, ${pesos(p.amount)} (estado hoy: ${p.status})`);
  for (const m of datos.movimientos) {
    const meta = m.metadata || {};
    const bajaDePrecio = String(meta.reason || '').startsWith('price_decrease');
    const donde = m.status === 'completed' ? 'en el saldo' : m.status === 'pending' ? 'pendiente' : m.status;
    anotar(
      m.creadoEl,
      bajaDePrecio
        ? `BAJA DE PRECIO ${pesos(meta.oldPrice)} → ${pesos(meta.newPrice)}: dejó ${pesos(m.amount)} a favor (${donde})${meta.revertidaPor ? ', ya revertida' : ''}`
        : `Movimiento de saldo (${m.type}, ${m.status}): ${pesos(m.amount)}`,
    );
  }

  const elegidos = (trabajo.selectedWorkers || []).length || (trabajo.doerId ? 1 : 0);
  return [
    `Cronología (hora argentina). Hoy: estado ${trabajo.status}, ${pesos(trabajo.price)}, ${elegidos} de ${trabajo.maxWorkers || 1} lugares con alguien elegido.`,
    ...eventos.sort((a, b) => a.en - b.en).map((e) => `  ${fechaYHoraArgentina(new Date(e.en))}  ${e.texto}`),
  ];
}
