import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 009, T21 (C6): support también aprueba retiros, nadie aprueba ni mueve su propio retiro, y cada paso deja la marca de quién, con qué rol y
 * cuándo, en el retiro y en el registro de auditoría. El tope diario del equipo se mantiene: el de support es $0, así que aprueba (o rechaza) pero
 * no transfiere; procesar y completar sigue siendo de admin, super_admin y owner.
 */
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: { sendToUser: async () => undefined } }));

import { User } from '../../server/models/sql/User.model.js';
import { WithdrawalRequest } from '../../server/models/sql/WithdrawalRequest.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { AuditLog } from '../../server/models/sql/AuditLog.model.js';
import { conSistema } from '../../server/db/contextoRls.js';
import { crearUsuario, crearTrabajo, crearContrato, crearDisputa } from '../helpers/fixtures.js';

const CBU = '0000003100012345678901';

describe('support aprueba retiros, con marca, y nadie aprueba el suyo (009 T21)', () => {
  let app: Express;
  let support: any, admin: any;
  const creados: string[] = [];
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const cuenta = { accountHolder: 'Persona de Prueba', bankName: 'Mercado Pago', cbu: CBU, accountType: 'savings' };

  /** Alguien (del equipo o no) con $5.000 disponibles y un retiro pedido. */
  const conRetiroPedido = async (quien?: any): Promise<any> => {
    const u: any = quien ?? (await crearUsuario({ role: 'doer', dniVerified: true }));
    creados.push(u.id);
    await conSistema(() => User.update({ dniVerified: true, bankingInfo: { accountHolder: 'Persona de Prueba', bankName: 'Mercado Pago', cbu: CBU }, bankingInfoUpdatedAt: new Date(Date.now() - 48 * 3_600_000) } as any, { where: { id: u.id } as any, individualHooks: true }));
    const { acreditarSaldo } = await import('../../server/services/quotePayment.js');
    await conSistema(() => acreditarSaldo(String(u.id), 5_000, 'devolución de prueba', { tipo: 'refund' }));
    const r = await request(app).post('/api/balance/withdraw').set(con(u)).send({ bankingInfo: cuenta });
    expect([r.status, r.body.message]).toEqual([201, expect.anything()]);
    return conSistema(() => WithdrawalRequest.findOne({ where: { userId: u.id } as any, order: [['createdAt', 'DESC']] }));
  };
  const accion = (w: any, paso: string, quien: any) => request(app).post(`/api/admin/withdrawals/${w.id}/${paso}`).set(con(quien)).send({ proofOfTransfer: 'comprobante-009', rejectionReason: 'Motivo de prueba' });
  const releer = (w: any): Promise<any> => conSistema(() => WithdrawalRequest.findByPk(w.id));
  const auditoria = async (accionDeAuditoria: string, w: any): Promise<any> => {
    for (let i = 0; i < 20; i++) {
      const fila = await conSistema(() => AuditLog.findOne({ where: { action: accionDeAuditoria, targetId: String(w.id) } as any }));
      if (fila) return fila;
      await new Promise((r) => setTimeout(r, 100));
    }
    return null;
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/balance', (await import('../../server/routes/balance.js')).default);
    app.use('/api/admin/withdrawals', (await import('../../server/routes/admin/withdrawals.js')).default);
    support = await crearUsuario({ role: 'admin', adminRole: 'support' });
    admin = await crearUsuario({ role: 'admin', adminRole: 'admin' });
  });

  afterAll(async () => {
    try {
      await conSistema(async () => {
        await WithdrawalRequest.destroy({ where: { userId: creados } as any });
        await BalanceTransaction.destroy({ where: { userId: creados } as any });
      });
    } catch {
      /* el próximo DROP SCHEMA lo limpia */
    }
  });

  it('support ve la lista y aprueba un retiro ajeno; la marca queda en el retiro y en la auditoría', async () => {
    const w = await conRetiroPedido();
    const lista = await request(app).get('/api/admin/withdrawals?status=pending&limit=200').set(con(support));
    expect(lista.status).toBe(200);
    expect(lista.body.withdrawals.some((x: any) => x.id === w.id)).toBe(true);

    const antes = Date.now();
    const r = await accion(w, 'approve', support);
    expect([r.status, r.body.message]).toEqual([200, expect.anything()]);
    const despues = await releer(w);
    expect(despues.status).toBe('approved');
    expect(despues.metadata.marcas.aprobado).toEqual({ por: String(support.id), rol: 'support', el: expect.any(String) });
    expect(new Date(despues.metadata.marcas.aprobado.el).getTime()).toBeGreaterThanOrEqual(antes - 1000);
    const log = await auditoria('withdrawal.approve', w);
    expect([String(log?.performedBy), log?.adminRole]).toEqual([String(support.id), 'support']);
  });

  it('support no transfiere (su tope diario es $0): procesar y completar quedan para admin, y cada paso suma su marca', async () => {
    const w = await conRetiroPedido();
    expect((await accion(w, 'approve', support)).status).toBe(200);
    expect((await accion(w, 'processing', support)).status).toBe(403);
    expect((await accion(w, 'complete', support)).status).toBe(403);
    expect((await releer(w)).status).toBe('approved');

    expect((await accion(w, 'processing', admin)).status).toBe(200);
    expect((await accion(w, 'complete', admin)).status).toBe(200);
    const fin = await releer(w);
    expect(fin.status).toBe('completed');
    expect(fin.metadata.marcas).toEqual({
      aprobado: { por: String(support.id), rol: 'support', el: expect.any(String) },
      procesado: { por: String(admin.id), rol: 'admin', el: expect.any(String) },
      completado: { por: String(admin.id), rol: 'admin', el: expect.any(String) },
    });
    expect(String((await auditoria('withdrawal.complete', w))?.performedBy)).toBe(String(admin.id));
  });

  it('support tampoco aprueba lo que espera: con un reclamo abierto después del pedido, se frena igual que con admin', async () => {
    const u: any = await crearUsuario({ role: 'doer', dniVerified: true, bankingInfo: { accountHolder: 'Persona de Prueba', bankName: 'Mercado Pago', cbu: CBU }, bankingInfoUpdatedAt: new Date(Date.now() - 48 * 3_600_000) });
    creados.push(u.id);
    const cliente: any = await crearUsuario({ role: 'client' });
    const trabajo: any = await crearTrabajo(cliente.id, { price: 30_000, status: 'completed' });
    const contrato: any = await crearContrato({ jobId: trabajo.id, clientId: cliente.id, doerId: u.id }, { status: 'completed', price: 30_000 });
    const { acreditarSaldo } = await import('../../server/services/quotePayment.js');
    await conSistema(() => acreditarSaldo(u.id, 30_000, 'Cobro por el trabajo', { tipo: 'payment', relatedModel: 'Contract', relatedId: contrato.id }));
    expect((await request(app).post('/api/balance/withdraw').set(con(u)).send({ bankingInfo: cuenta })).status).toBe(201);
    const w: any = await conSistema(() => WithdrawalRequest.findOne({ where: { userId: u.id } as any }));
    await conSistema(() => crearDisputa({ contractId: contrato.id, initiatedBy: cliente.id, against: u.id } as any, { status: 'open' } as any));
    const r = await accion(w, 'approve', support);
    expect([r.status >= 400, r.body.code]).toEqual([true, 'RETIRO-CON-RESPALDO-EN-ESPERA']);
    expect((await releer(w)).status).toBe('pending');
  });

  it('support rechaza un retiro ajeno, con marca', async () => {
    const w = await conRetiroPedido();
    expect((await accion(w, 'reject', support)).status).toBe(200);
    const fin = await releer(w);
    expect([fin.status, fin.metadata.marcas.rechazado.por, fin.metadata.marcas.rechazado.rol]).toEqual(['rejected', String(support.id), 'support']);
  });

  it('nadie aprueba, procesa, completa ni rechaza su propio retiro: ni support ni admin', async () => {
    for (const quien of [support, admin]) {
      const w = await conRetiroPedido(quien);
      for (const paso of ['approve', 'processing', 'complete', 'reject']) {
        const r = await accion(w, paso, quien);
        // Support no procesa ni completa ningún retiro (lo frena su rol antes de mirar de quién es).
        const codigo = quien === support && ['processing', 'complete'].includes(paso) ? expect.anything() : 'RETIRO_PROPIO';
        expect([quien.adminRole, paso, r.status, r.body.code ?? r.body.message]).toEqual([quien.adminRole, paso, 403, codigo]);
      }
      expect((await releer(w)).status).toBe('pending');
      // Otra persona del equipo sí puede.
      expect((await accion(w, 'approve', quien === support ? admin : support)).status).toBe(200);
      await conSistema(() => WithdrawalRequest.update({ status: 'cancelled' } as any, { where: { id: w.id } as any }));
    }
  });
});
