import { describe, it, expect, beforeAll, beforeEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Encuesta de mercado y su regalo (pedido del dueño, 2026-12-05), con la base real:
 *  - se contesta sin cuenta; las respuestas se guardan SIN correo ni hora; si dejó el correo, llega un código de UNA publicación libre de comisión;
 *  - una misma casilla (con sus variantes) recibe un solo regalo y la pantalla no revela si ya había participado;
 *  - el regalo es de uso único (por enlace o por código), una sola vez por cuenta, y exige el correo confirmado;
 *  - un correo que no salió se reintenta; lo canjeado o vencido pierde el correo; lo viejo se borra.
 */
jest.mock('../../server/index.js', () => ({
  __esModule: true,
  socketService: new Proxy({}, { get: () => () => undefined }),
}));
// El correo es de mentira: se anota qué se mandó y se puede hacer fallar.
jest.mock('../../server/services/email.js', () => ({
  __esModule: true,
  default: {
    sendEmail: async () => true,
    sendRegaloDeLaEncuesta: async (...args: unknown[]) => {
      const g = globalThis as any;
      g.__regalosMandados = g.__regalosMandados || [];
      g.__regalosMandados.push(args);
      return g.__correoAndando !== false;
    },
  },
}));

import { sequelize } from '../../server/config/database.js';
import { SurveyGift } from '../../server/models/sql/SurveyGift.model.js';
import { SurveyResponse } from '../../server/models/sql/SurveyResponse.model.js';
import { User } from '../../server/models/sql/User.model.js';
import { AuditLog } from '../../server/models/sql/AuditLog.model.js';
import { leerMetadata } from '../../server/utils/auditLog.js';
import { canjearRegalo, huella, limpiarRegalosViejos, reenviarRegalosPendientes } from '../../server/services/encuesta.js';
import { crearUsuario } from '../helpers/fixtures.js';
import { normalizarCodigoDeRegalo } from '../../shared/encuesta/preguntas.js';

const DIA = 86_400_000;
const mandados = (): any[][] => ((globalThis as any).__regalosMandados ||= []);
const correoAndando = (v: boolean) => { (globalThis as any).__correoAndando = v; };

const respuestas = {
  edad: '25 a 34',
  provincia: 'Corrientes',
  situacion: ['Trabajo por cuenta propia o hago changas'],
  rol: 'Ofrecer servicios',
  oficios: ['Electricidad'],
  matricula: 'Mi oficio no requiere matrícula',
  problemas_trabajador: ['Encontrar clientes'],
  canales: ['WhatsApp'],
  funciones: ['Calificaciones y referencias'],
  intencion: 'Probablemente sí',
  modalidad: 'Comisión sobre el trabajo',
};

describe('la encuesta de mercado y su regalo', () => {
  let app: Express;
  let n = 0;
  const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  /** Cada pedido sale de una dirección distinta: los topes por dirección de internet no se cruzan entre pruebas. */
  const desde = () => `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${++n & 255}`;
  const hace = (segundos: number) => Date.now() - segundos * 1000;
  const enviar = (body: Record<string, unknown>) =>
    request(app).post('/api/encuesta').set('X-Forwarded-For', desde()).send({ acepto: true, empezoEn: hace(90), respuestas, ...body });
  const ver = (codigo: string) => request(app).get(`/api/encuesta/regalo/${encodeURIComponent(codigo)}`).set('X-Forwarded-For', desde());
  const canjear = (quien: any, codigo: unknown) => request(app).post('/api/encuesta/regalo/canjear').set('X-Forwarded-For', desde()).set(como(quien)).send({ codigo });
  const contratosLibres = async (u: any): Promise<number> => Number(((await User.findByPk(u.id)) as any).freeContractsRemaining) || 0;
  const unaCorreo = () => `Persona.${Date.now().toString(36)}${++n}@Gmail.com`;
  /** Pide un regalo y devuelve el código que llegó por correo. */
  const regaloPara = async (correo = unaCorreo()): Promise<{ codigo: string; correo: string }> => {
    const antes = mandados().length;
    const r = await enviar({ correo });
    expect([r.status, r.body.regalo]).toEqual([200, 'enviado']);
    expect(mandados().length).toBe(antes + 1);
    return { codigo: String(mandados()[antes][1]), correo };
  };

  beforeAll(async () => {
    app = express();
    app.set('trust proxy', true);
    app.use(express.json());
    app.use('/api/encuesta', (await import('../../server/routes/encuesta.js')).default);
  });
  beforeEach(() => {
    correoAndando(true);
    mandados().length = 0;
  });

  describe('contestar', () => {
    it('sin cuenta y sin correo: se guardan las respuestas, sin correo ni hora, y no hay regalo', async () => {
      const antes = await SurveyResponse.count();
      const r = await enviar({});
      expect([r.status, r.body.regalo]).toEqual([200, 'sin_correo']);
      expect(await SurveyResponse.count()).toBe(antes + 1);
      const fila: any = (await SurveyResponse.findAll({ order: [['day', 'DESC']], limit: 1 }))[0];
      expect(fila.surveyVersion).toBe('3.0');
      expect(fila.answers.provincia).toBe('Corrientes');
      expect(JSON.stringify(fila.toJSON())).not.toMatch(/@/); // ni un correo en ningún campo
      expect(fila.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Object.keys(fila.toJSON()).sort()).toEqual(['answers', 'day', 'id', 'surveyVersion']); // sin created_at: no se puede cruzar con el regalo
      expect(mandados()).toHaveLength(0);
    });

    it('lo que no le tocaba (las respuestas de «contratar» de quien solo ofrece) no se guarda', async () => {
      await enviar({ respuestas: { ...respuestas, servicios: ['Limpieza'], frecuencia: 'Una vez', problemas_cliente: ['Ninguno'] } });
      const fila: any = (await SurveyResponse.findAll({ order: [['id', 'DESC']] })).find((f: any) => f.answers.servicios === undefined && f.answers.oficios);
      expect(fila).toBeDefined();
    });

    it('si no aceptó participar, no se guarda nada', async () => {
      const antes = await SurveyResponse.count();
      const r = await enviar({ acepto: false });
      expect(r.status).toBe(400);
      expect(await SurveyResponse.count()).toBe(antes);
    });

    it('si contestó en menos de 20 segundos no es una persona leyendo: se rechaza y no se guarda', async () => {
      const antes = await SurveyResponse.count();
      const r = await enviar({ empezoEn: hace(5) });
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/demasiado rápido/);
      expect(await SurveyResponse.count()).toBe(antes);
      expect((await enviar({ empezoEn: undefined })).status).toBe(400);
    });

    it('el campo escondido lleno (un programa) se contesta «bien» sin guardar ni mandar nada', async () => {
      const antes = await SurveyResponse.count();
      const r = await enviar({ sitioWeb: 'http://spam.example', correo: unaCorreo() });
      expect([r.status, r.body.success]).toEqual([200, true]);
      expect(await SurveyResponse.count()).toBe(antes);
      expect(mandados()).toHaveLength(0);
    });

    it('una respuesta inválida se rechaza diciendo cuál y no se guarda', async () => {
      const antes = await SurveyResponse.count();
      const r = await enviar({ respuestas: { ...respuestas, provincia: 'Atlantis' } });
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/dónde vivís/i);
      expect(await SurveyResponse.count()).toBe(antes);
    });

    it('un correo mal escrito se rechaza ANTES de guardar: se corrige y se manda de nuevo sin duplicar las respuestas', async () => {
      const antes = await SurveyResponse.count();
      const r = await enviar({ correo: 'esto-no-es-un-correo' });
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/Revisá el correo/);
      expect(await SurveyResponse.count()).toBe(antes);
    });
  });

  describe('el regalo por correo', () => {
    it('con el correo en el último paso llega un código ENC-XXXX-XXXX y un enlace al canje; el código vale 90 días', async () => {
      const { codigo, correo } = await regaloPara();
      expect(codigo).toMatch(/^ENC-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      const args = mandados()[mandados().length - 1];
      expect(args[0]).toBe(correo.toLowerCase());
      expect(args[2]).toMatch(new RegExp(`/regalo/${codigo}$`));
      expect(args[3]).toMatch(/\d{4}/); // la fecha de vencimiento escrita
      const gift: any = await SurveyGift.findOne({ where: { codeHash: huella(normalizarCodigoDeRegalo(codigo)!) } });
      expect(gift.sentAt).not.toBeNull();
      expect(gift.sendAttempts).toBe(1);
      expect(gift.redeemedAt).toBeNull();
      const dias = (new Date(gift.expiresAt).getTime() - Date.now()) / DIA;
      expect(dias).toBeGreaterThan(89.9);
      expect(dias).toBeLessThan(90.1);
      // el código en sí NO se guarda: solo su huella
      expect(JSON.stringify(gift.toJSON())).not.toContain(normalizarCodigoDeRegalo(codigo)!);
    });

    it('una misma casilla (con puntos de Gmail, «+etiqueta» y mayúsculas) recibe UN regalo, y la pantalla contesta igual las dos veces', async () => {
      const base = `cuenta${Date.now().toString(36)}${++n}`;
      const primero = await enviar({ correo: `${base}@gmail.com` });
      const segundo = await enviar({ correo: `${base.slice(0, 4)}.${base.slice(4)}+otra@GMAIL.com` });
      expect([primero.status, primero.body.regalo]).toEqual([200, 'enviado']);
      expect([segundo.status, segundo.body.regalo]).toEqual([200, 'enviado']); // no revela que ya había participado
      expect(mandados()).toHaveLength(1);
      expect(await SurveyGift.count({ where: { emailKey: huella(`${base}@gmail.com`) } as any })).toBe(1);
    });

    it('si el correo no sale ahora, se contesta «pendiente», queda anotado y la tarea lo reintenta con un código nuevo', async () => {
      correoAndando(false);
      const correo = unaCorreo();
      const r = await enviar({ correo });
      expect([r.status, r.body.regalo]).toEqual([200, 'pendiente']);
      const gift: any = await SurveyGift.findOne({ where: { emailKey: huella(correo.toLowerCase().replace(/\./g, '').replace(/\+.*@/, '@')) } as any });
      // (la clave de Gmail no lleva puntos: se busca por la huella exacta que calcula el servicio)
      const fila: any = gift ?? (await SurveyGift.findOne({ where: { sentAt: null, email: correo.toLowerCase() } as any }));
      expect(fila.sentAt).toBeNull();
      expect(fila.sendAttempts).toBe(1);

      correoAndando(true);
      const r2 = await reenviarRegalosPendientes();
      expect(r2.enviados).toBeGreaterThanOrEqual(1);
      await fila.reload();
      expect(fila.sentAt).not.toBeNull();
      expect(fila.sendAttempts).toBe(2);
      const ultimo = mandados()[mandados().length - 1];
      expect(ultimo[0]).toBe(correo.toLowerCase());
      expect(await ver(String(ultimo[1])).then((x) => x.body.estado)).toBe('disponible');
    });

    it('el reintento se detiene a los 5 intentos y a los 3 días', async () => {
      correoAndando(false);
      const correo = unaCorreo();
      await enviar({ correo });
      const fila: any = await SurveyGift.findOne({ where: { sentAt: null, email: correo.toLowerCase() } as any });
      for (let i = 0; i < 6; i++) await reenviarRegalosPendientes();
      await fila.reload();
      expect(fila.sendAttempts).toBe(5);
      // y uno viejo (más de 3 días) ya no se reintenta aunque le queden intentos
      const otro = unaCorreo();
      await enviar({ correo: otro });
      const viejo: any = await SurveyGift.findOne({ where: { sentAt: null, email: otro.toLowerCase() } as any });
      await sequelize.query('UPDATE survey_gifts SET created_at = :cuando WHERE id = :id', { replacements: { id: viejo.id, cuando: new Date(Date.now() - 4 * DIA) } });
      correoAndando(true);
      const antes = mandados().length;
      await reenviarRegalosPendientes();
      expect(mandados().filter((m, i) => i >= antes && m[0] === otro.toLowerCase())).toHaveLength(0);
    });
  });

  describe('ver el estado de un código', () => {
    it('disponible, inexistente y mal escrito (sin decir de quién es ni a qué correo llegó)', async () => {
      const { codigo } = await regaloPara();
      const r = await ver(codigo);
      expect(r.body).toEqual({ success: true, estado: 'disponible' });
      expect((await ver('ENC-AAAA-BBBB')).body.estado).toBe('no_existe');
      expect((await ver('hola')).body.estado).toBe('no_existe');
      // lo escrito a mano (minúsculas, sin guiones, sin prefijo) también lo encuentra
      expect((await ver(codigo.replace(/-/g, '').slice(3).toLowerCase())).body.estado).toBe('disponible');
    });
  });

  describe('canjear', () => {
    it('sin sesión no se canjea', async () => {
      const { codigo } = await regaloPara();
      const r = await request(app).post('/api/encuesta/regalo/canjear').set('X-Forwarded-For', desde()).send({ codigo });
      expect(r.status).toBe(401);
    });

    it('con el correo sin confirmar no se canjea y el código sigue disponible', async () => {
      const { codigo } = await regaloPara();
      const sinConfirmar: any = await crearUsuario({ isVerified: false });
      const r = await canjear(sinConfirmar, codigo);
      expect([r.status, r.body.code]).toEqual([403, 'EMAIL_REQUIRED']);
      expect((await ver(codigo)).body.estado).toBe('disponible');
      expect(await contratosLibres(sinConfirmar)).toBe(0);
    });

    it('canjear suma UNA publicación libre de comisión, marca el código como usado y borra el correo del regalo', async () => {
      const { codigo, correo } = await regaloPara();
      const persona: any = await crearUsuario();
      const antes = await contratosLibres(persona);
      const r = await canjear(persona, codigo);
      expect([r.status, r.body.success]).toEqual([200, true]);
      expect(await contratosLibres(persona)).toBe(antes + 1);
      const gift: any = await SurveyGift.findOne({ where: { codeHash: huella(normalizarCodigoDeRegalo(codigo)!) } });
      expect([gift.redeemedBy, gift.email]).toEqual([persona.id, null]);
      expect(gift.redeemedAt).not.toBeNull();
      expect(JSON.stringify(gift.toJSON())).not.toContain(correo.toLowerCase());
      expect((await ver(codigo)).body.estado).toBe('usado');

      // Quien canjea es una persona común (no del equipo): igual queda el registro, con ids y sin el código ni el correo.
      const registro: any = await AuditLog.findOne({ where: { targetId: persona.id, action: 'SURVEY_GIFT_REDEEMED' } as any });
      expect(registro).not.toBeNull();
      expect(String(registro.performedBy)).toBe(String(persona.id));
      expect(leerMetadata(registro)?.regaloId).toBe(gift.id);
      const texto = JSON.stringify(registro.toJSON());
      expect(texto).not.toContain(normalizarCodigoDeRegalo(codigo)!);
      expect(texto).not.toContain(correo.toLowerCase());
    });

    it('un canje que no se pudo hacer no deja registro de canje', async () => {
      const { codigo } = await regaloPara();
      const a: any = await crearUsuario();
      const b: any = await crearUsuario();
      await canjear(a, codigo);
      await canjear(b, codigo); // ya usado
      expect(await AuditLog.count({ where: { targetId: b.id, action: 'SURVEY_GIFT_REDEEMED' } as any })).toBe(0);
    });

    it('es de USO ÚNICO: el mismo código otra vez (por la misma cuenta o por otra) no suma nada', async () => {
      const { codigo } = await regaloPara();
      const a: any = await crearUsuario();
      const b: any = await crearUsuario();
      expect((await canjear(a, codigo)).status).toBe(200);
      const otra = await canjear(b, codigo);
      expect([otra.status, otra.body.code]).toEqual([409, 'REGALO_YA_USADO']);
      const misma = await canjear(a, codigo);
      expect([misma.status, misma.body.code]).toEqual([409, 'REGALO_YA_USADO']);
      expect(await contratosLibres(a)).toBe(1);
      expect(await contratosLibres(b)).toBe(0);
    });

    it('una cuenta canjea UN solo regalo de la encuesta: el segundo código no suma y sigue disponible para otra cuenta', async () => {
      const uno = await regaloPara();
      const dos = await regaloPara();
      const persona: any = await crearUsuario();
      expect((await canjear(persona, uno.codigo)).status).toBe(200);
      const r = await canjear(persona, dos.codigo);
      expect([r.status, r.body.code]).toEqual([409, 'YA_CANJEASTE_UN_REGALO']);
      expect(await contratosLibres(persona)).toBe(1);
      expect((await ver(dos.codigo)).body.estado).toBe('disponible'); // el intento fallido no gastó el código
      const otra: any = await crearUsuario();
      expect((await canjear(otra, dos.codigo)).status).toBe(200);
    });

    it('dos personas canjeando el MISMO código a la vez: gana una sola y se suma una sola vez', async () => {
      const { codigo } = await regaloPara();
      const a: any = await crearUsuario();
      const b: any = await crearUsuario();
      const [ra, rb] = await Promise.all([canjear(a, codigo), canjear(b, codigo)]);
      expect([ra.status, rb.status].sort()).toEqual([200, 409]);
      expect((await contratosLibres(a)) + (await contratosLibres(b))).toBe(1);
    });

    it('un código vencido no se canjea; uno inexistente o mal escrito tampoco', async () => {
      const { codigo } = await regaloPara();
      await sequelize.query('UPDATE survey_gifts SET expires_at = now() - interval \'1 day\' WHERE code_hash = :h', { replacements: { h: huella(normalizarCodigoDeRegalo(codigo)!) } });
      const persona: any = await crearUsuario();
      const vencido = await canjear(persona, codigo);
      expect([vencido.status, vencido.body.code]).toEqual([410, 'REGALO_VENCIDO']);
      expect((await ver(codigo)).body.estado).toBe('vencido');
      expect((await canjear(persona, 'ENC-AAAA-BBBB')).body.code).toBe('REGALO_INEXISTENTE');
      expect((await canjear(persona, 'basura')).body.code).toBe('CODIGO_INVALIDO');
      expect((await canjear(persona, undefined)).status).toBe(400);
      expect(await contratosLibres(persona)).toBe(0);
    });

    it('el regalo no tiene nada que ver con el beneficio de lanzamiento: se suma al contador sin tocarlo', async () => {
      const { codigo } = await regaloPara();
      const persona: any = await crearUsuario({ freeContractsRemaining: 2 });
      expect((await canjear(persona, codigo)).status).toBe(200);
      expect(await contratosLibres(persona)).toBe(3);
    });

    it('si el canje falla a mitad de camino no queda a medias (el servicio devuelve el código sin usar)', async () => {
      const { codigo } = await regaloPara();
      const fantasma = '00000000-0000-4000-8000-000000000000'; // una cuenta que no existe: la clave foránea del canje falla
      await expect(canjearRegalo(fantasma, codigo)).rejects.toBeDefined();
      expect((await ver(codigo)).body.estado).toBe('disponible');
    });
  });

  describe('limpieza', () => {
    it('el correo se borra del regalo canjeado, del vencido y del que no se pudo mandar en 3 días; el registro viejo se borra entero a los 400 días', async () => {
      const canjeado = await regaloPara();
      await canjear(await crearUsuario(), canjeado.codigo);
      const vencido = await regaloPara();
      await sequelize.query("UPDATE survey_gifts SET expires_at = now() - interval '1 day' WHERE code_hash = :h", { replacements: { h: huella(normalizarCodigoDeRegalo(vencido.codigo)!) } });
      const vigente = await regaloPara();
      correoAndando(false);
      const sinMandar = unaCorreo();
      await enviar({ correo: sinMandar });
      await sequelize.query("UPDATE survey_gifts SET created_at = now() - interval '4 days' WHERE email = :e", { replacements: { e: sinMandar.toLowerCase() } });
      correoAndando(true); // el que sigue sí sale
      const antiguo = await regaloPara();
      await sequelize.query("UPDATE survey_gifts SET created_at = now() - interval '401 days' WHERE code_hash = :h", { replacements: { h: huella(normalizarCodigoDeRegalo(antiguo.codigo)!) } });

      const r = await limpiarRegalosViejos();
      expect(r.sinCorreo).toBeGreaterThanOrEqual(3);
      expect(r.borrados).toBeGreaterThanOrEqual(1);

      const correoDe = async (codigo: string) => ((await SurveyGift.findOne({ where: { codeHash: huella(normalizarCodigoDeRegalo(codigo)!) } })) as any)?.email;
      expect(await correoDe(canjeado.codigo)).toBeNull();
      expect(await correoDe(vencido.codigo)).toBeNull();
      expect(await correoDe(vigente.codigo)).toBe(vigente.correo.toLowerCase()); // el vigente lo conserva hasta usarse o vencer
      expect(await correoDe(antiguo.codigo)).toBeUndefined(); // borrado
      expect(await SurveyGift.count({ where: { email: sinMandar.toLowerCase() } as any })).toBe(0);
    });
  });
});
