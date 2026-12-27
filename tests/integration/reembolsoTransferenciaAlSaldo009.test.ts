import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';
import { PAGO_TRABAJADOR_RETENCION_DIAS } from '../../shared/constants/policies.js';

/**
 * Spec 009, T17: el reembolso de un pago por transferencia va solo al saldo del cliente. El destino «banco» (DOAPP transfería a mano y subía el
 * comprobante) quedó reemplazado: lo que vuelve al saldo se retira con el flujo de retiros. Los pedidos del cliente que están en curso se aprueban
 * por el mismo camino (C7).
 *
 * La fecha es la de toda devolución al saldo (decisión del dueño, 2026-12-26: una sola fecha para cualquier uso, también con transferencias): el fin
 * pactado más los días de reclamo. Y la convención de T16: el asiento lleva el pago (`pagoOrigenId`) y el pago no se marca `refunded`, porque la
 * liquidación frenaría el pendiente para siempre.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { RefundRequest } from '../../server/models/sql/RefundRequest.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

const DIA = 86_400_000;
const R = PAGO_TRABAJADOR_RETENCION_DIAS;
const MOTIVO = 'el cliente transfirió dos veces lo mismo';

describe('009 T17 · el reembolso de una transferencia va solo al saldo', () => {
  let app: Express;
  let admin: any;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const reembolsar = (id: string, body: Record<string, unknown>) => request(app).post(`/api/admin/payments/${id}/refund-transfer`).set(con(admin)).send({ motivo: MOTIVO, ...body });
  const saldo = async (u: any) => Number(((await User.findByPk(u.id, { attributes: ['balanceArs'] })) as any).balanceArs) || 0;
  const devoluciones = async (u: any) => (await BalanceTransaction.findAll({ where: { userId: u.id, type: 'refund' } as any })) as any[];
  const ms = (iso: unknown) => (iso ? new Date(String(iso)).getTime() : iso);

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/payments', (await import('../../server/routes/admin/payments.js')).default);
    app.use('/api/admin/refund-requests', (await import('../../server/routes/admin/refundRequests.js')).default);
    app.use('/api/refund-requests', (await import('../../server/routes/refundRequests.js')).default);
    admin = await crearUsuario({ role: 'client', adminRole: 'admin' });
  });

  /** Una transferencia que pagó una publicación ya cancelada, que terminaba dentro de `finEnDias`. */
  const transferencia = async (finEnDias = 6) => {
    const cliente: any = await crearUsuario({ role: 'client' });
    const fin = new Date(Date.now() + finEnDias * DIA);
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'cancelled', price: 5000, startDate: new Date(fin.getTime() - DIA), endDate: fin });
    const pago: any = await Payment.create({
      payerId: cliente.id, jobId: trabajo.id, amount: 5000, amountArs: 5000, currency: 'ARS', status: 'completed', paymentType: 'job_publication',
      paymentMethod: 'bank_transfer', platformFee: 0, platformFeePercentage: 0,
    } as any);
    await Job.update({ publicationPaymentId: pago.id } as any, { where: { id: trabajo.id } as any });
    return { cliente, pago, fin };
  };

  it('el destino «banco» quedó reemplazado: 410 y no se mueve nada', async () => {
    const { cliente, pago } = await transferencia();
    const r = await reembolsar(pago.id, { destino: 'banco', comprobanteUrl: '/uploads/payment-proofs/x.pdf' });
    expect([r.status, r.body.code]).toEqual([410, 'REEMBOLSO_AL_BANCO_REEMPLAZADO']);
    expect(await devoluciones(cliente)).toEqual([]);
    const p: any = await Payment.findByPk(pago.id);
    expect([p.status, Number(p.refundedAmount) || 0]).toEqual(['completed', 0]);
  });

  it('al saldo (también sin decir destino): pendiente hasta el fin + días de reclamo, con el pago, y el pago no queda `refunded`', async () => {
    const { cliente, pago, fin } = await transferencia();
    const r = await reembolsar(pago.id, {});
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ destino: 'saldo', completo: true });
    const [fila] = await devoluciones(cliente);
    expect([Number(fila?.amount), fila?.status, ms(fila?.metadata?.disponibleDesde), fila?.metadata?.pagoOrigenId]).toEqual([5000, 'pending', fin.getTime() + R * DIA, String(pago.id)]);
    expect(await saldo(cliente)).toBe(0);
    const p: any = await Payment.findByPk(pago.id);
    expect([p.status, p.metadata?.cerradoAlSaldo]).toEqual(['completed', true]);
    const aviso: any = await Notification.findOne({ where: { recipientId: cliente.id, title: 'Te devolvimos tu dinero' } as any });
    expect(aviso?.message).not.toMatch(/disponibles ya/);
    // No se devuelve dos veces.
    expect((await reembolsar(pago.id, {})).status).toBe(409);

    const { liquidarSaldosPendientes } = await import('../../server/services/presupuestoDelTrabajo.js');
    await liquidarSaldosPendientes(new Date(Date.now() + 365 * DIA));
    expect(await saldo(cliente)).toBe(5000);
  });

  it('un pedido del cliente en curso (C7) se aprueba al saldo; «banco» da 410 y el pedido sigue pendiente', async () => {
    const { cliente, pago } = await transferencia();
    const c = await request(app).post('/api/refund-requests').set(con(cliente)).send({ paymentId: pago.id, reason: 'transferí dos veces por error' });
    expect(c.status).toBe(201);
    const aprobar = (body: Record<string, unknown>) => request(app).post(`/api/admin/refund-requests/${c.body.data.id}/approve`).set(con(admin)).send(body);

    const alBanco = await aprobar({ destino: 'banco', comprobanteUrl: '/uploads/payment-proofs/x.pdf' });
    expect([alBanco.status, alBanco.body.code]).toEqual([410, 'REEMBOLSO_AL_BANCO_REEMPLAZADO']);
    expect(((await RefundRequest.findByPk(c.body.data.id)) as any).status).toBe('pending');

    const ok = await aprobar({ nota: 'Listo, quedó en tu saldo.' });
    expect(ok.status).toBe(200);
    expect(((await RefundRequest.findByPk(c.body.data.id)) as any)).toMatchObject({ status: 'approved', destination: 'saldo' });
    expect((await devoluciones(cliente)).map((f) => [Number(f.amount), f.status])).toEqual([[5000, 'pending']]);
  });
});
