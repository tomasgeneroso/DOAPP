import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * POST /api/proposals/apply-and-accept — «aplicar y quedarse con el trabajo». CERRADA el 30/11.
 *
 * Lo que había: dejaba la propuesta ya APROBADA y a quien llamaba como trabajador, sin que quien publicó eligiera, y NUNCA creaba el
 * contrato. El trabajo terminaba «en curso» sin contrato (c713daeb). La versión anterior de esta prueba daba eso por bueno.
 *
 * Acá se prueba que no hace nada, y que la postulación normal —la que usa la pantalla— deja todo pendiente.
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

describe('postularse no toma el trabajo: queda pendiente hasta que alguien elija', () => {
  let app: Express;
  let cliente: any, a: any, b: any;
  const jobs: string[] = [];
  const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const leer = async (id: string) => (await Job.findByPk(id)) as any;
  const trabajo = async (over: Record<string, unknown> = {}) => {
    const t = await crearTrabajo(cliente.id, { status: 'open', ...over });
    jobs.push(t.id);
    return t;
  };
  const postularse = (jobId: string, quien: any) =>
    request(app).post('/api/proposals').set(como(quien)).send({ job: jobId, coverLetter: 'Me postulo con el precio publicado.', proposedPrice: 1000, estimatedDuration: 1 });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/proposals', (await import('../../server/routes/proposals.js')).default);
    cliente = await crearUsuario({ role: 'client' });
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
      await Contract.destroy({ where: { jobId: jobs }, force: true });
      await Proposal.destroy({ where: { jobId: jobs }, force: true });
      await Job.destroy({ where: { id: jobs }, force: true });
      await User.destroy({ where: { id: ids }, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  it('la ruta vieja contesta 410 y no cambia nada', async () => {
    const t = await trabajo();
    const r = await request(app).post('/api/proposals/apply-and-accept').set(como(a)).send({ jobId: t.id });
    expect(r.status).toBe(410);
    expect(r.body.code).toBe('USAR_POSTULACION');
    expect((await leer(t.id)).doerId ?? null).toBeNull();
    expect(await Proposal.count({ where: { jobId: t.id } })).toBe(0);
  });

  it('dos personas pueden postularse al mismo trabajo de un lugar: ninguna se lo queda sola', async () => {
    const t = await trabajo();
    expect((await postularse(t.id, a)).status).toBeLessThan(300);
    expect((await postularse(t.id, b)).status).toBeLessThan(300);
    const job = await leer(t.id);
    expect(job.status).toBe('open');
    expect(job.doerId ?? null).toBeNull();
    const todas: any[] = await Proposal.findAll({ where: { jobId: t.id } });
    expect(todas.map((p) => p.status)).toEqual(['pending', 'pending']);
  });

  it('con los lugares completos ya no se reciben postulaciones', async () => {
    const t = await trabajo({ doerId: a.id, selectedWorkers: [a.id] });
    const r = await postularse(t.id, b);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('SIN_LUGAR');
    expect(await Proposal.count({ where: { jobId: t.id } })).toBe(0);
  });
});
