import { describe, it, expect, beforeAll } from '@jest/globals';

/**
 * Spec 009, T8 (R7): el listado de los contratos que esperan en «Pagos a trabajadores» da exactamente los casos armados (los tres caminos por los
 * que un contrato espera), dice de cada uno si el dueño lo encuentra en la lista para marcarlo pagado, y no escribe nada.
 */
import { sequelize } from '../../server/config/database.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { listarPagosEnEspera009 } from '../../server/scripts/listarPagosEnEspera009.js';

const DIA = 86400000;

describe('009 T8 · los contratos que esperan el pago al trabajador', () => {
  const ids: Record<string, string> = {};
  beforeAll(async () => {
    const cliente = await crearUsuario({ role: 'client' });
    const trabajador = await crearUsuario({ role: 'worker' });
    const fin = new Date(Date.now() - 20 * DIA);
    const nuevo = async (nombre: string, over: any) => {
      const job = await crearTrabajo(cliente.id, { title: `Trabajo ${nombre}`, status: 'completed' });
      const c = await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, {
        startDate: new Date(fin.getTime() - 3600000), endDate: fin, status: 'completed', clientConfirmedAt: fin, price: 5000, ...over,
      });
      ids[nombre] = c.id;
      return c;
    };
    const pago = (contractId: string, status: string) => Payment.create({
      contractId, payerId: cliente.id, recipientId: trabajador.id, amount: 5000, currency: 'ARS', status, paymentType: 'contract_payment',
      paymentMethod: 'mercadopago', platformFee: 0, platformFeePercentage: 0, approvedAt: new Date(fin.getTime() - 30 * DIA),
    } as any);

    await nuevo('soloPendingPayout', { paymentStatus: 'pending_payout' });
    const conf = await nuevo('confirmadoParaPago', { paymentStatus: 'completed' });
    await pago(conf.id, 'confirmed_for_payout');
    const asiento = await nuevo('cobroPendiente', { paymentStatus: 'completed' });
    await BalanceTransaction.create({
      userId: trabajador.id, type: 'payment', amount: 5000, balanceBefore: 0, balanceAfter: 5000, description: 'Cobro', status: 'pending', relatedContractId: asiento.id,
    } as any);
    // Ya pagado (como lo deja T6): no espera nada.
    const pagado = await nuevo('yaPagado', { paymentStatus: 'completed' });
    await pago(pagado.id, 'completed');
  });

  it('da exactamente los tres que esperan, cada uno con por qué espera', async () => {
    const filas = await listarPagosEnEspera009(Object.values(ids));
    const porId = new Map(filas.map((f) => [f.contratoId, f]));
    expect([...porId.keys()].sort()).toEqual([ids.soloPendingPayout, ids.confirmadoParaPago, ids.cobroPendiente].sort());
    expect(porId.get(ids.soloPendingPayout)!.esperaPor).toEqual(['pending_payout']);
    expect(porId.get(ids.confirmadoParaPago)!.esperaPor).toEqual(['pago_confirmado_para_pagar']);
    expect(porId.get(ids.cobroPendiente)!.esperaPor).toEqual(['cobro_pendiente']);
    expect(porId.get(ids.confirmadoParaPago)!).toMatchObject({ trabajo: 'Trabajo confirmadoParaPago', enLaLista: true });
    // Cada fila dice si se encuentra en «Pagos a trabajadores» y, si no, por qué.
    for (const f of filas) expect(f.motivos.length).toBeGreaterThan(0);
  });

  it('no escribe nada', async () => {
    const leer = () => sequelize.query(
      `SELECT c.id, c.updated_at, c.payment_status, (SELECT json_agg(p.status ORDER BY p.id) FROM payments p WHERE p.contract_id = c.id) AS pagos,
              (SELECT json_agg(b.status ORDER BY b.id) FROM balance_transactions b WHERE b.related_contract_id = c.id) AS cobros
         FROM contracts c WHERE c.id IN (:ids) ORDER BY c.id`,
      { replacements: { ids: Object.values(ids) } },
    );
    const antes = await leer();
    await listarPagosEnEspera009(Object.values(ids));
    await listarPagosEnEspera009();
    expect(await leer()).toEqual(antes);
  });
});
