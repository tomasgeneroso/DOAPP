import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Las rutas que no tenían ninguna pantalla (pedido del dueño: «poner botones faltantes»). Al ponerles botón se comprobaron una por una: los mensajes de contacto y la
 * publicidad le negaban la entrada al dueño, las cinco de promotores daban error, y denunciar una reseña no llegaba a nadie.
 */
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => undefined }) }));
// Cotización fija: el precio de un aviso se convierte a pesos con la cotización real, que sale a internet. Una prueba no depende de la red
// (si no responde, tarda o falla, y la conexión dejaba el proceso abierto al terminar).
jest.mock('../../server/services/currencyExchange.js', () => ({
  __esModule: true,
  describirCotizacion: (q: unknown) => q,
  default: {
    getEURtoARSRate: async () => 1500,
    getUSDtoARSRate: async () => 1400,
    convertEURtoARS: async (n: number) => n * 1500,
    convertUSDtoARS: async (n: number) => n * 1400,
    getQuotedEURRate: async () => ({ rate: 1500 }),
  },
}));

import { conSistema } from '../../server/db/contextoRls.js';
import { User } from '../../server/models/sql/User.model.js';
import { Review } from '../../server/models/sql/Review.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { ContactMessage } from '../../server/models/sql/ContactMessage.model.js';
import { Advertisement } from '../../server/models/sql/Advertisement.model.js';
import { Promoter } from '../../server/models/sql/Promoter.model.js';
import { AuditLog } from '../../server/models/sql/AuditLog.model.js';
import { crearUsuario, crearEscenario } from '../helpers/fixtures.js';

let app: Express;
let dueno: any, soporte: any, marketing: any;
const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

beforeAll(async () => {
  app = express();
  app.use(express.json());
  for (const [ruta, mod] of [
    ['/api/admin/contact', '../../server/routes/admin/contact.js'], ['/api/contact', '../../server/routes/contact.js'], ['/api/admin/advertisements', '../../server/routes/admin/advertisements.js'],
    ['/api/advertisements', '../../server/routes/advertisements.js'], ['/api/admin/marketing', '../../server/routes/admin/marketing.js'], ['/api/reviews', '../../server/routes/reviews.js'],
  ]) app.use(ruta, (await import(mod)).default);
  dueno = await crearUsuario({ role: 'admin', adminRole: 'owner' });
  soporte = await crearUsuario({ role: 'admin', adminRole: 'support' });
  marketing = await crearUsuario({ role: 'admin', adminRole: 'marketing' });
});

describe('mensajes de contacto en el panel', () => {
  const enviar = async () =>
    (await request(app).post('/api/contact').send({ name: 'Persona de Prueba', email: 'contacto-prueba@example.com', subject: 'support', message: 'Necesito ayuda con mi cuenta, por favor' })).body.data.id as string;

  it('el dueño y soporte los ven, los toman, los responden y los cierran; una persona sin rol no entra', async () => {
    const id = await enviar();
    for (const quien of [dueno, soporte]) {
      const lista = await request(app).get('/api/admin/contact?status=pending&limit=100').set(con(quien));
      expect([lista.status, lista.body.data.messages.some((m: any) => m.id === id)]).toEqual([200, true]);
    }
    expect((await request(app).get(`/api/admin/contact/${id}`).set(con(dueno))).status).toBe(200);
    expect((await request(app).put(`/api/admin/contact/${id}/assign`).set(con(soporte))).body.data.status).toBe('in_progress');
    const r = await request(app).post(`/api/admin/contact/${id}/respond`).set(con(soporte)).send({ response: 'Hola, ya lo estamos viendo.' });
    expect([r.status, r.body.correoEnviado, r.body.data.status]).toEqual([200, true, 'resolved']);
    expect((await request(app).put(`/api/admin/contact/${id}/status`).set(con(dueno)).send({ status: 'closed' })).body.data.status).toBe('closed');
    expect((await request(app).get('/api/admin/contact/stats/overview').set(con(dueno))).status).toBe(200);
    const ajena: any = await crearUsuario();
    expect((await request(app).get('/api/admin/contact').set(con(ajena))).status).toBe(403);
    // Un orden inventado no rompe la lista.
    expect((await request(app).get('/api/admin/contact?sortBy=cualquier_cosa').set(con(dueno))).status).toBe(200);
  });

  it('eliminar uno deja anotado qué era, sin los datos de quien escribió', async () => {
    const id = await enviar();
    expect((await request(app).delete(`/api/admin/contact/${id}`).set(con(dueno))).status).toBe(200);
    expect(await ContactMessage.findByPk(id)).toBeNull();
    let anotado: any = null;
    for (let i = 0; i < 20 && !anotado; i++) {
      anotado = await conSistema(() => AuditLog.findOne({ where: { action: 'contact.delete', targetId: id } as any }));
      if (!anotado) await new Promise((r) => setTimeout(r, 100));
    }
    expect(anotado.metadata).toMatchObject({ tema: 'support', estado: 'pending' });
    expect(JSON.stringify(anotado.metadata) + anotado.description).not.toMatch(/contacto-prueba@|Persona de Prueba/);
  });
});

describe('publicidad y promotores', () => {
  const crearAviso = async (persona: any) => {
    const r = await request(app).post('/api/advertisements').set(con(persona)).send({ title: 'Ferretería del barrio', description: 'Todo para tu obra, envíos en el día', imageUrl: 'https://example.com/a.png', targetUrl: 'https://example.com', adType: 'model3', startDate: new Date(Date.now() + 86_400_000).toISOString(), endDate: new Date(Date.now() + 8 * 86_400_000).toISOString() });
    return String(r.body.data?.id || r.body.data?.advertisement?.id);
  };

  // Regla del 2026-11-29: primero se aprueba y después se paga (antes pedía el pago para aprobar, y no había cómo pagar). El circuito entero: circuitoDePublicidad.test.ts.
  it('el dueño y marketing ven los avisos; aprobado queda esperando el pago; se pueden priorizar, rechazar y eliminar (pagado no se borra)', async () => {
    const id = await crearAviso(await crearUsuario());
    for (const quien of [dueno, marketing]) expect((await request(app).get('/api/admin/advertisements?limit=100').set(con(quien))).status).toBe(200);
    expect((await request(app).get('/api/admin/advertisements').set(con(soporte))).status).toBe(403);
    const aprobado = await request(app).post(`/api/admin/advertisements/${id}/approve`).set(con(dueno));
    expect([aprobado.status, aprobado.body.data?.estado]).toEqual([200, 'esperando_pago']);
    expect((await request(app).put(`/api/admin/advertisements/${id}/priority`).set(con(dueno)).send({ priority: 3 })).status).toBe(200);
    expect((await request(app).post(`/api/admin/advertisements/${id}/reject`).set(con(dueno)).send({ reason: 'La imagen no corresponde' })).body.data.status).toBe('rejected');
    // Una carga vieja que ya figuraba pagada y sin aprobar: al aprobarla se publica.
    await Advertisement.update({ paymentStatus: 'paid', status: 'pending', isApproved: false } as any, { where: { id } as any });
    const conPago = await request(app).post(`/api/admin/advertisements/${id}/approve`).set(con(marketing));
    expect([conPago.status, ((await Advertisement.findByPk(id)) as any).status]).toEqual([200, 'active']);
    expect((await request(app).get(`/api/admin/advertisements/${id}/full`).set(con(dueno))).status).toBe(200);
    expect((await request(app).delete(`/api/admin/advertisements/${id}`).set(con(dueno))).status).toBe(409);
    await Advertisement.update({ paymentStatus: 'pending', status: 'rejected', isApproved: false } as any, { where: { id } as any });
    expect((await request(app).delete(`/api/admin/advertisements/${id}`).set(con(dueno))).status).toBe(200);
  });

  it('un promotor se da de alta, se edita, suma pagos (lo cambiado queda guardado) y se elimina', async () => {
    const persona: any = await crearUsuario();
    const aviso = await crearAviso(persona);
    const alta = await request(app).post('/api/admin/marketing/promoters').set(con(dueno)).send({ userId: persona.id, advertisementId: aviso, companyName: 'Ferretería', contactName: 'Ana', contactEmail: 'ana@example.com', startDate: new Date().toISOString(), endDate: new Date(Date.now() + 86_400_000).toISOString(), adType: 'banner', paymentPlan: 'monthly', basePrice: 1000 });
    expect([alta.status, alta.body.companyName]).toEqual([201, 'Ferretería']);
    const id = alta.body.id;
    const lista = await request(app).get('/api/admin/marketing/promoters?limit=100').set(con(dueno));
    expect([lista.status, lista.body.promoters.some((p: any) => p.id === id)]).toEqual([200, true]);
    expect((await request(app).put(`/api/admin/marketing/promoters/${id}`).set(con(dueno)).send({ status: 'active', basePrice: 2000 })).status).toBe(200);
    expect((await request(app).post(`/api/admin/marketing/promoters/${id}/payment`).set(con(dueno)).send({ amount: 500 })).status).toBe(200);
    expect((await request(app).post(`/api/admin/marketing/promoters/${id}/payment`).set(con(dueno)).send({ amount: '250' })).status).toBe(200);
    for (const malo of [0, -10, 'mucho', undefined]) {
      expect((await request(app).post(`/api/admin/marketing/promoters/${id}/payment`).set(con(dueno)).send({ amount: malo })).status).toBe(400);
    }
    const guardado: any = await Promoter.findByPk(id);
    expect([guardado.status, guardado.pricing.basePrice, guardado.pricing.totalPaid]).toEqual(['active', 2000, 750]);
    expect((await request(app).post('/api/admin/marketing/promoters').set(con(dueno)).send({ userId: persona.id, advertisementId: aviso })).status).toBe(400);
    expect((await request(app).delete(`/api/admin/marketing/promoters/${id}`).set(con(dueno))).status).toBe(200);
    expect(await Promoter.findByPk(id)).toBeNull();
  });
});

describe('reseñas: responder, denunciar y moderar', () => {
  const conResena = async (rating = 5) => {
    const e: any = await crearEscenario({ trabajo: { status: 'completed' }, contrato: { status: 'completed' } });
    const resena: any = await conSistema(() => Review.create({ contractId: e.contrato.id, reviewerId: e.cliente.id, reviewedId: e.trabajador.id, rating, comment: 'Comentario de prueba suficientemente largo', reviewedRole: 'doer', isVisible: true } as any));
    await conSistema(() => User.update({ rating, reviewsCount: 1, doerRating: rating, doerReviewsCount: 1 } as any, { where: { id: e.trabajador.id } }));
    return { e, resena };
  };
  const publicas = async (usuarioId: string) => (await request(app).get(`/api/reviews/user/${usuarioId}`)).body;
  const moderar = (quien: any, id: string, accion: string, motivo?: string) => request(app).post(`/api/reviews/${id}/moderar`).set(con(quien)).send({ accion, motivo });

  it('solo responde la persona reseñada; quien escribió la reseña se entera', async () => {
    const { e, resena } = await conResena();
    expect((await request(app).post(`/api/reviews/${resena.id}/respond`).set(con(e.cliente)).send({ response: 'No me toca' })).status).toBe(403);
    expect((await request(app).post(`/api/reviews/${resena.id}/respond`).set(con(e.trabajador)).send({ response: '   ' })).status).toBe(400);
    expect((await request(app).post(`/api/reviews/${resena.id}/respond`).set(con(e.trabajador)).send({ response: 'Gracias, un gusto.' })).status).toBe(200);
    expect((await publicas(e.trabajador.id)).data[0].response).toBe('Gracias, un gusto.');
    expect(await conSistema(() => Notification.count({ where: { recipientId: e.cliente.id, title: 'Respondieron tu reseña' } as any }))).toBe(1);
  });

  it('una denuncia llega al equipo, no se pisa, y el motivo NO sale en la lista pública', async () => {
    const { e, resena } = await conResena();
    expect((await request(app).post(`/api/reviews/${resena.id}/flag`).set(con(e.cliente)).send({ reason: 'La escribí yo, no corresponde' })).status).toBe(400);
    expect((await request(app).post(`/api/reviews/${resena.id}/flag`).set(con(e.trabajador)).send({ reason: 'corto' })).status).toBe(400);
    expect((await request(app).post(`/api/reviews/${resena.id}/flag`).set(con(e.trabajador)).send({ reason: 'Habla de otro trabajo que no hice' })).status).toBe(200);
    const otra = await request(app).post(`/api/reviews/${resena.id}/flag`).set(con(await crearUsuario())).send({ reason: 'Otro motivo distinto del primero' });
    expect(otra.body.message).toBe('Esta reseña ya está en revisión.');
    expect(await conSistema(() => Notification.count({ where: { recipientId: soporte.id, title: 'Reseña denunciada', relatedId: resena.id } as any }))).toBe(1);

    const publica = JSON.stringify(await publicas(e.trabajador.id));
    expect(publica).toContain('Comentario de prueba');
    expect(publica).not.toMatch(/flagReason|isFlagged|moderatedBy|Habla de otro trabajo/);

    const cola = await request(app).get('/api/reviews/moderacion').set(con(soporte));
    const enCola = cola.body.data.find((r: any) => r.id === resena.id);
    expect([cola.status, enCola.flagReason, enCola.reviewed.name]).toEqual([200, 'Habla de otro trabajo que no hice', expect.any(String)]);
    expect((await request(app).get('/api/reviews/moderacion').set(con(e.trabajador))).status).toBe(403);
    expect((await moderar(e.trabajador, resena.id, 'ocultar', 'Quiero ocultarla yo mismo')).status).toBe(403);
  });

  it('ocultar pide motivo, la saca del perfil y de la puntuación; restaurar la devuelve; dos veces no se resuelve', async () => {
    const { e, resena } = await conResena(2);
    expect((await moderar(dueno, resena.id, 'ocultar', 'poco')).status).toBe(400);
    expect((await moderar(dueno, resena.id, 'ocultar', 'No corresponde a este trabajo')).status).toBe(200);
    expect((await publicas(e.trabajador.id)).data).toEqual([]);
    let u: any = await conSistema(() => User.findByPk(e.trabajador.id));
    expect([Number(u.rating), u.reviewsCount, Number(u.doerRating)]).toEqual([0, 0, 0]);
    expect((await moderar(soporte, resena.id, 'ocultar', 'No corresponde a este trabajo')).status).toBe(409);
    for (const parte of [e.cliente, e.trabajador]) {
      expect(await conSistema(() => Notification.count({ where: { recipientId: parte.id, title: 'Se ocultó una reseña' } as any }))).toBe(1);
    }
    const delContrato = await request(app).get(`/api/reviews/contract/${e.contrato.id}`).set(con(e.trabajador));
    expect(delContrato.body.data).toEqual([]);

    expect((await moderar(dueno, resena.id, 'restaurar')).status).toBe(200);
    expect((await publicas(e.trabajador.id)).data).toHaveLength(1);
    u = await conSistema(() => User.findByPk(e.trabajador.id));
    expect([Number(u.rating), u.reviewsCount]).toEqual([2, 1]);
  });

  it('«dejarla publicada» la saca de la cola sin tocarla, y quien es parte de la reseña no la puede moderar', async () => {
    const { e, resena } = await conResena();
    await request(app).post(`/api/reviews/${resena.id}/flag`).set(con(e.trabajador)).send({ reason: 'No me gusta lo que dice acá' });
    await conSistema(() => User.update({ adminRole: 'support' } as any, { where: { id: e.trabajador.id } }));
    expect((await moderar(e.trabajador, resena.id, 'dejar')).status).toBe(403);
    expect((await moderar(soporte, resena.id, 'dejar')).status).toBe(200);
    const r: any = await conSistema(() => Review.findByPk(resena.id));
    expect([r.isVisible, r.isFlagged]).toEqual([true, false]);
    expect((await request(app).get('/api/reviews/moderacion').set(con(dueno))).body.data.some((x: any) => x.id === resena.id)).toBe(false);
  });
});
