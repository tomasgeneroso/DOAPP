import { describe, it, expect, beforeAll, beforeEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * «Cambiar para todo el equipo» (pedido del dueño, 2026-12-05): quien contrató marca la opción y se pide el mismo cambio de fechas o nota a TODAS las personas del equipo.
 *  - Sin la marca, el cambio es solo del contrato de ese trabajador (lo de siempre).
 *  - Con la marca: una solicitud por contrato, todas del mismo grupo; se aplica a todos juntos (contratos y fechas del trabajo) cuando aceptan TODAS, y si una rechaza no se aplica a nadie.
 *  - Solo quien contrató, solo fechas y nota, solo con el equipo completo y solo si el cambio sirve para cada contrato.
 * Base de pruebas real con RLS encendida: cada persona ve solo su contrato y su solicitud, y aun así el cambio se aplica a todos.
 */
jest.mock('../../server/index.js', () => ({
  __esModule: true,
  socketService: new Proxy({}, { get: () => () => undefined }),
}));
jest.mock('../../server/services/email.js', () => ({
  __esModule: true,
  default: { sendEmail: async () => true },
}));

import { Contract } from '../../server/models/sql/Contract.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { ContractChangeRequest } from '../../server/models/sql/ContractChangeRequest.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { Ticket } from '../../server/models/sql/Ticket.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';
import { sequelize } from '../../server/config/database.js';
import { escalarSolicitudesVencidas } from '../../server/services/solicitudesDeCambio.js';
import { iniciarContratosQueLlegaronASuHora } from '../../server/services/cicloDelContrato.js';

describe('cambiar el contrato para todo el equipo', () => {
  let app: Express;
  let cliente: any, w1: any, w2: any, w3: any, ajeno: any;
  const DIA = 86_400_000;
  const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const pedir = (quien: any, body: Record<string, unknown>) => request(app).post('/api/contract-change-requests').set(como(quien)).send(body);
  const responder = (quien: any, id: string, accept: unknown) => request(app).put(`/api/contract-change-requests/${id}/respond`).set(como(quien)).send({ accept });
  const situacion = (quien: any, contractId: string) => request(app).get(`/api/contract-change-requests/equipo/${contractId}`).set(como(quien));
  const motivo = 'El cliente movió la fecha de la obra por la lluvia.';
  const nuevoInicio = () => new Date(Date.now() + 5 * DIA).toISOString();
  const nuevoFin = () => new Date(Date.now() + 6 * DIA).toISOString();

  /** Un trabajo de tres lugares con un contrato aceptado por cada trabajador (el equipo completo). */
  const armarEquipo = async (over: { lugares?: number; elegidos?: any[]; estados?: string[] } = {}) => {
    const trabajadores = over.elegidos ?? [w1, w2, w3];
    const job = await crearTrabajo(cliente.id, {
      status: 'open',
      price: 9000,
      maxWorkers: over.lugares ?? trabajadores.length,
      selectedWorkers: trabajadores.map((w) => w.id),
      startDate: new Date(Date.now() + 3 * DIA),
      endDate: new Date(Date.now() + 4 * DIA),
    });
    const contratos: any[] = [];
    for (const [i, w] of trabajadores.entries()) {
      contratos.push(
        await crearContrato(
          { jobId: job.id, clientId: cliente.id, doerId: w.id },
          { status: over.estados?.[i] ?? 'accepted', paymentStatus: 'escrow', escrowStatus: 'held_escrow', price: 3000, startDate: new Date(Date.now() + 3 * DIA), endDate: new Date(Date.now() + 4 * DIA) },
        ),
      );
    }
    return { job, contratos };
  };
  const solicitudesDe = (contractIds: string[]) => ContractChangeRequest.findAll({ where: { contractId: contractIds } as any, order: [['createdAt', 'ASC']] });
  const leerContrato = async (id: string): Promise<any> => Contract.findByPk(id);

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/contract-change-requests', (await import('../../server/routes/contractChangeRequests.js')).default);
    cliente = await crearUsuario({ role: 'client', name: 'Cliente del equipo' });
    w1 = await crearUsuario({ role: 'doer', name: 'Ana Albañil' });
    w2 = await crearUsuario({ role: 'doer', name: 'Beto Plomero' });
    w3 = await crearUsuario({ role: 'doer', name: 'Cora Electricista' });
    ajeno = await crearUsuario({ role: 'doer', name: 'Ajeno' });
  });
  beforeEach(() => { jest.restoreAllMocks(); });

  describe('cuándo se ofrece la opción', () => {
    it('quien contrató, con el equipo completo: se ofrece y dice cuántas personas son', async () => {
      const { contratos } = await armarEquipo();
      const r = await situacion(cliente, contratos[0].id);
      expect(r.status).toBe(200);
      expect(r.body.equipo).toMatchObject({ esEquipo: true, aplica: true, personas: 3 });
    });

    it('quien trabaja no la tiene (no habla por el equipo) y se le dice por qué', async () => {
      const { contratos } = await armarEquipo();
      const r = await situacion(w1, contratos[0].id);
      expect(r.body.equipo).toMatchObject({ esEquipo: true, aplica: false });
      expect(r.body.equipo.motivo).toMatch(/Solo quien contrató/);
    });

    it('un trabajo de un solo lugar no es un equipo: no hay nada que ofrecer', async () => {
      const { contratos } = await armarEquipo({ elegidos: [w1], lugares: 1 });
      const r = await situacion(cliente, contratos[0].id);
      expect(r.body.equipo).toMatchObject({ esEquipo: false, aplica: false });
    });

    it('con lugares sin cubrir no se ofrece y dice cuántos faltan', async () => {
      const { contratos } = await armarEquipo({ elegidos: [w1, w2], lugares: 3 });
      const r = await situacion(cliente, contratos[0].id);
      expect(r.body.equipo).toMatchObject({ esEquipo: true, aplica: false });
      expect(r.body.equipo.motivo).toMatch(/faltan 1 lugares|no está completo/);
    });

    it('un ajeno no ve nada del contrato', async () => {
      const { contratos } = await armarEquipo();
      expect((await situacion(ajeno, contratos[0].id)).status).toBeGreaterThanOrEqual(403);
    });
  });

  describe('pedirlo', () => {
    it('SIN la marca: el cambio es solo del contrato de ese trabajador (lo de siempre)', async () => {
      const { contratos } = await armarEquipo();
      const r = await pedir(cliente, { contractId: contratos[0].id, type: 'modify', reason: motivo, newTerms: { startDate: nuevoInicio(), endDate: nuevoFin() } });
      expect(r.status).toBe(201);
      expect(r.body.changeRequest.paraTodoElEquipo).toBe(false);
      expect((await solicitudesDe(contratos.map((c) => c.id))).length).toBe(1);
    });

    it('CON la marca: una solicitud por contrato, todas del mismo grupo, y cada trabajador recibe su aviso', async () => {
      const { contratos } = await armarEquipo();
      const r = await pedir(cliente, { contractId: contratos[1].id, type: 'modify', reason: motivo, newTerms: { startDate: nuevoInicio(), endDate: nuevoFin() }, paraTodoElEquipo: true });
      expect([r.status, r.body.message]).toEqual([201, 'Solicitud enviada a las 3 personas del equipo']);
      expect(r.body.changeRequest.paraTodoElEquipo).toBe(true);
      expect(r.body.changeRequest.contractId).toBe(contratos[1].id);
      expect(r.body.changeRequest.grupo).toEqual({ total: 3, aceptaron: 0 });
      const solicitudes: any[] = await solicitudesDe(contratos.map((c) => c.id));
      expect(solicitudes).toHaveLength(3);
      expect(new Set(solicitudes.map((s) => s.teamGroupId)).size).toBe(1);
      expect(solicitudes[0].teamGroupId).toBeTruthy();
      expect(solicitudes.map((s) => s.status)).toEqual(['pending', 'pending', 'pending']);
      for (const w of [w1, w2, w3]) {
        expect(await Notification.count({ where: { recipientId: w.id, title: 'Solicitud de cambio para todo el equipo' } as any })).toBeGreaterThanOrEqual(1);
      }
    });

    it('solo quien contrató: un trabajador que marca la opción recibe 403 y no se crea nada', async () => {
      const { contratos } = await armarEquipo();
      const r = await pedir(w1, { contractId: contratos[0].id, type: 'modify', reason: motivo, newTerms: { endDate: nuevoFin() }, paraTodoElEquipo: true });
      expect(r.status).toBe(403);
      expect(await solicitudesDe(contratos.map((c) => c.id))).toHaveLength(0);
    });

    it('solo fechas y nota: una cancelación para todo el equipo no existe', async () => {
      const { contratos } = await armarEquipo();
      const r = await pedir(cliente, { contractId: contratos[0].id, type: 'cancel', reason: motivo, paraTodoElEquipo: true });
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/contrato por contrato/);
      expect(await solicitudesDe(contratos.map((c) => c.id))).toHaveLength(0);
    });

    it('con el equipo incompleto no se pide para todos', async () => {
      const { contratos } = await armarEquipo({ elegidos: [w1, w2], lugares: 3 });
      const r = await pedir(cliente, { contractId: contratos[0].id, type: 'modify', reason: motivo, newTerms: { endDate: nuevoFin() }, paraTodoElEquipo: true });
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/no está completo/);
      expect(await solicitudesDe(contratos.map((c) => c.id))).toHaveLength(0);
    });

    it('si el cambio no sirve para ALGUNO (el inicio de uno que ya empezó), no se pide a nadie y se dice de quién es', async () => {
      const { contratos } = await armarEquipo({ estados: ['accepted', 'in_progress', 'accepted'] });
      const r = await pedir(cliente, { contractId: contratos[0].id, type: 'modify', reason: motivo, newTerms: { startDate: new Date(Date.now() + 3.5 * DIA).toISOString() }, paraTodoElEquipo: true });
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/ya empezó/);
      expect(r.body.message).toContain('Beto Plomero');
      expect(await solicitudesDe(contratos.map((c) => c.id))).toHaveLength(0);
    });

    it('si alguien del equipo ya tiene una solicitud pendiente, no se crea NINGUNA del grupo (todo o nada)', async () => {
      const { contratos } = await armarEquipo();
      expect((await pedir(w3, { contractId: contratos[2].id, type: 'modify', reason: motivo, newTerms: { description: 'Solo una nota mía' } })).status).toBe(201);
      const r = await pedir(cliente, { contractId: contratos[0].id, type: 'modify', reason: motivo, newTerms: { endDate: nuevoFin() }, paraTodoElEquipo: true });
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/ya tiene una solicitud pendiente/);
      expect(await solicitudesDe(contratos.map((c) => c.id))).toHaveLength(1);
    });
  });

  describe('responderlo', () => {
    const pedirParaTodos = async (extra: Record<string, unknown> = {}) => {
      const equipo = await armarEquipo();
      const terminos = { startDate: nuevoInicio(), endDate: nuevoFin(), ...extra };
      const r = await pedir(cliente, { contractId: equipo.contratos[0].id, type: 'modify', reason: motivo, newTerms: terminos, paraTodoElEquipo: true });
      expect(r.status).toBe(201);
      const solicitudes: any[] = await solicitudesDe(equipo.contratos.map((c) => c.id));
      const de = (w: any) => solicitudes.find((s) => String(s.contractId) === String(equipo.contratos[[w1, w2, w3].indexOf(w)].id));
      return { ...equipo, terminos, solicitudes, de };
    };

    it('aceptan 2 de 3: todavía no se aplica a nadie y quien aceptó ve que ya respondió', async () => {
      const { contratos, job, terminos, de } = await pedirParaTodos();
      const a = await responder(w1, de(w1).id, true);
      expect([a.status, a.body.message]).toEqual([200, 'Aceptaste el cambio para todo el equipo. Se aplica cuando acepten todas las personas.']);
      expect(a.body.changeRequest.yaRespondio).toBe(true);
      expect(a.body.changeRequest.status).toBe('pending');
      expect((await responder(w2, de(w2).id, true)).status).toBe(200);

      // Nadie cambió todavía.
      for (const c of contratos) expect(new Date((await leerContrato(c.id)).startDate).getTime()).not.toBe(new Date(terminos.startDate).getTime());
      expect(new Date(((await Job.findByPk(job.id)) as any).startDate).getTime()).not.toBe(new Date(terminos.startDate).getTime());
      // El avance sale en números, sin nombres.
      const lectura = await request(app).get(`/api/contract-change-requests/${de(w3).id}`).set(como(w3));
      expect(lectura.body.changeRequest.grupo).toEqual({ total: 3, aceptaron: 2 });
      // Quien ya respondió no responde dos veces.
      const otraVez = await responder(w1, de(w1).id, true);
      expect([otraVez.status, otraVez.body.message]).toEqual([400, expect.stringMatching(/Ya respondiste/)]);
    });

    it('mientras el grupo espera, el contrato de quien aceptó NO empieza solo a la hora vieja', async () => {
      const { contratos, de } = await pedirParaTodos();
      await responder(w1, de(w1).id, true);
      // Se corre el reloj: ya pasó la hora de inicio vieja más la espera.
      const iniciaron = await iniciarContratosQueLlegaronASuHora(new Date(Date.now() + 3 * DIA + 11 * 60_000), String(contratos[0].id));
      expect(iniciaron).toBe(0);
      expect((await leerContrato(contratos[0].id)).status).toBe('accepted');
    });

    it('aceptan los 3: se aplica a todos JUNTOS (los tres contratos y las fechas del trabajo) y se avisa', async () => {
      const { contratos, job, terminos, de } = await pedirParaTodos({ description: 'Se retoma el lunes' });
      await responder(w1, de(w1).id, true);
      await responder(w2, de(w2).id, true);
      const ultima = await responder(w3, de(w3).id, true);
      expect([ultima.status, ultima.body.message]).toEqual([200, 'Solicitud aceptada']);
      expect(ultima.body.changeRequest.status).toBe('accepted');

      for (const c of contratos) {
        const leido = await leerContrato(c.id);
        expect(new Date(leido.startDate).toISOString()).toBe(new Date(terminos.startDate).toISOString());
        expect(new Date(leido.endDate).toISOString()).toBe(new Date(terminos.endDate).toISOString());
        expect(leido.notes).toContain('Se retoma el lunes');
      }
      const j: any = await Job.findByPk(job.id);
      expect(new Date(j.startDate).toISOString()).toBe(new Date(terminos.startDate).toISOString());
      expect(new Date(j.endDate).toISOString()).toBe(new Date(terminos.endDate).toISOString());
      const finales: any[] = await solicitudesDe(contratos.map((c) => c.id));
      expect(finales.map((s) => s.status)).toEqual(['accepted', 'accepted', 'accepted']);
      expect(await Notification.count({ where: { recipientId: cliente.id, title: 'Cambio aplicado para todo el equipo' } as any })).toBeGreaterThanOrEqual(1);
    });

    it('una persona rechaza: el cambio no se aplica a NADIE y todas las solicitudes del grupo quedan rechazadas', async () => {
      const { contratos, job, terminos, de } = await pedirParaTodos();
      await responder(w1, de(w1).id, true);
      const r = await responder(w2, de(w2).id, false);
      expect([r.status, r.body.message]).toEqual([200, 'Solicitud rechazada']);
      const finales: any[] = await solicitudesDe(contratos.map((c) => c.id));
      expect(finales.map((s) => s.status)).toEqual(['rejected', 'rejected', 'rejected']);
      // Las que no rechazaron ellas no figuran como respondidas por nadie.
      expect(finales.filter((s) => s.respondedBy).map((s) => String(s.respondedBy))).toEqual([String(w2.id)]);
      for (const c of contratos) expect(new Date((await leerContrato(c.id)).startDate).getTime()).not.toBe(new Date(terminos.startDate).getTime());
      expect(new Date(((await Job.findByPk(job.id)) as any).startDate).getTime()).not.toBe(new Date(terminos.startDate).getTime());
      // Quien ya había aceptado ve que no se aplicó, y no puede responder una solicitud cerrada.
      expect((await responder(w3, de(w3).id, true)).status).toBe(400);
      // Los contratos vuelven a poder pedir cambios (ya no hay una pendiente).
      expect((await pedir(cliente, { contractId: contratos[0].id, type: 'modify', reason: motivo, newTerms: { endDate: nuevoFin() } })).status).toBe(201);
    });

    it('dos aceptaciones al mismo tiempo (las últimas): el cambio se aplica UNA sola vez', async () => {
      const { contratos, de } = await pedirParaTodos({ description: 'Nota única' });
      await responder(w1, de(w1).id, true);
      const [a, b] = await Promise.all([responder(w2, de(w2).id, true), responder(w3, de(w3).id, true)]);
      expect([a.status, b.status]).toEqual([200, 200]);
      for (const c of contratos) {
        const notas = String((await leerContrato(c.id)).notes ?? '');
        expect(notas.split('Nota única').length - 1).toBe(1);
      }
      expect((await solicitudesDe(contratos.map((c) => c.id))).map((s: any) => s.status)).toEqual(['accepted', 'accepted', 'accepted']);
    });

    it('un contrato que cambió de estado mientras tanto: no se aplica a nadie y se cierra el grupo con el motivo', async () => {
      const { contratos, de, terminos } = await pedirParaTodos();
      await responder(w1, de(w1).id, true);
      await responder(w2, de(w2).id, true);
      await Contract.update({ status: 'cancelled' } as never, { where: { id: contratos[2].id } });
      // Quien falta responde, pero su contrato ya no admite el cambio.
      const r = await responder(w3, de(w3).id, true);
      expect(r.status).toBe(409);
      expect((await solicitudesDe(contratos.map((c) => c.id))).map((s: any) => s.status)).toEqual(['pending', 'pending', 'pending']);
      expect(new Date((await leerContrato(contratos[0].id)).startDate).getTime()).not.toBe(new Date(terminos.startDate).getTime());
    });

    it('si un contrato de quien YA aceptó se cancela antes de la última respuesta: no se aplica a nadie y se cierra el grupo', async () => {
      const { contratos, de, terminos } = await pedirParaTodos();
      await responder(w1, de(w1).id, true);
      await responder(w2, de(w2).id, true);
      await Contract.update({ status: 'cancelled' } as never, { where: { id: contratos[0].id } });
      const r = await responder(w3, de(w3).id, true);
      expect(r.status).toBe(200);
      expect(r.body.changeRequest.status).toBe('rejected');
      expect((await solicitudesDe(contratos.map((c) => c.id))).map((s: any) => s.status)).toEqual(['rejected', 'rejected', 'rejected']);
      for (const c of contratos) expect(new Date((await leerContrato(c.id)).startDate).getTime()).not.toBe(new Date(terminos.startDate).getTime());
      expect(await Notification.count({ where: { recipientId: cliente.id, title: 'No se pudo aplicar el cambio para todo el equipo' } as any })).toBeGreaterThanOrEqual(1);
    });

    it('un ajeno y quien pidió no pueden responder', async () => {
      const { de } = await pedirParaTodos();
      expect((await responder(ajeno, de(w1).id, true)).status).toBeGreaterThanOrEqual(403);
      expect((await responder(cliente, de(w1).id, true)).status).toBeGreaterThanOrEqual(400);
    });
  });

  describe('si nadie responde', () => {
    it('a las 48 horas pasa a soporte el grupo entero, con UN solo ticket, y nadie queda «pendiente» frenando su contrato', async () => {
      const equipo = await armarEquipo();
      await pedir(cliente, { contractId: equipo.contratos[0].id, type: 'modify', reason: motivo, newTerms: { endDate: nuevoFin() }, paraTodoElEquipo: true });
      const solicitudes: any[] = await solicitudesDe(equipo.contratos.map((c) => c.id));
      // w1 acepta (no cuenta como «sin respuesta»); w2 y w3 no contestan.
      await responder(w1, solicitudes.find((s) => String(s.contractId) === String(equipo.contratos[0].id)).id, true);
      for (const s of solicitudes) await sequelize.query('UPDATE contract_change_requests SET created_at = :cuando WHERE id = :id', { replacements: { id: s.id, cuando: new Date(Date.now() - 3 * DIA) } });

      const antes = await Ticket.count({ where: { relatedContract: equipo.contratos.map((c) => c.id) } as any });
      const r = await escalarSolicitudesVencidas();
      expect(r.fallidas).toBe(0);
      const despues = await Ticket.count({ where: { relatedContract: equipo.contratos.map((c) => c.id) } as any });
      expect(despues - antes).toBe(1);
      const finales: any[] = await solicitudesDe(equipo.contratos.map((c) => c.id));
      expect(finales.map((s) => s.status)).toEqual(['escalated_to_support', 'escalated_to_support', 'escalated_to_support']);
      expect(new Set(finales.map((s) => String(s.supportTicketId))).size).toBe(1);
    });
  });
});
