import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * QA de staging (2026-12-21, caso 25): con la publicación pagada por $10.000 y un contrato por una oferta menor de $8.000, «Cambiar
 * presupuesto» decía «Presupuesto actual: $10.000», aunque el cálculo del cambio (bien) partía de $8.000. La ventana mostraba el precio
 * publicado; el actual es lo publicado menos lo que ya volvió al saldo. Esta ruta lo da, y solo a quien publicó.
 */

jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('presupuesto vigente para «Cambiar presupuesto» (QA caso 25)', () => {
  let app: Express;
  let cliente: any, ajeno: any, trabajo: any;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
    cliente = await crearUsuario({ role: 'client', balanceArs: 2000 });
    ajeno = await crearUsuario({ role: 'client' });
    trabajo = await crearTrabajo(cliente.id, { status: 'open', price: 10000, publicationPaid: true });
    // La diferencia de una oferta menor que volvió al saldo.
    await BalanceTransaction.create({
      userId: cliente.id, type: 'refund', amount: 2000, balanceBefore: 0, balanceAfter: 2000, currency: 'ARS', status: 'completed',
      description: 'Diferencia de una oferta menor (prueba)', metadata: { jobId: String(trabajo.id), origen: 'cotizacion_menor' },
    } as any);
  });

  afterAll(async () => {
    await BalanceTransaction.destroy({ where: { userId: cliente.id } }).catch(() => undefined);
    await Job.destroy({ where: { id: trabajo.id }, force: true }).catch(() => undefined);
    await User.destroy({ where: { id: [cliente.id, ajeno.id] }, force: true }).catch(() => undefined);
  });

  it('quien publicó ve lo publicado menos lo que volvió: $8.000', async () => {
    const r = await request(app).get(`/api/jobs/${trabajo.id}/budget/vigente`).set(con(cliente));
    expect(r.status).toBe(200);
    expect(r.body.precioActual).toBe(8000);
  });

  it('otra persona no lo ve', async () => {
    const r = await request(app).get(`/api/jobs/${trabajo.id}/budget/vigente`).set(con(ajeno));
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.body.precioActual).toBeUndefined();
  });
});
