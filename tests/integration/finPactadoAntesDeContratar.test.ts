import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 009, Q1.b y 007 C3: la fecha de fin se pacta ANTES de contratar. Con «No lo sé aún» (fin flexible) y sin fecha cargada no se puede
 * elegir trabajador, ni a mano ni con la selección automática: antes el contrato nacía con una fecha inventada (inicio + duración estimada) y
 * la regla de 007 solo se aplicaba mientras la publicación estaba abierta. Con la fecha cargada, el contrato toma exactamente esa fecha.
 */

jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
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
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('009 · sin fecha de fin pactada no se contrata', () => {
  let app: Express;
  let cliente: any, trabajador: any;
  const jobs: string[] = [];
  const token = (u: any) => jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret');
  const inicio = new Date(Date.now() + 10 * 86_400_000);

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/proposals', (await import('../../server/routes/proposals.js')).default);
    cliente = await crearUsuario({ role: 'client' });
    trabajador = await crearUsuario({ role: 'doer', dniVerified: true });
  });

  afterAll(async () => {
    try {
      const conv: any[] = await Conversation.findAll({ where: { jobId: jobs }, attributes: ['id'] });
      await ChatMessage.destroy({ where: { conversationId: conv.map((c) => c.id) } });
      await Conversation.destroy({ where: { jobId: jobs } });
      await Notification.destroy({ where: { recipientId: [cliente.id, trabajador.id] } });
      await Contract.destroy({ where: { jobId: jobs }, force: true });
      await Proposal.destroy({ where: { jobId: jobs }, force: true });
      await Job.destroy({ where: { id: jobs }, force: true });
      await User.destroy({ where: { id: [cliente.id, trabajador.id] }, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  const publicacion = async (over: any) => {
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'open', price: 10000, publicationPaid: true, startDate: inicio, ...over });
    jobs.push(trabajo.id);
    const propuesta: any = await Proposal.create({
      jobId: trabajo.id, clientId: cliente.id, freelancerId: trabajador.id, proposedPrice: 10000,
      coverLetter: 'Puedo hacerlo esta semana.', estimatedDuration: 3, status: 'pending',
    } as any);
    return { trabajo, propuesta };
  };

  it('fin flexible sin fecha: aprobar la postulación se rechaza y no hay contrato', async () => {
    const { trabajo, propuesta } = await publicacion({ endDateFlexible: true, endDate: null });
    const r = await request(app).put(`/api/proposals/${propuesta.id}/approve`).set({ Authorization: `Bearer ${token(cliente)}` }).send({});
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('FIN_SIN_PACTAR');
    expect(await Contract.count({ where: { jobId: trabajo.id } })).toBe(0);
    expect(String((await Proposal.findByPk(propuesta.id))?.status)).toBe('pending');
  });

  it('la selección automática tampoco contrata sin fecha de fin', async () => {
    const { trabajo, propuesta } = await publicacion({ endDateFlexible: true, endDate: null });
    const { contratar } = await import('../../server/services/contratacion.js');
    await expect(contratar({
      jobId: String(trabajo.id), porQuien: 'automatica',
      elecciones: [{ proposalId: String(propuesta.id), monto: 10000, comision: 0, inicio, fin: new Date(inicio.getTime() + 3 * 86_400_000) }],
    } as any)).rejects.toMatchObject({ code: 'FIN_SIN_PACTAR' });
    expect(await Contract.count({ where: { jobId: trabajo.id } })).toBe(0);
  });

  it('con la fecha de fin cargada, el contrato toma esa fecha', async () => {
    const fin = new Date(inicio.getTime() + 2 * 86_400_000);
    const { trabajo, propuesta } = await publicacion({ endDateFlexible: true, endDate: fin });
    const r = await request(app).put(`/api/proposals/${propuesta.id}/approve`).set({ Authorization: `Bearer ${token(cliente)}` }).send({});
    expect(r.status).toBeLessThan(300);
    const contrato: any = await Contract.findOne({ where: { jobId: trabajo.id } });
    expect(new Date(contrato.endDate).toISOString()).toBe(fin.toISOString());
  });
});
