import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 009, T7: el saldo muestra lo que está «a liquidar» (con su contrato y la fecha en que se liquida) y lo disponible para retirar. Ya no existe el
 * cobro de un trabajo fuera del saldo ni su pedido: los nombres viejos quedan en cero hasta que la app del celular se adapte (T26).
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: { sendToUser: async () => undefined } }));

import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';

const H = 3_600_000;

describe('009 T7 · el saldo: a liquidar y disponible', () => {
  let app: Express;
  let cliente: any, trabajador: any, contrato: any;
  const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/contracts', (await import('../../server/routes/contracts.js')).default);
    app.use('/api/balance', (await import('../../server/routes/balance.js')).default);
    cliente = await crearUsuario({ role: 'client' });
    trabajador = await crearUsuario({ role: 'worker', dniVerified: true });
    const job = await crearTrabajo(cliente.id, { status: 'in_progress', price: 5000, maxWorkers: 1 });
    const fin = new Date(Date.now() - H);
    contrato = await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, {
      status: 'awaiting_confirmation', paymentStatus: 'escrow', price: 5000, startDate: new Date(fin.getTime() - 5 * H), endDate: fin,
      awaitingConfirmationAt: fin, doerConfirmed: true, doerConfirmedAt: fin,
    });
    expect((await request(app).post(`/api/contracts/${contrato.id}/confirm`).set(como(cliente)).send({})).status).toBeLessThan(300);
  });

  it('GET /api/balance: lo cobrado figura a liquidar, con su contrato y la fecha, y no disponible', async () => {
    const r = await request(app).get('/api/balance').set(como(trabajador));
    expect(r.status).toBe(200);
    const cobro: any = await BalanceTransaction.findOne({ where: { relatedContractId: contrato.id, type: 'payment' } as any });
    expect(r.body.aLiquidar).toEqual([{ monto: 5000, contrato: expect.objectContaining({ id: contrato.id }), liquidaEl: new Date(cobro.metadata.disponibleDesde).toISOString() }]);
    expect(r.body.disponibleParaRetirar).toBe(0);
    expect(Number(r.body.balance)).toBe(5000);
  });

  it('los nombres viejos del cobro fuera del saldo quedan en cero y no hay tarjetas de ese tipo', async () => {
    const r = await request(app).get('/api/balance').set(como(trabajador));
    expect([r.body.cobroDelTrabajoEnEspera, r.body.cobroDelTrabajoLiberado, r.body.cobroDelTrabajoPedido]).toEqual([0, 0, 0]);
    expect((r.body.cobrosPendientes as any[]).filter((c) => c.tipo === 'cobro_del_trabajo')).toEqual([]);
  });

  it('el pedido de cobro ya no existe (R6)', async () => {
    const r = await request(app).post('/api/balance/request-payout').set(como(trabajador)).send({ contractId: contrato.id });
    // El 404 de Express (ninguna ruta lo atiende), no el «no encontrado» de una ruta viva.
    expect([r.status, r.body?.success, r.body?.code]).toEqual([404, undefined, undefined]);
  });
});
