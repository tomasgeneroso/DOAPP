import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';

/**
 * Las búsquedas que seguían literales (plan de la búsqueda tolerante, 2026-12-10):
 *  - `GET /api/users/search` (menciones y compartir por chat): personas por nombre o usuario, sin tildes ni mayúsculas y con la «@» de «@usuario»;
 *  - `GET /api/jobs?query=`: errores de tipeo, sin tildes, sinónimos del oficio y comodines de LIKE como texto.
 * Antes: «jose» no encontraba a «José» y «%%» devolvía a TODAS las personas (el comodín de LIKE se tomaba como patrón).
 *
 * Y las dos rutas que ninguna pantalla usaba están CERRADAS (decisión del dueño, 2026-12-10: «si no se usa, cerralas»): `GET /api/search/jobs` y `GET /api/jobs?type=users` dan 410.
 */
jest.mock('../../server/index.js', () => ({
  __esModule: true,
  socketService: new Proxy({}, { get: () => () => undefined }),
}));
jest.mock('../../server/services/email.js', () => ({
  __esModule: true,
  default: new Proxy({}, { get: () => async () => true }),
}));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('búsqueda de personas por nombre y de trabajos', () => {
  let app: Express;
  const marca = `Nm${Date.now().toString(36)}`;
  const ids: string[] = [];
  const idsDeTrabajos: string[] = [];
  const clave: Record<string, string> = {};

  const persona = async (nombre: string, over: Record<string, unknown> = {}) => {
    const u = await crearUsuario({ username: `${nombre.split(' ')[0].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')}${marca.toLowerCase()}`, ...over, name: `${nombre} ${marca}` });
    ids.push(u.id);
    clave[u.id] = nombre;
    return u;
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/users', (await import('../../server/routes/users.js')).default);
    app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
    app.use('/api/search', (await import('../../server/routes/search.js')).default);

    await persona('José Núñez');
    await persona('Zoe Pérez');
    await persona('Baneada Núñez', { isBanned: true });

    const dueno = await crearUsuario({ name: `Dueña ${marca}` });
    ids.push(dueno.id);
    for (const [k, titulo, categoria] of [
      ['electrico', 'Instalación eléctrica en departamento', 'electricidad'],
      ['perdida', 'Arreglo de pérdida de agua', 'plomeria'],
      ['pintura', 'Pintar el living', 'pintura'],
    ] as const) {
      const t = await crearTrabajo(dueno.id, { title: `${titulo} ${marca}`, summary: `Resumen ${marca}`, category: categoria, status: 'open', publicationPaid: true } as any);
      idsDeTrabajos.push(t.id);
      clave[t.id] = k;
    }
  });

  afterAll(async () => {
    try { await Job.destroy({ where: { id: idsDeTrabajos }, force: true }); } catch { /* ok */ }
    try { await User.destroy({ where: { id: ids }, force: true }); } catch { /* ok */ }
  });

  const personasDe = async (q: string): Promise<string[]> => {
    const r = await request(app).get('/api/users/search').query({ q, limit: '50' });
    expect(r.status).toBe(200);
    return (r.body.users ?? []).filter((u: any) => ids.includes(u.id)).map((u: any) => clave[u.id]);
  };

  describe('personas por nombre o usuario (GET /api/users/search)', () => {
    it('sin tildes ni mayúsculas, de los dos lados', async () => {
      for (const q of [`jose ${marca}`, `JOSÉ nunez ${marca}`, `nuñez ${marca}`.replace('ñ', 'n'), `NUNEZ ${marca.toUpperCase()}`]) {
        expect(await personasDe(q)).toContain('José Núñez');
      }
    });

    it('con la «@» de «@usuario»', async () => {
      expect(await personasDe(`@jose${marca.toLowerCase()}`)).toEqual(['José Núñez']);
      expect(await personasDe(`@@zoe${marca.toLowerCase()}`)).toEqual(['Zoe Pérez']);
    });

    it('no devuelve a una cuenta suspendida', async () => {
      const encontradas = await personasDe(`nunez ${marca}`);
      expect(encontradas).toContain('José Núñez');
      expect(encontradas).not.toContain('Baneada Núñez');
    });

    it('un comodín de LIKE escrito por la persona es texto, no «todas las personas»', async () => {
      expect(await personasDe('%%')).toEqual([]);
      expect(await personasDe('__')).toEqual([]);
      expect(await personasDe('@@')).toEqual([]);
    });

    it('con menos de 2 letras o solo una «@», una lista vacía y 200', async () => {
      for (const q of ['', 'a', '@']) {
        const r = await request(app).get('/api/users/search').query({ q });
        expect(r.status).toBe(200);
        expect(r.body.users).toEqual([]);
        expect(r.body.pagination.total).toBe(0);
      }
    });
  });

  describe('trabajos (GET /api/jobs?query=)', () => {
    const trabajosDe = async (query: string): Promise<string[]> => {
      const r = await request(app).get('/api/jobs').query({ query, limit: '100' });
      expect(r.status).toBe(200);
      return (r.body.jobs ?? []).filter((j: any) => idsDeTrabajos.includes(j.id)).map((j: any) => clave[j.id]);
    };

    it('un error de tipeo en el oficio: «electricsta» encuentra el trabajo del rubro Electricidad', async () => {
      expect(await trabajosDe('electricsta')).toEqual(['electrico']);
    });

    it('sin tildes: «perdida» encuentra «pérdida» y «plomero» encuentra el de Plomería', async () => {
      expect(await trabajosDe(`perdida agua ${marca}`)).toEqual(['perdida']);
      expect(await trabajosDe('plomero')).toEqual(['perdida']);
    });

    it('un comodín de LIKE escrito por la persona es texto', async () => {
      expect(await trabajosDe('%')).toEqual([]);
    });

    it('sin texto devuelve los trabajos abiertos como siempre', async () => {
      expect((await trabajosDe('')).sort()).toEqual(['electrico', 'perdida', 'pintura']);
    });
  });

  describe('rutas cerradas (nadie las usaba)', () => {
    it('GET /api/search/jobs responde 410 y dice adónde ir', async () => {
      const r = await request(app).get('/api/search/jobs').query({ query: 'electricista' });
      expect(r.status).toBe(410);
      expect(r.body).toMatchObject({ success: false, code: 'USAR_BUSQUEDA_DE_TRABAJOS' });
      expect(r.body.message).toContain('/api/jobs');
    });

    it('GET /api/jobs?type=users responde 410, con o sin texto, y no devuelve personas', async () => {
      for (const consulta of [{ type: 'users', query: `jose ${marca}` }, { type: 'users' }]) {
        const r = await request(app).get('/api/jobs').query(consulta);
        expect(r.status).toBe(410);
        expect(r.body).toMatchObject({ success: false, code: 'USAR_BUSQUEDA_DE_PERSONAS' });
        expect(r.body.users).toBeUndefined();
      }
    });

    it('las demás rutas de /api/search siguen abiertas (etiquetas, rubros, sugerencias)', async () => {
      for (const ruta of ['/api/search/tags', '/api/search/categories', '/api/search/suggestions?query=ele']) {
        const r = await request(app).get(ruta);
        expect(r.status).toBe(200);
      }
    });
  });
});
