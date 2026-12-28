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
import { Proposal } from '../../server/models/sql/Proposal.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

describe('la garantía se libera cuando el trabajo termina', () => {
  let app: Express;
  let cliente: any, trabajador: any, admin: any;
  const jobs: string[] = [];
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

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
      await Proposal.destroy({ where: { jobId: jobs }, force: true });
      await Job.destroy({ where: { id: jobs }, force: true });
      await User.destroy({ where: { id: ids }, force: true });
    } catch { /* ok */ }
  });

  it('un pago de contrato SIN contrato no pasa a la garantía', async () => {
    const pago: any = await Payment.create({
      contractId: null, payerId: cliente.id, recipientId: trabajador.id, amount: 1000, currency: 'ARS', status: 'verified',
      paymentType: 'contract_payment', paymentMethod: 'bank_transfer', isEscrow: true, platformFee: 0, platformFeePercentage: 0,
    } as any);
    const r = await request(app).post(`/api/admin/payments/${pago.id}/verify-escrow`).set(con(admin)).send({});
    expect([r.status, r.body.code]).toEqual([409, 'GARANTIA_SIN_CONTRATO']);
    expect(await estado(pago.id)).toBe('verified');
  });

  it('al pasar a la garantía, los avisos dicen cuándo empieza, cuándo termina y cuándo se liquida el cobro en el saldo', async () => {
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'in_progress' });
    jobs.push(trabajo.id);
    const contrato: any = await crearContrato(
      { jobId: trabajo.id, clientId: cliente.id, doerId: trabajador.id },
      { status: 'ready', paymentStatus: 'pending', price: 1000, startDate: new Date('2030-01-08T12:00:00Z'), endDate: new Date('2030-01-10T21:00:00Z') },
    );
    const pago: any = await Payment.create({
      contractId: contrato.id, payerId: cliente.id, recipientId: trabajador.id, amount: 1000, currency: 'ARS', status: 'verified',
      paymentType: 'contract_payment', paymentMethod: 'bank_transfer', isEscrow: true, platformFee: 0, platformFeePercentage: 0,
    } as any);
    const r = await request(app).post(`/api/admin/payments/${pago.id}/verify-escrow`).set(con(admin)).send({});
    expect(r.status).toBe(200);
    expect(String(((await Contract.findByPk(contrato.id)) as any).status)).toBe('ready'); // la garantía no arranca el contrato
    const aviso: any = await Notification.findOne({ where: { recipientId: trabajador.id, relatedId: contrato.id, title: 'Pago en Escrow' } });
    expect(aviso?.message).toContain('El trabajo empieza el 8/1/2030 09:00 y termina el 10/1/2030 18:00');
    // Spec 009, T10: el cobro va al saldo del trabajador y se liquida en esa fecha (nadie le transfiere a mano). T24b: al trabajador se le habla a él.
    expect(aviso?.message).toMatch(/el cobro se acredita en tu saldo y se liquida el \d+\/1\/2030/);
    expect(aviso?.message).not.toContain('del trabajador');
    const alCliente: any = await Notification.findOne({ where: { recipientId: cliente.id, relatedId: contrato.id, title: 'Pago en Escrow' } });
    expect(alCliente?.message).toMatch(/el cobro se acredita en el saldo del trabajador y se liquida el \d+\/1\/2030/);

    const lista = await request(app).get('/api/admin/payments/pending?status=all&limit=200').set(con(admin));
    const fila = (lista.body.data ?? []).find((x: any) => String(x.id) === String(pago.id));
    expect(fila?.plazos?.etapa).toBe('antes_de_empezar');
    expect(fila?.plazos?.seLibera).toBeTruthy();
  });

  it('una cotización pagada que avanzó sin contrato (como 5be32644) se arregla en su ruta propia: se crea su contrato y el pago queda en la garantía', async () => {
    const otro: any = await crearUsuario({ role: 'doer', dniVerified: true });
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'open', price: 10000, publicationPaid: true });
    jobs.push(trabajo.id);
    const propuesta: any = await Proposal.create({
      jobId: trabajo.id, clientId: cliente.id, freelancerId: otro.id, proposedPrice: 12000, coverLetter: 'Cotización', estimatedDuration: 3, status: 'pending',
    } as any);
    const pago: any = await Payment.create({
      payerId: cliente.id, recipientId: otro.id, contractId: null, amount: 6712.56, currency: 'ARS', status: 'confirmed_for_payout',
      paymentType: 'contract_payment', paymentMethod: 'bank_transfer', isEscrow: true, platformFee: 3600, platformFeePercentage: 0,
      metadata: { tipo: 'aceptacion_cotizacion', proposalId: propuesta.id, jobId: trabajo.id, montoAcordado: 12000 },
    } as any);
    const r = await request(app).post(`/api/admin/payments/${pago.id}/concretar-cotizacion`).set(con(admin)).send({});
    expect(r.status).toBe(200);
    const p: any = await Payment.findByPk(pago.id);
    expect([p.status, Boolean(p.contractId)]).toEqual(['held_escrow', true]);
    expect(((await Proposal.findByPk(propuesta.id)) as any).status).toBe('approved');
  });

});
