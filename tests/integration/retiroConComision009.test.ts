import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 009, T20: el retiro cobra la comisión de la transferencia (Mercado Pago 0, otro banco 1,2 %), no tiene mínimo (C5) y no tiene ningún
 * parámetro que lo adelante. Lo que todavía espera (su fecha o un reclamo) no sale, lo pida quien lo pida.
 */
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => undefined }) }));

import { User } from '../../server/models/sql/User.model.js';
import { WithdrawalRequest } from '../../server/models/sql/WithdrawalRequest.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { conSistema } from '../../server/db/contextoRls.js';
import { acreditarSaldo } from '../../server/services/quotePayment.js';
import { crearUsuario, crearTrabajo, crearContrato, crearDisputa } from '../helpers/fixtures.js';
import { COMISION_RETIRO_A_BANCO } from '../../shared/pagos/comisionDelRetiro.js';

const CBU_MP = '0000003100012345678901';
const CBU_BANCO = '0110099220000067797370';
const DIA = 86_400_000;

describe('retiro con comisión, sin mínimo y sin atajos (009 T20)', () => {
  let app: Express;
  const equipo: Record<string, any> = {};
  const creados: string[] = [];
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const mp = { accountHolder: 'Persona de Prueba', bankName: 'Mercado Pago', cbu: CBU_MP, accountType: 'savings' };
  const banco = { accountHolder: 'Persona de Prueba', bankName: 'Banco Nación', cbu: CBU_BANCO, accountType: 'savings' };

  const persona = async (cuenta = mp): Promise<any> => {
    const u: any = await crearUsuario({ role: 'doer', dniVerified: true, bankingInfo: { accountHolder: cuenta.accountHolder, bankName: cuenta.bankName, cbu: cuenta.cbu }, bankingInfoUpdatedAt: new Date(Date.now() - 48 * 3_600_000) });
    creados.push(u.id);
    return u;
  };
  const acreditar = (u: any, monto: number, metadata: Record<string, unknown> = {}) =>
    conSistema(() => acreditarSaldo(String(u.id), monto, 'devolución de prueba', { tipo: 'refund', metadata }));
  const retirar = (u: any, extra: Record<string, unknown> = {}) => request(app).post('/api/balance/withdraw').set(con(u)).send({ ...extra });
  const pedidoDe = (u: any): Promise<any> => conSistema(() => WithdrawalRequest.findOne({ where: { userId: u.id } as any, order: [['createdAt', 'DESC']] }));
  const completar = async (w: any) => {
    for (const accion of ['approve', 'processing']) expect([accion, (await request(app).post(`/api/admin/withdrawals/${w.id}/${accion}`).set(con(equipo.admin)).send({})).status]).toEqual([accion, 200]);
    const fin = await request(app).post(`/api/admin/withdrawals/${w.id}/complete`).set(con(equipo.admin)).send({ proofOfTransfer: 'comprobante-009' });
    expect([fin.status, fin.body.message]).toEqual([200, expect.anything()]);
    return conSistema(() => BalanceTransaction.findOne({ where: { userId: w.userId, type: 'withdrawal' } as any })) as Promise<any>;
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/balance', (await import('../../server/routes/balance.js')).default);
    app.use('/api/admin/withdrawals', (await import('../../server/routes/admin/withdrawals.js')).default);
    for (const rol of ['admin', 'owner', 'super_admin']) equipo[rol] = await crearUsuario({ role: 'admin', adminRole: rol });
  });

  afterAll(async () => {
    try {
      await conSistema(async () => {
        await WithdrawalRequest.destroy({ where: { userId: creados } as any });
        await BalanceTransaction.destroy({ where: { userId: creados } as any });
      });
    } catch {
      /* el próximo DROP SCHEMA lo limpia */
    }
  });

  it('sin mínimo: un retiro de $500 a Mercado Pago se acepta, sin comisión ni confirmación', async () => {
    const u = await persona();
    await acreditar(u, 500);
    const r = await retirar(u, { bankingInfo: mp });
    expect([r.status, r.body.message]).toEqual([201, expect.anything()]);
    const w = await pedidoDe(u);
    expect([Number(w.amount), Number(w.metadata.saldoDebitado), Number(w.metadata.comisionTransferencia), w.metadata.medioDelRetiro]).toEqual([500, 500, 0, 'mercado_pago']);
  });

  it('a otro banco: primero muestra comisión y neto y pide confirmar; confirmado, transfiere el neto y el asiento guarda los dos', async () => {
    const u = await persona(banco);
    await acreditar(u, 10_000);
    const sinConfirmar = await retirar(u, { bankingInfo: banco });
    expect(sinConfirmar.status).toBe(409);
    expect(sinConfirmar.body).toMatchObject({ requiereConfirmacion: true, detalle: { comisionTransferencia: 120, recibirias: 9_880 } });
    expect(sinConfirmar.body.message).toMatch(/comisión de transferencia de \$120/);
    expect(await pedidoDe(u)).toBeNull();

    expect((await retirar(u, { bankingInfo: banco, aceptaCostoPasarela: true })).status).toBe(201);
    const w = await pedidoDe(u);
    expect([Number(w.amount), Number(w.metadata.saldoDebitado), Number(w.metadata.comisionTransferencia), Number(w.metadata.tasaTransferencia), w.metadata.medioDelRetiro])
      .toEqual([9_880, 10_000, 120, COMISION_RETIRO_A_BANCO, 'banco']);

    const asiento = await completar(w);
    expect(Number(asiento.amount)).toBe(-10_000);
    expect(asiento.metadata).toMatchObject({ transferido: 9_880, neto: 9_880, comisionTransferencia: 120, retencion: 0, medioDelRetiro: 'banco' });
    expect(Number(((await conSistema(() => User.findByPk(u.id))) as any).balanceArs)).toBe(0);
  });

  it('los dos descuentos juntos: la retención de 9.1 sale primero y la comisión se cobra sobre lo que se transfiere; todo suma el saldo', async () => {
    const u = await persona(banco);
    // Devolución de una publicación cancelada: retirarla descuenta la mitad de la comisión de DOAPP (T&C 9.1), acá $300.
    await acreditar(u, 10_000, { alRetirar: { comision: 300 } });
    const aviso = await retirar(u, { bankingInfo: banco });
    expect(aviso.status).toBe(409);
    const comision = Math.round((10_000 - 300) * COMISION_RETIRO_A_BANCO * 100) / 100; // 116,40
    expect(aviso.body.detalle).toMatchObject({ retencion: 300, comisionTransferencia: comision, recibirias: 10_000 - 300 - comision });

    expect((await retirar(u, { bankingInfo: banco, aceptaCostoPasarela: true })).status).toBe(201);
    const w = await pedidoDe(u);
    expect([Number(w.metadata.retencion), Number(w.metadata.comisionTransferencia), Number(w.amount)]).toEqual([300, 116.4, 9_583.6]);
    expect(Math.round((Number(w.amount) + Number(w.metadata.retencion) + Number(w.metadata.comisionTransferencia)) * 100)).toBe(1_000_000);
    const asiento = await completar(w);
    expect([Number(asiento.amount), asiento.metadata.retencion, asiento.metadata.comisionTransferencia, asiento.metadata.neto]).toEqual([-10_000, 300, 116.4, 9_583.6]);
  });

  it('antes de la fecha no hay retiro, y ningún parámetro lo adelanta', async () => {
    const u = await persona();
    await acreditar(u, 5_000, { disponibleDesde: new Date(Date.now() + 5 * DIA).toISOString() });
    for (const atajo of [{}, { forzar: true }, { forzarSinPago: true }, { adelantar: true, ignorarEspera: true }, { amount: 5_000, disponibleDesde: new Date(0).toISOString() }]) {
      const r = await retirar(u, { bankingInfo: mp, aceptaCostoPasarela: true, ...atajo });
      expect([JSON.stringify(atajo), r.status]).toEqual([JSON.stringify(atajo), 400]);
      expect(r.body.message).toMatch(/no ten[eé]s saldo disponible para retirar/i);
      expect(r.body.proximaLiberacion).toBeTruthy();
    }
    expect(await pedidoDe(u)).toBeNull();
  });

  it('con un reclamo abierto no se pide; si se abre después de pedirlo, ningún rol del equipo lo aprueba ni lo completa', async () => {
    const u = await persona();
    const cliente: any = await crearUsuario({ role: 'client' });
    const trabajo: any = await crearTrabajo(cliente.id, { price: 30_000, status: 'completed' });
    const contrato: any = await crearContrato({ jobId: trabajo.id, clientId: cliente.id, doerId: u.id }, { status: 'completed', price: 30_000 });
    await conSistema(() => acreditarSaldo(u.id, 30_000, 'Cobro por el trabajo', { tipo: 'payment', relatedModel: 'Contract', relatedId: contrato.id }));

    expect((await retirar(u, { bankingInfo: mp })).status).toBe(201);
    const w = await pedidoDe(u);
    await conSistema(() => crearDisputa({ contractId: contrato.id, initiatedBy: cliente.id, against: u.id } as any, { status: 'open' } as any));
    for (const [rol, quien] of Object.entries(equipo)) {
      for (const accion of ['approve', 'processing', 'complete']) {
        const r = await request(app).post(`/api/admin/withdrawals/${w.id}/${accion}`).set(con(quien)).send({ proofOfTransfer: 'x', forzar: true });
        expect([rol, accion, r.status >= 400, r.body.code]).toEqual([rol, accion, true, accion === 'approve' ? 'RETIRO-CON-RESPALDO-EN-ESPERA' : expect.anything()]);
      }
    }
    expect(((await pedidoDe(u)) as any).status).toBe('pending');
    expect(Number(((await conSistema(() => User.findByPk(u.id))) as any).balanceArs)).toBe(30_000);

    // Con el reclamo ya abierto, un pedido nuevo tampoco sale.
    await conSistema(() => WithdrawalRequest.update({ status: 'cancelled' } as any, { where: { id: w.id } as any }));
    const otro = await retirar(u, { bankingInfo: mp, forzar: true });
    // 009 T25c (R13): el reclamo es en su contra, así que lo frena la conducta limpia antes que la regla del crédito.
    expect([otro.status, otro.body.code]).toEqual([409, 'SALDO_FRENADO_POR_CONDUCTA']);
  });
});
