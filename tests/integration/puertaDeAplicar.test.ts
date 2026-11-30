import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * `PUT /api/jobs/:id/apply` dejaba que cualquier cuenta se quedara con cualquier trabajo abierto: la anotaba como elegida y lo ponía «en curso», sin que quien
 * publicó aceptara, sin contrato y sin mirar el pago. Ninguna pantalla la llamaba. A un trabajo se entra solo postulándose (`POST /api/proposals`).
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));

import { Job } from '../../server/models/sql/Job.model.js';
import { conSistema } from '../../server/db/contextoRls.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

let app: Express;
const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
});

describe('nadie se queda con un trabajo por la ruta vieja', () => {
  it.each([
    ['una persona cualquiera, con el correo sin confirmar', { isVerified: false }],
    ['una persona verificada', {}],
  ])('%s: la ruta está cerrada y el trabajo no cambia', async (_nombre, datos) => {
    const cliente: any = await crearUsuario({ role: 'client' });
    const ajena: any = await crearUsuario(datos);
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'open', publicationPaid: false });
    const r = await request(app).put(`/api/jobs/${trabajo.id}/apply`).set(con(ajena));
    expect([r.status, r.body.code]).toEqual([410, 'USAR_POSTULACIONES']);
    const j: any = await conSistema(() => Job.findByPk(trabajo.id));
    expect([j.status, j.doerId ?? null, j.selectedWorkers || []]).toEqual(['open', null, []]);
  });
});
