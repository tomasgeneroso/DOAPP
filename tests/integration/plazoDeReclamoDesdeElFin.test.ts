import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 009, T3 (dueño, 2026-12-24: «que se reclame hasta 10+7 pero se liquide en 13+7»):
 *  - El plazo para reclamar se cuenta desde la fecha de fin del contrato (`endDate`, que una extensión aprobada actualiza), no desde la última
 *    escritura del contrato: antes cualquier cambio posterior (el estado del pago, una nota) lo estiraba.
 *  - La liquidación sigue con la regla vieja (desde la confirmación), salvo que caiga ANTES de que venza el reclamo: ahí espera (C4: el reclamo
 *    se resuelve antes de liberar la plata).
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { sequelize } from '../../server/config/database.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';
import { pagableDesde } from '../../server/services/liberacionDeSaldo.js';

const DIA = 86_400_000;

describe('009 T3 · reclamo desde el fin, liquidación como estaba', () => {
  let app: Express;
  let cliente: any, trabajador: any;
  const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/disputes', (await import('../../server/routes/disputes.js')).default);
    cliente = await crearUsuario({ role: 'client' });
    trabajador = await crearUsuario({ role: 'worker' });
  });

  const terminado = async (finHaceDias: number, escritoHaceDias: number) => {
    const job = await crearTrabajo(cliente.id);
    const fin = new Date(Date.now() - finHaceDias * DIA);
    const c = await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, {
      startDate: new Date(fin.getTime() - 4 * 3_600_000), endDate: fin, status: 'completed', clientConfirmedAt: fin,
    });
    await sequelize.query(`UPDATE contracts SET updated_at = now() - (:d * interval '1 day') WHERE id = :id`, { replacements: { d: escritoHaceDias, id: c.id } });
    return c;
  };
  const reclamar = (c: any) => request(app).post('/api/disputes').set(como(cliente)).send({
    contractId: String(c.id), reason: 'No quedó bien', description: 'El trabajo quedó mal hecho y no lo quiso arreglar.', category: 'quality_issues',
  });

  it('terminó hace 8 días y el sistema lo tocó ayer: ya no se puede reclamar', async () => {
    const r = await reclamar(await terminado(8, 1));
    expect(r.status).toBe(400);
    expect(String(r.body.message)).toMatch(/expirado/);
  });

  it('terminó hace 5 días: se puede reclamar', async () => {
    const r = await reclamar(await terminado(5, 5));
    expect(r.status).toBe(201);
  });

  it('T24c: al abrirse el reclamo, a quien trabaja le llega que su cobro quedó congelado y qué fecha se frena (en la app, sin un segundo correo)', async () => {
    const c: any = await terminado(2, 2);
    const desde = new Date(Date.now() + 5 * DIA);
    const { BalanceTransaction } = await import('../../server/models/sql/BalanceTransaction.model.js');
    await BalanceTransaction.create({
      userId: trabajador.id, type: 'payment', amount: 4000, balanceBefore: 0, balanceAfter: 4000, description: 'Cobro por el trabajo', status: 'completed',
      relatedContractId: c.id, metadata: { disponibleDesde: desde.toISOString() },
    } as any);
    const r = await reclamar(c);
    expect(r.status).toBe(201);
    const { Notification } = await import('../../server/models/sql/Notification.model.js');
    const avisos: any[] = await Notification.findAll({ where: { recipientId: trabajador.id, relatedId: c.id, title: 'Tu cobro de $4.000 quedó congelado por un reclamo' } as any });
    expect(avisos).toHaveLength(1);
    const { fechaArgentinaCorta } = await import('../../shared/pagos/plazosDeLaGarantia.js');
    expect(avisos[0].message).toContain(`tus $4.000 ya no se liquidan el ${fechaArgentinaCorta(desde, false)}. Quedan congelados hasta que se resuelva`);
    expect([avisos[0].type, avisos[0].actionUrl]).toEqual(['warning', `/contracts/${c.id}`]);
  });

  it('T24c: sin el cobro en el saldo todavía, el aviso dice que lo que cobra queda congelado, sin fecha ni monto', async () => {
    const c: any = await terminado(3, 3);
    expect((await reclamar(c)).status).toBe(201);
    const { Notification } = await import('../../server/models/sql/Notification.model.js');
    const aviso: any = await Notification.findOne({ where: { recipientId: trabajador.id, relatedId: c.id, title: 'Lo que cobrás quedó congelado por un reclamo' } as any });
    expect(aviso?.message).toMatch(/queda congelado hasta que se resuelva, y no se puede retirar mientras tanto\.$/);
  });

  it('liquidación: con la confirmación después del fin, la regla vieja (confirmación + 7)', () => {
    const fin = new Date('2027-01-10T21:00:00Z');
    const confirmado = new Date('2027-01-13T21:00:00Z');
    expect(pagableDesde({ endDate: fin, clientConfirmedAt: confirmado } as any).toISOString()).toBe('2027-01-20T21:00:00.000Z');
  });

  it('liquidación: confirmado antes del fin, espera a que venza el reclamo (fin + 7)', () => {
    const fin = new Date('2027-01-10T21:00:00Z');
    const confirmado = new Date('2027-01-08T21:00:00Z');
    expect(pagableDesde({ endDate: fin, clientConfirmedAt: confirmado } as any).toISOString()).toBe('2027-01-17T21:00:00.000Z');
  });
});
