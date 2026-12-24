import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 009, T6: al terminar un contrato, el cobro de quien trabajó se acredita en su saldo, de uno o de varios lugares, por los dos caminos
 * (las dos partes confirman, y la confirmación automática). Queda con su fecha de liquidación y no se puede retirar antes; el pago del contrato
 * pasa a `completed`; terminar dos veces no acredita dos veces.
 */
const mockCron: { corrida: null | (() => Promise<void>) } = { corrida: null };
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: (_e: string, fn: () => Promise<void>) => { mockCron.corrida = fn; } } }));
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: { sendToUser: async () => undefined } }));

import { User } from '../../server/models/sql/User.model.js';
import Payment from '../../server/models/sql/Payment.model.js';
import { WithdrawalRequest } from '../../server/models/sql/WithdrawalRequest.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';
import { saldoRetirable } from '../../server/services/liberacionDeSaldo.js';

const H = 3_600_000;

describe('009 T6 · el cobro va al saldo con su fecha', () => {
  let app: Express;
  let cliente: any;
  const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/contracts', (await import('../../server/routes/contracts.js')).default);
    app.use('/api/balance', (await import('../../server/routes/balance.js')).default);
    cliente = await crearUsuario({ role: 'client' });
  });

  const contrato = async (lugares: number, over: Record<string, unknown> = {}) => {
    const trabajador = await crearUsuario({
      role: 'worker', dniVerified: true, bankingInfo: { accountHolder: 'Persona de Prueba', bankName: 'Banco de Prueba', cbu: '0170099220000067797370' },
      bankingInfoUpdatedAt: new Date(Date.now() - 48 * H),
    });
    const job = await crearTrabajo(cliente.id, { status: 'in_progress', price: 5000 * lugares, maxWorkers: lugares });
    const fin = new Date(Date.now() - H);
    const c = await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, {
      status: 'awaiting_confirmation', paymentStatus: 'escrow', price: 5000, startDate: new Date(fin.getTime() - 5 * H), endDate: fin,
      awaitingConfirmationAt: new Date(fin.getTime() - 30 * H), doerConfirmed: true, doerConfirmedAt: fin, ...over,
    });
    await Payment.create({
      contractId: c.id, payerId: cliente.id, recipientId: trabajador.id, amount: 5000, currency: 'ARS', status: 'held_escrow', paymentType: 'contract_payment',
      paymentMethod: 'mercadopago', platformFee: 0, platformFeePercentage: 0, approvedAt: new Date(fin.getTime() - 30 * 24 * H),
    } as any);
    return { c, trabajador };
  };
  const cobros = (c: any) => BalanceTransaction.findAll({ where: { relatedContractId: c.id, type: 'payment' } as any });

  const revisar = async (c: any, trabajador: any) => {
    const lineas: any[] = await cobros(c);
    expect(lineas.map((l) => [l.status, Number(l.amount)])).toEqual([['completed', 5000]]);
    const desde = new Date(lineas[0].metadata.disponibleDesde);
    expect(desde.getTime()).toBeGreaterThan(Date.now() + 6 * 24 * H);
    const u: any = await User.findByPk(trabajador.id);
    expect(Number(u.balanceArs)).toBe(5000);
    // Está en su saldo, pero no se puede retirar hasta la fecha: el pedido de retiro se rechaza y no crea nada.
    expect((await saldoRetirable(String(trabajador.id), 5000)).disponible).toBe(0);
    const retiro = await request(app).post('/api/balance/withdraw').set(como(trabajador)).send({ aceptaCostoPasarela: true });
    expect(retiro.status).toBe(400);
    expect(await WithdrawalRequest.count({ where: { userId: trabajador.id } as any })).toBe(0);
    expect((await Payment.findAll({ where: { contractId: c.id } as any })).map((x: any) => String(x.status))).toEqual(['completed']);
    expect(String(((await Contract.findByPk(c.id)) as any).paymentStatus)).toBe('completed');
  };

  for (const lugares of [1, 3]) {
    it(`${lugares} lugar(es), confirmando las dos partes`, async () => {
      const { c, trabajador } = await contrato(lugares);
      const r = await request(app).post(`/api/contracts/${c.id}/confirm`).set(como(cliente)).send({});
      expect(r.status).toBeLessThan(300);
      await revisar(c, trabajador);
    });

    it(`${lugares} lugar(es), con la confirmación automática (y dos corridas no acreditan dos veces)`, async () => {
      const { c, trabajador } = await contrato(lugares, { doerConfirmed: false, doerConfirmedAt: null });
      const { startAutoConfirmContractsJob } = await import('../../server/jobs/autoConfirmContracts.js');
      startAutoConfirmContractsJob();
      await mockCron.corrida!();
      await mockCron.corrida!();
      await revisar(c, trabajador);
    });
  }
});
