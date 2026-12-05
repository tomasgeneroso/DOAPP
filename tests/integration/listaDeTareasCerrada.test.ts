import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * «Lo que no estaba en la lista de tareas antes del contrato, no se puede añadir después» (pedido del dueño, 2026-12-02).
 * La lista es lo que se acordó con quien trabaja y sobre eso se reclama: si pudiera crecer, se podría sumar una tarea y reclamarla como incompleta.
 * Misma regla para los requisitos de finalización, que en un reclamo pesan todavía más.
 */
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => undefined }) }));

import { JobTask } from '../../server/models/sql/JobTask.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { conSistema } from '../../server/db/contextoRls.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

let app: Express;
const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/jobs/:jobId/tasks', (await import('../../server/routes/tasks.js')).default);
  app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
});

const agregar = (quien: any, trabajo: any, title = 'Pintar el pasillo') => request(app).post(`/api/jobs/${trabajo.id}/tasks`).set(con(quien)).send({ title });
const lista = (quien: any, trabajo: any) => request(app).get(`/api/jobs/${trabajo.id}/tasks`).set(con(quien));
const cuantas = async (trabajo: any) => (await conSistema(() => JobTask.count({ where: { jobId: trabajo.id } }))) as number;

/** Un trabajo del cliente, con o sin contrato. */
const escenario = async (trabajo: Partial<any> = {}, contrato?: Partial<any> | null) => {
  const cliente = await crearUsuario({ role: 'client' });
  const trabajador = await crearUsuario({ role: 'doer' });
  const job = await crearTrabajo(cliente.id, { status: 'open', ...trabajo });
  const c = contrato === null || contrato === undefined ? null : await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, contrato);
  return { cliente, trabajador, job, contrato: c };
};

describe('agregar tareas a la lista de un trabajo', () => {
  it('antes del contrato se puede, y la pantalla recibe que se puede', async () => {
    const { cliente, job } = await escenario();
    const r = await agregar(cliente, job);
    expect(r.status).toBe(201);
    const l = await lista(cliente, job);
    expect([l.body.puedeAgregar, l.body.motivoParaNoAgregar]).toEqual([true, null]);
    expect(await cuantas(job)).toBe(1);
  });

  it('con un contrato vigente NO se puede: dice por qué y no se crea nada', async () => {
    const { cliente, job } = await escenario({}, { status: 'accepted' });
    const r = await agregar(cliente, job);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('LISTA_DE_TAREAS_CERRADA');
    expect(r.body.message).toMatch(/ya no admite tareas nuevas/);
    expect(await cuantas(job)).toBe(0);
    const l = await lista(cliente, job);
    expect(l.body.puedeAgregar).toBe(false);
    expect(l.body.motivoParaNoAgregar).toMatch(/lo que no estaba antes del contrato no se puede agregar después/);
  });

  it('lo que se agregó ANTES del contrato sigue ahí y quien trabaja puede cambiar su estado', async () => {
    const { cliente, trabajador, job } = await escenario();
    const hecha: any = await JobTask.create({ jobId: job.id, createdById: cliente.id, title: 'Pintar el living', orderIndex: 0, status: 'pending', requiresPreviousCompletion: false } as any);
    await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, { status: 'in_progress' });
    const r = await request(app).put(`/api/jobs/${job.id}/tasks/${hecha.id}`).set(con(trabajador)).send({ status: 'in_progress' });
    expect(r.status).toBe(200);
    expect((await lista(trabajador, job)).body.tasks.map((t: any) => t.title)).toEqual(['Pintar el living']);
  });

  it('si el contrato se canceló y el trabajo quedó sin nadie, la lista se puede ampliar de nuevo (no hay nada acordado)', async () => {
    const { cliente, job } = await escenario({}, { status: 'cancelled' });
    expect((await agregar(cliente, job)).status).toBe(201);
  });

  it('un contrato rechazado tampoco cierra la lista', async () => {
    const { cliente, job } = await escenario({}, { status: 'rejected' });
    expect((await agregar(cliente, job)).status).toBe(201);
  });

  it('un trabajo terminado o cancelado no recibe tareas', async () => {
    for (const status of ['completed', 'cancelled']) {
      const { cliente, job } = await escenario({ status });
      const r = await agregar(cliente, job);
      expect([status, r.status, r.body.code]).toEqual([status, 409, 'LISTA_DE_TAREAS_CERRADA']);
    }
  });

  it('quien no es el dueño sigue sin poder crear tareas (403, no 409)', async () => {
    const { trabajador, job } = await escenario({}, { status: 'accepted' });
    expect((await agregar(trabajador, job)).status).toBe(403);
  });
});

describe('requisitos de finalización de un trabajo ya contratado', () => {
  // La edición pide una fecha de fin o «todavía no lo sé»: se manda lo segundo para que lo único que pueda frenar el pedido sea lo que se prueba.
  const editar = (quien: any, trabajo: any, completionRequirements: unknown) => request(app).put(`/api/jobs/${trabajo.id}`).set(con(quien)).send({ completionRequirements, endDateFlexible: true });
  const guardados = async (trabajo: any) => ((await conSistema(() => Job.findByPk(trabajo.id))) as any).completionRequirements;

  it('con contrato no se puede sumar ni reescribir un requisito', async () => {
    const { cliente, job } = await escenario({ completionRequirements: ['Sin telarañas', 'Pisos limpios'] }, { status: 'in_progress' });
    for (const intento of [['Sin telarañas', 'Pisos limpios', 'Ventanas relucientes'], ['Sin telarañas', 'Pisos impecables']]) {
      const r = await editar(cliente, job, intento);
      expect([r.status, r.body.code]).toEqual([409, 'REQUISITOS_CERRADOS']);
    }
    expect(await guardados(job)).toEqual(['Sin telarañas', 'Pisos limpios']);
  });

  it('con contrato quitar uno se PIDE (lo aceptan las personas elegidas) y repetir los mismos (aunque cambien mayúsculas o espacios) no es ningún cambio', async () => {
    const { cliente, job } = await escenario({ completionRequirements: ['Sin telarañas', 'Pisos limpios'] }, { status: 'in_progress' });
    const igual = await editar(cliente, job, ['  sin   TELARAÑAS ', 'Pisos limpios']);
    expect([igual.status, igual.body.success, igual.body.pedidoDeCambio]).toEqual([200, true, undefined]);
    // Quitar uno ya no es «se deja»: con alguien elegido se pide y el trabajo queda como estaba hasta que acepten (pedido del dueño, 2026-12-03).
    const menos = await editar(cliente, job, ['Pisos limpios']);
    expect([menos.status, menos.body.success, menos.body.code]).toEqual([200, true, undefined]);
    expect(menos.body.pedidoDeCambio).toMatchObject({ estado: 'pending', cambios: [{ clave: 'completionRequirements' }] });
    expect(await guardados(job)).toEqual(['Sin telarañas', 'Pisos limpios']);
  });

  it('también cuando llegan como texto JSON de un formulario', async () => {
    const { cliente, job } = await escenario({ completionRequirements: ['Sin telarañas'] }, { status: 'in_progress' });
    const r = await editar(cliente, job, JSON.stringify(['Sin telarañas', 'Nuevo requisito']));
    expect([r.status, r.body.code]).toEqual([409, 'REQUISITOS_CERRADOS']);
  });

  it('sin contrato se pueden sumar todos los que se quiera', async () => {
    const { cliente, job } = await escenario({ completionRequirements: ['Sin telarañas'] });
    const r = await editar(cliente, job, ['Sin telarañas', 'Ventanas relucientes']);
    expect([r.status, r.body.success]).toEqual([200, true]);
    expect(await guardados(job)).toEqual(['Sin telarañas', 'Ventanas relucientes']);
  });
});
