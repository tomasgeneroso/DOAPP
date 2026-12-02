import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * «Reclamar tareas incompletas» (reporte del dueño, 2026-12-02: «no puedo reclamar a pesar de no haber seleccionado o de haber seleccionado y después deseleccionado»).
 * Lo que había: la ventana escondía las tareas ya marcadas como hechas y, si el trabajo no tenía lista de tareas, decía «todas completadas» y no dejaba reclamar
 * nada; y a quien trabajó nunca le llegaba la lista de lo reclamado.
 */
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => undefined }) }));

import { Contract } from '../../server/models/sql/Contract.model.js';
import { Dispute } from '../../server/models/sql/Dispute.model.js';
import { JobTask } from '../../server/models/sql/JobTask.model.js';
import { conSistema } from '../../server/db/contextoRls.js';
import { diaArgentino } from '../../shared/fechas/zonaArgentina.js';
import { crearEscenario } from '../helpers/fixtures.js';

let app: Express;
const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
const MANANA = diaArgentino(Date.now() + 86_400_000);
const MOTIVO = 'Falta pintar el living y el pasillo';

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/contracts', (await import('../../server/routes/contracts.js')).default);
});

/** Un trabajo terminado por quien trabajó y esperando la confirmación de quien contrató. */
const trabajo = async (tareas: Array<{ title: string; status: string }> = []) => {
  const e: any = await crearEscenario({
    trabajo: { status: 'in_progress' },
    // Ya empezó y terminó: por eso espera la confirmación.
    contrato: { status: 'awaiting_confirmation', doerConfirmed: true, startDate: new Date(Date.now() - 3 * 86_400_000), endDate: new Date(Date.now() - 86_400_000) },
  });
  const creadas: any[] = [];
  for (const [i, t] of tareas.entries()) {
    creadas.push(await JobTask.create({ jobId: e.job.id, createdById: e.cliente.id, title: t.title, orderIndex: i, status: t.status, requiresPreviousCompletion: false } as any));
  }
  return { e, tareas: creadas };
};
const reclamar = (quien: any, contrato: any, body: Record<string, unknown>) => request(app).post(`/api/contracts/${contrato.id}/claim-tasks`).set(con(quien)).send({ newEndDate: MANANA, ...body });
const contratoDe = async (id: string) => (await conSistema(() => Contract.findByPk(id))) as any;

describe('un trabajo SIN lista de tareas', () => {
  it('se puede reclamar contando qué quedó sin hacer', async () => {
    const { e } = await trabajo();
    const r = await reclamar(e.cliente, e.contrato, { taskIds: [], reason: MOTIVO });
    expect(r.status).toBe(200);
    const c = await contratoDe(e.contrato.id);
    expect([c.hasPendingTaskClaim, c.claimedTaskIds, c.taskClaimReason]).toEqual([true, [], MOTIVO]);
  });

  it('sin contar qué falta no se envía (es lo único que dice qué se reclama)', async () => {
    const { e } = await trabajo();
    for (const reason of [undefined, '', '   ', 'falta']) {
      const r = await reclamar(e.cliente, e.contrato, { taskIds: [], reason });
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/qué quedó sin hacer/);
    }
    expect((await contratoDe(e.contrato.id)).hasPendingTaskClaim).toBeFalsy();
  });

  it('quien trabajó acepta: se extiende la fecha y los dos vuelven a confirmar', async () => {
    const { e } = await trabajo();
    await reclamar(e.cliente, e.contrato, { taskIds: [], reason: MOTIVO });
    const r = await request(app).post(`/api/contracts/${e.contrato.id}/respond-task-claim`).set(con(e.trabajador)).send({ accept: true });
    expect(r.status).toBe(200);
    const c = await contratoDe(e.contrato.id);
    expect([c.status, c.hasPendingTaskClaim, c.clientConfirmed, c.doerConfirmed]).toEqual(['in_progress', false, false, false]);
    expect(diaArgentino(c.endDate)).toBe(MANANA);
  });

  it('quien trabajó rechaza: se abre el reclamo con lo que se dijo que faltaba, no con ids', async () => {
    const { e } = await trabajo();
    await reclamar(e.cliente, e.contrato, { taskIds: [], reason: MOTIVO });
    const r = await request(app).post(`/api/contracts/${e.contrato.id}/respond-task-claim`).set(con(e.trabajador)).send({ accept: false, rejectionReason: 'Eso no estaba en el pedido' });
    expect(r.status).toBe(200);
    const d: any = await conSistema(() => Dispute.findByPk(r.body.disputeId));
    expect(d.detailedDescription).toContain(MOTIVO);
    expect(d.detailedDescription).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });
});

describe('un trabajo CON lista de tareas', () => {
  it('sin elegir ninguna tarea no se envía', async () => {
    const { e } = await trabajo([{ title: 'Pintar el living', status: 'pending' }]);
    const r = await reclamar(e.cliente, e.contrato, { taskIds: [], reason: MOTIVO });
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/al menos una tarea/);
  });

  it('se puede reclamar una tarea que quien trabajó marcó como hecha (la marca no prueba que esté hecha)', async () => {
    const { e, tareas } = await trabajo([{ title: 'Pintar el living', status: 'completed' }, { title: 'Pintar el pasillo', status: 'pending' }]);
    const r = await reclamar(e.cliente, e.contrato, { taskIds: [tareas[0].id] });
    expect(r.status).toBe(200);
    expect((await contratoDe(e.contrato.id)).claimedTaskIds).toEqual([tareas[0].id]);
  });

  it('una tarea de OTRO trabajo no se puede reclamar', async () => {
    const { e } = await trabajo([{ title: 'Pintar el living', status: 'pending' }]);
    const otro = await trabajo([{ title: 'Tarea ajena', status: 'pending' }]);
    const r = await reclamar(e.cliente, e.contrato, { taskIds: [otro.tareas[0].id] });
    expect(r.status).toBe(400);
  });

  it('quien trabajó ve cuáles tareas le reclamaron, con su nombre', async () => {
    const { e, tareas } = await trabajo([{ title: 'Pintar el living', status: 'completed' }]);
    await reclamar(e.cliente, e.contrato, { taskIds: [tareas[0].id], reason: MOTIVO });
    const r = await request(app).get(`/api/contracts/${e.contrato.id}/task-claim`).set(con(e.trabajador));
    expect(r.status).toBe(200);
    expect(r.body.taskClaim.claimedTasks.map((t: any) => t.title)).toEqual(['Pintar el living']);
  });
});

it('solo quien contrató reclama', async () => {
  const { e } = await trabajo();
  expect((await reclamar(e.trabajador, e.contrato, { taskIds: [], reason: MOTIVO })).status).toBe(403);
});
