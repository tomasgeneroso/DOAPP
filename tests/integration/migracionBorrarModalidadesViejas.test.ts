import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';

/**
 * Spec 008, T17: la migración 20261217100000 borra `jobs.pricing_mode`, `jobs.payment_mode` y `contracts.payment_mode`. Corre de verdad contra la
 * base, ida y vuelta:
 *   - con una publicación a cotizar sembrada, se niega con un mensaje claro y no cambia nada;
 *   - sin datos viejos, borra las tres y se puede repetir;
 *   - el código sigue andando sin las columnas (crear un trabajo y un contrato), y el esquema al arrancar NO las vuelve a crear;
 *   - `down` las recrea con su valor de siempre.
 */
import { sequelize } from '../../server/config/database.js';
import { ensureCriticalSchema, STATEMENTS } from '../../server/config/ensureSchema.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { User } from '../../server/models/sql/User.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';
import { duenoDelEsquema } from '../helpers/ddl.js';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migracion = require('../../migrations/20261217100000-borrar-modalidades-viejas.cjs');

const columnas = async (): Promise<string[]> => {
  const [filas]: any = await sequelize.query(
    `SELECT table_name || '.' || column_name AS c FROM information_schema.columns
     WHERE table_schema = current_schema() AND ((table_name = 'jobs' AND column_name IN ('pricing_mode', 'payment_mode')) OR (table_name = 'contracts' AND column_name = 'payment_mode'))
     ORDER BY 1`,
  );
  return filas.map((f: any) => f.c);
};

describe('008 T17 · borrar las columnas de las modalidades viejas', () => {
  const interfaz = { sequelize: duenoDelEsquema() };
  let cliente: any;
  let trabajador: any;

  beforeAll(async () => {
    // Se arranca con las columnas puestas (como está producción hoy).
    await migracion.down(interfaz);
    cliente = await crearUsuario();
    trabajador = await crearUsuario({ role: 'doer' });
  });

  afterAll(async () => {
    try {
      await Contract.destroy({ where: { clientId: cliente.id } as any, force: true });
      await Job.destroy({ where: { clientId: cliente.id }, force: true });
      await User.destroy({ where: { id: [cliente.id, trabajador.id] }, force: true });
      // La base de pruebas queda como queda producción después del despliegue: sin las columnas.
      await migracion.up(interfaz);
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  it('con una publicación a cotizar, se niega con un mensaje claro y no cambia nada', async () => {
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'open' });
    await interfaz.sequelize.query(`UPDATE jobs SET pricing_mode = 'quote' WHERE id = :id`, { replacements: { id: trabajo.id } });

    await expect(migracion.up(interfaz)).rejects.toThrow(/quedan 1 publicaciones a cotizar/);
    expect(await columnas()).toEqual(['contracts.payment_mode', 'jobs.payment_mode', 'jobs.pricing_mode']);

    await interfaz.sequelize.query(`UPDATE jobs SET pricing_mode = 'fixed' WHERE id = :id`, { replacements: { id: trabajo.id } });
  });

  it('con un contrato de pago al terminar, también se niega', async () => {
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'in_progress' });
    const contrato: any = await Contract.create({
      jobId: trabajo.id, clientId: cliente.id, doerId: trabajador.id, type: 'trabajo', price: 1000, totalPrice: 1000,
      startDate: new Date(Date.now() + 86_400_000), endDate: new Date(Date.now() + 2 * 86_400_000), status: 'accepted',
    } as any);
    await interfaz.sequelize.query(`UPDATE contracts SET payment_mode = 'on_completion' WHERE id = :id`, { replacements: { id: contrato.id } });

    await expect(migracion.up(interfaz)).rejects.toThrow(/1 contratos con pago al terminar/);
    expect(await columnas()).toHaveLength(3);

    await interfaz.sequelize.query(`UPDATE contracts SET payment_mode = 'escrow' WHERE id = :id`, { replacements: { id: contrato.id } });
  });

  it('sin datos viejos borra las tres; repetir no falla', async () => {
    await migracion.up(interfaz);
    expect(await columnas()).toEqual([]);
    await migracion.up(interfaz);
    expect(await columnas()).toEqual([]);
  });

  it('el código anda sin las columnas: se crea un trabajo y un contrato, y se leen', async () => {
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'open' });
    const contrato: any = await Contract.create({
      jobId: trabajo.id, clientId: cliente.id, doerId: trabajador.id, type: 'trabajo', price: 2000, totalPrice: 2000,
      startDate: new Date(Date.now() + 86_400_000), endDate: new Date(Date.now() + 2 * 86_400_000), status: 'pending',
    } as any);
    expect((await Job.findByPk(trabajo.id))?.id).toBe(trabajo.id);
    expect((await Contract.findByPk(contrato.id))?.id).toBe(contrato.id);
  });

  it('el esquema al arrancar NO las vuelve a crear, ni agrega «on_completion» al tipo de pago', async () => {
    const texto = STATEMENTS.map((s) => `${s.label}\n${s.sql}`).join('\n');
    expect(texto).not.toMatch(/pricing_mode|payment_mode|on_completion/);
    await ensureCriticalSchema(interfaz.sequelize as any);
    expect(await columnas()).toEqual([]);
  });

  it('down las vuelve a crear con su valor de siempre', async () => {
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'open' });
    await migracion.down(interfaz);
    expect(await columnas()).toEqual(['contracts.payment_mode', 'jobs.payment_mode', 'jobs.pricing_mode']);
    const [[f]]: any = await sequelize.query('SELECT pricing_mode, payment_mode FROM jobs WHERE id = :id', { replacements: { id: trabajo.id } });
    expect(f).toEqual({ pricing_mode: 'fixed', payment_mode: 'escrow' });
  });
});
