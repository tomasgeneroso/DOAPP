import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * «Etiquetado» en el perfil (pedido del dueño, 2026-12-02): ver las publicaciones en las que te etiquetaron y los trabajos a los que están unidas.
 * Solo lo ve la persona etiquetada, en su perfil.
 */
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});

import { Post } from '../../server/models/sql/Post.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

let app: Express;
const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
const publicar = (autor: any, over: Record<string, unknown> = {}) =>
  Post.create({ author: autor.id, title: 'Una publicación', description: 'Así quedó el trabajo.', gallery: [], type: 'post', currency: 'ARS', tags: [], taggedUsers: [], isPublished: true, ...over } as any) as Promise<any>;

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/posts', (await import('../../server/routes/posts.js')).default);
});

describe('GET /api/posts/etiquetado', () => {
  it('trae las publicaciones donde me etiquetaron, con quién las hizo y el trabajo al que están unidas', async () => {
    const autor: any = await crearUsuario({ role: 'client', name: 'Autora De Prueba' });
    const yo: any = await crearUsuario({ role: 'doer' });
    const trabajo: any = await crearTrabajo(autor.id, { status: 'completed', title: 'Cambio de cañería' });
    const contrato: any = await crearContrato({ jobId: trabajo.id, clientId: autor.id, doerId: yo.id }, { status: 'completed' });
    const conTrabajo = await publicar(autor, { title: 'Con trabajo', taggedUsers: [yo.id], linkedContract: contrato.id });
    const sinTrabajo = await publicar(autor, { title: 'Sin trabajo', taggedUsers: [yo.id] });

    const r = await request(app).get('/api/posts/etiquetado').set(con(yo));
    expect(r.status).toBe(200);
    const porId = new Map<string, any>(r.body.posts.map((p: any) => [p.id, p]));
    expect([...porId.keys()].sort()).toEqual([conTrabajo.id, sinTrabajo.id].sort());
    expect(porId.get(conTrabajo.id).author.name).toBe('Autora De Prueba');
    expect(porId.get(conTrabajo.id).trabajo).toMatchObject({ id: trabajo.id, title: 'Cambio de cañería' });
    expect(porId.get(sinTrabajo.id).trabajo).toBeNull();
  });

  it('no trae lo que no me etiqueta, los borradores, ni las publicaciones donde etiquetaron a otra persona', async () => {
    const autor: any = await crearUsuario({ role: 'client' });
    const yo: any = await crearUsuario({ role: 'doer' });
    const otra: any = await crearUsuario({ role: 'doer' });
    await publicar(autor, { title: 'De otra persona', taggedUsers: [otra.id] });
    await publicar(autor, { title: 'Sin etiquetas' });
    await publicar(autor, { title: 'Borrador', taggedUsers: [yo.id], isPublished: false });
    const mia = await publicar(autor, { title: 'Mía', taggedUsers: [otra.id, yo.id] });

    const r = await request(app).get('/api/posts/etiquetado').set(con(yo));
    expect(r.body.posts.map((p: any) => p.id)).toEqual([mia.id]);
  });

  it('cada persona ve solo lo suyo y sin sesión no se consulta', async () => {
    const autor: any = await crearUsuario({ role: 'client' });
    const yo: any = await crearUsuario({ role: 'doer' });
    const otra: any = await crearUsuario({ role: 'doer' });
    await publicar(autor, { title: 'Para mí', taggedUsers: [yo.id] });
    expect((await request(app).get('/api/posts/etiquetado').set(con(otra))).body.posts).toEqual([]);
    expect((await request(app).get('/api/posts/etiquetado')).status).toBe(401);
  });

  it('un trabajo que está en la papelera no se muestra como trabajo (la publicación sí)', async () => {
    const autor: any = await crearUsuario({ role: 'client' });
    const yo: any = await crearUsuario({ role: 'doer' });
    const trabajo: any = await crearTrabajo(autor.id, { status: 'completed', title: 'Trabajo eliminado' });
    const contrato: any = await crearContrato({ jobId: trabajo.id, clientId: autor.id, doerId: yo.id }, { status: 'completed' });
    const p = await publicar(autor, { taggedUsers: [yo.id], linkedContract: contrato.id });
    await Job.destroy({ where: { id: trabajo.id } as any });
    const r = await request(app).get('/api/posts/etiquetado').set(con(yo));
    expect(r.body.posts.map((x: any) => [x.id, x.trabajo])).toEqual([[p.id, null]]);
  });
});
