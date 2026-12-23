import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Staging (2026-12-23): «operator does not exist: text[] @> character varying[]» al leer el aviso del contrato. En las bases armadas por migraciones
 * `tickets.tags` es TEXT[]; en la de pruebas, armada por el modelo, varchar[]. La prueba pone la columna como en staging y lee el aviso.
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { duenoDelEsquema } from '../helpers/ddl.js';
import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Ticket } from '../../server/models/sql/Ticket.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';
import { problemaAbierto, contratosConProblemaAbierto } from '../../server/services/problemasDelTrabajo.js';
import { ETIQUETA_DE_PROBLEMA_DEL_TRABAJO } from '../../shared/tickets/problemasDelTrabajo.js';

describe('el aviso del contrato se lee con tickets.tags como TEXT[] (como en staging)', () => {
  let cliente: any, trabajador: any, trabajo: any, contrato: any, ticket: any;

  beforeAll(async () => {
    cliente = await crearUsuario({ role: 'client' });
    trabajador = await crearUsuario({ role: 'doer' });
    trabajo = await crearTrabajo(cliente.id, { status: 'in_progress' });
    contrato = await crearContrato({ jobId: trabajo.id, clientId: cliente.id, doerId: trabajador.id }, { status: 'in_progress' });
    ticket = await Ticket.create({
      ticketNumber: `TK-T${Math.random().toString(36).slice(2, 9)}`, createdBy: cliente.id, subject: 'Problema', category: 'support', status: 'open',
      priority: 'medium', messages: [], tags: [ETIQUETA_DE_PROBLEMA_DEL_TRABAJO], relatedContract: contrato.id,
    } as any);
    await duenoDelEsquema().query('ALTER TABLE tickets ALTER COLUMN tags TYPE text[] USING tags::text[]');
  });

  afterAll(async () => {
    await duenoDelEsquema().query('ALTER TABLE tickets ALTER COLUMN tags TYPE varchar(255)[] USING tags::varchar(255)[]').catch(() => undefined);
    try {
      await Ticket.destroy({ where: { id: ticket.id }, force: true } as any);
      await Contract.destroy({ where: { id: contrato.id }, force: true } as any);
      await Job.destroy({ where: { id: trabajo.id }, force: true });
      await User.destroy({ where: { id: [cliente.id, trabajador.id] }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  it('encuentra el ticket abierto del contrato', async () => {
    expect(String((await problemaAbierto(contrato.id))?.id)).toBe(String(ticket.id));
    expect((await contratosConProblemaAbierto([contrato.id])).has(String(contrato.id))).toBe(true);
  });
});
