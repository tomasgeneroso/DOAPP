import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';

/**
 * Spec 008, T10: la migración 20261216120000 marca como revisadas las publicaciones que ya estaban publicadas, para que la lista «sin
 * revisar» arranque vacía. Corre de verdad contra la base, ida y vuelta, y se puede repetir. No toca lo que espera pago o aprobación, ni las
 * canceladas, ni las que ya tenían revisor; y deja igual el momento de publicación que leen las métricas (`COALESCE(reviewed_at, created_at)`).
 */
import { Op } from 'sequelize';
import { sequelize } from '../../server/config/database.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { User } from '../../server/models/sql/User.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';
import { duenoDelEsquema } from '../helpers/ddl.js';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const migracion = require('../../migrations/20261216120000-publicaciones-revisadas.cjs');

describe('008 T10 · migración de publicaciones revisadas', () => {
  let cliente: any;
  let admin: any;
  const t: Record<string, any> = {};
  const ayer = new Date(Date.now() - 86_400_000);
  const releer = async () => {
    const filas = await Job.findAll({ where: { id: Object.values(t).map((x) => x.id) } });
    return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, filas.find((f) => f.id === v.id)!]));
  };
  const publicadoEn = async (id: string) => {
    const [[f]]: any = await sequelize.query('SELECT COALESCE(reviewed_at, created_at) AS m FROM jobs WHERE id = :id', { replacements: { id } });
    return new Date(f.m).getTime();
  };

  beforeAll(async () => {
    cliente = await crearUsuario();
    admin = await crearUsuario({ role: 'admin', adminRole: 'admin' });
    for (const status of ['open', 'in_progress', 'completed', 'paused', 'suspended', 'draft', 'pending_payment', 'pending_approval', 'cancelled']) {
      t[status] = await crearTrabajo(cliente.id, { status, reviewedAt: null, reviewedBy: null });
    }
    t.conRevisor = await crearTrabajo(cliente.id, { status: 'open', reviewedAt: ayer, reviewedBy: admin.id });
  });

  afterAll(async () => {
    try {
      await Job.destroy({ where: { clientId: cliente.id }, force: true });
      await User.destroy({ where: { id: [cliente.id, admin.id] }, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  it('ida: marca las publicadas, deja lo demás y no mueve el momento de publicación; repetir no cambia nada', async () => {
    const antes = await publicadoEn(t.open.id);
    const interfaz = { sequelize: duenoDelEsquema() };
    await migracion.up(interfaz);
    await migracion.up(interfaz);
    const j = await releer();

    for (const k of ['open', 'in_progress', 'completed', 'paused', 'suspended']) {
      expect(j[k].reviewedAt?.getTime()).toBe(j[k].createdAt.getTime());
      expect(j[k].reviewedBy ?? null).toBeNull();
    }
    for (const k of ['draft', 'pending_payment', 'pending_approval', 'cancelled']) expect(j[k].reviewedAt ?? null).toBeNull();
    expect(j.conRevisor.reviewedAt?.getTime()).toBe(ayer.getTime());
    expect(j.conRevisor.reviewedBy).toBe(admin.id);
    expect(await publicadoEn(t.open.id)).toBe(antes);

    // Criterio de T10: después de la ida, ninguna abierta queda «sin revisar».
    expect(await Job.count({ where: { status: 'open', reviewedAt: { [Op.is]: null } as any } })).toBe(0);
  });

  it('vuelta: deshace solo lo que hizo la ida', async () => {
    await migracion.down({ sequelize: duenoDelEsquema() });
    const j = await releer();
    for (const k of ['open', 'in_progress', 'completed', 'paused', 'suspended']) expect(j[k].reviewedAt ?? null).toBeNull();
    expect(j.conRevisor.reviewedAt?.getTime()).toBe(ayer.getTime());
    expect(j.conRevisor.reviewedBy).toBe(admin.id);
  });
});
