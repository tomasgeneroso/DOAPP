import { describe, it, expect, beforeAll, afterAll, beforeEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * «Detalles del pago» (Pagos a trabajadores), pedido del dueño 2026-12-02: cuando quien trabajó no cargó sus datos bancarios, el equipo le pide que los cargue desde ahí
 * (aviso en DOAPP y correo), y se ve cuándo se le pidió. Además, quien cobra por Lemon con solo su alias o su $lemontag SÍ tiene dónde cobrar (el cartel miraba solo el CBU).
 */
const mockAvisoGeneral = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('../../server/services/email.js', () => ({
  __esModule: true,
  default: new Proxy({}, { get: (_t, p) => (p === 'sendAvisoGeneral' ? (...a: unknown[]) => mockAvisoGeneral(...a) : async () => true) }),
}));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/invoiceService.js', () => ({ __esModule: true, generateWorkerPaymentInvoice: async () => undefined, getUserInvoices: async () => [], getInvoiceById: async () => null }));

import { Notification } from '../../server/models/sql/Notification.model.js';
import { User } from '../../server/models/sql/User.model.js';
import { conSistema } from '../../server/db/contextoRls.js';
import { crearUsuario, crearEscenario } from '../helpers/fixtures.js';

let app: Express;
let admin: any;
let comun: any;
const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
const CBU = '0170099220000067797370';

/** Un contrato terminado esperando que el equipo le pague a quien trabajó. */
const porPagarA = async (bankingInfo: Record<string, unknown> | null) => {
  const e: any = await crearEscenario({
    trabajador: { bankingInfo },
    trabajo: { status: 'completed' },
    contrato: { status: 'completed', paymentStatus: 'pending_payout', escrowStatus: 'released' },
  });
  return e;
};
const pedir = (quien: any, contrato: any, body: Record<string, unknown> = {}) => request(app).post(`/api/admin/pending-payments/${contrato.id}/request-banking-info`).set(con(quien)).send(body);
const avisosDe = (userId: string) => conSistema(() => Notification.findAll({ where: { recipientId: userId, category: 'payment' } as any })) as Promise<any[]>;

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/admin/pending-payments', (await import('../../server/routes/admin/pendingPayments.js')).default);
  admin = await crearUsuario({ role: 'admin', adminRole: 'admin' });
  comun = await crearUsuario({ role: 'doer' });
});
beforeEach(() => {
  mockAvisoGeneral.mockReset();
  mockAvisoGeneral.mockResolvedValue(true);
});

describe('pedirle los datos bancarios a quien trabajó', () => {
  it('le llega el aviso dentro de DOAPP y por correo, con el mismo texto y el enlace para cargarlos', async () => {
    const e = await porPagarA(null);
    const r = await pedir(admin, e.contrato);
    expect(r.status).toBe(200);
    const avisos = await avisosDe(e.trabajador.id);
    expect(avisos).toHaveLength(1);
    expect(avisos[0].title).toMatch(/datos para pagarte/i);
    expect(avisos[0].actionUrl).toBe('/settings?tab=banking');
    expect(mockAvisoGeneral).toHaveBeenCalledTimes(1);
    expect(String(mockAvisoGeneral.mock.calls[0][3])).toBe(avisos[0].message);
  });

  it('la nota que escribe el equipo viaja en el mensaje', async () => {
    const e = await porPagarA(null);
    expect((await pedir(admin, e.contrato, { nota: 'Pasame el CBU de Mercado Pago, por favor' })).status).toBe(200);
    expect((await avisosDe(e.trabajador.id))[0].message).toContain('Pasame el CBU de Mercado Pago, por favor');
  });

  it('un segundo pedido el mismo día no se manda: no se le insiste, y se dice cuándo se le pidió', async () => {
    const e = await porPagarA(null);
    expect((await pedir(admin, e.contrato)).status).toBe(200);
    const otra = await pedir(admin, e.contrato);
    expect(otra.status).toBe(429);
    expect(otra.body.code).toBe('PEDIDO_RECIENTE');
    expect(otra.body.enviadoEl).toBeTruthy();
    expect(await avisosDe(e.trabajador.id)).toHaveLength(1);
    expect(mockAvisoGeneral).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['con CBU', { bankName: 'Banco Prueba', accountHolder: 'Persona de Prueba', cbu: CBU }],
    ['solo con alias', { bankName: 'Banco Prueba', accountHolder: 'Persona de Prueba', alias: 'persona.prueba.mp' }],
    ['solo con $lemontag', { bankName: 'Lemon', accountHolder: 'Persona de Prueba', lemonTag: '$personaprueba' }],
  ])('quien ya cargó dónde cobrar (%s) no recibe el pedido', async (_caso, banking) => {
    const e = await porPagarA(banking);
    const r = await pedir(admin, e.contrato);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('YA_TIENE_DATOS_DE_COBRO');
    expect(await avisosDe(e.trabajador.id)).toHaveLength(0);
  });

  it('solo el equipo lo pide', async () => {
    const e = await porPagarA(null);
    expect((await pedir(comun, e.contrato)).status).toBe(403);
    expect(await avisosDe(e.trabajador.id)).toHaveLength(0);
  });

  it('un contrato que no existe o un id roto se contestan con palabras', async () => {
    expect((await request(app).post('/api/admin/pending-payments/no-es-un-id/request-banking-info').set(con(admin)).send({})).status).toBe(400);
    expect((await request(app).post('/api/admin/pending-payments/00000000-0000-4000-8000-000000000000/request-banking-info').set(con(admin)).send({})).status).toBe(404);
  });
});

describe('«Detalles del pago» sabe si hay dónde cobrar y si ya se pidió', () => {
  const detalle = async (contrato: any) => (await request(app).get(`/api/admin/pending-payments/${contrato.id}`).set(con(admin))).body.data;

  it('sin datos: avisa que no hay dónde cobrar; después de pedirlos, cuándo se pidió', async () => {
    const e = await porPagarA(null);
    const antes = await detalle(e.contrato);
    expect([antes.worker.hasBankingInfo, antes.worker.pedidoDeDatos]).toEqual([false, null]);
    await pedir(admin, e.contrato);
    const despues = await detalle(e.contrato);
    expect(despues.worker.hasBankingInfo).toBe(false);
    expect(new Date(despues.worker.pedidoDeDatos.enviadoEl).getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it('con solo el alias o el $lemontag SÍ hay dónde cobrar', async () => {
    for (const banking of [{ bankName: 'Banco Prueba', alias: 'persona.prueba.mp' }, { bankName: 'Lemon', lemonTag: '$personaprueba' }]) {
      const e = await porPagarA(banking);
      expect((await detalle(e.contrato)).worker.hasBankingInfo).toBe(true);
    }
  });
});

afterAll(async () => {
  try {
    await conSistema(() => User.destroy({ where: { id: [admin?.id, comun?.id].filter(Boolean) } as any, force: true }));
  } catch {
    /* la limpieza no hace fallar la prueba */
  }
});
