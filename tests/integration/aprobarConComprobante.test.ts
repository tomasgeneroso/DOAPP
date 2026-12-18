import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 008, T18e (pedido del dueño, 2026-12-18): una publicación pagada por transferencia o Binance se aprueba con un comprobante, y ese
 * comprobante puede subirlo el administrador (por ejemplo, el cliente se lo mandó por otro lado). Todo queda en la historia de la publicación.
 *
 * - Sin ningún comprobante (ni del cliente ni del administrador) no se aprueba (D4: obligatorio con transferencia y Binance).
 * - Con el comprobante que sube el administrador se aprueba en el mismo paso: la publicación queda publicada y revisada por él, y el
 *   expediente dice quién subió el comprobante.
 * - Con el comprobante del cliente, aprobarlo la publica (igual que antes).
 * - Si el cliente pidió cancelar, aprobar el pago no la publica.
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

describe('aprobar una publicación con comprobante, también subido por el administrador (T18e)', () => {
  let app: Express;
  let cliente: any, admin: any;
  const trabajos: string[] = [];
  let n = 0;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  const armar = async (medio: 'bank_transfer' | 'binance' = 'bank_transfer') => {
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'pending_payment', price: 10000 });
    trabajos.push(trabajo.id);
    const pago: any = await Payment.create({
      payerId: cliente.id, recipientId: null, contractId: null, amount: 10000, currency: 'ARS', status: 'pending_verification',
      paymentType: 'job_publication', paymentMethod: medio, description: 'Publicación T18e',
      platformFee: 0, platformFeePercentage: 0, isEscrow: false,
    } as any);
    await trabajo.update({ publicationPaymentId: pago.id });
    return { trabajo, pago };
  };
  const subirComprobanteDelCliente = (pago: any) =>
    request(app).post(`/api/payments/${pago.id}/upload-proof`).set(con(cliente))
      .field('bankReference', `OP-T18E-C-${Date.now()}-${++n}`).field('senderName', 'Persona Prueba').field('senderDocument', '40182662')
      .field('senderBankName', 'Banco').field('transferDate', diaArgentino())
      .attach('proof', Buffer.from('%PDF-1.4 t18e'), { filename: 'c.pdf', contentType: 'application/pdf' });
  const subirArchivoDelAdmin = () =>
    request(app).post('/api/admin/payments/upload-proof').set(con(admin))
      .attach('file', Buffer.from('%PDF-1.4 admin'), { filename: 'del-admin.pdf', contentType: 'application/pdf' });
  const aprobarPago = (pago: any, cuerpo: Record<string, unknown> = {}) =>
    request(app).post(`/api/admin/payments/${pago.id}/approve`).set(con(admin)).send(cuerpo);
  const trabajoDe = async (id: string) => (await Job.findByPk(id)) as any;

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/payments', (await import('../../server/routes/payments.js')).default);
    app.use('/api/admin/payments', (await import('../../server/routes/admin/payments.js')).default);
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
    admin = await crearUsuario({ role: 'admin', adminRole: 'admin' });
  });

  afterAll(async () => {
    const pagos = (await Payment.findAll({ where: { payerId: cliente.id }, attributes: ['id'] })).map((p: any) => p.id);
    // El registro de auditoría es de solo agregar (no se borra ni en las pruebas): sus filas quedan y no molestan a nadie.
    await PaymentProof.destroy({ where: { paymentId: pagos } });
    await Invoice.destroy({ where: { paymentId: pagos } as any, force: true } as any);
    await Notification.destroy({ where: { recipientId: [cliente.id, admin.id] } });
    await Job.destroy({ where: { id: trabajos }, force: true });
    await Payment.destroy({ where: { id: pagos } });
    await User.destroy({ where: { id: [cliente.id, admin.id] }, force: true });
  });

  it('sin ningún comprobante no se aprueba (transferencia y Binance) y nada cambia', async () => {
    for (const medio of ['bank_transfer', 'binance'] as const) {
      const { trabajo, pago } = await armar(medio);
      const r = await aprobarPago(pago);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('FALTA_COMPROBANTE');
      expect(String((await Payment.findByPk(pago.id))!.status)).toBe('pending_verification');
      expect(String((await trabajoDe(trabajo.id)).status)).toBe('pending_payment');
    }
  });

  it('una dirección de comprobante que no salió de la subida del panel se rechaza', async () => {
    const { pago } = await armar();
    const r = await aprobarPago(pago, { proofUrl: 'https://otro-sitio.example/c.pdf' });
    expect(r.status).toBe(400);
    expect(String((await Payment.findByPk(pago.id))!.status)).toBe('pending_verification');
  });

  it('con el comprobante que sube el administrador se aprueba en un paso, queda revisada por él y en la historia', async () => {
    const { trabajo, pago } = await armar();
    const subida = await subirArchivoDelAdmin();
    expect(subida.status).toBe(200);

    const r = await aprobarPago(pago, { proofUrl: subida.body.url, bankReference: `OP-T18E-A-${Date.now()}` });

    expect(r.status).toBe(200);
    const job = await trabajoDe(trabajo.id);
    expect(String(job.status)).toBe('open');
    expect(job.publicationPaid).toBe(true);
    expect(String(job.reviewedBy)).toBe(String(admin.id));
    expect(job.reviewedAt).toBeTruthy();

    const comprobante: any = await PaymentProof.findOne({ where: { paymentId: pago.id, kind: 'admin_verification' } as any });
    expect(comprobante).toBeTruthy();
    expect(String(comprobante.userId)).toBe(String(admin.id));

    const { expedienteDePublicacion } = await import('../../server/services/expedienteDePublicacion.js');
    const exp: any = await expedienteDePublicacion(String(trabajo.id));
    const titulos = exp.linea.map((e: any) => e.titulo);
    expect(titulos).toContain('Comprobante subido por un administrador');
    expect(exp.linea.find((e: any) => e.titulo === 'Comprobante subido por un administrador').quien).toBeTruthy();
    expect(titulos).toContain('Revisada por un administrador');
  });

  it('con el comprobante del cliente, aprobarlo la publica', async () => {
    const { trabajo, pago } = await armar();
    expect((await subirComprobanteDelCliente(pago)).status).toBe(200);
    expect(String((await trabajoDe(trabajo.id)).status)).toBe('pending_approval');

    const r = await aprobarPago(pago);

    expect(r.status).toBe(200);
    expect(String((await trabajoDe(trabajo.id)).status)).toBe('open');
  });

  it('si el cliente pidió cancelar, aprobar el pago no la publica ni toca el pago', async () => {
    const { trabajo, pago } = await armar();
    expect((await subirComprobanteDelCliente(pago)).status).toBe(200);
    await Job.update({ cancellationRequestedAt: new Date() } as any, { where: { id: trabajo.id } });

    const r = await aprobarPago(pago);

    expect(r.status).toBe(409);
    expect(String((await Payment.findByPk(pago.id))!.status)).toBe('pending_verification');
    expect(String((await trabajoDe(trabajo.id)).status)).toBe('pending_approval');
  });
});
