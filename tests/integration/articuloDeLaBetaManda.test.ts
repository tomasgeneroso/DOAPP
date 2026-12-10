import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';

// Las rutas importan el servidor entero (por los avisos en vivo): acá no hace falta.
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
// `marked` es solo ESM y este proyecto de pruebas (con base) corre en CommonJS: acá importa de dónde sale el texto, no cómo se convierte (eso lo prueba articuloEnMarkdown).
jest.mock('../../server/utils/markdownToHtml.js', () => ({
  __esModule: true,
  markdownToHtml: (texto: string) => `<div>${texto}</div>`,
  contenidoParaMostrar: (texto: string) => texto,
}));

import { BlogPost } from '../../server/models/sql/BlogPost.model.js';
import { BETA_POST_SLUG, betaPost } from '../../shared/content/betaPost.js';
import { crearUsuario } from '../helpers/fixtures.js';

/**
 * La nota «Qué incluye la beta» manda en shared/ (informe de regresión del 2026-12-11): la copia que se sembró en la base queda vieja cada vez que se corrige el texto
 * y habría que volver a correr un script en el servidor. Contra la base real, con una copia vieja guardada.
 */
describe('la nota de la beta se lee de shared/ aunque la base tenga una copia vieja', () => {
  let app: Express;

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/blogs', (await import('../../server/routes/blogs.js')).default);
    await BlogPost.destroy({ where: { slug: BETA_POST_SLUG } });
    const autor: any = await crearUsuario();
    await BlogPost.create({
      title: 'Título viejo de la beta',
      subtitle: 's',
      slug: BETA_POST_SLUG,
      content: 'Texto viejo que ya no es verdad.',
      excerpt: 'e',
      category: 'Tips',
      tags: ['beta'],
      status: 'published',
      createdBy: autor.id,
      author: 'DOAPP',
    } as any);
  });

  afterAll(async () => {
    await BlogPost.destroy({ where: { slug: BETA_POST_SLUG } });
  });

  it('con la copia vieja en la base, sale el texto actual y se conservan las vistas de la fila', async () => {
    const primera = await request(app).get(`/api/blogs/${BETA_POST_SLUG}`);
    expect(primera.status).toBe(200);
    expect(primera.body.post.title).toBe(betaPost.title);
    expect(primera.body.post.content).not.toContain('Texto viejo');
    expect(primera.body.post.content.length).toBeGreaterThan(200);

    const segunda = await request(app).get(`/api/blogs/${BETA_POST_SLUG}`);
    expect(segunda.body.post.views).toBe(primera.body.post.views + 1);
    expect(segunda.body.post.id).toBe(primera.body.post.id);
  });

  it('sin copia en la base también sale el texto actual', async () => {
    await BlogPost.destroy({ where: { slug: BETA_POST_SLUG } });
    const res = await request(app).get(`/api/blogs/${BETA_POST_SLUG}`);
    expect(res.status).toBe(200);
    expect(res.body.post.title).toBe(betaPost.title);
  });
});
