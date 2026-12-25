import { describe, it, expect, beforeAll, jest } from '@jest/globals';

/**
 * Spec 009, T8b: los contratos de varios lugares que quedaron en `pending_payout` (el panel no los deja marcar). Sin `--aplicar` solo lee; con
 * `--aplicar` cierra el estado de los que ya cobraron por saldo (sin mover plata), acredita los que nunca cobraron y no toca los dudosos.
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));

import { sequelize } from '../../server/config/database.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';
import { User } from '../../server/models/sql/User.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { cerrarEsperasDeVariosLugares009 } from '../../server/scripts/cerrarEsperasDeVariosLugares009.js';

const DIA = 86400000;

describe('009 T8b · cerrar las esperas de los trabajos de varios lugares', () => {
  const ids: Record<string, string> = {};
  const trabajadores: Record<string, any> = {};
  beforeAll(async () => {
    const cliente = await crearUsuario({ role: 'client' });
    const fin = new Date(Date.now() - 30 * DIA);
    const nuevo = async (nombre: string, lugares: number, credito: 'relacion' | 'metadata' | 'dos' | 'ninguno') => {
      const t = await crearUsuario({ role: 'worker', balanceArs: credito === 'ninguno' ? 0 : credito === 'dos' ? 10000 : 5000 });
      trabajadores[nombre] = t;
      const job = await crearTrabajo(cliente.id, { title: `Trabajo ${nombre}`, status: 'completed', maxWorkers: lugares, price: 5000 * lugares });
      const c = await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: t.id }, {
        startDate: new Date(fin.getTime() - 3600000), endDate: fin, status: 'completed', clientConfirmedAt: fin, price: 5000, paymentStatus: 'pending_payout',
      });
      ids[nombre] = c.id;
      const asiento = (extra: any) => BalanceTransaction.create({ userId: t.id, type: 'payment', amount: 5000, balanceBefore: 0, balanceAfter: 5000, description: 'Cobro', status: 'completed', ...extra } as any);
      if (credito === 'relacion') await asiento({ relatedContractId: c.id });
      if (credito === 'metadata') await asiento({ metadata: { contractId: c.id } });
      if (credito === 'dos') { await asiento({ relatedContractId: c.id }); await asiento({ relatedContractId: c.id, balanceBefore: 5000, balanceAfter: 10000 }); }
    };
    await nuevo('yaCobro', 3, 'relacion');
    await nuevo('yaCobroViejo', 3, 'metadata');
    await nuevo('nuncaCobro', 3, 'ninguno');
    await nuevo('dosVeces', 3, 'dos');
    await nuevo('unLugar', 1, 'ninguno');
  });

  const estado = async () => (await sequelize.query(
    `SELECT c.id, c.payment_status, u.balance_ars, (SELECT count(*) FROM balance_transactions b WHERE b.user_id = u.id) AS movimientos
       FROM contracts c JOIN users u ON u.id = c.doer_id WHERE c.id IN (:ids) ORDER BY c.id`,
    { replacements: { ids: Object.values(ids) } },
  ))[0];

  it('sin --aplicar: dice qué corresponde a cada uno y no escribe nada', async () => {
    const antes = await estado();
    const filas = await cerrarEsperasDeVariosLugares009({ soloContratos: Object.values(ids) });
    const accion = Object.fromEntries(filas.map((f) => [f.contratoId, f.accion]));
    expect(accion).toEqual({ [ids.yaCobro]: 'ya_cobro', [ids.yaCobroViejo]: 'ya_cobro', [ids.nuncaCobro]: 'acreditar', [ids.dosVeces]: 'revisar' });
    expect(filas.every((f) => !f.aplicado)).toBe(true);
    expect(await estado()).toEqual(antes);
  });

  it('con --aplicar: cierra sin mover plata, acredita al que nunca cobró y no toca el dudoso ni el de un lugar', async () => {
    await cerrarEsperasDeVariosLugares009({ aplicar: true, soloContratos: Object.values(ids) });
    const contrato = async (n: string) => String(((await sequelize.query(`SELECT payment_status FROM contracts WHERE id = :id`, { replacements: { id: ids[n] } }))[0][0] as any).payment_status);
    const saldo = async (n: string) => Number(((await User.findByPk(trabajadores[n].id)) as any).balanceArs);
    expect([await contrato('yaCobro'), await saldo('yaCobro')]).toEqual(['completed', 5000]);
    expect([await contrato('yaCobroViejo'), await saldo('yaCobroViejo')]).toEqual(['completed', 5000]);
    expect([await contrato('nuncaCobro'), await saldo('nuncaCobro')]).toEqual(['completed', 5000]);
    const credito: any = await BalanceTransaction.findOne({ where: { relatedContractId: ids.nuncaCobro, type: 'payment' } as any });
    // Terminó hace 30 días: ya pasaron los plazos, así que se acredita liquidado (sin fecha de espera), como haría un cierre de hoy.
    expect([credito.status, credito.metadata.disponibleDesde]).toEqual(['completed', undefined]);
    expect([await contrato('dosVeces'), await saldo('dosVeces')]).toEqual(['pending_payout', 10000]);
    expect([await contrato('unLugar'), await saldo('unLugar')]).toEqual(['pending_payout', 0]);
  });

  it('una segunda corrida no hace nada más (solo queda el dudoso)', async () => {
    const antes = await estado();
    const filas = await cerrarEsperasDeVariosLugares009({ aplicar: true, soloContratos: Object.values(ids) });
    expect(filas.map((f) => [f.contratoId, f.accion, f.aplicado])).toEqual([[ids.dosVeces, 'revisar', false]]);
    expect(await estado()).toEqual(antes);
  });
});
