import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';

/**
 * El horario disponible se ve en el perfil público solo si la persona lo hizo público (pedido del dueño, 2026-12-02). Las tres rutas públicas de perfil lo dicen igual y
 * ninguna manda los motivos de las excepciones (antes `/:id/profile` mandaba el horario entero).
 */
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});

import { crearUsuario } from '../helpers/fixtures.js';

let app: Express;
const SLOTS = [
  { day: 1, start: '09:00', end: '13:00' },
  { day: 1, start: '15:00', end: '18:00' },
  { day: 6, start: '09:00', end: '11:00' },
];
const SCHEDULE = { timezone: 'America/Argentina/Buenos_Aires', slots: [...SLOTS, { day: 9, start: 'mal', end: 'formado' }], exceptions: [{ date: '2026-12-24', available: false, reason: 'Motivo privado de la excepción' }] };

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/users', (await import('../../server/routes/users.js')).default);
});

/** Las tres maneras de pedir un perfil público. */
const perfiles = async (u: any) => {
  const porId = await request(app).get(`/api/users/${u.id}`);
  const porUsuario = await request(app).get(`/api/users/u/${u.username}`);
  const completo = await request(app).get(`/api/users/${u.id}/profile`);
  return { porId: porId.body.user, porUsuario: porUsuario.body.user, completo: completo.body.data };
};

describe('horario disponible en el perfil público', () => {
  it('público: lo muestran las tres rutas, solo con los tramos válidos y sin las excepciones', async () => {
    const u: any = await crearUsuario({ role: 'doer', isAvailabilityPublic: true, availabilitySchedule: SCHEDULE });
    const { porId, porUsuario, completo } = await perfiles(u);
    for (const p of [porId, porUsuario, completo]) {
      expect(p.isAvailabilityPublic).toBe(true);
      expect(p.availabilitySchedule).toEqual({ timezone: 'America/Argentina/Buenos_Aires', slots: SLOTS });
      expect(JSON.stringify(p)).not.toMatch(/Motivo privado|exceptions/);
    }
  });

  it('privado: ninguna de las tres rutas manda el horario', async () => {
    const u: any = await crearUsuario({ role: 'doer', isAvailabilityPublic: false, availabilitySchedule: SCHEDULE });
    const { porId, porUsuario, completo } = await perfiles(u);
    for (const p of [porId, porUsuario, completo]) {
      expect(p.isAvailabilityPublic).toBe(false);
      expect(p.availabilitySchedule).toBeUndefined();
      expect(JSON.stringify(p)).not.toMatch(/Motivo privado|09:00/);
    }
  });

  it('sin horario cargado, público no inventa nada: lista vacía', async () => {
    const u: any = await crearUsuario({ role: 'doer', isAvailabilityPublic: true });
    const { porId } = await perfiles(u);
    expect(porId.availabilitySchedule).toEqual({ timezone: 'America/Argentina/Buenos_Aires', slots: [] });
  });
});
