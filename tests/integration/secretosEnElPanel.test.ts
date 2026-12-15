import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { crearUsuario } from '../helpers/fixtures.js';
import { SECRETOS_DE_USUARIO } from '../../server/utils/secretosDeUsuario.js';

/**
 * El panel de administración no devuelve los secretos de las personas (lista de salida a producción, 2026-12-15): en staging, /api/admin/users
 * devolvía el `verificationToken` de cada una, con el que se confirma el correo de otra cuenta.
 */
describe('el panel de administración no devuelve secretos de las personas', () => {
  let app: Express;
  let dueno: any;
  let persona: any;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const MARCAS = ['token-de-confirmacion-qa', '987654'];

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/users', (await import('../../server/routes/admin/users.js')).default);
    dueno = await crearUsuario({ role: 'admin', adminRole: 'owner' });
    persona = await crearUsuario({ role: 'client', name: 'Persona Sinconfirmar' });
    await User.update(
      { verificationToken: MARCAS[0], verificationTokenExpiry: new Date(Date.now() + 86_400_000), phoneVerificationCode: MARCAS[1] } as any,
      { where: { id: persona.id } },
    );
  });

  afterAll(async () => {
    await User.destroy({ where: { id: [dueno.id, persona.id] }, force: true }).catch(() => undefined);
  });

  for (const ruta of ['/api/admin/users?search=Sinconfirmar', '/api/admin/users/:id', '/api/admin/users/:id/profile-detail']) {
    it(`${ruta}: sin token ni código de confirmación`, async () => {
      const r = await request(app).get(ruta.replace(':id', String(persona.id))).set(con(dueno));
      expect(r.status).toBe(200);
      const texto = JSON.stringify(r.body);
      // la persona está en la respuesta (si no, la prueba no probaría nada)
      expect(texto).toContain(String(persona.id));
      for (const m of MARCAS) expect(texto).not.toContain(m);
      for (const campo of SECRETOS_DE_USUARIO) expect(texto).not.toContain(`"${campo}":"`);
    });
  }
});
