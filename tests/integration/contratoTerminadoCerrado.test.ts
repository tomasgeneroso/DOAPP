import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 009, T4 (R3, dueño: «el contrato no se puede modificar después de terminar, una vez terminado, ya terminó»). Cada ruta que cambia el
 * contenido de un contrato responde 409 `CONTRATO_TERMINADO` si ya está terminado, para cualquiera de las dos partes. Lo que no edita (abrir un
 * reclamo dentro del plazo, leer) sigue andando.
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { Contract } from '../../server/models/sql/Contract.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

const DIA = 86_400_000;
export const RUTAS_DE_EDICION: Array<[string, string]> = [
  ['post', 'daily-log'],
  ['post', 'daily-log/2027-01-01/attachments'],
  ['post', 'delivery-photos'],
  ['post', 'delivery-photos/0/notes'],
  ['post', 'hubo-problemas'],
  ['post', 'confirm'],
  ['post', 'reject-confirmation'],
  ['post', 'request-cancellation'],
  ['post', 'cancel'],
  ['post', 'emergencia'],
  ['post', 'worker-unavailable'],
  ['post', 'request-extension'],
  ['post', 'approve-extension'],
  ['post', 'reject-extension'],
  ['post', 'generate-pairing'],
  ['post', 'confirm-pairing'],
  ['post', 'force-start-pairing'],
  ['post', 'claim-tasks'],
  ['post', 'respond-task-claim'],
];

describe('009 T4 · un contrato terminado no se edita', () => {
  let app: Express;
  let cliente: any, trabajador: any, contrato: any;
  const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/contracts', (await import('../../server/routes/contracts.js')).default);
    app.use('/api/disputes', (await import('../../server/routes/disputes.js')).default);
    app.use('/api/admin/contracts', (await import('../../server/routes/admin/contracts.js')).default);
    cliente = await crearUsuario({ role: 'client' });
    trabajador = await crearUsuario({ role: 'worker' });
    const job = await crearTrabajo(cliente.id, { status: 'completed' });
    const fin = new Date(Date.now() - DIA);
    contrato = await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, {
      startDate: new Date(fin.getTime() - 4 * 3_600_000), endDate: fin, status: 'completed', clientConfirmed: true, doerConfirmed: true, clientConfirmedAt: fin, doerConfirmedAt: fin,
    });
  });

  for (const [metodo, ruta] of RUTAS_DE_EDICION) {
    it(`${metodo.toUpperCase()} /:id/${ruta} → 409 para las dos partes, y el contrato no cambia`, async () => {
      const antes = JSON.stringify((await Contract.findByPk(contrato.id))!.toJSON());
      for (const parte of [cliente, trabajador]) {
        const r = await (request(app) as any)[metodo](`/api/contracts/${contrato.id}/${ruta}`).set(como(parte)).send({ notes: 'x', reason: 'x', categoria: 'otro', detalle: 'x', code: '000000' });
        expect([r.status, r.body.code]).toEqual([409, 'CONTRATO_TERMINADO']);
      }
      expect(JSON.stringify((await Contract.findByPk(contrato.id))!.toJSON())).toBe(antes);
    });
  }

  it('abrir un reclamo dentro del plazo sigue andando', async () => {
    const r = await request(app).post('/api/disputes').set(como(cliente)).send({
      contractId: String(contrato.id), reason: 'No quedó bien', description: 'El trabajo quedó mal hecho y no lo quiso arreglar.', category: 'quality_issues',
    });
    expect(r.status).toBe(201);
  });

  it('el panel tampoco le cambia el estado a un contrato terminado', async () => {
    const admin = await crearUsuario({ role: 'admin', adminRole: 'owner' });
    // Un contrato terminado propio: el caso anterior abrió un reclamo y el de arriba ya está en disputa.
    const job = await crearTrabajo(cliente.id, { status: 'completed' });
    const fin = new Date(Date.now() - DIA);
    const otro = await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, { startDate: new Date(fin.getTime() - 3_600_000), endDate: fin, status: 'completed' });
    const antes = JSON.stringify((await Contract.findByPk(otro.id))!.toJSON());
    const r = await request(app).post(`/api/admin/contracts/${otro.id}/change-status`).set(como(admin)).send({ status: 'in_progress', reason: 'probar que no se puede' });
    expect([r.status, r.body.code]).toEqual([409, 'CONTRATO_TERMINADO']);
    expect(JSON.stringify((await Contract.findByPk(otro.id))!.toJSON())).toBe(antes);
  });

  it('leer el contrato sigue andando', async () => {
    const r = await request(app).get(`/api/contracts/${contrato.id}`).set(como(cliente));
    expect(r.status).toBe(200);
  });
});
