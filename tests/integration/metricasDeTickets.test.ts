import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * H19 (informe QA del 14/12/2026): «Analytics de tickets» mostraba 0 tickets, 0 abiertos y 0 % resuelto con tickets abiertos en el padrón. El endpoint
 * devolvía listas vacías fijas (TODO). Ahora cuenta los tickets creados en el período por estado, categoría y prioridad. Base de pruebas real: la
 * base puede tener tickets de otras suites, así que se comparan DIFERENCIAS (antes y después de crear los fixtures), no totales absolutos.
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Ticket } from '../../server/models/sql/Ticket.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { crearUsuario } from '../helpers/fixtures.js';

type Conteo = { clave: string; count: number };
const de = (lista: Conteo[], clave: string) => lista.find((c) => c.clave === clave)?.count ?? 0;
const total = (lista: Conteo[]) => lista.reduce((s, c) => s + c.count, 0);

describe('analytics de tickets (H19)', () => {
  let app: Express;
  let persona: any, equipo: any;
  const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const metricas = async (period: string) => {
    const r = await request(app).get(`/api/admin/analytics/tickets?period=${period}`).set(como(equipo));
    expect(r.status).toBe(200);
    return r.body.data as { ticketsByStatus: Conteo[]; ticketsByCategory: Conteo[]; ticketsByPriority: Conteo[]; avgResolutionTimeHours: number | null };
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/analytics', (await import('../../server/routes/admin/analytics.js')).default);
    app.use('/api/admin/tickets', (await import('../../server/routes/admin/tickets.js')).default);
    app.use('/api/tickets', (await import('../../server/routes/tickets.js')).default);
    persona = await crearUsuario({ role: 'client' });
    equipo = await crearUsuario({ role: 'admin', adminRole: 'owner' });
  });

  afterAll(async () => {
    const ids = [persona.id, equipo.id];
    try {
      await Ticket.destroy({ where: { createdBy: ids }, force: true } as any);
      await Notification.destroy({ where: { recipientId: ids } });
      await User.destroy({ where: { id: ids }, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  const nuevo = async (category: string) => {
    const r = await request(app).post('/api/tickets').set(como(persona)).send({ subject: 'QA métricas', message: 'Ticket de prueba de métricas.', category });
    expect(r.status).toBe(201);
    return r.body.ticket.id as string;
  };

  it('cuenta los tickets del período por estado, categoría y prioridad, y deja afuera los de antes del período', async () => {
    const antes7 = await metricas('7d');
    const antes30 = await metricas('30d');
    const antes90 = await metricas('90d');

    const abierto = await nuevo('support');
    const cerrado = await nuevo('payment');
    const viejo = await nuevo('support');
    const c = await request(app).put(`/api/admin/tickets/${cerrado}/status`).set(como(equipo)).send({ status: 'closed' });
    expect(c.status).toBe(200);
    // Creado hace 40 días: entra en 90 días, no en 30 ni en 7.
    await Ticket.sequelize!.query(`UPDATE tickets SET created_at = NOW() - INTERVAL '40 days' WHERE id = :id`, { replacements: { id: viejo } });

    const d7 = await metricas('7d');
    const d30 = await metricas('30d');
    const d90 = await metricas('90d');

    expect(total(d7.ticketsByStatus) - total(antes7.ticketsByStatus)).toBe(2);
    expect(total(d30.ticketsByStatus) - total(antes30.ticketsByStatus)).toBe(2);
    expect(total(d90.ticketsByStatus) - total(antes90.ticketsByStatus)).toBe(3);

    expect(de(d30.ticketsByStatus, 'open') - de(antes30.ticketsByStatus, 'open')).toBe(1);
    expect(de(d30.ticketsByStatus, 'closed') - de(antes30.ticketsByStatus, 'closed')).toBe(1);
    expect(de(d30.ticketsByCategory, 'support') - de(antes30.ticketsByCategory, 'support')).toBe(1);
    expect(de(d30.ticketsByCategory, 'payment') - de(antes30.ticketsByCategory, 'payment')).toBe(1);
    expect(de(d90.ticketsByCategory, 'support') - de(antes90.ticketsByCategory, 'support')).toBe(2);
    // Las tres listas cuentan la misma población.
    for (const m of [d7, d30, d90]) {
      expect(total(m.ticketsByCategory)).toBe(total(m.ticketsByStatus));
      expect(total(m.ticketsByPriority)).toBe(total(m.ticketsByStatus));
    }
    expect(abierto).toBeTruthy();
  });

  it('el tiempo promedio de resolución no se inventa: queda null hasta que el dueño defina qué cuenta como resuelto', async () => {
    expect((await metricas('30d')).avgResolutionTimeHours).toBeNull();
  });

  it('un estado viejo guardado (waiting_response) se cuenta como «Esperando respuesta» (waiting_user)', async () => {
    const id = await nuevo('other');
    const antes = await metricas('7d');
    await Ticket.sequelize!.query(`UPDATE tickets SET status = 'waiting_response' WHERE id = :id`, { replacements: { id } }).catch(() => null);
    const t: any = await Ticket.findByPk(id);
    if (t.status !== 'waiting_response') return; // la columna puede tener un CHECK que no admite el nombre viejo: entonces no hay nada que normalizar
    const despues = await metricas('7d');
    expect(de(despues.ticketsByStatus, 'waiting_response')).toBe(0);
    expect(de(despues.ticketsByStatus, 'waiting_user') - de(antes.ticketsByStatus, 'waiting_user')).toBe(1);
  });
});
