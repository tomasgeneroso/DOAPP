import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Orden por cercanía, presupuesto y disponibilidad, y texto de lo buscado (informe de staging, 2026-12-10; decisiones del dueño: orden «distancia, presupuesto,
 * disponibilidad» y «guardar la palabra buscada, no importa si es un nombre»). Con la base real: perfiles con zonas marcadas en el mapa, contratos terminados que fijan el
 * precio habitual y horarios públicos; trabajos con ubicación; y la tabla `search_terms` (sin personas, dirección de internet ni hora).
 */
jest.mock('../../server/index.js', () => ({
  __esModule: true,
  socketService: new Proxy({}, { get: () => () => undefined }),
}));
jest.mock('../../server/services/email.js', () => ({
  __esModule: true,
  default: new Proxy({}, { get: () => async () => true }),
}));

import { QueryTypes } from 'sequelize';
import { sequelize } from '../../server/config/database.js';
import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';
import { loMasBuscado, ventanaPedida } from '../../server/services/loMasBuscado.js';
import { diaArgentino } from '../../shared/fechas/zonaArgentina.js';

const SECRETO = process.env.JWT_SECRET || 'test-secret';
const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, SECRETO)}` });
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PALERMO = { lat: '-34.58', lng: '-58.42' };
const radio = (lat: number, lng: number, radiusKm: number) => ({ name: 'zona', area: { tipo: 'radio', lat, lng, radiusKm } });

describe('orden por cercanía, presupuesto y disponibilidad + texto buscado', () => {
  let app: Express;
  const marca = `Ob${Date.now().toString(36)}`;
  const ids: string[] = [];
  const idsDeTrabajos: string[] = [];
  const idsDeContratos: string[] = [];
  const nombreDe: Record<string, string> = {};

  const perfil = async (clave: string, over: Record<string, unknown>) => {
    const u = await crearUsuario({ username: `o${ids.length}${marca.toLowerCase()}`, role: 'doer', profession: `Electricista ${marca}`, workCategories: ['electricidad'], ...over, name: `${clave} ${marca}` });
    ids.push(u.id);
    nombreDe[u.id] = clave;
    return u;
  };

  /** Perfiles propios que devuelve la ruta, en el orden en que los devuelve. */
  const pedir = async (extra: Record<string, string> = {}) => {
    const r = await request(app).get('/api/users/directory').query({ q: marca, limit: '48', ...extra });
    return { orden: (r.body.users ?? []).filter((u: any) => ids.includes(u.id)).map((u: any) => nombreDe[u.id]) as string[], cuerpo: r.body };
  };

  /** Lo que se guardó de lo buscado con este texto (el servidor lo anota sin esperar). */
  const guardado = async (texto: string): Promise<Array<{ kind: string; total: number; without_results: number }>> => {
    await pausa(400);
    return sequelize.query('SELECT kind, total::int AS total, without_results::int AS without_results FROM search_terms WHERE term = :texto ORDER BY kind', { replacements: { texto }, type: QueryTypes.SELECT }) as any;
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/users', (await import('../../server/routes/users.js')).default);
    app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
    app.use('/api/admin/metricas', (await import('../../server/routes/admin/metricas.js')).default);

    // Cercanía: el de mejor puntuación está lejos; el de peor, en la zona de quien busca.
    await perfil('lejos', { rating: 4.9, workZones: [radio(-32.95, -60.64, 5)] });
    await perfil('media', { rating: 4.5, workZones: [radio(-34.72, -58.26, 3)] });
    await perfil('sinzona', { rating: 4.3, workZones: [{ name: 'Palermo' }] });
    await perfil('cerca', { rating: 4.0, workZones: [radio(-34.58, -58.42, 5)] });

    // Presupuesto y disponibilidad: personas sin zona (misma cercanía desconocida), con distinta historia.
    const cliente = await crearUsuario({ name: `Cliente ${marca}` });
    ids.push(cliente.id);
    const cobro = async (doerId: string, precios: number[]) => {
      for (const price of precios) {
        const t = await crearTrabajo(cliente.id, { category: 'electricidad', status: 'completed', title: `Hecho ${marca}` } as any);
        idsDeTrabajos.push(t.id);
        const c = await crearContrato({ jobId: t.id, clientId: cliente.id, doerId }, { status: 'completed', price });
        idsDeContratos.push(c.id);
      }
    };
    const caro = await perfil('caro', { rating: 4.9 });
    const sindatos = await perfil('sindatos', { rating: 4.5 });
    const barato = await perfil('barato', { rating: 4.0 });
    const uno = await perfil('unsolotrabajo', { rating: 3.9 });
    await cobro(caro.id, [100_000, 120_000]);
    await cobro(barato.id, [20_000, 25_000]);
    await cobro(uno.id, [10_000]); // un solo trabajo: no hay «precio habitual»

    await perfil('lunes', { rating: 4.0, isAvailabilityPublic: true, availabilitySchedule: { timezone: 'America/Argentina/Buenos_Aires', slots: [{ day: 1, start: '09:00', end: '18:00' }] } });
    await perfil('domingo', { rating: 4.8, isAvailabilityPublic: true, availabilitySchedule: { timezone: 'America/Argentina/Buenos_Aires', slots: [{ day: 0, start: '09:00', end: '18:00' }] } });
    await perfil('privado', { rating: 4.6, isAvailabilityPublic: false, availabilitySchedule: { timezone: 'America/Argentina/Buenos_Aires', slots: [{ day: 1, start: '09:00', end: '18:00' }] } });
    void sindatos;
  });

  afterAll(async () => {
    try { await Contract.destroy({ where: { id: idsDeContratos }, force: true } as any); } catch { /* ok */ }
    try { await Job.destroy({ where: { id: idsDeTrabajos }, force: true }); } catch { /* ok */ }
    try { await User.destroy({ where: { id: ids }, force: true }); } catch { /* ok */ }
  });

  describe('perfiles (GET /api/users/directory)', () => {
    it('sin datos de quien busca el orden es el de siempre: puntuación', async () => {
      const { orden, cuerpo } = await pedir({ rubro: 'electricidad' });
      // lejos y caro empatan en 4,9: el orden entre ellos no está definido; lo que sigue es por puntuación (4,8 y 4,6)
      expect(orden.slice(0, 2).sort()).toEqual(['caro', 'lejos']);
      expect(orden.slice(2, 4)).toEqual(['domingo', 'privado']);
      expect(cuerpo.orden).toEqual({ cercania: false, presupuesto: false, disponibilidad: false });
      expect(cuerpo.users[0].ajuste).toBeUndefined();
    });

    it('con su ubicación: primero quien trabaja en su zona, después los más cerca, y quien no marcó zona al final', async () => {
      const { orden, cuerpo } = await pedir({ rubro: 'electricidad', ...PALERMO });
      const ordenZona = orden.filter((n) => ['cerca', 'media', 'lejos', 'sinzona'].includes(n));
      expect(ordenZona).toEqual(['cerca', 'media', 'lejos', 'sinzona']);
      expect(cuerpo.orden.cercania).toBe(true);
      const cerca = cuerpo.users.find((u: any) => nombreDe[u.id] === 'cerca');
      expect(cerca.ajuste).toEqual({ enZona: true, dentroDelPresupuesto: false, disponibleEseDia: false });
      const lejos = cuerpo.users.find((u: any) => nombreDe[u.id] === 'lejos');
      expect(lejos.ajuste.enZona).toBe(false);
    });

    it('nunca devuelve una distancia, una coordenada ni un precio', async () => {
      const { cuerpo } = await pedir({ ...PALERMO, presupuesto: '30000', cuando: '2026-12-14' });
      const texto = JSON.stringify(cuerpo);
      expect(texto).not.toMatch(/distancia|distance|-32\.95|-34\.72|latitude|longitude|precioHabitual|mediana/i);
      for (const u of cuerpo.users) expect(Object.keys(u.ajuste).sort()).toEqual(['dentroDelPresupuesto', 'disponibleEseDia', 'enZona']);
    });

    it('con presupuesto: primero a quien su precio habitual le entra; quien no tiene historia, en el medio; el caro, al final', async () => {
      const { orden, cuerpo } = await pedir({ rubro: 'electricidad', presupuesto: '30000' });
      const grupo = orden.filter((n) => ['barato', 'sindatos', 'unsolotrabajo', 'caro'].includes(n));
      // con un solo trabajo terminado no hay precio habitual: cuenta como «no se sabe», igual que quien no tiene ninguno
      expect(grupo[0]).toBe('barato');
      expect(grupo[grupo.length - 1]).toBe('caro');
      expect(cuerpo.users.find((u: any) => nombreDe[u.id] === 'barato').ajuste.dentroDelPresupuesto).toBe(true);
      expect(cuerpo.users.find((u: any) => nombreDe[u.id] === 'caro').ajuste.dentroDelPresupuesto).toBe(false);
      expect(cuerpo.users.find((u: any) => nombreDe[u.id] === 'unsolotrabajo').ajuste.dentroDelPresupuesto).toBe(false);
    });

    it('con un presupuesto alto el caro también entra', async () => {
      const { cuerpo } = await pedir({ rubro: 'electricidad', presupuesto: '150000' });
      expect(cuerpo.users.find((u: any) => nombreDe[u.id] === 'caro').ajuste.dentroDelPresupuesto).toBe(true);
    });

    it('con un día: primero quien atiende ese día (horario público), después quien no se sabe, al final quien no atiende', async () => {
      const { orden, cuerpo } = await pedir({ rubro: 'electricidad', cuando: '2026-12-14' }); // lunes
      const grupo = orden.filter((n) => ['lunes', 'domingo', 'privado'].includes(n));
      expect(grupo[0]).toBe('lunes');
      expect(grupo[grupo.length - 1]).toBe('domingo');
      expect(cuerpo.users.find((u: any) => nombreDe[u.id] === 'lunes').ajuste.disponibleEseDia).toBe(true);
      // un horario privado no se usa ni para ordenar ni se muestra
      expect(cuerpo.users.find((u: any) => nombreDe[u.id] === 'privado').ajuste.disponibleEseDia).toBe(false);
      expect(orden.indexOf('privado')).toBeLessThan(orden.indexOf('domingo'));
    });

    it('un dato que no es válido se ignora y la búsqueda sigue', async () => {
      const r = await request(app).get('/api/users/directory').query({ q: marca, lat: 'abc', lng: '999', presupuesto: '-1', cuando: 'mañana' });
      expect(r.status).toBe(200);
      expect(r.body.orden).toEqual({ cercania: false, presupuesto: false, disponibilidad: false });
    });

    it('la paginación sigue andando con orden: la segunda página sigue la primera sin repetir', async () => {
      const primera = await request(app).get('/api/users/directory').query({ q: marca, ...PALERMO, limit: '3', page: '1' });
      const segunda = await request(app).get('/api/users/directory').query({ q: marca, ...PALERMO, limit: '3', page: '2' });
      const a = primera.body.users.map((u: any) => u.id);
      const b = segunda.body.users.map((u: any) => u.id);
      expect(a).toHaveLength(3);
      expect(b.length).toBeGreaterThan(0);
      expect(a.filter((x: string) => b.includes(x))).toEqual([]);
      expect(primera.body.pagination.total).toBeGreaterThanOrEqual(a.length + b.length);
    });

    it('el orden no filtra: nadie desaparece por no cumplir', async () => {
      const sin = await pedir({ rubro: 'electricidad' });
      const con = await pedir({ rubro: 'electricidad', ...PALERMO, presupuesto: '30000', cuando: '2026-12-14' });
      expect([...con.orden].sort()).toEqual([...sin.orden].sort());
    });
  });

  describe('trabajos «más cercanos» (GET /api/jobs?sortBy=proximity)', () => {
    const ids2: string[] = [];
    beforeAll(async () => {
      const dueno = await crearUsuario({ name: `Dueña ${marca}` });
      ids.push(dueno.id);
      for (const [clave, lat, lng] of [['lejano', -32.95, -60.64], ['cercano', -34.59, -58.43], ['medio', -34.72, -58.26], ['sinpunto', null, null]] as const) {
        const t = await crearTrabajo(dueno.id, { title: `Trabajo ${clave} ${marca}`, category: 'electricidad', status: 'open', publicationPaid: true, latitude: lat, longitude: lng } as any);
        idsDeTrabajos.push(t.id);
        ids2.push(t.id);
        nombreDe[t.id] = clave;
      }
    });

    it('con la ubicación de quien busca, de más cerca a más lejos y los que no tienen punto al final', async () => {
      const r = await request(app).get('/api/jobs').query({ query: marca, status: 'open', sortBy: 'proximity', nearLat: PALERMO.lat, nearLng: PALERMO.lng, limit: '50' });
      const orden = (r.body.jobs ?? []).filter((j: any) => ids2.includes(j.id)).map((j: any) => nombreDe[j.id]);
      expect(orden).toEqual(['cercano', 'medio', 'lejano', 'sinpunto']);
    });

    it('sin ubicación no hay desde dónde medir y queda por fecha (como antes)', async () => {
      const r = await request(app).get('/api/jobs').query({ query: marca, status: 'open', sortBy: 'proximity', limit: '50' });
      expect(r.status).toBe(200);
      const orden = (r.body.jobs ?? []).filter((j: any) => ids2.includes(j.id)).map((j: any) => nombreDe[j.id]);
      expect(orden.sort()).toEqual(['cercano', 'lejano', 'medio', 'sinpunto']);
    });
  });

  describe('texto buscado (search_terms, sin personas ni hora)', () => {
    it('se guarda solo cuando la persona confirmó la búsqueda', async () => {
      const texto = `electricista ${marca.toLowerCase()} guardame`;
      await request(app).get('/api/users/directory').query({ q: texto }); // se va escribiendo: no
      expect(await guardado(texto)).toEqual([]);
      await request(app).get('/api/users/directory').query({ q: texto, guardar: '1' });
      await request(app).get('/api/users/directory').query({ q: texto.toUpperCase(), guardar: '1' }); // mismo texto en mayúsculas
      expect(await guardado(texto)).toEqual([{ kind: 'perfiles', total: 2, without_results: 2 }]);
    });

    it('cuenta aparte lo que no encontró nada y lo que sí', async () => {
      const texto = `sin ${marca.toLowerCase()} resultados`;
      await request(app).get('/api/users/directory').query({ q: texto, guardar: '1' });
      expect(await guardado(texto)).toEqual([{ kind: 'perfiles', total: 1, without_results: 1 }]);
      await request(app).get('/api/users/directory').query({ q: marca.toLowerCase(), guardar: '1' });
      expect(await guardado(marca.toLowerCase())).toEqual([{ kind: 'perfiles', total: 1, without_results: 0 }]);
    });

    it('los trabajos se guardan como trabajos', async () => {
      const texto = `trabajo ${marca.toLowerCase()} inexistente`;
      await request(app).get('/api/jobs').query({ query: texto, status: 'open', guardar: '1' });
      expect(await guardado(texto)).toEqual([{ kind: 'trabajos', total: 1, without_results: 1 }]);
    });

    it('lo que parece un correo, un teléfono o un documento no se guarda (la búsqueda sí se cuenta)', async () => {
      const antes = await sequelize.query('SELECT COUNT(*)::int AS n FROM search_terms', { type: QueryTypes.SELECT }) as Array<{ n: number }>;
      for (const q of [`plomero${marca}@correo.com`, '1155554444', 'dni 30123456', 'https://x.com/algo']) {
        await request(app).get('/api/users/directory').query({ q, guardar: '1' });
      }
      await pausa(500);
      const despues = await sequelize.query('SELECT COUNT(*)::int AS n FROM search_terms', { type: QueryTypes.SELECT }) as Array<{ n: number }>;
      expect(despues[0].n).toBe(antes[0].n);
    });

    it('la tabla no tiene personas, dirección de internet ni hora', async () => {
      const columnas = await sequelize.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'search_terms' ORDER BY column_name`, { type: QueryTypes.SELECT }) as Array<{ column_name: string }>;
      expect(columnas.map((c) => c.column_name)).toEqual(['day', 'kind', 'term', 'total', 'without_results']);
    });

    it('una búsqueda sin texto (un listado) no guarda nada aunque venga confirmada', async () => {
      const antes = await sequelize.query('SELECT COALESCE(SUM(total),0)::int AS n FROM search_terms', { type: QueryTypes.SELECT }) as Array<{ n: number }>;
      await request(app).get('/api/users/directory').query({ guardar: '1' });
      await pausa(400);
      const despues = await sequelize.query('SELECT COALESCE(SUM(total),0)::int AS n FROM search_terms', { type: QueryTypes.SELECT }) as Array<{ n: number }>;
      expect(despues[0].n).toBe(antes[0].n);
    });
  });

  describe('lo más buscado en el panel (GET /api/admin/metricas/busquedas)', () => {
    it('solo el dueño y marketing', async () => {
      for (const [rol, estado] of [['owner', 200], ['marketing', 200], ['super_admin', 403], ['admin', 403], ['support', 403], [null, 403]] as const) {
        const u: any = await crearUsuario({ adminRole: rol });
        ids.push(u.id);
        const r = await request(app).get('/api/admin/metricas/busquedas').set(como(u));
        expect([rol, r.status]).toEqual([rol, estado]);
      }
      expect((await request(app).get('/api/admin/metricas/busquedas')).status).toBe(401);
    });

    it('lista lo más buscado con sus totales, y filtra lo que no encontró nada', async () => {
      const dueno: any = await crearUsuario({ adminRole: 'owner' });
      ids.push(dueno.id);
      const todo = await request(app).get('/api/admin/metricas/busquedas').query({ dias: '7' }).set(como(dueno));
      expect(todo.status).toBe(200);
      expect(todo.headers['cache-control']).toMatch(/no-store/);
      const textos = todo.body.data.terminos.map((t: any) => t.texto);
      expect(textos).toContain(`electricista ${marca.toLowerCase()} guardame`);
      const unico = todo.body.data.terminos.find((t: any) => t.texto === `electricista ${marca.toLowerCase()} guardame`);
      expect(unico).toEqual({ texto: `electricista ${marca.toLowerCase()} guardame`, tipo: 'perfiles', veces: 2, sinResultados: 2 });
      expect(todo.body.data.busquedasGuardadas).toBeGreaterThan(0);
      for (const t of todo.body.data.terminos) expect(Object.keys(t).sort()).toEqual(['sinResultados', 'texto', 'tipo', 'veces']);

      const vacias = await request(app).get('/api/admin/metricas/busquedas').query({ dias: '7', soloSinResultados: '1' }).set(como(dueno));
      expect(vacias.body.data.terminos.every((t: any) => t.sinResultados > 0)).toBe(true);
      expect(vacias.body.data.terminos.map((t: any) => t.texto)).not.toContain(marca.toLowerCase());

      const soloTrabajos = await request(app).get('/api/admin/metricas/busquedas').query({ tipo: 'trabajos' }).set(como(dueno));
      expect(soloTrabajos.body.data.terminos.every((t: any) => t.tipo === 'trabajos')).toBe(true);
    });

    it('una ventana rara se lleva a una permitida y la fecha es argentina', async () => {
      expect([ventanaPedida('x'), ventanaPedida(1), ventanaPedida(31), ventanaPedida(5000)]).toEqual([30, 7, 30, 400]);
      const r = await loMasBuscado({ dias: 7 }, new Date('2031-06-30T01:00:00Z')); // en Argentina todavía es 29
      expect([r.desde, r.hasta]).toEqual(['2031-06-23', '2031-06-29']);
      expect(diaArgentino(new Date('2031-06-30T01:00:00Z'))).toBe('2031-06-29');
      expect(r.terminos).toEqual([]);
    });
  });
});
