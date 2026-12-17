import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Spec 008, T8: el script que borra de staging las publicaciones «a cotizar». Sin --borrar solo lista (y lo listado coincide con un SELECT);
 * con --borrar borra cada una con sus cotizaciones, postulaciones y conversaciones, deja intacto lo que no es a cotizar, no toca una a
 * cotizar con contrato, y se niega a correr contra la base de producción.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});

import { QueryTypes } from 'sequelize';
import { sequelize } from '../../server/config/database.js';
import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Proposal } from '../../server/models/sql/Proposal.model.js';
import { Quote } from '../../server/models/sql/Quote.model.js';
import { Conversation } from '../../server/models/sql/Conversation.model.js';
import { ChatMessage } from '../../server/models/sql/ChatMessage.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';
import { baseHabilitada, borrarACotizarDeStaging } from '../../server/scripts/borrarACotizarDeStaging.js';
import { contarModalidadesViejas } from '../../server/scripts/contarModalidadesViejas.js';
import { duenoDelEsquema } from '../helpers/ddl.js';

// El script corre ANTES de la migración de T17 (que borra la columna): la prueba la vuelve a poner para sembrar «a cotizar», sin depender
// del orden en que corran los archivos.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const migracionT17 = require('../../migrations/20261217100000-borrar-modalidades-viejas.cjs');

describe('008 T8 · borrar «a cotizar» de staging', () => {
  let cliente: any, trabajador: any;
  let aCotizar: any, conContrato: any, fijo: any;
  const usuarios: string[] = [];

  const aCotizarIds = async () =>
    (await sequelize.query<{ id: string }>(`SELECT id FROM jobs WHERE pricing_mode = 'quote' ORDER BY created_at`, { type: QueryTypes.SELECT })).map((f) => f.id);

  const conHijos = async (trabajo: any) => {
    await Proposal.create({ jobId: trabajo.id, freelancerId: trabajador.id, clientId: cliente.id, coverLetter: 'Hola', proposedPrice: 9000, estimatedDuration: 2, status: 'pending' } as any);
    await Quote.create({
      senderId: trabajador.id, recipientId: cliente.id, jobId: trabajo.id, title: 'Cotización', items: [{ qty: 1, description: 'x', unitPrice: 9000, amount: 9000 }],
      subtotal: 9000, taxRate: 0, taxAmount: 0, otherTaxes: [], total: 9000, status: 'sent',
      senderInfo: { name: 'a', email: 'a@a.a' }, recipientInfo: { name: 'b', email: 'b@b.b' },
    } as any);
    const chat: any = await Conversation.create({ participants: [cliente.id, trabajador.id], jobId: trabajo.id, type: 'direct', lastMessageAt: new Date() } as any);
    await ChatMessage.create({ conversationId: chat.id, senderId: cliente.id, message: 'hola' } as any);
    return chat.id as string;
  };
  let chatACotizar = '';
  let chatFijo = '';

  beforeAll(async () => {
    await migracionT17.down({ sequelize: duenoDelEsquema() });
    // Que no quede ninguna a cotizar de otros archivos: este archivo cuenta todas.
    await sequelize.query(`UPDATE jobs SET pricing_mode = 'fixed' WHERE pricing_mode = 'quote'`);
    cliente = await crearUsuario({ role: 'client' });
    trabajador = await crearUsuario({ role: 'worker' });
    usuarios.push(cliente.id, trabajador.id);
    aCotizar = await crearTrabajo(cliente.id, { status: 'open', price: 0, title: 'Vieja a cotizar' });
    conContrato = await crearTrabajo(cliente.id, { status: 'in_progress', price: 0, title: 'Vieja a cotizar con contrato' });
    fijo = await crearTrabajo(cliente.id, { status: 'open', price: 20000, title: 'Con precio' });
    await sequelize.query(`UPDATE jobs SET pricing_mode = 'quote' WHERE id IN (:ids)`, { replacements: { ids: [aCotizar.id, conContrato.id] } });
    chatACotizar = await conHijos(aCotizar);
    chatFijo = await conHijos(fijo);
    await crearContrato({ jobId: conContrato.id, clientId: cliente.id, doerId: trabajador.id }, { status: 'in_progress', price: 9000 });
  });

  afterAll(async () => {
    try {
      await Contract.destroy({ where: { jobId: [conContrato.id] } as any, force: true });
      for (const id of [aCotizar.id, conContrato.id, fijo.id]) {
        await Quote.destroy({ where: { jobId: id } as any, force: true });
        await Proposal.destroy({ where: { jobId: id } as any, force: true });
      }
      await ChatMessage.destroy({ where: { conversationId: [chatACotizar, chatFijo] } as any, force: true });
      await Conversation.destroy({ where: { id: [chatACotizar, chatFijo] } as any, force: true });
      await Job.destroy({ where: { id: [aCotizar.id, conContrato.id, fijo.id] } as any, force: true });
      await User.destroy({ where: { id: usuarios } as any, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  it('solo corre en staging o pruebas: con la base de producción se niega y no toca nada', async () => {
    expect(baseHabilitada('doapp')).toBe(false);
    expect(baseHabilitada('')).toBe(false);
    expect(baseHabilitada('doapp_produccion')).toBe(false);
    expect(baseHabilitada('doapp_staging')).toBe(true);
    expect(baseHabilitada('doapp_test')).toBe(true);
    await expect(borrarACotizarDeStaging({ borrar: true, base: 'doapp' })).rejects.toThrow(/Se niega/);
    expect(await aCotizarIds()).toHaveLength(2);
  });

  it('sin --borrar solo lista: coincide con el SELECT y no borra nada', async () => {
    const r = await borrarACotizarDeStaging({ borrar: false });
    expect([...r.aBorrar, ...r.conContratoOPago].sort()).toEqual((await aCotizarIds()).sort());
    expect(r.aBorrar).toEqual([aCotizar.id]);
    expect(r.conContratoOPago).toEqual([conContrato.id]);
    expect(r.borradas).toBe(0);
    expect(await Job.count({ where: { id: aCotizar.id } as any })).toBe(1);
  });

  it('con --borrar: se va la a cotizar con sus cotizaciones, postulaciones y conversación; lo demás queda', async () => {
    const r = await borrarACotizarDeStaging({ borrar: true });
    expect(r.borradas).toBe(1);
    expect(await Job.count({ where: { id: aCotizar.id } as any })).toBe(0);
    expect(await Quote.count({ where: { jobId: aCotizar.id } as any })).toBe(0);
    expect(await Proposal.count({ where: { jobId: aCotizar.id } as any })).toBe(0);
    expect(await Conversation.count({ where: { id: chatACotizar } as any })).toBe(0);
    expect(await ChatMessage.count({ where: { conversationId: chatACotizar } as any })).toBe(0);
    // La de precio fijo y sus hijos, intactos; la a cotizar con contrato, también.
    expect(await Job.count({ where: { id: [fijo.id, conContrato.id] } as any })).toBe(2);
    expect(await Quote.count({ where: { jobId: fijo.id } as any })).toBe(1);
    expect(await Proposal.count({ where: { jobId: fijo.id } as any })).toBe(1);
    expect(await ChatMessage.count({ where: { conversationId: chatFijo } as any })).toBe(1);
    expect(await Contract.count({ where: { jobId: conContrato.id } as any })).toBe(1);
  });

  it('el conteo de T2 da 0 una vez que no queda ninguna a cotizar', async () => {
    // La que tiene contrato se lista para revisarla a mano; si se resuelve (acá, pasándola a precio fijo), el conteo queda en 0.
    expect((await contarModalidadesViejas()).publicacionesACotizar).toBe(1);
    await sequelize.query(`UPDATE jobs SET pricing_mode = 'fixed' WHERE id = :id`, { replacements: { id: conContrato.id } });
    expect((await contarModalidadesViejas()).publicacionesACotizar).toBe(0);
  });
});
