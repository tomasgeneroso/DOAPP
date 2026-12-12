import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Informe QA 006 (2026-12-12), QA-006-05: en N2010 el trabajador se postuló, retiró, se volvió a postular (y otra vez), y el chat mostraba las tarjetas
 * viejas como «Pendiente» con Aceptar/Rechazar. Rechazar desde la tarjeta vieja de $17.000 la pasó a «Rechazado».
 *
 * Hay UNA postulación por trabajo y trabajador: volver a postularse reabre la misma fila. Cada tarjeta del chat es una «ronda» de esa postulación.
 * Una tarjeta de una ronda que ya terminó no puede aceptar, rechazar ni retirar la ronda vigente.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Proposal } from '../../server/models/sql/Proposal.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Conversation } from '../../server/models/sql/Conversation.model.js';
import { ChatMessage } from '../../server/models/sql/ChatMessage.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';
import { conEstadoActual } from '../../server/services/tarjetasDelChat.js';

describe('tarjetas de rondas terminadas de una postulación (QA-006-05)', () => {
  let app: Express;
  let cliente: any, trabajador: any;
  const jobs: string[] = [];
  const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const postularse = (jobId: string, precio: number) =>
    request(app).post('/api/proposals').set(como(trabajador)).send({ job: jobId, coverLetter: `Me postulo por ${precio}.`, proposedPrice: precio, estimatedDuration: 1 });
  const tarjetas = async (jobId: string) =>
    ((await ChatMessage.findAll({ where: { type: 'system' } as any, order: [['createdAt', 'ASC']] })) as any[]).filter(
      (m) => m.metadata?.jobId === jobId && m.metadata?.proposalId && !String(m.metadata?.action || '').startsWith('aviso_'),
    );

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/proposals', (await import('../../server/routes/proposals.js')).default);
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
    trabajador = await crearUsuario({ role: 'doer', dniVerified: true });
  });

  afterAll(async () => {
    try {
      const ids = [cliente.id, trabajador.id];
      const conv: any[] = await Conversation.findAll({ where: { jobId: jobs }, attributes: ['id'] });
      await ChatMessage.destroy({ where: { conversationId: conv.map((c) => c.id) } });
      await Conversation.destroy({ where: { jobId: jobs } });
      await Notification.destroy({ where: { recipientId: ids } });
      await Contract.destroy({ where: { jobId: jobs }, force: true });
      await Proposal.destroy({ where: { jobId: jobs }, force: true });
      await Job.destroy({ where: { id: jobs }, force: true });
      await User.destroy({ where: { id: ids }, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  it('postularse, retirar y volver a postularse dos veces: solo la última tarjeta queda pendiente', async () => {
    const t = await crearTrabajo(cliente.id, { status: 'open', price: 15000 });
    jobs.push(t.id);

    expect((await postularse(t.id, 17000)).body.success).toBe(true);
    const id = String(((await Proposal.findOne({ where: { jobId: t.id } })) as any).id);
    const w1 = await request(app).put(`/api/proposals/${id}/withdraw`).set(como(trabajador));
    if (!w1.body.success) console.log('RETIRO', w1.status, JSON.stringify(w1.body));
    expect(w1.body.success).toBe(true);
    expect((await postularse(t.id, 15000)).body.success).toBe(true);
    expect((await request(app).put(`/api/proposals/${id}/withdraw`).set(como(trabajador))).body.success).toBe(true);
    expect((await postularse(t.id, 18000)).body.success).toBe(true);

    const ts = await tarjetas(t.id);
    expect(ts).toHaveLength(3);
    expect(ts.map((m) => m.metadata.proposalStatus)).toEqual(['withdrawn', 'withdrawn', 'pending']);
    // Cada tarjeta guarda su ronda, y la vigente coincide con la de la postulación.
    expect(ts.map((m) => m.metadata.ronda)).toEqual([1, 2, 3]);
    expect(((await Proposal.findByPk(id)) as any).round).toBe(3);
    // Al retirar no se borra lo que decía la tarjeta (contraoferta, etc.).
    expect(ts[0].metadata.action).toBe('job_application');
    expect(typeof ts[0].metadata.isCounterOffer).toBe('boolean');

    // Lo que ve el chat (el defecto de staging): antes, cada tarjeta tomaba el estado vigente y las tres decían «Pendiente».
    const vistas = await conEstadoActual(ts);
    expect(vistas.map((m: any) => m.metadata.proposalStatus)).toEqual(['withdrawn', 'withdrawn', 'pending']);
    expect(vistas.map((m: any) => Boolean(m.metadata.rondaAnterior))).toEqual([true, true, false]);
    // Igual si la página del chat trae solo una tarjeta vieja.
    expect((await conEstadoActual([ts[0]]))[0].metadata.proposalStatus).toBe('withdrawn');
  });

  it('tarjetas de antes de la ronda (sin metadata.ronda): solo la más reciente sigue la postulación vigente', async () => {
    const t = await crearTrabajo(cliente.id, { status: 'open', price: 15000 });
    jobs.push(t.id);
    await postularse(t.id, 17000);
    const id = String(((await Proposal.findOne({ where: { jobId: t.id } })) as any).id);
    await request(app).put(`/api/proposals/${id}/withdraw`).set(como(trabajador));
    await postularse(t.id, 18000);
    // Como quedaron en staging: sin ronda, la vieja con «withdrawn» y la postulación en ronda 1.
    for (const m of await tarjetas(t.id)) {
      const { ronda, ...resto } = m.metadata;
      await ChatMessage.update({ metadata: resto } as any, { where: { id: m.id } });
    }
    await Proposal.update({ round: 1 } as any, { where: { id } });

    const vistas = await conEstadoActual(await tarjetas(t.id));
    expect(vistas.map((m: any) => m.metadata.proposalStatus)).toEqual(['withdrawn', 'pending']);
    // Y rechazar sin ronda cambia solo la tarjeta vigente.
    expect((await request(app).put(`/api/proposals/${id}/reject`).set(como(cliente))).body.success).toBe(true);
    expect((await tarjetas(t.id)).map((m) => m.metadata.proposalStatus)).toEqual(['withdrawn', 'rejected']);
  });

  it('rechazar o aceptar desde una tarjeta de una ronda terminada responde 409 y no toca la postulación vigente', async () => {
    const t = await crearTrabajo(cliente.id, { status: 'open', price: 15000 });
    jobs.push(t.id);
    await postularse(t.id, 17000);
    const id = String(((await Proposal.findOne({ where: { jobId: t.id } })) as any).id);
    await request(app).put(`/api/proposals/${id}/withdraw`).set(como(trabajador));
    await postularse(t.id, 18000);

    const rechazo = await request(app).put(`/api/proposals/${id}/reject`).set(como(cliente)).send({ ronda: 1 });
    expect([rechazo.status, rechazo.body.code]).toEqual([409, 'PROPUESTA_DESACTUALIZADA']);
    const acepto = await request(app).put(`/api/proposals/${id}/approve`).set(como(cliente)).send({ ronda: 1 });
    expect([acepto.status, acepto.body.code]).toEqual([409, 'PROPUESTA_DESACTUALIZADA']);
    const retiro = await request(app).put(`/api/proposals/${id}/withdraw`).set(como(trabajador)).send({ ronda: 1 });
    expect([retiro.status, retiro.body.code]).toEqual([409, 'PROPUESTA_DESACTUALIZADA']);

    const p: any = await Proposal.findByPk(id);
    expect(p.status).toBe('pending');
    expect(Number(p.proposedPrice)).toBe(18000);
    expect(await Contract.count({ where: { jobId: t.id } })).toBe(0);
    // La tarjeta vigente sigue pendiente; la vieja sigue retirada.
    expect((await tarjetas(t.id)).map((m) => m.metadata.proposalStatus)).toEqual(['withdrawn', 'pending']);
  });

  it('rechazar la ronda vigente cambia solo su tarjeta y conserva las demás como estaban', async () => {
    const t = await crearTrabajo(cliente.id, { status: 'open', price: 15000 });
    jobs.push(t.id);
    await postularse(t.id, 17000);
    const id = String(((await Proposal.findOne({ where: { jobId: t.id } })) as any).id);
    await request(app).put(`/api/proposals/${id}/withdraw`).set(como(trabajador));
    await postularse(t.id, 18000);

    const r = await request(app).put(`/api/proposals/${id}/reject`).set(como(cliente)).send({ ronda: 2 });
    expect(r.body.success).toBe(true);
    expect((await tarjetas(t.id)).map((m) => m.metadata.proposalStatus)).toEqual(['withdrawn', 'rejected']);
  });

  it('aceptar una postulación retirada (pestaña vieja, sin ronda) se rechaza y no crea contrato', async () => {
    const t = await crearTrabajo(cliente.id, { status: 'open', price: 15000 });
    jobs.push(t.id);
    await postularse(t.id, 15000);
    const id = String(((await Proposal.findOne({ where: { jobId: t.id } })) as any).id);
    await request(app).put(`/api/proposals/${id}/withdraw`).set(como(trabajador));

    const r = await request(app).put(`/api/proposals/${id}/approve`).set(como(cliente));
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.body.success).toBe(false);
    expect(((await Proposal.findByPk(id)) as any).status).toBe('withdrawn');
    expect(await Contract.count({ where: { jobId: t.id } })).toBe(0);
  });
});
