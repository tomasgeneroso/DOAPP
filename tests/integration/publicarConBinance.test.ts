import { describe, it, expect, beforeAll, afterAll, beforeEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 008, T18f (pedido del dueño, 2026-12-18: «pago por Binance debe visualizar los datos de pago, luego subir comprobante, ahí el admin
 * aprueba»). Antes, pagar una publicación con Binance no tenía camino propio: caía en el de Mercado Pago y el pago quedaba registrado como
 * Mercado Pago, con el comprobante de Binance encima.
 *
 * - Elegir Binance crea un pago de Binance esperando el comprobante y devuelve los datos para pagar; la publicación sigue sin publicar.
 * - Sin los datos de Binance cargados (ID) no se ofrece: 503, como la transferencia sin cuenta.
 * - El comprobante pide el ID de la operación de Binance, que no puede repetirse en otro pago; subido, la publicación espera la aprobación.
 * - El administrador aprueba el comprobante y se publica.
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
import { Invoice } from '../../server/models/sql/Invoice.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('publicar pagando con Binance (T18f)', () => {
  let app: Express;
  let cliente: any, admin: any;
  const trabajos: string[] = [];
  let n = 0;
  const idAnterior = process.env.BINANCE_ID;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const elegirBinance = (jobId: string) =>
    request(app).post('/api/payments/create-order').set(con(cliente)).send({ paymentType: 'job_publication', jobId, paymentMethod: 'binance' });
  const subirComprobante = (pagoId: string, campos: Record<string, string>) => {
    let r = request(app).post(`/api/payments/${pagoId}/upload-proof`).set(con(cliente));
    for (const [k, v] of Object.entries(campos)) r = r.field(k, v);
    return r.attach('proof', Buffer.from('fake-png'), { filename: 'binance.png', contentType: 'image/png' });
  };
  const nuevo = async () => {
    const t: any = await crearTrabajo(cliente.id, { status: 'draft', price: 10000 });
    trabajos.push(t.id);
    return t;
  };
  const trabajo = async (id: string) => (await Job.findByPk(id)) as any;
  const operacion = () => `BNB-T18F-${Date.now()}-${++n}`;

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/payments', (await import('../../server/routes/payments.js')).default);
    app.use('/api/admin/payments', (await import('../../server/routes/admin/payments.js')).default);
    cliente = await crearUsuario({ role: 'client', freeContractsRemaining: 0, dniVerified: true });
    admin = await crearUsuario({ role: 'admin', adminRole: 'admin' });
  });

  beforeEach(() => {
    process.env.BINANCE_ID = '123456789';
    mockCrearPago.mockReset();
    mockCrearPago.mockRejectedValue(new Error('no debería ir a Mercado Pago'));
  });

  afterAll(async () => {
    if (idAnterior === undefined) delete process.env.BINANCE_ID;
    else process.env.BINANCE_ID = idAnterior;
    try {
      const pagos = (await Payment.findAll({ where: { payerId: cliente.id }, attributes: ['id'] })).map((p: any) => p.id);
      await PaymentProof.destroy({ where: { paymentId: pagos } });
      await Invoice.destroy({ where: { paymentId: pagos } as any, force: true } as any);
      await Notification.destroy({ where: { recipientId: [cliente.id, admin.id] } });
      await Job.destroy({ where: { id: trabajos }, force: true });
      await Payment.destroy({ where: { id: pagos } });
      await User.destroy({ where: { id: [cliente.id, admin.id] }, force: true });
    } catch { /* la limpieza no hace fallar la prueba */ }
  });

  it('elegir Binance crea un pago de Binance esperando el comprobante, con los datos para pagar, sin pasar por Mercado Pago', async () => {
    const t = await nuevo();

    const r = await elegirBinance(t.id);

    expect(r.status).toBe(200);
    expect(r.body.requiresPayment).toBe(true);
    expect(r.body.binanceDetails?.binanceId).toBe('123456789');
    expect(mockCrearPago).not.toHaveBeenCalled();
    const pago: any = await Payment.findByPk(r.body.paymentId);
    expect(pago.paymentMethod).toBe('binance');
    expect(pago.paymentType).toBe('job_publication');
    expect(pago.status).toBe('pending_verification');
    const job = await trabajo(t.id);
    expect(job.status).toBe('pending_payment');
    expect(String(job.publicationPaymentId)).toBe(String(pago.id));
  });

  it('sin el ID de Binance cargado no se ofrece: 503 y la publicación queda como estaba', async () => {
    delete process.env.BINANCE_ID;
    const t = await nuevo();

    const r = await elegirBinance(t.id);

    expect(r.status).toBe(503);
    expect(r.body.code).toBe('BINANCE_NO_DISPONIBLE');
    expect((await trabajo(t.id)).status).toBe('draft');
    expect(mockCrearPago).not.toHaveBeenCalled();
  });

  it('el comprobante pide el ID de la operación, que no se repite en otro pago; subido, espera la aprobación y el admin la publica', async () => {
    const t = await nuevo();
    const { body } = await elegirBinance(t.id);

    const sinOperacion = await subirComprobante(body.paymentId, {});
    expect(sinOperacion.status).toBe(400);
    expect(sinOperacion.body.code).toBe('DATOS_DE_BINANCE_INVALIDOS');
    expect((await trabajo(t.id)).status).toBe('pending_payment');

    const numero = operacion();
    const ok = await subirComprobante(body.paymentId, { binanceTransactionId: numero, binanceSenderUserId: '987654' });
    expect(ok.status).toBe(200);
    expect((await trabajo(t.id)).status).toBe('pending_approval');

    // El mismo ID de operación en otra publicación: rechazado.
    const otra = await nuevo();
    const segundo = await elegirBinance(otra.id);
    const repetido = await subirComprobante(segundo.body.paymentId, { binanceTransactionId: numero, binanceSenderUserId: '987654' });
    expect(repetido.status).toBe(409);
    expect(repetido.body.code).toBe('NUMERO_DE_OPERACION_REPETIDO');

    const aprobado = await request(app).post(`/api/admin/payments/${body.paymentId}/approve`).set(con(admin)).send({});
    expect(aprobado.status).toBe(200);
    const job = await trabajo(t.id);
    expect(job.status).toBe('open');
    expect(job.publicationPaid).toBe(true);
  });
});

describe('huellas de operaciones de Binance de comprobantes viejos (T18f)', () => {
  it('el script completa la huella de un comprobante que no la tenía, y la huella frena la operación repetida', async () => {
    const { sequelize } = await import('../../server/config/database.js');
    const { encryptBinanceId } = await import('../../server/utils/encryption.js');
    const { huellaDeOperacionDeBinance } = await import('../../server/utils/operacionDeBinance.js');
    const { rellenarHuellasDeBinance } = await import('../../server/scripts/rellenarHuellasDeBinance.js');
    const quien: any = await crearUsuario({ role: 'client' });
    const pago: any = await Payment.create({
      payerId: quien.id, amount: 1000, currency: 'ARS', status: 'pending_verification', paymentType: 'job_publication', paymentMethod: 'binance',
      platformFee: 0, platformFeePercentage: 0, isEscrow: false,
    } as any);
    const numero = ` bnb-viejo-${Date.now()} `;
    const prueba: any = await PaymentProof.create({
      paymentId: pago.id, userId: quien.id, fileUrl: '/uploads/payment-proofs/viejo.png', fileType: 'png', fileName: 'viejo.png', fileSize: 1,
      binanceTransactionId: numero, status: 'pending', isActive: true, uploadedAt: new Date(),
    } as any);
    try {
      // Como quedó antes de la migración: el ID cifrado y sin huella.
      await sequelize.query('UPDATE payment_proofs SET binance_transaction_hash = NULL WHERE id = :id', { replacements: { id: prueba.id } });
      const [fila]: any = await sequelize.query('SELECT binance_transaction_id AS id FROM payment_proofs WHERE id = :id', { replacements: { id: prueba.id }, type: 'SELECT' as any });
      expect(fila.id).not.toContain('bnb-viejo'); // está cifrado
      expect(encryptBinanceId('x')).not.toBe(encryptBinanceId('x')); // por eso no se puede buscar por igualdad

      const r = await rellenarHuellasDeBinance();

      expect(r.completadas).toBeGreaterThanOrEqual(1);
      const recargado: any = await PaymentProof.findByPk(prueba.id);
      expect(recargado.binanceTransactionHash).toBe(huellaDeOperacionDeBinance(numero.trim().toUpperCase()));
      // Mayúsculas y espacios no cuentan.
      expect(huellaDeOperacionDeBinance(numero)).toBe(huellaDeOperacionDeBinance(numero.toUpperCase().trim()));
      // Una segunda corrida no vuelve a tocarlo.
      const otra = await rellenarHuellasDeBinance();
      expect(otra.completadas).toBe(0);
    } finally {
      await PaymentProof.destroy({ where: { paymentId: pago.id } });
      await Payment.destroy({ where: { id: pago.id } });
      await User.destroy({ where: { id: quien.id }, force: true });
    }
  });
});
