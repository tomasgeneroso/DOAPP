import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 009, T35 (QA de staging del 2026-12-29): la pantalla de Saldo mostró «No pudimos cargar una parte de la pantalla» (una lectura devolvió 5xx).
 * Acá se arma una cuenta con lo raro que tenía staging (devolución repetida, pago verificado sin contrato, cobro pagado fuera del saldo, a favor
 * pendiente de una publicación que ya no existe, cobro de un contrato cancelado) y se piden las tres lecturas de la pantalla, con cada pestaña.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import BalanceTransaction from '../../server/models/sql/BalanceTransaction.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

describe('Saldo con los datos raros de staging', () => {
  let app: Express;
  let persona: any;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const asiento = (over: Record<string, unknown>) =>
    BalanceTransaction.create({ userId: persona.id, type: 'refund', amount: 1000, balanceBefore: 0, balanceAfter: Number(over.amount ?? 1000), description: 'Asiento de prueba', status: 'completed', ...over } as any);

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/balance', (await import('../../server/routes/balance.js')).default);
    persona = await crearUsuario({ role: 'doer', dniVerified: true, balanceArs: 2000 });
    const otro = await crearUsuario({ role: 'client', dniVerified: true });
    const trabajo = await crearTrabajo(otro.id, { title: 'Arreglo con datos raros', status: 'completed', price: 5000 });
    const contrato = await crearContrato({ jobId: trabajo.id, clientId: otro.id, doerId: persona.id }, { status: 'completed', price: 5000 });
    const cancelado = await crearContrato({ jobId: trabajo.id, clientId: otro.id, doerId: persona.id }, { status: 'cancelled', price: 5000 });
    const pagoSinContrato: any = await Payment.create({
      payerId: persona.id, recipientId: otro.id, amount: 3000, currency: 'ARS', status: 'completed',
      paymentType: 'contract_payment', paymentMethod: 'bank_transfer', platformFee: 0, platformFeePercentage: 0, isEscrow: true, approvedAt: new Date(),
    } as any);
    // Devolución repetida del mismo pago.
    await asiento({ relatedPaymentId: pagoSinContrato.id, metadata: { motivo: 'cancelación' } });
    await asiento({ relatedPaymentId: pagoSinContrato.id, metadata: { motivo: 'cancelación' } });
    // Cobro pagado por fuera del saldo.
    await asiento({ type: 'payment', amount: 5000, balanceAfter: 0, relatedContractId: contrato.id, metadata: { fueraDelSaldo: true } });
    // Cobro de un contrato cancelado, con metadatos vacíos.
    await asiento({ type: 'payment', amount: 5000, balanceAfter: 5000, relatedContractId: cancelado.id, metadata: null });
    // A favor pendiente de una publicación que no existe.
    await asiento({ status: 'pending', metadata: { jobId: '00000000-0000-4000-8000-000000000000', disponibleDesde: 'no es una fecha' } });
    // Bonus sin nada.
    await asiento({ type: 'bonus', amount: 500, balanceAfter: 500, metadata: {} });
  });

  it.each(['/api/balance', '/api/balance/summary', '/api/balance/transactions?limit=50', '/api/balance/transactions?type=refund&limit=50', '/api/balance/transactions?type=payment&limit=50', '/api/balance/transactions?type=bonus&limit=50'])(
    '%s responde 200',
    async (ruta) => {
      const r = await request(app).get(ruta).set(con(persona));
      if (r.status !== 200) console.log(ruta, r.status, r.body);
      expect(r.status).toBe(200);
    },
  );
});
