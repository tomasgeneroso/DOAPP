import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Pagar con SALDO (pedido del dueño, 2026-12-05): «no se diferencia el panel cuando paga con saldo o no, además sigue diciendo por transferencia. Cuando se paga
 * con saldo mostrar en historial el saldo antes del pago y luego de este».
 *
 * Se paga por la puerta de verdad (`POST /api/payments/create-order` con `paymentMethod: 'balance'`) y se mira lo que ve cada parte: la lista de Pagos y el detalle
 * del panel, los «Detalles del pago» del equipo y los de quien publicó. Base de pruebas real; nada sale a la red.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/services/mercadopago.js', () => ({ __esModule: true, default: { getPayment: jest.fn(), refundPayment: jest.fn() } }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import BalanceTransaction from '../../server/models/sql/BalanceTransaction.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('pago con saldo: el panel lo distingue y el historial dice el saldo de antes y de después', () => {
  let app: Express;
  let cliente: any, otro: any, admin: any;
  const jobs: string[] = [];
  const pagos: string[] = [];
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const saldoDe = async (u: any) => Number(((await User.findByPk(u.id, { attributes: ['balanceArs'] })) as any).balanceArs) || 0;

  async function pagarConSaldo(quien: any, precio: number) {
    const j: any = await crearTrabajo(quien.id, { status: 'pending_payment', price: precio });
    jobs.push(j.id);
    const antes = await saldoDe(quien);
    const r = await request(app).post('/api/payments/create-order').set(con(quien)).send({ jobId: j.id, paymentType: 'job_publication', paymentMethod: 'balance' });
    expect([r.status, r.body.paidWithBalance]).toEqual([200, true]);
    pagos.push(r.body.paymentId);
    return { job: j, paymentId: String(r.body.paymentId), antes, despues: await saldoDe(quien) };
  }

  const filaDeLaLista = async (id: string) => {
    const r = await request(app).get(`/api/admin/payments/pending?status=all&search=${id}`).set(con(admin));
    expect(r.status).toBe(200);
    return (r.body.data as any[]).find((x) => x.id === id);
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/payments', (await import('../../server/routes/payments.js')).default);
    app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
    app.use('/api/balance', (await import('../../server/routes/balance.js')).default);
    app.use('/api/admin/payments', (await import('../../server/routes/admin/payments.js')).default);
    app.use('/api/admin/jobs', (await import('../../server/routes/admin/jobs.js')).default);
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
    otro = await crearUsuario({ role: 'client', dniVerified: true });
    admin = await crearUsuario({ role: 'client', adminRole: 'admin' });
    const { acreditarSaldo } = await import('../../server/services/quotePayment.js');
    await acreditarSaldo(String(cliente.id), 3_000_000, 'saldo de prueba', { relatedModel: 'Job', relatedId: cliente.id });
    await acreditarSaldo(String(otro.id), 3_000_000, 'saldo de prueba', { relatedModel: 'Job', relatedId: otro.id });
  });

  afterAll(async () => {
    try {
      const ids = [cliente, otro, admin].map((u) => u.id);
      await Notification.destroy({ where: { recipientId: ids } });
      await BalanceTransaction.destroy({ where: { userId: ids }, force: true } as any);
      await Job.destroy({ where: { id: jobs }, force: true });
      await Payment.destroy({ where: { id: pagos }, force: true } as any);
      await User.destroy({ where: { id: ids }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  it('la lista de Pagos dice que fue con saldo (no «Transferencia») y trae el saldo de antes, lo descontado y el de después', async () => {
    const p = await pagarConSaldo(cliente, 100_000);
    const fila = await filaDeLaLista(p.paymentId);
    expect(fila).toBeTruthy();
    expect(fila.pagadoConSaldo).toBe(true);
    expect(fila.isMercadoPago).toBe(false);
    expect(fila.paymentMethod).toBe('Saldo de DOAPP');
    expect(fila.paymentMethod).not.toMatch(/transferencia/i);
    expect(fila.saldoDelPago.antes).toBeCloseTo(p.antes, 2);
    expect(fila.saldoDelPago.despues).toBeCloseTo(p.despues, 2);
    expect(fila.saldoDelPago.descontado).toBeCloseTo(p.antes - p.despues, 2);
    expect(Number(fila.amount)).toBeCloseTo(p.antes - p.despues, 2);
  });

  it('el detalle de un pago del panel dice lo mismo: antes decía «Transferencia Bancaria» para todo lo que no tenía id de Mercado Pago', async () => {
    const p = await pagarConSaldo(cliente, 80_000);
    const r = await request(app).get(`/api/admin/payments/${p.paymentId}`).set(con(admin));
    expect(r.status).toBe(200);
    expect(r.body.data.paymentMethod).toBe('Saldo de DOAPP');
    expect(r.body.data.isMercadoPago).toBe(false);
    expect(r.body.data.pagadoConSaldo).toBe(true);
    expect(r.body.data.saldoDelPago).toMatchObject({ antes: expect.any(Number), despues: expect.any(Number) });
    expect(r.body.data.saldoDelPago.antes).toBeCloseTo(p.antes, 2);
    expect(r.body.data.saldoDelPago.despues).toBeCloseTo(p.despues, 2);
    expect(r.body.data.adminSummary.paymentMethod).toBe('Saldo de DOAPP');
    expect(r.body.data.adminSummary.pagadoConSaldo).toBe(true);
  });

  it('el historial de la propia persona trae el asiento del pago con su saldo de antes y de después (lo que muestra «Mi saldo»)', async () => {
    const p = await pagarConSaldo(cliente, 90_000);
    const r = await request(app).get('/api/balance/transactions?limit=50').set(con(cliente));
    expect(r.status).toBe(200);
    const asiento = (r.body.transactions ?? r.body.data ?? []).find((t: any) => t.metadata?.origen === 'publicacion_con_saldo' && String(t.metadata?.jobId) === String(p.job.id));
    expect(asiento).toBeTruthy();
    expect(Number(asiento.balanceBefore)).toBeCloseTo(p.antes, 2);
    expect(Number(asiento.balanceAfter)).toBeCloseTo(p.despues, 2);
    expect(Number(asiento.amount)).toBeCloseTo(-(p.antes - p.despues), 2);
  });

  it('un pago por transferencia y uno de Mercado Pago NO se marcan como saldo y no traen saldo', async () => {
    const j: any = await crearTrabajo(cliente.id, { status: 'pending_payment', price: 50_000 });
    jobs.push(j.id);
    const transf: any = await Payment.create({ payerId: cliente.id, recipientId: cliente.id, amount: 55_000, amountArs: 55_000, currency: 'ARS', status: 'pending_verification', paymentType: 'job_publication', paymentMethod: 'bank_transfer' } as any);
    const mp: any = await Payment.create({ payerId: cliente.id, recipientId: cliente.id, amount: 55_000, amountArs: 55_000, currency: 'ARS', status: 'completed', paymentType: 'job_publication', paymentMethod: 'mercadopago', mercadopagoPaymentId: 'mp-saldo-1' } as any);
    pagos.push(transf.id, mp.id);
    const a = await filaDeLaLista(String(transf.id));
    const b = await filaDeLaLista(String(mp.id));
    expect([a.pagadoConSaldo, a.saldoDelPago, a.paymentMethod]).toEqual([false, null, 'Transferencia Bancaria']);
    expect([b.pagadoConSaldo, b.saldoDelPago, b.isMercadoPago]).toEqual([false, null, true]);
    const detalle = await request(app).get(`/api/admin/payments/${transf.id}`).set(con(admin));
    expect([detalle.body.data.paymentMethod, detalle.body.data.pagadoConSaldo]).toEqual(['Transferencia Bancaria', false]);
  });

  it('«Detalles del pago» del equipo: método «Saldo de DOAPP», aprobado solo, y la historia trae el saldo antes y después (sin comprobante)', async () => {
    const p = await pagarConSaldo(cliente, 120_000);
    const r = await request(app).get(`/api/admin/jobs/${p.job.id}/payment`).set(con(admin));
    expect(r.status).toBe(200);
    const d = r.body.data.detalle;
    expect(d.metodo).toBe('Saldo de DOAPP');
    expect(d.pagadoConSaldo).toBe(true);
    expect(d.pagoAprobado.modo).toBe('automatico');
    expect(d.saldo.antes).toBeCloseTo(p.antes, 2);
    expect(d.saldo.despues).toBeCloseTo(p.despues, 2);
    const claves = d.historia.map((h: any) => h.clave);
    expect(claves).toContain('saldo_descontado');
    expect(claves).not.toContain('comprobante');
    const evento = d.historia.find((h: any) => h.clave === 'saldo_descontado');
    expect(evento.texto).toMatch(/^Tenía \$.+ de saldo, se descontaron \$.+ y le quedaron \$.+\.$/);
  });

  it('quien publicó ve lo mismo en sus «Detalles del pago»', async () => {
    const p = await pagarConSaldo(cliente, 60_000);
    const r = await request(app).get(`/api/jobs/${p.job.id}/payment-details`).set(con(cliente));
    expect(r.status).toBe(200);
    const d = r.body.data.detalle;
    expect(d.pagadoConSaldo).toBe(true);
    expect(d.saldo.antes).toBeCloseTo(p.antes, 2);
    expect(d.saldo.despues).toBeCloseTo(p.despues, 2);
    expect(d.historia.some((h: any) => h.clave === 'saldo_descontado')).toBe(true);
  });

  it('dos personas pagan casi a la vez el mismo monto: cada pago trae SU saldo, no el del otro', async () => {
    const [a, b] = await Promise.all([pagarConSaldo(cliente, 70_000), pagarConSaldo(otro, 70_000)]);
    const [filaA, filaB] = await Promise.all([filaDeLaLista(a.paymentId), filaDeLaLista(b.paymentId)]);
    expect(filaA.saldoDelPago.antes).toBeCloseTo(a.antes, 2);
    expect(filaA.saldoDelPago.despues).toBeCloseTo(a.despues, 2);
    expect(filaB.saldoDelPago.antes).toBeCloseTo(b.antes, 2);
    expect(filaB.saldoDelPago.despues).toBeCloseTo(b.despues, 2);
  });

  it('dos pagos seguidos de la misma persona y el mismo monto: el segundo empieza donde terminó el primero', async () => {
    const uno = await pagarConSaldo(cliente, 40_000);
    const dos = await pagarConSaldo(cliente, 40_000);
    const f1 = await filaDeLaLista(uno.paymentId);
    const f2 = await filaDeLaLista(dos.paymentId);
    expect(f1.saldoDelPago.despues).toBeCloseTo(uno.despues, 2);
    expect(f2.saldoDelPago.antes).toBeCloseTo(dos.antes, 2);
    expect(f2.saldoDelPago.antes).toBeCloseTo(f1.saldoDelPago.despues, 2);
  });

  it('si falta el asiento del libro (datos viejos) lo dice y NO inventa un saldo', async () => {
    const p = await pagarConSaldo(cliente, 30_000);
    await BalanceTransaction.destroy({ where: { userId: cliente.id, type: 'adjustment' }, force: true, individualHooks: false } as any).catch(() => {});
    const fila = await filaDeLaLista(p.paymentId);
    expect(fila.pagadoConSaldo).toBe(true);
    expect(fila.saldoDelPago).toBeNull();
    const r = await request(app).get(`/api/admin/jobs/${p.job.id}/payment`).set(con(admin));
    const d = r.body.data.detalle;
    expect(d.pagadoConSaldo).toBe(true);
    expect(d.saldo).toBeNull();
    expect(d.historia.find((h: any) => h.clave === 'saldo_descontado').texto).toMatch(/no se encontró el asiento/);
  });
});
