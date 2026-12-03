import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Rendimiento de las promociones de perfil (pedido del dueño, 2026-12-02): además de las vistas y los clics, qué pasa después del clic (visitas, rebote, tiempo, mensajes),
 * para quien pagó y para el equipo. Son contadores por día SIN personas; un token de una sola visita evita inflarlos a mano.
 */
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});

import { Advertisement } from '../../server/models/sql/Advertisement.model.js';
import { crearUsuario } from '../helpers/fixtures.js';

let app: Express;
const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/profile-promotion', (await import('../../server/routes/profilePromotion.js')).default);
  app.use('/api/admin/advertisements', (await import('../../server/routes/admin/advertisements.js')).default);
});

/** Un día de promoción al aire ahora (o pasado/futuro/sin pagar, según se pida). */
const dia = async (persona: any, over: Record<string, unknown> = {}) =>
  (await Advertisement.create({
    advertiserId: persona.id,
    adType: 'profile',
    title: persona.name,
    description: 'Promoción de perfil',
    status: 'active',
    paymentStatus: 'paid',
    isApproved: true,
    pricePerDay: 1000,
    totalPrice: 1000,
    startDate: new Date(Date.now() - 3_600_000),
    endDate: new Date(Date.now() + 3_600_000),
    ...over,
  } as any)) as any;
const leer = async (id: string) => (await Advertisement.findByPk(id)) as any;
const clic = (perfilId: string, quien?: any) => {
  const r = request(app).post('/api/profile-promotion/clic').send({ perfilId });
  return quien ? r.set(con(quien)) : r;
};
const visita = (token: unknown, segundos: unknown, contacto: unknown) => request(app).post('/api/profile-promotion/visita').send({ visita: token, segundos, contacto });

describe('el clic en la tarjeta', () => {
  it('cuenta un clic y entrega el token de esa visita', async () => {
    const p: any = await crearUsuario({ role: 'doer' });
    const ad = await dia(p);
    const r = await clic(p.id);
    expect([r.status, typeof r.body.visita]).toEqual([200, 'string']);
    expect((await leer(ad.id)).clicks).toBe(1);
  });

  it('el clic de la propia persona SÍ suma y entrega token (decisión del dueño, 2026-12-03); mirar su tarjeta no suma vistas', async () => {
    const p: any = await crearUsuario({ role: 'doer' });
    const ad = await dia(p);
    const r = await clic(p.id, p);
    expect([r.status, typeof r.body.visita]).toEqual([200, 'string']);
    expect((await leer(ad.id)).clicks).toBe(1);
    // Su visita se mide igual que la de cualquiera.
    await visita(r.body.visita, 25, false);
    const a = await leer(ad.id);
    expect([a.visits, a.visitSeconds, a.bounces, a.impressions]).toEqual([1, 25, 0, 0]);
    // Con clics y sin vistas no hay porcentaje (nunca un número inventado).
    const resumen = (await request(app).get('/api/profile-promotion/mine').set(con(p))).body.resumen;
    expect(resumen.total.clics).toBe(1);
    expect(resumen.total.ctr).toBeNull();
  });

  it('sin una promoción al aire (sin pagar, vencida o futura) no suma ni entrega token', async () => {
    const p: any = await crearUsuario({ role: 'doer' });
    const sinPagar = await dia(p, { paymentStatus: 'pending' });
    const futura = await dia(p, { startDate: new Date(Date.now() + 86_400_000), endDate: new Date(Date.now() + 2 * 86_400_000) });
    const r = await clic(p.id);
    expect(r.body.visita).toBeNull();
    expect([(await leer(sinPagar.id)).clicks, (await leer(futura.id)).clicks]).toEqual([0, 0]);
  });

  it('un id que no es un id da 400', async () => {
    expect((await request(app).post('/api/profile-promotion/clic').send({ perfilId: 'no-es-un-id' })).status).toBe(400);
  });
});

describe('cómo terminó la visita', () => {
  const empezar = async () => {
    const p: any = await crearUsuario({ role: 'doer' });
    const ad = await dia(p);
    const token = (await clic(p.id)).body.visita as string;
    return { p, ad, token };
  };

  it('se fue enseguida y no escribió: cuenta como visita y como rebote', async () => {
    const { ad, token } = await empezar();
    expect((await visita(token, 4, false)).status).toBe(200);
    const a = await leer(ad.id);
    expect([a.visits, a.bounces, a.visitSeconds, a.contacts]).toEqual([1, 1, 4, 0]);
  });

  it('se quedó y escribió: visita con tiempo y con mensaje, sin rebote', async () => {
    const { ad, token } = await empezar();
    await visita(token, 95, true);
    const a = await leer(ad.id);
    expect([a.visits, a.bounces, a.visitSeconds, a.contacts]).toEqual([1, 0, 95, 1]);
  });

  it('10 segundos justos ya no es rebote, y quien escribió rápido tampoco rebotó', async () => {
    const a1 = await empezar();
    await visita(a1.token, 10, false);
    expect((await leer(a1.ad.id)).bounces).toBe(0);
    const a2 = await empezar();
    await visita(a2.token, 2, true);
    expect([(await leer(a2.ad.id)).bounces, (await leer(a2.ad.id)).contacts]).toEqual([0, 1]);
  });

  it('una visita se informa UNA sola vez: repetir el mismo token no suma de nuevo', async () => {
    const { ad, token } = await empezar();
    await visita(token, 30, true);
    const otra = await visita(token, 30, true);
    expect(otra.status).toBe(200);
    const a = await leer(ad.id);
    expect([a.visits, a.visitSeconds, a.contacts]).toEqual([1, 30, 1]);
  });

  it('los segundos se acotan (una pestaña olvidada no dispara el promedio) y lo raro cuenta cero', async () => {
    const { ad, token } = await empezar();
    await visita(token, 999_999, false);
    expect((await leer(ad.id)).visitSeconds).toBe(3600);
    const b = await empezar();
    await visita(b.token, 'mucho', false);
    expect((await leer(b.ad.id)).visitSeconds).toBe(0);
  });

  it('sin token, con un token inventado o con uno de otra cosa (una sesión) no suma y da 400', async () => {
    const { ad } = await empezar();
    const sesion = jwt.sign({ id: 'x', email: 'x@x.com' }, process.env.JWT_SECRET || 'test-secret');
    for (const malo of [undefined, '', 'inventado', sesion]) expect((await visita(malo, 30, true)).status).toBe(400);
    expect((await leer(ad.id)).visits).toBe(0);
  });

  it('el token vale para la promoción del día del clic, aunque la visita termine después de que ese día venció', async () => {
    const { ad, token } = await empezar();
    await Advertisement.update({ endDate: new Date(Date.now() - 1000) } as any, { where: { id: ad.id } });
    await visita(token, 40, false);
    expect((await leer(ad.id)).visits).toBe(1);
  });
});

describe('lo que ve quien pagó (GET /mine)', () => {
  it('trae los contadores de cada día y el resumen con la lectura', async () => {
    const p: any = await crearUsuario({ role: 'doer' });
    const ad = await dia(p, { impressions: 10, totalPrice: 1000 });
    const token = (await clic(p.id)).body.visita;
    await visita(token, 20, true);
    const r = await request(app).get('/api/profile-promotion/mine').set(con(p));
    expect(r.status).toBe(200);
    expect(r.body.data.find((x: any) => x.id === ad.id)).toMatchObject({ impressions: 10, clicks: 1, visits: 1, bounces: 0, visitSeconds: 20, contacts: 1 });
    expect(r.body.resumen.total).toMatchObject({ vistas: 10, clics: 1, visitas: 1, contactos: 1, segundosPromedio: 20, costoPorClic: 1000 });
    expect(r.body.resumen.diasContados).toBe(1);
    expect(r.body.resumen.lectura[0].texto).toMatch(/pocas vistas todavía \(10 de 30\)/);
  });

  it('un día que todavía no empezó no entra en la cuenta (tiene precio pero no vistas: encarecería cada clic)', async () => {
    const p: any = await crearUsuario({ role: 'doer' });
    await dia(p, { impressions: 20, clicks: 2, totalPrice: 1000 });
    await dia(p, { startDate: new Date(Date.now() + 86_400_000), endDate: new Date(Date.now() + 2 * 86_400_000), totalPrice: 9000 });
    const r = await request(app).get('/api/profile-promotion/mine').set(con(p));
    expect(r.body.resumen.diasContados).toBe(1);
    expect(r.body.resumen.total.costoPorClic).toBe(500);
  });

  it('un día sin pagar o devuelto no cuenta', async () => {
    const p: any = await crearUsuario({ role: 'doer' });
    await dia(p, { paymentStatus: 'pending', impressions: 50 });
    await dia(p, { paymentStatus: 'refunded', impressions: 50 });
    const r = await request(app).get('/api/profile-promotion/mine').set(con(p));
    expect([r.body.resumen.diasContados, r.body.resumen.total.vistas]).toEqual([0, 0]);
  });

  it('cada persona ve solo lo suyo y sin sesión no se consulta', async () => {
    const p: any = await crearUsuario({ role: 'doer' });
    const otra: any = await crearUsuario({ role: 'doer' });
    await dia(p, { impressions: 77 });
    expect((await request(app).get('/api/profile-promotion/mine').set(con(otra))).body.resumen.total.vistas).toBe(0);
    expect((await request(app).get('/api/profile-promotion/mine')).status).toBe(401);
  });
});

describe('lo que ve el equipo (GET /api/admin/advertisements/perfiles/rendimiento)', () => {
  it('trae el total, por día y por persona (con su nombre), y qué dicen los números', async () => {
    const equipo: any = await crearUsuario({ role: 'admin', adminRole: 'marketing' });
    const p: any = await crearUsuario({ role: 'doer', name: 'Persona Medida' });
    await dia(p, { impressions: 100, clicks: 8, visits: 6, bounces: 2, visitSeconds: 180, contacts: 1, totalPrice: 2000 });
    const r = await request(app).get('/api/admin/advertisements/perfiles/rendimiento?dias=7').set(con(equipo));
    expect(r.status).toBe(200);
    const d = r.body.data;
    const fila = d.porPersona.find((x: any) => x.clave === String(p.id));
    expect(fila).toMatchObject({ etiqueta: 'Persona Medida', dias: 1, pagado: 2000 });
    expect(fila.rendimiento).toMatchObject({ vistas: 100, clics: 8, ctr: 8, visitas: 6, tasaDeRebote: 33.3, segundosPromedio: 30, contactos: 1, costoPorClic: 250, costoPorContacto: 2000 });
    expect(d.totales.promociones).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(d.porDia) && d.porDia.length).toBeGreaterThan(0);
    expect(d.cobertura.conVisitasMedidas).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(d.lectura)).toBe(true);
    // Nunca lleva datos de contacto de nadie.
    expect(JSON.stringify(d)).not.toMatch(/@|email|phone|dni/i);
  });

  it('el período se acota: lo anterior no entra', async () => {
    const equipo: any = await crearUsuario({ role: 'admin', adminRole: 'owner' });
    const p: any = await crearUsuario({ role: 'doer', name: 'Persona Antigua' });
    await dia(p, { impressions: 55, startDate: new Date(Date.now() - 20 * 86_400_000), endDate: new Date(Date.now() - 19 * 86_400_000) });
    const corto = await request(app).get('/api/admin/advertisements/perfiles/rendimiento?dias=7').set(con(equipo));
    const largo = await request(app).get('/api/admin/advertisements/perfiles/rendimiento?dias=30').set(con(equipo));
    expect(corto.body.data.porPersona.some((x: any) => x.clave === String(p.id))).toBe(false);
    expect(largo.body.data.porPersona.some((x: any) => x.clave === String(p.id))).toBe(true);
  });

  it('quien no es del equipo recibe 403 y sin sesión 401', async () => {
    const comun: any = await crearUsuario({ role: 'doer' });
    expect((await request(app).get('/api/admin/advertisements/perfiles/rendimiento').set(con(comun))).status).toBe(403);
    expect((await request(app).get('/api/admin/advertisements/perfiles/rendimiento')).status).toBe(401);
  });
});
