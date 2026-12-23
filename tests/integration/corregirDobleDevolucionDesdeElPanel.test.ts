import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Corregir una devolución duplicada desde el panel (pedido del dueño, 2026-12-21: «permitir corregir la doble devolución desde el admin,
 * rol owner y admin»). Antes solo se podía con `server/scripts/corregirDobleDevolucion.ts` en el servidor.
 *
 * - Ver la lista es una vista previa: no descuenta nada.
 * - Corregir descuenta el excedente de UNA publicación (la que se eligió), una sola vez aunque se toque dos veces a la vez, y deja rastro
 *   en la auditoría con quién lo hizo.
 * - Solo owner y admin; soporte ve la auditoría pero no corrige.
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: {} }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { AuditLog } from '../../server/models/sql/AuditLog.model.js';
import BalanceTransaction from '../../server/models/sql/BalanceTransaction.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('corregir la devolución duplicada desde el panel', () => {
  let app: Express;
  let owner: any, admin: any, soporte: any, cliente: any, trabajo: any, otro: any;
  const PAGO = '22222222-3333-4444-5555-666666666666';
  const OTRO_PAGO = '33333333-4444-5555-6666-777777777777';
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const saldo = async () => Number(((await User.findByPk(cliente.id, { attributes: ['balanceArs'] })) as any).balanceArs) || 0;
  const URL = '/api/admin/hubs/devoluciones-duplicadas';

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/hubs', (await import('../../server/routes/admin/hubs.js')).default);
    owner = await crearUsuario({ role: 'admin', adminRole: 'owner' });
    admin = await crearUsuario({ role: 'admin', adminRole: 'admin' });
    soporte = await crearUsuario({ role: 'admin', adminRole: 'support' });
    cliente = await crearUsuario({ role: 'client' });
    trabajo = await crearTrabajo(cliente.id, { status: 'cancelled', title: 'devuelta dos veces' });
    otro = await crearTrabajo(cliente.id, { status: 'cancelled', title: 'otra devuelta dos veces' });
    const { acreditarSaldo } = await import('../../server/services/quotePayment.js');
    for (const [t, pago, monto] of [[trabajo, PAGO, 4000], [otro, OTRO_PAGO, 1500]] as const) {
      const meta = { origen: 'cancelacion', reason: 'job_cancelled_sin_trabajador', jobId: String(t.id), pagoId: pago };
      await acreditarSaldo(String(cliente.id), monto, `Saldo a favor por cancelación de "${t.title}"`, { relatedModel: 'Job', relatedId: t.id, tipo: 'refund', metadata: meta });
      await acreditarSaldo(String(cliente.id), monto, `Saldo a favor por cancelación de "${t.title}"`, { relatedModel: 'Job', relatedId: t.id, tipo: 'refund', metadata: meta });
    }
  });

  afterAll(async () => {
    try {
      await BalanceTransaction.destroy({ where: { userId: cliente.id }, force: true } as any);
      await Job.destroy({ where: { id: [trabajo.id, otro.id] }, force: true });
      await User.destroy({ where: { id: [owner.id, admin.id, soporte.id, cliente.id] }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  it('la lista muestra cada publicación con su excedente y no descuenta nada', async () => {
    const r = await request(app).get(URL).set(con(admin));
    expect(r.status).toBe(200);
    const mia = r.body.data.find((x: any) => x.jobId === String(trabajo.id));
    expect(mia).toMatchObject({ pagoId: PAGO, excedente: 4000, devoluciones: 2, estado: 'vista_previa', titulo: 'devuelta dos veces', userId: String(cliente.id) });
    expect(await saldo()).toBe(11000);
  });

  it('super_admin entra a la auditoría (el menú se la muestra), pero corregir sigue siendo de owner y admin', async () => {
    const superAdmin = await crearUsuario({ role: 'admin', adminRole: 'super_admin' });
    try {
      expect((await request(app).get('/api/admin/hubs/auditoria-saldos').set(con(superAdmin))).status).toBe(200);
      expect((await request(app).post(`${URL}/corregir`).set(con(superAdmin)).send({ jobId: trabajo.id, pagoId: PAGO })).status).toBe(403);
      expect(await saldo()).toBe(11000);
    } finally {
      await User.destroy({ where: { id: superAdmin.id }, force: true });
    }
  });

  it('soporte ni nadie sin rol puede corregir', async () => {
    const s = await request(app).post(`${URL}/corregir`).set(con(soporte)).send({ jobId: trabajo.id, pagoId: PAGO });
    expect(s.status).toBe(403);
    expect(await saldo()).toBe(11000);
  });

  it('el admin corrige SOLO la publicación elegida, una vez aunque toque dos veces a la vez, y queda en la auditoría', async () => {
    const [a, b] = await Promise.all([
      request(app).post(`${URL}/corregir`).set(con(admin)).send({ jobId: trabajo.id, pagoId: PAGO }),
      request(app).post(`${URL}/corregir`).set(con(admin)).send({ jobId: trabajo.id, pagoId: PAGO }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect([a.body.estado, b.body.estado].sort()).toEqual(['corregida', 'ya_corregida']);
    expect(await saldo()).toBe(7000); // 11000 − 4000; la otra publicación no se tocó

    const ajuste: any = await BalanceTransaction.findOne({ where: { userId: cliente.id, type: 'adjustment', metadata: { jobId: String(trabajo.id) } } as any });
    expect(ajuste.metadata).toMatchObject({ origen: 'correccion_doble_devolucion', corregidaPor: String(admin.id) });

    const rastro: any = await AuditLog.findOne({ where: { action: 'balance.correccion_doble_devolucion', targetId: String(trabajo.id) } as any });
    expect(rastro).toBeTruthy();
    expect(String(rastro.performedBy)).toBe(String(admin.id));

    const lista = await request(app).get(URL).set(con(owner));
    expect(lista.body.data.find((x: any) => x.jobId === String(trabajo.id))?.estado).toBe('ya_corregida');
    expect(lista.body.data.find((x: any) => x.jobId === String(otro.id))?.estado).toBe('vista_previa');
  });

  it('el owner también puede, y una publicación sin devolución duplicada da 404', async () => {
    const r = await request(app).post(`${URL}/corregir`).set(con(owner)).send({ jobId: otro.id, pagoId: OTRO_PAGO });
    expect(r.status).toBe(200);
    expect(await saldo()).toBe(5500);
    const nada = await request(app).post(`${URL}/corregir`).set(con(owner)).send({ jobId: otro.id, pagoId: PAGO });
    expect(nada.status).toBe(404);
  });

  it('si la publicación ya no está en la base, igual muestra a quién se le devolvió y su saldo de verdad (antes: «» y $0)', async () => {
    // Hallazgo del dueño en staging (2026-12-23): la fila salía sin título ni correo, con «saldo actual: $0,00 · el saldo no alcanza».
    const otroCliente = await crearUsuario({ role: 'client' });
    const borrada = await crearTrabajo(otroCliente.id, { status: 'cancelled', title: 'publicación borrada' });
    const PAGO_BORRADA = '44444444-5555-6666-7777-888888888888';
    try {
      const { acreditarSaldo } = await import('../../server/services/quotePayment.js');
      const meta = { origen: 'cancelacion', reason: 'job_cancelled_sin_trabajador', jobId: String(borrada.id), pagoId: PAGO_BORRADA };
      for (let i = 0; i < 2; i++) {
        await acreditarSaldo(String(otroCliente.id), 2500, 'Saldo a favor por cancelación', { relatedModel: 'Job', relatedId: borrada.id, tipo: 'refund', metadata: meta });
      }
      await Job.destroy({ where: { id: borrada.id }, force: true });

      const r = await request(app).get(URL).set(con(admin));
      const fila = r.body.data.find((x: any) => x.jobId === String(borrada.id));
      expect(fila).toMatchObject({ excedente: 2500, devoluciones: 2, userId: String(otroCliente.id), email: otroCliente.email, saldo: 5000 });
      expect(fila.titulo).toBeTruthy();

      // Y se puede corregir: el saldo alcanza.
      const c = await request(app).post(`${URL}/corregir`).set(con(owner)).send({ jobId: borrada.id, pagoId: PAGO_BORRADA });
      expect(c.status).toBe(200);
      expect(Number(((await User.findByPk(otroCliente.id, { attributes: ['balanceArs'] })) as any).balanceArs)).toBe(2500);
    } finally {
      await BalanceTransaction.destroy({ where: { userId: otroCliente.id }, force: true } as any);
      await User.destroy({ where: { id: otroCliente.id }, force: true });
    }
  });
});
