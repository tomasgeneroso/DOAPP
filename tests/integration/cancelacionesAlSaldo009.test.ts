import { describe, it, expect, beforeAll, beforeEach, jest } from '@jest/globals';
import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';
import { PAGO_TRABAJADOR_RETENCION_DIAS } from '../../shared/constants/policies.js';

/**
 * Spec 009, T14: una cancelación ya no devuelve al medio de pago. Lo que le toca al cliente vuelve a su saldo, con el monto de siempre (9.1 a 9.3),
 * y no se puede usar ni retirar hasta la fecha de T13 (el fin pactado más los días de reclamo, o la liberación de Mercado Pago si es posterior):
 * hasta entonces es «a favor pendiente». La compensación del trabajador en una cancelación tardía espera la misma fecha (decisión del dueño,
 * 2026-12-26: «el dinero está disponible para cualquier tipo de uso cuando el plazo se cumpla»).
 */
const mp = { getPayment: jest.fn<(...args: any[]) => Promise<any>>(), refundPayment: jest.fn<(...args: any[]) => Promise<any>>() };
jest.mock('../../server/services/mercadopago.js', () => ({ __esModule: true, default: mp }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});

const DIA = 86_400_000;
const R = PAGO_TRABAJADOR_RETENCION_DIAS;

describe('009 T14 · las cancelaciones vuelven al saldo con la fecha de T13', () => {
  let liquidar: any;
  let cliente: any;

  beforeAll(async () => {
    ({ liquidarCancelacionDePublicacion: liquidar } = await import('../../server/services/jobCancellation.js'));
    cliente = await crearUsuario({ role: 'client' });
  });
  beforeEach(() => { mp.getPayment.mockReset(); mp.refundPayment.mockReset(); });

  /** Una publicación de 36.000 pagada (42.511,27), que termina dentro de `finEnDias` días. */
  async function publicacion(o: { metodo?: string; aprobadoHaceDias?: number; finEnDias: number; trabajadores?: string[]; empiezaEnHoras?: number }) {
    const pago: any = await Payment.create({
      payerId: cliente.id, recipientId: cliente.id, amount: 42511.27, amountArs: 42511.27, currency: 'ARS', status: 'held_escrow',
      paymentType: 'job_publication', paymentMethod: o.metodo || 'mercadopago', platformFee: 3600, processingCharge: 1781.22,
      mercadopagoStatus: 'approved', mercadopagoPaymentId: o.metodo === 'bank_transfer' ? null : `mp-${Math.random()}`,
      approvedAt: new Date(Date.now() - (o.aprobadoHaceDias ?? 12) * DIA),
    } as any);
    const fin = new Date(Date.now() + o.finEnDias * DIA);
    const inicio = new Date(Math.min(Date.now() + (o.empiezaEnHoras ?? 120) * 3600000, fin.getTime() - 3600000));
    const job: any = await Job.create({
      title: 'Arreglo de canilla', summary: 'Canilla que gotea en la cocina', description: 'Canilla que gotea en la cocina, hay que cambiar el cuerito o la canilla entera segun se vea',
      price: 36000, clientId: cliente.id, status: 'open', category: 'Reparaciones', tags: [], location: 'Almagro', remoteOk: false,
      startDate: inicio, endDate: fin, endDateFlexible: false, allowCounterOffers: true, singleDelivery: true, urgency: 'medium', experienceLevel: 'intermediate',
      permanentlyCancelled: false, publicationPaid: true, publicationPaymentId: pago.id, selectedWorkers: o.trabajadores || [],
    } as any);
    return { pago, job, fin };
  }
  const cancelar = (job: any, salida: 'saldo' | 'devolucion', horasHastaInicio = 120) =>
    liquidar(job, { aprobada: true, horasHastaInicio, actor: { id: String(cliente.id), tipo: 'cliente' }, motivo: 'prueba', salida });
  const saldo = async (id: string) => Number(((await User.findByPk(id, { attributes: ['balanceArs'] })) as any).balanceArs) || 0;
  const asiento = async (userId: string, jobId: string): Promise<any> => {
    const filas = await BalanceTransaction.findAll({ where: { userId } as any, order: [['createdAt', 'DESC']] });
    return filas.find((f: any) => String(f.metadata?.jobId) === String(jobId));
  };
  const ms = (iso: string | undefined) => (iso ? new Date(iso).getTime() : iso);

  it('pedir la devolución al medio de pago no llama a Mercado Pago: vuelve al saldo, con el mismo monto que la salida «saldo», pendiente hasta el fin + días de reclamo', async () => {
    const porSaldo = await publicacion({ finEnDias: 6 });
    const conSaldo = await cancelar(porSaldo.job, 'saldo');
    const porMedio = await publicacion({ finEnDias: 6 });
    const antes = await saldo(cliente.id);
    const r = await cancelar(porMedio.job, 'devolucion');

    expect(mp.refundPayment).not.toHaveBeenCalled();
    expect(mp.getPayment).not.toHaveBeenCalled();
    expect([r.salida, r.devueltoPorMp]).toEqual(['saldo', 0]);
    expect(r.liq.aCliente).toBe(conSaldo.liq.aCliente);
    const fila = await asiento(cliente.id, porMedio.job.id);
    expect([fila.status, Number(fila.amount)]).toEqual(['pending', conSaldo.liq.aCliente]);
    expect(ms(fila.metadata.disponibleDesde)).toBe(ms(new Date(porMedio.fin.getTime() + R * DIA).toISOString()));
    expect(await saldo(cliente.id)).toBe(antes);
    expect(String(((await Payment.findByPk(porMedio.pago.id)) as any).status)).not.toBe('refunded');
  });

  it('una transferencia también espera el plazo de reclamo; con el plazo vencido vuelve al saldo en el momento', async () => {
    const futura = await publicacion({ metodo: 'bank_transfer', finEnDias: 3 });
    await cancelar(futura.job, 'saldo');
    const f1 = await asiento(cliente.id, futura.job.id);
    expect([f1.status, ms(f1.metadata.disponibleDesde)]).toEqual(['pending', ms(new Date(futura.fin.getTime() + R * DIA).toISOString())]);

    const vencida = await publicacion({ metodo: 'bank_transfer', finEnDias: -R - 2 });
    const antes = await saldo(cliente.id);
    const r = await cancelar(vencida.job, 'saldo');
    const f2 = await asiento(cliente.id, vencida.job.id);
    expect(f2.status).toBe('completed');
    expect(await saldo(cliente.id)).toBe(Math.round((antes + r.liq.aCliente) * 100) / 100);
  });

  it('cancelación tardía: la compensación del trabajador espera la misma fecha', async () => {
    const trabajador = await crearUsuario({ role: 'doer' });
    const { job, fin } = await publicacion({ finEnDias: 2, empiezaEnHoras: 3, trabajadores: [String(trabajador.id)] });
    const r = await cancelar(job, 'devolucion', 3);
    expect(mp.refundPayment).not.toHaveBeenCalled();
    expect(r.porTrabajador).toBeGreaterThan(0);
    const comp = await asiento(String(trabajador.id), job.id);
    expect(ms(comp.metadata.disponibleDesde)).toBe(ms(new Date(fin.getTime() + R * DIA).toISOString()));
  });

  it('la cancelación de un contrato (y el trabajador que no puede) toma la fecha de T13 del contrato', async () => {
    const { liberacionDelPagoDelContrato } = await import('../../server/services/liberacionDeSaldo.js');
    const t = await crearUsuario({ role: 'doer' });
    const job = await crearTrabajo(cliente.id, { status: 'in_progress', price: 5000 });
    const fin = new Date(Date.now() + 9 * DIA);
    const c: any = await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: t.id }, { status: 'in_progress', price: 5000, startDate: new Date(), endDate: fin });
    await Payment.create({
      contractId: c.id, payerId: cliente.id, recipientId: t.id, amount: 5000, currency: 'ARS', status: 'held_escrow', paymentType: 'contract_payment',
      paymentMethod: 'mercadopago', isEscrow: true, platformFee: 0, platformFeePercentage: 0, approvedAt: new Date(Date.now() - 12 * DIA),
    } as any);
    const r = await liberacionDelPagoDelContrato(String(c.id));
    expect(ms(r.disponibleDesde)).toBe(ms(new Date(fin.getTime() + R * DIA).toISOString()));
  });

  it('T14b · bajar el presupuesto: aunque Mercado Pago ya liberó el pago, la diferencia queda a favor pendiente hasta el fin + días de reclamo', async () => {
    const { cambiarElPresupuesto } = await import('../../server/services/cambioDePresupuesto.js');
    const { job, fin } = await publicacion({ finEnDias: 6, aprobadoHaceDias: 12 });
    await Payment.update({ status: 'completed' } as any, { where: { id: job.publicationPaymentId } });
    const r: any = await cambiarElPresupuesto(String(job.id), { precioNuevo: 30000, motivo: 'Encontré una opción más barata', aceptaEfectos: true, por: String(cliente.id) });

    expect([r.tipo, r.aFavor, r.pendiente]).toEqual(['aplicado', 6000, true]);
    expect(ms(r.disponibleDesde)).toBe(fin.getTime() + R * DIA);
    const fila = await asiento(String(cliente.id), job.id);
    expect([fila.status, ms(fila.metadata.disponibleDesde)]).toEqual(['pending', fin.getTime() + R * DIA]);
  });
});
