import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/** Spec 009, T5 (R9): al confirmar el fin, las horas reales propuestas no pueden salirse de los días pactados. */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { Contract } from '../../server/models/sql/Contract.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

const H = 3_600_000;

describe('009 T5 · horas reales dentro de lo pactado', () => {
  let app: Express;
  let cliente: any, trabajador: any;
  const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/contracts', (await import('../../server/routes/contracts.js')).default);
    cliente = await crearUsuario({ role: 'client' });
    trabajador = await crearUsuario({ role: 'worker' });
  });
  const enCurso = async () => {
    const job = await crearTrabajo(cliente.id, { status: 'in_progress' });
    const fin = new Date(Date.now() - H);
    return crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, { startDate: new Date(fin.getTime() - 5 * H), endDate: fin, status: 'in_progress' });
  };

  it('proponer un fin dos días después del pactado se rechaza y no confirma', async () => {
    const c = await enCurso();
    const r = await request(app).post(`/api/contracts/${c.id}/confirm`).set(como(cliente)).send({
      proposedStartTime: new Date(c.startDate).toISOString(), proposedEndTime: new Date(new Date(c.endDate).getTime() + 48 * H).toISOString(),
    });
    expect([r.status, r.body.code]).toEqual([400, 'HORAS_FUERA_DE_LO_PACTADO']);
    expect((await Contract.findByPk(c.id) as any).clientConfirmed).toBeFalsy();
  });

  it('dentro de lo pactado se confirma y queda registrado', async () => {
    const c = await enCurso();
    const fin = new Date(new Date(c.endDate).getTime() - H);
    const r = await request(app).post(`/api/contracts/${c.id}/confirm`).set(como(cliente)).send({
      proposedStartTime: new Date(c.startDate).toISOString(), proposedEndTime: fin.toISOString(),
    });
    expect(r.status).toBeLessThan(300);
    expect(new Date((await Contract.findByPk(c.id) as any).proposedEndTime).toISOString()).toBe(fin.toISOString());
  });
});
