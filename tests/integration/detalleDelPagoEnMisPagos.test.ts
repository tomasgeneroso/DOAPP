import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * «Ver el detalle del pago» desde «Mis pagos» (pedido del dueño, 2026-12-23). Lo ven quien pagó, quien recibió y el equipo; cualquier otro
 * recibe 404 (no confirma que el pago existe). Devuelve lo que se muestra, sin correos.
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: {} }));
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

describe('detalle del pago en «Mis pagos»', () => {
  let app: Express;
  let cliente: any, otro: any, admin: any, trabajo: any, pago: any;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/payments', (await import('../../server/routes/payments.js')).default);
    cliente = await crearUsuario({ role: 'client', name: 'Carla Cliente' });
    otro = await crearUsuario({ role: 'client' });
    admin = await crearUsuario({ role: 'admin', adminRole: 'admin' });
    trabajo = await crearTrabajo(cliente.id, { status: 'open', title: 'Arreglo de caño', price: 10000, publicationPaid: true });
    pago = await Payment.create({
      payerId: cliente.id,
      recipientId: null,
      contractId: null,
      amount: 15161.35,
      currency: 'ARS',
      status: 'completed',
      paymentType: 'job_publication',
      paymentMethod: 'mercadopago',
      mercadopagoPaymentId: '987654',
      platformFee: 3600,
      approvedAt: new Date(),
      cardBrand: 'visa',
      cardLastFourDigits: '4242',
      description: 'Publicación: Arreglo de caño',
      metadata: { jobId: String(trabajo.id), precioDelTrabajo: 10000 },
    } as any);
    await Job.update({ publicationPaymentId: pago.id } as any, { where: { id: trabajo.id } });
  });

  afterAll(async () => {
    try {
      await Job.update({ publicationPaymentId: null } as any, { where: { id: trabajo.id } });
      await Payment.destroy({ where: { id: pago.id }, force: true } as any);
      await Job.destroy({ where: { id: trabajo.id }, force: true });
      await User.destroy({ where: { id: [cliente.id, otro.id, admin.id] }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  it('quien pagó ve el detalle: tipo, estado, monto, medio, a quién, el registro de Mercado Pago, el enlace al trabajo y la historia', async () => {
    const r = await request(app).get(`/api/payments/${pago.id}/detalle`).set(con(cliente));
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({
      pagoId: String(pago.id),
      tipo: 'Publicación de un trabajo',
      titulo: 'Arreglo de caño',
      monto: 15161.35,
      metodo: 'Mercado Pago',
      rol: 'pagaste',
      contraparte: 'DOAPP',
      relacion: { ruta: `/jobs/${trabajo.id}` },
      registroMp: { operacion: '987654', tarjeta: 'VISA terminada en 4242' },
    });
    expect(r.body.data.publicacion?.historia?.length).toBeGreaterThan(0);
    expect(JSON.stringify(r.body)).not.toContain(cliente.email);
  });

  it('el equipo también lo ve', async () => {
    expect((await request(app).get(`/api/payments/${pago.id}/detalle`).set(con(admin))).status).toBe(200);
  });

  it('009 T25: con el cobro ya en el saldo (pago cerrado), el detalle dice desde cuándo se puede retirar; a quien trabaja, en segunda persona', async () => {
    const trabajador = await crearUsuario({ role: 'worker' });
    const t2: any = await crearTrabajo(cliente.id, { status: 'completed', title: 'Pintar la reja' });
    const fin = new Date(Date.now() - 2 * 86_400_000);
    const c: any = await crearContrato({ jobId: t2.id, clientId: cliente.id, doerId: trabajador.id }, { status: 'pending', price: 8000 });
    const { Contract } = await import('../../server/models/sql/Contract.model.js');
    const { sequelize } = await import('../../server/config/database.js');
    await sequelize.query(`UPDATE contracts SET status = 'completed', start_date = :i, end_date = :f, client_confirmed_at = :f WHERE id = :id`, {
      replacements: { i: new Date(fin.getTime() - 4 * 3_600_000), f: fin, id: c.id },
    });
    const p2: any = await Payment.create({
      contractId: c.id, payerId: cliente.id, recipientId: trabajador.id, amount: 8000, currency: 'ARS', status: 'completed',
      paymentType: 'contract_payment', paymentMethod: 'bank_transfer', isEscrow: true, platformFee: 0, platformFeePercentage: 0,
    } as any);
    try {
      const alTrabajador = (await request(app).get(`/api/payments/${p2.id}/detalle`).set(con(trabajador))).body.data;
      expect(alTrabajador.plazos).toMatchObject({ etapa: 'terminado', estimada: false });
      expect(alTrabajador.plazos.seLibera).toBeTruthy();
      expect(alTrabajador.plazos.proximo).toMatch(/^Acreditado en tu saldo — se liquida el \d+\/\d+\/\d{4}\. Desde ese día lo podés retirar, si no hay reclamos\.$/);
      const alCliente = (await request(app).get(`/api/payments/${p2.id}/detalle`).set(con(cliente))).body.data;
      expect(alCliente.plazos.proximo).toMatch(/^Acreditado en el saldo del trabajador — se liquida el /);
      expect(alCliente.plazos.seLibera).toBe(alTrabajador.plazos.seLibera);
    } finally {
      await Payment.destroy({ where: { id: p2.id }, force: true } as any);
      await Contract.destroy({ where: { id: c.id }, force: true } as any);
      await Job.destroy({ where: { id: t2.id }, force: true });
      await User.destroy({ where: { id: trabajador.id }, force: true });
    }
  });

  it('cualquier otro recibe 404, igual que un pago que no existe', async () => {
    expect((await request(app).get(`/api/payments/${pago.id}/detalle`).set(con(otro))).status).toBe(404);
    expect((await request(app).get('/api/payments/00000000-0000-4000-8000-000000000000/detalle').set(con(cliente))).status).toBe(404);
    expect((await request(app).get('/api/payments/no-es-un-id/detalle').set(con(cliente))).status).toBe(404);
  });
});
