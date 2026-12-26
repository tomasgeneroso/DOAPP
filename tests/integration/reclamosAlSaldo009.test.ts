import { describe, it, expect, beforeAll, beforeEach, jest } from '@jest/globals';
import { User } from '../../server/models/sql/User.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { crearEscenario, crearDisputa, crearUsuario } from '../helpers/fixtures.js';
import { PAGO_TRABAJADOR_RETENCION_DIAS } from '../../shared/constants/policies.js';

/**
 * Spec 009, T15: un reclamo resuelto por un admin no devuelve al medio de pago. Lo que le toca al cliente vuelve a su saldo con la fecha de T13, y el
 * cobro del trabajador se ajusta a la resolución (decisión del dueño, 2026-12-26):
 *   - devolución total: se anula su cobro;
 *   - devolución parcial: lo devuelto se descuenta de su cobro;
 *   - a favor del trabajador, o el resto de una parcial, si el cobro todavía no estaba: se le acredita con la fecha de siempre.
 * Antes, con el cobro ya acreditado al terminar (T6), la devolución total dejaba al trabajador con su cobro entero: la plataforma pagaba dos veces.
 */
const mp = { getPayment: jest.fn<(...args: any[]) => Promise<any>>(), refundPayment: jest.fn<(...args: any[]) => Promise<any>>(async () => ({ refundId: 'r-1' })) };
jest.mock('../../server/services/mercadopago.js', () => ({ __esModule: true, default: mp }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});

const DIA = 86_400_000;
const R = PAGO_TRABAJADOR_RETENCION_DIAS;
const PRECIO = 10_000;

describe('009 T15 · un reclamo resuelto va al saldo y ajusta el cobro del trabajador', () => {
  let admin: any;
  let resolver: any;
  let neto: (c: any, p: any) => number;

  beforeAll(async () => {
    admin = await crearUsuario({ role: 'admin', adminRole: 'owner' });
    ({ resolverDisputa: resolver } = await import('../../server/services/disputeResolution.js'));
    const { montoParaElTrabajador } = await import('../../server/services/payoutAmount.js');
    neto = (c, p) => montoParaElTrabajador(c, p).neto;
  });
  beforeEach(() => { mp.getPayment.mockReset(); mp.refundPayment.mockClear(); });

  /** Un contrato de 10.000 que terminó ayer, pagado por Mercado Pago hace 12 días. Con `cobrado`, el cobro del trabajador ya entró al saldo (T6). */
  async function reclamado(o: { cobrado: boolean; metodo?: string }) {
    const fin = new Date(Date.now() - DIA);
    const { cliente, trabajador, job, contrato } = (await crearEscenario({
      trabajo: { price: PRECIO, status: 'completed' },
      contrato: { status: 'completed', startDate: new Date(Date.now() - 3 * DIA), endDate: fin },
    })) as any;
    const pago: any = await Payment.create({
      contractId: contrato.id, payerId: cliente.id, recipientId: trabajador.id, amount: PRECIO, currency: 'ARS', status: 'held_escrow', paymentType: 'contract_payment',
      paymentMethod: o.metodo || 'mercadopago', mercadopagoPaymentId: o.metodo === 'bank_transfer' ? null : `mp-${Math.random()}`, isEscrow: true,
      platformFee: 0, platformFeePercentage: 0, approvedAt: new Date(Date.now() - 12 * DIA),
    } as any);
    const cobro = neto(contrato, pago);
    if (o.cobrado) {
      const { acreditarElCobroAlTerminar } = await import('../../server/services/cobroAlTerminar.js');
      await acreditarElCobroAlTerminar({ contract: contrato, payment: pago, job, monto: cobro });
    }
    // Abrir el reclamo congela el contrato y su pago (routes/disputes.ts).
    await Contract.update({ status: 'disputed' } as any, { where: { id: contrato.id } });
    await Payment.update({ status: 'disputed' } as any, { where: { id: pago.id } });
    const disputa = await crearDisputa({ contractId: contrato.id, initiatedBy: cliente.id, against: trabajador.id }, { paymentId: pago.id });
    return { cliente, trabajador, contrato, pago, disputa, fin, cobro };
  }
  const resolverComo = (d: any, tipo: string, extra: Record<string, unknown> = {}) =>
    resolver({ disputeId: d.id, tipo, resolucion: 'Resolución del equipo después de revisar las pruebas de las dos partes.', resueltoPor: String(admin.id), actor: 'admin', ...extra });
  const saldo = async (u: any) => Number(((await User.findByPk(u.id, { attributes: ['balanceArs'] })) as any).balanceArs) || 0;
  const asientos = async (u: any) => (await BalanceTransaction.findAll({ where: { userId: u.id } as any, order: [['createdAt', 'ASC']] })) as any[];
  const delCliente = async (u: any) => (await asientos(u)).filter((f) => f.type === 'refund');
  const sinHallazgos = async (...us: any[]) => {
    const { auditarSaldos } = await import('../../server/services/auditoriaSaldos.js');
    const ids = us.map((u) => String(u.id));
    return (await auditarSaldos()).hallazgos.filter((h: any) => ids.includes(String(h.userId)));
  };
  const ms = (iso: unknown) => (iso ? new Date(String(iso)).getTime() : iso);

  it('devolución total con el cobro ya acreditado: no llama a Mercado Pago, el cliente recibe la plata pendiente hasta el fin + días de reclamo y el cobro del trabajador se anula', async () => {
    const c = await reclamado({ cobrado: true });
    expect(await saldo(c.trabajador)).toBe(c.cobro);

    const r = await resolverComo(c.disputa, 'full_refund');

    expect(r).toMatchObject({ ok: true });
    expect(mp.refundPayment).not.toHaveBeenCalled();
    const [vuelta] = await delCliente(c.cliente);
    expect([Number(vuelta?.amount), vuelta?.status, ms(vuelta?.metadata?.disponibleDesde)]).toEqual([PRECIO, 'pending', c.fin.getTime() + R * DIA]);
    expect(await saldo(c.trabajador)).toBe(0);
    expect(await sinHallazgos(c.cliente, c.trabajador)).toEqual([]);
  });

  it('devolución parcial con el cobro ya acreditado: lo devuelto se descuenta del cobro del trabajador', async () => {
    const c = await reclamado({ cobrado: true });

    const r = await resolverComo(c.disputa, 'partial_refund', { montoDevolucion: 3000 });

    expect(r).toMatchObject({ ok: true });
    expect(mp.refundPayment).not.toHaveBeenCalled();
    expect((await delCliente(c.cliente)).map((f) => [Number(f.amount), f.status])).toEqual([[3000, 'pending']]);
    expect(await saldo(c.trabajador)).toBe(c.cobro - 3000);
    expect(await sinHallazgos(c.cliente, c.trabajador)).toEqual([]);
  });

  it('a favor del trabajador con el reclamo abierto antes de que se acreditara: el cobro entra a su saldo con la fecha de siempre', async () => {
    const c = await reclamado({ cobrado: false });

    const r = await resolverComo(c.disputa, 'full_release');

    expect(r).toMatchObject({ ok: true });
    const [cobro] = (await asientos(c.trabajador)).filter((f) => f.type === 'payment');
    expect([Number(cobro?.amount), String(cobro?.relatedContractId)]).toEqual([c.cobro, String(c.contrato.id)]);
    expect(cobro?.metadata?.disponibleDesde).toBeTruthy();
    expect(await saldo(c.trabajador)).toBe(c.cobro);
  });

  it('parcial sin el cobro acreditado: al trabajador se le acredita su cobro menos lo devuelto', async () => {
    const c = await reclamado({ cobrado: false });

    expect(await resolverComo(c.disputa, 'partial_refund', { montoDevolucion: 3000 })).toMatchObject({ ok: true });

    expect(await saldo(c.trabajador)).toBe(c.cobro - 3000);
    expect((await delCliente(c.cliente)).map((f) => Number(f.amount))).toEqual([3000]);
  });

  it('un pago por transferencia también vuelve al saldo, sin pedir una devolución hecha por fuera; y ya no se acepta marcarla como hecha por fuera', async () => {
    const c = await reclamado({ cobrado: true, metodo: 'bank_transfer' });
    const fuera = await resolverComo(c.disputa, 'full_refund', { devolucionManual: true });
    expect(fuera).toMatchObject({ ok: false, codigo: 'DEVOLUCION_AL_SALDO' });
    expect(await saldo(c.trabajador)).toBe(c.cobro);

    expect(await resolverComo(c.disputa, 'full_refund')).toMatchObject({ ok: true });
    expect((await delCliente(c.cliente)).map((f) => Number(f.amount))).toEqual([PRECIO]);
    expect(await saldo(c.trabajador)).toBe(0);
  });

  it('resolver dos veces no descuenta dos veces', async () => {
    const c = await reclamado({ cobrado: true });
    await Promise.all([resolverComo(c.disputa, 'partial_refund', { montoDevolucion: 3000 }), resolverComo(c.disputa, 'partial_refund', { montoDevolucion: 3000 })]);
    expect(await saldo(c.trabajador)).toBe(c.cobro - 3000);
    expect((await delCliente(c.cliente)).length).toBe(1);
  });

  it('un moderador (que no ve el libro del trabajador) resuelve a favor del trabajador con el cobro ya acreditado: no se acredita otra vez', async () => {
    const { comoUsuario } = await import('../../server/db/contextoRls.js');
    const moderador: any = await crearUsuario({ role: 'admin', adminRole: 'moderator' });
    const c = await reclamado({ cobrado: true });
    // La premisa: con la seguridad por filas, el moderador no ve el libro del trabajador. La resolución lo lee como sistema, y la acreditación
    // (`anotarElCobroDelContrato`) también mira como sistema si ya estaba: las dos cosas evitan acreditarlo de nuevo.
    if (process.env.RLS_ACTIVO !== 'false') {
      expect(await comoUsuario(String(moderador.id), 'moderator', () => BalanceTransaction.count({ where: { userId: c.trabajador.id } as any }))).toBe(0);
    }

    const r = await comoUsuario(String(moderador.id), 'moderator', () =>
      resolver({ disputeId: c.disputa.id, tipo: 'full_release', resolucion: 'Resolución del equipo después de revisar las pruebas de las dos partes.', resueltoPor: String(moderador.id), actor: 'admin' }),
    );

    expect(r).toMatchObject({ ok: true });
    expect((await asientos(c.trabajador)).filter((f) => f.type === 'payment')).toHaveLength(1);
    expect(await saldo(c.trabajador)).toBe(c.cobro);
  });
});
