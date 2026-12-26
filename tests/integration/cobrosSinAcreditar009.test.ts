import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 009, T11: `pending_payout` es la marca que dejan los cierres hasta que el cobro entra al saldo. Si la acreditación falló, el contrato no puede
 * quedar así sin que nadie se entere (la lista de «Pagos a trabajadores» ya no existe): un reintento lo acredita, una sola vez, y lo que el reintento
 * no pudo acreditar aparece en los pendientes del equipo. Y verificar la garantía de un contrato ya terminado no vuelve a poner la marca.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/invoiceService.js', () => ({
  __esModule: true, generateWorkerPaymentInvoice: async () => undefined, getUserInvoices: async () => [], getInvoiceById: async () => null,
}));

import { sequelize } from '../../server/config/database.js';
import { User } from '../../server/models/sql/User.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

const DIA = 86400000;

describe('009 T11 · cobros que no entraron al saldo', () => {
  let app: Express;
  let cliente: any, admin: any;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  const armar = async (o: { marcaHaceMin: number; conCredito?: boolean; paymentStatus?: string; pago?: string }) => {
    const trabajador = await crearUsuario({ role: 'worker', balanceArs: o.conCredito ? 5000 : 0 });
    const fin = new Date(Date.now() - 30 * DIA); // ya liquidado: el cobro suma al saldo sin fecha de espera
    const job = await crearTrabajo(cliente.id, { title: `Cobro ${Math.random()}`, status: 'completed', maxWorkers: 1, price: 5000 });
    const c: any = await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, {
      startDate: new Date(fin.getTime() - 3600000), endDate: fin, status: 'completed', price: 5000, commission: 0, paymentStatus: o.paymentStatus || 'pending_payout',
      clientConfirmed: true, doerConfirmed: true, clientConfirmedAt: fin, doerConfirmedAt: fin,
    });
    const pago: any = await Payment.create({
      contractId: c.id, payerId: cliente.id, recipientId: trabajador.id, amount: 5000, currency: 'ARS', status: o.pago || 'held_escrow',
      paymentType: 'contract_payment', paymentMethod: 'bank_transfer', isEscrow: true, platformFee: 0, platformFeePercentage: 0,
    } as any);
    if (o.conCredito) {
      await BalanceTransaction.create({ userId: trabajador.id, type: 'payment', amount: 5000, balanceBefore: 0, balanceAfter: 5000, description: 'Cobro', status: 'completed', relatedContractId: c.id } as any);
    }
    await sequelize.query(`UPDATE contracts SET updated_at = now() - (:min || ' minutes')::interval WHERE id = :id`, { replacements: { id: c.id, min: String(o.marcaHaceMin) } });
    return { trabajador, contrato: c, pago };
  };
  const contrato = async (id: string) => String(((await sequelize.query(`SELECT payment_status FROM contracts WHERE id = :id`, { replacements: { id } }))[0][0] as any).payment_status);
  const saldo = async (u: any) => Number(((await User.findByPk(u.id)) as any).balanceArs);
  const creditos = (id: string) => BalanceTransaction.count({ where: { relatedContractId: id, type: 'payment', status: 'completed' } as any });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/payments', (await import('../../server/routes/admin/payments.js')).default);
    cliente = await crearUsuario();
    admin = await crearUsuario({ role: 'admin', adminRole: 'owner' });
  });

  it('el reintento acredita una sola vez el cobro que falló, cierra la marca del que ya estaba y deja quieto el recién cerrado', async () => {
    const { reintentarCobrosSinAcreditar } = await import('../../server/services/cobroAlTerminar.js');
    const fallo = await armar({ marcaHaceMin: 60 });
    const yaEstaba = await armar({ marcaHaceMin: 60, conCredito: true });
    const recien = await armar({ marcaHaceMin: 1 });

    await reintentarCobrosSinAcreditar();
    expect([await contrato(fallo.contrato.id), await saldo(fallo.trabajador), await creditos(fallo.contrato.id)]).toEqual(['completed', 5000, 1]);
    expect(String(((await Payment.findByPk(fallo.pago.id)) as any).status)).toBe('completed');
    expect([await contrato(yaEstaba.contrato.id), await saldo(yaEstaba.trabajador), await creditos(yaEstaba.contrato.id)]).toEqual(['completed', 5000, 1]);
    expect([await contrato(recien.contrato.id), await saldo(recien.trabajador)]).toEqual(['pending_payout', 0]);

    await reintentarCobrosSinAcreditar();
    expect([await saldo(fallo.trabajador), await creditos(fallo.contrato.id)]).toEqual([5000, 1]);
  });

  it('lo que sigue sin acreditar aparece en los pendientes del equipo; lo recién cerrado, no', async () => {
    const { pendientesDelAdmin } = await import('../../server/services/pendientesDeAdmin.js');
    await sequelize.query(`UPDATE contracts SET payment_status = 'completed' WHERE payment_status = 'pending_payout'`);
    const trabado = await armar({ marcaHaceMin: 60 });
    await armar({ marcaHaceMin: 1 });
    const tarea = (await pendientesDelAdmin('owner')).tareas.find((t) => t.clave === 'cobrosSinAcreditar');
    expect(tarea?.cantidad).toBe(1);
    expect(tarea?.ruta).toBe('/admin/contracts?paymentStatus=pending_payout');
    expect((await pendientesDelAdmin('owner')).tareas.some((t) => t.clave === 'pagosAlTrabajador')).toBe(false);
    await sequelize.query(`UPDATE contracts SET payment_status = 'completed' WHERE id = :id`, { replacements: { id: trabado.contrato.id } });
  });

  it('verificar la garantía de un contrato ya terminado y acreditado no le vuelve a poner la marca ni le acredita otra vez', async () => {
    const { trabajador, contrato: c, pago } = await armar({ marcaHaceMin: 60, conCredito: true, paymentStatus: 'completed', pago: 'verified' });
    const r = await request(app).post(`/api/admin/payments/${pago.id}/verify-escrow`).set(con(admin)).send({});
    expect(r.status).toBe(200);
    expect([await contrato(c.id), await saldo(trabajador), await creditos(c.id)]).toEqual(['completed', 5000, 1]);
  });

  it('verificar la garantía de un contrato terminado cuyo cobro no entró lo acredita en ese momento', async () => {
    const { trabajador, contrato: c, pago } = await armar({ marcaHaceMin: 60, paymentStatus: 'escrow', pago: 'verified' });
    const r = await request(app).post(`/api/admin/payments/${pago.id}/verify-escrow`).set(con(admin)).send({});
    expect(r.status).toBe(200);
    expect([await contrato(c.id), await saldo(trabajador), await creditos(c.id)]).toEqual(['completed', 5000, 1]);
  });
});
