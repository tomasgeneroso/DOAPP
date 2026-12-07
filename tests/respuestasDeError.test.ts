import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import request from 'supertest';
import express from 'express';
import { readFileSync } from 'fs';
import { join } from 'path';
import { mensajeDeError, mensajeSegunEstado, motivoDelCuerpo, MENSAJE_SIN_CONEXION } from '../shared/errores/mensajesPorEstado.js';
import { respuestasDeError } from '../server/middleware/respuestasDeError.js';
import { errorHandler, ErrorResponse } from '../server/middleware/errorHandler.js';
import { normalizarRespuestaDeError, errorDeRedLegible, conTopeDeEspera, ESPERA_MAXIMA_MS, ESPERA_MAXIMA_CON_ARCHIVOS_MS } from '../client/utils/respuestasDeError.js';

/**
 * Incidente 2026-10-19: crear un trabajo con un dato inválido mostraba «Error al crear el trabajo» sin decir qué campo estaba mal, y el
 * servidor no dejaba nada en el log. Ninguna respuesta de error puede salir sin un motivo legible, ni del servidor ni de nginx/Cloudflare.
 */

describe('el texto de un error siempre existe', () => {
  it('toma el motivo del cuerpo sea cual sea la forma: message, error, errors[{msg}], errors[{message}], errors[texto]', () => {
    expect(motivoDelCuerpo({ message: 'Uno' })).toBe('Uno');
    expect(motivoDelCuerpo({ error: 'Dos' })).toBe('Dos');
    expect(motivoDelCuerpo({ error: { message: 'Tres' } })).toBe('Tres');
    expect(motivoDelCuerpo({ errors: [{ msg: 'A' }, { msg: 'B' }, { msg: 'A' }] })).toBe('A. B');
    expect(motivoDelCuerpo({ errors: [{ message: 'C' }] })).toBe('C');
    expect(motivoDelCuerpo({ errors: ['D'] })).toBe('D');
    expect(motivoDelCuerpo({ message: '   ', errors: [{ msg: 'E' }] })).toBe('E');
  });

  it('si no hay motivo, el que corresponde al estado, con el código para soporte', () => {
    expect(mensajeDeError({}, 413)).toContain('demasiado grandes');
    expect(mensajeDeError(null, 502)).toContain('no está disponible');
    expect(mensajeSegunEstado(418)).toContain('(error 418)');
    expect(mensajeSegunEstado(599)).toContain('Algo falló en el servidor');
    expect(mensajeSegunEstado(499)).toContain('(error 499)');
  });
});

describe('servidor: toda respuesta de error trae message y deja registro', () => {
  let warn: jest.SpiedFunction<typeof console.warn>;
  let error: jest.SpiedFunction<typeof console.error>;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    error = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const app = () => {
    const a = express();
    a.use(express.json({ limit: '1kb' }));
    a.use(respuestasDeError);
    a.post('/validacion', (_q, r) => void r.status(400).json({ success: false, errors: [{ msg: 'El título es requerido', path: 'title' }] }));
    a.get('/solo-error', (_q, r) => void r.status(409).json({ error: 'Ya existe' }));
    a.get('/vacio', (_q, r) => void r.status(500).json({}));
    a.get('/con-mensaje', (_q, r) => void r.status(403).json({ success: false, code: 'X', message: 'No podés', extra: 1 }));
    a.get('/ok', (_q, r) => void r.json({ success: true, data: [1] }));
    a.get('/no-encontrado', (_q, r) => void r.status(404).json({ success: false }));
    a.get('/lanza', () => {
      throw new Error('boom');
    });
    a.post('/json', (_q, r) => void r.json({ ok: true }));
    // Como tantas rutas: atrapan el error de la base y responden 500 con su texto.
    a.get('/usuarios/:id', (q, r) => void r.status(500).json({ success: false, message: `invalid input syntax for type uuid: "${q.params.id}"` }));
    a.get('/dato-roto', (_q, r) => void r.status(500).json({ success: false, message: 'invalid input syntax for type uuid: "abc"' }));
    a.use(errorHandler);
    return a;
  };

  it('un id de la dirección que no es un id (GET /usuarios/*) es 404 sin texto técnico ni línea de error; un id roto que NO vino de la dirección sigue siendo 500', async () => {
    for (const id of ['*', 'abc', '%20x']) {
      const r = await request(app()).get(`/usuarios/${id}`);
      expect([r.status, r.body.code]).toEqual([404, 'ID_NO_VALIDO']);
      expect(r.body.message).not.toMatch(/invalid input/);
    }
    expect(error.mock.calls.filter((c) => String(c[0]).startsWith('[HTTP 500]'))).toHaveLength(0);
    const roto = await request(app()).get('/dato-roto');
    expect(roto.status).toBe(500);
    expect(roto.body.message).not.toMatch(/invalid input/); // el texto técnico igual no sale
    expect(String(error.mock.calls[error.mock.calls.length - 1]?.[0])).toMatch(/\[HTTP 500\] GET \/dato-roto/);
  });

  it('una validación sin message recibe el motivo de la lista errors (y conserva errors)', async () => {
    const r = await request(app()).post('/validacion').send({});
    expect(r.status).toBe(400);
    expect(r.body.message).toBe('El título es requerido');
    expect(r.body.errors).toHaveLength(1);
    expect(r.body.success).toBe(false);
  });

  it('un {error:"…"} pasa a message; un cuerpo vacío recibe el texto del estado', async () => {
    expect((await request(app()).get('/solo-error')).body.message).toBe('Ya existe');
    const v = await request(app()).get('/vacio');
    expect(v.status).toBe(500);
    expect(v.body.message).toContain('Algo falló en el servidor');
    expect(v.body.success).toBe(false);
  });

  it('lo que ya trae message no se toca, y las respuestas buenas tampoco', async () => {
    const c = await request(app()).get('/con-mensaje');
    expect(c.body).toEqual({ success: false, code: 'X', message: 'No podés', extra: 1 });
    const ok = await request(app()).get('/ok');
    expect(ok.body).toEqual({ success: true, data: [1] });
  });

  it('un 5xx deja una línea en el log con la ruta, el código de estado y el motivo; un 4xx (error de tipeo del usuario) NO', async () => {
    await request(app()).post('/validacion').send({});
    expect(warn.mock.calls.filter((c) => String(c[0]).startsWith('[HTTP'))).toHaveLength(0);
    await request(app()).get('/vacio');
    expect(String(error.mock.calls[0][0])).toMatch(/\[HTTP 500\] GET \/vacio/);
  });

  it('con REGISTRAR_ERRORES_DE_CLIENTE=true los 4xx vuelven al registro (para investigar un «no pasó nada»)', async () => {
    process.env.REGISTRAR_ERRORES_DE_CLIENTE = 'true';
    try {
      await request(app()).post('/validacion').send({});
      expect(String(warn.mock.calls[0][0])).toMatch(/\[HTTP 400\] POST \/validacion — El título es requerido/);
    } finally {
      delete process.env.REGISTRAR_ERRORES_DE_CLIENTE;
    }
  });

  it('un pedido lento (más del umbral) deja una línea [LENTO] con la ruta sin la consulta y el tiempo', async () => {
    process.env.UMBRAL_DE_RESPUESTA_LENTA_MS = '20';
    try {
      const a = express();
      a.use(respuestasDeError);
      a.get('/despacio', (_q, r) => void setTimeout(() => r.json({ success: true }), 60));
      await request(a).get('/despacio?token=secreto');
      const lineas = warn.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith('[LENTO]'));
      expect(lineas).toHaveLength(1);
      expect(lineas[0]).toMatch(/\[LENTO\] GET \/despacio → 200 en \d+ ms/);
      expect(lineas[0]).not.toContain('secreto');
    } finally {
      delete process.env.UMBRAL_DE_RESPUESTA_LENTA_MS;
    }
  });

  it('no llena el log con lo corriente (404 y 401) y no repite lo que el manejador global ya registró', async () => {
    await request(app()).get('/no-encontrado');
    expect(warn).not.toHaveBeenCalled();
    await request(app()).get('/lanza');
    expect(error.mock.calls.filter((c) => String(c[0]).startsWith('[HTTP 500]'))).toHaveLength(0);
  });

  it('un JSON mal formado o demasiado grande se explica en español, no «Unexpected token» ni un 500', async () => {
    const malo = await request(app()).post('/json').set('Content-Type', 'application/json').send('{"a": ');
    expect(malo.status).toBe(400);
    expect(malo.body.message).toContain('formato válido');
    const grande = await request(app()).post('/json').send({ x: 'a'.repeat(5000) });
    expect(grande.status).toBe(413);
    expect(grande.body.message).toContain('demasiado grandes');
  });

  it('la respuesta ErrorResponse del manejador global conserva su mensaje', () => {
    expect(new ErrorResponse('hola', 418).statusCode).toBe(418);
  });

  it('está montado en el servidor ANTES de las rutas, para alcanzarlas todas', () => {
    const idx = readFileSync(join(process.cwd(), 'server/index.ts'), 'utf8');
    const mont = idx.indexOf('app.use(respuestasDeError)');
    expect(mont).toBeGreaterThan(0);
    expect(mont).toBeLessThan(idx.indexOf('app.use("/api/auth"'));
  });
});

describe('cliente: una respuesta de error siempre trae un motivo legible', () => {
  const html = (status: number) => new Response('<html><body><h1>413 Request Entity Too Large</h1></body></html>', { status, headers: { 'Content-Type': 'text/html' } });

  it('una página HTML de nginx (413, 502) se vuelve JSON con el texto del estado', async () => {
    const r = await normalizarRespuestaDeError(html(413));
    expect(r.status).toBe(413);
    const d = await r.json();
    expect(d.message).toContain('demasiado grandes');
    expect(d.message).toContain('(error 413)');
    expect(d.success).toBe(false);
    expect((await (await normalizarRespuestaDeError(html(502))).json()).message).toContain('no está disponible');
  });

  it('un JSON sin message recibe el motivo de errors; un cuerpo vacío, el del estado', async () => {
    const a = await normalizarRespuestaDeError(new Response(JSON.stringify({ success: false, errors: [{ msg: 'Fecha de inicio inválida' }] }), { status: 400 }));
    expect((await a.json()).message).toBe('Fecha de inicio inválida');
    const b = await normalizarRespuestaDeError(new Response('', { status: 500 }));
    expect((await b.json()).message).toContain('Algo falló en el servidor');
  });

  it('lo que ya trae message y las respuestas buenas pasan sin tocarse', async () => {
    const buena = new Response(JSON.stringify({ ok: 1 }), { status: 200 });
    expect(await normalizarRespuestaDeError(buena)).toBe(buena);
    const conMensaje = new Response(JSON.stringify({ message: 'No podés' }), { status: 403 });
    expect(await normalizarRespuestaDeError(conMensaje)).toBe(conMensaje);
  });

  it('un corte de red dice que no hubo conexión; una cancelación voluntaria se respeta', () => {
    expect((errorDeRedLegible(new TypeError('Failed to fetch')) as Error).message).toBe(MENSAJE_SIN_CONEXION);
    const cancelado = new DOMException('cancelado', 'AbortError');
    expect(errorDeRedLegible(cancelado)).toBe(cancelado);
  });
});

describe('un pedido que no responde nunca (antes: «enviando…» para siempre)', () => {
  it('el servidor corta a los N segundos con 503 y un mensaje claro, y deja la línea en el log', async () => {
    process.env.TIEMPO_MAXIMO_DE_RESPUESTA_MS = '60';
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const a = express();
      a.use(respuestasDeError);
      a.get('/api/colgado', () => {
        /* nunca contesta */
      });
      a.get('/api/rapido', (_q, r) => void r.json({ ok: true }));
      const r = await request(a).get('/api/colgado');
      expect(r.status).toBe(503);
      expect(r.body).toMatchObject({ success: false, code: 'TIEMPO_AGOTADO' });
      expect(r.body.message).toContain('tardó demasiado');
      expect(error.mock.calls.some((c) => String(c[0]).includes('[HTTP 503] GET /api/colgado'))).toBe(true);
      expect((await request(a).get('/api/rapido')).body).toEqual({ ok: true }); // lo que responde a tiempo no se toca
    } finally {
      delete process.env.TIEMPO_MAXIMO_DE_RESPUESTA_MS;
      jest.restoreAllMocks();
    }
  });

  it('la pantalla también deja de esperar (más tiempo si lleva archivos) y lo dice en español', () => {
    const normal = conTopeDeEspera({ method: 'POST', body: '{}' });
    expect(normal.init?.signal).toBeInstanceOf(AbortSignal);
    normal.limpiar();
    const conArchivo = conTopeDeEspera({ method: 'POST', body: new FormData() });
    expect(conArchivo.init?.signal).toBeInstanceOf(AbortSignal);
    conArchivo.limpiar();
    expect(ESPERA_MAXIMA_CON_ARCHIVOS_MS).toBeGreaterThan(ESPERA_MAXIMA_MS);
    // quien trae su propia señal (para cancelar a mano) la conserva
    const suya = new AbortController();
    expect(conTopeDeEspera({ signal: suya.signal }).init?.signal).toBe(suya.signal);
    expect((errorDeRedLegible(new DOMException('x', 'AbortError'), true) as Error).message).toContain('tardó demasiado');
  });
});

describe('registro: lo del sistema se anota aunque la respuesta sea 4xx', () => {
  it('un 4xx con el código de un problema del catálogo (saldo que no cierra, pago sin dinero...) deja línea; uno sin código, no', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const a = express();
      a.use(respuestasDeError);
      a.get('/del-sistema', (_q, r) => void r.status(409).json({ success: false, code: 'SALDO-NO-CIERRA-LIBRO', message: 'El saldo no cierra' }));
      a.get('/tipeo', (_q, r) => void r.status(400).json({ success: false, message: 'El nombre de usuario solo puede contener letras' }));
      await request(a).get('/tipeo');
      expect(error).not.toHaveBeenCalled();
      expect(warn.mock.calls.filter((c) => String(c[0]).startsWith('[HTTP'))).toHaveLength(0);
      await request(a).get('/del-sistema');
      expect(String(error.mock.calls[0][0])).toMatch(/^\[PROBLEMA DEL SISTEMA\] \[HTTP 409\] GET \/del-sistema código=SALDO-NO-CIERRA-LIBRO/);
    } finally {
      warn.mockRestore();
      error.mockRestore();
    }
  });
});
