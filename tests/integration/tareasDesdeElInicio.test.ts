import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Las tareas se marcan desde que el trabajo EMPIEZA (hallazgo 24 del informe UX; el dueño, 2026-12-10: «se deben habilitar a edición cuando inicie el trabajo»).
 * Antes de eso la lista se ve, pero ni quien contrató ni quien trabaja cambia el estado de una tarea ni sube evidencia. Misma regla para el servidor (todas las
 * puertas: cambiar el estado y la evidencia) y la pantalla (la lista trae `puedeMarcar` y su motivo).
 */
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => undefined }) }));

import { JobTask } from '../../server/models/sql/JobTask.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

let app: Express;
const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/jobs/:jobId/tasks', (await import('../../server/routes/tasks.js')).default);
  app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
});

const lista = (quien: any, trabajo: any) => request(app).get(`/api/jobs/${trabajo.id}/tasks`).set(con(quien));
const marcar = (quien: any, trabajo: any, tarea: any, status: string) => request(app).put(`/api/jobs/${trabajo.id}/tasks/${tarea.id}`).set(con(quien)).send({ status });
const evidencia = (quien: any, trabajo: any, tarea: any) => request(app).post(`/api/jobs/${trabajo.id}/tasks/${tarea.id}/evidence`).set(con(quien)).send({ photos: ['/uploads/post-media/foto.jpg'] });

/** Un trabajo con una tarea y un contrato en el estado pedido. */
const escenario = async (trabajo: Partial<any>, contrato: Partial<any> | null) => {
  const cliente = await crearUsuario({ role: 'client' });
  const trabajador = await crearUsuario({ role: 'doer' });
  const job = await crearTrabajo(cliente.id, trabajo);
  const tarea: any = await JobTask.create({ jobId: job.id, createdById: cliente.id, title: 'Pintar el pasillo', orderIndex: 0, status: 'pending', requiresPreviousCompletion: false } as any);
  if (contrato) await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, contrato);
  return { cliente, trabajador, job, tarea };
};

describe('marcar tareas antes de que el trabajo empiece', () => {
  it('con alguien elegido pero sin empezar (equipo flexible esperando): quien trabaja NO marca, dice por qué y la tarea queda igual', async () => {
    const { trabajador, job, tarea } = await escenario({ status: 'open', maxWorkers: 2 }, { status: 'pending' });
    const r = await marcar(trabajador, job, tarea, 'in_progress');
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('TAREAS_SIN_EMPEZAR');
    expect(r.body.message).toMatch(/desde que el trabajo empieza/);
    await tarea.reload();
    expect(tarea.status).toBe('pending');
  });

  it('quien contrató tampoco marca antes de empezar', async () => {
    const { cliente, job, tarea } = await escenario({ status: 'open', maxWorkers: 2 }, { status: 'pending' });
    const r = await marcar(cliente, job, tarea, 'completed');
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('TAREAS_SIN_EMPEZAR');
  });

  it('la evidencia también espera: no se sube antes de que el trabajo empiece', async () => {
    const { trabajador, job, tarea } = await escenario({ status: 'open' }, { status: 'pending' });
    const r = await evidencia(trabajador, job, tarea);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('TAREAS_SIN_EMPEZAR');
    await tarea.reload();
    expect(tarea.evidencePhotos ?? []).toHaveLength(0);
  });

  it('la lista llega con `puedeMarcar` en falso y el motivo (la pantalla muestra eso, no lo decide sola)', async () => {
    const { cliente, trabajador, job } = await escenario({ status: 'open' }, { status: 'pending' });
    for (const quien of [cliente, trabajador]) {
      const l = await lista(quien, job);
      expect(l.status).toBe(200);
      expect(l.body.puedeMarcar).toBe(false);
      expect(l.body.motivoParaNoMarcar).toMatch(/desde que el trabajo empieza/);
      expect(l.body.tasks).toHaveLength(1); // la lista se VE: lo único que espera es el avance
    }
  });

  it('un trabajo abierto sin nadie elegido tampoco se marca', async () => {
    const { cliente, job, tarea } = await escenario({ status: 'open' }, null);
    expect((await marcar(cliente, job, tarea, 'in_progress')).status).toBe(409);
    expect((await lista(cliente, job)).body.puedeMarcar).toBe(false);
  });

  it('pedir el mismo estado en el que ya está no es un error de «sin empezar» (no cambia nada)', async () => {
    const { trabajador, job, tarea } = await escenario({ status: 'open' }, { status: 'pending' });
    const r = await marcar(trabajador, job, tarea, 'pending');
    expect(r.status).not.toBe(409);
  });
});

describe('marcar tareas desde que el trabajo empezó', () => {
  it('con el trabajo en curso quien trabaja marca, y la lista dice que se puede', async () => {
    const { trabajador, job, tarea } = await escenario({ status: 'in_progress' }, { status: 'in_progress' });
    const l = await lista(trabajador, job);
    expect([l.body.puedeMarcar, l.body.motivoParaNoMarcar]).toEqual([true, null]);
    const r = await marcar(trabajador, job, tarea, 'in_progress');
    expect(r.status).toBe(200);
    await tarea.reload();
    expect(tarea.status).toBe('in_progress');
  });

  it('un contrato que ya arrancó habilita las tareas aunque el trabajo figure «abierto» (equipo flexible que empezó con menos)', async () => {
    const { trabajador, job, tarea } = await escenario({ status: 'open', maxWorkers: 2 }, { status: 'in_progress' });
    expect((await marcar(trabajador, job, tarea, 'in_progress')).status).toBe(200);
  });

  it('un trabajo pausado DESPUÉS de empezar conserva las tareas habilitadas; uno pausado sin empezar, no', async () => {
    const empezado = await escenario({ status: 'paused' }, { status: 'in_progress' });
    expect((await lista(empezado.trabajador, empezado.job)).body.puedeMarcar).toBe(true);
    const sinEmpezar = await escenario({ status: 'paused' }, { status: 'pending' });
    expect((await lista(sinEmpezar.trabajador, sinEmpezar.job)).body.puedeMarcar).toBe(false);
  });

  it('un trabajo cancelado no se marca, ni siquiera si había empezado', async () => {
    const { trabajador, job, tarea } = await escenario({ status: 'cancelled' }, { status: 'in_progress' });
    const l = await lista(trabajador, job);
    expect(l.body.puedeMarcar).toBe(false);
    expect(l.body.motivoParaNoMarcar).toMatch(/cancelado/);
    expect((await marcar(trabajador, job, tarea, 'in_progress')).status).toBe(409);
  });
});
