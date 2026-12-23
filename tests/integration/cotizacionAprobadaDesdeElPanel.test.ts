import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Caso 18 de la regresión (2026-12-23): la diferencia de una cotización más cara, pagada por transferencia y aprobada desde el panel, quedaba
 * «verificada» sin contrato y con la propuesta pendiente. Solo el aviso de Mercado Pago concretaba la cotización. Ahora el panel hace lo mismo y
 * el botón de la garantía destraba los que ya quedaron así.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { Proposal } from '../../server/models/sql/Proposal.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('cotización pagada que acredita el equipo', () => {
  let app: Express;
  let cliente: any, admin: any;
  const jobs: string[] = [];
  const usuarios: string[] = [];
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  const armar = async (estadoDelPago: string) => {
    const trabajador: any = await crearUsuario({ role: 'doer', dniVerified: true });
    usuarios.push(trabajador.id);
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'open', price: 10000, publicationPaid: true });
    jobs.push(trabajo.id);
    const propuesta: any = await Proposal.create({
      jobId: trabajo.id, clientId: cliente.id, freelancerId: trabajador.id, proposedPrice: 12000,
      coverLetter: 'Cotización', estimatedDuration: 3, status: 'pending',
    } as any);
    const pago: any = await Payment.create({
      payerId: cliente.id, recipientId: trabajador.id, contractId: null, amount: 6712.56, currency: 'ARS',
      status: estadoDelPago, paymentType: 'contract_payment', paymentMethod: 'bank_transfer', isEscrow: true, platformFee: 3600, platformFeePercentage: 0,
      metadata: { tipo: 'aceptacion_cotizacion', proposalId: propuesta.id, jobId: trabajo.id, montoAcordado: 12000 },
    } as any);
    return { trabajo, propuesta, pago, trabajador };
  };
  const pagoDe = async (id: string) => (await Payment.findByPk(id)) as any;

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/payments', (await import('../../server/routes/admin/payments.js')).default);
    cliente = await crearUsuario({ role: 'client' });
    admin = await crearUsuario({ role: 'admin', adminRole: 'owner' });
    usuarios.push(cliente.id, admin.id);
  });

  afterAll(async () => {
    try {
      await Notification.destroy({ where: { recipientId: usuarios } });
      await Payment.destroy({ where: { payerId: cliente.id } });
      await Contract.destroy({ where: { jobId: jobs }, force: true });
      await Proposal.destroy({ where: { jobId: jobs }, force: true });
      await Job.destroy({ where: { id: jobs }, force: true });
      await User.destroy({ where: { id: usuarios }, force: true });
    } catch { /* ok */ }
  });

  it('al aprobarla desde el panel nace el contrato, la propuesta queda aprobada y el pago en garantía de ese contrato', async () => {
    const { trabajo, propuesta, pago, trabajador } = await armar('pending_verification');
    const r = await request(app).post(`/api/admin/payments/${pago.id}/approve`).set(con(admin)).send({});
    expect(r.status).toBe(200);
    const p = await pagoDe(pago.id);
    expect(p.status).toBe('held_escrow');
    expect(p.contractId).toBeTruthy();
    const c: any = await Contract.findByPk(p.contractId);
    expect([String(c.jobId), String(c.doerId)]).toEqual([String(trabajo.id), String(trabajador.id)]);
    expect(c.escrowStatus).toBe('held_escrow');
    expect(((await Proposal.findByPk(propuesta.id)) as any).status).toBe('approved');
    expect(Number(((await Job.findByPk(trabajo.id)) as any).price)).toBe(12000);
  });

  it('una que ya había quedado «verificada» sin contrato se destraba desde el botón de la garantía', async () => {
    const { pago } = await armar('verified');
    const r = await request(app).post(`/api/admin/payments/${pago.id}/verify-escrow`).set(con(admin)).send({});
    expect(r.status).toBe(200);
    const p = await pagoDe(pago.id);
    expect(p.status).toBe('held_escrow');
    expect(p.contractId).toBeTruthy();
  });
});
