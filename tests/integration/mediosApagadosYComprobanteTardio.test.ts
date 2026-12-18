import { describe, it, expect, beforeAll, afterAll, beforeEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 008, T18g (hallazgos de T18f, pedido del dueño 2026-12-18: «corregir»).
 *
 * 1. Apagar un medio de pago en el panel (Módulos) lo sacaba solo de la pantalla: el servidor lo seguía aceptando en create-order.
 *    Ahora un medio apagado se rechaza en el servidor, con un error claro, y no se crea nada.
 * 2. Subir el comprobante pasaba la publicación a «esperando aprobación» sin mirar su estado: una publicación cancelada (o con la
 *    cancelación pedida) volvía a la cola de aprobación. Ahora el comprobante se guarda igual (es la prueba de la plata), pero la
 *    publicación solo se mueve si todavía espera el pago.
 */

const mockCrearPago = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('../../server/services/mercadopago.js', () => ({
  __esModule: true,
  default: {
    createPayment: (...a: unknown[]) => mockCrearPago(...a),
    getPayment: async () => ({}),
  },
}));
jest.mock('../../server/services/currencyExchange.js', () => ({
  __esModule: true,
  describirCotizacion: (q: unknown) => q,
  default: {
    convertEURtoARS: async (n: number) => n * 3000,
    getEURtoARSRate: async () => 3000,
    getQuotedEURRate: async () => ({ rate: 3000 }),
    getUSDtoARSRate: async () => 1000,
    convertUSDtoARS: async (n: number) => n * 1000,
  },
}));
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { PaymentProof } from '../../server/models/sql/PaymentProof.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { ModuleConfig } from '../../server/models/sql/ModuleConfig.model.js';
import { olvidarModulos } from '../../server/services/moduleFlags.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

const MEDIOS = ['payment:mercadopago', 'payment:binance', 'payment:bank_transfer'];

describe('medios de pago apagados y comprobantes sobre publicaciones que ya no esperan el pago (T18g)', () => {
  let app: Express;
  let cliente: any;
  const trabajos: string[] = [];
  let guardados: any[] = [];
  let n = 0;
  const idAnterior = process.env.BINANCE_ID;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const elegir = (jobId: string, paymentMethod: string) =>
    request(app).post('/api/payments/create-order').set(con(cliente)).send({ paymentType: 'job_publication', jobId, paymentMethod });
  const subirComprobante = (pagoId: string) =>
    request(app).post(`/api/payments/${pagoId}/upload-proof`).set(con(cliente))
      .field('binanceTransactionId', `BNB-T18G-${Date.now()}-${++n}`).field('binanceSenderUserId', '987654')
      .attach('proof', Buffer.from('fake-png'), { filename: 'binance.png', contentType: 'image/png' });
  const nuevo = async () => {
    const t: any = await crearTrabajo(cliente.id, { status: 'draft', price: 10000 });
    trabajos.push(t.id);
    return t;
  };
  const trabajo = async (id: string) => (await Job.findByPk(id)) as any;
  const apagar = async (moduleId: string) => {
    await ModuleConfig.upsert({ moduleId, category: 'payment', name: moduleId, description: 'prueba T18g', isActive: false } as any);
    olvidarModulos();
  };
  const prenderTodos = async () => {
    for (const moduleId of MEDIOS) await ModuleConfig.upsert({ moduleId, category: 'payment', name: moduleId, description: 'prueba T18g', isActive: true } as any);
    olvidarModulos();
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/payments', (await import('../../server/routes/payments.js')).default);
    cliente = await crearUsuario({ role: 'client', freeContractsRemaining: 0, dniVerified: true });
    guardados = (await ModuleConfig.findAll({ where: { moduleId: MEDIOS } })).map((m: any) => m.toJSON());
  });

  beforeEach(async () => {
    process.env.BINANCE_ID = '123456789';
    mockCrearPago.mockReset();
    mockCrearPago.mockResolvedValue({ paymentId: 'pref-t18g', checkoutUrl: 'https://mp.example/t18g' });
    await prenderTodos();
  });

  afterAll(async () => {
    if (idAnterior === undefined) delete process.env.BINANCE_ID;
    else process.env.BINANCE_ID = idAnterior;
    try {
      await ModuleConfig.destroy({ where: { moduleId: MEDIOS } });
      for (const m of guardados) await ModuleConfig.create(m);
      olvidarModulos();
      const pagos = (await Payment.findAll({ where: { payerId: cliente.id }, attributes: ['id'] })).map((p: any) => p.id);
      await PaymentProof.destroy({ where: { paymentId: pagos } });
      await Notification.destroy({ where: { recipientId: cliente.id } });
      await Job.destroy({ where: { id: trabajos }, force: true });
      await Payment.destroy({ where: { id: pagos } });
      await User.destroy({ where: { id: cliente.id }, force: true });
    } catch { /* la limpieza no hace fallar la prueba */ }
  });

  it.each([
    ['binance', 'payment:binance'],
    ['bank_transfer', 'payment:bank_transfer'],
    ['mercadopago', 'payment:mercadopago'],
  ])('con %s apagado en Módulos el servidor lo rechaza y no crea nada', async (medio, modulo) => {
    await apagar(modulo);
    const t = await nuevo();
    const antes = await Payment.count({ where: { payerId: cliente.id } });

    const r = await elegir(t.id, medio);

    expect(r.status).toBe(400);
    expect(r.body.code).toBe('MEDIO_DE_PAGO_APAGADO');
    expect(r.body.message).toMatch(/no está disponible/);
    expect(await Payment.count({ where: { payerId: cliente.id } })).toBe(antes);
    expect((await trabajo(t.id)).status).toBe('draft');
    expect(mockCrearPago).not.toHaveBeenCalled();
  });

  it('apagar uno no toca a los otros: con Binance apagado, Mercado Pago sigue andando', async () => {
    await apagar('payment:binance');
    const t = await nuevo();

    const r = await elegir(t.id, 'mercadopago');

    expect(r.status).toBe(200);
    expect(mockCrearPago).toHaveBeenCalled();
  });

  it('el comprobante sobre una publicación cancelada se guarda, pero no la vuelve a la cola de aprobación', async () => {
    const t = await nuevo();
    const { body } = await elegir(t.id, 'binance');
    await Job.update({ status: 'cancelled' } as any, { where: { id: t.id } });

    const r = await subirComprobante(body.paymentId);

    expect(r.status).toBe(200);
    expect(await PaymentProof.count({ where: { paymentId: body.paymentId } })).toBe(1);
    expect((await trabajo(t.id)).status).toBe('cancelled');
  });

  it('con la cancelación pedida, el comprobante tampoco la mueve', async () => {
    const t = await nuevo();
    const { body } = await elegir(t.id, 'binance');
    await Job.update({ cancellationRequestedAt: new Date() } as any, { where: { id: t.id } });

    const r = await subirComprobante(body.paymentId);

    expect(r.status).toBe(200);
    expect((await trabajo(t.id)).status).toBe('pending_payment');
  });

  it('si todavía espera el pago, el comprobante la pasa a esperar la aprobación (como antes)', async () => {
    const t = await nuevo();
    const { body } = await elegir(t.id, 'binance');

    const r = await subirComprobante(body.paymentId);

    expect(r.status).toBe(200);
    expect((await trabajo(t.id)).status).toBe('pending_approval');
  });
});
