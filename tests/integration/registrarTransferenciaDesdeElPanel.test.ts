import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * QA de staging, caso 7 (pedido del dueño, 2026-12-21: «agregalo al panel»). El cliente eligió «Pagar y publicar después» y transfirió sin
 * tocar «Ya pagué»: la publicación no tiene ningún pago, así que el administrador no tenía qué aprobar. Ahora puede registrar la
 * transferencia desde Publicaciones: el servidor calcula el costo igual que si la hubiera iniciado el cliente, crea el pago por transferencia
 * y después se aprueba con el comprobante como cualquier otra (T18e). Queda en la historia quién la registró.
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
import { AuditLog } from '../../server/models/sql/AuditLog.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('registrar desde el panel la transferencia de una publicación sin pago (caso 7)', () => {
  let app: Express;
  let cliente: any, admin: any, soporte: any;
  const trabajos: string[] = [];
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const URL = (id: string) => `/api/admin/jobs/${id}/transferencia`;
  const nueva = async (over: Record<string, unknown> = {}) => {
    const t: any = await crearTrabajo(cliente.id, { status: 'pending_payment', price: 10000, ...over });
    trabajos.push(t.id);
    return t;
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/jobs', (await import('../../server/routes/admin/jobs.js')).default);
    app.use('/api/admin/payments', (await import('../../server/routes/admin/payments.js')).default);
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
    admin = await crearUsuario({ role: 'admin', adminRole: 'admin' });
    soporte = await crearUsuario({ role: 'admin', adminRole: 'support' });
  });

  afterAll(async () => {
    try {
      const pagos = (await Payment.findAll({ where: { payerId: cliente.id }, attributes: ['id'] })).map((p: any) => p.id);
      await PaymentProof.destroy({ where: { paymentId: pagos } });
      await Invoice.destroy({ where: { paymentId: pagos } as any, force: true } as any);
      await Notification.destroy({ where: { recipientId: [cliente.id, admin.id] } });
      await Job.destroy({ where: { id: trabajos }, force: true });
      await Payment.destroy({ where: { id: pagos } });
      await User.destroy({ where: { id: [cliente.id, admin.id, soporte.id] }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  it('muestra el costo antes de registrar: el precio, la comisión, el procesamiento y el total, sin crear nada', async () => {
    const t = await nueva();
    const r = await request(app).get(URL(t.id)).set(con(admin));
    expect(r.status).toBe(200);
    expect(r.body.data.precio).toBe(10000);
    // La comisión puede ser 0 (contrato libre de comisión del mes): se cobra igual que en la pantalla de pago del cliente.
    const d = r.body.data;
    expect(d.procesamiento).toBeGreaterThan(0);
    expect(d.total).toBeCloseTo(d.precio + d.comision + d.procesamiento + d.iva, 2);
    expect(await Payment.count({ where: { payerId: cliente.id, jobId: t.id } as any })).toBe(0);
  });

  it('registra el pago por transferencia con ese total, lo deja esperando el comprobante y queda en la historia', async () => {
    const t = await nueva();
    const costo = (await request(app).get(URL(t.id)).set(con(admin))).body.data;
    const r = await request(app).post(URL(t.id)).set(con(admin)).send({});
    expect(r.status).toBe(201);
    const pago: any = await Payment.findByPk(r.body.data.paymentId);
    expect(pago).toMatchObject({ paymentMethod: 'bank_transfer', paymentType: 'job_publication', status: 'pending_verification' });
    expect(String(pago.payerId)).toBe(String(cliente.id));
    expect(Number(pago.amount)).toBe(costo.total);
    expect(pago.metadata).toMatchObject({ jobId: String(t.id), precioDelTrabajo: 10000, registradoPor: String(admin.id) });
    const job: any = await Job.findByPk(t.id);
    expect(String(job.publicationPaymentId)).toBe(String(pago.id));
    expect(String(job.status)).toBe('pending_payment');
    const rastro: any = await AuditLog.findOne({ where: { action: 'payment.transfer_registered', targetId: String(t.id) } as any });
    expect(String(rastro?.performedBy)).toBe(String(admin.id));

    // Y se aprueba con el comprobante del administrador, como cualquier transferencia (T18e): queda publicada.
    const archivo = await request(app).post('/api/admin/payments/upload-proof').set(con(admin))
      .attach('file', Buffer.from('%PDF-1.4 caso 7'), { filename: 'transferencia.pdf', contentType: 'application/pdf' });
    expect(archivo.status).toBe(200);
    const ok = await request(app).post(`/api/admin/payments/${pago.id}/approve`).set(con(admin)).send({ proofUrl: archivo.body.url });
    expect({ status: ok.status, body: ok.status === 200 ? null : ok.body }).toEqual({ status: 200, body: null });
    expect(String(((await Job.findByPk(t.id)) as any).status)).toBe('open');
  });

  it('dos registros a la vez crean un solo pago', async () => {
    const t = await nueva();
    const [a, b] = await Promise.all([request(app).post(URL(t.id)).set(con(admin)).send({}), request(app).post(URL(t.id)).set(con(admin)).send({})]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await Payment.count({ where: { payerId: cliente.id, jobId: t.id } as any })).toBe(1);
  });

  it('no registra si ya hay una transferencia esperando aprobación, si está pagada, si pidió cancelar o si ya no espera el pago', async () => {
    const conPago = await nueva();
    await request(app).post(URL(conPago.id)).set(con(admin)).send({});
    expect((await request(app).post(URL(conPago.id)).set(con(admin)).send({})).body.code).toBe('YA_HAY_UN_PAGO_POR_APROBAR');

    const pagada = await nueva({ publicationPaid: true });
    expect((await request(app).post(URL(pagada.id)).set(con(admin)).send({})).status).toBe(409);

    const cancelando = await nueva({ cancellationRequestedAt: new Date() });
    expect((await request(app).post(URL(cancelando.id)).set(con(admin)).send({})).body.code).toBe('CANCELACION_PEDIDA');

    const publicada = await nueva({ status: 'open' });
    expect((await request(app).post(URL(publicada.id)).set(con(admin)).send({})).body.code).toBe('PUBLICACION_NO_ESPERA_EL_PAGO');

    expect(await Payment.count({ where: { payerId: cliente.id, jobId: [pagada.id, cancelando.id, publicada.id] } as any })).toBe(0);
  });

  it('un borrador también se puede registrar (el cliente nunca abrió el pago)', async () => {
    const t = await nueva({ status: 'draft' });
    const r = await request(app).post(URL(t.id)).set(con(admin)).send({});
    expect(r.status).toBe(201);
    expect(String(((await Job.findByPk(t.id)) as any).status)).toBe('pending_payment');
  });

  it('soporte no puede registrar pagos', async () => {
    const t = await nueva();
    expect((await request(app).post(URL(t.id)).set(con(soporte)).send({})).status).toBe(403);
  });
});
