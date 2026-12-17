import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 008, T9 (criterio 10): el «pago al terminar» ya no existe. Todo trabajo sale con protección de pago.
 * - Un pedido de una app vieja que todavía manda `paymentMode: 'on_completion'` se ignora: el trabajo se crea con protección.
 * - El panel de módulos no lo lista ni deja cambiarlo, aunque su fila siga en `module_configs` (en producción la tabla no se toca).
 * - Las órdenes de pago no tienen ruta: la app no monta `/api/payment-orders`.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { readFileSync } from 'fs';
import { join } from 'path';
import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { ModuleConfig } from '../../server/models/sql/ModuleConfig.model.js';
import { crearUsuario } from '../helpers/fixtures.js';

const MODULO_VIEJO = 'payment:on_completion';

describe('008 T9 · el pago al terminar ya no existe', () => {
  let app: Express;
  let cliente: any;
  let dueno: any;
  const trabajos: string[] = [];
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
    app.use('/api/admin/modules', (await import('../../server/routes/admin/modules.js')).default);
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
    dueno = await crearUsuario({ role: 'admin', adminRole: 'owner' });
    // La fila que puede haber quedado en una base vieja, y encendida: lo peor que se puede encontrar.
    await ModuleConfig.destroy({ where: { moduleId: MODULO_VIEJO } });
    await ModuleConfig.create({ moduleId: MODULO_VIEJO, category: 'payment', name: 'Pago al terminar (sin protección)', description: 'vieja', isActive: true } as any);
  });

  afterAll(async () => {
    try {
      await Job.destroy({ where: { id: trabajos }, force: true });
      await ModuleConfig.destroy({ where: { moduleId: MODULO_VIEJO } });
      await User.destroy({ where: { id: [cliente.id, dueno.id] }, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  it('un pedido con «pago al terminar» (app vieja) se ignora: el trabajo sale con protección de pago', async () => {
    const r = await request(app).post('/api/jobs').set(con(cliente)).send({
      title: 'Arreglar la canilla de la cocina',
      summary: 'Cambio de cuerito y ajuste',
      description: 'Cambiar el cuerito de la canilla de la cocina, ajustar la llave de paso y revisar que no gotee más.',
      price: 30000,
      category: 'Reparaciones',
      location: 'Buenos Aires',
      startDate: new Date(Date.now() + 9 * 86_400_000).toISOString(),
      endDate: new Date(Date.now() + 10 * 86_400_000).toISOString(),
      paymentMode: 'on_completion',
    });
    expect(r.status).toBe(201);
    trabajos.push(r.body.job.id);
    const guardado = await Job.findByPk(r.body.job.id);
    // Spec 008 (T17): la columna ya no existe; lo que pidió el cliente no deja rastro.
    expect((guardado as any).dataValues).not.toHaveProperty('paymentMode');
    expect(guardado!.status).toBe('draft');
    expect(guardado!.publicationPaid).toBe(false);
  });

  it('el panel de módulos no lo lista, aunque la fila siga en la base', async () => {
    const r = await request(app).get('/api/admin/modules').set(con(dueno));
    expect(r.status).toBe(200);
    expect(r.body.modules.map((m: any) => m.moduleId)).not.toContain(MODULO_VIEJO);
  });

  it('el panel tampoco deja verlo ni cambiarlo', async () => {
    expect((await request(app).get(`/api/admin/modules/${MODULO_VIEJO}`).set(con(dueno))).status).toBe(404);
    const r = await request(app).patch(`/api/admin/modules/${MODULO_VIEJO}`).set(con(dueno)).send({ isActive: false });
    expect(r.status).toBe(404);
  });

  it('la app no monta las órdenes de pago', () => {
    const indice = readFileSync(join(process.cwd(), 'server/index.ts'), 'utf8');
    expect(indice).not.toMatch(/payment-orders|paymentOrders|vencerOrdenesDePago/);
  });
});
