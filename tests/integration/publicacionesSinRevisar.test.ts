import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 008, T12 (criterios 12 y 13): la lista «sin revisar» del administrador y los comprobantes.
 *
 * - Lo publicado al pagar por Mercado Pago aparece en «Sin revisar»; «Marcar revisada» la saca de la lista y queda en la auditoría con quién y
 *   cuándo. Marcarla otra vez no pisa a quien la revisó ni repite el asiento.
 * - El registro de la operación de Mercado Pago (número, monto, fecha, medio y los controles que hizo la app) es el comprobante; el pago se ve
 *   como automático, no como «lo aprobó un administrador».
 * - Con tarjeta, el cliente puede agregar un comprobante opcional: NO cambia el estado del pago ni el de la publicación. Una transferencia ya
 *   procesada sigue sin admitir un comprobante nuevo.
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/services/mercadopago.js', () => ({
  __esModule: true,
  default: { createPayment: async () => ({ paymentId: 'pref-x', checkoutUrl: 'https://mp.test/checkout' }), getPayment: async () => ({}) },
}));
jest.mock('../../server/services/currencyExchange.js', () => ({
  __esModule: true,
  describirCotizacion: (q: unknown) => q,
  default: { convertEURtoARS: async (n: number) => n * 3000, getEURtoARSRate: async () => 3000, getQuotedEURRate: async () => ({ rate: 3000 }), getUSDtoARSRate: async () => 1000, convertUSDtoARS: async (n: number) => n * 1000 },
}));
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));

import { Job } from '../../server/models/sql/Job.model.js';
import { User } from '../../server/models/sql/User.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { PaymentProof } from '../../server/models/sql/PaymentProof.model.js';
import { AuditLog } from '../../server/models/sql/AuditLog.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('publicaciones sin revisar y comprobantes (T12)', () => {
  let app: Express;
  let cliente: any, admin: any, otroAdmin: any, soporte: any;
  const trabajos: string[] = [];
  const pagos: string[] = [];
  let numero = 9_100_000;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  /** Una publicación como la deja el pago por Mercado Pago (T11): abierta, pagada y sin revisar. */
  const publicadaPorMp = async () => {
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'open', price: 10000, publicationPaid: true });
    trabajos.push(trabajo.id);
    const pago: any = await Payment.create({
      payerId: cliente.id, recipientId: null, contractId: null, amount: 10450.5, currency: 'ARS', status: 'completed',
      paymentType: 'job_publication', paymentMethod: 'mercadopago', mercadopagoPaymentId: String(++numero), mercadopagoStatus: 'approved',
      paymentTypeId: 'credit_card', paymentMethodId: 'visa', cardBrand: 'visa', cardLastFourDigits: '4242',
      approvedAt: new Date('2026-12-17T13:00:00Z'), description: 'Publicación T12', platformFee: 0, platformFeePercentage: 0, isEscrow: false,
    } as any);
    pagos.push(pago.id);
    await Job.update({ publicationPaymentId: pago.id, reviewedAt: null, reviewedBy: null } as any, { where: { id: trabajo.id } });
    return { trabajo, pago };
  };
  const sinRevisar = async () => {
    const r = await request(app).get('/api/admin/jobs').query({ status: 'sin_revisar', limit: 200 }).set(con(admin));
    expect(r.status).toBe(200);
    return (r.body.data as any[]).map((j) => String(j.id));
  };
  const marcar = (id: string, quien = admin) => request(app).put(`/api/admin/jobs/${id}/mark-reviewed`).set(con(quien));

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/jobs', (await import('../../server/routes/admin/jobs.js')).default);
    app.use('/api/payments', (await import('../../server/routes/payments.js')).default);
    app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
    cliente = await crearUsuario({ role: 'client' });
    admin = await crearUsuario({ role: 'admin', adminRole: 'admin' });
    otroAdmin = await crearUsuario({ role: 'admin', adminRole: 'admin' });
    soporte = await crearUsuario({ role: 'admin', adminRole: 'support' });
  });

  afterAll(async () => {
    try {
      await AuditLog.destroy({ where: { targetId: trabajos } as any });
      await PaymentProof.destroy({ where: { paymentId: pagos } });
      await Payment.destroy({ where: { id: pagos } });
      await Job.destroy({ where: { id: trabajos }, force: true });
      await User.destroy({ where: { id: [cliente.id, admin.id, otroAdmin.id, soporte.id] }, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  describe('lista «sin revisar» y «Marcar revisada»', () => {
    it('lo publicado por Mercado Pago está en «Sin revisar» y se cuenta; una ya revisada, una en revisión o una cancelada no', async () => {
      const { trabajo } = await publicadaPorMp();
      const revisada: any = await crearTrabajo(cliente.id, { status: 'open', publicationPaid: true, reviewedAt: new Date(), reviewedBy: admin.id } as any);
      const esperando: any = await crearTrabajo(cliente.id, { status: 'pending_approval', publicationPaid: true });
      const cancelada: any = await crearTrabajo(cliente.id, { status: 'cancelled' });
      trabajos.push(revisada.id, esperando.id, cancelada.id);

      const lista = await sinRevisar();
      expect(lista).toContain(String(trabajo.id));
      expect(lista).not.toEqual(expect.arrayContaining([String(revisada.id)]));
      expect(lista).not.toEqual(expect.arrayContaining([String(esperando.id)]));
      expect(lista).not.toEqual(expect.arrayContaining([String(cancelada.id)]));

      const stats = await request(app).get('/api/admin/jobs/stats').set(con(admin));
      expect(stats.body.data.sinRevisar).toBeGreaterThanOrEqual(1);
    });

    it('«Marcar revisada» la saca de la lista y queda en la auditoría con quién y cuándo; marcarla otra vez no pisa ni repite', async () => {
      const { trabajo } = await publicadaPorMp();

      const r = await marcar(trabajo.id);
      expect(r.status).toBe(200);
      const t: any = await Job.findByPk(trabajo.id);
      expect(String(t.reviewedBy)).toBe(String(admin.id));
      expect(t.reviewedAt).toBeTruthy();
      expect(t.status).toBe('open');
      expect(await sinRevisar()).not.toContain(String(trabajo.id));
      const asientos: any[] = await AuditLog.findAll({ where: { targetId: String(trabajo.id), action: 'job.reviewed' } as any });
      expect(asientos).toHaveLength(1);
      expect(String(asientos[0].performedBy)).toBe(String(admin.id));

      const otra = await marcar(trabajo.id, otroAdmin);
      expect(otra.status).toBe(200);
      expect(otra.body.yaEstabaRevisada).toBe(true);
      expect(String(((await Job.findByPk(trabajo.id)) as any).reviewedBy)).toBe(String(admin.id));
      expect(await AuditLog.count({ where: { targetId: String(trabajo.id), action: 'job.reviewed' } as any })).toBe(1);
    });

    it('solo marcan revisada los roles que moderan publicaciones (soporte no), y solo una publicada', async () => {
      const { trabajo } = await publicadaPorMp();
      expect((await marcar(trabajo.id, soporte)).status).toBe(403);
      const esperando: any = await crearTrabajo(cliente.id, { status: 'pending_approval', publicationPaid: true });
      trabajos.push(esperando.id);
      const r = await marcar(esperando.id);
      expect(r.status).toBe(409);
      expect(((await Job.findByPk(esperando.id)) as any).reviewedAt).toBeNull();
    });

    it('«Marcarme como revisor» (que se podía desmarcar sin dejar rastro) ya no existe', async () => {
      const { trabajo } = await publicadaPorMp();
      expect((await request(app).put(`/api/admin/jobs/${trabajo.id}/toggle-reviewer`).set(con(admin))).status).toBe(404);
    });
  });

  describe('el registro de Mercado Pago es el comprobante', () => {
    it('el detalle del pago trae la operación, el monto, la fecha, el medio y los controles; y dice «automático»', async () => {
      const { trabajo, pago } = await publicadaPorMp();

      for (const [ruta, quien] of [[`/api/admin/jobs/${trabajo.id}/payment`, admin], [`/api/jobs/${trabajo.id}/payment-details`, cliente]] as const) {
        const r = await request(app).get(ruta).set(con(quien));
        expect([ruta, r.status]).toEqual([ruta, 200]);
        const d = r.body.data.detalle;
        expect(d.registroMp).toMatchObject({ operacion: pago.mercadopagoPaymentId, monto: 10450.5, moneda: 'ARS', tarjeta: 'VISA terminada en 4242' });
        expect(d.registroMp.fecha).toBe('2026-12-17T13:00:00.000Z');
        expect(d.registroMp.controles).toEqual(['Monto exacto', 'Moneda ARS', 'En un pago (sin cuotas)', 'Sin cupón de descuento']);
        expect(d.pagoAprobado.modo).toBe('automatico');
      }
    });

    it('la lista del administrador trae el registro de Mercado Pago en la fila', async () => {
      const { trabajo, pago } = await publicadaPorMp();
      const r = await request(app).get('/api/admin/jobs').query({ status: 'sin_revisar', limit: 200 }).set(con(admin));
      const fila = (r.body.data as any[]).find((j) => String(j.id) === String(trabajo.id));
      expect(fila.registroMp).toMatchObject({ operacion: pago.mercadopagoPaymentId, monto: 10450.5 });
    });
  });

  describe('comprobante opcional del cliente con tarjeta', () => {
    const PDF = Buffer.from('%PDF-1.4 comprobante opcional');
    const subir = (pagoId: string) =>
      request(app).post(`/api/payments/${pagoId}/upload-proof`).set(con(cliente)).attach('proof', PDF, { filename: 'c.pdf', contentType: 'application/pdf' });

    it('con Mercado Pago ya cobrado se agrega, y NO cambia el estado del pago ni el de la publicación', async () => {
      const { trabajo, pago } = await publicadaPorMp();

      const r = await subir(pago.id);

      expect([r.status, r.body.success]).toEqual([201, true]);
      expect(((await Payment.findByPk(pago.id)) as any).status).toBe('completed');
      expect(((await Job.findByPk(trabajo.id)) as any).status).toBe('open');
      const comprobantes: any[] = await PaymentProof.findAll({ where: { paymentId: pago.id } });
      expect(comprobantes).toHaveLength(1);
      expect(comprobantes[0]).toMatchObject({ kind: 'client_receipt', isActive: false });
    });

    it('una transferencia ya procesada sigue sin admitir un comprobante nuevo (la excepción es solo para Mercado Pago)', async () => {
      const trabajo: any = await crearTrabajo(cliente.id, { status: 'open', publicationPaid: true });
      trabajos.push(trabajo.id);
      const pago: any = await Payment.create({
        payerId: cliente.id, recipientId: null, contractId: null, amount: 5000, currency: 'ARS', status: 'completed', paymentType: 'job_publication',
        paymentMethod: 'bank_transfer', description: 'Transferencia T12', platformFee: 0, platformFeePercentage: 0, isEscrow: false,
      } as any);
      pagos.push(pago.id);
      await Job.update({ publicationPaymentId: pago.id } as any, { where: { id: trabajo.id } });

      const r = await subir(pago.id);

      expect([r.status, r.body.code]).toEqual([409, 'PAGO_YA_PROCESADO']);
      expect(((await Payment.findByPk(pago.id)) as any).status).toBe('completed');
      expect(await PaymentProof.count({ where: { paymentId: pago.id } })).toBe(0);
    });

    it('otra persona no puede agregar un comprobante al pago ajeno', async () => {
      const { pago } = await publicadaPorMp();
      const r = await request(app).post(`/api/payments/${pago.id}/upload-proof`).set(con(otroAdmin)).attach('proof', PDF, { filename: 'c.pdf', contentType: 'application/pdf' });
      expect(r.status).toBe(403);
    });
  });
});
