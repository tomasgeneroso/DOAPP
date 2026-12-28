import { describe, it, expect, beforeAll, beforeEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * El botón «Devolver» del panel (POST /api/admin/payments/:id/refund), con la base real y Mercado Pago simulado.
 *
 * Lo que había (2026-12-01): (1) con el pago de una PUBLICACIÓN, que no tiene contrato propio, contestaba «El contrato no existe» y no devolvía
 * nada; (2) una segunda devolución del mismo pago contestaba «devuelto» y la anotaba SIN llamar a Mercado Pago; (3) después de un error de
 * Mercado Pago, la misma devolución no se podía volver a intentar nunca.
 *
 * La regla (dueño, 2026-12-01): la devolución queda atada a su contrato; se puede devolver cuando no hay nadie elegido, y entonces no hay
 * contrato: queda atada a la publicación y al pago.
 *
 * Spec 009, T16: la devolución ya no sale por Mercado Pago: vuelve al SALDO del cliente (pendiente hasta la fecha de T13). Las mismas reglas se
 * miden sobre el libro: una sola devolución por contrato o pago, apretado dos veces acredita una vez, y si la acreditación falla no queda nada
 * anotado y se puede reintentar. Que no se le pida nada a Mercado Pago se mira en cada caso.
 */
const mockReembolsar = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('../../server/services/mercadopago.js', () => ({ __esModule: true, default: { refundPayment: (...a: unknown[]) => mockReembolsar(...a), getPayment: async () => ({}) } }));
const mockAcreditar = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('../../server/services/quotePayment.js', () => {
  const real: any = (jest as any).requireActual('../../server/services/quotePayment.js');
  return { __esModule: true, ...real, acreditarDevolucion: (...a: unknown[]) => mockAcreditar(real, ...a) };
});
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});

import { Payment } from '../../server/models/sql/Payment.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { PaymentAction } from '../../server/models/sql/PaymentAction.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { egresoDelDia } from '../../server/services/paymentSafeguards.js';
import { crearUsuario, crearTrabajo, crearContrato, crearEscenario } from '../helpers/fixtures.js';

describe('Devolver por Mercado Pago', () => {
  let app: Express;
  let dueno: any;
  let serie = 0;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const devolver = (id: string, body: Record<string, unknown> = { opcion: 'total' }, quien: any = dueno) =>
    request(app).post(`/api/admin/payments/${id}/refund`).set(con(quien)).send({ motivo: 'devolución de prueba de este pago', comprobanteUrl: '/uploads/payment-proofs/prueba.pdf', ...body });
  const informacion = (id: string) => request(app).get(`/api/admin/payments/${id}/refund-info`).set(con(dueno));
  const pagoDe = async (id: string) => (await Payment.findByPk(id)) as any;
  const accionesDe = (paymentId: string) => PaymentAction.findAll({ where: { paymentId } }) as Promise<any[]>;
  /** Lo que de verdad se acreditó al saldo del cliente por este pago. */
  const alSaldo = async (pagoId: string) =>
    ((await BalanceTransaction.findAll({ where: { type: 'refund' } as any })) as any[]).filter((f) => String(f.metadata?.pagoOrigenId) === String(pagoId)).map((f) => Number(f.amount));

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/payments', (await import('../../server/routes/admin/payments.js')).default);
    dueno = await crearUsuario({ role: 'admin', adminRole: 'owner' });
  });
  beforeEach(() => {
    mockReembolsar.mockReset();
    mockReembolsar.mockImplementation(async () => ({ refundId: `devolucion-${Date.now()}-${++serie}` }));
    mockAcreditar.mockReset();
    mockAcreditar.mockImplementation(async (real: any, ...a: unknown[]) => real.acreditarDevolucion(...a));
  });

  const pagoMp = (over: Record<string, unknown>) =>
    Payment.create({
      amount: 10_000, currency: 'ARS', status: 'completed', paymentType: 'job_publication', paymentMethod: 'mercadopago',
      mercadopagoPaymentId: `dev-${Date.now()}-${++serie}`, platformFee: 0, platformFeePercentage: 0, ...over,
    } as any) as Promise<any>;

  /** El pago de una publicación como queda de verdad: sin contrato propio, unido al trabajo. */
  const publicacion = async (estadoDelTrabajo: string) => {
    const cliente: any = await crearUsuario({ role: 'client' });
    const trabajo: any = await crearTrabajo(cliente.id, { status: estadoDelTrabajo, price: 10_000 });
    const pago = await pagoMp({ payerId: cliente.id, jobId: trabajo.id });
    await Job.update({ publicationPaymentId: pago.id } as any, { where: { id: trabajo.id } as any });
    return { cliente, trabajo, pago };
  };

  const pagoConContrato = async () => {
    const e: any = await crearEscenario({ trabajo: { price: 10_000, status: 'cancelled' }, contrato: { price: 10_000, status: 'cancelled' } });
    return pagoMp({ contractId: e.contrato.id, payerId: e.cliente.id, recipientId: e.trabajador.id, paymentType: 'contract_payment' });
  };

  describe('el pago de una publicación (sin contrato propio)', () => {
    it('nunca hubo nadie elegido y la publicación está cancelada: se devuelve, atado a la publicación y al pago', async () => {
      const { pago } = await publicacion('cancelled');
      expect((await informacion(pago.id)).body.data.bloqueo).toBeNull();

      const r = await devolver(pago.id);
      expect(r.body.message ?? '').not.toMatch(/contrato no existe/);
      expect(r.status).toBe(200);
      expect(mockReembolsar).not.toHaveBeenCalled();
      expect(await alSaldo(pago.id)).toEqual([10_000]);
      expect((await pagoDe(pago.id)).metadata?.cerradoAlSaldo).toBe(true);
      const acciones = await accionesDe(pago.id);
      expect(acciones.map((a) => [a.contractId, a.status, Number(a.amount)])).toEqual([[null, 'SUCCEEDED', 10_000]]);
      // Spec 009, T24c: a quien pagó le llega que la plata volvió a su saldo y desde cuándo la puede usar o retirar (antes, nada).
      const avisos: any[] = await Notification.findAll({ where: { recipientId: String(pago.payerId), title: 'Te devolvimos $10.000 a tu saldo' } as any });
      expect(avisos).toHaveLength(1);
      expect(avisos[0].message).toMatch(/^Se acreditaron \$10\.000 a tu saldo(: ya los podés usar en la app o retirar\.|, pendientes de liquidar: los podés usar en la app o retirar desde el \d+\/\d+\/\d{4}\.) Motivo: devolución de prueba de este pago$/);
      expect(avisos[0].actionUrl).toBe('/withdrawals');
    });

    it('hubo un contrato y se canceló: la devolución queda atada a ESE contrato', async () => {
      const { pago, trabajo, cliente } = await publicacion('cancelled');
      const trabajador: any = await crearUsuario({ role: 'doer' });
      const contrato: any = await crearContrato({ jobId: trabajo.id, clientId: cliente.id, doerId: trabajador.id }, { status: 'cancelled', price: 10_000 });

      expect((await devolver(pago.id)).status).toBe(200);
      expect((await accionesDe(pago.id)).map((a) => a.contractId)).toEqual([contrato.id]);
    });

    it('con alguien elegido NO se devuelve: pide cancelar el contrato, y la ventana lo dice antes de subir nada', async () => {
      const { pago, trabajo, cliente } = await publicacion('cancelled');
      const trabajador: any = await crearUsuario({ role: 'doer' });
      await crearContrato({ jobId: trabajo.id, clientId: cliente.id, doerId: trabajador.id }, { status: 'in_progress', price: 10_000 });

      const antes = await informacion(pago.id);
      expect(antes.body.data.bloqueo.codigo).toBe('REEMBOLSO_CONTRATO_VIGENTE');
      const r = await devolver(pago.id);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('REEMBOLSO_CONTRATO_VIGENTE');
      expect(mockReembolsar).not.toHaveBeenCalled();
    });

    it('la publicación sigue activa sin nadie elegido: pide cancelarla (si no, quedaría abierta sin plata)', async () => {
      const { pago } = await publicacion('open');
      expect((await informacion(pago.id)).body.data.bloqueo.codigo).toBe('REEMBOLSO_PUBLICACION_ACTIVA');
      const r = await devolver(pago.id);
      expect(r.status).toBe(409);
      expect(r.body.message).toMatch(/sigue activa/);
      expect(mockReembolsar).not.toHaveBeenCalled();
    });

    it('un pago REPETIDO que no sostiene la publicación se devuelve aunque siga activa; el que la sostiene queda', async () => {
      const { pago, trabajo, cliente } = await publicacion('open');
      const repetido = await pagoMp({ payerId: cliente.id, jobId: trabajo.id });

      expect((await devolver(repetido.id)).status).toBe(200);
      expect(await alSaldo(repetido.id)).toEqual([10_000]);
      expect(await alSaldo(pago.id)).toEqual([]);
      expect((await pagoDe(pago.id)).status).toBe('completed');
    });

    it('apretado dos veces a la vez: se acredita al saldo una sola vez', async () => {
      const { pago } = await publicacion('cancelled');
      mockAcreditar.mockImplementation(async (real: any, ...a: unknown[]) => {
        await new Promise((r) => setTimeout(r, 200));
        return real.acreditarDevolucion(...a);
      });
      const respuestas = await Promise.all([devolver(pago.id), devolver(pago.id)]);
      expect(mockAcreditar).toHaveBeenCalledTimes(1);
      expect(respuestas.filter((r) => r.status === 200)).toHaveLength(1);
      expect(await alSaldo(pago.id)).toEqual([10_000]);
      expect(await Notification.count({ where: { recipientId: String(pago.payerId), title: 'Te devolvimos $10.000 a tu saldo' } as any })).toBe(1);
    });

    it('queda sumada en la cuenta del día de quien la hizo', async () => {
      const otro: any = await crearUsuario({ role: 'admin', adminRole: 'owner' });
      const { pago } = await publicacion('cancelled');
      expect((await devolver(pago.id, { opcion: 'total' }, otro)).status).toBe(200);
      expect((await egresoDelDia(otro.id)).devoluciones).toBe(10_000);
    });

    it('un pago de otro tipo (membresía) no se devuelve por acá, y lo dice', async () => {
      const cliente: any = await crearUsuario({ role: 'client' });
      const pago = await pagoMp({ payerId: cliente.id, paymentType: 'membership' });
      const r = await devolver(pago.id);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('REEMBOLSO_TIPO_DE_PAGO');
      expect(mockReembolsar).not.toHaveBeenCalled();
    });
  });

  describe('nunca se anota como devuelto lo que no se acreditó', () => {
    it.each([['de otro monto', 500], ['del mismo monto', 1_000]])('una segunda devolución %s se rechaza, y lo anotado es lo que se pidió', async (_caso, monto) => {
      const pago = await pagoConContrato();
      expect((await devolver(pago.id, { opcion: 'personalizado', monto: 1_000 })).status).toBe(200);

      const segunda = await devolver(pago.id, { opcion: 'personalizado', monto });
      expect(segunda.status).toBe(409);
      expect(segunda.body.message).toMatch(/una sola devolución/);
      expect(await alSaldo(pago.id)).toEqual([1_000]);
      expect((await pagoDe(pago.id)).metadata.devoluciones).toHaveLength(1);
      expect((await informacion(pago.id)).body.data.bloqueo.codigo).toBe('YA_HAY_UNA_DEVOLUCION');
    });

    it.each([['con contrato', true], ['sin contrato', false]])('si la acreditación falla (%s), no se anota nada y se puede volver a intentar', async (_caso, conContrato) => {
      const pago = conContrato ? await pagoConContrato() : (await publicacion('cancelled')).pago;
      mockAcreditar.mockImplementationOnce(async () => {
        throw new Error('la base no respondió');
      });
      const primera = await devolver(pago.id);
      expect(primera.status).toBe(409);
      expect(await alSaldo(pago.id)).toEqual([]);
      expect((await pagoDe(pago.id)).metadata?.devoluciones ?? []).toHaveLength(0);

      const segunda = await devolver(pago.id);
      expect(segunda.body.message ?? '').not.toMatch(/adelanto/);
      expect(segunda.status).toBe(200);
      expect(mockAcreditar).toHaveBeenCalledTimes(2);
      expect(await alSaldo(pago.id)).toEqual([10_000]);
      expect(mockReembolsar).not.toHaveBeenCalled();
    });
  });
});
