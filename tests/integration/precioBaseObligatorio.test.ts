import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 008, T6 (criterios 1 y 3, D7): ya no hay «a cotizar». Toda publicación tiene precio base: pedir el modo a cotizar, o publicar sin precio
 * o con precio 0, se rechaza con un motivo claro (también si lo pide una app vieja) y no se crea nada. Con precio, se crea como siempre.
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { crearUsuario } from '../helpers/fixtures.js';
import { MENSAJE_PRECIO_OBLIGATORIO, PRECIO_OBLIGATORIO } from '../../shared/jobs/modalidadDePrecio.js';

describe('008 T6 · toda publicación tiene precio base', () => {
  let app: Express;
  let cliente: any;
  const trabajos: string[] = [];
  const token = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  let dia = 5;
  const publicar = async (over: Record<string, unknown>, sinPrecio = false) => {
    dia += 2;
    const cuerpo: Record<string, unknown> = {
      title: 'Pintar el living y el comedor',
      summary: 'Pintura de dos ambientes',
      description: 'Pintar paredes y techo del living y del comedor, con enduido donde haga falta y retiro de lo que sobre.',
      price: 50000,
      category: 'Reparaciones',
      location: 'Buenos Aires',
      startDate: new Date(Date.now() + dia * 86_400_000).toISOString(),
      endDate: new Date(Date.now() + (dia + 1) * 86_400_000).toISOString(),
      ...over,
    };
    if (sinPrecio) delete cuerpo.price;
    const r = await request(app).post('/api/jobs').set(token(cliente)).send(cuerpo);
    if (r.body?.job?.id) trabajos.push(r.body.job.id);
    return r;
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
  });

  afterAll(async () => {
    try {
      await Job.destroy({ where: { id: trabajos }, force: true });
      await User.destroy({ where: { id: cliente.id }, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  it.each([
    ['el modo «a cotizar» (app vieja), sin precio', { pricingMode: 'quote' }, true],
    ['el modo «a cotizar» aunque traiga precio', { pricingMode: 'quote' }, false],
    ['sin precio', {}, true],
    ['precio 0', { price: 0 }, false],
  ])('%s → 400 con el motivo, y no se crea nada', async (_caso, over, sinPrecio) => {
    const antes = await Job.count({ where: { clientId: cliente.id } });
    const r = await publicar(over as Record<string, unknown>, sinPrecio as boolean);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe(PRECIO_OBLIGATORIO);
    expect(r.body.message).toBe(MENSAJE_PRECIO_OBLIGATORIO);
    expect(await Job.count({ where: { clientId: cliente.id } })).toBe(antes);
  });

  it('con precio se crea, con precio fijo y esperando el pago', async () => {
    const r = await publicar({});
    expect(r.status).toBe(201);
    expect(Number(r.body.job.price)).toBe(50000);
    expect(r.body.job.pricingMode).not.toBe('quote');
  });
});
