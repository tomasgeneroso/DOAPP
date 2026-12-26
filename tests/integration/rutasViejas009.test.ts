import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 009, T9 (R6): las salidas viejas de plata (pagarle a mano al trabajador y mover el pago a «confirmado para pagar» o de vuelta a la garantía)
 * responden 410 `CAMINO_REEMPLAZADO`, con cualquier rol de administración y aunque se pida forzar, y no cambian nada. El historial de lo que ya se
 * pagó sigue leyéndose. El arreglo de la cotización pagada sin contrato pasó a su ruta propia
 * (`concretar-cotizacion`, probado en garantiaHastaTerminar.test.ts).
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { sequelize } from '../../server/config/database.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

describe('009 T9 · las rutas viejas de pago al trabajador ya no existen', () => {
  let app: Express;
  let cliente: any, trabajador: any, contrato: any, pago: any;
  const admins: Record<string, any> = {};
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/payments', (await import('../../server/routes/admin/payments.js')).default);
    app.use('/api/admin/pending-payments', (await import('../../server/routes/admin/pendingPayments.js')).default);
    cliente = await crearUsuario();
    trabajador = await crearUsuario({ role: 'doer', bankingInfo: { cbu: '0000000000000000000000', alias: 'doer.prueba' } });
    for (const rol of ['owner', 'super_admin', 'admin']) admins[rol] = await crearUsuario({ role: 'admin', adminRole: rol });
    const job = await crearTrabajo(cliente.id, { status: 'completed', price: 5000 });
    const fin = new Date(Date.now() - 40 * 86400000);
    contrato = await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, {
      status: 'completed', paymentStatus: 'pending_payout', price: 5000, startDate: new Date(fin.getTime() - 3600000), endDate: fin, clientConfirmedAt: fin,
    });
    pago = await Payment.create({
      contractId: contrato.id, payerId: cliente.id, recipientId: trabajador.id, amount: 5000, currency: 'ARS', status: 'confirmed_for_payout',
      paymentType: 'contract_payment', paymentMethod: 'bank_transfer', isEscrow: true, platformFee: 0, platformFeePercentage: 0, approvedAt: new Date(fin.getTime() - 30 * 86400000),
    } as any);
  });

  const foto = async () => (await sequelize.query(
    `SELECT (SELECT row_to_json(c) FROM (SELECT payment_status, escrow_status, status, updated_at FROM contracts WHERE id = :c) c) AS contrato,
            (SELECT json_agg(row_to_json(p) ORDER BY p.id) FROM (SELECT id, status, paid_at, updated_at FROM payments WHERE contract_id = :c) p) AS pagos,
            (SELECT count(*) FROM balance_transactions WHERE user_id = :t) AS movimientos,
            (SELECT balance_ars FROM users WHERE id = :t) AS saldo`,
    { replacements: { c: contrato.id, t: trabajador.id } },
  ))[0];

  const rutas = () => [
    ['get', '/api/admin/pending-payments'],
    ['get', '/api/admin/pending-payments/export/csv'],
    ['get', `/api/admin/pending-payments/explicar/${String(contrato.id).slice(-8)}`],
    ['post', '/api/admin/pending-payments/upload-proof'],
    ['get', `/api/admin/pending-payments/${contrato.id}`],
    ['post', `/api/admin/pending-payments/${contrato.id}/request-banking-info`],
    ['post', `/api/admin/pending-payments/${contrato.id}/mark-paid`],
    ['post', `/api/admin/pending-payments/${contrato.id}/fix-status`],
    ['post', `/api/admin/payments/${pago.id}/confirm-for-payout`],
    ['post', `/api/admin/payments/${pago.id}/back-to-escrow`],
  ] as const;

  it('cada ruta responde 410 CAMINO_REEMPLAZADO con cada rol, aunque se pida forzar, y no cambia nada', async () => {
    const antes = await foto();
    const resultados: string[] = [];
    for (const rol of Object.keys(admins)) {
      for (const [metodo, ruta] of rutas()) {
        const r = await (request(app) as any)[metodo](ruta).set(con(admins[rol])).send({ forzar: true, forzarSinPago: true, adminNotes: 'prueba' });
        resultados.push(`${rol} ${metodo} ${ruta.replace(/[0-9a-f-]{36}/g, ':id')} → ${r.status} ${r.body?.code}`);
      }
    }
    expect(resultados.filter((x) => !x.endsWith('→ 410 CAMINO_REEMPLAZADO'))).toEqual([]);
    expect(await foto()).toEqual(antes);
  });

  it('el mensaje dice por dónde va ahora la plata', async () => {
    const r = await request(app).post(`/api/admin/pending-payments/${contrato.id}/mark-paid`).set(con(admins.owner)).send({});
    expect(r.body.message).toBe('Los cobros se acreditan en el saldo y se retiran desde Retiros.');
  });

  it('el historial de lo que ya se pagó se sigue leyendo', async () => {
    const r = await request(app).get('/api/admin/pending-payments/completed/list').set(con(admins.owner));
    expect(r.status).toBe(200);
  });
});
