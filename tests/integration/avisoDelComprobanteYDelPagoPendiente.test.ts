import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Dos avisos para quien paga una publicación (pedido del dueño, 2026-12-05: «me quedó por enviar el pago de una publicación y no recibí ninguna notificación, lo envié y tampoco
 * recibí otra diciendo que espere a la confirmación de un admin»):
 *  1. al subir el comprobante le llega a ÉL un aviso («recibimos tu comprobante, esperá la confirmación»), no solo al equipo;
 *  2. una publicación guardada que se quedó sin pagar se le recuerda una vez, a las 3 horas.
 * Con la base real y con el tiempo corrido.
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: { sendToUser: async () => true } }));
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/mercadopago.js', () => ({
  __esModule: true,
  default: { createPayment: async () => ({ paymentId: 'pref-x', checkoutUrl: 'https://mp.test/checkout' }), getPayment: async () => ({}) },
}));
jest.mock('../../server/services/currencyExchange.js', () => ({
  __esModule: true,
  describirCotizacion: (q: unknown) => q,
  default: { convertEURtoARS: async (n: number) => n * 3000, getEURtoARSRate: async () => 3000, getQuotedEURRate: async () => ({ rate: 3000 }), getUSDtoARSRate: async () => 1000, convertUSDtoARS: async (n: number) => n * 1000 },
}));

import { QueryTypes } from 'sequelize';
import { sequelize } from '../../server/config/database.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { PaymentProof } from '../../server/models/sql/PaymentProof.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { User } from '../../server/models/sql/User.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { avisarPublicacionesSinPagar } from '../../server/jobs/avisoPublicacionSinPagar.js';
import { crearTrabajo, crearUsuario } from '../helpers/fixtures.js';
import { diaArgentino } from '../../shared/fechas/zonaArgentina.js';

const HORA = 3_600_000;
const PDF = Buffer.from('%PDF-1.4 comprobante de prueba');
const ayer = () => diaArgentino(Date.now() - 86_400_000);

describe('al subir el comprobante, quien pagó recibe su aviso', () => {
  let app: Express;
  let cliente: any;
  const pagos: string[] = [];
  const trabajos: string[] = [];
  const sesion = () => ({ Authorization: `Bearer ${jwt.sign({ id: cliente.id, email: cliente.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const avisosDeComprobante = async (paymentId: string) => (await Notification.findAll({ where: { recipientId: cliente.id, relatedId: paymentId, category: 'payment' } as any })) as any[];

  const pagoDePublicacion = async (metodo: 'bank_transfer' | 'binance', tipo = 'job_publication', titulo = 'Pintar el living') => {
    const trabajo = await crearTrabajo(cliente.id, { status: 'pending_payment', title: titulo, publicationPaid: false });
    trabajos.push(trabajo.id);
    const p: any = await Payment.create({
      payerId: cliente.id, amount: 5280.49, currency: 'ARS', status: 'pending_verification', paymentType: tipo, paymentMethod: metodo,
      isEscrow: false, platformFee: 0, platformFeePercentage: 0, jobId: trabajo.id,
    } as any);
    await Job.update({ publicationPaymentId: p.id } as any, { where: { id: trabajo.id } });
    pagos.push(p.id);
    return { pago: p, trabajo };
  };
  const subir = (paymentId: string, campos: Record<string, string>) => {
    let r = request(app).post(`/api/payments/${paymentId}/upload-proof`).set(sesion());
    for (const [k, v] of Object.entries(campos)) r = r.field(k, v);
    return r.attach('proof', PDF, { filename: 'comprobante.pdf', contentType: 'application/pdf' });
  };
  const datosDeTransferencia = () => ({
    bankReference: `OP-${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
    senderName: 'Tomás Generoso',
    senderDocument: '40.182.662',
    senderBankName: 'Banco Galicia',
    transferDate: ayer(),
  });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/payments', (await import('../../server/routes/payments.js')).default);
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
  });

  afterAll(async () => {
    try {
      await PaymentProof.destroy({ where: { paymentId: pagos } });
      await Notification.destroy({ where: { recipientId: cliente.id } as any });
      await Payment.destroy({ where: { id: pagos } });
      await Job.destroy({ where: { id: trabajos }, force: true });
      await User.destroy({ where: { id: cliente.id }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  it('transferencia de una publicación: le dice que espere a un administrador, el plazo y que el trabajo no se publica hasta entonces', async () => {
    const { pago, trabajo } = await pagoDePublicacion('bank_transfer');
    const r = await subir(pago.id, datosDeTransferencia());
    expect([r.status, r.body.message]).toEqual([200, expect.any(String)]);
    const avisos = await avisosDeComprobante(pago.id);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ title: 'Recibimos tu comprobante', type: 'info', actionUrl: `/jobs/${trabajo.id}`, relatedModel: 'Payment' });
    expect(avisos[0].message).toContain('Un administrador lo va a revisar');
    expect(avisos[0].message).toContain('24-48 hs hábiles');
    expect(avisos[0].message).toContain('«Pintar el living» no se publica');
    expect(avisos[0].message).toContain('Esperá la confirmación');
  });

  it('Binance: el mismo aviso con su plazo (5-15 minutos)', async () => {
    const { pago } = await pagoDePublicacion('binance');
    const r = await subir(pago.id, { binanceTransactionId: 'BNB-123456', binanceSenderUserId: '98765' });
    expect(r.status).toBe(200);
    const [aviso] = await avisosDeComprobante(pago.id);
    expect(aviso.message).toContain('5-15 minutos');
    expect(aviso.message).not.toContain('24-48');
  });

  it('el pago de un aumento de presupuesto dice que el trabajo se reactiva al aprobarse', async () => {
    const { pago } = await pagoDePublicacion('bank_transfer', 'budget_increase', 'Cambiar la cerradura');
    const r = await subir(pago.id, datosDeTransferencia());
    expect(r.status).toBe(200);
    const [aviso] = await avisosDeComprobante(pago.id);
    expect(aviso.message).toContain('el presupuesto de «Cambiar la cerradura» se actualiza');
    expect(aviso.message).toContain('se reactiva solo');
  });

  it('un comprobante que se rechaza (datos inválidos) no genera ningún aviso: no llegó nada', async () => {
    const { pago } = await pagoDePublicacion('bank_transfer');
    const r = await subir(pago.id, { bankReference: '12', senderName: '', senderDocument: '123', senderBankName: '', transferDate: '2099-01-01' });
    expect(r.status).toBe(400);
    expect(await avisosDeComprobante(pago.id)).toHaveLength(0);
  });
});

describe('una publicación guardada que quedó sin pagar se recuerda UNA vez', () => {
  const personas: string[] = [];
  const trabajos: string[] = [];
  const pagos: string[] = [];
  const persona = async (extra: Record<string, unknown> = {}) => {
    const u = await crearUsuario({ role: 'client', dniVerified: true, ...extra });
    personas.push(u.id);
    return u;
  };
  /** Una publicación sin pagar que se tocó por última vez hace `horas`. */
  const sinPagar = async (cliente: any, horas: number, extra: Record<string, unknown> = {}) => {
    const t = await crearTrabajo(cliente.id, { status: 'pending_payment', publicationPaid: false, title: 'Arreglar el portón', ...extra });
    trabajos.push(t.id);
    await sequelize.query('UPDATE jobs SET updated_at = :cuando WHERE id = :id', { replacements: { id: t.id, cuando: new Date(Date.now() - horas * HORA).toISOString() } });
    return t;
  };
  const avisos = async (u: any) => (await Notification.findAll({ where: { recipientId: u.id, category: 'payment' } as any })) as any[];
  const marcas = async (u: any): Promise<string[]> =>
    ((await sequelize.query("SELECT moment_key FROM user_moments WHERE user_id = :id AND left(moment_key, 10) = 'sin_pagar:'", { replacements: { id: u.id }, type: QueryTypes.SELECT })) as any[]).map((m) => m.moment_key);

  afterAll(async () => {
    try {
      await sequelize.query('DELETE FROM user_moments WHERE user_id IN (:ids)', { replacements: { ids: personas } });
      await Notification.destroy({ where: { recipientId: personas } as any });
      await PaymentProof.destroy({ where: { paymentId: pagos } });
      await Job.destroy({ where: { id: trabajos }, force: true });
      await Payment.destroy({ where: { id: pagos } });
      await User.destroy({ where: { id: personas }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  it('a las 3 horas llega UN aviso con el enlace para pagar, y volver a correr la tarea no repite nada', async () => {
    const cliente = await persona();
    const t = await sinPagar(cliente, 4);
    await avisarPublicacionesSinPagar();
    await avisarPublicacionesSinPagar();
    const a = await avisos(cliente);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ title: 'Tu publicación está guardada, falta pagarla', actionUrl: `/jobs/${t.id}/payment`, relatedId: t.id });
    expect(a[0].message).toContain('«Arreglar el portón» todavía no se pagó');
    expect(await marcas(cliente)).toEqual([`sin_pagar:${t.id}`]);
  });

  it('un borrador sin pagar también cuenta, pero no una publicación recién tocada (menos de 3 horas) ni una abandonada hace más de 3 días', async () => {
    const reciente = await persona();
    await sinPagar(reciente, 1);
    const borrador = await persona();
    await sinPagar(borrador, 5, { status: 'draft' });
    const vieja = await persona();
    await sinPagar(vieja, 24 * 4);
    await avisarPublicacionesSinPagar();
    expect(await avisos(reciente)).toHaveLength(0);
    expect(await avisos(borrador)).toHaveLength(1);
    expect(await avisos(vieja)).toHaveLength(0);
  });

  it('no avisa de lo que ya está pagado o en otra etapa, ni de lo que está en la papelera', async () => {
    const cliente = await persona();
    await sinPagar(cliente, 5, { status: 'pending_approval', publicationPaid: true });
    await sinPagar(cliente, 5, { status: 'open', publicationPaid: true });
    const eliminada = await sinPagar(cliente, 5);
    await Job.destroy({ where: { id: eliminada.id } });
    await avisarPublicacionesSinPagar();
    expect(await avisos(cliente)).toHaveLength(0);
  });

  it('con una transferencia en marcha y sin comprobante, el aviso dice que falta el comprobante', async () => {
    const cliente = await persona();
    const t = await sinPagar(cliente, 4);
    const p: any = await Payment.create({
      payerId: cliente.id, amount: 5280.49, currency: 'ARS', status: 'pending_verification', paymentType: 'job_publication', paymentMethod: 'bank_transfer',
      isEscrow: false, platformFee: 0, platformFeePercentage: 0, jobId: t.id,
    } as any);
    pagos.push(p.id);
    await Job.update({ publicationPaymentId: p.id } as any, { where: { id: t.id } });
    await sequelize.query('UPDATE jobs SET updated_at = :cuando WHERE id = :id', { replacements: { id: t.id, cuando: new Date(Date.now() - 4 * HORA).toISOString() } });
    await avisarPublicacionesSinPagar();
    const [a] = await avisos(cliente);
    expect(a.title).toBe('Falta el comprobante de tu pago');
    expect(a.message).toContain('falta que subas el comprobante de la transferencia');
  });

  it('una persona con varias publicaciones sin pagar recibe un solo aviso por día (la más reciente), no uno por cada una', async () => {
    const cliente = await persona();
    await sinPagar(cliente, 10, { title: 'La más vieja' });
    const nueva = await sinPagar(cliente, 4, { title: 'La más nueva' });
    await avisarPublicacionesSinPagar();
    await avisarPublicacionesSinPagar();
    const a = await avisos(cliente);
    expect(a).toHaveLength(1);
    expect(a[0].relatedId).toBe(nueva.id);
  });

  it('no avisa a quien todavía no puede pagar (correo sin confirmar) ni reserva la marca; al confirmar, le llega', async () => {
    const cliente = await persona({ isVerified: false });
    await sinPagar(cliente, 4);
    await avisarPublicacionesSinPagar();
    expect(await avisos(cliente)).toHaveLength(0);
    expect(await marcas(cliente)).toHaveLength(0);
    await User.update({ isVerified: true } as any, { where: { id: cliente.id } });
    await avisarPublicacionesSinPagar();
    expect(await avisos(cliente)).toHaveLength(1);
  });

  it('respeta a quien apagó los avisos de pagos', async () => {
    const cliente = await persona();
    await sequelize.query("UPDATE users SET notification_preferences = jsonb_set(COALESCE(notification_preferences, '{}'::jsonb), '{paymentUpdate}', 'false') WHERE id = :id", { replacements: { id: cliente.id } });
    await sinPagar(cliente, 4);
    await avisarPublicacionesSinPagar();
    expect(await avisos(cliente)).toHaveLength(0);
  });

  it('también se avisa a una cuenta del equipo (la publicación es de quien la empezó) y sale aunque el tope semanal de avisos esté lleno', async () => {
    const dueno = await persona({ adminRole: 'owner' });
    for (const clave of ['sin_postulaciones:aaaaaaaa-0000-0000-0000-00000000a001', 'resena_pendiente:aaaaaaaa-0000-0000-0000-00000000a002']) {
      await sequelize.query('INSERT INTO user_moments (user_id, moment_key, seen_at) VALUES (:id, :clave, :ahora)', { replacements: { id: dueno.id, clave, ahora: new Date().toISOString() } });
    }
    await sinPagar(dueno, 4);
    await avisarPublicacionesSinPagar();
    expect(await avisos(dueno)).toHaveLength(1);
  });
});
