import { describe, it, expect, beforeAll, beforeEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * POST /api/admin/disputes/:id/resolve — la ruta que reparte la plata de un contrato en conflicto.
 *
 * Lo que había (era la copia VIEJA del movimiento de dinero; el servicio resolverDisputa, que ya tiene el
 * libro, la exclusión mutua y el tope de devoluciones, sólo lo usaban el cron de silencio y los acuerdos):
 *  - Marcaba el pago y la disputa como reembolsados ANTES de pedirle el reembolso a MercadoPago y se tragaba el
 *    error: si MercadoPago fallaba, la disputa quedaba cerrada como "reembolsada" sin que saliera un peso.
 *  - En el reembolso total calculaba `amountArs - commission` con campos que el pago no tiene: daba 0 y
 *    MercadoPago devolvía TODO el pago, comisión incluida.
 *  - No miraba si la disputa ya estaba resuelta.
 *  - Un fallo al avisar por mail o socket, DESPUÉS de mover la plata, respondía 500.
 */

const mockReembolsar = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('../../server/services/mercadopago.js', () => ({
  __esModule: true,
  default: { refundPayment: (...a: unknown[]) => mockReembolsar(...a), getPayment: async () => ({}) },
}));
const mockMail = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('../../server/services/email.js', () => ({
  __esModule: true,
  default: new Proxy({}, { get: (_t, p) => (p === 'sendDisputeResolvedEmail' ? (...a: unknown[]) => mockMail(...a) : async () => true) }),
}));

import { Payment } from '../../server/models/sql/Payment.model.js';
import { Dispute } from '../../server/models/sql/Dispute.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { crearEscenario, crearUsuario, crearDisputa } from '../helpers/fixtures.js';

describe('resolver una disputa: la plata sale por el servicio, no por una copia vieja (y desde 009 T15, al saldo)', () => {
  let app: Express;
  let admin: any, soporte: any, adminComun: any, moderador: any, sinPermiso: any, soporteConPermiso: any, dueno: any;
  const PERMISO = 'dispute:confirm_manual_refund';
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  /** Contrato de $50.000 pagado con $55.000 (precio + $5.000 de comisión) por MercadoPago, y una disputa abierta. */
  const armar = async (over: { mpId?: string | null } = {}) => {
    const e: any = await crearEscenario({ trabajo: { price: 50000, status: 'in_progress' }, contrato: { price: 50000 } });
    const mpId = over.mpId === undefined ? String(900000 + Math.floor(Math.random() * 99999)) : over.mpId;
    const pago: any = await Payment.create({
      contractId: e.contrato.id, payerId: e.cliente.id, recipientId: e.trabajador.id, amount: 55000, currency: 'ARS',
      status: 'held_escrow', paymentType: 'contract_payment', paymentMethod: mpId ? 'mercadopago' : 'bank_transfer',
      isEscrow: true, platformFee: 5000, platformFeePercentage: 10, ...(mpId ? { mercadopagoPaymentId: mpId } : {}),
    } as any);
    const disputa: any = await crearDisputa({ contractId: e.contrato.id, initiatedBy: e.cliente.id, against: e.trabajador.id }, { paymentId: pago.id });
    return { e, pago, disputa };
  };
  const resolver = (quien: any, id: string, body: Record<string, unknown>) =>
    request(app).post(`/api/admin/disputes/${id}/resolve`).set(con(quien)).send({ resolution: 'Resolución de prueba suficientemente larga', ...body });
  const estadoDe = async (id: string) => ((await Dispute.findByPk(id)) as any).status as string;
  const pagoDe = async (id: string) => (await Payment.findByPk(id)) as any;
  /** Lo que volvió al saldo del cliente por reclamos: [monto, estado] (spec 009, T15). */
  const devueltoAlSaldo = async (u: any): Promise<Array<[number, string]>> =>
    ((await BalanceTransaction.findAll({ where: { userId: u.id, type: 'refund' } as any, order: [['createdAt', 'ASC']] })) as any[]).map((f) => [Number(f.amount), String(f.status)]);

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/disputes', (await import('../../server/routes/admin/disputes.js')).default);
    admin = await crearUsuario({ role: 'admin', adminRole: 'super_admin', permissions: [PERMISO] });
    sinPermiso = await crearUsuario({ role: 'admin', adminRole: 'super_admin', permissions: [] });
    soporteConPermiso = await crearUsuario({ role: 'admin', adminRole: 'support', permissions: [PERMISO] });
    dueno = await crearUsuario({ role: 'admin', adminRole: 'owner' });
    soporte = await crearUsuario({ role: 'admin', adminRole: 'support' });
    adminComun = await crearUsuario({ role: 'admin', adminRole: 'admin' });
    moderador = await crearUsuario({ role: 'admin', adminRole: 'moderator' });
  });

  beforeEach(() => {
    mockReembolsar.mockReset();
    mockReembolsar.mockResolvedValue({ refundId: 'refund-ok' });
    mockMail.mockReset();
    mockMail.mockResolvedValue(true);
  });

  // Spec 009, T15: la devolución de un reclamo va al saldo del cliente (pendiente hasta la fecha de T13), sin pedirle nada a Mercado Pago, y ya no
  // hay devolución «hecha por fuera». Lo que probaba la caída de Mercado Pago (que la disputa no se cierre si la plata no se movió) lo prueba ahora
  // el tope del equipo (topeDiarioDelEquipo: «la que no entra en el tope no sale»).

  it('el reembolso total devuelve el PRECIO del trabajo al saldo del cliente, no el total pagado: la comisión no se devuelve', async () => {
    const { e, pago, disputa } = await armar();
    const r = await resolver(admin, disputa.id, { resolutionType: 'full_refund' });
    expect(r.status).toBe(200);
    expect(mockReembolsar).not.toHaveBeenCalled();
    expect(await devueltoAlSaldo(e.cliente)).toEqual([[50000, 'pending']]);
    expect(await estadoDe(disputa.id)).toBe('resolved_refunded');
    // Spec 009, T16: lo devuelto está en el libro del cliente (con el pago), no en `refundedAmount`, que es lo que volvió por Mercado Pago.
    const p = await pagoDe(pago.id);
    expect([Number(p.refundedAmount) || 0, p.status, p.metadata?.cerradoAlSaldo]).toEqual([0, 'completed', true]);
  });

  it('una devolución parcial devuelve el monto pedido', async () => {
    const { e, disputa } = await armar();
    const r = await resolver(admin, disputa.id, { resolutionType: 'partial_refund', refundAmount: 20000 });
    expect(r.status).toBe(200);
    expect((await devueltoAlSaldo(e.cliente)).map(([m]) => m)).toEqual([20000]);
    expect(await estadoDe(disputa.id)).toBe('resolved_partial');
  });

  it('una devolución parcial exige un monto válido; uno mayor al pago se limita a lo pagado', async () => {
    const { e, disputa } = await armar();
    for (const malo of [undefined, 0, -5, 'mucho', null]) {
      const r = await resolver(admin, disputa.id, { resolutionType: 'partial_refund', refundAmount: malo });
      expect([String(malo), r.status]).toEqual([String(malo), 400]);
    }
    expect(await devueltoAlSaldo(e.cliente)).toEqual([]);
    const r = await resolver(admin, disputa.id, { resolutionType: 'partial_refund', refundAmount: 9_999_999 });
    expect(r.status).toBe(200);
    expect((await devueltoAlSaldo(e.cliente))[0][0]).toBeLessThanOrEqual(55000);
  });

  it('una disputa ya resuelta no se vuelve a resolver (y no se devuelve dos veces)', async () => {
    const { e, disputa } = await armar();
    expect((await resolver(admin, disputa.id, { resolutionType: 'full_refund' })).status).toBe(200);
    const otra = await resolver(admin, disputa.id, { resolutionType: 'full_refund' });
    expect(otra.status).toBe(409);
    expect((await devueltoAlSaldo(e.cliente)).length).toBe(1);
  });

  it('un pago por transferencia también vuelve al saldo, sin confirmar nada por fuera', async () => {
    const { e, pago, disputa } = await armar({ mpId: null });
    const r = await resolver(admin, disputa.id, { resolutionType: 'full_refund' });
    expect(r.status).toBe(200);
    expect(await devueltoAlSaldo(e.cliente)).toEqual([[50000, 'pending']]);
    expect((await pagoDe(pago.id)).metadata?.cerradoAlSaldo).toBe(true);
    expect(mockReembolsar).not.toHaveBeenCalled();
  });

  it('ya nadie da por hecha una devolución «por fuera», ni con el permiso ni el owner: 409 DEVOLUCION_AL_SALDO y la disputa sigue abierta', async () => {
    // El moderador no entra: la base no le muestra el pago (hallazgo anotado en la spec 009, T15) y la devolución no llega ni a esta comprobación.
    for (const quien of [admin, dueno, sinPermiso]) {
      const { e, pago, disputa } = await armar({ mpId: null });
      const r = await resolver(quien, disputa.id, { resolutionType: 'full_refund', devolucionManual: true });
      expect([quien.adminRole, r.status, r.body.code]).toEqual([quien.adminRole, 409, 'DEVOLUCION_AL_SALDO']);
      expect(await estadoDe(disputa.id)).toBe('open');
      expect((await pagoDe(pago.id)).status).toBe('held_escrow');
      expect(await devueltoAlSaldo(e.cliente)).toEqual([]);
    }
  });

  it('un admin común (rol "admin") puede resolver una disputa: la documentación le da las disputas', async () => {
    const { disputa } = await armar();
    const r = await resolver(adminComun, disputa.id, { resolutionType: 'full_release' });
    expect(r.status).toBe(200);
    expect(await estadoDe(disputa.id)).toBe('resolved_released');
  });

  it('el rol moderator resuelve a favor del trabajador', async () => {
    const { disputa } = await armar();
    const r = await resolver(moderador, disputa.id, { resolutionType: 'full_release' });
    expect(r.status).toBe(200);
    expect(await estadoDe(disputa.id)).toBe('resolved_released');
  });

  it('009 T25b: el permiso viejo salió del panel de Roles y del catálogo; guardado en una ficha (como lo tiene `soporteConPermiso`) no habilita nada', () => {
    const roles = readFileSync(join(process.cwd(), 'server/routes/admin/roles.ts'), 'utf8');
    expect(roles).not.toContain('DISPUTE_CONFIRM_MANUAL_REFUND');
    expect(readFileSync(join(process.cwd(), 'server/config/permissions.ts'), 'utf8')).not.toContain('DISPUTE_CONFIRM_MANUAL_REFUND');
    expect(readFileSync(join(process.cwd(), 'server/routes/admin/disputes.ts'), 'utf8')).not.toContain('confirm_manual_refund');
  });

  describe('ejecutar un acuerdo aceptado por las partes', () => {
    const conAcuerdo = async (mpId: string | null) => {
      const a = await armar({ mpId });
      await Dispute.update({ agreementProposal: { tipo: 'reembolso_total' }, agreementAcceptedAt: new Date() } as any, { where: { id: a.disputa.id } });
      return a;
    };
    const ejecutar = (quien: any, id: string, body: Record<string, unknown> = {}) =>
      request(app).post(`/api/admin/disputes/${id}/ejecutar-acuerdo`).set(con(quien)).send(body);

    it('soporte ejecuta un acuerdo: la devolución va al saldo del cliente, sin Mercado Pago', async () => {
      for (const mpId of [String(800000 + Math.floor(Math.random() * 99999)), null]) {
        const { e, disputa } = await conAcuerdo(mpId);
        const r = await ejecutar(soporte, disputa.id);
        expect(r.status).toBe(200);
        expect(await devueltoAlSaldo(e.cliente)).toEqual([[50000, 'pending']]);
      }
      expect(mockReembolsar).not.toHaveBeenCalled();
    });

    it('pedir que la devolución se dé por hecha por fuera se rechaza (400 DEVOLUCION_AL_SALDO) y no cierra nada', async () => {
      for (const quien of [soporte, soporteConPermiso, admin]) {
        const { e, disputa, pago } = await conAcuerdo(null);
        const r = await ejecutar(quien, disputa.id, { devolucionManual: true });
        expect([r.status, r.body.code]).toEqual([400, 'DEVOLUCION_AL_SALDO']);
        expect(await estadoDe(disputa.id)).toBe('open');
        expect((await pagoDe(pago.id)).status).toBe('held_escrow');
        expect(await devueltoAlSaldo(e.cliente)).toEqual([]);
      }
    });
  });

  it('liberar el pago al trabajador no pide ningún reembolso', async () => {
    const { disputa } = await armar();
    const r = await resolver(admin, disputa.id, { resolutionType: 'full_release' });
    expect(r.status).toBe(200);
    expect(mockReembolsar).not.toHaveBeenCalled();
    expect(await estadoDe(disputa.id)).toBe('resolved_released');
  });

  it('si el mail de aviso falla DESPUÉS de mover la plata, la ruta responde 200 (no 500) y la disputa queda resuelta', async () => {
    const { disputa } = await armar();
    mockMail.mockRejectedValue(new Error('SMTP caído'));
    const r = await resolver(admin, disputa.id, { resolutionType: 'full_release' });
    expect(r.status).toBe(200);
    expect(await estadoDe(disputa.id)).toBe('resolved_released');
  });

  it('sólo owner, super_admin y moderator resuelven: soporte recibe 403 y no cambia nada', async () => {
    const { disputa } = await armar();
    const r = await resolver(soporte, disputa.id, { resolutionType: 'full_refund' });
    expect(r.status).toBe(403);
    expect(await estadoDe(disputa.id)).toBe('open');
    expect(mockReembolsar).not.toHaveBeenCalled();
  });

  it('una disputa inexistente es 404', async () => {
    const r = await resolver(admin, '123e4567-e89b-12d3-a456-426614174000', { resolutionType: 'full_release' });
    expect(r.status).toBe(404);
  });
});
