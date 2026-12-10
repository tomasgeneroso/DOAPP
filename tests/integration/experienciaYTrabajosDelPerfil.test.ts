import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';

/**
 * Pedidos del dueño del 2026-12-08, contra la base real:
 *  1. Experiencia y currículum en el perfil, opcionales y encendidos desde el engranaje (shared/perfil/experiencia.ts, services/curriculum.ts; Privacidad 1.7).
 *  2. «En publicaciones muestra el trabajo realizado cuando esto debe estar en etiquetados y en trabajos > trabajado»: la publicación de un trabajo no va en
 *     «Publicaciones» (`sinTrabajos=1`) y sí en «Trabajados» de quien trabajó, también cuando la publicó quien contrató etiquetándolo.
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Post } from '../../server/models/sql/Post.model.js';
import { protegerArchivosPrivados } from '../../server/middleware/archivosPrivados.js';
import { CARPETA_DEL_CURRICULUM } from '../../server/services/curriculum.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';

const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const PDF_2 = Buffer.from('%PDF-1.7\n% otra versión del currículum\n%%EOF\n');
const PUESTO = { id: 'p1', puesto: 'Desarrolladora backend', lugar: 'Estudio Norte', desde: '2021-03', hasta: null, actual: true, descripcion: 'Node y PostgreSQL' };

let app: Express;
const creados: string[] = [];

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/users', (await import('../../server/routes/users.js')).default);
  app.use('/api/posts', (await import('../../server/routes/posts.js')).default);
  app.use('/uploads', protegerArchivosPrivados, express.static(path.join(process.cwd(), 'uploads')));
});

afterAll(async () => {
  // Los PDF de prueba no quedan en la carpeta del servidor.
  const filas: any[] = await User.findAll({ where: { id: creados } as any, attributes: ['id', 'cvFile'] });
  for (const f of filas) if (f.cvFile) fs.rmSync(path.join(CARPETA_DEL_CURRICULUM, f.cvFile), { force: true });
});

const persona = async (over: Record<string, unknown> = {}) => {
  const u = await crearUsuario({ role: 'both', name: 'Ana Pérez', ...over });
  creados.push(u.id);
  return u;
};
const perfilPublico = async (u: any) => (await request(app).get(`/api/users/${u.id}`)).body.user;
const subir = (u: any, contenido: Buffer, nombre = 'cv.pdf', tipo = 'application/pdf') =>
  request(app).post('/api/users/me/curriculum').set(como(u)).attach('curriculum', contenido, { filename: nombre, contentType: tipo });
const archivoDe = async (u: any): Promise<string | null> => ((await User.findByPk(u.id, { attributes: ['cvFile'] })) as any)?.cvFile ?? null;

describe('experiencia del perfil', () => {
  it('nace apagada y vacía; el perfil público no manda nada', async () => {
    const ana = await persona();
    const r = await request(app).get('/api/users/me/experiencia').set(como(ana));
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual({ mostrar: false, experiencia: [], curriculum: null });
    const publico = await perfilPublico(ana);
    expect(publico).not.toHaveProperty('experiencia');
    expect(publico).not.toHaveProperty('tieneCurriculum');
  });

  it('una lista con un puesto mal cargado no se guarda a medias: dice qué corregir', async () => {
    const ana = await persona();
    const r = await request(app)
      .put('/api/users/me/experiencia')
      .set(como(ana))
      .send({ experiencia: [PUESTO, { puesto: 'Analista', desde: '2022-05', hasta: '2021-01' }] });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('EXPERIENCIA_INVALIDA');
    expect(r.body.message).toMatch(/anterior a la de inicio/);
    expect(((await User.findByPk(ana.id)) as any).profileExperience).toEqual([]);
    expect((await request(app).put('/api/users/me/experiencia').set(como(ana)).send({})).body.code).toBe('SIN_CAMBIOS');
    expect((await request(app).put('/api/users/me/experiencia').set(como(ana)).send({ experiencia: 'texto' })).status).toBe(400);
  });

  it('guardada y oculta no sale; encendida sale saneada en las tres rutas del perfil público (la app lee /:id/profile)', async () => {
    const ana = await persona();
    const guardar = await request(app).put('/api/users/me/experiencia').set(como(ana)).send({ experiencia: [{ ...PUESTO, puesto: '<b>Desarrolladora</b> backend' }] });
    expect(guardar.status).toBe(200);
    expect(guardar.body.data.experiencia[0].puesto).toBe('Desarrolladora backend');
    expect(await perfilPublico(ana)).not.toHaveProperty('experiencia');
    expect((await request(app).get(`/api/users/${ana.id}/profile`)).body.data).not.toHaveProperty('experiencia');

    await request(app).put('/api/users/me/experiencia').set(como(ana)).send({ mostrar: true });
    const porId = await perfilPublico(ana);
    const porUsuario = (await request(app).get(`/api/users/u/${ana.username}`)).body.user;
    const porPerfil = (await request(app).get(`/api/users/${ana.id}/profile`)).body.data;
    for (const p of [porId, porUsuario, porPerfil]) {
      expect(p.experiencia).toEqual([expect.objectContaining({ puesto: 'Desarrolladora backend', actual: true })]);
      expect(p.tieneCurriculum).toBe(false);
    }
  });

  it('sin sesión no se edita', async () => {
    expect((await request(app).get('/api/users/me/experiencia')).status).toBe(401);
    expect((await request(app).put('/api/users/me/experiencia').send({ mostrar: true })).status).toBe(401);
  });
});

describe('currículum', () => {
  it('solo acepta un PDF de verdad (lo mira por el contenido, no por el nombre)', async () => {
    const ana = await persona();
    const disfrazado = await subir(ana, Buffer.from('<script>alert(1)</script>'), 'cv.pdf', 'application/pdf');
    expect([disfrazado.status, disfrazado.body.code]).toEqual([400, 'CURRICULUM_INVALIDO']);
    const imagen = await subir(ana, Buffer.from('GIF89a'), 'foto.gif', 'image/gif');
    expect([imagen.status, imagen.body.code]).toEqual([400, 'CURRICULUM_INVALIDO']);
    expect(await archivoDe(ana)).toBeNull();
  });

  it('se guarda con un nombre propio en la carpeta privada y reemplazarlo borra el anterior', async () => {
    const ana = await persona();
    const r = await subir(ana, PDF, '../../etc/passwd.pdf');
    expect(r.status).toBe(200);
    const primero = await archivoDe(ana);
    expect(primero).toMatch(/^cv-[0-9a-f]{32}\.pdf$/);
    expect(fs.existsSync(path.join(CARPETA_DEL_CURRICULUM, primero!))).toBe(true);

    expect((await subir(ana, PDF_2)).status).toBe(200);
    const segundo = await archivoDe(ana);
    expect(segundo).not.toBe(primero);
    expect(fs.existsSync(path.join(CARPETA_DEL_CURRICULUM, primero!))).toBe(false);
    expect(fs.existsSync(path.join(CARPETA_DEL_CURRICULUM, segundo!))).toBe(true);
  });

  it('se descarga con sesión y solo si la persona lo muestra (ella siempre); sale como descarga, sin abrirse en DOAPP', async () => {
    const ana = await persona();
    const otra = await persona({ name: 'Otra Persona' });
    await subir(ana, PDF);

    expect((await request(app).get(`/api/users/${ana.id}/curriculum`)).status).toBe(401);
    expect((await request(app).get(`/api/users/${ana.id}/curriculum`).set(como(otra))).body.code).toBe('SIN_CURRICULUM');
    const propia = await request(app).get(`/api/users/${ana.id}/curriculum`).set(como(ana)).buffer(true);
    expect(propia.status).toBe(200);

    await request(app).put('/api/users/me/experiencia').set(como(ana)).send({ mostrar: true });
    expect((await perfilPublico(ana)).tieneCurriculum).toBe(true);
    const r = await request(app)
      .get(`/api/users/${ana.id}/curriculum`)
      .set(como(otra))
      .buffer(true)
      .parse((res, fin) => {
        const partes: Buffer[] = [];
        res.on('data', (c: Buffer) => partes.push(c));
        res.on('end', () => fin(null, Buffer.concat(partes)));
      });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/application\/pdf/);
    expect(r.headers['content-disposition']).toBe('attachment; filename="curriculum-ana-perez.pdf"');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['content-security-policy']).toBe('sandbox');
    expect(r.headers['cache-control']).toMatch(/no-store/);
    expect((r.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    // Un id que no es un id no rompe nada.
    expect((await request(app).get('/api/users/no-es-un-id/curriculum').set(como(otra))).status).toBe(404);
  });

  it('por la ruta de archivos nadie que no sea del equipo lo baja (ni la dueña): la única puerta es /curriculum', async () => {
    const ana = await persona();
    await subir(ana, PDF);
    await request(app).put('/api/users/me/experiencia').set(como(ana)).send({ mostrar: true });
    const archivo = await archivoDe(ana);
    for (const quien of [undefined, ana, await persona()]) {
      const pedido = request(app).get(`/uploads/cv/${archivo}`);
      const r = quien ? await pedido.set(como(quien)) : await pedido;
      expect(r.status).not.toBe(200);
    }
  });

  it('la app pide un enlace firmado: mismas reglas que la descarga, vale para ESE archivo y se abre sin sesión', async () => {
    const ana = await persona();
    const otra = await persona({ name: 'Otra Persona' });
    await subir(ana, PDF);
    const enlace = (id: string, quien?: any) => {
      const pedido = request(app).get(`/api/users/${id}/curriculum/enlace`);
      return quien ? pedido.set(como(quien)) : pedido;
    };

    // Sin sesión, 401; con la sección apagada, solo ella; un id que no es un id, 404.
    expect((await enlace(ana.id)).status).toBe(401);
    expect((await enlace(ana.id, otra)).body.code).toBe('SIN_CURRICULUM');
    expect((await enlace('no-es-un-id', otra)).status).toBe(404);
    expect((await enlace(ana.id, ana)).status).toBe(200);

    await request(app).put('/api/users/me/experiencia').set(como(ana)).send({ mostrar: true });
    const r = await enlace(ana.id, otra);
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toMatch(/no-store/);
    expect(r.body.venceEnSegundos).toBe(600);

    // El enlace es de ESE archivo: la dirección firmada lo abre sin sesión; cambiando el archivo, la firma o el vencimiento, no.
    const url = new URL(r.body.url, 'http://doapp.test');
    const ruta = url.searchParams.get('ruta')!;
    const firma = url.searchParams.get('firma')!;
    const vence = url.searchParams.get('vence')!;
    expect(ruta).toBe(`cv/${await archivoDe(ana)}`);
    const abrir = (rutaDelPedido: string, f = firma, v = vence) => request(app).get(`/uploads/${rutaDelPedido}?firma=${f}&vence=${v}`).buffer(true);
    expect((await abrir(ruta)).status).toBe(200);
    expect((await abrir('cv/otro-archivo.pdf')).status).not.toBe(200);
    expect((await abrir(ruta, '0'.repeat(40))).status).not.toBe(200);
    expect((await abrir(ruta, firma, String(Math.floor(Date.now() / 1000) - 5))).status).not.toBe(200);

    // Sin currículum, o con la sección apagada otra vez, no hay enlace nuevo.
    await request(app).put('/api/users/me/experiencia').set(como(ana)).send({ mostrar: false });
    expect((await enlace(ana.id, otra)).body.code).toBe('SIN_CURRICULUM');
    await request(app).delete('/api/users/me/curriculum').set(como(ana));
    expect((await enlace(ana.id, ana)).status).toBe(404);
  });

  it('quitarlo lo borra del disco y deja de figurar', async () => {
    const ana = await persona();
    await subir(ana, PDF);
    await request(app).put('/api/users/me/experiencia').set(como(ana)).send({ mostrar: true });
    const archivo = await archivoDe(ana);
    expect((await request(app).delete('/api/users/me/curriculum').set(como(ana))).status).toBe(200);
    expect(await archivoDe(ana)).toBeNull();
    expect(fs.existsSync(path.join(CARPETA_DEL_CURRICULUM, archivo!))).toBe(false);
    expect((await perfilPublico(ana)).tieneCurriculum).toBe(false);
    expect((await request(app).get(`/api/users/${ana.id}/curriculum`).set(como(ana))).status).toBe(404);
  });
});

describe('el trabajo compartido va en «Trabajados» de quien trabajó; quien contrató lo sigue viendo en «Publicaciones»', () => {
  const armar = async (overDoer: Record<string, unknown> = {}) => {
    const cliente: any = await crearUsuario({ role: 'client' });
    const doer: any = await crearUsuario({ role: 'doer', ...overDoer });
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'completed', title: 'Instalar el aire' });
    const contrato: any = await crearContrato({ jobId: trabajo.id, clientId: cliente.id, doerId: doer.id }, { status: 'completed' });
    return { cliente, doer, trabajo, contrato };
  };
  const publicar = (autor: any, over: Record<string, unknown> = {}) =>
    Post.create({ author: autor.id, title: 'Así quedó', description: 'Trabajo terminado', gallery: [], type: 'post', currency: 'ARS', tags: [], taggedUsers: [], isPublished: true, ...over } as any) as Promise<any>;
  const trabajados = async (u: any) => (await request(app).get(`/api/users/${u.id}/completed-jobs?publicados=1&limit=20`)).body.contracts as any[];

  it('si lo publicó quien contrató etiquetando a quien trabajó, aparece en «Trabajados» de quien trabajó, con esa publicación', async () => {
    const { cliente, doer, trabajo, contrato } = await armar();
    expect(await trabajados(doer)).toEqual([]);
    const post = await publicar(cliente, { linkedContract: contrato.id, taggedUsers: [doer.id] });
    const lista = await trabajados(doer);
    expect(lista.map((c) => [c.job?.id, c.publicacionId])).toEqual([[trabajo.id, post.id]]);
  });

  it('si quien trabajó también lo publicó, gana su propia publicación', async () => {
    const { cliente, doer, contrato } = await armar();
    await publicar(cliente, { linkedContract: contrato.id, taggedUsers: [doer.id] });
    const propia = await publicar(doer, { linkedContract: contrato.id });
    expect((await trabajados(doer)).map((c) => c.publicacionId)).toEqual([propia.id]);
  });

  it('quien apagó «que me etiqueten» no lo ve por una publicación ajena', async () => {
    const { cliente, doer, contrato } = await armar({ notificationPreferences: { canBeTagged: false } });
    await publicar(cliente, { linkedContract: contrato.id, taggedUsers: [doer.id] });
    expect(await trabajados(doer)).toEqual([]);
  });

  it('una etiqueta en el trabajo de otra persona no lo vuelve un trabajo propio', async () => {
    const { cliente, contrato } = await armar();
    const ajena: any = await crearUsuario({ role: 'doer' });
    await publicar(cliente, { linkedContract: contrato.id, taggedUsers: [ajena.id] });
    expect(await trabajados(ajena)).toEqual([]);
  });

  it('«Publicaciones» (sinTrabajos=1) saca la publicación de quien TRABAJÓ (va en «Trabajados») pero deja la de quien CONTRATÓ (2026-12-10); sin el filtro (el muro) salen las dos', async () => {
    const { cliente, doer, contrato } = await armar();
    const delCliente = await publicar(cliente, { title: 'Lo que contraté', linkedContract: contrato.id, taggedUsers: [doer.id] });
    const delTrabajador = await publicar(doer, { title: 'Lo que hice', linkedContract: contrato.id });
    const comunDelCliente = await publicar(cliente, { title: 'Una común' });
    const comunDelTrabajador = await publicar(doer, { title: 'Otra común' });
    const ids = async (autor: any, consulta: string) => ((await request(app).get(`/api/posts?userId=${autor.id}&type=post${consulta}`)).body.posts as any[]).map((p) => p.id).sort();
    // Quien contrató: su publicación del trabajo SE QUEDA en «Publicaciones» (no es un trabajo suyo en «Trabajados»).
    expect(await ids(cliente, '&sinTrabajos=1')).toEqual([delCliente.id, comunDelCliente.id].sort());
    // Quien trabajó: la del trabajo se ve en «Trabajados», no en «Publicaciones».
    expect(await ids(doer, '&sinTrabajos=1')).toEqual([comunDelTrabajador.id]);
    // El muro (sin el filtro) las sigue mostrando todas.
    expect(await ids(cliente, '')).toEqual([delCliente.id, comunDelCliente.id].sort());
    expect(await ids(doer, '')).toEqual([delTrabajador.id, comunDelTrabajador.id].sort());
  });
});
