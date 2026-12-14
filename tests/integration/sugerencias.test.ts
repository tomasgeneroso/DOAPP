import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';

/**
 * Sugerencias e invitaciones (pedido del dueño, 2026-12-10), con la base real:
 *  - trabajadores sugeridos para un trabajo: rubro (puerta), cercanía en escalones de 1 km ponderada con PRO, y quién queda afuera;
 *  - invitar a postularse: estados × acción, topes, una sola vez aunque se toque dos veces, aviso solo en la campana;
 *  - trabajos sugeridos para quien busca: intereses, cercanía desde el punto que pidió o el de su perfil, SIN peso ni marca PRO de quien publica (2026-12-11: al ver una
 *    publicación no importa), y nada privado en la respuesta.
 * La promoción de perfil pagada NO pesa (decisión del dueño): el servicio ni la nombra. La cuenta PRO pesa solo en las PERSONAS (donde se elige a alguien).
 */
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => undefined }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Proposal } from '../../server/models/sql/Proposal.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { JobInvitation } from '../../server/models/sql/JobInvitation.model.js';
import { Conversation } from '../../server/models/sql/Conversation.model.js';
import { ChatMessage } from '../../server/models/sql/ChatMessage.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

let app: Express;
const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
const usuarios: string[] = [];
const trabajos: string[] = [];
const futuro = () => new Date(Date.now() + 365 * 86_400_000);
const PRO = () => ({ membershipTier: 'pro', hasMembership: true, membershipExpiresAt: futuro() });

/** Un grado de latitud son ~111 km: 0,01° ≈ 1,1 km al norte o al sur del punto del trabajo. */
const CENTRO = { lat: -34.6, lng: -58.4 };
const alSur = (km: number) => ({ workLatitude: CENTRO.lat - km / 111, workLongitude: CENTRO.lng });

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/jobs', (await import('../../server/routes/sugerencias.js')).default);
  app.use('/api/proposals', (await import('../../server/routes/proposals.js')).default);
});

afterAll(async () => {
  try { await Job.destroy({ where: { id: trabajos }, force: true }); } catch { /* ok */ }
  try { await User.destroy({ where: { id: usuarios }, force: true }); } catch { /* ok */ }
});

const persona = async (over: Record<string, unknown> = {}) => {
  const u = await crearUsuario({ role: 'doer', ...over });
  usuarios.push(u.id);
  return u;
};
const quienPublica = async (over: Record<string, unknown> = {}) => persona({ role: 'client', dniVerified: true, name: 'Marta Publicadora', ...over });
const trabajo = async (clientId: string, over: Record<string, unknown> = {}) => {
  const t = await crearTrabajo(clientId, { category: 'plomeria', publicationPaid: true, latitude: CENTRO.lat, longitude: CENTRO.lng, ...over });
  trabajos.push(t.id);
  return t;
};

const postular = (job: any, freelancerId: string, status: string) =>
  Proposal.create({ jobId: job.id, clientId: job.clientId, freelancerId, coverLetter: 'Hola', proposedPrice: 1000, estimatedDuration: 1, status } as any);

/** Pide todas las vueltas del carrusel de un trabajo y deja solo a las personas de esta prueba, en el orden en que salieron. */
const todosLosSugeridos = async (quien: any, job: any, mias: string[]) => {
  const salida: any[] = [];
  for (let pagina = 1; pagina <= 30; pagina++) {
    const r = await request(app).get(`/api/jobs/${job.id}/trabajadores-sugeridos`).query({ pagina }).set(con(quien));
    expect(r.status).toBe(200);
    salida.push(...r.body.sugeridos.filter((s: any) => mias.includes(s.id)));
    if (!r.body.hayMas) break;
  }
  return salida;
};

describe('trabajadores sugeridos para un trabajo', () => {
  it('rubro como puerta, cercanía en escalones de 1 km con PRO ponderado, y quién queda afuera', async () => {
    const cliente = await quienPublica();
    const job = await trabajo(cliente.id);
    const base = { workCategories: ['plomeria'], rating: 4 };

    const cerquita = await persona({ ...base, ...alSur(0), rating: 3, name: 'Cerquita' });
    const proA3km = await persona({ ...base, ...alSur(2.2), ...PRO(), name: 'ProA2km' });
    const aUnKm = await persona({ ...base, ...alSur(1.2), name: 'AUnKm' });
    const lejos = await persona({ ...base, ...alSur(40), rating: 5, name: 'Lejos' });
    const sinRubros = await persona({ workCategories: [], ...alSur(0), name: 'SinRubros' });
    const cualquiera = await persona({ workCategories: [], workAnyCategory: true, ...alSur(30), name: 'Cualquiera' });
    const otroRubro = await persona({ workCategories: ['electricidad'], ...alSur(0), name: 'Electricista' });
    const baneada = await persona({ ...base, ...alSur(0), isBanned: true, name: 'Baneada' });
    const sinCorreo = await persona({ ...base, ...alSur(0), isVerified: false, name: 'SinCorreo' });
    const soloCliente = await persona({ ...base, ...alSur(0), role: 'client', name: 'SoloCliente' });
    const yaSePostulo = await persona({ ...base, ...alSur(0), name: 'YaSePostulo' });
    await postular(job, yaSePostulo.id, 'pending');
    const sinZonaNiPunto = await persona({ ...base, name: 'SinUbicacion' });

    const mias = [cerquita, proA3km, aUnKm, lejos, sinRubros, cualquiera, otroRubro, baneada, sinCorreo, soloCliente, yaSePostulo, sinZonaNiPunto].map((u) => u.id);
    const lista = await todosLosSugeridos(cliente, job, mias);
    const nombres = lista.map((s) => s.name);

    // Un PRO a 2,2 km (escalón 3) cuenta como uno a 1 km: queda con «Cerquita» y, a igual cercanía, el PRO va primero. «Cualquiera» (cualquier rubro) coincide.
    expect(nombres.slice(0, 5)).toEqual(['ProA2km', 'Cerquita', 'AUnKm', 'Cualquiera', 'Lejos']);
    // Quien coincide pero no dejó ni punto ni zona va después de todos los que sí se saben; quien todavía no eligió rubros no se descarta (no se sabe), pero va después de quienes
    // sí coinciden, aunque viva en el mismo lugar del trabajo.
    expect(nombres.slice(5)).toEqual(['SinUbicacion', 'SinRubros']);
    expect(nombres).toHaveLength(7);
    for (const afuera of ['Electricista', 'Baneada', 'SinCorreo', 'SoloCliente', 'YaSePostulo']) expect(nombres).not.toContain(afuera);

    const porNombre = Object.fromEntries(lista.map((s) => [s.name, s]));
    expect(porNombre.ProA2km).toMatchObject({ pro: true, cercaDelTrabajo: true, coincideElRubro: true, invitado: false });
    expect(porNombre.Cerquita).toMatchObject({ pro: false, cercaDelTrabajo: true });
    expect(porNombre.Lejos).toMatchObject({ cercaDelTrabajo: false, coincideElRubro: true });
    expect(porNombre.SinRubros.coincideElRubro).toBe(false);
  });

  it('no sale ninguna distancia, punto ni zona de nadie: solo datos públicos y etiquetas', async () => {
    const cliente = await quienPublica();
    const job = await trabajo(cliente.id);
    const secreta = await persona({ workCategories: ['plomeria'], ...alSur(1), email: `secreta${Date.now().toString(36)}@test.local`, phone: '1155550000', workZones: [{ name: 'Mi zona', area: { tipo: 'radio', lat: -34.7, lng: -58.5, radiusKm: 5 } }] });
    const r = await request(app).get(`/api/jobs/${job.id}/trabajadores-sugeridos`).set(con(cliente));
    expect(r.status).toBe(200);
    const tarjeta = r.body.sugeridos.find((s: any) => s.id === secreta.id);
    expect(tarjeta).toBeDefined();
    expect(Object.keys(tarjeta).sort()).toEqual(
      ['avatar', 'cercaDelTrabajo', 'city', 'coincideElRubro', 'completedJobs', 'id', 'invitado', 'name', 'profession', 'pro', 'rating', 'reviewsCount', 'rubros', 'state', 'username', 'workAnyCategory'].sort(),
    );
    const texto = JSON.stringify(r.body);
    for (const prohibido of ['workLatitude', 'workLongitude', 'workZones', '1155550000', secreta.email, '-34.7', 'distance', 'distancia', 'radiusKm']) {
      expect(texto.toLowerCase()).not.toContain(String(prohibido).toLowerCase());
    }
  });

  it('solo lo ve quien publicó el trabajo; sin sesión, 401; un id que no es id, 400; uno que no existe, 404', async () => {
    const cliente = await quienPublica();
    const otra = await quienPublica();
    const job = await trabajo(cliente.id);
    expect((await request(app).get(`/api/jobs/${job.id}/trabajadores-sugeridos`)).status).toBe(401);
    const ajena = await request(app).get(`/api/jobs/${job.id}/trabajadores-sugeridos`).set(con(otra));
    expect(ajena.status).toBe(403);
    expect(ajena.body.code).toBe('NO_ES_TU_TRABAJO');
    expect((await request(app).get('/api/jobs/no-es-un-id/trabajadores-sugeridos').set(con(cliente))).status).toBe(400);
    expect((await request(app).get('/api/jobs/6f1e7c1e-0000-4000-8000-000000000000/trabajadores-sugeridos').set(con(cliente))).status).toBe(404);
  });

  it('el estado del trabajo manda: sin publicar, completo, con la hora de inicio pasada o cancelado no ofrece a nadie y dice por qué', async () => {
    const cliente = await quienPublica();
    await persona({ workCategories: ['plomeria'], ...alSur(1) });
    const casos: Array<[Record<string, unknown>, string]> = [
      [{ status: 'draft', publicationPaid: false }, 'SIN_PUBLICAR'],
      [{ status: 'pending_approval' }, 'SIN_PUBLICAR'],
      [{ status: 'cancelled' }, 'TRABAJO_NO_ABIERTO'],
      [{ status: 'paused' }, 'TRABAJO_NO_ABIERTO'],
      [{ status: 'open', maxWorkers: 1, selectedWorkers: ['6f1e7c1e-0000-4000-8000-000000000001'] }, 'SIN_LUGAR'],
      [{ status: 'open', startDate: new Date(Date.now() - 3_600_000) }, 'HORA_DE_INICIO_PASADA'],
    ];
    for (const [datos, codigo] of casos) {
      const job = await trabajo(cliente.id, datos);
      const r = await request(app).get(`/api/jobs/${job.id}/trabajadores-sugeridos`).set(con(cliente));
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ puedeInvitar: false, codigo, sugeridos: [] });
      expect(String(r.body.motivo).length).toBeGreaterThan(10);
    }
  });

  it('el carrusel es infinito: cada vuelta trae las siguientes, sin repetir ni saltear, y el orden no cambia entre vueltas', async () => {
    const cliente = await quienPublica();
    const job = await trabajo(cliente.id);
    const grupo = await Promise.all(Array.from({ length: 11 }, (_, i) => persona({ workCategories: ['plomeria'], ...alSur(i + 0.5), name: `Pag${String(i).padStart(2, '0')}` })));
    const mias = grupo.map((u) => u.id);
    const primera = await todosLosSugeridos(cliente, job, mias);
    const segunda = await todosLosSugeridos(cliente, job, mias);
    expect(primera.map((s) => s.name)).toEqual(grupo.map((_, i) => `Pag${String(i).padStart(2, '0')}`));
    expect(segunda.map((s) => s.id)).toEqual(primera.map((s) => s.id));
    const unaVuelta = await request(app).get(`/api/jobs/${job.id}/trabajadores-sugeridos`).query({ pagina: 1 }).set(con(cliente));
    expect(unaVuelta.body.sugeridos.length).toBeLessThanOrEqual(8);
    expect(unaVuelta.body.hayMas).toBe(true);
  });

  it('un trabajo sin ubicación en el mapa se ordena por rubro y puntuación, y lo dice', async () => {
    const cliente = await quienPublica();
    const job = await trabajo(cliente.id, { latitude: null, longitude: null });
    const buena = await persona({ workCategories: ['plomeria'], ...alSur(30), rating: 5, name: 'Buena' });
    const regular = await persona({ workCategories: ['plomeria'], ...alSur(0), rating: 3, name: 'Regular' });
    const r = await request(app).get(`/api/jobs/${job.id}/trabajadores-sugeridos`).set(con(cliente));
    expect(r.body.sinUbicacion).toBe(true);
    const mios = r.body.sugeridos.filter((s: any) => [buena.id, regular.id].includes(s.id)).map((s: any) => s.name);
    expect(mios).toEqual(['Buena', 'Regular']);
    expect(r.body.sugeridos.every((s: any) => s.cercaDelTrabajo === false)).toBe(true);
  });

  it('la promoción de perfil pagada no pesa: el servicio ni la nombra (solo la membresía PRO suma)', () => {
    const fuente = fs.readFileSync(path.join(__dirname, '../../server/services/sugerencias.ts'), 'utf8');
    expect(fuente).not.toMatch(/Advertisement|profile-promotion|adType/);
    expect(fuente).toContain('esPremium');
  });
});

describe('invitar a postularse', () => {
  const invitar = (quien: any, job: any, trabajadorId: string) => request(app).post(`/api/jobs/${job.id}/invitaciones`).set(con(quien)).send({ trabajadorId });

  it('invita: queda la invitación, la persona recibe un aviso en la campana (sin correo) y el carrusel la marca «Invitado» al final', async () => {
    const cliente = await quienPublica({ name: 'Marta Publicadora' });
    const job = await trabajo(cliente.id, { title: 'Arreglar la pérdida del baño' });
    const a = await persona({ workCategories: ['plomeria'], ...alSur(0), name: 'PrimeraEnLaLista' });
    const b = await persona({ workCategories: ['plomeria'], ...alSur(3), name: 'Segunda' });

    const r = await invitar(cliente, job, a.id);
    expect(r.status).toBe(201);
    expect(await JobInvitation.count({ where: { jobId: job.id, workerId: a.id, invitedBy: cliente.id } })).toBe(1);

    const aviso: any = await Notification.findOne({ where: { recipientId: a.id, relatedId: job.id } });
    expect(aviso).not.toBeNull();
    expect(aviso.title).toBe('Te invitaron a postularte');
    expect(aviso.message).toContain('Marta Publicadora');
    expect(aviso.message).toContain('«Arreglar la pérdida del baño»');
    expect(aviso.category).toBe('jobs');
    expect(aviso.actionUrl).toBe(`/jobs/${job.id}`);
    expect(aviso.sentVia).toEqual(['in_app']);
    // A quien publicó no le llega nada por invitar.
    expect(await Notification.count({ where: { recipientId: cliente.id, relatedId: job.id } })).toBe(0);

    const lista = await todosLosSugeridos(cliente, job, [a.id, b.id]);
    expect(lista.map((s) => [s.name, s.invitado])).toEqual([['Segunda', false], ['PrimeraEnLaLista', true]]);
  });

  it('una sola vez: invitar de nuevo da 409 y no manda otro aviso; dos toques a la vez dejan una sola invitación y un solo aviso', async () => {
    const cliente = await quienPublica();
    const job = await trabajo(cliente.id);
    const a = await persona({ workCategories: ['plomeria'], ...alSur(1) });
    const b = await persona({ workCategories: ['plomeria'], ...alSur(1) });

    expect((await invitar(cliente, job, a.id)).status).toBe(201);
    const otra = await invitar(cliente, job, a.id);
    expect(otra.status).toBe(409);
    expect(otra.body.code).toBe('YA_INVITADO');
    expect(await Notification.count({ where: { recipientId: a.id, relatedId: job.id } })).toBe(1);

    const [x, y] = await Promise.all([invitar(cliente, job, b.id), invitar(cliente, job, b.id)]);
    expect([x.status, y.status].sort()).toEqual([201, 409]);
    expect(await JobInvitation.count({ where: { jobId: job.id, workerId: b.id } })).toBe(1);
    expect(await Notification.count({ where: { recipientId: b.id, relatedId: job.id } })).toBe(1);
  });

  it('solo invita quien publicó, con la identidad hecha y sin sesión no se entra', async () => {
    const cliente = await quienPublica();
    const otra = await quienPublica();
    const sinIdentidad = await quienPublica({ dniVerified: false });
    const job = await trabajo(cliente.id);
    const a = await persona({ workCategories: ['plomeria'], ...alSur(1) });
    expect((await request(app).post(`/api/jobs/${job.id}/invitaciones`).send({ trabajadorId: a.id })).status).toBe(401);
    const ajeno = await invitar(otra, job, a.id);
    expect(ajeno.status).toBe(403);
    expect(ajeno.body.code).toBe('NO_ES_TU_TRABAJO');
    expect((await invitar(sinIdentidad, job, a.id)).status).toBe(403);
    expect(await JobInvitation.count({ where: { workerId: a.id } })).toBe(0);
  });

  it('cada estado del trabajo que no es «abierto con lugar y a tiempo» lo frena con su código', async () => {
    const cliente = await quienPublica();
    const a = await persona({ workCategories: ['plomeria'], ...alSur(1) });
    const casos: Array<[Record<string, unknown>, string]> = [
      [{ status: 'draft', publicationPaid: false }, 'SIN_PUBLICAR'],
      [{ status: 'pending_payment', publicationPaid: false }, 'SIN_PUBLICAR'],
      [{ status: 'cancelled' }, 'TRABAJO_NO_ABIERTO'],
      [{ status: 'in_progress' }, 'TRABAJO_NO_ABIERTO'],
      [{ status: 'completed' }, 'TRABAJO_NO_ABIERTO'],
      [{ status: 'open', maxWorkers: 1, selectedWorkers: ['6f1e7c1e-0000-4000-8000-000000000001'] }, 'SIN_LUGAR'],
      [{ status: 'open', startDate: new Date(Date.now() - 3_600_000) }, 'HORA_DE_INICIO_PASADA'],
    ];
    for (const [datos, codigo] of casos) {
      const job = await trabajo(cliente.id, datos);
      const r = await invitar(cliente, job, a.id);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe(codigo);
    }
    expect(await JobInvitation.count({ where: { workerId: a.id } })).toBe(0);
    expect(await Notification.count({ where: { recipientId: a.id, category: 'jobs' } })).toBe(0);
  });

  it('un trabajo en la papelera no invita ni sugiere', async () => {
    const cliente = await quienPublica();
    const job = await trabajo(cliente.id);
    const a = await persona({ workCategories: ['plomeria'], ...alSur(1) });
    await job.destroy();
    expect((await invitar(cliente, job, a.id)).status).toBe(404);
    expect((await request(app).get(`/api/jobs/${job.id}/trabajadores-sugeridos`).set(con(cliente))).status).toBe(404);
  });

  it('a quien no se puede sugerir tampoco se lo invita (otro rubro, ya se postuló, cuenta dada de baja, uno mismo, un id que no es de nadie)', async () => {
    const cliente = await quienPublica();
    const job = await trabajo(cliente.id);
    const otroRubro = await persona({ workCategories: ['electricidad'], ...alSur(0) });
    const postulada = await persona({ workCategories: ['plomeria'], ...alSur(0) });
    await postular(job, postulada.id, 'approved');
    const baneada = await persona({ workCategories: ['plomeria'], isBanned: true });
    for (const id of [otroRubro.id, postulada.id, baneada.id, cliente.id, '6f1e7c1e-0000-4000-8000-000000000009']) {
      const r = await invitar(cliente, job, id);
      expect([400, 404]).toContain(r.status);
      expect(r.body.code).toBe('PERSONA_NO_INVITABLE');
    }
    expect((await request(app).post(`/api/jobs/${job.id}/invitaciones`).set(con(cliente)).send({ trabajadorId: 'no-es-un-id' })).status).toBe(400);
    expect(await JobInvitation.count({ where: { jobId: job.id } })).toBe(0);
  });

  it('quien ya se postuló y retiró su postulación sí se puede invitar (puede volver a postularse)', async () => {
    const cliente = await quienPublica();
    const job = await trabajo(cliente.id);
    const retirada = await persona({ workCategories: ['plomeria'], ...alSur(0) });
    await postular(job, retirada.id, 'withdrawn');
    expect((await invitar(cliente, job, retirada.id)).status).toBe(201);
  });

  it('tope por persona: una misma persona no recibe más de 5 invitaciones por día, aunque vengan de trabajos distintos', async () => {
    const cliente = await quienPublica();
    const a = await persona({ workCategories: ['plomeria'], ...alSur(0) });
    for (let i = 0; i < 5; i++) {
      const job = await trabajo(cliente.id);
      expect((await invitar(cliente, job, a.id)).status).toBe(201);
    }
    const sexto = await trabajo(cliente.id);
    const r = await invitar(cliente, sexto, a.id);
    expect(r.status).toBe(429);
    expect(r.body.code).toBe('PERSONA_CON_MUCHAS_INVITACIONES');
    expect(await JobInvitation.count({ where: { jobId: sexto.id } })).toBe(0);
  });

  it('al borrarse el trabajo se borra la invitación, y la base la borra también con cualquiera de las dos cuentas (claves en cascada)', async () => {
    const cliente = await quienPublica();
    const job = await trabajo(cliente.id);
    const a = await persona({ workCategories: ['plomeria'], ...alSur(0) });
    expect((await invitar(cliente, job, a.id)).status).toBe(201);
    // Invitar además deja el aviso en el chat del trabajo, y un chat atado impide borrar el trabajo de verdad (el panel responde 409 y lo deja como eliminado).
    // Lo que se prueba acá es la cascada de las invitaciones, así que el chat se quita antes.
    const chats = (await Conversation.findAll({ where: { jobId: job.id } as never })).map((c) => c.id);
    expect(chats.length).toBeGreaterThan(0);
    await ChatMessage.destroy({ where: { conversationId: chats } as never, force: true });
    await Conversation.destroy({ where: { id: chats } as never, force: true });
    await Job.destroy({ where: { id: job.id }, force: true });
    expect(await JobInvitation.count({ where: { jobId: job.id } })).toBe(0);

    // Pedir la eliminación de la cuenta (de quien invitó o de quien fue invitada) no puede dejar la invitación suelta: las tres claves borran en cascada.
    const { sequelize } = await import('../../server/config/database.js');
    const [claves]: any = await sequelize.query(
      `SELECT a.attname AS columna, c.confdeltype AS accion FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
        WHERE c.contype = 'f' AND c.conrelid = 'job_invitations'::regclass`,
    );
    expect(Object.fromEntries(claves.map((k: any) => [k.columna, k.accion]))).toEqual({ job_id: 'c', worker_id: 'c', invited_by: 'c' });
  });

  it('quien fue invitada lo ve en su trabajo: /proposals/check dice «invitada»; las demás no', async () => {
    const cliente = await quienPublica();
    const job = await trabajo(cliente.id);
    const a = await persona({ workCategories: ['plomeria'], ...alSur(0) });
    const b = await persona({ workCategories: ['plomeria'], ...alSur(0) });
    expect((await invitar(cliente, job, a.id)).status).toBe(201);
    const deA = await request(app).get(`/api/proposals/check/${job.id}`).set(con(a));
    const deB = await request(app).get(`/api/proposals/check/${job.id}`).set(con(b));
    expect(deA.body.invitada).toBe(true);
    expect(deB.body.invitada).toBe(false);
  });
});

describe('trabajos sugeridos para quien busca trabajo', () => {
  const sugeridos = (quien: any, query: Record<string, unknown> = {}) => request(app).get('/api/jobs/sugeridos').query(query).set(con(quien));
  /** Todas las vueltas, dejando solo los trabajos de esta prueba, en el orden en que salieron. */
  const todos = async (quien: any, mios: string[], query: Record<string, unknown> = {}) => {
    const salida: any[] = [];
    let origen = '';
    for (let pagina = 1; pagina <= 40; pagina++) {
      const r = await sugeridos(quien, { ...query, pagina });
      expect(r.status).toBe(200);
      origen = r.body.origen;
      salida.push(...r.body.trabajos.filter((t: any) => mios.includes(t.id)));
      if (!r.body.hayMas) break;
    }
    return { trabajos: salida, origen };
  };

  it('intereses primero y, dentro de eso, lo más cercano al punto del perfil; después lo cercano de otros rubros; lo lejano de otros rubros no', async () => {
    const trabajador = await persona({ workCategories: ['plomeria'], workLatitude: CENTRO.lat, workLongitude: CENTRO.lng });
    const cliente = await quienPublica();
    const alNorte = (km: number) => ({ latitude: CENTRO.lat + km / 111, longitude: CENTRO.lng });
    const cerca = await trabajo(cliente.id, { title: 'Plomería cerca', ...alNorte(1) });
    const media = await trabajo(cliente.id, { title: 'Plomería media', ...alNorte(8) });
    const lejos = await trabajo(cliente.id, { title: 'Plomería lejos', ...alNorte(60) });
    const otroCerca = await trabajo(cliente.id, { title: 'Electricidad cerca', category: 'electricidad', ...alNorte(3) });
    const otroLejos = await trabajo(cliente.id, { title: 'Electricidad lejos', category: 'electricidad', ...alNorte(70) });
    const sinMapa = await trabajo(cliente.id, { title: 'Plomería sin mapa', latitude: null, longitude: null });
    const mios = [cerca, media, lejos, otroCerca, otroLejos, sinMapa].map((t) => t.id);

    const { trabajos: lista, origen } = await todos(trabajador, mios);
    expect(origen).toBe('perfil');
    expect(lista.map((t) => t.title)).toEqual(['Plomería cerca', 'Plomería media', 'Plomería lejos', 'Plomería sin mapa', 'Electricidad cerca']);
    const porTitulo = Object.fromEntries(lista.map((t) => [t.title, t.sugerencia]));
    expect(porTitulo['Plomería cerca']).toMatchObject({ coincideConTusIntereses: true, cercaDeVos: true, invitado: false });
    expect(porTitulo['Plomería lejos']).toMatchObject({ coincideConTusIntereses: true, cercaDeVos: false });
    expect(porTitulo['Electricidad cerca']).toMatchObject({ coincideConTusIntereses: false, cercaDeVos: true });
  });

  it('si da una ubicación, se ordena por esa y no por la del perfil; sin ninguna de las dos, solo por intereses y fecha (y no se sugieren otros rubros)', async () => {
    const alNorte = (km: number) => ({ latitude: CENTRO.lat + km / 111, longitude: CENTRO.lng });
    const cliente = await quienPublica();
    const cercaDelPerfil = await trabajo(cliente.id, { title: 'Cerca del perfil', ...alNorte(1) });
    const cercaDeLaElegida = await trabajo(cliente.id, { title: 'Cerca de la elegida', ...alNorte(40) });
    const otroRubro = await trabajo(cliente.id, { title: 'Otro rubro cerca', category: 'electricidad', ...alNorte(1) });
    const mios = [cercaDelPerfil, cercaDeLaElegida, otroRubro].map((t) => t.id);

    const conPerfil = await persona({ workCategories: ['plomeria'], workLatitude: CENTRO.lat, workLongitude: CENTRO.lng });
    const delPerfil = await todos(conPerfil, mios);
    expect(delPerfil.origen).toBe('perfil');
    expect(delPerfil.trabajos.map((t) => t.title).slice(0, 2)).toEqual(['Cerca del perfil', 'Cerca de la elegida']);

    const elegida = await todos(conPerfil, mios, { lat: CENTRO.lat + 40 / 111, lng: CENTRO.lng });
    expect(elegida.origen).toBe('elegida');
    expect(elegida.trabajos.map((t) => t.title).slice(0, 2)).toEqual(['Cerca de la elegida', 'Cerca del perfil']);

    const sinPunto = await persona({ workCategories: ['plomeria'] });
    const sinNada = await todos(sinPunto, mios);
    expect(sinNada.origen).toBe('ninguno');
    expect(sinNada.trabajos.map((t) => t.title).sort()).toEqual(['Cerca de la elegida', 'Cerca del perfil']);
    expect(sinNada.trabajos.every((t) => t.sugerencia.cercaDeVos === false)).toBe(true);
  });

  it('que quien publica sea PRO NO cambia el orden ni deja marca: se ordena solo por intereses y cercanía (pedido del dueño, 2026-12-11)', async () => {
    // Un rubro que ninguna otra prueba usa: los trabajos que otras pruebas dejaron en la base correrían la cuenta.
    const trabajador = await persona({ workCategories: ['mascotas'], workLatitude: CENTRO.lat, workLongitude: CENTRO.lng });
    const comun = await quienPublica();
    const pro = await quienPublica({ ...PRO() });
    const alNorte = (km: number) => ({ latitude: CENTRO.lat + km / 111, longitude: CENTRO.lng });
    const creados: any[] = [];
    // Ocho comunes bien cerca (en escalones distintos) y tres PRO más lejos: antes los PRO subían al principio; ahora salen al final, como les toca por distancia.
    for (let i = 0; i < 8; i++) creados.push(await trabajo(comun.id, { title: `Comun ${i}`, category: 'mascotas', ...alNorte(0.5 + i * 2) }));
    for (let i = 0; i < 3; i++) creados.push(await trabajo(pro.id, { title: `Pro ${i}`, category: 'mascotas', ...alNorte(30 + i * 2) }));
    const { trabajos: lista } = await todos(trabajador, creados.map((t) => t.id));
    expect(lista.map((t) => t.title)).toEqual([...Array.from({ length: 8 }, (_, i) => `Comun ${i}`), 'Pro 0', 'Pro 1', 'Pro 2']);
    expect(lista.every((t) => !('pro' in t.sugerencia))).toBe(true);
  });

  it('un trabajo de cuenta PRO de otro rubro queda detrás de uno común del rubro de la persona', async () => {
    const trabajador = await persona({ workCategories: ['plomeria'], workLatitude: CENTRO.lat, workLongitude: CENTRO.lng });
    const comun = await quienPublica();
    const pro = await quienPublica({ ...PRO() });
    const alNorte = (km: number) => ({ latitude: CENTRO.lat + km / 111, longitude: CENTRO.lng });
    const mio = await trabajo(comun.id, { title: 'Plomería común', ...alNorte(1) });
    const proOtroRubro = await trabajo(pro.id, { title: 'Pro de otro rubro', category: 'electricidad', ...alNorte(1) });
    const { trabajos: lista } = await todos(trabajador, [mio.id, proOtroRubro.id]);
    expect(lista.map((t) => t.title)).toEqual(['Plomería común', 'Pro de otro rubro']);
  });

  it('quedan afuera: lo propio, lo sin publicar, lo vencido, lo completo, aquello a lo que ya se postuló y lo que está en la papelera', async () => {
    const trabajador = await persona({ workCategories: ['plomeria'], workLatitude: CENTRO.lat, workLongitude: CENTRO.lng, role: 'both' });
    const cliente = await quienPublica();
    const propio = await trabajo(trabajador.id, { title: 'Propio' });
    const borrador = await trabajo(cliente.id, { title: 'Borrador', status: 'draft', publicationPaid: false });
    const sinPagar = await trabajo(cliente.id, { title: 'Sin pagar', status: 'open', publicationPaid: false });
    const empezado = await trabajo(cliente.id, { title: 'Ya empezó', startDate: new Date(Date.now() - 3_600_000) });
    const completo = await trabajo(cliente.id, { title: 'Completo', maxWorkers: 1, selectedWorkers: ['6f1e7c1e-0000-4000-8000-000000000001'] });
    const postulado = await trabajo(cliente.id, { title: 'Ya me postulé' });
    await postular(postulado, trabajador.id, 'pending');
    const papelera = await trabajo(cliente.id, { title: 'En la papelera' });
    await papelera.destroy();
    const retirado = await trabajo(cliente.id, { title: 'Me postulé y retiré' });
    await postular(retirado, trabajador.id, 'withdrawn');
    const bueno = await trabajo(cliente.id, { title: 'Bueno' });
    const mios = [propio, borrador, sinPagar, empezado, completo, postulado, papelera, retirado, bueno].map((t) => t.id);
    const { trabajos: lista } = await todos(trabajador, mios);
    expect(lista.map((t) => t.title).sort()).toEqual(['Bueno', 'Me postulé y retiré']);
  });

  it('el trabajo al que la persona fue invitada sale primero, aunque esté más lejos', async () => {
    const trabajador = await persona({ workCategories: ['plomeria'], workLatitude: CENTRO.lat, workLongitude: CENTRO.lng });
    const cliente = await quienPublica();
    const alNorte = (km: number) => ({ latitude: CENTRO.lat + km / 111, longitude: CENTRO.lng });
    const cerca = await trabajo(cliente.id, { title: 'Cerca', ...alNorte(1) });
    const invitado = await trabajo(cliente.id, { title: 'Me invitaron', ...alNorte(20) });
    await JobInvitation.create({ jobId: invitado.id, workerId: trabajador.id, invitedBy: cliente.id } as any);
    const { trabajos: lista } = await todos(trabajador, [cerca.id, invitado.id]);
    expect(lista.map((t) => t.title)).toEqual(['Me invitaron', 'Cerca']);
    expect(lista[0].sugerencia.invitado).toBe(true);
  });

  it('el carrusel de trabajos también es infinito y no repite', async () => {
    const trabajador = await persona({ workCategories: ['plomeria'], workLatitude: CENTRO.lat, workLongitude: CENTRO.lng });
    const cliente = await quienPublica();
    const creados: any[] = [];
    for (let i = 0; i < 10; i++) creados.push(await trabajo(cliente.id, { title: `Tanda ${String(i).padStart(2, '0')}`, latitude: CENTRO.lat + (1 + i) / 111, longitude: CENTRO.lng }));
    const { trabajos: lista } = await todos(trabajador, creados.map((t) => t.id));
    expect(lista.map((t) => t.title)).toEqual(creados.map((t) => t.title));
    expect(new Set(lista.map((t) => t.id)).size).toBe(10);
  });

  it('nada privado: sin la calle, sin contacto de quien publica y sin su membresía; con sesión', async () => {
    const trabajador = await persona({ workCategories: ['plomeria'], workLatitude: CENTRO.lat, workLongitude: CENTRO.lng });
    const cliente = await quienPublica({ ...PRO(), phone: '1166660000' });
    const job = await trabajo(cliente.id, { addressStreet: 'Calle Secreta', addressNumber: '1234', addressDetails: 'Timbre 3B' });
    expect((await request(app).get('/api/jobs/sugeridos')).status).toBe(401);
    const { trabajos: lista } = await todos(trabajador, [job.id]);
    expect(lista).toHaveLength(1);
    const texto = JSON.stringify(lista[0]);
    for (const prohibido of ['Calle Secreta', '1234', 'Timbre 3B', cliente.email, '1166660000', 'membershipTier', 'membershipExpiresAt', 'hasMembership']) {
      expect(texto).not.toContain(prohibido);
    }
    expect(lista[0].client).toMatchObject({ id: cliente.id });
    // Que quien publicó sea PRO ni se marca ni sale de la base: ver una publicación no depende de eso (pedido del dueño, 2026-12-11).
    expect(lista[0].sugerencia).not.toHaveProperty('pro');
  });

});
