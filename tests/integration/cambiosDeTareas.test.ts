import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Cambiar o quitar una tarea (pedido del dueño, 2026-12-03): con al menos una persona elegida el cambio se PIDE y lo acepta la otra parte (quien contrató pide a todas las elegidas;
 * quien trabaja pide a quien contrató); sin nadie elegido se hace directo. Todo queda en una cronología que ven las dos partes y el equipo.
 */
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => undefined }) }));

import { JobTask } from '../../server/models/sql/JobTask.model.js';
import { JobTaskChange } from '../../server/models/sql/JobTaskChange.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { conSistema } from '../../server/db/contextoRls.js';
import { historialDelTrabajo } from '../../server/services/cambiosDeTareas.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

let app: Express;
const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/jobs/:jobId/tasks', (await import('../../server/routes/tasks.js')).default);
});

const base = (job: any) => `/api/jobs/${job.id}/tasks`;
const tarea = (job: any, cliente: any, title: string, orderIndex: number) =>
  JobTask.create({ jobId: job.id, createdById: cliente.id, title, orderIndex, status: 'pending', requiresPreviousCompletion: false } as any) as Promise<any>;
const lista = (quien: any, job: any) => request(app).get(base(job)).set(con(quien));
const pedir = (quien: any, job: any, t: any, body: Record<string, unknown>) => request(app).post(`${base(job)}/${t.id}/cambios`).set(con(quien)).send(body);
const responder = (quien: any, job: any, cambioId: string, acepta: boolean, motivo?: string) => request(app).post(`${base(job)}/cambios/${cambioId}/responder`).set(con(quien)).send({ acepta, motivo });
const tareaHoy = async (t: any) => (await conSistema(() => JobTask.findByPk(t.id))) as any;
const historia = (job: any) => historialDelTrabajo(job.id);

/** Un trabajo con su dueño y, si se pide, personas elegidas (cada una con su contrato). */
const escenario = async (elegidos = 1, trabajo: Partial<any> = {}) => {
  const cliente = await crearUsuario({ role: 'client' });
  const job = await crearTrabajo(cliente.id, { status: 'open', title: 'Pintar la casa', ...trabajo });
  const trabajadores: any[] = [];
  for (let i = 0; i < elegidos; i++) {
    const w = await crearUsuario({ role: 'doer' });
    await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: w.id }, { status: 'accepted' });
    trabajadores.push(w);
  }
  // Como deja la puerta de contratar: el trabajo anota a los elegidos junto con sus contratos.
  if (trabajadores.length > 0) await Job.update({ selectedWorkers: trabajadores.map((w) => w.id), doerId: trabajadores[0].id, maxWorkers: trabajadores.length } as any, { where: { id: job.id } });
  const t1 = await tarea(job, cliente, 'Pintar el living', 0);
  const t2 = await tarea(job, cliente, 'Pintar el pasillo', 1);
  const t3 = await tarea(job, cliente, 'Pintar el techo', 2);
  return { cliente, job, trabajadores, trabajador: trabajadores[0], t1, t2, t3 };
};

describe('sin nadie elegido: se cambia y se quita directo, y queda anotado', () => {
  it('editar: se aplica y la cronología dice cómo era y cómo quedó', async () => {
    const { cliente, job, t1 } = await escenario(0);
    const r = await request(app).put(`${base(job)}/${t1.id}`).set(con(cliente)).send({ title: 'Pintar el living y el comedor' });
    expect(r.status).toBe(200);
    expect((await tareaHoy(t1)).title).toBe('Pintar el living y el comedor');
    const h = await historia(job);
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ tipo: 'edit', estado: 'direct', quien: { id: cliente.id, rol: 'client' }, antes: { title: 'Pintar el living' }, despues: { title: 'Pintar el living y el comedor' }, deben: [] });
  });

  it('quitar: la tarea desaparece, las demás se reordenan y la cronología guarda cuál era', async () => {
    const { cliente, job, t1, t2, t3 } = await escenario(0);
    const r = await request(app).delete(`${base(job)}/${t1.id}`).set(con(cliente));
    expect(r.status).toBe(200);
    expect(await tareaHoy(t1)).toBeNull();
    expect([(await tareaHoy(t2)).orderIndex, (await tareaHoy(t3)).orderIndex]).toEqual([0, 1]);
    const h = await historia(job);
    expect(h[0]).toMatchObject({ tipo: 'delete', estado: 'direct', antes: { title: 'Pintar el living' } });
  });

  it('cambiar solo el estado de una tarea no es un cambio: no deja nada en la cronología', async () => {
    const { cliente, job, t1 } = await escenario(0);
    await request(app).put(`${base(job)}/${t1.id}`).set(con(cliente)).send({ status: 'in_progress' });
    expect(await historia(job)).toHaveLength(0);
  });

  it('pedir un cambio no hace falta: se contesta 409 NO_HACE_FALTA_PEDIRLO', async () => {
    const { cliente, job, t1 } = await escenario(0);
    const r = await pedir(cliente, job, t1, { tipo: 'editar', title: 'Otro' });
    expect([r.status, r.body.code]).toEqual([409, 'NO_HACE_FALTA_PEDIRLO']);
  });

  it('la lista dice que se cambia directo', async () => {
    const { cliente, job } = await escenario(0);
    expect((await lista(cliente, job)).body.modoDeCambio).toBe('directo');
  });
});

describe('con alguien elegido: el cambio se pide y lo acepta la otra parte', () => {
  it('quien contrató NO puede editar ni borrar directo (409) y quien trabaja cambia el estado desde que el trabajo empieza (antes, 409: hallazgo 24)', async () => {
    const { cliente, trabajador, job, t1 } = await escenario();
    const editar = await request(app).put(`${base(job)}/${t1.id}`).set(con(cliente)).send({ title: 'Otro título' });
    expect([editar.status, editar.body.code]).toEqual([409, 'CAMBIO_CON_ACEPTACION']);
    const borrar = await request(app).delete(`${base(job)}/${t1.id}`).set(con(cliente));
    expect([borrar.status, borrar.body.code]).toEqual([409, 'CAMBIO_CON_ACEPTACION']);
    expect((await tareaHoy(t1)).title).toBe('Pintar el living');
    // Con el trabajo todavía sin empezar el estado de una tarea no se toca (pedido del dueño, 2026-12-10)…
    const antes = await request(app).put(`${base(job)}/${t1.id}`).set(con(trabajador)).send({ status: 'in_progress' });
    expect([antes.status, antes.body.code]).toEqual([409, 'TAREAS_SIN_EMPEZAR']);
    // …y desde que empieza, quien trabaja lo cambia como siempre.
    await Job.update({ status: 'in_progress' } as any, { where: { id: job.id } });
    await conSistema(() => Contract.update({ status: 'in_progress' } as any, { where: { jobId: job.id } }));
    const estado = await request(app).put(`${base(job)}/${t1.id}`).set(con(trabajador)).send({ status: 'in_progress' });
    expect(estado.status).toBe(200);
  });

  it('pedir una edición: queda pendiente, la tarea no cambia y a quien le toca le llega el aviso', async () => {
    const { cliente, trabajador, job, t1 } = await escenario();
    const r = await pedir(cliente, job, t1, { tipo: 'editar', title: 'Pintar el living dos manos', motivo: 'Pidieron dos manos' });
    expect(r.status).toBe(201);
    expect(r.body.cambio).toMatchObject({ tipo: 'edit', estado: 'pending', quien: { id: cliente.id, rol: 'client' }, deben: [{ id: trabajador.id }], despues: { title: 'Pintar el living dos manos' }, motivo: 'Pidieron dos manos' });
    expect((await tareaHoy(t1)).title).toBe('Pintar el living');
    const avisos: any[] = await conSistema(() => Notification.findAll({ where: { recipientId: trabajador.id, title: 'Te piden un cambio en una tarea' } as any }));
    expect(avisos).toHaveLength(1);
    expect(r.body.modoDeCambio).toBe('con_aceptacion');
  });

  it('quien trabaja acepta: se aplica en ese momento y la cronología dice quién aceptó', async () => {
    const { cliente, trabajador, job, t1 } = await escenario();
    const pedido = (await pedir(cliente, job, t1, { tipo: 'editar', title: 'Pintar el living dos manos' })).body.cambio;
    const r = await responder(trabajador, job, pedido.id, true);
    expect([r.status, r.body.resultado]).toEqual([200, 'aplicado']);
    expect((await tareaHoy(t1)).title).toBe('Pintar el living dos manos');
    const h = await historia(job);
    expect(h[0]).toMatchObject({ estado: 'applied', antes: { title: 'Pintar el living' }, respuestas: [{ id: trabajador.id, acepta: true }] });
    expect(h[0].resueltoEl).not.toBeNull();
    // Quien pidió se entera.
    const avisos: any[] = await conSistema(() => Notification.findAll({ where: { recipientId: cliente.id } as any }));
    expect(avisos.some((a) => /Aceptaron el cambio/.test(a.title))).toBe(true);
  });

  it('quien trabaja rechaza: la tarea queda como estaba y se sabe quién y por qué', async () => {
    const { cliente, trabajador, job, t1 } = await escenario();
    const pedido = (await pedir(cliente, job, t1, { tipo: 'editar', title: 'Algo distinto' })).body.cambio;
    const r = await responder(trabajador, job, pedido.id, false, 'Eso no estaba acordado');
    expect([r.status, r.body.resultado]).toEqual([200, 'rechazado']);
    expect((await tareaHoy(t1)).title).toBe('Pintar el living');
    const h = await historia(job);
    expect(h[0]).toMatchObject({ estado: 'rejected', respuestas: [{ id: trabajador.id, acepta: false, motivo: 'Eso no estaba acordado' }] });
    // Después de un rechazo se puede volver a pedir (ya no hay un pedido pendiente).
    expect((await pedir(cliente, job, t1, { tipo: 'editar', title: 'Otra propuesta' })).status).toBe(201);
  });

  it('quitar una tarea aceptada: desaparece, las demás se reordenan y la cronología guarda cuál era', async () => {
    const { cliente, trabajador, job, t1, t2, t3 } = await escenario();
    const pedido = (await pedir(cliente, job, t1, { tipo: 'quitar' })).body.cambio;
    expect(pedido).toMatchObject({ tipo: 'delete', despues: null });
    expect(await tareaHoy(t1)).not.toBeNull();
    expect((await responder(trabajador, job, pedido.id, true)).body.resultado).toBe('aplicado');
    expect(await tareaHoy(t1)).toBeNull();
    expect([(await tareaHoy(t2)).orderIndex, (await tareaHoy(t3)).orderIndex]).toEqual([0, 1]);
    expect((await historia(job))[0]).toMatchObject({ tipo: 'delete', estado: 'applied', antes: { title: 'Pintar el living' } });
  });

  it('VICEVERSA: quien trabaja pide y quien contrató acepta', async () => {
    const { cliente, trabajador, job, t2 } = await escenario();
    const r = await pedir(trabajador, job, t2, { tipo: 'editar', description: 'Con pintura lavable' });
    expect(r.status).toBe(201);
    expect(r.body.cambio).toMatchObject({ quien: { id: trabajador.id, rol: 'worker' }, deben: [{ id: cliente.id }] });
    // Quien lo pidió no se responde a sí mismo.
    const propio = await responder(trabajador, job, r.body.cambio.id, true);
    expect([propio.status, propio.body.code]).toEqual([403, 'NO_TE_TOCA_RESPONDER']);
    expect((await responder(cliente, job, r.body.cambio.id, true)).body.resultado).toBe('aplicado');
    expect((await tareaHoy(t2)).description).toBe('Con pintura lavable');
  });

  it('con varias personas elegidas, quien contrató pide a TODAS: hasta que aceptan todas no se aplica', async () => {
    const { cliente, trabajadores, job, t1 } = await escenario(2);
    const pedido = (await pedir(cliente, job, t1, { tipo: 'editar', title: 'Pintar el living bien' })).body.cambio;
    expect(pedido.deben.map((d: any) => d.id).sort()).toEqual(trabajadores.map((w) => w.id).sort());
    const primera = await responder(trabajadores[0], job, pedido.id, true);
    expect([primera.body.resultado, (await tareaHoy(t1)).title]).toEqual(['registrado', 'Pintar el living']);
    // La misma persona no responde dos veces.
    expect((await responder(trabajadores[0], job, pedido.id, true)).body.code).toBe('YA_RESPONDISTE');
    const segunda = await responder(trabajadores[1], job, pedido.id, true);
    expect([segunda.body.resultado, (await tareaHoy(t1)).title]).toEqual(['aplicado', 'Pintar el living bien']);
  });

  it('con varias personas, que UNA rechace alcanza para que no se aplique', async () => {
    const { cliente, trabajadores, job, t1 } = await escenario(2);
    const pedido = (await pedir(cliente, job, t1, { tipo: 'quitar' })).body.cambio;
    await responder(trabajadores[0], job, pedido.id, true);
    const r = await responder(trabajadores[1], job, pedido.id, false);
    expect(r.body.resultado).toBe('rechazado');
    expect(await tareaHoy(t1)).not.toBeNull();
    // Y la que ya había aceptado no puede cambiar su respuesta después.
    expect((await responder(trabajadores[0], job, pedido.id, false)).body.code).toBe('PEDIDO_YA_RESUELTO');
  });

  it('un solo pedido pendiente por tarea', async () => {
    const { cliente, job, t1 } = await escenario();
    expect((await pedir(cliente, job, t1, { tipo: 'editar', title: 'Uno' })).status).toBe(201);
    const otra = await pedir(cliente, job, t1, { tipo: 'quitar' });
    expect([otra.status, otra.body.code]).toEqual([409, 'YA_HAY_UN_PEDIDO']);
  });

  it('quien hizo el pedido lo puede retirar mientras nadie lo resolvió; nadie más', async () => {
    const { cliente, trabajador, job, t1 } = await escenario();
    const pedido = (await pedir(cliente, job, t1, { tipo: 'editar', title: 'Cambio' })).body.cambio;
    const ajeno = await request(app).delete(`${base(job)}/cambios/${pedido.id}`).set(con(trabajador));
    expect([ajeno.status, ajeno.body.code]).toEqual([403, 'NO_ES_TUYO']);
    const r = await request(app).delete(`${base(job)}/cambios/${pedido.id}`).set(con(cliente));
    expect(r.status).toBe(200);
    expect((await historia(job))[0].estado).toBe('cancelled');
    // Y ya no se puede responder.
    expect((await responder(trabajador, job, pedido.id, true)).body.code).toBe('PEDIDO_YA_RESUELTO');
  });

  it('quien no es parte del trabajo no pide, no responde ni ve la cronología', async () => {
    const { cliente, job, t1 } = await escenario();
    const ajeno = await crearUsuario({ role: 'doer' });
    expect((await pedir(ajeno, job, t1, { tipo: 'quitar' })).status).toBe(403);
    const pedido = (await pedir(cliente, job, t1, { tipo: 'quitar' })).body.cambio;
    expect((await responder(ajeno, job, pedido.id, true)).status).toBe(403);
    expect((await lista(ajeno, job)).status).toBe(403);
  });

  it('datos inválidos: sin cambios reales, título vacío o un tipo que no existe', async () => {
    const { cliente, job, t1 } = await escenario();
    expect((await pedir(cliente, job, t1, { tipo: 'editar', title: '  Pintar el living ' })).body.code).toBe('SIN_CAMBIOS');
    expect((await pedir(cliente, job, t1, { tipo: 'editar', title: '   ' })).body.code).toBe('DATOS_INVALIDOS');
    expect((await pedir(cliente, job, t1, { tipo: 'borrar' })).status).toBe(400);
  });

  it('si el trabajo se cancela mientras hay un pedido, responder lo retira y la tarea queda como estaba', async () => {
    const { cliente, trabajador, job, t1 } = await escenario();
    const pedido = (await pedir(cliente, job, t1, { tipo: 'quitar' })).body.cambio;
    await Job.update({ status: 'cancelled' } as any, { where: { id: job.id } });
    const r = await responder(trabajador, job, pedido.id, true);
    expect([r.status, r.body.resultado]).toEqual([200, 'cancelado']);
    expect(await tareaHoy(t1)).not.toBeNull();
    expect((await historia(job))[0].estado).toBe('cancelled');
  });

  it('si ya no queda nadie elegido (contrato cancelado), el pedido se retira solo, no queda colgado y la tarea vuelve a cambiarse directo', async () => {
    const { cliente, trabajador, job, t1 } = await escenario();
    const pedido = (await pedir(cliente, job, t1, { tipo: 'editar', title: 'Cambio tarde' })).body.cambio;
    // Como queda al cancelarse el contrato: sin contrato vigente y sin nadie anotado como elegido en el trabajo.
    await conSistema(() => Contract.update({ status: 'cancelled' } as any, { where: { jobId: job.id } as any }));
    await Job.update({ selectedWorkers: [], doerId: null } as any, { where: { id: job.id } });
    // Quien ya no está elegido no responde (403) y el pedido se retira solo al mirar la lista.
    expect((await responder(trabajador, job, pedido.id, true)).status).toBe(403);
    const vista = await lista(cliente, job);
    expect(vista.body.modoDeCambio).toBe('directo');
    expect(vista.body.cambios[0]).toMatchObject({ id: pedido.id, estado: 'cancelled' });
    expect((await tareaHoy(t1)).title).toBe('Pintar el living');
    // Sin nadie elegido se vuelve a cambiar directo.
    expect((await request(app).put(`${base(job)}/${t1.id}`).set(con(cliente)).send({ title: 'Cambio directo' })).status).toBe(200);
  });

  it('un pedido viejo no traba uno nuevo cuando vuelve a haber alguien elegido', async () => {
    const { cliente, job, t1 } = await escenario();
    const viejo = (await pedir(cliente, job, t1, { tipo: 'quitar' })).body.cambio;
    await conSistema(() => Contract.update({ status: 'cancelled' } as any, { where: { jobId: job.id } as any }));
    await Job.update({ selectedWorkers: [], doerId: null } as any, { where: { id: job.id } });
    // Se elige a otra persona.
    const otra = await crearUsuario({ role: 'doer' });
    await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: otra.id }, { status: 'accepted' });
    await Job.update({ selectedWorkers: [otra.id], doerId: otra.id } as any, { where: { id: job.id } });
    const nuevo = await pedir(cliente, job, t1, { tipo: 'editar', title: 'Pedido nuevo' });
    expect(nuevo.status).toBe(201);
    const h = await historia(job);
    expect(h.find((c) => c.id === viejo.id)?.estado).toBe('cancelled');
  });
});

describe('trabajo cancelado o terminado: las tareas no se tocan', () => {
  it.each(['completed', 'cancelled'])('trabajo «%s»: editar, borrar y pedir dan 409 TRABAJO_CERRADO', async (status) => {
    const { cliente, job, t1 } = await escenario(0, { status });
    const editar = await request(app).put(`${base(job)}/${t1.id}`).set(con(cliente)).send({ title: 'Nuevo' });
    expect([editar.status, editar.body.code]).toEqual([409, 'TRABAJO_CERRADO']);
    expect((await request(app).delete(`${base(job)}/${t1.id}`).set(con(cliente))).body.code).toBe('TRABAJO_CERRADO');
    expect((await tareaHoy(t1)).title).toBe('Pintar el living');
    expect((await lista(cliente, job)).body).toMatchObject({ modoDeCambio: 'cerrado' });
  });
});

describe('la cronología y la lista', () => {
  it('la lista trae el historial completo, en orden, a quien contrató y a quien trabaja', async () => {
    const { cliente, trabajador, job, t1, t2 } = await escenario();
    const a = (await pedir(cliente, job, t1, { tipo: 'editar', title: 'Uno' })).body.cambio;
    await responder(trabajador, job, a.id, true);
    const b = (await pedir(trabajador, job, t2, { tipo: 'quitar' })).body.cambio;
    await responder(cliente, job, b.id, false, 'La necesito');
    for (const quien of [cliente, trabajador]) {
      const r = await lista(quien, job);
      expect(r.body.cambios.map((c: any) => [c.tipo, c.estado, c.quien.rol])).toEqual([['edit', 'applied', 'client'], ['delete', 'rejected', 'worker']]);
    }
  });

  it('nada se escribe sin rastro: cada cambio tiene su fila, también los directos', async () => {
    const { cliente, job, t1 } = await escenario(0);
    await request(app).put(`${base(job)}/${t1.id}`).set(con(cliente)).send({ description: 'Con rodillo' });
    expect(await conSistema(() => JobTaskChange.count({ where: { jobId: job.id } as any }))).toBe(1);
  });

  it('la ficha del equipo incluye los cambios y los suma a su cronología', async () => {
    const { cliente, trabajador, job, t1 } = await escenario();
    const pedido = (await pedir(cliente, job, t1, { tipo: 'quitar' })).body.cambio;
    await responder(trabajador, job, pedido.id, true);
    const { expedienteDePublicacion } = await import('../../server/services/expedienteDePublicacion.js');
    const ficha: any = await expedienteDePublicacion(job.id);
    expect(ficha.cambiosDeTareas).toHaveLength(1);
    expect(ficha.linea.some((e: any) => e.tipo === 'tareas' && /pidió quitar la tarea «Pintar el living»/.test(e.titulo))).toBe(true);
  });
});
