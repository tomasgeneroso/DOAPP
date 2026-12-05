import { describe, it, expect, afterEach } from '@jest/globals';
import request from 'supertest';
import express from 'express';

/**
 * El tope general de pedidos por IP («Demasiadas solicitudes. Intenta nuevamente más tarde.») se triplica en STAGING, por ahora (pedido del dueño, 2026-12-05).
 * Producción queda en 500 cada 15 minutos. Se prueba por el comportamiento: pedido a pedido hasta que corta.
 */
import { apiLimiter, MULTIPLICADOR_DE_TOPES_EN_STAGING, TOPE_GENERAL_DE_PEDIDOS, topeSegunElEntorno } from '../server/middleware/security.js';

const APP_ENV_ORIGINAL = process.env.APP_ENV;
const NODE_ENV_ORIGINAL = process.env.NODE_ENV;
afterEach(() => {
  if (APP_ENV_ORIGINAL === undefined) delete process.env.APP_ENV;
  else process.env.APP_ENV = APP_ENV_ORIGINAL;
  process.env.NODE_ENV = NODE_ENV_ORIGINAL;
});

/** Una API mínima con solo el tope general; cada «persona» entra desde su propia IP (cabecera de proxy) para que los contadores no se mezclen. */
function api() {
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use('/api', apiLimiter);
  app.get('/api/ping', (_req, res) => res.json({ ok: true }));
  return app;
}

/** Cuántos pedidos pasan antes de que corte, y qué responde el que corta. */
async function pedidosQuePasan(app: express.Express, ip: string, hasta: number): Promise<{ pasan: number; corte?: { status: number; body: any } }> {
  let pasan = 0;
  for (let i = 0; i < hasta; i++) {
    const r = await request(app).get('/api/ping').set('X-Forwarded-For', ip);
    if (r.status === 429) return { pasan, corte: { status: r.status, body: r.body } };
    pasan++;
  }
  return { pasan };
}

describe('tope general de pedidos por IP', () => {
  it('el cálculo: el triple en staging y el valor de siempre en producción o desarrollo', () => {
    expect(MULTIPLICADOR_DE_TOPES_EN_STAGING).toBe(3);
    process.env.APP_ENV = 'staging';
    expect(topeSegunElEntorno(500)).toBe(1500);
    process.env.APP_ENV = 'production';
    expect(topeSegunElEntorno(500)).toBe(500);
    delete process.env.APP_ENV;
    process.env.NODE_ENV = 'production';
    expect(topeSegunElEntorno(500)).toBe(500);
    process.env.NODE_ENV = 'development';
    expect(topeSegunElEntorno(500)).toBe(500);
  });

  it('en producción corta en el pedido 501 con el mensaje de siempre', async () => {
    process.env.APP_ENV = 'production';
    const r = await pedidosQuePasan(api(), '203.0.113.10', TOPE_GENERAL_DE_PEDIDOS + 5);
    expect(r.pasan).toBe(TOPE_GENERAL_DE_PEDIDOS);
    expect(r.corte?.status).toBe(429);
    expect(r.corte?.body).toEqual({ success: false, message: 'Demasiadas solicitudes. Intenta nuevamente más tarde.' });
  }, 60_000);

  it('en staging deja pasar el triple (1500) y recién el 1501 corta', async () => {
    process.env.APP_ENV = 'staging';
    const r = await pedidosQuePasan(api(), '203.0.113.20', TOPE_GENERAL_DE_PEDIDOS * 3 + 5);
    expect(r.pasan).toBe(TOPE_GENERAL_DE_PEDIDOS * 3);
    expect(r.corte?.status).toBe(429);
    expect(r.corte?.body.message).toBe('Demasiadas solicitudes. Intenta nuevamente más tarde.');
  }, 120_000);
});
