import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';
import { Op } from 'sequelize';

/**
 * QA de staging (2026-12-21): «Métricas de usuarios» y «Métricas de contratos» del panel mostraban todo en 0 (Total Usuarios 0, contratos 0)
 * aunque el padrón tenía registros. No era un problema de datos: las dos rutas devolvían listas vacías fijas (`// TODO: implement…`).
 * Ahora cuentan de verdad: usuarios por rol y por verificación de identidad, altas por día del período, contratos del período por estado y
 * por día, valor promedio y comisión.
 */

jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

describe('métricas de usuarios y de contratos del panel (QA 2026-12-21)', () => {
  let app: Express;
  let equipo: any, cliente: any, trabajador: any, verificado: any;
  let trabajo: any, contrato: any;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const suma = (l: Array<{ count: number }>) => l.reduce((s, x) => s + Number(x.count), 0);

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/analytics', (await import('../../server/routes/admin/analytics.js')).default);
    equipo = await crearUsuario({ role: 'admin', adminRole: 'owner' });
    cliente = await crearUsuario({ role: 'client' });
    trabajador = await crearUsuario({ role: 'doer' });
    verificado = await crearUsuario({ role: 'doer', dniVerified: true });
    trabajo = await crearTrabajo(cliente.id, { status: 'in_progress', price: 8000 });
    contrato = await crearContrato({ jobId: trabajo.id, clientId: cliente.id, doerId: trabajador.id }, { price: 8000, totalPrice: 8000, commission: 800 });
  });

  afterAll(async () => {
    await Contract.destroy({ where: { id: contrato.id }, force: true } as any).catch(() => undefined);
    await Job.destroy({ where: { id: trabajo.id }, force: true }).catch(() => undefined);
    await User.destroy({ where: { id: [equipo.id, cliente.id, trabajador.id, verificado.id] }, force: true }).catch(() => undefined);
  });

  it('usuarios: el total, los verificados y las altas del período salen de la base', async () => {
    const r = await request(app).get('/api/admin/analytics/users?period=7d').set(con(equipo));

    expect(r.status).toBe(200);
    const d = r.body.data;
    expect(suma(d.usersByRole)).toBe(await User.count());
    expect(d.usersByRole.find((x: any) => x.clave === 'client')?.count).toBeGreaterThanOrEqual(1);
    expect(d.usersByVerification.find((x: any) => x.clave === 'verified')?.count).toBe(await User.count({ where: { dniVerified: true } }));
    expect(suma(d.usersByVerification)).toBe(await User.count());
    // Las cuatro cuentas de la prueba se crearon hoy: entran en las altas de la semana, con el día en formato AAAA-MM-DD.
    expect(suma(d.newUsers)).toBe(await User.count({ where: { createdAt: { [Op.gte]: new Date(Date.now() - 7 * 86_400_000) } } }));
    expect(suma(d.newUsers)).toBeGreaterThanOrEqual(4);
    expect(d.newUsers[0].clave).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('contratos: los del período por estado y por día, el valor promedio y la comisión', async () => {
    const r = await request(app).get('/api/admin/analytics/contracts?period=30d').set(con(equipo));

    expect(r.status).toBe(200);
    const d = r.body.data;
    const desde = { createdAt: { [Op.gte]: new Date(Date.now() - 30 * 86_400_000) } };
    expect(suma(d.contractsByStatus)).toBe(await Contract.count({ where: desde }));
    expect(d.contractsByStatus.find((x: any) => x.clave === 'in_progress')?.count).toBeGreaterThanOrEqual(1);
    expect(suma(d.contractsByDay)).toBe(await Contract.count({ where: desde }));
    expect(d.avgContractValue).toBeGreaterThan(0);
    const comision = Number(await Contract.sum('commission', { where: { ...desde, status: { [Op.ne]: 'cancelled' } } as any })) || 0;
    expect(d.totalRevenue).toBeCloseTo(comision, 2);
    expect(d.totalRevenue).toBeGreaterThanOrEqual(800);
  });
});
