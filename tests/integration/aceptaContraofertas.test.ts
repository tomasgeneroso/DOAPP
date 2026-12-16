import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 008, T3 (criterio 5) — «acepta contraofertas» es UNA regla para las dos maneras de ofrecer otro precio (D13, dueño 2026-12-16):
 *   - con «no», ni una postulación con otro monto ni una cotización formal por otro total entran;
 *   - con «sí», entran las dos;
 *   - el precio publicado para el lugar entra siempre.
 * Antes la cotización formal ignoraba la opción (hallazgo de la clarificación 008, C1).
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { Quote } from '../../server/models/sql/Quote.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

const dias = (n: number) => new Date(Date.now() + n * 86_400_000);

describe('008 · acepta contraofertas: una sola regla para postular con otro monto y para cotizar', () => {
  let app: Express;
  let cliente: any;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  let dia = 20;
  const trabajo = (aceptaContraofertas: boolean, over: Record<string, unknown> = {}) =>
    crearTrabajo(cliente.id, { status: 'open', price: 10000, maxWorkers: 1, publicationPaid: true, allowCounterOffers: aceptaContraofertas, startDate: dias((dia += 2)), endDate: dias(dia + 1), ...over }) as Promise<any>;
  const trabajador = () => crearUsuario({ role: 'doer', dniVerified: true });
  const postular = (u: any, t: any, monto: number) =>
    request(app).post('/api/proposals').set(con(u)).send({ job: t.id, coverLetter: 'Tengo experiencia en esto y lo puedo hacer.', proposedPrice: monto, estimatedDuration: 1 });
  const cotizar = (u: any, t: any, monto: number, status = 'sent') =>
    request(app).post('/api/quotes').set(con(u)).send({ recipientId: cliente.id, jobId: t.id, title: 'Cotización', applyMode: true, status, items: [{ description: 'Mano de obra', qty: 1, unitPrice: monto }], taxRate: 0 });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/proposals', (await import('../../server/routes/proposals.js')).default);
    app.use('/api/quotes', (await import('../../server/routes/quotes.js')).default);
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
  });

  it('con «no»: la postulación con otro monto se rechaza', async () => {
    const r = await postular(await trabajador(), await trabajo(false), 12000);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('SIN_CONTRAOFERTAS');
  });

  it('con «no»: la cotización formal por otro total también se rechaza, y no queda guardada', async () => {
    const t = await trabajo(false);
    const r = await cotizar(await trabajador(), t, 12000);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('SIN_CONTRAOFERTAS');
    expect(await Quote.count({ where: { jobId: t.id } as any })).toBe(0);
  });

  it('con «no»: un borrador se puede guardar, pero al enviarlo editándolo se rechaza', async () => {
    const t = await trabajo(false);
    const u = await trabajador();
    const borrador = await cotizar(u, t, 12000, 'draft');
    expect(borrador.status).toBe(201);
    const enviar = await request(app).put(`/api/quotes/${borrador.body.data.id}`).set(con(u)).send({ items: [{ description: 'Mano de obra', qty: 1, unitPrice: 12000 }] });
    expect(enviar.status).toBe(400);
    expect(enviar.body.code).toBe('SIN_CONTRAOFERTAS');
  });

  it('con «no»: el precio publicado entra por las dos maneras', async () => {
    expect((await postular(await trabajador(), await trabajo(false), 10000)).status).toBe(201);
    expect((await cotizar(await trabajador(), await trabajo(false), 10000)).status).toBe(201);
  });

  it('con «no» en un equipo de 2: el precio de un lugar ($5.000) entra; otro monto no', async () => {
    const t = await trabajo(false, { maxWorkers: 2 });
    expect((await postular(await trabajador(), t, 5000)).status).toBe(201);
    expect((await postular(await trabajador(), t, 6000)).status).toBe(400);
  });

  it('con «sí»: entran las dos maneras con otro monto', async () => {
    expect((await postular(await trabajador(), await trabajo(true), 12000)).status).toBe(201);
    expect((await cotizar(await trabajador(), await trabajo(true), 12000)).status).toBe(201);
  });
});
