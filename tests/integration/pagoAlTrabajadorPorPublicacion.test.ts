import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Pagarle al trabajador un contrato que respaldó el pago de la PUBLICACIÓN.
 *
 * Caso real (2026-11-09): en el flujo normal el cliente paga al publicar y el contrato nace sin pago propio. «Pagos a trabajadores» solo listaba contratos con un
 * pago de contrato en «confirmado para pagar», así que un contrato terminado de ese flujo quedaba en `pending_payout` sin aparecer en ninguna lista, y marcarle
 * el pago al trabajador pedía saltearse el control (solo owner o super_admin, con justificación).
 *
 * Spec 009, T9: la lista y «marcar pagado» se cerraron (los cobros van al saldo); queda lo que sigue valiendo: el vínculo del pago con su trabajo.
 *
 * Base de pruebas real; nada sale a la red.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/services/invoiceService.js', () => ({
  __esModule: true,
  generateClientPaymentInvoice: async () => undefined,
  generateWorkerPaymentInvoice: async () => undefined,
  getUserInvoices: async () => [],
  getInvoiceById: async () => null,
}));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { PaymentProof } from '../../server/models/sql/PaymentProof.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { AuditLog } from '../../server/models/sql/AuditLog.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

describe('pagarle al trabajador un contrato respaldado por la publicación', () => {
  let cliente: any, trabajador: any, admin: any;
  const creados = { pagos: [] as string[], contratos: [] as string[], jobs: [] as string[] };
  const ids = () => [cliente, trabajador, admin].map((u) => u.id);
  const haceDias = (n: number) => new Date(Date.now() - n * 86_400_000);

  const pagoDePublicacion = async (over: Record<string, unknown> = {}) => {
    const p: any = await Payment.create({
      payerId: cliente.id, recipientId: null, amount: 10_000, amountArs: 10_000, currency: 'ARS', status: 'completed', paymentType: 'job_publication',
      paymentMethod: 'bank_transfer', platformFee: 0, platformFeePercentage: 0, approvedAt: haceDias(60), ...over,
    } as any);
    creados.pagos.push(p.id);
    return p;
  };

  /** Un trabajo pagado al publicarlo, con su contrato ya terminado y pendiente de pagarle al trabajador. */
  const escenario = async (opciones: { maxWorkers?: number; pagoEstado?: string; contrato?: Record<string, unknown>; terminadoHaceDias?: number } = {}) => {
    const pub = await pagoDePublicacion({ status: opciones.pagoEstado ?? 'completed' });
    const trabajo: any = await crearTrabajo(cliente.id, {
      status: 'completed', publicationPaid: true, publicationPaymentId: pub.id, maxWorkers: opciones.maxWorkers ?? 1,
    });
    creados.jobs.push(trabajo.id);
    const contrato: any = await crearContrato(
      { jobId: trabajo.id, clientId: cliente.id, doerId: trabajador.id },
      { status: 'completed', paymentStatus: 'pending_payout', escrowStatus: 'released', clientConfirmed: true, doerConfirmed: true, startDate: haceDias((opciones.terminadoHaceDias ?? 60) + 1), endDate: haceDias(opciones.terminadoHaceDias ?? 60), clientConfirmedAt: haceDias(opciones.terminadoHaceDias ?? 60), ...opciones.contrato },
    );
    creados.contratos.push(contrato.id);
    return { pub, trabajo, contrato };
  };

  beforeAll(async () => {
    cliente = await crearUsuario({ role: 'client' });
    trabajador = await crearUsuario({ role: 'doer' });
    admin = await crearUsuario({ role: 'admin', adminRole: 'admin' });
  });

  afterAll(async () => {
    try {
      await AuditLog.destroy({ where: { targetId: [...creados.pagos, ...creados.contratos] } as any });
      await PaymentProof.destroy({ where: { paymentId: creados.pagos } });
      await BalanceTransaction.destroy({ where: { userId: ids() } as any });
      await Notification.destroy({ where: { recipientId: ids() } });
      await Contract.destroy({ where: { id: creados.contratos }, force: true });
      await Job.destroy({ where: { id: creados.jobs }, force: true });
      await Payment.destroy({ where: { id: creados.pagos }, force: true } as any);
      await User.destroy({ where: { id: ids() }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  it('el pago de la publicación queda vinculado al trabajo (el trabajo lo sabe desde el pago)', async () => {
    const { pub, trabajo } = await escenario();
    expect(String(((await Payment.findByPk(pub.id)) as any).jobId)).toBe(String(trabajo.id));
  });

});
