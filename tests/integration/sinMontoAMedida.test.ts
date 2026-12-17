import { describe, it, expect, beforeAll, beforeEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 008, T14 (D10): la API de aprobar ya no acepta un monto a medida por trabajador (`allocatedAmount` en el pedido). El contrato sale con el
 * monto de la parte (total ÷ lugares) o con el de la oferta del trabajador. Ninguna pantalla lo mandaba; el dueño confirmó sacarlo (2026-12-16).
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => undefined }) }));

import { Contract } from '../../server/models/sql/Contract.model.js';
import { Proposal } from '../../server/models/sql/Proposal.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

const DIA = 86_400_000;

describe('008 T14 · aprobar sin montos a medida', () => {
  let app: Express;
  let cliente: any;
  let dia = 200;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/proposals', (await import('../../server/routes/proposals.js')).default);
  });

  beforeEach(async () => {
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
  });

  /** Un equipo de 2 por $10.000 (cada parte $5.000), pagado, y una postulación por `oferta`. */
  const armar = async (oferta: number) => {
    const trabajador: any = await crearUsuario({ role: 'doer', dniVerified: true });
    const trabajo: any = await crearTrabajo(cliente.id, {
      status: 'open', price: 10_000, maxWorkers: 2, allowCounterOffers: true, publicationPaid: true, publicationPaidAt: new Date(),
      startDate: new Date(Date.now() + (dia += 3) * DIA), endDate: new Date(Date.now() + (dia + 1) * DIA),
    });
    const propuesta: any = await Proposal.create({
      jobId: trabajo.id, freelancerId: trabajador.id, clientId: cliente.id, coverLetter: 'Lo hago', proposedPrice: oferta,
      estimatedDuration: 1, status: 'pending', isCounterOffer: oferta !== 5_000,
    } as any);
    return { trabajo, propuesta };
  };
  const contratoDe = async (jobId: string) => (await Contract.findOne({ where: { jobId } as any })) as any;

  it('un monto a medida en el pedido se ignora: el contrato sale con la parte ($5.000)', async () => {
    const { trabajo, propuesta } = await armar(5_000);
    const r = await request(app).put(`/api/proposals/${propuesta.id}/approve`).set(con(cliente)).send({ allocatedAmount: 1_000 });
    expect(r.status === 200 ? 'ok' : `${r.status}: ${r.body.message}`).toBe('ok');
    const c = await contratoDe(trabajo.id);
    expect([Number(c.price), Number(c.allocatedAmount)]).toEqual([5_000, 5_000]);
  });

  it('con una oferta de otro monto, sale con la oferta aunque el pedido traiga otro monto', async () => {
    const { trabajo, propuesta } = await armar(4_500);
    const r = await request(app).put(`/api/proposals/${propuesta.id}/approve`).set(con(cliente)).send({ allocatedAmount: 9_000 });
    expect(r.status === 200 ? 'ok' : `${r.status}: ${r.body.message}`).toBe('ok');
    expect(Number((await contratoDe(trabajo.id)).price)).toBe(4_500);
  });

  it('un monto a medida mayor que lo que queda ya no frena la aprobación con «excede el presupuesto restante»', async () => {
    const { propuesta } = await armar(5_000);
    const r = await request(app).put(`/api/proposals/${propuesta.id}/approve`).set(con(cliente)).send({ allocatedAmount: 50_000 });
    expect(r.body.message ?? '').not.toMatch(/excede el presupuesto restante/);
    expect(r.status).toBe(200);
  });
});
