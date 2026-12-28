import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Terminar un contrato: una sola vez, y el trabajo termina con él.
 *
 * Lo que mostró la prueba a mano: «el dueño del trabajo sigue viendo "en curso" a pesar de haber aceptado ambas partes que se terminó».
 *  - La confirmación AUTOMÁTICA (a las 24 h) cerraba el contrato pero nunca el trabajo: quedaba «en curso» para siempre.
 *  - Para terminar el trabajo se miraban todos los contratos que alguna vez tuvo, también los cancelados: uno cancelado lo dejaba «en curso» aunque quien
 *    trabajó ya hubiera terminado y cobrado.
 * Y del pedido de «que se haga una sola vez»: confirmar no era a prueba de doble toque. Los dos pedidos de la segunda parte llegaban hasta el cierre y
 * cada uno liberaba el pago y, en un trabajo con varios lugares, le acreditaba el cobro al trabajador (cobraba dos veces).
 */
const mockCron: { corrida: null | (() => Promise<void>) } = { corrida: null };
jest.mock('node-cron', () => ({
  __esModule: true,
  default: { schedule: (_expr: string, fn: () => Promise<void>) => { mockCron.corrida = fn; } },
}));
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

describe('terminar un contrato: una sola vez, y el trabajo termina con él', () => {
  let app: Express;
  let app2: Express;
  let cliente: any, trabajador: any, otroTrabajador: any;
  const jobs: string[] = [];
  const contratos: string[] = [];
  const pagos: string[] = [];
  const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000);
  const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const confirmar = (id: string, quien: any) => request(app).post(`/api/contracts/${id}/confirm`).set(como(quien)).send({});
  const trabajoDe = async (id: string) => (await Job.findByPk(id)) as any;
  const contratoDe = async (id: string) => (await Contract.findByPk(id)) as any;

  const trabajo = async (over: Record<string, unknown> = {}) => {
    const t = await crearTrabajo(cliente.id, { status: 'in_progress', price: 5000, ...over });
    jobs.push(t.id);
    return t;
  };
  const contrato = async (jobId: string, doer: any, over: Record<string, unknown> = {}) => {
    const c = await crearContrato(
      { jobId, clientId: cliente.id, doerId: doer.id },
      { status: 'in_progress', paymentStatus: 'escrow', price: 2500, startDate: hace(5), endDate: hace(1), ...over },
    );
    contratos.push(c.id);
    return c;
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/contracts', (await import('../../server/routes/contracts.js')).default);
    app2 = express();
    app2.use(express.json());
    app2.use('/api/balance', (await import('../../server/routes/balance.js')).default);
    cliente = await crearUsuario({ role: 'client' });
    trabajador = await crearUsuario({ role: 'doer' });
    otroTrabajador = await crearUsuario({ role: 'doer' });
  });

  afterAll(async () => {
    const ids = [cliente.id, trabajador.id, otroTrabajador.id];
    try {
      await BalanceTransaction.destroy({ where: { userId: ids } });
      await Notification.destroy({ where: { recipientId: ids } });
      await Payment.destroy({ where: { id: pagos }, force: true } as any);
      await Contract.destroy({ where: { id: contratos }, force: true } as any);
      await Job.destroy({ where: { id: jobs }, force: true });
      await User.destroy({ where: { id: ids }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  describe('confirmando las dos partes', () => {
    it('un trabajo de un lugar: al confirmar las dos partes, el contrato y el trabajo quedan terminados', async () => {
      const t = await trabajo();
      const c = await contrato(t.id, trabajador, { price: 5000 });
      expect((await confirmar(c.id, cliente)).status).toBe(200);
      expect((await trabajoDe(t.id)).status).toBe('in_progress'); // falta la otra parte
      expect((await confirmar(c.id, trabajador)).status).toBe(200);
      expect((await contratoDe(c.id)).status).toBe('completed');
      expect((await trabajoDe(t.id)).status).toBe('completed');
    });

    it('DOS pedidos seguidos de la segunda parte: se termina una sola vez (200 y 409) y el trabajador cobra una sola vez', async () => {
      // Un trabajo de varios lugares es donde el cobro se acredita al saldo en el momento: ahí el doble toque pagaba dos veces.
      const t = await trabajo({ maxWorkers: 2 });
      const c = await contrato(t.id, trabajador);
      expect((await confirmar(c.id, cliente)).status).toBe(200);

      const [a, b] = await Promise.all([confirmar(c.id, trabajador), confirmar(c.id, trabajador)]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      // El segundo pedido recibe uno de los dos 409 según llegue: «ya se confirmó» (llegó mientras el primero cerraba) o «no se puede confirmar» (llegó cuando el contrato ya estaba terminado).
      const rechazado = a.status === 409 ? a.body.code : b.body.code;
      expect(['CONTRACT_ALREADY_CONFIRMED', 'CONTRACT_NOT_CONFIRMABLE']).toContain(rechazado);
      expect(await BalanceTransaction.count({ where: { userId: trabajador.id, type: 'payment', status: 'completed', metadata: { contractId: c.id } } as any })).toBe(1);
      expect((await contratoDe(c.id)).status).toBe('completed');
    });

    // 2026-12-07 («ya pagué al trabajador y sigue diciendo que debo pagarle»): el cierre a mano pasaba el pago propio del contrato a «completed» ANTES de que el
    // equipo le pagara al trabajador (el cierre automático no lo hace). El contrato salía de «Pagos a trabajadores» —que lista los pagos «confirmados para pagar»—,
    // «Marcar como pagado» lo rechazaba y el panel decía «falta pagar al trabajador» para siempre. Además tomaba CUALQUIER pago del contrato, aunque estuviera devuelto.
    // Spec 009, T6: el cobro va al saldo al terminar, así que el contrato queda pagado (`completed`) y un pago que esperaba la salida (`confirmed_for_payout`)
    // también; un pago DEVUELTO no se toca nunca (lo de 2026-12-07: antes se tomaba cualquier pago del contrato).
    it.each([['confirmed_for_payout', 'completed'], ['refunded', 'refunded']])('el pago propio del contrato (%s) queda en %s al confirmar las dos partes', async (estado, queda) => {
      const t = await trabajo();
      const c = await contrato(t.id, trabajador, { price: 5000 });
      const pago: any = await Payment.create({
        payerId: cliente.id, recipientId: trabajador.id, contractId: c.id, jobId: t.id, amount: 5000, currency: 'ARS', status: estado,
        paymentType: 'contract_payment', paymentMethod: 'bank_transfer', platformFee: 0, platformFeePercentage: 0, isEscrow: true, approvedAt: hace(3),
      } as any);
      pagos.push(pago.id);
      await confirmar(c.id, cliente);
      expect((await confirmar(c.id, trabajador)).status).toBe(200);
      expect((await contratoDe(c.id)).paymentStatus).toBe('completed');
      expect(((await Payment.findByPk(pago.id)) as any).status).toBe(queda);
      // Ya no espera en «Pagos a trabajadores»: la plata está en su saldo y sale por un retiro.
      const { explicarPagoAlTrabajador } = await import('../../server/services/pagosAlTrabajador.js');
      expect((await explicarPagoAlTrabajador(c.id)).enLaLista).toBe(false);
    });

    it('la primera parte también: dos toques seguidos a «terminó el trabajo» proponen una sola vez', async () => {
      const t = await trabajo();
      const c = await contrato(t.id, trabajador, { price: 5000 });
      const [a, b] = await Promise.all([confirmar(c.id, cliente), confirmar(c.id, cliente)]);
      expect([a.status, b.status].filter((s) => s === 200)).toHaveLength(1);
      expect((await contratoDe(c.id)).status).toBe('awaiting_confirmation');
    });

    it('las dos partes a la vez: nunca quedan las dos confirmaciones SIN cierre (o se completa, o gana una y la otra recibe el aviso)', async () => {
      // Si los pedidos se atienden uno tras otro es «propone y acepta» (se completa); si llegan juntos, gana uno y el otro recibe 409. Lo que no puede
      // pasar es lo de antes: las dos confirmaciones puestas y el contrato esperando para siempre (el cierre automático solo mira contratos con alguna sin confirmar).
      const t = await trabajo();
      const c = await contrato(t.id, trabajador, { price: 5000 });
      const [a, b] = await Promise.all([confirmar(c.id, cliente), confirmar(c.id, trabajador)]);
      expect([a.status, b.status].filter((s) => s === 200).length).toBeGreaterThanOrEqual(1);
      const despues = await contratoDe(c.id);
      expect(despues.clientConfirmed && despues.doerConfirmed && despues.status === 'awaiting_confirmation').toBe(false);
    });
  });

  describe('cuándo termina el trabajo', () => {
    it('un contrato CANCELADO del mismo trabajo no impide que termine (antes lo dejaba «en curso» para siempre)', async () => {
      const t = await trabajo({ maxWorkers: 2 });
      await contrato(t.id, otroTrabajador, { status: 'cancelled', paymentStatus: 'refunded' });
      const c = await contrato(t.id, trabajador);
      await confirmar(c.id, cliente);
      await confirmar(c.id, trabajador);
      expect((await trabajoDe(t.id)).status).toBe('completed');
    });

    it('un contrato vigente que todavía no terminó SÍ lo mantiene «en curso»', async () => {
      const t = await trabajo({ maxWorkers: 2 });
      await contrato(t.id, otroTrabajador, { status: 'in_progress' });
      const c = await contrato(t.id, trabajador);
      await confirmar(c.id, cliente);
      await confirmar(c.id, trabajador);
      expect((await contratoDe(c.id)).status).toBe('completed');
      expect((await trabajoDe(t.id)).status).toBe('in_progress');
    });
  });

  describe('confirmación automática (a las 24 h)', () => {
    const correrElCron = async () => {
      const { startAutoConfirmContractsJob } = await import('../../server/jobs/autoConfirmContracts.js');
      startAutoConfirmContractsJob();
      expect(mockCron.corrida).toBeTruthy();
      await mockCron.corrida!();
    };

    it('cierra el contrato Y el trabajo (antes el trabajo quedaba «en curso» para siempre)', async () => {
      const t = await trabajo();
      const c = await contrato(t.id, trabajador, { status: 'awaiting_confirmation', awaitingConfirmationAt: hace(2), clientConfirmed: true, doerConfirmed: false, price: 5000 });
      await correrElCron();
      expect((await contratoDe(c.id)).status).toBe('completed');
      expect((await trabajoDe(t.id)).status).toBe('completed');
    });

    it('un contrato con las DOS confirmaciones que quedó «esperando confirmación» se cierra ya, sin esperar el plazo (estado que no debería existir)', async () => {
      const t = await trabajo();
      const c = await contrato(t.id, trabajador, { status: 'awaiting_confirmation', awaitingConfirmationAt: new Date(), clientConfirmed: true, doerConfirmed: true, price: 5000 });
      await correrElCron();
      expect((await contratoDe(c.id)).status).toBe('completed');
      expect((await trabajoDe(t.id)).status).toBe('completed');
      // y los avisos dicen la verdad: no «se confirmó automáticamente» (las dos partes ya habían confirmado)
      const avisos: any[] = await Notification.findAll({ where: { relatedId: c.id } as any });
      expect(avisos.length).toBeGreaterThanOrEqual(2);
      for (const aviso of avisos) expect(String(aviso.message)).not.toContain('automáticamente');
      // Al cliente, cómo se cerró. Al trabajador, desde la spec 009 (T24a), el aviso de su cobro: terminó y la fecha desde la que lo puede retirar.
      const alCliente = avisos.filter((a) => String(a.recipientId) === String(c.clientId));
      expect(alCliente.map((a) => String(a.message))).toEqual([expect.stringContaining('ya habían confirmado')]);
      const alTrabajador = avisos.filter((a) => String(a.recipientId) === String(c.doerId));
      expect(alTrabajador.map((a) => String(a.title))).toEqual([expect.stringMatching(/^Cobraste \$5\.000: se liquida el \d+\/\d+\/\d{4}$/)]);
    });

    it('lo mismo si el contrato quedó «en progreso» con las dos confirmaciones (y no se puede puntuar a quien trabajó hasta que cierra)', async () => {
      const t = await trabajo();
      const c = await contrato(t.id, trabajador, { status: 'in_progress', clientConfirmed: true, doerConfirmed: true, price: 5000 });
      await correrElCron();
      expect((await contratoDe(c.id)).status).toBe('completed');
    });

    it('correrla dos veces no repite el cierre: un solo asiento de pago pendiente', async () => {
      const t = await trabajo();
      const c = await contrato(t.id, trabajador, { status: 'awaiting_confirmation', awaitingConfirmationAt: hace(2), clientConfirmed: true, doerConfirmed: false, price: 5000 });
      await correrElCron();
      await correrElCron();
      expect(await BalanceTransaction.count({ where: { userId: trabajador.id, type: 'payment', relatedContractId: c.id } as any })).toBe(1);
    });

    // Lo que vio el dueño (captura del 2026-11-27): el mismo cobro dos veces. Un contrato ya cerrado y cobrado volvió a quedar abierto (un reclamo que se
    // cierra restaura el estado anterior; un administrador puede cambiarlo) y al cerrarse de nuevo se anotó otra vez.
    const cobrosDe = (doer: any, contractId: string) => BalanceTransaction.findAll({ where: { userId: doer.id, type: 'payment', relatedContractId: contractId } as any }) as Promise<any[]>;
    const saldoDe = async (u: any) => Number(((await User.findByPk(u.id)) as any).balanceArs);
    const reabrir = (id: string, extra: Record<string, unknown> = {}) => Contract.update({ status: 'awaiting_confirmation', awaitingConfirmationAt: hace(2), ...extra } as any, { where: { id } });

    it('un contrato que se cerró, se reabrió y se volvió a cerrar tiene UN solo movimiento de cobro (varios lugares: acreditado una vez)', async () => {
      const t = await trabajo({ maxWorkers: 2 });
      const doer: any = await crearUsuario({ role: 'doer' });
      const c = await contrato(t.id, doer);
      await confirmar(c.id, cliente);
      expect((await confirmar(c.id, doer)).status).toBe(200);
      expect(await saldoDe(doer)).toBe(2500);
      await reabrir(c.id);
      await correrElCron();
      expect((await contratoDe(c.id)).status).toBe('completed');
      const cobros = await cobrosDe(doer, c.id);
      expect(cobros.map((x) => x.status)).toEqual(['completed']);
      expect(await saldoDe(doer)).toBe(2500);
    });

    it('reabierto y vuelto a confirmar a mano tampoco paga dos veces', async () => {
      const t = await trabajo({ maxWorkers: 2 });
      const doer: any = await crearUsuario({ role: 'doer' });
      const c = await contrato(t.id, doer);
      await confirmar(c.id, cliente);
      await confirmar(c.id, doer);
      await reabrir(c.id, { clientConfirmed: false });
      expect((await confirmar(c.id, cliente)).status).toBe(200);
      expect(await saldoDe(doer)).toBe(2500);
      expect(await cobrosDe(doer, c.id)).toHaveLength(1);
    });

    // Spec 009, T6: con un lugar también se acredita al saldo (antes quedaba «pendiente» fuera del saldo hasta que el equipo transfería).
    it('un lugar: queda UN movimiento acreditado al saldo, se cierre las veces que se cierre y por el camino que sea', async () => {
      const t = await trabajo();
      const doer: any = await crearUsuario({ role: 'doer' });
      const c = await contrato(t.id, doer, { price: 5000 });
      await confirmar(c.id, cliente);
      await confirmar(c.id, doer);
      expect((await cobrosDe(doer, c.id)).map((x) => x.status)).toEqual(['completed']);
      const saldo = await saldoDe(doer);
      expect(saldo).toBeGreaterThan(0);
      await reabrir(c.id);
      await correrElCron();
      expect((await cobrosDe(doer, c.id)).map((x) => x.status)).toEqual(['completed']);
      expect(await saldoDe(doer)).toBe(saldo);
    });

    it('lo que ya había quedado repetido: el historial muestra una sola línea, y la revisión la anula sin tocar el saldo y avisa lo acreditado de más', async () => {
      const t = await trabajo({ maxWorkers: 2 });
      const doer: any = await crearUsuario({ role: 'doer' });
      const c = await contrato(t.id, doer);
      await confirmar(c.id, cliente);
      await confirmar(c.id, doer);
      // Como quedó en la base antes del arreglo: además del acreditado, una línea «pendiente» del mismo cobro.
      const vieja: any = await BalanceTransaction.create({ userId: doer.id, type: 'payment', amount: 2500, balanceBefore: 2500, balanceAfter: 5000, status: 'pending', description: 'Pago pendiente por trabajo completado: X', relatedContractId: c.id } as any);
      const historial = async () => (await request(app2).get('/api/balance/transactions').set(como(doer))).body.transactions.filter((x: any) => x.relatedContractId === c.id);
      expect((await historial()).map((x: any) => x.status)).toEqual(['completed']);

      const { revisarCobrosDeContratos } = await import('../../server/services/cobrosDelTrabajador.js');
      const delContrato = (h: any[]) => h.filter((x) => x.contractId === c.id);
      expect(delContrato(await revisarCobrosDeContratos(false))).toMatchObject([{ tipo: 'repetido', corregido: false }]);
      expect(((await BalanceTransaction.findByPk(vieja.id)) as any).status).toBe('pending');
      expect(delContrato(await revisarCobrosDeContratos(true))).toMatchObject([{ tipo: 'repetido', corregido: true }]);
      expect(((await BalanceTransaction.findByPk(vieja.id)) as any).status).toBe('failed');
      expect(await saldoDe(doer)).toBe(2500);
      expect(delContrato(await revisarCobrosDeContratos(true))).toEqual([]);

      await BalanceTransaction.create({ userId: doer.id, type: 'payment', amount: 2500, balanceBefore: 2500, balanceAfter: 5000, status: 'completed', description: 'crédito doble viejo', relatedContractId: c.id } as any);
      expect(delContrato(await revisarCobrosDeContratos(true))).toMatchObject([{ tipo: 'acreditado_dos_veces', monto: 2500, corregido: false }]);
    });

    it('la revisión acredita una sola vez un cobro de varios lugares que quedó pendiente para siempre', async () => {
      const t = await trabajo({ maxWorkers: 2 });
      const doer: any = await crearUsuario({ role: 'doer' });
      const c = await contrato(t.id, doer, { status: 'completed', paymentStatus: 'pending_payout', clientConfirmed: true, doerConfirmed: true });
      await BalanceTransaction.create({ userId: doer.id, type: 'payment', amount: 2500, balanceBefore: 0, balanceAfter: 2500, status: 'pending', description: 'Pago pendiente por trabajo completado: X', relatedContractId: c.id } as any);
      const { revisarCobrosDeContratos } = await import('../../server/services/cobrosDelTrabajador.js');
      const delContrato = (h: any[]) => h.filter((x) => x.contractId === c.id);
      expect(delContrato(await revisarCobrosDeContratos(false))).toMatchObject([{ tipo: 'sin_acreditar', corregido: false }]);
      expect(await saldoDe(doer)).toBe(0);
      await revisarCobrosDeContratos(true);
      await revisarCobrosDeContratos(true);
      expect(await saldoDe(doer)).toBe(2500);
      expect((await cobrosDe(doer, c.id)).map((x) => x.status)).toEqual(['completed']);
    });

    it('varios lugares confirmado solo (a las 24 h): el cobro se acredita al saldo igual que confirmando a mano', async () => {
      const t = await trabajo({ maxWorkers: 2 });
      const doer: any = await crearUsuario({ role: 'doer' });
      const c = await contrato(t.id, doer, { status: 'awaiting_confirmation', awaitingConfirmationAt: hace(2), clientConfirmed: true, doerConfirmed: false });
      await correrElCron();
      expect((await cobrosDe(doer, c.id)).map((x) => x.status)).toEqual(['completed']);
      expect(await saldoDe(doer)).toBe(2500);
    });
  });
});
