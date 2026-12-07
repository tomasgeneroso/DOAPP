import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * La puntuación al terminar un trabajo, por sus puertas de verdad (`POST /api/reviews/post-work/draft` y `POST /api/reviews/post-work`).
 *
 * El dueño (2026-12-05) pegó de su navegador un 400 en las dos después de confirmar un trabajo. Acá se recorre lo que manda la pantalla (`PostWorkRatingModal`: solo lo que
 * tiene valor, la nota pública de al menos 10 caracteres) y se deja escrito qué dice el servidor en cada caso, incluido el guardado tardío de un borrador cuando la
 * puntuación ya se terminó: eso NO es una falla de la persona y no tiene que verse como un error.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Review } from '../../server/models/sql/Review.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

describe('puntuación post-trabajo: las dos puertas con lo que manda la pantalla', () => {
  let app: Express;
  let cliente: any, trabajador: any, ajeno: any;
  const jobs: string[] = [];
  const contratos: string[] = [];
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  async function contratoTerminado(estado = 'completed') {
    const j: any = await crearTrabajo(cliente.id, { status: 'completed' });
    jobs.push(j.id);
    const c: any = await crearContrato({ jobId: j.id, clientId: cliente.id, doerId: trabajador.id }, { status: estado, clientConfirmed: true, doerConfirmed: true });
    contratos.push(c.id);
    return c;
  }

  // Lo mismo que arma `buildPayload` de la pantalla.
  const cuerpoCompleto = (contractId: string) => ({
    contractId,
    rating: 5,
    recommendsApp: true,
    note: 'Muy buen trabajo, puntual y prolijo.',
    privateNote: 'Gracias por todo.',
    timeliness: 5,
    communication: 4,
    quality: 5,
  });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/reviews', (await import('../../server/routes/reviews.js')).default);
    cliente = await crearUsuario({ role: 'client' });
    trabajador = await crearUsuario({ role: 'client' });
    ajeno = await crearUsuario({ role: 'client' });
  });

  afterAll(async () => {
    try {
      const ids = [cliente, trabajador, ajeno].map((u) => u.id);
      await Review.destroy({ where: { contractId: contratos }, force: true } as any);
      await Notification.destroy({ where: { recipientId: ids } });
      await Contract.destroy({ where: { id: contratos }, force: true } as any);
      await Job.destroy({ where: { id: jobs }, force: true });
      await User.destroy({ where: { id: ids }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  it('un borrador con solo la primera pantalla se guarda (200) y otro con todo también', async () => {
    const c = await contratoTerminado();
    const a = await request(app).post('/api/reviews/post-work/draft').set(con(cliente)).send({ contractId: c.id, rating: 4, timeliness: 4 });
    expect([a.status, a.body.success]).toEqual([200, true]);
    const b = await request(app).post('/api/reviews/post-work/draft').set(con(cliente)).send(cuerpoCompleto(c.id));
    expect([b.status, b.body.success]).toEqual([200, true]);
    expect(await Review.count({ where: { contractId: c.id, reviewerId: cliente.id } })).toBe(1);
  });

  it('terminar la puntuación con lo que manda la pantalla funciona (201) y la vuelve definitiva', async () => {
    const c = await contratoTerminado();
    await request(app).post('/api/reviews/post-work/draft').set(con(cliente)).send({ contractId: c.id, rating: 5 });
    const r = await request(app).post('/api/reviews/post-work').set(con(cliente)).send(cuerpoCompleto(c.id));
    expect([r.status, r.body.success]).toEqual([201, true]);
    const fila: any = await Review.findOne({ where: { contractId: c.id, reviewerId: cliente.id } });
    expect(fila.source).toBe('post_work');
  });

  it('cada parte puntúa a la otra (el trabajador también termina la suya)', async () => {
    const c = await contratoTerminado();
    const r = await request(app).post('/api/reviews/post-work').set(con(trabajador)).send(cuerpoCompleto(c.id));
    expect(r.status).toBe(201);
    const fila: any = await Review.findOne({ where: { contractId: c.id, reviewerId: trabajador.id } });
    expect(String(fila.reviewedId)).toBe(String(cliente.id));
    expect(fila.reviewedRole).toBe('client');
  });

  it('un borrador que llega DESPUÉS de terminar la puntuación no es un error: se contesta bien y no pisa la puntuación', async () => {
    const c = await contratoTerminado();
    expect((await request(app).post('/api/reviews/post-work').set(con(cliente)).send(cuerpoCompleto(c.id))).status).toBe(201);
    const tarde = await request(app).post('/api/reviews/post-work/draft').set(con(cliente)).send({ contractId: c.id, rating: 1, note: 'otra cosa distinta que nadie pidió' });
    expect([tarde.status, tarde.body.success, tarde.body.code]).toEqual([200, true, 'ALREADY_RATED']);
    const fila: any = await Review.findOne({ where: { contractId: c.id, reviewerId: cliente.id } });
    expect([fila.source, fila.rating, fila.comment]).toEqual(['post_work', 5, 'Muy buen trabajo, puntual y prolijo.']);
  });

  it('terminar dos veces la misma puntuación (doble toque, dos pestañas) responde ALREADY_RATED y no crea otra fila', async () => {
    const c = await contratoTerminado();
    const [uno, dos] = [await request(app).post('/api/reviews/post-work').set(con(cliente)).send(cuerpoCompleto(c.id)), await request(app).post('/api/reviews/post-work').set(con(cliente)).send(cuerpoCompleto(c.id))];
    expect(uno.status).toBe(201);
    expect([dos.status, dos.body.code]).toEqual([400, 'ALREADY_RATED']);
    expect(await Review.count({ where: { contractId: c.id, reviewerId: cliente.id } })).toBe(1);
  });

  it('cuando algo no cumple, el servidor DICE qué (antes la validación devolvía solo una lista y la pantalla mostraba «No pudimos guardar»)', async () => {
    const c = await contratoTerminado();
    const corta = await request(app).post('/api/reviews/post-work').set(con(cliente)).send({ ...cuerpoCompleto(c.id), note: 'bien' });
    expect([corta.status, corta.body.code]).toEqual([400, 'PUBLIC_NOTE_REQUIRED']);
    const sinNumero = await request(app).post('/api/reviews/post-work').set(con(cliente)).send({ ...cuerpoCompleto(c.id), rating: 9 });
    expect(sinNumero.status).toBe(400);
    expect(typeof sinNumero.body.message).toBe('string');
    expect(sinNumero.body.message).toMatch(/entre 1 y 5/i);
    const sinContrato = await request(app).post('/api/reviews/post-work/draft').set(con(cliente)).send({ rating: 3 });
    expect(sinContrato.status).toBe(400);
    expect(sinContrato.body.message).toMatch(/contract id|contrato/i);
    const sinBooleano = await request(app).post('/api/reviews/post-work').set(con(cliente)).send({ ...cuerpoCompleto(c.id), recommendsApp: 'quizás' });
    expect(sinBooleano.status).toBe(400);
    expect(sinBooleano.body.message).toBeTruthy();
  });

  it('un contrato que todavía no terminó, y una persona ajena al contrato, no pueden puntuar', async () => {
    const enMarcha = await contratoTerminado('in_progress');
    const a = await request(app).post('/api/reviews/post-work').set(con(cliente)).send(cuerpoCompleto(enMarcha.id));
    expect([a.status, a.body.message]).toEqual([400, 'Solo puedes puntuar contratos completados']);
    const c = await contratoTerminado();
    // Quien no es parte ni siquiera ve el contrato (la base se lo oculta): 404, sin confirmar que existe.
    const b = await request(app).post('/api/reviews/post-work').set(con(ajeno)).send(cuerpoCompleto(c.id));
    expect([403, 404]).toContain(b.status);
    expect(await Review.count({ where: { contractId: c.id, reviewerId: ajeno.id } })).toBe(0);
  });
});
