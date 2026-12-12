import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Informe QA 006 (2026-12-12), QA-006-01 y QA-006-04, del lado del servidor:
 *   - una publicación a cotizar se ve como tal para su dueño (sin «esperando pago»);
 *   - nadie se postula por $0 (no hay contrato posible a $0);
 *   - «sin contraofertas» no se aplica a un trabajo a cotizar (rechazaba toda cotización, porque cualquier importe difiere de $0);
 *   - la cotización de cada persona no se registra como «contraoferta» de un precio de $0.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Proposal } from '../../server/models/sql/Proposal.model.js';
import { Conversation } from '../../server/models/sql/Conversation.model.js';
import { ChatMessage } from '../../server/models/sql/ChatMessage.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('trabajo a cotizar: sin precio cero ni deuda ficticia', () => {
  let app: Express;
  let cliente: any, a: any, b: any;
  const jobs: string[] = [];
  const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const aCotizar = async (over: Record<string, unknown> = {}) => {
    const t = await crearTrabajo(cliente.id, { status: 'open', pricingMode: 'quote', price: 0, publicationPaid: false, ...over });
    jobs.push(t.id);
    return t;
  };
  const postularse = (jobId: string, quien: any, proposedPrice: number) =>
    request(app).post('/api/proposals').set(como(quien)).send({ job: jobId, coverLetter: 'Cotizo el trabajo con este importe.', proposedPrice, estimatedDuration: 1 });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/proposals', (await import('../../server/routes/proposals.js')).default);
    app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
    a = await crearUsuario({ role: 'doer', dniVerified: true });
    b = await crearUsuario({ role: 'doer', dniVerified: true });
  });

  afterAll(async () => {
    try {
      const ids = [cliente.id, a.id, b.id];
      const conv: any[] = await Conversation.findAll({ where: { jobId: jobs }, attributes: ['id'] });
      await ChatMessage.destroy({ where: { conversationId: conv.map((c) => c.id) } });
      await Conversation.destroy({ where: { jobId: jobs } });
      await Notification.destroy({ where: { recipientId: ids } });
      await Proposal.destroy({ where: { jobId: jobs }, force: true });
      await Job.destroy({ where: { id: jobs }, force: true });
      await User.destroy({ where: { id: ids }, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  it('postularse por $0 a un trabajo a cotizar responde 400 y no crea nada', async () => {
    const t = await aCotizar();
    const r = await postularse(t.id, a, 0);
    expect([r.status, r.body.code]).toEqual([400, 'COTIZACION_SIN_IMPORTE']);
    expect(await Proposal.count({ where: { jobId: t.id } })).toBe(0);
  });

  it('a precio fijo tampoco se acepta una postulación por $0', async () => {
    const t = await crearTrabajo(cliente.id, { status: 'open', price: 15000 });
    jobs.push(t.id);
    const r = await postularse(t.id, a, 0);
    expect([r.status, r.body.code]).toEqual([400, 'PRECIO_INVALIDO']);
  });

  it('una cotización con importe se registra como tal, aunque el trabajo diga «sin contraofertas»', async () => {
    // L2755: se desactivaron las contraofertas con precio fijo y después se pasó a cotizar.
    const t = await aCotizar({ allowCounterOffers: false, maxWorkers: 2 });
    const r = await postularse(t.id, b, 12000);
    if (r.status !== 201 && r.status !== 200) console.log('RESP', JSON.stringify(r.body));
    expect(r.body.success).toBe(true);
    const p: any = await Proposal.findOne({ where: { jobId: t.id, freelancerId: b.id } });
    expect(Number(p.proposedPrice)).toBe(12000);
    expect(p.isCounterOffer).toBe(false);
  });

  it('el dueño ve la publicación abierta a cotizar, sin «esperando pago»', async () => {
    const t = await aCotizar();
    const r = await request(app).get(`/api/jobs/${t.id}`).set(como(cliente));
    expect(r.status).toBe(200);
    const situacion = r.body.job?.situacion ?? r.body.data?.situacion ?? r.body.situacion;
    expect(situacion?.clave).toBe('abierta');
    expect(`${situacion?.etiqueta} ${situacion?.explicacion}`).not.toMatch(/pagar|pago/i);
  });

  it('editar un trabajo a cotizar no lo cierra a contraofertas', async () => {
    const t = await aCotizar();
    const fin = new Date(new Date(t.startDate).getTime() + 86_400_000).toISOString();
    const r = await request(app).put(`/api/jobs/${t.id}`).set(como(cliente)).send({ allowCounterOffers: false, title: 'Trabajo a cotizar editado', endDate: fin });
    if (r.status !== 200) console.log('RESP', JSON.stringify(r.body));
    expect(r.status).toBe(200);
    expect(((await Job.findByPk(t.id)) as any).title).toBe('Trabajo a cotizar editado');
    expect(((await Job.findByPk(t.id)) as any).allowCounterOffers).toBe(true);
  });

  it('M06 (servidor): quien publicó no puede cotizar ni proponer precio en su propio trabajo, y no se crea nada', async () => {
    const t = await aCotizar();
    const r = await postularse(t.id, cliente, 12000);
    expect(r.status).toBe(400);
    expect(r.body.message).toContain('tu propio trabajo');
    expect(await Proposal.count({ where: { jobId: t.id } })).toBe(0);
  });
});
