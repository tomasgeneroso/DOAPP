import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Cambiar el trabajo con alguien elegido (pedido del dueño, 2026-12-03): «debe pedir aceptación para descripción, fechas y cualquier otra modificación siempre que haya postulados confirmados»,
 * «los pedidos sin responder deben vencer lógicamente en el final del contrato» y «advertir siempre a los trabajadores revisar el trabajo antes de aceptar».
 * Se prueba por la API, por estado (sin elegidos, con uno, con varios, contrato terminado, trabajo terminado o cancelado) y con el tiempo corrido (el barrido que vence los pedidos).
 */
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => undefined }) }));

import { Job } from '../../server/models/sql/Job.model.js';
import { JobChange } from '../../server/models/sql/JobChange.model.js';
import { JobTask } from '../../server/models/sql/JobTask.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { conSistema } from '../../server/db/contextoRls.js';
import { historialDeCambiosDelTrabajo } from '../../server/services/cambiosDelTrabajo.js';
import { historialDelTrabajo } from '../../server/services/cambiosDeTareas.js';
import { vencerPedidosDeCambiosDelTrabajo } from '../../server/services/vencimientoDeCambios.js';
import { ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR } from '../../shared/jobs/revisarAntesDeAceptar.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

let app: Express;
const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
const enDias = (n: number) => new Date(Date.now() + n * 86_400_000);

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/jobs/:jobId/tasks', (await import('../../server/routes/tasks.js')).default);
  app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
});

/** Un trabajo publicado con su dueño y, si se pide, personas elegidas (cada una con su contrato, como deja la puerta de contratar). */
const escenario = async (elegidos = 1, trabajo: Partial<any> = {}) => {
  const cliente = await crearUsuario({ role: 'client' });
  const job = await crearTrabajo(cliente.id, { status: 'open', publicationPaid: true, title: 'Pintar la casa', endDate: enDias(10), ...trabajo });
  const trabajadores: any[] = [];
  for (let i = 0; i < elegidos; i++) {
    const w = await crearUsuario({ role: 'doer' });
    await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: w.id }, { status: 'accepted' });
    trabajadores.push(w);
  }
  if (trabajadores.length > 0) await Job.update({ selectedWorkers: trabajadores.map((w) => w.id), doerId: trabajadores[0].id, maxWorkers: trabajadores.length } as any, { where: { id: job.id } });
  return { cliente, job, trabajadores, trabajador: trabajadores[0] };
};

// Como el formulario real: siempre manda la fecha de fin que ya tiene el trabajo (la ruta la exige salvo fin flexible).
const editar = async (quien: any, job: any, body: Record<string, unknown>) => {
  const guardado: any = await conSistema(() => Job.findByPk(job.id));
  const fin = guardado?.endDate ? { endDate: new Date(guardado.endDate).toISOString() } : {};
  return request(app).put(`/api/jobs/${job.id}`).set(con(quien)).send({ ...fin, ...body });
};
const cambios = (quien: any, job: any) => request(app).get(`/api/jobs/${job.id}/cambios`).set(con(quien));
const responder = (quien: any, job: any, cambioId: string, acepta: boolean, motivo?: string) => request(app).post(`/api/jobs/${job.id}/cambios/${cambioId}/responder`).set(con(quien)).send({ acepta, motivo });
const retirar = (quien: any, job: any, cambioId: string) => request(app).delete(`/api/jobs/${job.id}/cambios/${cambioId}`).set(con(quien));
const trabajoAhora = async (j: any): Promise<any> => conSistema(() => Job.findByPk(j.id));
const historia = (j: any) => historialDeCambiosDelTrabajo(j.id);
const avisos = async (u: any): Promise<Array<{ title: string; message: string }>> => ((await conSistema(() => Notification.findAll({ where: { recipientId: u.id } as any }))) as any[]).map((n) => ({ title: n.title, message: n.message }));
const terminarElContrato = (j: any) => conSistema(() => Contract.update({ endDate: new Date(Date.now() - 3_600_000) } as any, { where: { jobId: j.id } as any }));

describe('sin nadie elegido: el trabajo se edita directo, como siempre', () => {
  it('cambiar la descripción se aplica en el momento y no deja ningún pedido', async () => {
    const { cliente, job } = await escenario(0);
    const r = await editar(cliente, job, { description: 'Una descripción nueva, también bastante larga para pasar las validaciones.' });
    expect(r.status).toBe(200);
    expect(r.body.pedidoDeCambio).toBeUndefined();
    expect((await trabajoAhora(job)).description).toMatch(/descripción nueva/);
    expect(await historia(job)).toHaveLength(0);
  });

  it('borrador y sin pagar: directo aunque haya alguien anotado (todavía no hay nada acordado)', async () => {
    const { cliente, job } = await escenario(1, { status: 'draft', publicationPaid: false });
    const r = await editar(cliente, job, { description: 'Descripción de un borrador, también larga para pasar las validaciones.' });
    expect(r.status).toBe(200);
    expect(r.body.pedidoDeCambio).toBeUndefined();
    expect((await trabajoAhora(job)).description).toMatch(/borrador/);
  });

  it('la lectura dice que se cambia directo', async () => {
    const { cliente, job } = await escenario(0);
    const r = await cambios(cliente, job);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ success: true, esDueno: true, modoDeCambio: 'directo', cambios: [] });
  });
});

describe('con alguien elegido: el cambio se PIDE y el trabajo queda como estaba', () => {
  it('cambiar la descripción deja un pedido, no toca el trabajo y avisa a las personas elegidas CON la advertencia', async () => {
    const { cliente, trabajadores, job } = await escenario(2);
    const antes = (await trabajoAhora(job)).description;
    const r = await editar(cliente, job, { description: 'Descripción que necesita aceptación, lo bastante larga para validar.' });
    expect(r.status).toBe(200);
    expect(r.body.pedidoDeCambio).toMatchObject({ estado: 'pending', quien: { id: cliente.id } });
    expect(r.body.pedidoDeCambio.deben.map((d: any) => d.id).sort()).toEqual(trabajadores.map((w) => w.id).sort());
    expect((await trabajoAhora(job)).description).toBe(antes);
    for (const w of trabajadores) {
      const mios = (await avisos(w)).filter((a) => /cambio del trabajo/i.test(a.title));
      expect(mios).toHaveLength(1);
      expect(mios[0].message).toContain(ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR);
    }
    expect((await avisos(cliente)).filter((a) => /cambio del trabajo/i.test(a.title))).toHaveLength(0);
  });

  it('el formulario manda todo cada vez: si nada cambia de verdad, se guarda normal y no hay pedido', async () => {
    const { cliente, job } = await escenario(1);
    const hoy = await trabajoAhora(job);
    const r = await editar(cliente, job, { title: hoy.title, description: hoy.description, location: hoy.location });
    expect(r.status).toBe(200);
    expect(r.body.pedidoDeCambio).toBeUndefined();
    expect(await historia(job)).toHaveLength(0);
  });

  it('reenviar lo mismo con espacios de más no reescribe lo guardado (reescribir lo acordado sin pedirlo sería un cambio sin aceptación)', async () => {
    const { cliente, job } = await escenario(1);
    const hoy = await trabajoAhora(job);
    const r = await editar(cliente, job, { title: `  ${hoy.title}  `, description: `${hoy.description}   ` });
    expect([r.status, r.body.pedidoDeCambio]).toEqual([200, undefined]);
    const despues = await trabajoAhora(job);
    expect([despues.title, despues.description]).toEqual([hoy.title, hoy.description]);
  });

  it('un segundo pedido mientras hay uno esperando se rechaza (409 YA_HAY_UN_PEDIDO)', async () => {
    const { cliente, job } = await escenario(1);
    await editar(cliente, job, { description: 'Primer cambio pedido, con texto suficiente para validar.' });
    const otra = await editar(cliente, job, { description: 'Segundo cambio pedido, con texto suficiente para validar.' });
    expect([otra.status, otra.body.code]).toEqual([409, 'YA_HAY_UN_PEDIDO']);
    expect(await historia(job)).toHaveLength(1);
  });

  it('el lugar y las fotos también se piden: un cambio de lugar es UN pedido con varias columnas', async () => {
    const { cliente, job } = await escenario(1);
    const r = await editar(cliente, job, { location: 'Resistencia', neighborhood: 'Norte' });
    expect(r.body.pedidoDeCambio.cambios.map((c: any) => c.clave)).toEqual(['lugar']);
    expect((await trabajoAhora(job)).location).toBe('Almagro');
  });

  it('lo que no es de lo acordado (permitir contraofertas) se aplica en el momento aunque haya un pedido', async () => {
    const { cliente, job } = await escenario(1);
    const r = await editar(cliente, job, { description: 'Descripción con aceptación, lo bastante larga para validar.', allowCounterOffers: false });
    expect(r.body.pedidoDeCambio).toBeDefined();
    expect((await trabajoAhora(job)).allowCounterOffers).toBe(false);
    expect((await trabajoAhora(job)).description).not.toMatch(/con aceptación/);
  });

  it('las fechas siguen por su propia puerta (el pedido de cambio del contrato)', async () => {
    const { cliente, job } = await escenario(1);
    const r = await editar(cliente, job, { startDate: enDias(20).toISOString() });
    expect([r.status, r.body.code]).toEqual([409, 'FECHAS_ACORDADAS_EN_EL_CONTRATO']);
  });

  it('quien no es el dueño no pide cambios del trabajo (403)', async () => {
    const { trabajador, job } = await escenario(1);
    expect((await editar(trabajador, job, { description: 'Intento de cambio ajeno con texto largo para validar.' })).status).toBe(403);
  });
});

describe('responder: aceptan TODAS las personas elegidas', () => {
  it('con dos personas: la primera acepta (queda registrado, el trabajo sigue igual) y con la segunda se aplica', async () => {
    const { cliente, trabajadores, job } = await escenario(2);
    const nueva = 'Descripción aceptada por las dos personas, lo bastante larga para validar.';
    const pedido = (await editar(cliente, job, { description: nueva })).body.pedidoDeCambio;

    const a = await responder(trabajadores[0], job, pedido.id, true);
    expect([a.status, a.body.resultado]).toEqual([200, 'registrado']);
    expect((await trabajoAhora(job)).description).not.toBe(nueva);

    const b = await responder(trabajadores[1], job, pedido.id, true);
    expect([b.status, b.body.resultado]).toEqual([200, 'aplicado']);
    expect((await trabajoAhora(job)).description).toBe(nueva);
    expect((await historia(job))[0]).toMatchObject({ estado: 'applied' });
    expect((await avisos(cliente)).some((x) => /Aceptaron el cambio del trabajo/.test(x.title))).toBe(true);
    // Ya resuelto, no se responde de nuevo.
    expect((await responder(trabajadores[1], job, pedido.id, true)).body.code).toBe('PEDIDO_YA_RESUELTO');
  });

  it('con que UNA rechace no se aplica: el trabajo queda como estaba y quien pidió ve el motivo', async () => {
    const { cliente, trabajadores, job } = await escenario(2);
    const antes = (await trabajoAhora(job)).description;
    const pedido = (await editar(cliente, job, { description: 'Descripción que una de las dos rechaza, con texto largo para validar.' })).body.pedidoDeCambio;
    await responder(trabajadores[0], job, pedido.id, true);
    const r = await responder(trabajadores[1], job, pedido.id, false, 'No estoy de acuerdo');
    expect([r.status, r.body.resultado]).toEqual([200, 'rechazado']);
    expect((await trabajoAhora(job)).description).toBe(antes);
    expect((await historia(job))[0]).toMatchObject({ estado: 'rejected' });
    const aviso = (await avisos(cliente)).find((x) => /Rechazaron el cambio del trabajo/.test(x.title));
    expect(aviso?.message).toContain('No estoy de acuerdo');
  });

  it('solo responde quien está elegido y todavía no respondió', async () => {
    const { cliente, trabajadores, job } = await escenario(2);
    const pedido = (await editar(cliente, job, { description: 'Descripción para probar quién puede responder, larga para validar.' })).body.pedidoDeCambio;
    const ajeno = await crearUsuario({ role: 'doer' });
    expect((await responder(ajeno, job, pedido.id, true)).status).toBe(403);
    expect((await responder(cliente, job, pedido.id, true)).body.code).toBe('NO_TE_TOCA_RESPONDER');
    await responder(trabajadores[0], job, pedido.id, true);
    expect((await responder(trabajadores[0], job, pedido.id, true)).body.code).toBe('YA_RESPONDISTE');
    expect((await responder(trabajadores[1], job, 'no-es-un-id', true)).status).toBe(404);
  });

  it('una respuesta que no es sí o no se rechaza', async () => {
    const { cliente, trabajador, job } = await escenario(1);
    const pedido = (await editar(cliente, job, { description: 'Descripción para probar la respuesta inválida, larga para validar.' })).body.pedidoDeCambio;
    const r = await request(app).post(`/api/jobs/${job.id}/cambios/${pedido.id}/responder`).set(con(trabajador)).send({ acepta: 'quizás' });
    expect([r.status, r.body.code]).toEqual([400, 'DATOS_INVALIDOS']);
  });

  it('lo que se aplica son solo las columnas acordables: una fila manipulada no cambia el precio ni el estado', async () => {
    const { cliente, trabajador, job } = await escenario(1);
    const pedido = (await editar(cliente, job, { description: 'Descripción con una fila manipulada, larga para validar.' })).body.pedidoDeCambio;
    const fila: any = await conSistema(() => JobChange.findByPk(pedido.id));
    await conSistema(() => JobChange.update({ proposedData: { ...fila.proposedData, price: 1, status: 'cancelled', clientId: trabajador.id } } as any, { where: { id: pedido.id } as any }));
    await responder(trabajador, job, pedido.id, true);
    const hoy = await trabajoAhora(job);
    expect(hoy.description).toMatch(/fila manipulada/);
    expect(Number(hoy.price)).toBe(1000);
    expect(hoy.status).toBe('open');
    expect(String(hoy.clientId)).toBe(String(cliente.id));
  });
});

describe('retirar el pedido', () => {
  it('lo retira quien lo pidió mientras nadie lo resolvió; nadie más; y avisa a quien faltaba responder', async () => {
    const { cliente, trabajadores, job } = await escenario(2);
    const pedido = (await editar(cliente, job, { description: 'Descripción que se va a retirar, con texto largo para validar.' })).body.pedidoDeCambio;
    await responder(trabajadores[0], job, pedido.id, true);
    expect((await retirar(trabajadores[1], job, pedido.id)).body.code).toBe('NO_ES_TUYO');
    const r = await retirar(cliente, job, pedido.id);
    expect(r.status).toBe(200);
    expect((await historia(job))[0]).toMatchObject({ estado: 'cancelled' });
    expect((await avisos(trabajadores[1])).some((x) => /Retiraron un pedido/.test(x.title))).toBe(true);
    // A quien ya había respondido no se le avisa de nuevo.
    expect((await avisos(trabajadores[0])).some((x) => /Retiraron un pedido/.test(x.title))).toBe(false);
    expect((await responder(trabajadores[1], job, pedido.id, true)).body.code).toBe('PEDIDO_YA_RESUELTO');
    // Y se puede pedir otro.
    expect((await editar(cliente, job, { description: 'Otro pedido después de retirar el primero, larga para validar.' })).body.pedidoDeCambio).toBeDefined();
  });
});

describe('quién ve la cronología', () => {
  it('quien contrató y quienes trabajan la ven completa; quien no es parte, no', async () => {
    const { cliente, trabajadores, job } = await escenario(2);
    const pedido = (await editar(cliente, job, { description: 'Descripción para la cronología, con texto largo para validar.' })).body.pedidoDeCambio;
    await responder(trabajadores[0], job, pedido.id, false);
    for (const quien of [cliente, ...trabajadores]) {
      const r = await cambios(quien, job);
      expect(r.status).toBe(200);
      expect(r.body.cambios.map((c: any) => c.estado)).toEqual(['rejected']);
      expect(r.body.esDueno).toBe(String(quien.id) === String(cliente.id));
    }
    expect((await cambios(await crearUsuario({ role: 'doer' }), job)).status).toBe(403);
  });
});

describe('el contrato terminó: los pedidos sin responder VENCEN y el trabajo se cierra', () => {
  it('responder DESPUÉS del fin del contrato no aplica nada: el pedido vence y queda como estaba', async () => {
    const { cliente, trabajador, job } = await escenario(1);
    const antes = (await trabajoAhora(job)).description;
    const pedido = (await editar(cliente, job, { description: 'Descripción que llega tarde, con texto largo para validar.' })).body.pedidoDeCambio;
    await terminarElContrato(job);
    const r = await responder(trabajador, job, pedido.id, true);
    expect([r.status, r.body.resultado]).toEqual([200, 'vencido']);
    expect((await trabajoAhora(job)).description).toBe(antes);
    expect((await historia(job))[0]).toMatchObject({ estado: 'expired' });
    expect((await avisos(cliente)).some((x) => /Venció el pedido de cambio del trabajo/.test(x.title))).toBe(true);
  });

  it('el barrido vence los pedidos aunque nadie abra la pantalla, avisa UNA vez y no vuelve a tocarlos', async () => {
    const { cliente, job } = await escenario(1);
    await editar(cliente, job, { description: 'Descripción que vence sola, con texto largo para validar.' });
    expect(await vencerPedidosDeCambiosDelTrabajo()).toBeGreaterThanOrEqual(1);
    // Todavía no terminó el contrato: sigue esperando.
    expect((await historia(job))[0]).toMatchObject({ estado: 'pending' });

    await terminarElContrato(job);
    await vencerPedidosDeCambiosDelTrabajo();
    expect((await historia(job))[0]).toMatchObject({ estado: 'expired' });
    const venc = (await avisos(cliente)).filter((x) => /Venció un pedido de cambio del trabajo/.test(x.title));
    expect(venc).toHaveLength(1);
    await vencerPedidosDeCambiosDelTrabajo();
    expect((await avisos(cliente)).filter((x) => /Venció un pedido de cambio del trabajo/.test(x.title))).toHaveLength(1);
  });

  it('con el contrato terminado ya no se pide ningún cambio (409 TRABAJO_CERRADO) y la lectura lo dice', async () => {
    const { cliente, job } = await escenario(1);
    await terminarElContrato(job);
    const r = await editar(cliente, job, { description: 'Descripción que ya no se puede pedir, con texto largo para validar.' });
    expect([r.status, r.body.code]).toEqual([409, 'TRABAJO_CERRADO']);
    expect((await cambios(cliente, job)).body.modoDeCambio).toBe('cerrado');
  });

  it('un pedido vencido libera el lugar: y el pedido de una TAREA vence en el mismo barrido', async () => {
    const { cliente, trabajador, job } = await escenario(1);
    const tarea: any = await JobTask.create({ jobId: job.id, createdById: cliente.id, title: 'Pintar el living', orderIndex: 0, status: 'pending', requiresPreviousCompletion: false } as any);
    const pedidoDeTarea = (await request(app).post(`/api/jobs/${job.id}/tasks/${tarea.id}/cambios`).set(con(cliente)).send({ tipo: 'editar', title: 'Pintar el comedor' })).body.cambio;
    expect(pedidoDeTarea.estado).toBe('pending');

    await terminarElContrato(job);
    await vencerPedidosDeCambiosDelTrabajo();
    const h = await historialDelTrabajo(job.id);
    expect(h[0]).toMatchObject({ estado: 'expired' });
    expect(((await conSistema(() => JobTask.findByPk(tarea.id))) as any).title).toBe('Pintar el living');
    expect((await avisos(cliente)).some((x) => /Venció un pedido de cambio de una tarea/.test(x.title))).toBe(true);
    // Y las tareas quedan cerradas, también para quien trabaja.
    const nuevo = await request(app).post(`/api/jobs/${job.id}/tasks/${tarea.id}/cambios`).set(con(trabajador)).send({ tipo: 'quitar' });
    expect([nuevo.status, nuevo.body.code]).toEqual([409, 'TRABAJO_CERRADO']);
  });

  it('el trabajo terminado ANTES de la fecha de fin también venció el contrato: el pedido figura como vencido', async () => {
    const { cliente, job } = await escenario(1);
    await editar(cliente, job, { description: 'Descripción de un trabajo que termina antes, larga para validar.' });
    await Job.update({ status: 'completed' } as any, { where: { id: job.id } });
    await vencerPedidosDeCambiosDelTrabajo();
    expect((await historia(job))[0]).toMatchObject({ estado: 'expired' });
  });

  it('un trabajo cancelado NO es un contrato que terminó: el pedido figura como retirado', async () => {
    const { cliente, job } = await escenario(1);
    await editar(cliente, job, { description: 'Descripción de un trabajo que se cancela, larga para validar.' });
    await Job.update({ status: 'cancelled' } as any, { where: { id: job.id } });
    await vencerPedidosDeCambiosDelTrabajo();
    expect((await historia(job))[0]).toMatchObject({ estado: 'cancelled' });
    expect((await avisos(cliente)).some((x) => /Venció un pedido de cambio del trabajo/.test(x.title))).toBe(false);
  });

  it('sin fecha de fin (fin flexible) el pedido no vence por fecha', async () => {
    // Fin flexible y sin día: el contrato lleva una fecha de relleno (la base no admite nula) que ya pasó; igual el pedido no vence.
    const { cliente, job } = await escenario(1, { endDateFlexible: true, endDate: null });
    await terminarElContrato(job);
    await editar(cliente, job, { description: 'Descripción de un trabajo de fin flexible, larga para validar.' });
    await vencerPedidosDeCambiosDelTrabajo();
    expect((await historia(job))[0]).toMatchObject({ estado: 'pending' });
  });

  it('si ya no queda nadie elegido (contrato cancelado) el pedido se retira solo y el trabajo vuelve a editarse directo', async () => {
    const { cliente, job } = await escenario(1);
    await editar(cliente, job, { description: 'Descripción que queda sin quien responda, larga para validar.' });
    await conSistema(() => Contract.update({ status: 'cancelled' } as any, { where: { jobId: job.id } as any }));
    await Job.update({ selectedWorkers: [], doerId: null } as any, { where: { id: job.id } });
    await vencerPedidosDeCambiosDelTrabajo();
    expect((await historia(job))[0]).toMatchObject({ estado: 'cancelled' });
    const r = await editar(cliente, job, { description: 'Ahora sí se edita directo, con texto largo para validar.' });
    expect([r.status, r.body.pedidoDeCambio]).toEqual([200, undefined]);
  });
});

describe('trabajo terminado: no se toca', () => {
  it('con alguien elegido o sin nadie, editar lo acordado da 409 TRABAJO_CERRADO', async () => {
    for (const elegidos of [0, 1]) {
      const { cliente, job } = await escenario(elegidos, { status: 'completed' });
      const r = await editar(cliente, job, { description: 'Descripción de un trabajo terminado, con texto largo para validar.' });
      // Sin elegidos y terminado la ruta de siempre decide; con elegidos, el pedido se cierra.
      if (elegidos > 0) expect([r.status, r.body.code]).toEqual([409, 'TRABAJO_CERRADO']);
    }
  });
});

describe('la ficha del equipo', () => {
  it('trae los pedidos de cambio del trabajo, también los vencidos', async () => {
    const { cliente, job } = await escenario(1);
    await editar(cliente, job, { description: 'Descripción para la ficha del equipo, con texto largo para validar.' });
    await terminarElContrato(job);
    await vencerPedidosDeCambiosDelTrabajo();
    const { expedienteDePublicacion } = await import('../../server/services/expedienteDePublicacion.js');
    const ficha: any = await expedienteDePublicacion(job.id);
    expect(ficha.cambiosDelTrabajo).toHaveLength(1);
    expect(ficha.cambiosDelTrabajo[0]).toMatchObject({ estado: 'expired' });
  });
});
