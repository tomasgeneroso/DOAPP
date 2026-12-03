import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';

/**
 * La publicación de un trabajo compartido (pedido del dueño, 2026-12-02): desde ella se puede abrir el trabajo realizado, y las fotos del PEDIDO (lo que había que arreglar,
 * las puso quien publicó el trabajo) se ven aparte de las del TRABAJO TERMINADO (las que sumó quien compartió). Las del pedido salen siempre (decisión del dueño, 2026-12-03).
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
const FOTO = '/uploads/job-images/pedido-1.jpg';
const OTRA = '/uploads/job-images/pedido-2.jpg';
const publicar = (autor: any, over: Record<string, unknown> = {}) =>
  Post.create({ author: autor.id, title: 'Así quedó', description: 'Terminado.', gallery: [{ url: '/uploads/post-media/final.jpg', type: 'image' }], type: 'post', currency: 'ARS', tags: [], taggedUsers: [], isPublished: true, ...over } as any) as Promise<any>;

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/posts', (await import('../../server/routes/posts.js')).default);
});

/** Un trabajo terminado con fotos del pedido, su contrato y la publicación de quien trabajó. */
const escenario = async (contrato: Partial<any> = {}, trabajo: Partial<any> = {}) => {
  const cliente: any = await crearUsuario({ role: 'client' });
  const trabajador: any = await crearUsuario({ role: 'doer' });
  const job: any = await crearTrabajo(cliente.id, {
    status: 'completed',
    title: 'Pintar el living',
    images: [FOTO, OTRA, 'https://sitio-de-afuera.example/foto.jpg'],
    imageCaptions: { [FOTO]: 'Así estaba la pared' },
    ...trabajo,
  });
  const c: any = await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, { status: 'completed', ...contrato });
  const post = await publicar(trabajador, { linkedContract: c.id });
  return { cliente, trabajador, job, contrato: c, post };
};
const detalle = async (id: string) => (await request(app).get(`/api/posts/${id}`)).body.post;

describe('el trabajo dentro de la publicación', () => {
  it('trae el trabajo (para abrirlo) y las fotos del pedido, aparte de las del trabajo terminado', async () => {
    const { post, job } = await escenario();
    const p = await detalle(post.id);
    expect(p.trabajoRealizado).toMatchObject({ id: job.id, title: 'Pintar el living', status: 'completed', rolDelAutor: 'trabajador' });
    // Las fotos del pedido: solo las de la plataforma, con su pie.
    expect(p.trabajoRealizado.fotosDelPedido).toEqual([{ url: FOTO, caption: 'Así estaba la pared' }, { url: OTRA }]);
    // Las del trabajo terminado siguen siendo la galería de la publicación, sin mezclarse.
    expect(p.gallery.map((g: any) => g.url)).toEqual(['/uploads/post-media/final.jpg']);
  });

  it('el listado (muro y perfil) trae lo mismo que el detalle', async () => {
    const { trabajador, post } = await escenario();
    const r = await request(app).get(`/api/posts?userId=${trabajador.id}`);
    const del = r.body.posts.find((x: any) => x.id === post.id);
    expect(del.trabajoRealizado.title).toBe('Pintar el living');
    expect(del.trabajoRealizado.fotosDelPedido).toHaveLength(2);
  });

  it('las fotos del pedido SIEMPRE salen: aceptar el contrato es aceptar que se publiquen (también en un contrato anterior a la cláusula 6.8)', async () => {
    const { post, job } = await escenario({ photoConsentAt: null });
    const p = await detalle(post.id);
    expect(p.trabajoRealizado).toMatchObject({ id: job.id });
    expect(p.trabajoRealizado.fotosDelPedido.map((f: any) => f.url)).toEqual([FOTO, OTRA]);
  });

  it('quien contrató y comparte el trabajo figura como «cliente» (la etiqueta no dice «trabajo realizado»)', async () => {
    const cliente: any = await crearUsuario({ role: 'client' });
    const trabajador: any = await crearUsuario({ role: 'doer' });
    const job: any = await crearTrabajo(cliente.id, { status: 'completed' });
    const c: any = await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, { status: 'completed' });
    const post = await publicar(cliente, { linkedContract: c.id });
    expect((await detalle(post.id)).trabajoRealizado.rolDelAutor).toBe('cliente');
  });

  it('un trabajo en la papelera ya no se enlaza (la publicación sigue)', async () => {
    const { post, job } = await escenario();
    await Job.destroy({ where: { id: job.id } as any });
    const p = await detalle(post.id);
    expect([p.id, p.trabajoRealizado]).toEqual([post.id, null]);
  });

  it('una publicación común no trae trabajo', async () => {
    const autor: any = await crearUsuario({ role: 'doer' });
    const post = await publicar(autor);
    expect((await detalle(post.id)).trabajoRealizado).toBeNull();
  });

  it('el detalle de la publicación no filtra datos del contrato (solo lo que ya es público del trabajo)', async () => {
    const { post } = await escenario();
    const p = await detalle(post.id);
    expect(Object.keys(p.trabajoRealizado).sort()).toEqual(['fotosDelPedido', 'id', 'rolDelAutor', 'status', 'title']);
  });
});
