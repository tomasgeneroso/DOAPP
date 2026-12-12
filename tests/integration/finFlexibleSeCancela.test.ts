import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * «No lo sé aún» en la fecha de fin (pedido del dueño, 2026-12-12): si no se carga hasta 24 h antes del inicio, la publicación se cancela
 * sola; al elegir una fecha u hora nueva vuelve a publicarse en el momento, sin esperar a la tarea de cada hora.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

const horas = (n: number) => new Date(Date.now() + n * 3_600_000);

describe('fecha de fin «No lo sé aún»: se cancela sola y vuelve con una fecha nueva', () => {
  let app: Express;
  let cliente: any;
  const creados: string[] = [];
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const cancelada = async (extra: Record<string, unknown> = {}) => {
    const t: any = await crearTrabajo(cliente.id, { status: 'suspended', publicationPaid: true, startDate: horas(10), endDate: null, endDateFlexible: true, ...extra });
    creados.push(t.id);
    return t;
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
  });

  afterAll(async () => {
    try {
      await Notification.destroy({ where: { recipientId: cliente.id } });
      await Job.destroy({ where: { id: creados }, force: true });
      await User.destroy({ where: { id: cliente.id }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  it('con la fecha de fin arreglada vuelve a publicarse al guardar', async () => {
    const t = await cancelada();
    const r = await request(app).put(`/api/jobs/${t.id}`).set(con(cliente))
      .send({ startDate: horas(10).toISOString(), endDate: horas(40).toISOString(), endDateFlexible: false });
    if (r.status !== 200) console.log('RESP', JSON.stringify(r.body));
    expect(r.status).toBe(200);
    const leido: any = await Job.findByPk(t.id);
    expect(leido.status).toBe('open');
    expect(leido.endDateFlexible).toBe(false);
  });

  it('con un inicio que deja otra vez más de 24 h, vuelve aunque siga sin fecha de fin', async () => {
    const t = await cancelada();
    const r = await request(app).put(`/api/jobs/${t.id}`).set(con(cliente))
      .send({ startDate: horas(72).toISOString(), endDateFlexible: true });
    if (r.status !== 200) console.log('RESP', JSON.stringify(r.body));
    expect(r.status).toBe(200);
    expect(((await Job.findByPk(t.id)) as any).status).toBe('open');
  });

  it('sin una fecha u hora nueva sigue cancelada', async () => {
    const t = await cancelada();
    const r = await request(app).put(`/api/jobs/${t.id}`).set(con(cliente))
      .send({ title: 'Otro título para la publicación', endDateFlexible: true });
    if (r.status !== 200) console.log('RESP', JSON.stringify(r.body));
    expect(((await Job.findByPk(t.id)) as any).status).toBe('suspended');
  });
});
