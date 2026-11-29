import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Un reclamo que se cierra «sin medidas» no deja el contrato frenado: vuelve a donde estaba y el pago deja de estar en disputa. Antes la resolución escribía un
 * campo que el contrato no tiene y quedaba «en disputa» para siempre. De paso, las otras dos puertas que abren una disputa y estaban rotas: «Crear disputa» del
 * panel y el rechazo de un reclamo de tareas (las dos terminaban en error y no creaban nada).
 */
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => undefined }) }));

import { Contract } from '../../server/models/sql/Contract.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { Dispute } from '../../server/models/sql/Dispute.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { conSistema } from '../../server/db/contextoRls.js';
import { crearEscenario, crearUsuario, crearDisputa } from '../helpers/fixtures.js';

let app: Express;
let admin: any;
const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/disputes', (await import('../../server/routes/disputes.js')).default);
  app.use('/api/admin/disputes', (await import('../../server/routes/admin/disputes.js')).default);
  app.use('/api/contracts', (await import('../../server/routes/contracts.js')).default);
  admin = await crearUsuario({ role: 'admin', adminRole: 'super_admin' });
});

const contratoDe = async (id: string) => (await conSistema(() => Contract.findByPk(id))) as any;
const pagoDe = async (id: string) => (await conSistema(() => Payment.findByPk(id))) as any;

const conPago = async (contrato: Record<string, unknown>) => {
  const e: any = await crearEscenario({ trabajo: { price: 50000, status: 'in_progress' }, contrato: { price: 50000, ...contrato } });
  const pago: any = await conSistema(() =>
    Payment.create({ contractId: e.contrato.id, payerId: e.cliente.id, recipientId: e.trabajador.id, amount: 50000, currency: 'ARS', status: 'held_escrow', paymentType: 'contract_payment', paymentMethod: 'bank_transfer', isEscrow: true } as any),
  );
  return { e, pago };
};

/** Abre el reclamo por la ruta de las personas y lo pasa a manos de la administración. */
const abrirYEscalar = async (e: any) => {
  const r = await request(app).post('/api/disputes').set(con(e.cliente)).send({ contractId: e.contrato.id, reason: 'No se hizo lo acordado', description: 'Detalle del problema para la prueba', category: 'quality_issues' });
  expect({ estado: r.status, error: r.status === 201 ? undefined : r.body }).toEqual({ estado: 201, error: undefined });
  const id = r.body.data?.id || r.body.dispute?.id;
  await conSistema(() => Dispute.update({ status: 'open' } as any, { where: { id } }));
  return id as string;
};
const sinMedidas = (id: string) => request(app).post(`/api/admin/disputes/${id}/resolve`).set(con(admin)).send({ resolution: 'Se revisó y no corresponde tomar medidas', resolutionType: 'no_action' });

describe('resolver «sin medidas» devuelve el contrato a donde estaba', () => {
  it('un trabajo en curso vuelve a estar en curso, el pago sigue retenido y las partes se enteran', async () => {
    const { e, pago } = await conPago({ status: 'in_progress' });
    const id = await abrirYEscalar(e);
    expect([(await contratoDe(e.contrato.id)).status, (await pagoDe(pago.id)).status]).toEqual(['disputed', 'disputed']);

    expect((await sinMedidas(id)).status).toBe(200);
    const c = await contratoDe(e.contrato.id);
    expect([c.status, c.disputeId ?? null, (await pagoDe(pago.id)).status]).toEqual(['in_progress', null, 'held_escrow']);
    const d: any = await conSistema(() => Dispute.findByPk(id));
    expect([d.resolutionType, String(d.status).startsWith('resolved')]).toEqual(['no_action', true]);
    for (const persona of [e.cliente, e.trabajador]) {
      expect(await conSistema(() => Notification.count({ where: { recipientId: persona.id, title: 'Disputa resuelta' } as any }))).toBe(1);
    }
  });

  it('si estaba esperando confirmación, vuelve ahí y las 24 h empiezan de nuevo (no se confirma sola en el momento)', async () => {
    const { e } = await conPago({ status: 'awaiting_confirmation', awaitingConfirmationAt: new Date(Date.now() - 5 * 86_400_000) });
    const id = await abrirYEscalar(e);
    const antes = Date.now();
    expect((await sinMedidas(id)).status).toBe(200);
    const c = await contratoDe(e.contrato.id);
    expect(c.status).toBe('awaiting_confirmation');
    expect(new Date(c.awaitingConfirmationAt).getTime()).toBeGreaterThanOrEqual(antes - 1000);
  });

  it('si ya estaba terminado, vuelve a figurar terminado', async () => {
    const { e } = await conPago({ status: 'completed', clientConfirmed: true, doerConfirmed: true });
    const id = await abrirYEscalar(e);
    expect((await sinMedidas(id)).status).toBe(200);
    expect((await contratoDe(e.contrato.id)).status).toBe('completed');
  });

  it.each([
    ['confirmado por las dos partes', { clientConfirmed: true, doerConfirmed: true }, 'completed'],
    ['esperando confirmación', { awaitingConfirmationAt: new Date() }, 'awaiting_confirmation'],
    ['sin ningún dato', {}, 'in_progress'],
  ])('un reclamo viejo sin el estado anterior guardado (%s) se deduce de las fechas', async (_nombre, datos, esperado) => {
    const { e, pago } = await conPago({ status: 'disputed', ...datos });
    const d: any = await conSistema(() => crearDisputa({ contractId: e.contrato.id, initiatedBy: e.cliente.id, against: e.trabajador.id }, { paymentId: pago.id }));
    expect((await sinMedidas(d.id)).status).toBe(200);
    expect((await contratoDe(e.contrato.id)).status).toBe(esperado);
  });

  it('un pago que todavía no estaba verificado vuelve a «por verificar»: cerrar un reclamo no inventa plata', async () => {
    const { e, pago } = await conPago({ status: 'in_progress' });
    await conSistema(() => Payment.update({ status: 'pending_verification' } as any, { where: { id: pago.id } as any }));
    const id = await abrirYEscalar(e);
    expect((await pagoDe(pago.id)).status).toBe('disputed');
    expect((await sinMedidas(id)).status).toBe(200);
    expect((await pagoDe(pago.id)).status).toBe('pending_verification');
  });

  it.each([
    ['sin constancia de que haya entrado', {}, 'pending_verification'],
    ['aprobado antes por la administración', { approvedAt: new Date() }, 'held_escrow'],
  ])('un pago viejo en disputa, sin el estado anterior anotado y %s', async (_nombre, datos, esperado) => {
    const { e, pago } = await conPago({ status: 'disputed' });
    // Escrito directo, como quedaron los viejos: sin pasar por el modelo que anota el estado anterior.
    await conSistema(() => Payment.update({ status: 'disputed', ...datos, ...('approvedAt' in datos ? { approvedBy: admin.id } : {}) } as any, { where: { id: pago.id } as any, hooks: false } as any));
    const d: any = await conSistema(() => crearDisputa({ contractId: e.contrato.id, initiatedBy: e.cliente.id, against: e.trabajador.id }, { paymentId: pago.id }));
    expect((await sinMedidas(d.id)).status).toBe(200);
    expect((await pagoDe(pago.id)).status).toBe(esperado);
  });

  it('un contrato que el reclamo no había frenado no cambia de estado', async () => {
    const { e, pago } = await conPago({ status: 'completed' });
    const d: any = await conSistema(() => crearDisputa({ contractId: e.contrato.id, initiatedBy: e.cliente.id, against: e.trabajador.id }, { paymentId: pago.id }));
    expect((await sinMedidas(d.id)).status).toBe(200);
    expect((await contratoDe(e.contrato.id)).status).toBe('completed');
  });
});

describe('destrabar los contratos que quedaron frenados antes de este arreglo', () => {
  const cerradoSinMedidas = { status: 'resolved_released', resolution: 'Sin medidas', resolutionType: 'no_action', resolvedAt: new Date(), contractStatusBefore: 'in_progress' };
  const frenado = async (reclamo: Record<string, unknown> | null) => {
    const { e, pago } = await conPago({ status: 'in_progress' });
    await conSistema(() => Payment.update({ status: 'disputed', metadata: { estadoAntesDelReclamo: 'held_escrow' } } as any, { where: { id: pago.id } as any, hooks: false } as any));
    await conSistema(() => Contract.update({ status: 'disputed' } as any, { where: { id: e.contrato.id } as any }));
    if (reclamo) await conSistema(() => crearDisputa({ contractId: e.contrato.id, initiatedBy: e.cliente.id, against: e.trabajador.id }, { paymentId: pago.id, resolvedBy: admin.id, ...reclamo }));
    return { e, pago, estado: async () => [(await contratoDe(e.contrato.id)).status, (await pagoDe(pago.id)).status] };
  };

  it('la vista previa no toca nada; al aplicar vuelve el que corresponde y deja como están el abierto, el que no tiene reclamo y el que tuvo una decisión', async () => {
    const roto = await frenado(cerradoSinMedidas);
    const abierto = await frenado({ status: 'open', resolvedBy: null });
    const sinReclamo = await frenado(null);
    const conDecision = await frenado({ ...cerradoSinMedidas, resolutionType: 'full_refund', status: 'resolved_refunded' });
    const { destrabarContratosEnDisputa } = await import('../../server/services/disputeResolution.js');

    const lineas: string[] = [];
    const vista = await conSistema(() => destrabarContratosEnDisputa(false, (t) => lineas.push(t)));
    expect(vista.destrabados).toContain(roto.e.contrato.id);
    expect(vista.destrabados).not.toEqual(expect.arrayContaining([abierto.e.contrato.id]));
    expect(vista.aMano).toEqual(expect.arrayContaining([sinReclamo.e.contrato.id, conDecision.e.contrato.id]));
    expect(lineas.join('\n')).toMatch(/solo vista previa/);
    expect(await roto.estado()).toEqual(['disputed', 'disputed']);

    await conSistema(() => destrabarContratosEnDisputa(true, () => undefined));
    expect(await roto.estado()).toEqual(['in_progress', 'held_escrow']);
    for (const intacto of [abierto, sinReclamo, conDecision]) expect(await intacto.estado()).toEqual(['disputed', 'disputed']);
    expect(await conSistema(() => Notification.count({ where: { recipientId: roto.e.trabajador.id, title: 'Tu contrato ya no figura en disputa' } as any }))).toBe(1);
    // Correrlo de nuevo no repite nada.
    expect((await conSistema(() => destrabarContratosEnDisputa(true, () => undefined))).destrabados).not.toContain(roto.e.contrato.id);
  });
});

describe('«Crear disputa» desde el panel', () => {
  const comoElFormulario = (e: any, over: Record<string, string> = {}) => {
    const r = request(app).post('/api/admin/disputes/create').set(con(admin));
    const campos = { userId: e.cliente.id, contractId: e.contrato.id, title: 'El trabajo quedó a medias', category: 'incomplete_work', description: 'La persona cliente lo contó por teléfono', ...over };
    for (const [k, v] of Object.entries(campos)) r.field(k, v); // multipart, como lo manda la pantalla
    return r;
  };

  it('la crea, frena el contrato y el pago, y «sin medidas» lo devuelve a donde estaba', async () => {
    const { e, pago } = await conPago({ status: 'awaiting_confirmation', awaitingConfirmationAt: new Date() });
    const r = await comoElFormulario(e);
    expect([r.status, r.body.message]).toEqual([201, 'Disputa creada exitosamente']);
    const d: any = await conSistema(() => Dispute.findByPk(r.body.data.id));
    expect([d.reason, d.category, d.status, d.contractStatusBefore, String(d.against)]).toEqual(['El trabajo quedó a medias', 'incomplete_work', 'open', 'awaiting_confirmation', String(e.trabajador.id)]);
    expect([(await contratoDe(e.contrato.id)).status, (await pagoDe(pago.id)).status]).toEqual(['disputed', 'disputed']);

    expect((await sinMedidas(d.id)).status).toBe(200);
    expect([(await contratoDe(e.contrato.id)).status, (await pagoDe(pago.id)).status]).toEqual(['awaiting_confirmation', 'held_escrow']);
  });

  it('no abre una segunda mientras hay una en curso; después de una retirada sí deja', async () => {
    const { e } = await conPago({ status: 'in_progress' });
    const primera = await comoElFormulario(e);
    expect(primera.status).toBe(201);
    const segunda = await comoElFormulario(e);
    expect([segunda.status, segunda.body.message]).toEqual([400, 'Ya existe una disputa activa para este contrato']);
    await conSistema(() => Dispute.update({ status: 'cancelled', resolution: 'Retirada', resolutionType: 'no_action', resolvedAt: new Date(), resolvedBy: admin.id } as any, { where: { id: primera.body.data.id } }));
    await conSistema(() => Contract.update({ status: 'in_progress' } as any, { where: { id: e.contrato.id } as any }));
    expect((await comoElFormulario(e)).status).toBe(201);
  });

  it('rechaza a una persona que no es parte del contrato y no toca nada', async () => {
    const { e, pago } = await conPago({ status: 'in_progress' });
    const ajena: any = await crearUsuario();
    expect((await comoElFormulario(e, { userId: ajena.id })).status).toBe(400);
    expect([(await contratoDe(e.contrato.id)).status, (await pagoDe(pago.id)).status]).toEqual(['in_progress', 'held_escrow']);
  });
});

describe('el trabajador rechaza un reclamo de tareas', () => {
  it('se abre la disputa y, si se cierra sin medidas, el contrato vuelve a esperar confirmación', async () => {
    const { e } = await conPago({
      status: 'awaiting_confirmation', awaitingConfirmationAt: new Date(), hasPendingTaskClaim: true, claimedTaskIds: ['11111111-1111-4111-8111-111111111111'], taskClaimHistory: [],
      taskClaimRequestedAt: new Date(), taskClaimNewEndDate: new Date(Date.now() + 86_400_000), taskClaimReason: 'Faltó pintar una pared',
    });
    await conSistema(() => Contract.update({ taskClaimRequestedBy: e.cliente.id } as any, { where: { id: e.contrato.id } as any }));
    const r = await request(app).post(`/api/contracts/${e.contrato.id}/respond-task-claim`).set(con(e.trabajador)).send({ accept: false, rejectionReason: 'Esa pared no estaba en el pedido' });
    expect([r.status, r.body.success]).toEqual([200, true]);
    const d: any = await conSistema(() => Dispute.findOne({ where: { contractId: e.contrato.id } }));
    expect([String(d.initiatedBy), String(d.against), d.status, d.contractStatusBefore]).toEqual([String(e.trabajador.id), String(e.cliente.id), 'open', 'awaiting_confirmation']);
    expect((await contratoDe(e.contrato.id)).status).toBe('disputed');
    expect((await sinMedidas(d.id)).status).toBe(200);
    expect((await contratoDe(e.contrato.id)).status).toBe('awaiting_confirmation');
  });
});
