import { describe, it, expect, beforeAll, beforeEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';
import { PAGO_TRABAJADOR_RETENCION_DIAS } from '../../shared/constants/policies.js';

/**
 * Spec 009, T16: «Devolver» desde el panel ya no le pide nada a Mercado Pago. Lo devuelto vuelve al saldo del cliente, pendiente hasta la fecha de
 * T13 (el fin pactado más los días de reclamo, o la liberación del pago si es posterior). La convención es la de T14: el asiento del cliente lleva el
 * pago (`pagoOrigenId`) y el pago NO se marca `refunded` ni se le suma `refundedAmount`; así, si después llega un reembolso o un contracargo de
 * Mercado Pago, el pago pasa a `refunded` y la liquidación frena el pendiente. T15 (reclamos) se alinea a la misma convención.
 */
const mockReembolsar = jest.fn<(...a: unknown[]) => Promise<unknown>>(async () => ({ refundId: 'no-deberia' }));
jest.mock('../../server/services/mercadopago.js', () => ({ __esModule: true, default: { refundPayment: (...a: unknown[]) => mockReembolsar(...a), getPayment: async () => ({}) } }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});

import { Payment } from '../../server/models/sql/Payment.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { User } from '../../server/models/sql/User.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { crearUsuario, crearTrabajo, crearEscenario, crearDisputa } from '../helpers/fixtures.js';

const DIA = 86_400_000;
const R = PAGO_TRABAJADOR_RETENCION_DIAS;

describe('009 T16 · «Devolver» desde el panel acredita al saldo con la fecha de T13', () => {
  let app: Express;
  let dueno: any;
  let serie = 0;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const devolver = (id: string, body: Record<string, unknown> = { opcion: 'total' }) =>
    request(app).post(`/api/admin/payments/${id}/refund`).set(con(dueno)).send({ motivo: 'devolución de prueba de este pago', ...body });
  const pagoDe = async (id: string) => (await Payment.findByPk(id)) as any;
  const saldo = async (u: any) => Number(((await User.findByPk(u.id, { attributes: ['balanceArs'] })) as any).balanceArs) || 0;
  const devoluciones = async (u: any) => (await BalanceTransaction.findAll({ where: { userId: u.id, type: 'refund' } as any, order: [['createdAt', 'ASC']] })) as any[];
  const ms = (iso: unknown) => (iso ? new Date(String(iso)).getTime() : iso);
  const liquidar = async (ahora: Date) => (await import('../../server/services/presupuestoDelTrabajo.js')).liquidarSaldosPendientes(ahora);

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/payments', (await import('../../server/routes/admin/payments.js')).default);
    dueno = await crearUsuario({ role: 'admin', adminRole: 'owner' });
  });
  beforeEach(() => {
    mockReembolsar.mockClear();
  });

  /** El pago de Mercado Pago (aprobado hace 12 días: ya liberado) de una publicación cancelada que terminaba dentro de `finEnDias`. */
  const publicacionCancelada = async (finEnDias = 6) => {
    const cliente: any = await crearUsuario({ role: 'client' });
    const fin = new Date(Date.now() + finEnDias * DIA);
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'cancelled', price: 10_000, startDate: new Date(fin.getTime() - DIA), endDate: fin });
    const pago: any = await Payment.create({
      amount: 10_000, currency: 'ARS', status: 'completed', paymentType: 'job_publication', paymentMethod: 'mercadopago', payerId: cliente.id, jobId: trabajo.id,
      mercadopagoPaymentId: `t16-${Date.now()}-${++serie}`, mercadopagoStatus: 'approved', platformFee: 0, platformFeePercentage: 0, approvedAt: new Date(Date.now() - 12 * DIA),
    } as any);
    await Job.update({ publicationPaymentId: pago.id } as any, { where: { id: trabajo.id } as any });
    return { cliente, trabajo, pago, fin };
  };

  it('devuelve al saldo sin llamar a Mercado Pago, pendiente hasta el fin + días de reclamo, y sin comprobante obligatorio', async () => {
    const { cliente, pago, fin } = await publicacionCancelada();

    const r = await devolver(pago.id);

    expect([r.status, r.body.message]).toEqual([200, expect.anything()]);
    expect(mockReembolsar).not.toHaveBeenCalled();
    const [fila] = await devoluciones(cliente);
    expect([Number(fila?.amount), fila?.status, ms(fila?.metadata?.disponibleDesde), fila?.metadata?.pagoOrigenId]).toEqual([10_000, 'pending', fin.getTime() + R * DIA, String(pago.id)]);
    expect(await saldo(cliente)).toBe(0);
    // El pago no queda `refunded` ni con `refundedAmount`: eso es lo que deja que la liquidación vea un reembolso real de Mercado Pago.
    const p = await pagoDe(pago.id);
    expect([p.status, Number(p.refundedAmount) || 0]).toEqual(['completed', 0]);
  });

  it('no se devuelve dos veces: lo acreditado al saldo cuenta como devuelto', async () => {
    const { cliente, pago } = await publicacionCancelada();
    expect((await devolver(pago.id)).status).toBe(200);
    const otra = await devolver(pago.id);
    expect(otra.status).toBe(400);
    expect((await devoluciones(cliente)).length).toBe(1);
  });

  it('el pendiente pasa al saldo en su fecha; si antes Mercado Pago devolvió el pago, se frena', async () => {
    const a = await publicacionCancelada();
    const b = await publicacionCancelada();
    expect((await devolver(a.pago.id)).status).toBe(200);
    expect((await devolver(b.pago.id)).status).toBe(200);
    // Un reembolso real de Mercado Pago sobre `b` (la conciliación marca el pago `refunded`).
    await Payment.update({ status: 'refunded' } as any, { where: { id: b.pago.id } });

    await liquidar(new Date(Date.now() + 365 * DIA));

    expect(await saldo(a.cliente)).toBe(10_000);
    expect(await saldo(b.cliente)).toBe(0);
    expect((await devoluciones(b.cliente))[0].metadata?.bloqueada).toBeTruthy();
  });

  it('una opción que cierra el pago reteniendo un resto lo deja cerrado: no admite otra devolución', async () => {
    const { cliente, pago } = await publicacionCancelada();
    expect((await devolver(pago.id, { monto: 6_000, esFinal: true })).status).toBe(200);
    expect((await pagoDe(pago.id)).metadata?.cerradoAlSaldo).toBe(true);
    const otra = await devolver(pago.id, { monto: 1_000 });
    expect(otra.status).toBe(400);
    expect((await devoluciones(cliente)).map((f) => Number(f.amount))).toEqual([6_000]);
  });

  it('T15 alineado: lo que vuelve por un reclamo lleva el pago (pagoOrigenId), el pago no queda `refunded` y un contracargo posterior frena el pendiente', async () => {
    const e: any = await crearEscenario({ trabajo: { price: 10_000, status: 'completed' }, contrato: { status: 'disputed', startDate: new Date(Date.now() - 3 * DIA), endDate: new Date(Date.now() - DIA) } });
    const pago: any = await Payment.create({
      contractId: e.contrato.id, payerId: e.cliente.id, recipientId: e.trabajador.id, amount: 10_000, currency: 'ARS', status: 'disputed', paymentType: 'contract_payment',
      paymentMethod: 'mercadopago', mercadopagoPaymentId: `t16r-${++serie}`, isEscrow: true, platformFee: 0, platformFeePercentage: 0, approvedAt: new Date(Date.now() - 12 * DIA),
    } as any);
    const d = await crearDisputa({ contractId: e.contrato.id, initiatedBy: e.cliente.id, against: e.trabajador.id }, { paymentId: pago.id });
    const { resolverDisputa } = await import('../../server/services/disputeResolution.js');
    expect(await resolverDisputa({ disputeId: d.id, tipo: 'partial_refund', montoDevolucion: 3_000, resolucion: 'Resolución del equipo después de revisar las pruebas.', resueltoPor: String(dueno.id), actor: 'admin' } as any)).toMatchObject({ ok: true });

    const [fila] = await devoluciones(e.cliente);
    expect([Number(fila.amount), fila.metadata?.pagoOrigenId]).toEqual([3_000, String(pago.id)]);
    const p = await pagoDe(pago.id);
    expect([p.status === 'refunded', Number(p.refundedAmount) || 0]).toEqual([false, 0]);
    await Payment.update({ status: 'refunded' } as any, { where: { id: pago.id } });
    await liquidar(new Date(Date.now() + 365 * DIA));
    expect(await saldo(e.cliente)).toBe(0);
  });
});
