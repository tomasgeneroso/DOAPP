import { describe, it, expect, beforeAll, afterAll, beforeEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * El tope diario por rol (pedido del dueño, 2026-12-01: «arreglar topes»).
 *
 * El tope es lo máximo que puede salir en un día por la mano de una persona del equipo, aunque sea deshonesta o le hayan robado la cuenta. Antes
 * solo SUMABAN los pagos y devoluciones que pasaban por el libro de acciones: completar un retiro y reembolsar una transferencia no sumaban (se
 * podía hacer sin límite en un día), el pago al trabajador, la disputa sumaban pero no se frenaban, y la cancelación de un contrato ni sumaba ni
 * frenaba. Acá se prueba cada puerta por su ruta, con la base real.
 */
const mockReembolsar = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('../../server/services/mercadopago.js', () => ({
  __esModule: true,
  default: { refundPayment: (...a: unknown[]) => mockReembolsar(...a), getPayment: async () => ({}) },
}));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: { sendToUser: async () => undefined } }));
jest.mock('../../server/services/invoiceService.js', () => ({
  __esModule: true,
  generateClientPaymentInvoice: async () => undefined,
  generateWorkerPaymentInvoice: async () => undefined,
  generateWithdrawalReceipt: async () => undefined,
  getUserInvoices: async () => [],
  getInvoiceById: async () => null,
}));
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));

import { User } from '../../server/models/sql/User.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { PaymentAction } from '../../server/models/sql/PaymentAction.model.js';
import { Dispute } from '../../server/models/sql/Dispute.model.js';
import { AppSetting } from '../../server/models/sql/AppSetting.model.js';
import { WithdrawalRequest } from '../../server/models/sql/WithdrawalRequest.model.js';
import { ContractCancellationRequest } from '../../server/models/sql/ContractCancellationRequest.model.js';
import { conSistema } from '../../server/db/contextoRls.js';
import { acreditarSaldo } from '../../server/services/quotePayment.js';
import { egresoDelDia, CLAVE_TOPES } from '../../server/services/paymentSafeguards.js';
import { crearUsuario, crearTrabajo, crearContrato, crearEscenario, crearDisputa, pagarLaPublicacion } from '../helpers/fixtures.js';

/** Topes chicos, como si el dueño los hubiera cargado en el panel. La parte para devoluciones es el 30% de cada uno. */
const TOPE_ADMIN = 100_000;
const TOPE_SUPER = 300_000;
const CBU = '0170099220000067797370';
const MOTIVO = 'el cliente transfirió dos veces lo mismo';
const MOTIVO_DE_DISPUTA = 'Resolución de prueba suficientemente larga';

describe('tope diario del equipo: todo lo que sale por su mano suma, y ninguna puerta lo pasa', () => {
  let app: Express;
  let topeAnterior: any = null;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  /** Cada caso usa una persona nueva: su cuenta del día empieza en cero. */
  const delEquipo = (adminRole: 'admin' | 'super_admin' | 'owner') =>
    crearUsuario({ role: 'admin', adminRole, permissions: ['dispute:confirm_manual_refund'] });
  const usado = async (u: any, cuando?: Date) => (await egresoDelDia(u.id, cuando)).total;

  const retiroAprobado = async (monto: number, saldo = monto) => {
    const persona: any = await crearUsuario({
      role: 'doer', dniVerified: true,
      bankingInfo: { accountHolder: 'Persona de Prueba', bankName: 'Mercado Pago', cbu: CBU },
      bankingInfoUpdatedAt: new Date(Date.now() - 48 * 3_600_000),
    });
    if (saldo > 0) await acreditarSaldo(String(persona.id), saldo, 'devolución de prueba', { tipo: 'refund' });
    const pedido: any = await WithdrawalRequest.create({
      userId: persona.id, amount: monto, status: 'approved', balanceBeforeWithdrawal: saldo, balanceAfterWithdrawal: saldo - monto,
      bankingInfo: { accountHolder: 'Persona de Prueba', bankName: 'Mercado Pago', cbu: CBU, accountType: 'savings' },
    } as any);
    return { persona, pedido };
  };
  const completar = (quien: any, pedido: any) => request(app).post(`/api/admin/withdrawals/${pedido.id}/complete`).set(con(quien)).send({ proofOfTransfer: '/uploads/payment-proofs/prueba.pdf' });
  const estadoDelRetiro = async (p: any) => ((await WithdrawalRequest.findByPk(p.id)) as any).status as string;
  const saldoDe = async (u: any) => Number(((await User.findByPk(u.id)) as any).balanceArs) || 0;

  const pagoPorTransferencia = async (monto: number) => {
    const cliente: any = await crearUsuario({ role: 'client' });
    const pago: any = await Payment.create({
      payerId: cliente.id, amount: monto, amountArs: monto, currency: 'ARS', status: 'completed', paymentType: 'job_publication', paymentMethod: 'bank_transfer', platformFee: 0, platformFeePercentage: 0,
    } as any);
    return { cliente, pago };
  };
  const reembolsar = (quien: any, pago: any) => request(app).post(`/api/admin/payments/${pago.id}/refund-transfer`).set(con(quien)).send({ destino: 'saldo', motivo: MOTIVO });

  /** Un contrato terminado hace un mes, con el pago del cliente confirmado: listo para pagarle al trabajador. */
  const paraPagar = async (monto: number) => {
    const hace30 = new Date(Date.now() - 30 * 86_400_000);
    const cliente: any = await crearUsuario({ role: 'client' });
    const trabajador: any = await crearUsuario({ role: 'doer', bankingInfo: { cbu: CBU, alias: 'doer.prueba' } });
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'completed', price: monto });
    const contrato: any = await crearContrato(
      { jobId: trabajo.id, clientId: cliente.id, doerId: trabajador.id },
      { status: 'completed', paymentStatus: 'pending_payout', escrowStatus: 'released', price: monto, startDate: new Date(hace30.getTime() - 86_400_000), endDate: hace30, clientConfirmedAt: hace30, completedAt: hace30 },
    );
    await Payment.create({
      contractId: contrato.id, payerId: cliente.id, recipientId: trabajador.id, amount: monto, currency: 'ARS', status: 'confirmed_for_payout',
      paymentType: 'contract_payment', paymentMethod: 'mercadopago', isEscrow: true, platformFee: 0, platformFeePercentage: 0, approvedAt: hace30,
    } as any);
    return contrato;
  };
  const marcarPagado = (quien: any, contrato: any) => request(app).post(`/api/admin/pending-payments/${contrato.id}/mark-paid`).set(con(quien)).send({});

  const disputaPagada = async (precio: number) => {
    const e: any = await crearEscenario({ trabajo: { price: precio, status: 'in_progress' }, contrato: { price: precio } });
    const pago: any = await Payment.create({
      contractId: e.contrato.id, payerId: e.cliente.id, recipientId: e.trabajador.id, amount: precio, currency: 'ARS', status: 'held_escrow',
      paymentType: 'contract_payment', paymentMethod: 'mercadopago', isEscrow: true, platformFee: 0, platformFeePercentage: 0, mercadopagoPaymentId: `tope-${Date.now()}-${precio}`,
    } as any);
    const disputa: any = await crearDisputa({ contractId: e.contrato.id, initiatedBy: e.cliente.id, against: e.trabajador.id }, { paymentId: pago.id });
    return { ...e, pago, disputa };
  };
  const resolver = (quien: any, disputa: any) => request(app).post(`/api/admin/disputes/${disputa.id}/resolve`).set(con(quien)).send({ resolution: MOTIVO_DE_DISPUTA, resolutionType: 'full_refund' });

  /** El cliente pidió cancelar con tiempo: por la regla le vuelve el precio entero como saldo. */
  const pedidoDeCancelacion = async (precio: number) => {
    const cliente: any = await crearUsuario({ role: 'client' });
    const trabajador: any = await crearUsuario({ role: 'doer' });
    const enDiezDias = new Date(Date.now() + 10 * 86_400_000);
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'in_progress', price: precio });
    await pagarLaPublicacion(trabajo);
    const contrato: any = await crearContrato(
      { jobId: trabajo.id, clientId: cliente.id, doerId: trabajador.id },
      { status: 'accepted', price: precio, startDate: enDiezDias, endDate: new Date(enDiezDias.getTime() + 86_400_000) },
    );
    const pedido: any = await ContractCancellationRequest.create({
      contractId: contrato.id, jobId: trabajo.id, requestedBy: cliente.id, otherPartyId: trabajador.id, reason: 'No nos ponemos de acuerdo con la fecha',
      status: 'pending', requestType: 'full_cancellation', category: 'other', priority: 'medium', previousJobStatus: 'in_progress', previousContractStatus: 'accepted',
    } as any);
    return { cliente, trabajador, trabajo, contrato, pedido };
  };
  const aprobarCancelacion = (quien: any, pedido: any, body: Record<string, unknown> = {}) =>
    request(app).post(`/api/admin/contracts/cancellation-requests/${pedido.id}/approve`).set(con(quien)).send({ resolutionNote: 'Se aprueba la cancelación pedida', ...body });
  const estadoDelPedido = async (p: any) => ((await ContractCancellationRequest.findByPk(p.id)) as any).status as string;
  const estadoDelContrato = async (c: any) => ((await Contract.findByPk(c.id)) as any).status as string;
  /** Los dos pedidos LEEN el pedido de cancelación antes de que cualquiera siga: el cruce pasa siempre, no cuando hay suerte. */
  const cruzados = async <T>(lanzar: () => Promise<T>[]): Promise<T[]> => {
    const original = ContractCancellationRequest.findByPk.bind(ContractCancellationRequest) as (...a: unknown[]) => Promise<unknown>;
    let leyeron = 0;
    let abrir!: () => void;
    const barrera = new Promise<void>((r) => { abrir = r; });
    const espia = jest.spyOn(ContractCancellationRequest, 'findByPk').mockImplementation((async (...a: unknown[]) => {
      const fila = await original(...a);
      leyeron += 1;
      const esDeLosDosPrimeros = leyeron <= 2;
      if (leyeron === 2) abrir();
      if (esDeLosDosPrimeros) await barrera;
      return fila;
    }) as any);
    try {
      return await Promise.all(lanzar());
    } finally {
      espia.mockRestore();
    }
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/withdrawals', (await import('../../server/routes/admin/withdrawals.js')).default);
    app.use('/api/admin/payments', (await import('../../server/routes/admin/payments.js')).default);
    app.use('/api/admin/pending-payments', (await import('../../server/routes/admin/pendingPayments.js')).default);
    app.use('/api/admin/disputes', (await import('../../server/routes/admin/disputes.js')).default);
    app.use('/api/admin/contracts', (await import('../../server/routes/admin/contracts.js')).default);
    topeAnterior = await conSistema(() => AppSetting.findOne({ where: { key: CLAVE_TOPES } }));
    await conSistema(() => AppSetting.destroy({ where: { key: CLAVE_TOPES } }));
    await conSistema(() => AppSetting.create({ key: CLAVE_TOPES, value: { admin: TOPE_ADMIN, super_admin: TOPE_SUPER } } as any));
  });

  beforeEach(() => {
    mockReembolsar.mockReset();
    mockReembolsar.mockResolvedValue({ refundId: 'refund-ok' });
  });

  afterAll(async () => {
    await conSistema(() => AppSetting.destroy({ where: { key: CLAVE_TOPES } })).catch(() => undefined);
    if (topeAnterior) await conSistema(() => AppSetting.create({ key: CLAVE_TOPES, value: topeAnterior.value } as any)).catch(() => undefined);
  });

  describe('retiros', () => {
    it('completar un retiro suma; el que ya no entra en el tope se frena sin tocar el saldo', async () => {
      const admin = await delEquipo('admin');
      const primero = await retiroAprobado(60_000);
      const segundo = await retiroAprobado(60_000);

      expect((await completar(admin, primero.pedido)).status).toBe(200);
      expect(await usado(admin)).toBe(60_000);

      const r = await completar(admin, segundo.pedido);
      expect(r.status).toBe(403);
      expect(r.body.message).toMatch(/tope diario/);
      expect(await estadoDelRetiro(segundo.pedido)).toBe('approved');
      expect(await saldoDe(segundo.persona)).toBe(60_000);
      expect(await usado(admin)).toBe(60_000);
    });

    it('dos retiros completados A LA VEZ no pasan el tope: sale uno solo', async () => {
      const admin = await delEquipo('admin');
      const uno = await retiroAprobado(60_000);
      const otro = await retiroAprobado(60_000);
      const respuestas = await Promise.all([completar(admin, uno.pedido), completar(admin, otro.pedido)]);
      expect(respuestas.map((r) => r.status).sort()).toEqual([200, 403]);
      expect(await usado(admin)).toBe(60_000);
    });

    it('el mismo retiro apretado dos veces suma una sola vez', async () => {
      const admin = await delEquipo('admin');
      const { pedido, persona } = await retiroAprobado(40_000);
      const respuestas = await Promise.all([completar(admin, pedido), completar(admin, pedido)]);
      expect(respuestas.filter((r) => r.status === 200)).toHaveLength(1);
      expect(await saldoDe(persona)).toBe(0);
      expect(await usado(admin)).toBe(40_000);
    });

    it('«en proceso» (el momento de transferir desde el banco) avisa ANTES si el retiro no entra', async () => {
      const admin = await delEquipo('admin');
      const { pedido } = await retiroAprobado(150_000);
      const r = await request(app).post(`/api/admin/withdrawals/${pedido.id}/processing`).set(con(admin)).send({});
      expect(r.status).toBe(403);
      expect(r.body.message).toMatch(/^Todavía no transfieras\./);
      expect(await estadoDelRetiro(pedido)).toBe('approved');
      expect(await usado(admin)).toBe(0);
    });

    it('un retiro que no se pudo completar no ocupa tope', async () => {
      const admin = await delEquipo('admin');
      const sinSaldo = await retiroAprobado(60_000, 0);
      expect((await completar(admin, sinSaldo.pedido)).status).not.toBe(200);
      expect(await usado(admin)).toBe(0);
    });

    it('el dueño no tiene tope, y lo que saca queda sumado', async () => {
      const owner = await delEquipo('owner');
      const { pedido } = await retiroAprobado(150_000);
      expect((await completar(owner, pedido)).status).toBe(200);
      expect(await usado(owner)).toBe(150_000);
    });
  });

  describe('reembolsos por transferencia', () => {
    it('suman en la parte de devoluciones; el que ya no entra se frena y no acredita nada', async () => {
      const admin = await delEquipo('admin'); // devoluciones: 30.000
      const uno = await pagoPorTransferencia(20_000);
      const dos = await pagoPorTransferencia(20_000);

      expect((await reembolsar(admin, uno.pago)).status).toBe(200);
      expect(await usado(admin)).toBe(20_000);

      const r = await reembolsar(admin, dos.pago);
      expect(r.status).toBe(403);
      expect(r.body.message).toMatch(/devoluciones/i);
      expect(await saldoDe(dos.cliente)).toBe(0);
      expect(((await Payment.findByPk(dos.pago.id)) as any).status).toBe('completed');
    });

    it('dos reembolsos a la vez no pasan la parte de devoluciones', async () => {
      const admin = await delEquipo('admin');
      const uno = await pagoPorTransferencia(20_000);
      const dos = await pagoPorTransferencia(20_000);
      const respuestas = await Promise.all([reembolsar(admin, uno.pago), reembolsar(admin, dos.pago)]);
      expect(respuestas.map((r) => r.status).sort()).toEqual([200, 403]);
      expect((await saldoDe(uno.cliente)) + (await saldoDe(dos.cliente))).toBe(20_000);
    });
  });

  describe('pago al trabajador', () => {
    it('lo ya usado en retiros cuenta: el pago que no entra se frena y el contrato queda por pagar', async () => {
      const admin = await delEquipo('admin');
      const { pedido } = await retiroAprobado(60_000);
      expect((await completar(admin, pedido)).status).toBe(200);

      const contrato = await paraPagar(50_000);
      const r = await marcarPagado(admin, contrato);
      expect(r.status).toBe(403);
      expect(r.body.code).toBe('CAP_EXCEEDED');
      expect(((await Contract.findByPk(contrato.id)) as any).paymentStatus).toBe('pending_payout');
      expect(await PaymentAction.count({ where: { contractId: contrato.id } })).toBe(0);
    });

    it('el que entra se paga y suma', async () => {
      const admin = await delEquipo('admin');
      const contrato = await paraPagar(50_000);
      expect((await marcarPagado(admin, contrato)).status).toBe(200);
      expect(await usado(admin)).toBe(50_000);
    });
  });

  describe('devolución por disputa', () => {
    it('la que no entra en el tope no sale: Mercado Pago no recibe el pedido y la disputa sigue abierta', async () => {
      const sup = await delEquipo('super_admin'); // devoluciones: 90.000
      const caso = await disputaPagada(95_000);
      const r = await resolver(sup, caso.disputa);
      expect(r.status).not.toBe(200);
      expect(r.body.message).toMatch(/devoluciones/i);
      expect(mockReembolsar).not.toHaveBeenCalled();
      expect(((await Dispute.findByPk(caso.disputa.id)) as any).status).toBe('open');
      expect(((await Payment.findByPk(caso.pago.id)) as any).status).toBe('held_escrow');
    });

    it('un acuerdo que las DOS PARTES aceptaron no se frena por el tope de quien lo ejecuta (soporte tiene cero), y queda sumado', async () => {
      const soporte = await crearUsuario({ role: 'admin', adminRole: 'support' });
      const caso = await disputaPagada(95_000);
      await Dispute.update({ agreementProposal: { tipo: 'reembolso_total' }, agreementAcceptedAt: new Date() } as any, { where: { id: caso.disputa.id } });
      const r = await request(app).post(`/api/admin/disputes/${caso.disputa.id}/ejecutar-acuerdo`).set(con(soporte)).send({});
      expect(r.body.message ?? '').not.toMatch(/tope/);
      expect(r.status).toBe(200);
      expect(mockReembolsar).toHaveBeenCalledTimes(1);
      expect(await usado(soporte)).toBe(95_000);
    });
  });

  describe('aprobación de una cancelación', () => {
    it('suma lo que reparte y, si no entra, no cambia NADA: el pedido sigue pendiente', async () => {
      const sup = await delEquipo('super_admin'); // devoluciones: 90.000
      const entra = await pedidoDeCancelacion(50_000);
      expect((await aprobarCancelacion(sup, entra.pedido)).status).toBe(200);
      expect(await usado(sup)).toBe(50_000);

      const noEntra = await pedidoDeCancelacion(50_000);
      const r = await aprobarCancelacion(sup, noEntra.pedido);
      expect(r.status).toBe(403);
      expect(r.body.message).toMatch(/devoluciones/i);
      expect(await estadoDelPedido(noEntra.pedido)).toBe('pending');
      expect(await estadoDelContrato(noEntra.contrato)).toBe('accepted');
      expect(await saldoDe(noEntra.cliente)).toBe(0);
    });

    it('un reparto a mano sin justificación se rechaza SIN aprobar el pedido ni cancelar el contrato', async () => {
      const owner = await delEquipo('owner');
      const caso = await pedidoDeCancelacion(30_000);
      const r = await aprobarCancelacion(owner, caso.pedido, { montoCliente: 10_000, justificacion: 'corta' });
      expect(r.status).toBe(400);
      expect(await estadoDelPedido(caso.pedido)).toBe('pending');
      expect(await estadoDelContrato(caso.contrato)).toBe('accepted');
    });

    it('un reparto a mano con montos imposibles se rechaza sin cambiar nada', async () => {
      const owner = await delEquipo('owner');
      for (const montos of [{ montoCliente: -5_000 }, { montoCliente: 'mucho' }, { montoCliente: 90_000 }]) {
        const caso = await pedidoDeCancelacion(30_000);
        const r = await aprobarCancelacion(owner, caso.pedido, { ...montos, justificacion: 'se acordó otro reparto con las dos partes' });
        expect(r.status).toBe(400);
        expect(await estadoDelPedido(caso.pedido)).toBe('pending');
        expect(await saldoDe(caso.cliente)).toBe(0);
      }
    });

    it('apretada dos veces a la vez, la plata se reparte UNA sola vez', async () => {
      const owner = await delEquipo('owner');
      const caso = await pedidoDeCancelacion(30_000);
      const respuestas = await cruzados(() => [aprobarCancelacion(owner, caso.pedido), aprobarCancelacion(owner, caso.pedido)].map((p) => p.then((r) => r)));
      expect(await saldoDe(caso.cliente)).toBe(30_000);
      expect(respuestas.filter((r) => r.status === 200)).toHaveLength(1);
      expect(await usado(owner)).toBe(30_000);
    });

    it('aprobar y rechazar a la vez: gana UNA de las dos, y la plata coincide con la que ganó', async () => {
      const owner = await delEquipo('owner');
      for (let vuelta = 0; vuelta < 3; vuelta++) {
        const caso = await pedidoDeCancelacion(30_000);
        const respuestas = await cruzados(() => [
          aprobarCancelacion(owner, caso.pedido).then((r) => r),
          request(app).post(`/api/admin/contracts/cancellation-requests/${caso.pedido.id}/reject`).set(con(owner)).send({ resolutionNote: 'No corresponde cancelar este contrato' }).then((r) => r),
        ]);
        expect(respuestas.filter((r) => r.status === 200)).toHaveLength(1);
        const aprobado = (await estadoDelPedido(caso.pedido)) === 'approved';
        expect(await saldoDe(caso.cliente)).toBe(aprobado ? 30_000 : 0);
        expect(await estadoDelContrato(caso.contrato)).toBe(aprobado ? 'cancelled' : 'accepted');
      }
    });
  });

  it('«hoy» es el día argentino: lo de hoy no cuenta mañana', async () => {
    const admin = await delEquipo('admin');
    const { pedido } = await retiroAprobado(40_000);
    expect((await completar(admin, pedido)).status).toBe(200);
    expect(await usado(admin)).toBe(40_000);
    expect(await usado(admin, new Date(Date.now() + 86_400_000))).toBe(0);
  });
});
