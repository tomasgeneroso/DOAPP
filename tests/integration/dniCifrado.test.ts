import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({
  __esModule: true,
  default: new Proxy({}, { get: () => async () => true }),
}));
import { sequelize } from '../../server/config/database.js';
import { User } from '../../server/models/sql/User.model.js';
import { BannedIdentity } from '../../server/models/sql/BannedIdentity.model.js';
import { huellaDeDni } from '../../server/utils/dniCifrado.js';
import { cifrarDnisExistentes, descifrarDnis } from '../../server/services/dniExistentes.js';
import { crearUsuario } from '../helpers/fixtures.js';

/**
 * Spec 001, H2 (T6–T8): el DNI se guarda cifrado y se busca por su huella.
 *
 * Lo que se cuida: que en la base no se lea el DNI (un respaldo filtrado no lo entrega), que la app lo siga viendo en claro, y que las tres
 * cosas que dependen de COMPARAR un DNI sigan andando: un DNI repetido se rechaza, uno baneado no se puede volver a registrar, y el panel lo
 * encuentra escribiéndolo entero.
 */
const enLaBase = async (tabla: string, id: string) =>
  ((await sequelize.query(`SELECT dni, dni_hash FROM ${tabla} WHERE id = :id`, { replacements: { id } })) as any)[0][0];

let n = 0;
const dniNuevo = () => String(40_000_000 + ++n * 7919 + Math.floor(Math.random() * 1000));

describe('el DNI cifrado en la base', () => {
  it('en la base queda cifrado y con huella; el modelo lo lee en claro', async () => {
    const dni = dniNuevo();
    const u: any = await crearUsuario({ dni });
    const fila = await enLaBase('users', u.id);
    expect(fila.dni).not.toContain(dni);
    expect(fila.dni).toMatch(/^[0-9a-f]+:[0-9a-f]+:[0-9a-f]+$/);
    expect(fila.dni_hash).toBe(huellaDeDni(dni));
    expect(((await User.findByPk(u.id)) as any).dni).toBe(dni);
  });

  it('dos DNI iguales dan textos cifrados distintos pero la misma huella: el índice único frena el repetido', async () => {
    const dni = dniNuevo();
    await crearUsuario({ dni });
    await expect(crearUsuario({ dni })).rejects.toThrow();
    // escrito con puntos es el mismo DNI
    await expect(crearUsuario({ dni: `${dni.slice(0, 2)}.${dni.slice(2, 5)}.${dni.slice(5)}` })).rejects.toThrow();
  });

  it('se busca por huella: «12.345.678» y «12345678» encuentran a la misma persona', async () => {
    const dni = dniNuevo();
    const u: any = await crearUsuario({ dni });
    const conPuntos = `${dni.slice(0, 2)}.${dni.slice(2, 5)}.${dni.slice(5)}`;
    const encontrada: any = await User.findOne({ where: { dniHash: huellaDeDni(conPuntos) } as any });
    expect(encontrada?.id).toBe(u.id);
  });

  it('vaciar el DNI deja vacía también la huella', async () => {
    const u: any = await crearUsuario({ dni: dniNuevo() });
    await u.update({ dni: null });
    const fila = await enLaBase('users', u.id);
    expect(fila.dni).toBeNull();
    expect(fila.dni_hash).toBeNull();
  });

  it('un DNI baneado queda cifrado y se reconoce por la huella', async () => {
    const dni = dniNuevo();
    await BannedIdentity.recordBan({ email: `baneada${dni}@test.local`, dni, name: 'Baneada' }, 'prueba');
    const b: any = await BannedIdentity.findOne({ where: { dniHash: huellaDeDni(dni) } as any });
    expect(b).not.toBeNull();
    expect(b.dni).toBe(dni);
    expect((await enLaBase('banned_identities', b.id)).dni).not.toContain(dni);
  });
});

describe('backfill de lo que ya estaba guardado (T7)', () => {
  it('cifra lo que está en claro, completa la huella, no toca lo ya cifrado y se puede correr dos veces', async () => {
    const u: any = await crearUsuario();
    const dni = dniNuevo();
    // como estaba antes: en claro y sin huella
    await sequelize.query(`UPDATE users SET dni = :dni, dni_hash = NULL WHERE id = :id`, { replacements: { dni, id: u.id } });
    const otra: any = await crearUsuario({ dni: dniNuevo() });
    const cifradoAntes = (await enLaBase('users', otra.id)).dni;

    const r1 = await cifrarDnisExistentes();
    expect(r1.cifrados).toBeGreaterThanOrEqual(1);
    const fila = await enLaBase('users', u.id);
    expect(fila.dni).not.toContain(dni);
    expect(fila.dni_hash).toBe(huellaDeDni(dni));
    expect(((await User.findByPk(u.id)) as any).dni).toBe(dni);
    expect((await enLaBase('users', otra.id)).dni).toBe(cifradoAntes); // lo ya cifrado no se vuelve a cifrar

    const r2 = await cifrarDnisExistentes();
    expect(r2.cifrados).toBe(0);
  });

  it('dos cuentas con el mismo DNI escrito distinto: la segunda queda cifrada, sin huella, y se avisa', async () => {
    const dni = dniNuevo();
    const a: any = await crearUsuario();
    const b: any = await crearUsuario();
    await sequelize.query(`UPDATE users SET dni = :dni, dni_hash = NULL WHERE id = :id`, { replacements: { dni, id: a.id } });
    await sequelize.query(`UPDATE users SET dni = :dni, dni_hash = NULL WHERE id = :id`, { replacements: { dni: `${dni.slice(0, 2)}.${dni.slice(2, 5)}.${dni.slice(5)}`, id: b.id } });
    const r = await cifrarDnisExistentes();
    expect(r.choques.some((c) => c.endsWith(a.id) || c.endsWith(b.id))).toBe(true);
    for (const id of [a.id, b.id]) expect((await enLaBase('users', id)).dni).toMatch(/:/);
  });

  it('la vuelta atrás deja los DNI en claro', async () => {
    const dni = dniNuevo();
    const u: any = await crearUsuario({ dni });
    await descifrarDnis();
    expect((await enLaBase('users', u.id)).dni).toBe(dni);
    await cifrarDnisExistentes(); // y se vuelve a cifrar para el resto de la suite
    expect((await enLaBase('users', u.id)).dni).not.toBe(dni);
  });
});

describe('las búsquedas por DNI siguen andando (T8)', () => {
  let app: Express;
  let duena: any;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const registrar = (dni: string, k = `${Date.now().toString(36)}${n++}`) =>
    request(app).post('/api/auth/register').send({ name: 'Persona Nueva', username: `dnic${k}`, email: `dnic${k}@test.local`, password: 'password123!', dni, termsAccepted: true, sinSesion: true });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/auth', (await import('../../server/routes/auth.js')).default);
    app.use('/api/admin/user-data', (await import('../../server/routes/admin/userData.js')).default);
    app.use('/api/admin/banned-identities', (await import('../../server/routes/admin/bannedIdentities.js')).default);
    duena = await crearUsuario({ adminRole: 'owner', role: 'admin' });
  });

  it('registrarse con un DNI que ya tiene otra cuenta se rechaza (el formulario solo acepta dígitos; el DNI con puntos se prueba arriba, en el modelo)', async () => {
    const dni = dniNuevo();
    await crearUsuario({ dni });
    const r = await registrar(dni);
    expect({ estado: r.status, cuerpo: r.body }).toMatchObject({ estado: 400, cuerpo: { code: 'DNI_EN_USO' } });
  });

  it('registrarse con un DNI baneado (con otro correo) se frena', async () => {
    const dni = dniNuevo();
    await BannedIdentity.recordBan({ email: `otra${dni}@test.local`, dni, name: 'Baneada' }, 'prueba');
    const r = await registrar(dni);
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('IDENTITY_BANNED');
  });

  it('el panel encuentra a una persona y a una identidad baneada escribiendo el DNI entero', async () => {
    const dni = dniNuevo();
    const u: any = await crearUsuario({ dni });
    const r = await request(app).get(`/api/admin/user-data?search=${dni}`).set(con(duena));
    expect(r.status).toBe(200);
    expect(r.body.data.map((x: any) => x.id)).toContain(u.id);
    expect(JSON.stringify(r.body)).not.toMatch(/[0-9a-f]{24}:[0-9a-f]{32}:/); // no sale el texto cifrado

    const dniBaneado = dniNuevo();
    await BannedIdentity.recordBan({ email: `ban${dniBaneado}@test.local`, dni: dniBaneado, name: 'Baneada' }, 'prueba');
    const b = await request(app).get(`/api/admin/banned-identities?search=${dniBaneado}`).set(con(duena));
    expect(b.status).toBe(200);
    expect(JSON.stringify(b.body)).toContain(dniBaneado);
  });
});
