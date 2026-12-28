import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 009, T25c (R13, dueño, 2026-12-28): «Si existe una disputa o ticket contra el usuario, este no puede retirar o utilizar su saldo. Para que pueda
 * utilizar o retirar, un usuario debe tener conducta limpia.» Se mira por la ruta de verdad (`/api/balance` y el pedido de retiro), con las dos partes:
 * quien reclama y quien recibe el reclamo, y un ticket de otra persona y uno propio.
 */
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: { sendToUser: async () => undefined } }));

import { User } from '../../server/models/sql/User.model.js';
import { Ticket } from '../../server/models/sql/Ticket.model.js';
import { Dispute } from '../../server/models/sql/Dispute.model.js';
import { WithdrawalRequest } from '../../server/models/sql/WithdrawalRequest.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { crearUsuario, crearTrabajo, crearContrato, crearDisputa } from '../helpers/fixtures.js';

const H = 3_600_000;

describe('009 T25c · conducta limpia: con un reclamo o un reporte en su contra no se usa ni se retira el saldo', () => {
  let app: Express;
  const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const usuarios: string[] = [];
  const tickets: string[] = [];
  const disputas: string[] = [];

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/balance', (await import('../../server/routes/balance.js')).default);
  });
  afterAll(async () => {
    try {
      await Ticket.destroy({ where: { id: tickets }, force: true } as any);
      await Dispute.destroy({ where: { id: disputas }, force: true } as any);
      await WithdrawalRequest.destroy({ where: { userId: usuarios } as any, force: true } as any);
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  /** Una persona con $3.000 ya liquidados (un ajuste sin fecha de espera) y su cuenta de Mercado Pago para retirar sin costo. */
  const conSaldo = async () => {
    const u: any = await crearUsuario({
      role: 'worker', dniVerified: true, balanceArs: 3000,
      bankingInfo: { accountHolder: 'Persona de Prueba', bankName: 'Mercado Pago', cbu: '0000003100010000000001' },
      bankingInfoUpdatedAt: new Date(Date.now() - 48 * H),
    } as any);
    usuarios.push(u.id);
    await BalanceTransaction.create({
      userId: u.id, type: 'adjustment', amount: 3000, balanceBefore: 0, balanceAfter: 3000, description: 'Saldo de prueba ya liquidado', status: 'completed', metadata: {},
    } as any);
    return u;
  };
  const resumen = async (u: any) => (await request(app).get('/api/balance').set(como(u))).body;
  const disputaEntre = async (quienReclama: any, contra: any, status = 'open') => {
    const job = await crearTrabajo(quienReclama.id, { status: 'in_progress' });
    const c = await crearContrato({ jobId: job.id, clientId: quienReclama.id, doerId: contra.id }, { status: 'disputed' });
    const d: any = await crearDisputa({ contractId: c.id, initiatedBy: quienReclama.id, against: contra.id }, { status });
    disputas.push(d.id);
    return d;
  };
  const ticketSobre = async (sobre: any, creadoPor: any, status = 'open') => {
    const t: any = await Ticket.create({
      ticketNumber: `T-${Date.now()}${Math.floor(Math.random() * 1000)}`, subject: 'Reporte de usuario', category: 'report_user', priority: 'medium', status,
      createdBy: creadoPor.id, relatedUser: sobre.id, messages: [],
    } as any);
    tickets.push(t.id);
    return t;
  };

  it('sin nada en contra: lo liquidado se usa y se retira', async () => {
    const u = await conSaldo();
    const r = await resumen(u);
    expect([Number(r.disponibleParaRetirar ?? r.balance), Number(r.saldoParaPagar), r.frenadoPorConducta]).toEqual([3000, 3000, null]);
  });

  it('con un reclamo abierto en su contra: nada para usar ni retirar, el retiro da 409 y no se crea; al resolverse, vuelve', async () => {
    const u = await conSaldo();
    const cliente = await crearUsuario({ role: 'client' });
    usuarios.push(cliente.id);
    const d = await disputaEntre(cliente, u);

    const r = await resumen(u);
    expect([Number(r.disponibleParaRetirar ?? r.balance), Number(r.saldoParaPagar)]).toEqual([0, 0]);
    expect(r.frenadoPorConducta).toMatchObject({ disputas: 1, reportes: 0 });
    expect(r.frenadoPorConducta.message).toMatch(/^Tenés un reclamo abierto en tu contra: hasta que se resuelva, no podés usar ni retirar tu saldo\./);
    // El motivo no dice quién reclamó.
    expect(JSON.stringify(r.frenadoPorConducta)).not.toContain(String(cliente.id));

    const retiro = await request(app).post('/api/balance/withdraw').set(como(u)).send({ aceptaCostoPasarela: true });
    expect([retiro.status, retiro.body.code]).toEqual([409, 'SALDO_FRENADO_POR_CONDUCTA']);
    expect(await WithdrawalRequest.count({ where: { userId: u.id } as any })).toBe(0);
    // El saldo no se pierde: sigue igual.
    expect(Number(((await User.findByPk(u.id)) as any).balanceArs)).toBe(3000);

    await Dispute.update({ status: 'resolved_released' } as any, { where: { id: d.id } as any });
    const despues = await resumen(u);
    expect([Number(despues.disponibleParaRetirar ?? despues.balance), Number(despues.saldoParaPagar), despues.frenadoPorConducta]).toEqual([3000, 3000, null]);
  });

  it('quien reclama no queda frenado: la regla es «en su contra»', async () => {
    const u = await conSaldo();
    const otro = await crearUsuario({ role: 'worker' });
    usuarios.push(otro.id);
    await disputaEntre(u, otro);
    expect((await resumen(u)).frenadoPorConducta).toBeNull();
  });

  it('un reporte de otra persona sin cerrar frena; uno propio, o uno ya cerrado, no', async () => {
    const u = await conSaldo();
    const otra = await crearUsuario({ role: 'client' });
    usuarios.push(otra.id);
    await ticketSobre(u, u); // propio: un pedido de ayuda a su nombre
    await ticketSobre(u, otra, 'closed');
    expect((await resumen(u)).frenadoPorConducta).toBeNull();

    const abierto = await ticketSobre(u, otra, 'in_progress');
    const r = await resumen(u);
    expect(r.frenadoPorConducta).toMatchObject({ disputas: 0, reportes: 1 });
    expect(r.frenadoPorConducta.message).toMatch(/^Tenés un reporte abierto en tu contra/);
    expect(Number(r.saldoParaPagar)).toBe(0);

    await Ticket.update({ status: 'resolved' } as any, { where: { id: abierto.id } as any });
    expect((await resumen(u)).frenadoPorConducta).toBeNull();
  });
});
