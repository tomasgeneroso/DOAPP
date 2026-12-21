import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import os from 'os';
import path from 'path';

/**
 * QA de staging (2026-12-21, caso 31): después de ver un comprobante y cerrar sesión, abrir el mismo enlace en otra pestaña del mismo
 * navegador mostraba la imagen; recién al recargar decía «Iniciá sesión para ver este archivo». No era el servidor entregándolo sin
 * sesión: `/api/archivo` mandaba TODOS los archivos con `Cache-Control: private, max-age=86400`, y el navegador guardaba el comprobante
 * un día. En una computadora compartida, quien se sienta después lo ve.
 *
 * Los archivos de las carpetas privadas (DNI, comprobantes, facturas…) van con `no-store`, también la respuesta que los niega; las
 * imágenes públicas (avatares, fotos de trabajos) se siguen guardando, que es lo que las hace rápidas.
 */

import { User } from '../../server/models/sql/User.model.js';
import { protegerArchivosPrivados } from '../../server/middleware/archivosPrivados.js';
import { archivoPorConsulta } from '../../server/middleware/archivoPorConsulta.js';
import { crearUsuario } from '../helpers/fixtures.js';

describe('archivos privados: el navegador no los guarda (QA caso 31)', () => {
  let app: Express;
  let raiz: string;
  let dueno: any;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  beforeAll(async () => {
    raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'doapp-sin-cache-'));
    for (const a of ['dni/frente-sin-cache.jpg', 'avatars/publica.png']) {
      fs.mkdirSync(path.join(raiz, path.dirname(a)), { recursive: true });
      fs.writeFileSync(path.join(raiz, a), 'contenido-de-prueba');
    }
    app = express();
    app.use(cookieParser());
    const estaticos = express.static(raiz);
    const porConsulta = express.Router();
    porConsulta.use(archivoPorConsulta, protegerArchivosPrivados, estaticos);
    app.use('/api/archivo', porConsulta);
    app.use('/api/uploads', protegerArchivosPrivados, estaticos);
    dueno = await crearUsuario({ role: 'doer', dniPhotoFront: '/uploads/dni/frente-sin-cache.jpg' });
  });

  afterAll(async () => {
    await User.destroy({ where: { id: dueno.id }, force: true }).catch(() => undefined);
    fs.rmSync(raiz, { recursive: true, force: true });
  });

  it('el dueño lo ve, pero la respuesta dice no-store (por consulta y por /uploads)', async () => {
    for (const url of ['/api/archivo?ruta=dni/frente-sin-cache.jpg', '/api/uploads/dni/frente-sin-cache.jpg']) {
      const r = await request(app).get(url).set(con(dueno));
      expect(r.status).toBe(200);
      expect(r.headers['cache-control']).toMatch(/no-store/);
      expect(r.headers['cache-control']).not.toMatch(/max-age=86400|public/);
    }
  });

  it('la respuesta que lo niega tampoco se guarda', async () => {
    const r = await request(app).get('/api/archivo?ruta=dni/frente-sin-cache.jpg');
    expect(r.status).toBe(401);
    expect(r.headers['cache-control']).toMatch(/no-store/);
  });

  it('una imagen pública se sigue guardando un día', async () => {
    const r = await request(app).get('/api/archivo?ruta=avatars/publica.png');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('private, max-age=86400');
  });
});
