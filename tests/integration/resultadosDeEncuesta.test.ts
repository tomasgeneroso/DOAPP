import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';
import { randomBytes } from 'crypto';

/**
 * Resultados de la encuesta de mercado en el panel (pedido del dueño, 2026-12-05), por la puerta pública y contra la base real.
 * Cada caso lee una VERSIÓN propia de la encuesta (9.7, 9.8, 9.9): las demás pruebas de la encuesta usan la vigente y no se pisan.
 *
 * Qué se vigila: quién puede verlos (dueño y marketing), que sean totales sin correos, que lo escrito a mano salga solo si se pide, que sin respuestas diga que no hay datos
 * (nunca un cero inventado), que los regalos se cuenten bien sin mostrar ningún correo y que la planilla venga a salvo de fórmulas.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { SurveyResponse } from '../../server/models/sql/SurveyResponse.model.js';
import { SurveyGift } from '../../server/models/sql/SurveyGift.model.js';
import { diaArgentino } from '../../shared/fechas/zonaArgentina.js';
import { VERSION_DE_LA_ENCUESTA } from '../../shared/encuesta/preguntas.js';
import { MINIMO_DE_RESPUESTAS } from '../../shared/encuesta/resumen.js';
import { crearUsuario } from '../helpers/fixtures.js';

const SECRETO = process.env.JWT_SECRET || 'test-secret';
const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, SECRETO)}` });
const DIA = 86_400_000;
const huellaFalsa = () => randomBytes(32).toString('hex');

describe('resultados de la encuesta en el panel', () => {
  let app: Express;
  let marketing: any;
  const regalosCreados: string[] = [];

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/encuesta', (await import('../../server/routes/admin/encuesta.js')).default);
    marketing = await crearUsuario({ adminRole: 'marketing' });
    await SurveyResponse.destroy({ where: { surveyVersion: ['9.7', '9.8', '9.9'] } });
  });

  afterAll(async () => {
    await SurveyResponse.destroy({ where: { surveyVersion: ['9.7', '9.8', '9.9'] } });
    if (regalosCreados.length) await SurveyGift.destroy({ where: { id: regalosCreados } });
  });

  const leer = (consulta = '') => request(app).get(`/api/admin/encuesta${consulta}`).set(como(marketing));
  const pregunta = (cuerpo: any, id: string) => cuerpo.data.resumen.preguntas.find((p: any) => p.id === id);

  describe('quién puede verlos', () => {
    it('solo el dueño y marketing, también la planilla; sin sesión, nadie', async () => {
      for (const ruta of ['/api/admin/encuesta', '/api/admin/encuesta/csv']) {
        for (const [rol, estado] of [['owner', 200], ['marketing', 200], ['super_admin', 403], ['admin', 403], ['support', 403], [null, 403]] as const) {
          const u: any = await crearUsuario({ adminRole: rol });
          const r = await request(app).get(`${ruta}?version=9.7`).set(como(u));
          expect([ruta, rol, r.status]).toEqual([ruta, rol, estado]);
        }
        expect((await request(app).get(ruta)).status).toBe(401);
      }
    });
  });

  describe('lo que se lee', () => {
    it('sin respuestas dice que no hay datos: ninguna pregunta aparece contestada y no se inventa nada', async () => {
      const r = await leer('?version=9.8');
      expect(r.status).toBe(200);
      expect(r.headers['cache-control']).toContain('no-store');
      expect(r.body.data.version).toBe('9.8');
      expect(r.body.data.resumen.total).toBe(0);
      expect(r.body.data.resumen.aviso).toMatch(/Todavía no hay respuestas/);
      expect(r.body.data.resumen.preguntas.length).toBeGreaterThan(10);
      expect(r.body.data.resumen.preguntas.every((p: any) => p.contestaron === 0)).toBe(true);
      expect(r.body.data.porDia).toEqual([]);
    });

    it('con pocas respuestas cuenta cada opción sobre quienes contestaron y avisa «pocos datos»', async () => {
      const hoy = new Date();
      const dia = (n: number) => diaArgentino(new Date(hoy.getTime() - n * DIA));
      await SurveyResponse.bulkCreate([
        { surveyVersion: '9.9', day: dia(0), answers: { edad: '25 a 34', comentario: 'Me gustaría poder pagar con transferencia' } },
        { surveyVersion: '9.9', day: dia(0), answers: { edad: '25 a 34' } },
        { surveyVersion: '9.9', day: dia(2), answers: { edad: '18 a 24', comentario: '=HYPERLINK("https://sitio-malo.example","clic")' } },
      ] as any);
      const r = await leer('?version=9.9');
      const resumen = r.body.data.resumen;
      expect(resumen.total).toBe(3);
      expect(resumen.pocosDatos).toBe(true);
      expect(resumen.aviso).toContain(`menos de ${MINIMO_DE_RESPUESTAS}`);
      const edad = pregunta(r.body, 'edad');
      expect(edad.contestaron).toBe(3);
      expect(edad.opciones.find((o: any) => o.opcion === '25 a 34')).toEqual({ opcion: '25 a 34', cantidad: 2, porcentaje: 66.7 });
      expect(edad.opciones.find((o: any) => o.opcion === '18 a 24').cantidad).toBe(1);
      expect(pregunta(r.body, 'comentario').contestaron).toBe(2);
      expect(r.body.data.porDia).toEqual([{ dia: dia(0), cantidad: 2 }, { dia: dia(2), cantidad: 1 }]);
    });

    it('lo escrito a mano sale solo si se pide', async () => {
      const sin = await leer('?version=9.9');
      expect(pregunta(sin.body, 'comentario').textos).toBeUndefined();
      expect(JSON.stringify(sin.body)).not.toContain('transferencia');
      const con = await leer('?version=9.9&textos=1');
      expect(pregunta(con.body, 'comentario').textos).toEqual(expect.arrayContaining(['Me gustaría poder pagar con transferencia']));
    });

    it('una versión mal escrita no abre nada raro: se lee la vigente', async () => {
      const r = await leer('?version=../../etc/passwd');
      expect(r.status).toBe(200);
      expect(r.body.data.version).toBe(VERSION_DE_LA_ENCUESTA);
      expect(r.body.data.versiones).toContain(VERSION_DE_LA_ENCUESTA);
      expect(r.body.data.versiones).toContain('9.9');
    });
  });

  describe('los regalos', () => {
    it('se cuentan por situación y no sale ningún correo, ni en los totales ni en la planilla', async () => {
      const antes = (await leer('?version=9.7')).body.data.regalos;
      const quien: any = await crearUsuario();
      const ahora = Date.now();
      const crear = async (c: Partial<Record<string, unknown>>) => {
        const g: any = await SurveyGift.create({ emailKey: huellaFalsa(), codeHash: huellaFalsa(), expiresAt: new Date(ahora + 90 * DIA), ...c } as any);
        regalosCreados.push(g.id);
      };
      await crear({ email: 'enviado-secreto@example.com', sentAt: new Date(ahora) });
      await crear({ email: 'sin-enviar-secreto@example.com', sentAt: null });
      await crear({ email: null, sentAt: new Date(ahora), redeemedAt: new Date(ahora), redeemedBy: quien.id });
      await crear({ email: 'vencido-secreto@example.com', sentAt: new Date(ahora - 100 * DIA), expiresAt: new Date(ahora - DIA) });

      const r = await leer('?version=9.7&textos=1');
      const despues = r.body.data.regalos;
      expect({
        pedidos: despues.pedidos - antes.pedidos,
        enviados: despues.enviados - antes.enviados,
        sinEnviar: despues.sinEnviar - antes.sinEnviar,
        canjeados: despues.canjeados - antes.canjeados,
        vencidos: despues.vencidos - antes.vencidos,
      }).toEqual({ pedidos: 4, enviados: 3, sinEnviar: 1, canjeados: 1, vencidos: 1 });

      const texto = JSON.stringify(r.body);
      expect(texto).not.toMatch(/secreto@example\.com/);
      expect(texto).not.toMatch(/"email"|"emailKey"|"codeHash"/);
      const csv = await request(app).get('/api/admin/encuesta/csv?version=9.9').set(como(marketing));
      expect(csv.text).not.toMatch(/secreto@example\.com/);
    });
  });

  describe('la planilla', () => {
    it('trae una fila por respuesta, con el nombre del archivo, y neutraliza las fórmulas', async () => {
      const r = await request(app).get('/api/admin/encuesta/csv?version=9.9').set(como(marketing));
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toContain('text/csv');
      expect(r.headers['content-disposition']).toContain('attachment; filename="encuesta-9.9.csv"');
      const lineas = r.text.replace(/^\uFEFF/, '').split('\n');
      expect(lineas[0].startsWith('dia,version,edad')).toBe(true);
      expect(lineas).toHaveLength(1 + 3);
      // ninguna celda empieza con una fórmula: la que escribió «=HYPERLINK(…)» queda con una comilla delante
      expect(r.text).not.toMatch(/(^|,)"?=HYPERLINK/m);
      expect(r.text).toContain(`"'=HYPERLINK(`);
    });
  });
});
