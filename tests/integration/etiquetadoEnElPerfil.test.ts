import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * «Etiquetado» en el perfil (pedido del dueño, 2026-12-02; el mismo día pidió que sea PÚBLICO): las publicaciones en las que etiquetaron a una persona y los trabajos a los que
 * están unidas. Lo ve cualquiera, con o sin sesión; quien apagó «que me etiqueten» en Configuración no se muestra en ninguna parte.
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
const etiquetas = (de: any) => request(app).get(`/api/posts/etiquetado/${de.id}`);

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/posts', (await import('../../server/routes/posts.js')).default);
});

describe('GET /api/posts/etiquetado/:userId', () => {
  it('trae las publicaciones donde etiquetaron a la persona, con quién las hizo y el trabajo al que están unidas', async () => {
    const autor: any = await crearUsuario({ role: 'client', name: 'Autora De Prueba' });
    const etiquetada: any = await crearUsuario({ role: 'doer' });
    const trabajo: any = await crearTrabajo(autor.id, { status: 'completed', title: 'Cambio de cañería' });
    const contrato: any = await crearContrato({ jobId: trabajo.id, clientId: autor.id, doerId: etiquetada.id }, { status: 'completed' });
    const conTrabajo = await publicar(autor, { title: 'Con trabajo', taggedUsers: [etiquetada.id], linkedContract: contrato.id });
    const sinTrabajo = await publicar(autor, { title: 'Sin trabajo', taggedUsers: [etiquetada.id] });

    const r = await etiquetas(etiquetada);
    expect(r.status).toBe(200);
    const porId = new Map<string, any>(r.body.posts.map((p: any) => [p.id, p]));
    expect([...porId.keys()].sort()).toEqual([conTrabajo.id, sinTrabajo.id].sort());
    expect(porId.get(conTrabajo.id).author.name).toBe('Autora De Prueba');
    expect(porId.get(conTrabajo.id).trabajo).toMatchObject({ id: trabajo.id, title: 'Cambio de cañería' });
    expect(porId.get(sinTrabajo.id).trabajo).toBeNull();
  });

  it('es público: sin sesión, otra persona y la propia ven lo mismo', async () => {
    const autor: any = await crearUsuario({ role: 'client' });
    const etiquetada: any = await crearUsuario({ role: 'doer' });
    const visita: any = await crearUsuario({ role: 'doer' });
    const p = await publicar(autor, { title: 'Para todos', taggedUsers: [etiquetada.id] });
    const sinSesion = await etiquetas(etiquetada);
    const deOtra = await etiquetas(etiquetada).set(con(visita));
    const propia = await etiquetas(etiquetada).set(con(etiquetada));
    for (const r of [sinSesion, deOtra, propia]) expect([r.status, r.body.posts.map((x: any) => x.id)]).toEqual([200, [p.id]]);
  });

  it('no trae lo que no la etiqueta, los borradores, ni las publicaciones donde etiquetaron a otra persona', async () => {
    const autor: any = await crearUsuario({ role: 'client' });
    const yo: any = await crearUsuario({ role: 'doer' });
    const otra: any = await crearUsuario({ role: 'doer' });
    await publicar(autor, { title: 'De otra persona', taggedUsers: [otra.id] });
    await publicar(autor, { title: 'Sin etiquetas' });
    await publicar(autor, { title: 'Borrador', taggedUsers: [yo.id], isPublished: false });
    const mia = await publicar(autor, { title: 'Mía', taggedUsers: [otra.id, yo.id] });

    expect((await etiquetas(yo)).body.posts.map((p: any) => p.id)).toEqual([mia.id]);
  });

  it('quien apagó «que me etiqueten» no se muestra en ninguna parte (ni para sí)', async () => {
    const autor: any = await crearUsuario({ role: 'client' });
    const sinEtiquetas: any = await crearUsuario({ role: 'doer', notificationPreferences: { canBeTagged: false } });
    await publicar(autor, { title: 'Etiquetada antes de apagarlo', taggedUsers: [sinEtiquetas.id] });
    expect((await etiquetas(sinEtiquetas)).body.posts).toEqual([]);
    expect((await etiquetas(sinEtiquetas).set(con(sinEtiquetas))).body.posts).toEqual([]);
  });

  it('un id que no es un id, o una persona que no existe, da una lista vacía (no un error)', async () => {
    expect((await request(app).get('/api/posts/etiquetado/no-es-un-id')).body).toEqual({ success: true, posts: [] });
    expect((await request(app).get('/api/posts/etiquetado/00000000-0000-0000-0000-000000000000')).body).toEqual({ success: true, posts: [] });
  });

  it('no queda la ruta de antes: «Etiquetado» ya no se pide sin decir de quién', async () => {
    // `/etiquetado` solo ya lo atiende la ruta de una publicación (`/:id`), que no es un id y da 404.
    expect((await request(app).get('/api/posts/etiquetado').set(con(await crearUsuario({ role: 'doer' })))).status).toBe(404);
  });

  it('un trabajo que está en la papelera no se muestra como trabajo (la publicación sí)', async () => {
    const autor: any = await crearUsuario({ role: 'client' });
    const yo: any = await crearUsuario({ role: 'doer' });
    const trabajo: any = await crearTrabajo(autor.id, { status: 'completed', title: 'Trabajo eliminado' });
    const contrato: any = await crearContrato({ jobId: trabajo.id, clientId: autor.id, doerId: yo.id }, { status: 'completed' });
    const p = await publicar(autor, { taggedUsers: [yo.id], linkedContract: contrato.id });
    await Job.destroy({ where: { id: trabajo.id } as any });
    expect((await etiquetas(yo)).body.posts.map((x: any) => [x.id, x.trabajo])).toEqual([[p.id, null]]);
  });
});
