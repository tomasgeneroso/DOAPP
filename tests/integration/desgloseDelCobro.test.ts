import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Hallazgo 21 del informe UX: lo que cobra quien trabajó trae su desglose, en el historial (`GET /api/balance/transactions`) y en la ficha (`desgloseParaQuienMira`).
 * Base de pruebas real. La cuenta es la del pago al trabajador (`montoParaElTrabajador`): su parte menos lo devuelto a quien contrató.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { desgloseParaQuienMira } from '../../server/services/desgloseDelCobro.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

describe('desglose del cobro de quien trabaja', () => {
  let app: Express;
  let cliente: any, trabajador: any;
  const creados = { pagos: [] as string[], contratos: [] as string[], jobs: [] as string[], movimientos: [] as string[] };
  const ids = () => [cliente, trabajador].map((u) => u.id);
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  /** Un contrato terminado de `precio` pesos, cuyo pago devolvió `devuelto` por un reclamo, y un cobro anotado de `anotado` (o ninguno). */
  const armar = async (precio: number, anotado: number | null, opciones: { devuelto?: number; fueraDelSaldo?: boolean; estado?: 'pending' | 'completed' } = {}) => {
    const pago: any = await Payment.create({
      payerId: cliente.id, recipientId: null, amount: precio, amountArs: precio, currency: 'ARS',
      status: 'completed', paymentType: 'job_publication', paymentMethod: 'bank_transfer', platformFee: 0, platformFeePercentage: 0,
      refundedAmount: opciones.devuelto ?? 0, approvedAt: new Date(Date.now() - 30 * 86_400_000),
    } as any);
    creados.pagos.push(pago.id);
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'completed', publicationPaid: true, publicationPaymentId: pago.id, price: precio });
    creados.jobs.push(trabajo.id);
    const contrato: any = await crearContrato(
      { jobId: trabajo.id, clientId: cliente.id, doerId: trabajador.id },
      { status: 'completed', paymentStatus: 'pending_payout', price: precio, clientConfirmed: true, doerConfirmed: true },
    );
    creados.contratos.push(contrato.id);
    if (anotado !== null) {
      const m: any = await BalanceTransaction.create({
        userId: trabajador.id, type: 'payment', amount: anotado, balanceBefore: 0, balanceAfter: opciones.fueraDelSaldo ? 0 : anotado,
        description: 'Cobro por el trabajo «QA»', status: opciones.estado ?? 'completed', relatedContractId: contrato.id,
        metadata: { fueraDelSaldo: opciones.fueraDelSaldo === true, contractId: contrato.id },
      } as any);
      creados.movimientos.push(m.id);
    }
    return contrato;
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/balance', (await import('../../server/routes/balance.js')).default);
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
    trabajador = await crearUsuario({ role: 'doer', dniVerified: true });
  });

  afterAll(async () => {
    try {
      await BalanceTransaction.destroy({ where: { userId: ids() }, force: true } as any);
      await Payment.destroy({ where: { id: creados.pagos }, force: true } as any);
      await Contract.destroy({ where: { id: creados.contratos }, force: true });
      await Job.destroy({ where: { id: creados.jobs }, force: true });
      await User.destroy({ where: { id: ids() }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  it('el caso del informe: contrato de $15.000 y un cobro registrado de $10.377 → el historial dice cuánto falta y que no es el total', async () => {
    const c = await armar(15000, 10377, { fueraDelSaldo: true });
    const r = await request(app).get('/api/balance/transactions').set(con(trabajador));
    expect(r.status).toBe(200);
    const fila = (r.body.transactions as any[]).find((t) => t.relatedContractId === c.id);
    expect(fila.desglose.renglones.map((x: any) => [x.clave, x.monto])).toEqual([
      ['parte', 15000],
      ['corresponde', 15000],
      ['registrado', 10377],
    ]);
    expect(fila.desglose.renglones.find((x: any) => x.clave === 'registrado').rotulo).toBe('Pagado por DOAPP a tu cuenta');
    expect(fila.desglose.diferencia).toBe(-4623);
    expect(fila.desglose.aviso).toContain('faltan $4.623');
  });

  it('un reclamo parcial explica la diferencia: parte − devuelto = lo registrado, sin aviso', async () => {
    const c = await armar(15000, 10377, { devuelto: 4623 });
    const r = await request(app).get('/api/balance/transactions').set(con(trabajador));
    const fila = (r.body.transactions as any[]).find((t) => t.relatedContractId === c.id);
    expect(fila.desglose.renglones.map((x: any) => [x.clave, x.monto])).toEqual([
      ['parte', 15000],
      ['devuelto', -4623],
      ['corresponde', 10377],
      ['registrado', 10377],
    ]);
    expect(fila.desglose.aviso).toBeNull();
  });

  it('un cobro que coincide no trae aviso y un movimiento que no es un cobro por un trabajo no trae desglose', async () => {
    const c = await armar(8000, 8000, { estado: 'pending' });
    await BalanceTransaction.create({ userId: trabajador.id, type: 'bonus', amount: 100, balanceBefore: 0, balanceAfter: 100, description: 'Bono', status: 'completed' } as any);
    const r = await request(app).get('/api/balance/transactions').set(con(trabajador));
    const cobro = (r.body.transactions as any[]).find((t) => t.relatedContractId === c.id);
    expect(cobro.desglose.aviso).toBeNull();
    expect(cobro.desglose.renglones.find((x: any) => x.clave === 'registrado').rotulo).toBe('Anotado, pendiente de pago');
    const bono = (r.body.transactions as any[]).find((t) => t.type === 'bonus');
    expect(bono.desglose).toBeUndefined();
  });

  it('la ficha: solo quien trabajó recibe el desglose; quien contrató y un tercero, no', async () => {
    const c = await armar(15000, 10377);
    const contrato: any = await Contract.findByPk(c.id);
    const delTrabajador = await desgloseParaQuienMira(contrato, trabajador.id);
    expect(delTrabajador?.aviso).toContain('faltan $4.623');
    expect(await desgloseParaQuienMira(contrato, cliente.id)).toBeNull();
    expect(await desgloseParaQuienMira(contrato, undefined)).toBeNull();
  });

  it('un contrato que todavía no terminó y no tiene cobro anotado no tiene nada que explicar', async () => {
    const c = await armar(5000, null);
    await Contract.update({ status: 'in_progress' } as any, { where: { id: c.id } });
    const contrato: any = await Contract.findByPk(c.id);
    expect(await desgloseParaQuienMira(contrato, trabajador.id)).toBeNull();
  });
});
