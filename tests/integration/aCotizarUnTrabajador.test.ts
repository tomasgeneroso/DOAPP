import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * D-QA-04 (dueño, 2026-12-12, C1-B): «si es a cotizar o por cotización, es para un solo trabajador». Crear una publicación a cotizar con más de un
 * lugar se rechaza; con precio fijo un equipo sigue permitido; las publicaciones a cotizar viejas con varios lugares no se tocan.
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('a cotizar es para un solo trabajador (D-QA-04)', () => {
  let app: Express;
  let cliente: any;
  const trabajos: string[] = [];
  const token = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  let dia = 5;
  const publicar = async (over: Record<string, unknown>) => {
    // Cada publicación en días distintos: dos presenciales del mismo rubro no pueden superponerse.
    dia += 2;
    const r = await request(app).post('/api/jobs').set(token(cliente)).send({
      title: 'Arreglar el baño completo',
      summary: 'Plomería y albañilería del baño',
      description: 'Cambiar cañerías, revestimiento y sanitarios del baño principal, con retiro de escombros.',
      price: 80000,
      category: 'Reparaciones',
      location: 'Buenos Aires',
      startDate: new Date(Date.now() + dia * 86_400_000).toISOString(),
      endDate: new Date(Date.now() + (dia + 1) * 86_400_000).toISOString(),
      ...over,
    });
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

  it('a cotizar con 2 lugares: 400 con el motivo, y no se crea nada', async () => {
    const antes = await Job.count({ where: { clientId: cliente.id } });
    const r = await publicar({ pricingMode: 'quote', maxWorkers: 2 });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('A_COTIZAR_UN_TRABAJADOR');
    expect(r.body.message).toContain('un solo trabajador');
    expect(await Job.count({ where: { clientId: cliente.id } })).toBe(antes);
  });

  it('pago al terminar (que obliga a cotizar) con 3 lugares: también se rechaza', async () => {
    const r = await publicar({ pricingMode: 'fixed', paymentMode: 'on_completion', modoDePago: 'on_completion', maxWorkers: 3 });
    // Si el modo «al terminar» no está disponible, el pedido queda con precio fijo y el equipo es válido: lo que no puede pasar es un a cotizar de 3.
    if (r.status === 201) expect(r.body.job.pricingMode === 'quote' && r.body.job.maxWorkers > 1).toBe(false);
    else expect(r.body.code).toBe('A_COTIZAR_UN_TRABAJADOR');
  });

  it('a cotizar con 1 lugar, y precio fijo con un equipo de 3: se crean', async () => {
    const uno = await publicar({ pricingMode: 'quote', maxWorkers: 1 });
    expect(uno.status).toBe(201);
    expect(uno.body.job.maxWorkers).toBe(1);
    const equipo = await publicar({ pricingMode: 'fixed', maxWorkers: 3 });
    expect(equipo.status).toBe(201);
    expect(equipo.body.job.maxWorkers).toBe(3);
  });

  it('una publicación a cotizar vieja con varios lugares no se reescribe al editarla', async () => {
    const vieja = await crearTrabajo(cliente.id, { pricingMode: 'quote', price: 0, maxWorkers: 3, status: 'open' });
    trabajos.push(vieja.id);
    await request(app).put(`/api/jobs/${vieja.id}`).set(token(cliente)).send({ title: 'Arreglar el baño completo, con cambio' });
    expect((await Job.findByPk(vieja.id))!.maxWorkers).toBe(3);
  });

  it('H-01: pausada a cotizar, editar el título sin presupuesto se guarda; un precio enviado se ignora', async () => {
    const t = await crearTrabajo(cliente.id, { pricingMode: 'quote', price: 0, maxWorkers: 1, status: 'paused', previousStatus: 'open', endDate: null, endDateFlexible: true, startDate: new Date(Date.now() + 25 * 86_400_000) });
    trabajos.push(t.id);
    const sinPrecio = await request(app).put(`/api/jobs/${t.id}`).set(token(cliente)).send({ title: 'Arreglar el baño, solo plomería', endDateFlexible: true });
    expect(sinPrecio.status).toBe(200);
    const conPrecio = await request(app).put(`/api/jobs/${t.id}`).set(token(cliente)).send({ title: 'Arreglar el baño, plomería y grifería', endDateFlexible: true, price: 15000 });
    expect(conPrecio.status).toBe(200);
    const guardado = (await Job.findByPk(t.id))!;
    expect(guardado.title).toBe('Arreglar el baño, plomería y grifería');
    expect(Number(guardado.price)).toBe(0);
    expect((guardado as any).pricingMode).toBe('quote');
    // D-M05: se editó en pausa, así que al reactivar ya no es «sin cambios».
    expect(guardado.previousStatus).toBe('pending_approval');
  });
});
