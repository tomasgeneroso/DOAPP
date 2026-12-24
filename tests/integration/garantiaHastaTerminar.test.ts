import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * La plata del cliente queda en garantía hasta que el trabajo TERMINA (pedido del dueño, 2026-12-24). Antes «Confirmar para pago» aceptaba un
 * contrato recién creado (pago 5be32644 en staging): el trabajador recibía «Pronto recibirás el dinero», el contrato entraba a «Pagos a
 * trabajadores» y se lo podía marcar pagado sin que hubiera hecho el trabajo.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/invoiceService.js', () => ({
  __esModule: true, generateWorkerPaymentInvoice: async () => undefined, getUserInvoices: async () => [], getInvoiceById: async () => null,
}));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

describe('la garantía se libera cuando el trabajo termina', () => {
  let app: Express;
  let cliente: any, trabajador: any, admin: any;
  const jobs: string[] = [];
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  const armar = async (estadoDelContrato: string, estadoDelPago = 'held_escrow') => {
    const trabajo: any = await crearTrabajo(cliente.id, { status: estadoDelContrato === 'completed' ? 'completed' : 'in_progress' });
    jobs.push(trabajo.id);
    const contrato: any = await crearContrato(
      { jobId: trabajo.id, clientId: cliente.id, doerId: trabajador.id },
      { status: estadoDelContrato, paymentStatus: estadoDelPago === 'confirmed_for_payout' ? 'pending_payout' : 'escrow', escrowStatus: 'held_escrow', price: 1000 },
    );
    const pago: any = await Payment.create({
      contractId: contrato.id, payerId: cliente.id, recipientId: trabajador.id, amount: 1000, currency: 'ARS', status: estadoDelPago,
      paymentType: 'contract_payment', paymentMethod: 'bank_transfer', isEscrow: true, platformFee: 0, platformFeePercentage: 0,
    } as any);
    return { contrato, pago };
  };
  const estado = async (id: string) => ((await Payment.findByPk(id)) as any).status;

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/payments', (await import('../../server/routes/admin/payments.js')).default);
    app.use('/api/admin/pending-payments', (await import('../../server/routes/admin/pendingPayments.js')).default);
    cliente = await crearUsuario();
    trabajador = await crearUsuario({ role: 'doer', bankingInfo: { cbu: '0000000000000000000000', alias: 'doer.prueba' } });
    admin = await crearUsuario({ role: 'admin', adminRole: 'owner' });
  });

  afterAll(async () => {
    try {
      const ids = [cliente.id, trabajador.id, admin.id];
      await Notification.destroy({ where: { recipientId: ids } });
      await Payment.destroy({ where: { payerId: cliente.id } });
      await Contract.destroy({ where: { jobId: jobs }, force: true });
      await Job.destroy({ where: { id: jobs }, force: true });
      await User.destroy({ where: { id: ids }, force: true });
    } catch { /* ok */ }
  });

  it('con el trabajo sin terminar, «Confirmar para pago» se rechaza, el pago sigue en garantía y al trabajador no le llega nada', async () => {
    const { pago } = await armar('in_progress');
    const r = await request(app).post(`/api/admin/payments/${pago.id}/confirm-for-payout`).set(con(admin)).send({});
    expect([r.status, r.body.code]).toEqual([409, 'PAYOUT_ANTES_DE_TERMINAR']);
    expect(await estado(pago.id)).toBe('held_escrow');
    expect(await Notification.count({ where: { recipientId: trabajador.id, title: 'Pago en proceso' } })).toBe(0);
  });

  it('con el trabajo terminado sí se confirma', async () => {
    const { pago } = await armar('completed');
    const r = await request(app).post(`/api/admin/payments/${pago.id}/confirm-for-payout`).set(con(admin)).send({});
    expect(r.status).toBe(200);
    expect(await estado(pago.id)).toBe('confirmed_for_payout');
  });

  it('uno confirmado antes de tiempo vuelve a la garantía, no entra a «Pagos a trabajadores» y no se puede marcar pagado', async () => {
    const { contrato, pago } = await armar('ready', 'confirmed_for_payout');
    const lista = await request(app).get('/api/admin/pending-payments?limit=500').set(con(admin));
    expect(JSON.stringify(lista.body)).not.toContain(String(contrato.id));
    const pagado = await request(app).post(`/api/admin/pending-payments/${contrato.id}/mark-paid`).set(con(admin)).send({});
    expect(pagado.status).toBe(409);

    const r = await request(app).post(`/api/admin/payments/${pago.id}/back-to-escrow`).set(con(admin)).send({});
    expect(r.status).toBe(200);
    expect(await estado(pago.id)).toBe('held_escrow');
    expect(((await Contract.findByPk(contrato.id)) as any).paymentStatus).toBe('escrow');
  });

  it('un contrato terminado no se devuelve a la garantía', async () => {
    const { pago } = await armar('completed', 'confirmed_for_payout');
    expect((await request(app).post(`/api/admin/payments/${pago.id}/back-to-escrow`).set(con(admin)).send({})).status).toBe(409);
  });
});
