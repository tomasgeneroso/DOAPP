import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * El error del 27/11 (trabajo c713daeb): quedó «en curso», con un trabajador elegido y SIN contrato. Nunca terminaba solo, no se podía
 * pagar, la selección automática no elegía a nadie (creía el lugar ocupado) y la pantalla decía «En progreso» y «Trabajo finalizado» a la
 * vez.
 *
 * La regla que se prueba después de CADA paso es la misma que usa la app para avisar (shared/jobs/coherenciaDeEstados.ts): lo que dicen el
 * trabajo, sus contratos y sus postulaciones coincide.
 */

jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada, getIO: () => nada };
});
jest.mock('../../server/services/email.js', () => ({
  __esModule: true,
  default: new Proxy({}, { get: () => async () => true }),
}));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Proposal } from '../../server/models/sql/Proposal.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Conversation } from '../../server/models/sql/Conversation.model.js';
import { ChatMessage } from '../../server/models/sql/ChatMessage.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';
import { autoSeleccionar } from '../../server/jobs/autoSelectWorker.js';
import { iniciarContratosQueLlegaronASuHora, cerrarContratosQueTerminaron } from '../../server/services/cicloDelContrato.js';
import { buscarIncoherencias, sincronizarEstadosDeTrabajos } from '../../server/services/coherenciaDeEstados.js';
import { repararTrabajo, listarIncoherencias } from '../../server/services/reparacionDeEstados.js';

const HORA = 3_600_000;

describe('contratar y cambiar de estado: todo junto o nada', () => {
  let app: Express;
  let cliente: any, doer: any, otro: any;
  const jobs: string[] = [];
  const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  /** Como el del 27/11: publicado y pagado, empieza en unas horas y dura 15 minutos. */
  const trabajoPublicado = async (over: Record<string, unknown> = {}) => {
    const t = await crearTrabajo(cliente.id, {
      status: 'open',
      publicationPaid: true,
      price: 20000,
      startDate: new Date(Date.now() + 4 * HORA),
      endDate: new Date(Date.now() + 4.25 * HORA),
      ...over,
    });
    jobs.push(t.id);
    return t;
  };
  const postularse = (jobId: string, quien: any, precio = 20000) =>
    request(app).post('/api/proposals').set(como(quien)).send({ job: jobId, coverLetter: 'Me postulo con el precio publicado.', proposedPrice: precio, estimatedDuration: 1 });
  const aceptar = (proposalId: string) => request(app).put(`/api/proposals/${proposalId}/approve`).set(como(cliente)).send({});
  const leerTrabajo = async (id: string) => (await Job.findByPk(id)) as any;
  const contratosDe = async (jobId: string) => (await Contract.findAll({ where: { jobId } })) as any[];
  const postulacionDe = async (jobId: string, quien: any) => (await Proposal.findOne({ where: { jobId, freelancerId: quien.id } })) as any;
  const noCoincide = async (jobId: string) => (await buscarIncoherencias({ jobIds: [jobId] })).flatMap((t) => t.codigos);
  /** Deja un trabajo como lo dejaba la ruta vieja: persona anotada y postulación aceptada, sin contrato. */
  const comoElDel27 = async (over: Record<string, unknown> = {}) => {
    const t = await trabajoPublicado({ status: 'in_progress', startDate: new Date(Date.now() - 2 * HORA), endDate: new Date(Date.now() - HORA), doerId: doer.id, ...over });
    await Proposal.create({ jobId: t.id, freelancerId: doer.id, clientId: cliente.id, coverLetter: 'Aplicación directa de prueba.', proposedPrice: 20000, estimatedDuration: 1, status: 'approved' } as any);
    return t;
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/proposals', (await import('../../server/routes/proposals.js')).default);
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
    doer = await crearUsuario({ role: 'doer', dniVerified: true });
    otro = await crearUsuario({ role: 'doer', dniVerified: true });
  });

  afterAll(async () => {
    try {
      const ids = [cliente.id, doer.id, otro.id];
      const conv: any[] = await Conversation.findAll({ where: { jobId: jobs }, attributes: ['id'] });
      await ChatMessage.destroy({ where: { conversationId: conv.map((c) => c.id) } });
      await Conversation.destroy({ where: { jobId: jobs } });
      await Notification.destroy({ where: { recipientId: ids } });
      await Contract.destroy({ where: { jobId: jobs }, force: true });
      await Proposal.destroy({ where: { jobId: jobs }, force: true });
      await Job.destroy({ where: { id: jobs }, force: true });
      await User.destroy({ where: { id: ids }, force: true });
    } catch { /* la limpieza no puede hacer fallar la prueba */ }
  });

  it('el circuito del 27/11: postularse → elección automática → empieza → termina, siempre coincidiendo', async () => {
    const t = await trabajoPublicado();

    // El botón «Postularse»: queda pendiente, nadie elegido.
    expect((await postularse(t.id, doer)).status).toBeLessThan(300);
    expect((await postulacionDe(t.id, doer)).status).toBe('pending');
    expect((await leerTrabajo(t.id)).doerId ?? null).toBeNull();
    expect(await noCoincide(t.id)).toEqual([]);

    // Faltan menos de 24 h y nadie eligió: la app elige a quien se postuló, CON contrato.
    await autoSeleccionar();
    let contratos = await contratosDe(t.id);
    expect(contratos).toHaveLength(1);
    expect(contratos[0].status).toBe('pending');
    const elegida = await postulacionDe(t.id, doer);
    expect(elegida.status).toBe('approved');
    expect(elegida.approvedBy).toBe('automatica');
    expect(elegida.approvedAt).toBeTruthy();
    expect(String((await leerTrabajo(t.id)).doerId)).toBe(String(doer.id));
    expect(await noCoincide(t.id)).toEqual([]);

    // Llega la hora de inicio: contrato y trabajo pasan a «en curso» juntos.
    // 4 h 12 min: pasaron la hora de inicio (+4 h) y los minutos de espera del inicio automático (+10).
    await iniciarContratosQueLlegaronASuHora(new Date(Date.now() + 4.2 * HORA), String(contratos[0].id));
    expect((await contratosDe(t.id))[0].status).toBe('in_progress');
    expect((await leerTrabajo(t.id)).status).toBe('in_progress');
    expect(await noCoincide(t.id)).toEqual([]);

    // Llega la hora de fin: queda esperando la confirmación.
    await cerrarContratosQueTerminaron(new Date(Date.now() + 5 * HORA));
    contratos = await contratosDe(t.id);
    expect(contratos[0].status).toBe('awaiting_confirmation');
    expect(await noCoincide(t.id)).toEqual([]);
  });

  it('la aceptación de quien publicó guarda las tres cosas', async () => {
    const t = await trabajoPublicado({ startDate: new Date(Date.now() + 48 * HORA), endDate: new Date(Date.now() + 49 * HORA) });
    await postularse(t.id, doer);
    await postularse(t.id, otro);
    const r = await aceptar((await postulacionDe(t.id, doer)).id);
    expect([r.status, r.body.message]).toEqual([200, expect.any(String)]);
    expect(await contratosDe(t.id)).toHaveLength(1);
    const job = await leerTrabajo(t.id);
    expect(job.selectedWorkers.map(String)).toEqual([String(doer.id)]);
    expect(Number(job.allocatedTotal)).toBe(20000);
    expect((await postulacionDe(t.id, otro)).status).toBe('rejected');
    expect(await noCoincide(t.id)).toEqual([]);
  });

  it('si la hora de inicio ya pasó NO se contrata (regla del dueño, 2026-12-05): 409 HORA_DE_INICIO_PASADA y no queda nada a medias', async () => {
    // La postulación llegó a tiempo; la hora de inicio pasó antes de que el cliente la aceptara.
    const t = await trabajoPublicado({ startDate: new Date(Date.now() + 2 * HORA), endDate: new Date(Date.now() + 3 * HORA) });
    expect((await postularse(t.id, doer)).status).toBeLessThan(300);
    await Job.update({ startDate: new Date(Date.now() - HORA), endDate: new Date(Date.now() + HORA) } as any, { where: { id: t.id } });
    const propuesta = await postulacionDe(t.id, doer);
    const r = await aceptar(propuesta.id);
    expect([r.status, r.body.code]).toEqual([409, 'HORA_DE_INICIO_PASADA']);
    expect((await postulacionDe(t.id, doer)).status).toBe('pending');
    expect(await contratosDe(t.id)).toEqual([]);
    const job = await leerTrabajo(t.id);
    expect(job.selectedWorkers || []).toEqual([]);
    expect(job.status).toBe('open');
    expect(await noCoincide(t.id)).toEqual([]);
  });

  it('pasada la hora de inicio tampoco se recibe una postulación nueva (informe UX 2026-12-05, hallazgo 17): 409 HORA_DE_INICIO_PASADA', async () => {
    const t = await trabajoPublicado({ startDate: new Date(Date.now() - HORA), endDate: new Date(Date.now() + HORA) });
    const r = await postularse(t.id, otro);
    expect([r.status, r.body.code]).toEqual([409, 'HORA_DE_INICIO_PASADA']);
    expect(await postulacionDe(t.id, otro)).toBeNull();
  });

  it('un trabajo que empieza dentro de un rato SÍ se contrata (la hora de inicio todavía no pasó)', async () => {
    const t = await trabajoPublicado({ startDate: new Date(Date.now() + 20 * 60_000), endDate: new Date(Date.now() + 3 * HORA) });
    await postularse(t.id, doer);
    expect((await aceptar((await postulacionDe(t.id, doer)).id)).status).toBe(200);
    expect((await contratosDe(t.id))[0].status).toBe('pending');
  });

  it('si crear el contrato falla, no queda NADA a medias', async () => {
    const t = await trabajoPublicado();
    await postularse(t.id, doer);
    const propuesta = await postulacionDe(t.id, doer);
    const falla = jest.spyOn(Contract, 'create').mockRejectedValueOnce(new Error('falla simulada'));
    const r = await aceptar(propuesta.id);
    falla.mockRestore();
    expect(r.status).toBe(500);
    expect((await postulacionDe(t.id, doer)).status).toBe('pending');
    const job = await leerTrabajo(t.id);
    expect(job.doerId ?? null).toBeNull();
    expect(job.selectedWorkers || []).toEqual([]);
    expect(await contratosDe(t.id)).toEqual([]);
    expect(await noCoincide(t.id)).toEqual([]);
  });

  it('dos aceptaciones a la vez en un trabajo de un lugar: entra una sola', async () => {
    const t = await trabajoPublicado({ startDate: new Date(Date.now() + 48 * HORA), endDate: new Date(Date.now() + 49 * HORA) });
    await postularse(t.id, doer);
    await postularse(t.id, otro);
    const [a, b] = await Promise.all([aceptar((await postulacionDe(t.id, doer)).id), aceptar((await postulacionDe(t.id, otro)).id)]);
    expect([a.status, b.status].filter((s) => s === 200)).toHaveLength(1);
    expect(await contratosDe(t.id)).toHaveLength(1);
    expect(await noCoincide(t.id)).toEqual([]);
  });

  it('una aceptación vieja sin contrato no ocupa el lugar: la selección automática elige a quien sigue pendiente', async () => {
    const t = await trabajoPublicado();
    await Proposal.create({ jobId: t.id, freelancerId: doer.id, clientId: cliente.id, coverLetter: 'Aceptación vieja sin contrato.', proposedPrice: 20000, estimatedDuration: 1, status: 'approved' } as any);
    await postularse(t.id, otro);
    await autoSeleccionar();
    const contratos = await contratosDe(t.id);
    expect(contratos.map((c) => String(c.doerId))).toEqual([String(otro.id)]);
  });

  it('un contrato que se empieza guardándolo (código de emparejamiento) mueve el trabajo con él', async () => {
    const t = await trabajoPublicado();
    const c = await crearContrato({ jobId: t.id, clientId: cliente.id, doerId: doer.id }, { status: 'accepted', price: 20000 });
    expect((await leerTrabajo(t.id)).status).toBe('open');
    c.status = 'in_progress';
    await c.save();
    expect((await leerTrabajo(t.id)).status).toBe('in_progress');
  });

  it('un equipo que tiene que estar completo no arranca con la mitad: ni el contrato ni el trabajo', async () => {
    const t = await trabajoPublicado({ maxWorkers: 2, partialStartAllowed: false, selectedWorkers: [doer.id], doerId: doer.id, startDate: new Date(Date.now() - HORA), endDate: new Date(Date.now() + HORA) });
    const c = await crearContrato({ jobId: t.id, clientId: cliente.id, doerId: doer.id }, { status: 'pending', price: 10000, startDate: new Date(Date.now() - HORA), endDate: new Date(Date.now() + HORA) });
    await iniciarContratosQueLlegaronASuHora(new Date(), String(c.id));
    expect(((await Contract.findByPk(c.id)) as any).status).toBe('pending');
    expect((await leerTrabajo(t.id)).status).toBe('open');
  });

  it('lo que no tiene dudas se corrige solo: contrato empezado o todos terminados', async () => {
    const empezado = await trabajoPublicado();
    await crearContrato({ jobId: empezado.id, clientId: cliente.id, doerId: doer.id }, { status: 'in_progress', price: 20000 });
    const terminado = await trabajoPublicado({ status: 'in_progress' });
    await crearContrato({ jobId: terminado.id, clientId: cliente.id, doerId: doer.id }, { status: 'completed', price: 20000 });
    expect(await noCoincide(empezado.id)).toEqual(['contrato-empezado-trabajo-sin-empezar']);
    expect(await noCoincide(terminado.id)).toEqual(['contratos-terminados-trabajo-abierto']);

    await sincronizarEstadosDeTrabajos({ jobIds: [empezado.id, terminado.id] });

    expect((await leerTrabajo(empezado.id)).status).toBe('in_progress');
    expect((await leerTrabajo(terminado.id)).status).toBe('completed');
  });

  it('el trabajo como el del 27/11 se detecta y NO se corrige solo', async () => {
    const t = await comoElDel27();
    expect(await noCoincide(t.id)).toEqual(['en-curso-sin-contrato', 'elegido-sin-contrato', 'aceptada-sin-contrato']);
    await sincronizarEstadosDeTrabajos({ jobIds: [t.id] });
    expect((await leerTrabajo(t.id)).status).toBe('in_progress');
    expect(await contratosDe(t.id)).toEqual([]);
    const lineas: string[] = [];
    await listarIncoherencias((x) => lineas.push(x));
    expect(lineas.join('\n')).toContain(t.id);
  });

  it('reparar: sin --aplicar no cambia nada; «contratar» crea el contrato y todo coincide', async () => {
    const t = await comoElDel27();
    const lineas: string[] = [];
    await repararTrabajo({ jobId: t.id, aplicar: false }, (x) => lineas.push(x));
    expect(lineas.join('\n')).toContain('--accion=contratar');
    await repararTrabajo({ jobId: t.id, accion: 'contratar', aplicar: false }, () => undefined);
    expect(await contratosDe(t.id)).toEqual([]);

    const r = await repararTrabajo({ jobId: t.id, accion: 'contratar', aplicar: true }, () => undefined);
    expect(r.aplicado).toBe(true);
    const contratos = await contratosDe(t.id);
    expect(contratos).toHaveLength(1);
    // La hora de fin ya había pasado: queda esperando la confirmación (24 h para avisar un problema).
    expect(contratos[0].status).toBe('awaiting_confirmation');
    expect(Number(contratos[0].price)).toBe(20000);
    expect(await noCoincide(t.id)).toEqual([]);
  });

  it('reparar: «reabrir» deja la postulación pendiente y nadie elegido', async () => {
    const t = await comoElDel27();
    await repararTrabajo({ jobId: t.id, accion: 'reabrir', aplicar: true }, () => undefined);
    const job = await leerTrabajo(t.id);
    expect(job.status).toBe('open');
    expect(job.doerId ?? null).toBeNull();
    expect((await postulacionDe(t.id, doer)).status).toBe('pending');
    expect(await noCoincide(t.id)).toEqual([]);
  });

  it('reparar: sin el pago acreditado no se crea ningún contrato', async () => {
    const t = await comoElDel27({ publicationPaid: false });
    await expect(repararTrabajo({ jobId: t.id, accion: 'contratar', aplicar: true }, () => undefined)).rejects.toThrow(/no figura acreditado/);
    expect(await contratosDe(t.id)).toEqual([]);
  });

  it('las rutas cerradas no cambian nada', async () => {
    const t = await trabajoPublicado();
    expect((await request(app).post('/api/proposals/apply-and-accept').set(como(doer)).send({ jobId: t.id })).status).toBe(410);
    const directa = (await Proposal.create({ freelancerId: doer.id, clientId: cliente.id, coverLetter: 'Propuesta directa de prueba', proposedPrice: 15000, estimatedDuration: 1, status: 'pending', isDirectProposal: true, directTitle: 'Trabajo directo de prueba' } as any)) as any;
    const antes = await Job.count({ where: { clientId: cliente.id } });
    const r = await request(app).put(`/api/proposals/${directa.id}/accept-direct`).set(como(doer));
    expect(r.status).toBe(410);
    expect(r.body.message).toContain('publicá el trabajo');
    expect(await Job.count({ where: { clientId: cliente.id } })).toBe(antes);
    expect(((await Proposal.findByPk(directa.id)) as any).status).toBe('pending');
    expect(await contratosDe(t.id)).toEqual([]);
    await Proposal.destroy({ where: { id: directa.id }, force: true });
  });
});
