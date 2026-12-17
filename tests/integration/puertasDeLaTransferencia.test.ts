import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 008, criterio 11: una publicación pagada por transferencia tiene dos puertas.
 *
 * 1. Sin comprobante del cliente no pasa a revisión (sigue esperando el pago).
 * 2. El administrador no puede aprobar la publicación sin haber aprobado antes el comprobante: aprobarla con el pago sin verificar la
 *    dejaba en el muro sin que nadie hubiera visto el dinero (antes: 200 y publicada). Aprobar el comprobante es lo que la publica.
 */

jest.mock('../../server/index.js', () => ({
  __esModule: true,
  socketService: new Proxy({}, { get: () => () => undefined }),
}));
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { Job } from '../../server/models/sql/Job.model.js';
import { User } from '../../server/models/sql/User.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { PaymentProof } from '../../server/models/sql/PaymentProof.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { Invoice } from '../../server/models/sql/Invoice.model.js';
import { diaArgentino } from '../../shared/fechas/zonaArgentina.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('transferencia: las dos puertas de la publicación (criterio 11)', () => {
  let app: Express;
  let cliente: any, admin: any;
  const trabajos: string[] = [];
  let n = 0;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  const armar = async () => {
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'pending_payment', price: 10000 });
    trabajos.push(trabajo.id);
    const pago: any = await Payment.create({
      payerId: cliente.id, recipientId: null, contractId: null, amount: 10000, currency: 'ARS', status: 'pending_verification',
      paymentType: 'job_publication', paymentMethod: 'bank_transfer', description: 'Publicación criterio 11',
      platformFee: 0, platformFeePercentage: 0, isEscrow: false,
    } as any);
    await trabajo.update({ publicationPaymentId: pago.id });
    return { trabajo, pago };
  };
  const subirComprobante = (pago: any) =>
    request(app).post(`/api/payments/${pago.id}/upload-proof`).set(con(cliente))
      .field('bankReference', `OP-C11-${Date.now()}-${++n}`).field('senderName', 'Persona Prueba').field('senderDocument', '40182662')
      .field('senderBankName', 'Banco').field('transferDate', diaArgentino())
      .attach('proof', Buffer.from('%PDF-1.4 c11'), { filename: 'c.pdf', contentType: 'application/pdf' });
  const aprobarPublicacion = (trabajo: any) =>
    request(app).put(`/api/admin/jobs/${trabajo.id}/status`).set(con(admin)).send({ status: 'approved' });
  const estado = async (id: string) => String(((await Job.findByPk(id)) as any).status);

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/payments', (await import('../../server/routes/payments.js')).default);
    app.use('/api/admin/payments', (await import('../../server/routes/admin/payments.js')).default);
    app.use('/api/admin/jobs', (await import('../../server/routes/admin/jobs.js')).default);
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
    admin = await crearUsuario({ role: 'admin', adminRole: 'admin' });
  });

  afterAll(async () => {
    const pagos = (await Payment.findAll({ where: { payerId: cliente.id }, attributes: ['id'] })).map((p: any) => p.id);
    await PaymentProof.destroy({ where: { paymentId: pagos } });
    await Invoice.destroy({ where: { paymentId: pagos } as any, force: true } as any);
    await Notification.destroy({ where: { recipientId: [cliente.id, admin.id] } });
    await Job.destroy({ where: { id: trabajos }, force: true });
    await Payment.destroy({ where: { id: pagos } });
    await User.destroy({ where: { id: [cliente.id, admin.id] }, force: true });
  });

  it('sin comprobante no pasa a revisión y no se puede aprobar', async () => {
    const { trabajo } = await armar();
    expect(await estado(trabajo.id)).toBe('pending_payment');
    const r = await aprobarPublicacion(trabajo);
    expect(r.status).toBe(409);
    expect(await estado(trabajo.id)).toBe('pending_payment');
  });

  it('con el comprobante subido pero sin aprobar, aprobar la publicación se rechaza con el motivo y no la publica', async () => {
    const { trabajo, pago } = await armar();
    expect((await subirComprobante(pago)).status).toBe(200);
    expect(await estado(trabajo.id)).toBe('pending_approval');

    const r = await aprobarPublicacion(trabajo);

    expect(r.status).toBe(409);
    expect(r.body.code).toBe('PAGO_SIN_APROBAR');
    expect(await estado(trabajo.id)).toBe('pending_approval');
    expect(((await Job.findByPk(trabajo.id)) as any).publicationPaid).toBe(false);
  });

  it('aprobar el comprobante es lo que la publica', async () => {
    const { trabajo, pago } = await armar();
    expect((await subirComprobante(pago)).status).toBe(200);

    const ap = await request(app).post(`/api/admin/payments/${pago.id}/approve`).set(con(admin)).send({});

    expect(ap.status).toBe(200);
    expect(await estado(trabajo.id)).toBe('open');
    expect(((await Job.findByPk(trabajo.id)) as any).publicationPaid).toBe(true);
  });
});
