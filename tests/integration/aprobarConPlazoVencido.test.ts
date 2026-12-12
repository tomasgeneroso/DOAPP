import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * H-08 (informe del 12/12, D7322): al aprobar una publicación con «No lo sé aún» y el plazo de la fecha de fin vencido, se cancelaba sola (bien), pero
 * quien publicó recibía además «ha sido aprobada y ya está visible». Ahora recibe un solo aviso, el de la cancelación, y el admin lee qué pasó.
 * H-07: Soporte no modera (la ruta lo rechaza y la pantalla no le ofrece el botón).
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { Job } from '../../server/models/sql/Job.model.js';
import { User } from '../../server/models/sql/User.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('aprobar una publicación con el plazo de la fecha de fin vencido (H-08)', () => {
  let app: Express;
  let cliente: any, admin: any, soporte: any;
  const trabajos: string[] = [];
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/jobs', (await import('../../server/routes/admin/jobs.js')).default);
    cliente = await crearUsuario({ role: 'client' });
    admin = await crearUsuario({ role: 'admin', adminRole: 'admin' });
    soporte = await crearUsuario({ role: 'admin', adminRole: 'support' });
  });

  afterAll(async () => {
    try {
      await Notification.destroy({ where: { relatedId: trabajos } });
      await Job.destroy({ where: { id: trabajos }, force: true });
      await User.destroy({ where: { id: [cliente.id, admin.id, soporte.id] }, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  const enRevision = async (horasAlInicio: number) => {
    const t = await crearTrabajo(cliente.id, {
      status: 'pending_approval', pricingMode: 'quote', price: 0, publicationPaid: false,
      endDate: null, endDateFlexible: true, startDate: new Date(Date.now() + horasAlInicio * 3_600_000),
    });
    trabajos.push(t.id);
    return t;
  };

  it('plazo vencido: queda suspendida, un solo aviso (el de la cancelación) y el admin lee el motivo', async () => {
    const t = await enRevision(20);
    const r = await request(app).put(`/api/admin/jobs/${t.id}/status`).set(con(admin)).send({ status: 'approved' });
    expect(r.status).toBe(200);
    expect(r.body.canceladaPorFaltaDeFin).toBe(true);
    expect(r.body.message).toContain('se canceló sola');
    expect(r.body.avisoAlAdmin).toContain('se canceló sola');
    expect((await Job.findByPk(t.id))!.status).toBe('suspended');
    const avisos: any[] = await Notification.findAll({ where: { relatedId: t.id, recipientId: cliente.id } });
    expect(avisos).toHaveLength(1);
    expect(avisos[0].title).toContain('faltó la fecha de fin');
    expect(avisos.some((n) => /ya está visible/.test(n.message))).toBe(false);
  });

  it('plazo vigente: queda abierta y recibe «aprobada y ya está visible»', async () => {
    const t = await enRevision(72);
    const r = await request(app).put(`/api/admin/jobs/${t.id}/status`).set(con(admin)).send({ status: 'approved' });
    expect(r.status).toBe(200);
    expect(r.body.canceladaPorFaltaDeFin).toBe(false);
    expect((await Job.findByPk(t.id))!.status).toBe('open');
    const avisos: any[] = await Notification.findAll({ where: { relatedId: t.id, recipientId: cliente.id } });
    expect(avisos.map((n) => n.message).join(' ')).toContain('ya está visible');
  });

  it('H-07: Soporte no puede aprobar ni pausar (403) y la publicación no cambia', async () => {
    const t = await enRevision(72);
    const aprobar = await request(app).put(`/api/admin/jobs/${t.id}/status`).set(con(soporte)).send({ status: 'approved' });
    expect(aprobar.status).toBe(403);
    const pausar = await request(app).put(`/api/admin/jobs/${t.id}/action`).set(con(soporte)).send({ action: 'pause', reason: 'prueba de permisos' });
    expect(pausar.status).toBe(403);
    expect((await Job.findByPk(t.id))!.status).toBe('pending_approval');
  });
});
