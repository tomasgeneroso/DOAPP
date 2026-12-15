import { describe, it, expect, beforeAll, beforeEach, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Plazas sin cubrir (hallazgo 25 del informe UX; el dueño, 2026-12-10: «si el trabajo puede arrancar con 1/2 entonces el 100 % será para el único postulado»).
 *
 * Un trabajo PAGADO para dos o tres lugares cuya publicación admite empezar con menos: cuando el equipo se cierra con menos personas, el presupuesto de las plazas
 * sin cubrir lo reparten POR IGUAL quienes empiezan (con 1 de 2, esa persona cobra el 100 %) y NO vuelve al saldo de quien publicó. Se recorre por todas las puertas
 * que cierran un equipo (la ruta «empezar con los actuales», el barrido y el inicio automático) y por lo que ve cada parte (contrato, cobro, aviso).
 * El camino de la devolución sigue existiendo para lo que no es una plaza vacía: lo prueba `equipoParcialSaldo.test.ts`.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Proposal } from '../../server/models/sql/Proposal.model.js';
import { Conversation } from '../../server/models/sql/Conversation.model.js';
import { ChatMessage } from '../../server/models/sql/ChatMessage.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { WithdrawalRequest } from '../../server/models/sql/WithdrawalRequest.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import BalanceTransaction from '../../server/models/sql/BalanceTransaction.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';
import { devolverPresupuestoSinUsar, devolverPresupuestosSinUsar, presupuestoSinAsignar } from '../../server/services/presupuestoDelTrabajo.js';
import { montoParaElTrabajador } from '../../server/services/payoutAmount.js';
import { conSistema } from '../../server/db/contextoRls.js';

describe('trabajo pagado para varios cuya publicación admite empezar con menos: las plazas sin cubrir las cobran quienes empiezan', () => {
  let app: Express;
  let cliente: any, a: any, b: any, c: any;
  const clientes: string[] = [];
  const jobs: string[] = [];
  const pagos: string[] = [];
  const token = (u: any) => jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret');
  const con = (u: any) => ({ Authorization: `Bearer ${token(u)}` });
  let dia = 60;

  /** Un trabajo pagado de `precio` para `lugares`, con una postulación de cada persona de `quienes`, a su parte igual del presupuesto. */
  const armar = async (precio: number, lugares: number, quienes: any[], extra: Partial<any> = {}) => {
    const pago: any = await Payment.create({
      payerId: cliente.id, amount: precio, amountArs: precio, currency: 'ARS', status: 'completed', paymentType: 'job_publication', paymentMethod: 'mercadopago',
      platformFee: 0, platformFeePercentage: 0, approvedAt: new Date(),
    } as any);
    pagos.push(pago.id);
    const t: any = await crearTrabajo(cliente.id, {
      status: 'open', price: precio, maxWorkers: lugares, publicationPaid: true, publicationPaidAt: new Date(), pricingMode: 'fixed', publicationPaymentId: pago.id,
      startDate: new Date(Date.now() + (dia += 3) * 86_400_000), title: 'Pintar el edificio', ...extra,
    });
    jobs.push(t.id);
    const propuestas: any[] = [];
    for (const u of quienes) {
      propuestas.push(await Proposal.create({ jobId: t.id, freelancerId: u.id, clientId: cliente.id, coverLetter: 'Me sumo', proposedPrice: precio / lugares, estimatedDuration: 3, status: 'pending' } as any));
    }
    return { trabajo: t, propuestas };
  };
  const aprobarBien = async (propuesta: any) => {
    const r = await request(app).put(`/api/proposals/${propuesta.id}/approve`).set(con(cliente)).send({});
    expect(r.status === 200 ? 'ok' : `${r.status}: ${r.body.message}`).toBe('ok');
  };
  const aceptar = (trabajo: any) => Contract.update({ status: 'accepted' } as any, { where: { jobId: trabajo.id } as any });
  const empezar = (trabajo: any) => request(app).post(`/api/jobs/${trabajo.id}/start-with-current`).set(con(cliente)).send({});
  const contratosDe = async (trabajo: any): Promise<any[]> => conSistema(() => Contract.findAll({ where: { jobId: trabajo.id } as any, order: [['createdAt', 'ASC']] }));
  const saldo = async () => Number(((await User.findByPk(cliente.id, { attributes: ['balanceArs'] })) as any).balanceArs) || 0;
  const asientosDelTrabajo = async (trabajo: any) =>
    ((await BalanceTransaction.findAll({ where: { userId: cliente.id } as any })) as any[]).filter((m) => m.metadata?.jobId === String(trabajo.id));
  const avisos = (userId: string, titulo: string) => Notification.count({ where: { recipientId: userId, title: titulo } as any });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/proposals', (await import('../../server/routes/proposals.js')).default);
    app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
    a = await crearUsuario({ role: 'doer', dniVerified: true });
    b = await crearUsuario({ role: 'doer', dniVerified: true });
    c = await crearUsuario({ role: 'doer', dniVerified: true });
  });

  beforeEach(async () => {
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
    clientes.push(cliente.id);
    // las tres personas que trabajan se reusan entre casos: sus avisos de un caso no se cuentan en el siguiente
    await Notification.destroy({ where: { recipientId: [a.id, b.id, c.id] } });
  });

  afterAll(async () => {
    try {
      const ids = [...clientes, a.id, b.id, c.id];
      const conv: any[] = await Conversation.findAll({ where: { jobId: jobs }, attributes: ['id'] });
      await ChatMessage.destroy({ where: { conversationId: conv.map((x) => x.id) } });
      await Conversation.destroy({ where: { jobId: jobs } });
      await Notification.destroy({ where: { recipientId: ids } });
      await Contract.destroy({ where: { jobId: jobs }, force: true });
      await Proposal.destroy({ where: { jobId: jobs }, force: true });
      await WithdrawalRequest.destroy({ where: { userId: ids } as any });
      await BalanceTransaction.destroy({ where: { userId: ids }, force: true } as any);
      await Job.destroy({ where: { id: jobs }, force: true });
      await Payment.destroy({ where: { id: pagos }, force: true } as any);
      await User.destroy({ where: { id: ids }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  it('1 de 2 por la ruta «empezar con los actuales»: esa persona cobra el 100 % ($5.000 y no $2.500) y no queda nada a favor de quien publicó', async () => {
    const { trabajo, propuestas } = await armar(5000, 2, [a, b]);
    await aprobarBien(propuestas[0]);
    await aceptar(trabajo);
    expect(Number((await contratosDe(trabajo))[0].price)).toBe(2500); // antes de empezar, su parte es la de su lugar

    const r = await empezar(trabajo);

    expect(r.status).toBe(200);
    expect(r.body.plazasSinCubrirRepartidas).toMatchObject({ monto: 2500, personas: 1, lugares: 2 });
    expect(r.body.message).toMatch(/se reparte entre quienes empiezan \(esa persona cobra el 100 %\)/);
    expect(r.body.saldoAFavor).toBe(0);
    const [contrato] = await contratosDe(trabajo);
    expect([Number(contrato.price), Number(contrato.allocatedAmount), Number(contrato.percentageOfBudget)]).toEqual([5000, 5000, 100]);
    expect(Number(contrato.originalPrice)).toBe(2500);
    expect(contrato.priceModificationHistory).toHaveLength(1);
    expect(contrato.priceModificationHistory[0]).toMatchObject({ previousPrice: 2500, newPrice: 5000, paymentDifference: 0 });
    expect(contrato.priceModificationHistory[0].reason).toMatch(/^plazas_sin_cubrir/);
    // lo que cobra al terminar es el precio entero (la comisión y la pasarela las pagó quien publicó)
    expect(montoParaElTrabajador(contrato).neto).toBe(5000);
    // quien publicó: nada a favor, ningún asiento ni retiro, y el trabajo queda sin presupuesto libre
    expect(await saldo()).toBe(0);
    expect(await asientosDelTrabajo(trabajo)).toHaveLength(0);
    expect(await WithdrawalRequest.count({ where: { userId: cliente.id } as any })).toBe(0);
    const t: any = await Job.findByPk(trabajo.id);
    expect([Number(t.allocatedTotal), Number(t.remainingBudget)]).toEqual([5000, 0]);
    expect(await presupuestoSinAsignar(t)).toBe(0);
    expect(Number(t.workerAllocations[0].allocatedAmount)).toBe(5000);
  });

  it('las dos partes lo saben: quien trabaja y quien publicó reciben su aviso con el monto', async () => {
    const { trabajo, propuestas } = await armar(5000, 2, [a, b]);
    await aprobarBien(propuestas[0]);
    await aceptar(trabajo);
    await empezar(trabajo);

    const aviso: any = await Notification.findOne({ where: { recipientId: a.id, title: 'Cobrás el 100 % del trabajo' } as any });
    expect(aviso).toBeTruthy();
    expect(aviso.message).toMatch(/\$5\.000 en vez de \$2\.500/);
    expect(await avisos(cliente.id, 'Las plazas sin cubrir se repartieron entre quienes empiezan')).toBe(1);
    const paraElCliente: any = await Notification.findOne({ where: { recipientId: cliente.id, title: 'Las plazas sin cubrir se repartieron entre quienes empiezan' } as any });
    expect(paraElCliente.message).toMatch(/No queda saldo a favor por esas plazas/);
  });

  it('2 de 3: quienes empiezan se reparten lo de la plaza vacía por igual (cada uno $3.000 de $2.000)', async () => {
    const { trabajo, propuestas } = await armar(6000, 3, [a, b, c]);
    await aprobarBien(propuestas[0]);
    await aprobarBien(propuestas[1]);
    await aceptar(trabajo);

    const r = await empezar(trabajo);

    expect(r.status).toBe(200);
    expect(r.body.plazasSinCubrirRepartidas).toMatchObject({ monto: 2000, personas: 2, lugares: 3 });
    const contratos = await contratosDe(trabajo);
    expect(contratos.map((x) => Number(x.price))).toEqual([3000, 3000]);
    expect(contratos.map((x) => Number(x.percentageOfBudget))).toEqual([50, 50]);
    expect(await saldo()).toBe(0);
    expect(await avisos(a.id, 'Tu parte del trabajo aumentó')).toBe(1);
    expect(await avisos(b.id, 'Tu parte del trabajo aumentó')).toBe(1);
  });

  it('se reparte UNA sola vez: repetir la devolución, el barrido o la ruta no suma de nuevo', async () => {
    const { trabajo, propuestas } = await armar(5000, 2, [a, b]);
    await aprobarBien(propuestas[0]);
    await aceptar(trabajo);
    await empezar(trabajo);

    expect((await devolverPresupuestoSinUsar(String(trabajo.id), { lugaresPedidos: 2 })).repartido).toBeUndefined();
    expect((await devolverPresupuestoSinUsar(String(trabajo.id))).devuelto).toBe(0);
    await devolverPresupuestosSinUsar();
    expect(Number((await contratosDe(trabajo))[0].price)).toBe(5000);
    expect((await contratosDe(trabajo))[0].priceModificationHistory).toHaveLength(1);
    expect(await asientosDelTrabajo(trabajo)).toHaveLength(0);
    expect(await avisos(a.id, 'Cobrás el 100 % del trabajo')).toBe(1);
  });

  it('si el trabajo arrancó por la fecha de inicio (el equipo quedó en 1 de 2 sin que nadie toque «empezar»), el barrido reparte igual', async () => {
    const { trabajo, propuestas } = await armar(5000, 2, [a, b]);
    await aprobarBien(propuestas[0]);
    await Contract.update({ status: 'in_progress' } as any, { where: { jobId: trabajo.id } as any });
    await Job.update({ status: 'in_progress' } as any, { where: { id: trabajo.id } });

    expect(await devolverPresupuestosSinUsar()).toBe(0); // nada se devuelve: se repartió
    expect(Number((await contratosDe(trabajo))[0].price)).toBe(5000);
    expect(await saldo()).toBe(0);
    expect(await asientosDelTrabajo(trabajo)).toHaveLength(0);
  });

  it('una publicación que exigía el equipo completo no empieza con menos: la ruta lo frena y no se toca nada', async () => {
    const { trabajo, propuestas } = await armar(5000, 2, [a, b], { partialStartAllowed: false });
    await aprobarBien(propuestas[0]);
    await aceptar(trabajo);

    const r = await empezar(trabajo);

    expect([r.status, r.body.code]).toEqual([409, 'EQUIPO_COMPLETO_REQUERIDO']);
    expect(Number((await contratosDe(trabajo))[0].price)).toBe(2500);
    expect(await asientosDelTrabajo(trabajo)).toHaveLength(0);
  });

  it('un equipo que se completa gastando menos NO reparte: eso es una cotización menor y sigue volviendo a quien publicó', async () => {
    const { trabajo, propuestas } = await armar(5000, 2, [a, b]);
    await Proposal.update({ proposedPrice: 2000 } as any, { where: { id: propuestas[1].id } });
    await aprobarBien(propuestas[0]);
    await aprobarBien(propuestas[1]);

    expect((await contratosDe(trabajo)).map((x) => Number(x.price))).toEqual([2500, 2000]);
    const asientos = await asientosDelTrabajo(trabajo);
    expect(asientos).toHaveLength(1);
    expect(Number(asientos[0].amount)).toBe(500);
    // el equipo está completo: el concepto no habla de plazas sin cubrir (hallazgo 25, regresión 2026-12-15)
    expect(asientos[0].description).not.toMatch(/Plazas sin cubrir/);
    expect(asientos[0].description).toMatch(/los trabajadores contratados suman \$4\.500/);
  });

  it('empezar con los que hay funciona con el contrato tal como nace (pendiente, con las dos aceptaciones), sin pasarlo a «aceptado» a mano', async () => {
    const { trabajo, propuestas } = await armar(5000, 2, [a, b]);
    await aprobarBien(propuestas[0]);
    const [nacido] = await contratosDe(trabajo);
    expect([nacido.status, nacido.termsAcceptedByClient, nacido.termsAcceptedByDoer]).toEqual(['pending', true, true]);

    const r = await empezar(trabajo);

    expect(r.status === 200 ? 'ok' : `${r.status}: ${r.body.message}`).toBe('ok');
    expect(Number((await contratosDe(trabajo))[0].price)).toBe(5000);
  });

  it('si ya no queda ningún contrato que se pueda ajustar (todos terminaron), la devolución sigue como siempre', async () => {
    const { trabajo, propuestas } = await armar(5000, 2, [a, b]);
    await aprobarBien(propuestas[0]);
    await Contract.update({ status: 'completed' } as any, { where: { jobId: trabajo.id } as any });
    await Job.update({ status: 'in_progress' } as any, { where: { id: trabajo.id } });

    const d = await devolverPresupuestoSinUsar(String(trabajo.id), { lugaresPedidos: 2 });

    expect(d.repartido).toBeUndefined();
    expect(d.devuelto).toBe(2500);
    expect(Number((await contratosDe(trabajo))[0].price)).toBe(2500);
  });

  it('un trabajo de un solo lugar con una cotización menor no reparte: la diferencia queda a favor, como siempre', async () => {
    const { trabajo, propuestas } = await armar(5000, 1, [a]);
    await Proposal.update({ proposedPrice: 4000 } as any, { where: { id: propuestas[0].id } });
    await aprobarBien(propuestas[0]);

    expect(Number((await contratosDe(trabajo))[0].price)).toBe(4000);
    const asientos = await asientosDelTrabajo(trabajo);
    expect(asientos).toHaveLength(1);
    expect(Number(asientos[0].amount)).toBe(1000);
  });
});
