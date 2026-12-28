import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';

/**
 * Spec 009, T27 (R5: «al entrar»): una cuenta con otra versión de los Términos, o sin ninguna (las de antes de esta tarea), recibe 428 `TERMINOS_NUEVOS`
 * en cualquier ruta de usuario. Puede ver su sesión, aceptar, cerrar sesión, escribirle a soporte y usar el panel. Acepta y sigue. Las cuentas nuevas
 * nacen con la versión vigente. La migración sube, baja y se repite.
 */
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: { sendToUser: async () => undefined } }));

import { sequelize } from '../../server/config/database.js';
import { User } from '../../server/models/sql/User.model.js';
import { UserMoment } from '../../server/models/sql/UserMoment.model.js';
import { VERSION_DE_LOS_TERMINOS } from '../../shared/legal/version.js';
import { cambioVigente, claveDelCambio } from '../../shared/legal/cambiosDePoliticas.js';
import { duenoDelEsquema } from '../helpers/ddl.js';
import { crearUsuario } from '../helpers/fixtures.js';

const migracion = require('../../migrations/20261228120000-version-de-los-terminos.cjs');
const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

describe('009 T27 · aceptar la versión nueva de los Términos al entrar', () => {
  let app: Express;
  const antes = process.env.CLAVE_DE_PANEL_EN_PRUEBAS;

  beforeAll(async () => {
    process.env.CLAVE_DE_PANEL_EN_PRUEBAS = 'si';
    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/auth', (await import('../../server/routes/auth.js')).default);
    app.use('/api/balance', (await import('../../server/routes/balance.js')).default);
    app.use('/api/tickets', (await import('../../server/routes/tickets.js')).default);
    app.use('/api/clave-de-panel', (await import('../../server/routes/claveDePanel.js')).default);
    app.use('/api/admin/tickets', (await import('../../server/routes/admin/tickets.js')).default);
  });
  afterAll(() => {
    if (antes === undefined) delete process.env.CLAVE_DE_PANEL_EN_PRUEBAS;
    else process.env.CLAVE_DE_PANEL_EN_PRUEBAS = antes;
  });

  /** Una cuenta de antes de esta tarea: sin versión guardada. */
  const cuentaVieja = async (extra: Record<string, unknown> = {}) => {
    const u: any = await crearUsuario(extra);
    await sequelize.query('UPDATE users SET terms_version = NULL WHERE id = :id', { replacements: { id: u.id } });
    return u;
  };

  it('la migración baja, sube y se repite; las cuentas nuevas nacen con la versión vigente', async () => {
    const interfaz = { sequelize: duenoDelEsquema() };
    const columna = async () => ((await sequelize.query(
      "SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'terms_version'",
    ))[0] as any[]).length;
    await migracion.down(interfaz);
    expect(await columna()).toBe(0);
    await migracion.up(interfaz);
    await migracion.up(interfaz);
    expect(await columna()).toBe(1);
    const nueva: any = await crearUsuario();
    expect((await User.findByPk(nueva.id) as any).termsVersion).toBe(VERSION_DE_LOS_TERMINOS);
    expect((await request(app).get('/api/balance').set(como(nueva))).status).toBe(200);
  });

  it('sin la versión vigente: 428 en las rutas de usuario, y /me dice que falta aceptar', async () => {
    const vieja = await cuentaVieja();
    const r = await request(app).get('/api/balance').set(como(vieja));
    expect(r.status).toBe(428);
    expect(r.body).toMatchObject({ code: 'TERMINOS_NUEVOS', version: VERSION_DE_LOS_TERMINOS, pantalla: '/aceptar-terminos' });
    expect(r.body.message).toMatch(/Actualizamos los Términos/);
    expect((await request(app).post('/api/balance/withdraw').set(como(vieja)).send({ amount: 100 })).status).toBe(428);

    const me = await request(app).get('/api/auth/me').set(como(vieja));
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ debeAceptarTerminos: true, termsVersion: null });

    // Una versión vieja guardada cuenta igual que ninguna.
    await sequelize.query("UPDATE users SET terms_version = '2026-01-01' WHERE id = :id", { replacements: { id: vieja.id } });
    expect((await request(app).get('/api/balance').set(como(vieja))).status).toBe(428);
  });

  it('sin aceptar puede escribirle a soporte y cerrar sesión', async () => {
    const vieja = await cuentaVieja();
    const t = await request(app).post('/api/tickets').set(como(vieja)).send({ subject: 'Consulta sobre los términos', category: 'support', message: '¿Qué cambió en el retiro?' });
    expect(t.status).not.toBe(428);
    expect((await request(app).get('/api/tickets').set(como(vieja))).status).toBe(200);
    expect((await request(app).post('/api/auth/logout').set(como(vieja))).status).not.toBe(428);
  });

  it('acepta la versión vigente y sigue: guarda la versión, la fecha y el cartel del cambio como visto', async () => {
    const vieja = await cuentaVieja();
    const otra = await request(app).post('/api/auth/aceptar-terminos').set(como(vieja)).send({ version: '2020-01-01' });
    expect([otra.status, otra.body.code]).toEqual([409, 'VERSION_DISTINTA']);
    expect((await request(app).get('/api/balance').set(como(vieja))).status).toBe(428);

    const ok = await request(app).post('/api/auth/aceptar-terminos').set(como(vieja)).send({ version: VERSION_DE_LOS_TERMINOS });
    expect(ok.status).toBe(200);
    const u: any = await User.findByPk(vieja.id);
    expect(u.termsVersion).toBe(VERSION_DE_LOS_TERMINOS);
    expect(u.termsAccepted).toBe(true);
    expect(Date.now() - new Date(u.termsAcceptedAt).getTime()).toBeLessThan(60_000);
    expect(await UserMoment.count({ where: { userId: vieja.id, momentKey: claveDelCambio(cambioVigente().version) } as any })).toBe(1);

    expect((await request(app).get('/api/balance').set(como(vieja))).status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(como(vieja))).body.user.debeAceptarTerminos).toBe(false);
  });

  it('el panel del equipo no se frena: con la clave de panel abierta y sin aceptar, el panel responde', async () => {
    const soporte = await cuentaVieja({ adminRole: 'support' });
    const clave = (await request(app).post('/api/clave-de-panel/crear').set(como(soporte)).send({ contrasena: 'password123' })).body.data.clave as string;
    const abierta = await request(app).post('/api/clave-de-panel/abrir').set(como(soporte)).send({ clave });
    const cookie = ([] as string[]).concat(abierta.headers['set-cookie'] || []).find((c) => c.startsWith('panel='))!.split(';')[0];
    const panel = await request(app).get('/api/admin/tickets').set(como(soporte)).set('Cookie', cookie);
    expect(panel.status).toBe(200);
    // Como usuario, la misma persona sí tiene que aceptar.
    expect((await request(app).get('/api/balance').set(como(soporte))).status).toBe(428);
  });
});
