import { describe, it, expect, beforeAll, beforeEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 008, T1 — las reglas de dinero que el dueño decidió (D2, 2026-12-16) y que YA están en el código, fijadas con números antes de sacar
 * «a cotizar» y «pago al terminar» (que tocan justo estos servicios):
 *   - Oferta MAYOR que lo pagado: no hay contrato hasta pagar la diferencia, y la comisión se cobra solo sobre la diferencia.
 *   - Oferta MENOR: la diferencia queda a favor PENDIENTE (no es saldo todavía), la comisión ya cobrada no se toca, y se libera cuando la pasarela
 *     libera el pago original (T&C 7.12).
 *   - Subir el presupuesto: comisión solo sobre el aumento.
 * La baja del presupuesto (comisión sin devolver, retiro recién al terminar el trabajo) la fijan `cambioDePresupuesto.test.ts` («al aceptar una
 * baja… la comisión cobrada no se toca», «lo que queda a favor no se puede RETIRAR hasta que el trabajo termine») y forma parte de este juego de
 * pruebas en cada tarea de la 008.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => undefined }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Proposal } from '../../server/models/sql/Proposal.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import BalanceTransaction from '../../server/models/sql/BalanceTransaction.model.js';
import { calculateCommission } from '../../server/services/commissionService.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

const DIA = 86_400_000;
const PRECIO = 10_000;
const COMISION_COBRADA = 500;

describe('008 · reglas de dinero (D2) sobre el código de hoy', () => {
  let app: Express;
  let cliente: any;
  let trabajador: any;
  let dia = 40;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/proposals', (await import('../../server/routes/proposals.js')).default);
    app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
  });

  beforeEach(async () => {
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
    trabajador = await crearUsuario({ role: 'doer', dniVerified: true });
  });

  /** Un trabajo de $10.000 para una persona, pagado hoy por Mercado Pago con $500 de comisión, y una oferta del trabajador. */
  const armar = async (oferta: number) => {
    const pago: any = await Payment.create({
      payerId: cliente.id, amount: PRECIO + COMISION_COBRADA, amountArs: PRECIO + COMISION_COBRADA, currency: 'ARS', status: 'completed',
      paymentType: 'job_publication', paymentMethod: 'mercadopago', platformFee: COMISION_COBRADA, approvedAt: new Date(),
    } as any);
    const trabajo: any = await crearTrabajo(cliente.id, {
      status: 'open', price: PRECIO, maxWorkers: 1, publicationPaid: true, publicationPaidAt: new Date(), publicationPaymentId: pago.id,
      startDate: new Date(Date.now() + (dia += 3) * DIA), endDate: new Date(Date.now() + (dia + 1) * DIA),
    });
    await Payment.update({ jobId: trabajo.id } as any, { where: { id: pago.id } as any });
    const propuesta: any = await Proposal.create({
      jobId: trabajo.id, freelancerId: trabajador.id, clientId: cliente.id, coverLetter: 'Lo hago', proposedPrice: oferta,
      estimatedDuration: 1, status: 'pending', isCounterOffer: oferta !== PRECIO,
    } as any);
    return { trabajo, pago, propuesta };
  };
  const aprobar = (p: any) => request(app).put(`/api/proposals/${p.id}/approve`).set(con(cliente)).send({});
  const saldo = async () => Number(((await User.findByPk(cliente.id, { attributes: ['balanceArs'] })) as any).balanceArs) || 0;

  it('oferta mayor: sin pagar la diferencia no hay contrato, y la comisión es solo sobre la diferencia', async () => {
    const { trabajo, propuesta } = await armar(12_000);
    const esperada = await calculateCommission(cliente.id, 2_000);
    const r = await aprobar(propuesta);
    expect(r.status).toBe(402);
    expect(r.body.requierePago).toBe(true);
    expect(r.body.liquidacion).toMatchObject({ yaPagado: PRECIO, acordado: 12_000, aPagar: 2_000, aFavor: 0, comision: esperada.commission });
    expect(await Contract.count({ where: { jobId: trabajo.id } as any })).toBe(0);
  });

  it('oferta menor: la diferencia queda a favor PENDIENTE hasta que se libera el pago, y la comisión cobrada no se toca', async () => {
    const { trabajo, pago, propuesta } = await armar(8_000);
    const antes = await saldo();
    const r = await aprobar(propuesta);
    expect(r.status === 200 ? 'ok' : `${r.status}: ${r.body.message}`).toBe('ok');
    expect(r.body.saldoAFavor).toBe(2_000);
    expect(r.body.saldoAFavorPendiente).toBe(true);
    // Spec 009, T14: se libera en la fecha de T13: el fin pactado del contrato más los días de reclamo, o la liberación del pago si es posterior.
    const desde = new Date(r.body.saldoAFavorDesde).getTime();
    const { PAGO_TRABAJADOR_RETENCION_DIAS } = await import('../../shared/constants/policies.js');
    const fin = Math.max(...(await Contract.findAll({ where: { jobId: trabajo.id } as any })).map((c: any) => new Date(c.endDate).getTime()), new Date((trabajo as any).endDate || 0).getTime());
    const { liberaMpEl } = await import('../../server/services/liberacionDeSaldo.js');
    const liberacion = liberaMpEl((await Payment.findByPk(pago.id)) as any)?.getTime() ?? 0;
    expect(desde).toBe(Math.max(fin + PAGO_TRABAJADOR_RETENCION_DIAS * DIA, liberacion));
    // Pendiente no es saldo: no se puede usar ni retirar todavía.
    expect(await saldo()).toBe(antes);
    const asientos = (await BalanceTransaction.findAll({ where: { userId: cliente.id } as any })) as any[];
    const delTrabajo = asientos.filter((a) => a.metadata?.jobId === String(trabajo.id));
    expect(delTrabajo.map((a) => Number(a.amount))).toEqual([2_000]);
    // La comisión cobrada al publicar sigue igual y el contrato es por lo acordado.
    expect(Number(((await Payment.findByPk(pago.id)) as any).platformFee)).toBe(COMISION_COBRADA);
    const contrato: any = await Contract.findOne({ where: { jobId: trabajo.id } as any });
    expect(Number(contrato.price)).toBe(8_000);
  });

  it('subir el presupuesto: la comisión es solo sobre el aumento', async () => {
    const { trabajo } = await armar(PRECIO);
    const esperada = await calculateCommission(cliente.id, 2_000);
    const r = await request(app).post(`/api/jobs/${trabajo.id}/budget/analisis`).set(con(cliente)).send({ newPrice: 12_000 });
    expect(r.status).toBe(200);
    expect(r.body.analisis.aPagar).toMatchObject({ diferencia: 2_000, comision: esperada.commission });
    expect(r.body.analisis.comisionYaCobrada).toBe(COMISION_COBRADA);
  });
});
