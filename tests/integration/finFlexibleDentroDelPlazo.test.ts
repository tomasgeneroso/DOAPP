import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Informe QA 006, QA-006-02: L2755 se publicó con «No lo sé aún» y el inicio a menos de 24 h: nacía vencida. La regla que la cancela sola
 * (shared/jobs/fechaDeFinFlexible.ts) decide también si se puede crear o editar así.
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('«No lo sé aún» dentro de las 24 h (QA-006-02)', () => {
  let app: Express;
  const usuarios: string[] = [];
  const trabajos: string[] = [];
  const token = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const enHoras = (h: number) => new Date(Date.now() + h * 3_600_000);

  const publicar = async (inicio: Date, over: Record<string, unknown> = {}) => {
    const u = await crearUsuario({ role: 'client', dniVerified: true });
    usuarios.push(u.id);
    const r = await request(app).post('/api/jobs').set(token(u)).send({
      title: 'Pintar el living completo',
      summary: 'Pintura de paredes y techo',
      description: 'Pintar paredes y techo del living con dos manos de látex, incluyendo el pasillo.',
      price: 50000,
      category: 'Reparaciones',
      location: 'Buenos Aires',
      startDate: inicio.toISOString(),
      endDateFlexible: true,
      ...over,
    });
    if (r.body?.job?.id) trabajos.push(r.body.job.id);
    return r;
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
  });

  afterAll(async () => {
    try {
      await Job.destroy({ where: { id: trabajos }, force: true });
      await User.destroy({ where: { id: usuarios }, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  it('crear con el inicio a menos de 24 h: 400, con el plazo en hora de Argentina, y no se crea nada', async () => {
    const r = await publicar(enHoras(10));
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('FIN_FLEXIBLE_FUERA_DE_PLAZO');
    expect(r.body.message).toContain('(hora de Argentina)');
    expect(r.body.job).toBeUndefined();
  });

  it('crear con el inicio a más de 24 h, o con fecha de fin, se acepta', async () => {
    expect((await publicar(enHoras(26))).status).toBe(201);
    expect((await publicar(enHoras(10), { endDateFlexible: false, endDate: enHoras(30).toISOString() })).status).toBe(201);
  });

  it('editar una publicación flexible y dejarla dentro de las 24 h se rechaza; cargar la fecha de fin la deja pasar', async () => {
    const u = await crearUsuario({ role: 'client', dniVerified: true });
    usuarios.push(u.id);
    const t: any = await crearTrabajo(u.id, { status: 'open', price: 15000, startDate: enHoras(48), endDate: null, endDateFlexible: true } as any);
    trabajos.push(t.id);

    const mal = await request(app).put(`/api/jobs/${t.id}`).set(token(u)).send({ startDate: enHoras(5).toISOString(), endDateFlexible: true });
    expect([mal.status, mal.body.code]).toEqual([400, 'FIN_FLEXIBLE_FUERA_DE_PLAZO']);
    const guardado: any = await Job.findByPk(t.id);
    expect(new Date(guardado.startDate).getTime()).toBeGreaterThan(enHoras(40).getTime());

    const bien = await request(app).put(`/api/jobs/${t.id}`).set(token(u)).send({ startDate: enHoras(5).toISOString(), endDateFlexible: false, endDate: enHoras(30).toISOString() });
    expect(bien.status).toBe(200);
  });
});

describe('código postal de otra provincia al publicar (QA-006-06)', () => {
  let app: Express;
  const usuarios: string[] = [];
  const trabajos: string[] = [];
  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
  });
  afterAll(async () => {
    try {
      await Job.destroy({ where: { id: trabajos }, force: true });
      await User.destroy({ where: { id: usuarios }, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });
  const publicar = async (location: string, postalCode: string) => {
    const u = await crearUsuario({ role: 'client', dniVerified: true });
    usuarios.push(u.id);
    const r = await request(app).post('/api/jobs').set({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` }).send({
      title: 'Pintar el living completo', summary: 'Pintura de paredes y techo',
      description: 'Pintar paredes y techo del living con dos manos de látex, incluyendo el pasillo.',
      price: 50000, category: 'Reparaciones', location, postalCode,
      startDate: new Date(Date.now() + 30 * 86_400_000).toISOString(), endDate: new Date(Date.now() + 31 * 86_400_000).toISOString(),
    });
    if (r.body?.job?.id) trabajos.push(r.body.job.id);
    return r;
  };

  it('Corrientes con J5402DBP (San Juan): 400 y no se guarda; con W3400, se guarda', async () => {
    const mal = await publicar('Corrientes, Corrientes', 'J5402DBP');
    expect([mal.status, mal.body.code]).toEqual([400, 'CODIGO_POSTAL_DE_OTRA_PROVINCIA']);
    expect((await publicar('Corrientes, Corrientes', 'W3400')).status).toBe(201);
    expect((await publicar('Corrientes, Corrientes', '3400')).status).toBe(201);
  });
});
