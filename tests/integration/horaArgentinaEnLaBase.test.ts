import { describe, it, expect, afterAll } from '@jest/globals';
import { QueryTypes } from 'sequelize';

/**
 * La base cuenta los días en hora argentina y guardar una fecha no mueve el instante (pedido del dueño, 2026-12-01).
 */
import { sequelize } from '../../server/config/database.js';
import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('la base en hora argentina', () => {
  let persona: any;
  const trabajos: string[] = [];

  afterAll(async () => {
    try {
      await Job.destroy({ where: { id: trabajos }, force: true });
      if (persona) await User.destroy({ where: { id: persona.id }, force: true });
    } catch { /* la limpieza no puede hacer fallar la prueba */ }
  });

  it('la sesión de la base está en hora argentina', async () => {
    const [fila] = (await sequelize.query('SHOW timezone', { type: QueryTypes.SELECT })) as any[];
    expect(fila.TimeZone).toBe('America/Argentina/Buenos_Aires');
  });

  it('las 22:30 del 29 en Argentina cuentan como el día 29, y de noviembre', async () => {
    const [fila] = (await sequelize.query(
      `SELECT (CAST('2026-11-30T01:30:00Z' AS timestamptz))::date::text AS dia, to_char(date_trunc('month', CAST('2026-12-01T01:30:00Z' AS timestamptz)), 'YYYY-MM') AS mes`,
      { type: QueryTypes.SELECT },
    )) as any[];
    expect(fila).toEqual({ dia: '2026-11-29', mes: '2026-11' });
  });

  it('guardar y leer una fecha devuelve el mismo instante, y buscar por él lo encuentra', async () => {
    persona = await crearUsuario({ role: 'client' });
    const inicio = new Date('2027-03-10T01:30:00.000Z');
    const t = await crearTrabajo(persona.id, { startDate: inicio, endDate: new Date('2027-03-10T03:00:00.000Z') });
    trabajos.push(t.id);
    const leido: any = await Job.findByPk(t.id);
    expect(new Date(leido.startDate).toISOString()).toBe(inicio.toISOString());
    expect(await Job.count({ where: { id: t.id, startDate: inicio } })).toBe(1);
    // Y en la base, ese instante es el 9 de marzo a las 22:30 de acá.
    const [fila] = (await sequelize.query(`SELECT to_char(start_date, 'YYYY-MM-DD HH24:MI') AS texto FROM jobs WHERE id = :id`, { replacements: { id: t.id }, type: QueryTypes.SELECT })) as any[];
    expect(fila.texto).toBe('2027-03-09 22:30');
  });
});
