import { describe, it, expect, beforeAll } from '@jest/globals';

/**
 * Spec 009, T1: el script que mide los plazos cuenta bien y no escribe nada. Con contratos armados a propósito: uno sin diferencias, uno
 * que se tocó días después del fin (reclamo y liquidación de hoy más largos), uno con horas reales distintas y uno esperando el pago.
 */
import { sequelize } from '../../server/config/database.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';
import { medirPlazos009 } from '../../server/scripts/medirPlazos009.js';

const DIA = 86400000;

describe('009 T1 · medir los plazos de hoy', () => {
  const ids: string[] = [];
  beforeAll(async () => {
    const cliente = await crearUsuario({ role: 'client' });
    const trabajador = await crearUsuario({ role: 'worker' });
    const fin = new Date(Date.now() - 20 * DIA);
    const inicio = new Date(fin.getTime() - 4 * 3600000);
    const nuevo = async (over: any) => {
      const job = await crearTrabajo(cliente.id);
      const c = await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, { startDate: inicio, endDate: fin, status: 'completed', ...over });
      ids.push(c.id);
      return c;
    };
    const igual = await nuevo({ clientConfirmedAt: fin });
    const tocado = await nuevo({ clientConfirmedAt: new Date(fin.getTime() + 3 * DIA) });
    const conHoras = await nuevo({ clientConfirmedAt: fin, actualEndDate: new Date(fin.getTime() + 2 * DIA), proposedEndTime: new Date(fin.getTime() + 2 * DIA) });
    await nuevo({ clientConfirmedAt: fin, paymentStatus: 'pending_payout' });
    const flexible = await crearTrabajo(cliente.id, { endDateFlexible: true, endDate: null });
    ids.push((await crearContrato({ jobId: flexible.id, clientId: cliente.id, doerId: trabajador.id }, { startDate: inicio, endDate: fin, status: 'in_progress' })).id);
    // updated_at lo pone Sequelize: se fija a mano para simular cada caso.
    await sequelize.query(`UPDATE contracts SET updated_at = end_date WHERE id IN (:a)`, { replacements: { a: [igual.id, conHoras.id, ids[3]] } });
    await sequelize.query(`UPDATE contracts SET updated_at = end_date + interval '5 days' WHERE id = :t`, { replacements: { t: tocado.id } });
  });

  it('cuenta cada diferencia', async () => {
    const r = await medirPlazos009(ids);
    expect(r.terminados).toBe(4);
    expect(r.reclamoDistinto).toBe(1);
    expect(r.reclamoMasTarde).toBe(1);
    expect(r.reclamoMaxDiasDeMas).toBe(5);
    expect(r.liquidacionDistinta).toBe(1);
    expect(r.liquidacionMaxDiasDeMas).toBe(3);
    expect(r.finRealDistinto).toBe(1);
    expect(r.finRealDespuesDelPactado).toBe(1);
    expect(r.finPropuestoDistinto).toBe(1);
    expect(r.esperandoPendingPayout).toBe(1);
    expect(r.flexiblesSinFin).toBe(1);
  });

  it('no escribe nada', async () => {
    const antes = await sequelize.query(`SELECT id, updated_at FROM contracts WHERE id IN (:ids) ORDER BY id`, { replacements: { ids } });
    await medirPlazos009(ids);
    await medirPlazos009();
    const despues = await sequelize.query(`SELECT id, updated_at FROM contracts WHERE id IN (:ids) ORDER BY id`, { replacements: { ids } });
    expect(despues).toEqual(antes);
  });
});
