import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';

/**
 * Búsqueda tolerante de perfiles y trabajos (informe de staging, 2026-12-10: «Electricista» devolvió un perfil y «electricsta» devolvió cero).
 *
 * Primer paso del plan: errores de tipeo, tildes/eñes y sinónimos de oficios argentinos. Los CASOS están escritos para comparar el comportamiento ANTES y DESPUÉS:
 * la columna `antes` es lo que respondía la búsqueda por texto literal (`ILIKE '%texto%'` sobre nombre, usuario y profesión) y se verifica contra una réplica de esa consulta,
 * así que el cuadro no depende de la memoria de nadie. La columna `despues` es lo que debe responder hoy.
 */
jest.mock('../../server/index.js', () => ({
  __esModule: true,
  socketService: new Proxy({}, { get: () => () => undefined }),
}));
jest.mock('../../server/services/email.js', () => ({
  __esModule: true,
  default: new Proxy({}, { get: () => async () => true }),
}));

import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../../server/config/database.js';
import { CONTADORES_DE_BUSQUEDA } from '../../shared/metricas/definiciones.js';
import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('búsqueda tolerante: perfiles y trabajos', () => {
  let app: Express;
  const marca = `Zq${Date.now().toString(36)}`;
  const idsDeUsuarios: string[] = [];
  const idsDeTrabajos: string[] = [];
  const porNombre: Record<string, string> = {};

  const perfil = async (clave: string, over: Record<string, unknown>) => {
    // El usuario no lleva el oficio escrito: si no, la búsqueda literal «acierta» por el usuario y el cuadro del «antes» no sirve.
    const u = await crearUsuario({ username: `p${idsDeUsuarios.length}${marca.toLowerCase()}`, ...over, name: `${over.name} ${marca}` });
    idsDeUsuarios.push(u.id);
    porNombre[u.id] = clave;
    return u;
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/users', (await import('../../server/routes/users.js')).default);
    app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);

    await perfil('marcos', { name: 'Marcos Pérez', role: 'doer', profession: 'Electricista matriculado', workCategories: ['electricidad'], rating: 4.9 });
    await perfil('sinoficio', { name: 'Julián Núñez', role: 'doer', profession: '', workCategories: ['electricidad'], rating: 4.0 });
    await perfil('plomero', { name: 'Sergio Gómez', role: 'doer', profession: 'Plomero y gasista', workCategories: ['plomeria'], rating: 4.5 });
    await perfil('pintora', { name: 'Lucía Pintos', role: 'doer', profession: 'Pintora de obra', workCategories: ['pintura'], rating: 4.2 });
    await perfil('albanil', { name: 'José Ñandú', role: 'doer', profession: 'Albañil', workCategories: ['construccion'], rating: 4.1 });
    await perfil('disenador', { name: 'Camila Ríos', role: 'doer', profession: 'Diseñadora web', workCategories: ['tecnologia'], rating: 4.3 });
    await perfil('cliente', { name: 'Clara Cliente', role: 'client', profession: 'Electricista', workCategories: [] });
    // Cuentas que NO pueden trabajar todavía (correo sin confirmar, registro a medias, sin correo): no se muestran en la búsqueda.
    await perfil('sinconfirmar', { name: 'Raúl Sinconfirmar', role: 'doer', profession: 'Electricista', workCategories: ['electricidad'], isVerified: false });
    await perfil('amedias', { name: 'Ana Amedias', role: 'doer', profession: 'Electricista', workCategories: ['electricidad'], registrationPending: true });
    await perfil('sincorreo', { name: 'Omar Sincorreo', role: 'doer', profession: 'Electricista', workCategories: ['electricidad'], email: '' });

    const cliente = await crearUsuario({ name: `Dueña ${marca}` });
    idsDeUsuarios.push(cliente.id);
    for (const [clave, titulo, resumen, categoria] of [
      ['t1', 'Instalación eléctrica en departamento', 'Cambiar el tablero y los tomas', 'electricidad'],
      ['t2', 'Arreglo de pérdida de agua', 'Hay una pérdida en la cocina', 'plomeria'],
      ['t3', 'Pintar el living', 'Dos manos de látex', 'pintura'],
    ] as const) {
      const t = await crearTrabajo(cliente.id, { title: `${titulo} ${marca}`, summary: `${resumen} ${marca}`, category: categoria, status: 'open', publicationPaid: true } as any);
      idsDeTrabajos.push(t.id);
      porNombre[t.id] = clave;
    }
  });

  afterAll(async () => {
    try { await Job.destroy({ where: { id: idsDeTrabajos }, force: true }); } catch { /* ok */ }
    try { await User.destroy({ where: { id: idsDeUsuarios }, force: true }); } catch { /* ok */ }
  });

  /** Perfiles propios que devuelve la ruta para ese texto (en el orden en que los devuelve). */
  const perfilesPara = async (q: string, extra: Record<string, string> = {}): Promise<string[]> => {
    const r = await request(app).get('/api/users/directory').query({ q, limit: '48', ...extra });
    return (r.body.users ?? []).filter((u: any) => idsDeUsuarios.includes(u.id)).map((u: any) => porNombre[u.id]);
  };

  /** Réplica de la consulta anterior (texto literal sobre nombre, usuario y profesión): el «antes». */
  const antesPerfiles = async (q: string): Promise<string[]> => {
    const filas = await User.findAll({
      where: {
        id: idsDeUsuarios, isBanned: false, role: { [Op.in]: ['doer', 'both'] },
        [Op.or]: [{ name: { [Op.iLike]: `%${q}%` } }, { username: { [Op.iLike]: `%${q}%` } }, { profession: { [Op.iLike]: `%${q}%` } }],
      } as any,
    });
    return filas.map((u: any) => porNombre[u.id]).sort();
  };

  const CASOS_DE_PERFILES: Array<{ q: string; nota: string; despues: string[]; primero?: string }> = [
    { q: 'Electricista', nota: 'bien escrito: el de la profesión y, ahora, también quien eligió el rubro Electricidad', despues: ['marcos', 'sinoficio'], primero: 'marcos' },
    { q: 'electricsta', nota: 'falta una letra (el caso del informe)', despues: ['marcos', 'sinoficio'], primero: 'marcos' },
    { q: 'electrisista', nota: 'una letra cambiada', despues: ['marcos', 'sinoficio'], primero: 'marcos' },
    { q: 'elctricista', nota: 'falta otra letra', despues: ['marcos', 'sinoficio'], primero: 'marcos' },
    { q: 'ELECTRICISTA ', nota: 'mayúsculas y espacio de más', despues: ['marcos', 'sinoficio'], primero: 'marcos' },
    { q: 'electricidad', nota: 'el nombre del rubro, no del oficio', despues: ['marcos', 'sinoficio'] },
    { q: 'plomeria', nota: 'sin tilde («Plomería») y por sinónimo: el plomero no tiene esa palabra escrita', despues: ['plomero'] },
    { q: 'gasista', nota: 'oficio vecino: primero quien lo escribió en su profesión', despues: ['plomero'], primero: 'plomero' },
    { q: 'albanil', nota: 'sin tilde ni eñe («Albañil»)', despues: ['albanil'] },
    { q: 'albañil', nota: 'con eñe', despues: ['albanil'] },
    { q: 'disenador web', nota: 'sin eñe y dos palabras', despues: ['disenador'] },
    { q: 'jose nandu', nota: 'nombre de una persona sin tildes ni eñe', despues: ['albanil'] },
    { q: 'JULIAN NUNEZ', nota: 'nombre en mayúsculas sin tildes', despues: ['sinoficio'] },
    { q: 'pintor', nota: 'masculino y femenino: «Pintora de obra»', despues: ['pintora'] },
    { q: 'xqzwv', nota: 'una palabra que no es nada: sigue sin devolver nada (sin falsos positivos)', despues: [] },
    { q: 'ele', nota: 'tres letras: sigue buscando como texto («Electricista» lo contiene) y no se «corrige» a otro oficio', despues: ['marcos'] },
  ];

  describe('perfiles (GET /api/users/directory)', () => {
    const tabla: Array<Record<string, unknown>> = [];

    it.each(CASOS_DE_PERFILES)('«$q» — $nota', async ({ q, despues, primero }) => {
      const antes = await antesPerfiles(q.trim());
      const ahora = await perfilesPara(q);
      tabla.push({ busqueda: q, antes: antes.join(', ') || '(nada)', despues: ahora.join(', ') || '(nada)' });
      expect([...ahora].sort()).toEqual([...despues].sort());
      if (primero) expect(ahora[0]).toBe(primero);
    });

    it('un cliente nunca aparece cuando se buscan trabajadores', async () => {
      expect(await perfilesPara('Electricista')).not.toContain('cliente');
    });

    it('solo aparece quien puede trabajar: sin el correo confirmado, con el registro a medias o sin correo no se muestra', async () => {
      const visibles = await perfilesPara('Electricista');
      for (const oculto of ['sinconfirmar', 'amedias', 'sincorreo']) expect({ oculto, aparece: visibles.includes(oculto) }).toEqual({ oculto, aparece: false });
      // ni por oficio ni por tipeo ni sin texto
      const todos = await perfilesPara('', { role: 'all' });
      for (const oculto of ['sinconfirmar', 'amedias', 'sincorreo']) expect(todos).not.toContain(oculto);
    });

    it('con un rubro elegido el texto sigue acotando', async () => {
      expect(await perfilesPara('electricsta', { rubro: 'plomeria' })).toEqual([]);
      expect((await perfilesPara('electricsta', { rubro: 'electricidad' })).sort()).toEqual(['marcos', 'sinoficio']);
    });

    it('avisa qué entendió cuando corrigió: «electricista» y no lo que se tipeó', async () => {
      const mal = await request(app).get('/api/users/directory').query({ q: 'electricsta' });
      expect(mal.body.busqueda).toEqual({ corregida: 'electricista' });
      const bien = await request(app).get('/api/users/directory').query({ q: 'electricista' });
      expect(bien.body.busqueda).toEqual({ corregida: null });
    });

    it('cuadro antes / después', () => {
      // eslint-disable-next-line no-console
      console.table(tabla);
      expect(tabla.length).toBe(CASOS_DE_PERFILES.length);
    });
  });

  describe('contadores de búsqueda (sin texto ni personas)', () => {
    const totales = async (): Promise<Record<string, number>> => {
      const filas: any[] = await sequelize.query(`SELECT name, SUM(total)::int AS total FROM usage_counters WHERE name LIKE 'busq%' GROUP BY name`, { type: QueryTypes.SELECT });
      return Object.fromEntries(filas.map((f) => [f.name, Number(f.total)]));
    };
    const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const suma = (t: Record<string, number>, nombres: string[]) => nombres.reduce((s, n) => s + (t[n] ?? 0), 0);
    const LATENCIAS = [CONTADORES_DE_BUSQUEDA.rapida, CONTADORES_DE_BUSQUEDA.normal, CONTADORES_DE_BUSQUEDA.lenta];

    it('una búsqueda con texto suma sus contadores; un listado sin texto no suma nada', async () => {
      await pausa(500); // lo que dejaron las pruebas anteriores (se anota sin esperar)
      const antes = await totales();
      await request(app).get('/api/users/directory').query({ q: 'electricsta' }); // corregida
      await request(app).get('/api/users/directory').query({ q: 'xqzwv' }); // sin resultados
      await request(app).get('/api/users/directory').query({}); // listado: no es una búsqueda
      await request(app).get('/api/jobs').query({ query: 'xqzwv', status: 'open' }); // trabajos sin resultados
      await pausa(800);
      const despues = await totales();
      const C = CONTADORES_DE_BUSQUEDA;
      const delta = (n: string) => (despues[n] ?? 0) - (antes[n] ?? 0);
      expect(delta(C.perfiles)).toBe(2);
      expect(delta(C.perfilesSinResultados)).toBe(1);
      expect(delta(C.perfilesCorregidas)).toBe(1);
      expect(delta(C.trabajos)).toBe(1);
      expect(delta(C.trabajosSinResultados)).toBe(1);
      expect(suma(despues, LATENCIAS) - suma(antes, LATENCIAS)).toBe(3); // una por búsqueda
    });

    it('lo único que se guarda son los nombres fijos de los contadores: nunca lo que se escribió', async () => {
      const t = await totales();
      const permitidos = new Set<string>(Object.values(CONTADORES_DE_BUSQUEDA));
      expect(Object.keys(t).filter((n) => !permitidos.has(n))).toEqual([]);
      const columnas: any[] = await sequelize.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'usage_counters' ORDER BY column_name`, { type: QueryTypes.SELECT });
      expect(columnas.map((c) => c.column_name)).toEqual(['day', 'name', 'total']);
    });
  });

  describe('trabajos (GET /api/jobs?query=)', () => {
    const trabajosPara = async (query: string): Promise<string[]> => {
      const r = await request(app).get('/api/jobs').query({ query, status: 'open', limit: '50' });
      return (r.body.jobs ?? []).filter((j: any) => idsDeTrabajos.includes(j.id)).map((j: any) => porNombre[j.id]).sort();
    };

    it.each([
      ['electricista', ['t1'], 'oficio → trabajo de electricidad aunque diga «eléctrica»'],
      ['electricsta', ['t1'], 'con un error de tipeo'],
      ['plomero', ['t2'], 'oficio → trabajo de plomería'],
      ['perdida de agua', ['t2'], 'sin tilde («pérdida»)'],
      ['pintor', ['t3'], 'oficio → pintura'],
      ['xqzwv', [], 'sin falsos positivos'],
    ] as Array<[string, string[], string]>)('«%s» → %j (%s)', async (q, esperado) => {
      expect(await trabajosPara(q)).toEqual(esperado);
    });
  });
});
