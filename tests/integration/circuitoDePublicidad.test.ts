import { describe, it, expect, beforeAll, afterAll, beforeEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Publicidad, el circuito completo (pedido del dueño, 2026-11-29: «completá lo de publicidad que falta»). Antes no había paso para pagar un aviso, así que ninguno
 * se podía aprobar. Ahora: se carga → el equipo lo revisa → aprobado, se paga → con el pago confirmado se publica. Se prueba por las rutas, con la base real,
 * por cada situación y con el tiempo corrido; y que nada se muestre sin la plata adentro.
 */
const mockObtenerPago = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('../../server/services/mercadopago.js', () => ({
  __esModule: true,
  default: {
    createPayment: async () => ({ paymentId: `pref-aviso-${Math.random().toString(36).slice(2, 10)}`, checkoutUrl: 'https://mp.test/checkout' }),
    getPayment: (...a: unknown[]) => mockObtenerPago(...a),
  },
}));
jest.mock('../../server/services/currencyExchange.js', () => ({
  __esModule: true,
  describirCotizacion: (q: unknown) => q,
  default: {
    convertEURtoARS: async (n: number) => n * 3000,
    getEURtoARSRate: async () => 3000,
    getQuotedEURRate: async () => ({ rate: 3000 }),
    getUSDtoARSRate: async () => 1000,
    convertUSDtoARS: async (n: number) => n * 1000,
  },
}));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/email.js', () => ({
  __esModule: true,
  default: new Proxy({}, { get: () => async () => true }),
}));

import { Advertisement } from '../../server/models/sql/Advertisement.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { User } from '../../server/models/sql/User.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { vencerAvisos } from '../../server/services/publicidadPagada.js';
import { olvidarAvisosEnCache } from '../../server/services/advertisementService.js';
import { precioDeLaDuracion } from '../../shared/publicidad/avisos.js';
import { TIPOS_QUE_CONFIRMA_EL_RETORNO } from '../../server/services/pagoMercadoPago.js';
import { crearUsuario } from '../helpers/fixtures.js';

const UN_DIA = 24 * 60 * 60 * 1000;

describe('publicidad: cargar, aprobar, pagar y publicar', () => {
  let app: Express;
  let anunciante: any;
  let otra: any;
  let sinCorreo: any;
  let marketing: any;
  let dueno: any;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  const datos = (extra: Record<string, unknown> = {}) => ({
    title: 'Ferretería del barrio',
    description: 'Todo para tu obra, envíos en el día',
    imageUrl: 'https://example.com/a.png',
    targetUrl: 'https://example.com/ofertas',
    adType: 'model3',
    startDate: new Date(Date.now() + 2 * UN_DIA).toISOString(),
    endDate: new Date(Date.now() + 62 * UN_DIA).toISOString(),
    ...extra,
  });
  const cargar = async (quien: any = anunciante, extra: Record<string, unknown> = {}) => {
    const r = await request(app).post('/api/advertisements').set(con(quien)).send(datos(extra));
    expect([r.status, r.body.message]).toEqual([201, expect.any(String)]);
    return String(r.body.data.id);
  };
  const aprobar = (id: string, quien: any = marketing) => request(app).post(`/api/admin/advertisements/${id}/approve`).set(con(quien));
  const pagar = (id: string, quien: any = anunciante) => request(app).post(`/api/advertisements/${id}/pay`).set(con(quien));
  const mio = async (id: string, quien: any = anunciante) => (await request(app).get(`/api/advertisements/${id}`).set(con(quien))).body.data;
  const fila = async (id: string): Promise<any> => Advertisement.findByPk(id);
  const seMuestra = async (id: string) => {
    olvidarAvisosEnCache();
    const r = await request(app).get('/api/advertisements/active?placement=jobs_list');
    expect(r.status).toBe(200);
    return r.body.data.find((a: any) => a.id === id) || null;
  };
  let numeroMp = 7000000;
  const confirmar = async (orden: any, quien: any = anunciante, respuestaDeMp: Record<string, unknown> = {}) => {
    const monto = Number(((await Payment.findByPk(orden.paymentId)) as any).amount);
    mockObtenerPago.mockResolvedValue({ status: 'approved', status_detail: 'accredited', transaction_amount: monto, currency_id: 'ARS', metadata: {}, ...respuestaDeMp });
    numeroMp += 1;
    return request(app).post('/api/payments/capture-order').set(con(quien)).send({ preference_id: orden.preferenceId, paymentId: String(numeroMp) });
  };
  const avisosA = async (u: any, titulo: string) => Notification.count({ where: { recipientId: u.id, title: titulo } as any });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/payments', (await import('../../server/routes/payments.js')).default);
    app.use('/api/advertisements', (await import('../../server/routes/advertisements.js')).default);
    app.use('/api/admin/advertisements', (await import('../../server/routes/admin/advertisements.js')).default);
    app.use('/api/admin/payments', (await import('../../server/routes/admin/payments.js')).default);
    app.use('/api/profile-promotion', (await import('../../server/routes/profilePromotion.js')).default);
    anunciante = await crearUsuario({ role: 'client', name: 'Persona Que Anuncia' });
    otra = await crearUsuario({ role: 'client' });
    sinCorreo = await crearUsuario({ role: 'client', isVerified: false } as any);
    marketing = await crearUsuario({ adminRole: 'marketing' } as any);
    dueno = await crearUsuario({ adminRole: 'owner' } as any);
  });

  beforeEach(async () => {
    // Cada caso arranca sin avisos pendientes de la misma persona (hay un tope de avisos sin pagar).
    await Advertisement.destroy({ where: { advertiserId: [anunciante.id, otra.id] } as any });
    mockObtenerPago.mockReset();
  });

  afterAll(async () => {
    try {
      const ids = [anunciante, otra, sinCorreo, marketing, dueno].map((u) => u.id);
      await Advertisement.destroy({ where: { advertiserId: ids } as any });
      await Notification.destroy({ where: { recipientId: ids } as any });
      await Payment.destroy({ where: { payerId: ids } as any });
      await User.destroy({ where: { id: ids } as any, force: true });
    } catch { /* la limpieza no hace fallar la prueba */ }
  });

  describe('cargar', () => {
    it('queda en revisión, sin pago y sin mostrarse; el equipo se entera', async () => {
      const id = await cargar();
      expect(await mio(id)).toMatchObject({ estado: 'en_revision', meses: 2, duracion: { unidad: 'mes', cantidad: 2, dias: 60, etiqueta: '2 meses' }, pagado: false, acciones: { editar: true, pagar: false, eliminar: true } });
      expect(await seMuestra(id)).toBeNull();
      expect(await avisosA(marketing, 'Aviso nuevo para revisar')).toBeGreaterThan(0);
    });

    it.each([
      ['con la imagen sin https', { imageUrl: 'http://example.com/a.png' }],
      ['con un enlace de código', { targetUrl: 'javascript:alert(1)' }],
      ['con fecha de inicio pasada', { startDate: new Date(Date.now() - 3 * UN_DIA).toISOString() }],
      ['por más de 12 meses', { endDate: new Date(Date.now() + 500 * UN_DIA).toISOString() }],
      ['con el formato de promoción de perfil', { adType: 'profile' }],
    ])('no se puede %s', async (_caso, extra) => {
      expect((await request(app).post('/api/advertisements').set(con(anunciante)).send(datos(extra))).status).toBe(400);
    });

    it('sin el correo confirmado no se puede', async () => {
      const r = await request(app).post('/api/advertisements').set(con(sinCorreo)).send(datos());
      expect([r.status, r.body.code]).toEqual([403, 'EMAIL_REQUIRED']);
    });

    it('al editar tampoco entra una dirección insegura, y un aviso ajeno ni se ve ni se toca', async () => {
      const id = await cargar();
      expect((await request(app).put(`/api/advertisements/${id}`).set(con(anunciante)).send({ targetUrl: 'javascript:alert(1)' })).status).toBe(400);
      expect((await request(app).put(`/api/advertisements/${id}`).set(con(anunciante)).send({ imageUrl: 'data:image/svg+xml,<svg/>' })).status).toBe(400);
      expect((await request(app).put(`/api/advertisements/${id}`).set(con(anunciante)).send({ title: 'Ferretería nueva' })).status).toBe(200);
      expect((await request(app).get(`/api/advertisements/${id}`)).status).toBe(401);
      expect((await request(app).get(`/api/advertisements/${id}`).set(con(otra))).status).toBe(404);
      expect((await request(app).put(`/api/advertisements/${id}`).set(con(otra)).send({ title: 'x' })).status).toBe(404);
      expect((await pagar(id, otra)).status).toBe(404);
      const delEquipo = await request(app).get(`/api/advertisements/${id}`).set(con(marketing));
      expect(delEquipo.status).toBe(200);
      expect(JSON.stringify(delEquipo.body)).not.toContain(anunciante.email);
    });
  });

  describe('aprobar y pagar', () => {
    it('sin aprobar no se paga', async () => {
      const id = await cargar();
      const r = await pagar(id);
      expect([r.status, r.body.code]).toEqual([409, 'ACCION_NO_DISPONIBLE']);
      expect(await Payment.count({ where: { payerId: anunciante.id, paymentType: 'advertisement' } as any })).toBe(0);
    });

    it('aprobado queda esperando el pago (con aviso a quien anuncia), sigue sin mostrarse y ya no se edita; aprobar dos veces no repite nada', async () => {
      const id = await cargar();
      const antes = await avisosA(anunciante, 'Aprobamos tu aviso: falta el pago');
      const r = await aprobar(id);
      expect([r.status, r.body.data.estado]).toEqual([200, 'esperando_pago']);
      expect((await aprobar(id)).status).toBe(409);
      expect(await avisosA(anunciante, 'Aprobamos tu aviso: falta el pago')).toBe(antes + 1);
      expect(await mio(id)).toMatchObject({ estado: 'esperando_pago', acciones: { pagar: true, editar: false, eliminar: true } });
      expect((await request(app).put(`/api/advertisements/${id}`).set(con(anunciante)).send({ title: 'Otro' })).status).toBe(409);
      expect(await seMuestra(id)).toBeNull();
    });

    it('el monto lo pone el servidor (precio + IVA + procesamiento); confirmado el pago se publica por los meses comprados y repetir no hace nada', async () => {
      const id = await cargar(anunciante, { startDate: new Date().toISOString(), endDate: new Date(Date.now() + 60 * UN_DIA).toISOString() });
      await aprobar(id);
      const orden = (await pagar(id)).body.data;
      // 20 USD por mes × 2 meses × $1000 = $40.000 netos.
      expect(orden.neto).toBe(40000);
      expect(orden.desglose.iva).toBeCloseTo(8400, 2);
      expect(orden.totalArs).toBeCloseTo(orden.desglose.neto + orden.desglose.iva + orden.desglose.procesamiento + orden.desglose.ivaProcesamiento, 2);
      expect(orden.totalArs).toBeGreaterThan(48400);
      const pago: any = await Payment.findByPk(orden.paymentId);
      expect([pago.paymentType, pago.status, Number(pago.amount)]).toEqual(['advertisement', 'pending', orden.totalArs]);
      expect(await seMuestra(id)).toBeNull();

      const captura = await confirmar(orden);
      expect([captura.status, captura.body.data.advertisementActivated]).toEqual([200, true]);
      const aviso = await fila(id);
      expect([aviso.status, aviso.paymentStatus, Number(aviso.totalPrice)]).toEqual(['active', 'paid', 40000]);
      expect(new Date(aviso.endDate).getTime() - new Date(aviso.startDate).getTime()).toBe(60 * UN_DIA);
      const publico = await seMuestra(id);
      expect(Object.keys(publico).sort()).toEqual(['adType', 'description', 'id', 'imageUrl', 'placement', 'priority', 'targetUrl', 'title']);
      expect(await mio(id)).toMatchObject({ estado: 'publicado', acciones: { pagar: false, eliminar: false, pausar: true } });

      const avisosAntes = await avisosA(anunciante, 'Tu aviso está publicado');
      const otraVez = await confirmar(orden);
      expect(otraVez.body.data.alreadyProcessed).toBe(true);
      expect(await avisosA(anunciante, 'Tu aviso está publicado')).toBe(avisosAntes);
    });

    // Por día, por semana o por mes (pedido del dueño, 2026-12-11): el precio de lista es el del mes (20 USD × $1000 = $20.000) y el mes es lo más barato por día.
    describe('por día, por semana o por mes', () => {
      it('la lista de precios dice cuánto sale por mes, por semana y por día, y el mes es lo más barato por día', async () => {
        const r = await request(app).get('/api/advertisements/pricing');
        expect(r.status).toBe(200);
        const { model3 } = r.body.data.basePricing;
        expect(model3).toEqual({ pricePerMonth: 20000, pricePerWeek: precioDeLaDuracion(20000, 'semana', 1), pricePerDay: precioDeLaDuracion(20000, 'dia', 1) });
        expect(model3.pricePerMonth / 30).toBeLessThan(model3.pricePerWeek / 7);
        expect(model3.pricePerWeek / 7).toBeLessThan(model3.pricePerDay);
      });

      it('el precio de una duración se pide con la unidad y la cantidad (y por meses sigue valiendo)', async () => {
        const consulta = async (q: string) => (await request(app).get(`/api/advertisements/pricing?adType=model3&${q}`));
        expect((await consulta('unidad=dia&cantidad=3')).body.data).toMatchObject({ unidad: 'dia', cantidad: 3, dias: 3, etiqueta: '3 días', totalPrice: precioDeLaDuracion(20000, 'dia', 3) });
        expect((await consulta('unidad=semana&cantidad=2')).body.data).toMatchObject({ unidad: 'semana', cantidad: 2, dias: 14, etiqueta: '2 semanas', totalPrice: precioDeLaDuracion(20000, 'semana', 2) });
        expect((await consulta('unidad=mes&cantidad=2')).body.data).toMatchObject({ unidad: 'mes', cantidad: 2, dias: 60, totalPrice: 40000 });
        expect((await consulta('durationMonths=2')).body.data).toMatchObject({ unidad: 'mes', cantidad: 2, totalPrice: 40000 });
      });

      it.each([
        ['más días que los que convienen (5 días salen más que una semana)', 'unidad=dia&cantidad=5'],
        ['más semanas que las que convienen (4 semanas salen más que un mes)', 'unidad=semana&cantidad=4'],
        ['más de 12 meses', 'unidad=mes&cantidad=13'],
        ['una unidad que no existe', 'unidad=hora&cantidad=3'],
        ['cero', 'unidad=dia&cantidad=0'],
      ])('no se pide el precio de %s', async (_caso, q) => {
        expect((await request(app).get(`/api/advertisements/pricing?adType=model3&${q}`)).status).toBe(400);
      });

      it.each([
        ['3 días', 'dia', 3, 3],
        ['2 semanas', 'semana', 2, 14],
        ['1 día', 'dia', 1, 1],
      ] as const)('un aviso de %s: queda cargado con su duración, se cobra eso y se publica por esos días', async (etiqueta, unidad, cantidad, dias) => {
        const inicio = new Date();
        const id = await cargar(anunciante, { startDate: inicio.toISOString(), endDate: new Date(inicio.getTime() + dias * UN_DIA).toISOString() });
        expect(await mio(id)).toMatchObject({ duracion: { unidad, cantidad, dias, etiqueta }, totalPrice: precioDeLaDuracion(20000, unidad, cantidad) });
        await aprobar(id);
        const orden = (await pagar(id)).body.data;
        expect(orden.neto).toBe(precioDeLaDuracion(20000, unidad, cantidad));
        expect(orden.duracion).toMatchObject({ unidad, cantidad, etiqueta });
        expect(orden.neto).toBeLessThan(20000);
        const pago: any = await Payment.findByPk(orden.paymentId);
        expect(pago.description).toContain(`Publicidad en DOAPP: ${etiqueta}`);
        expect(pago.metadata.duracion).toEqual({ unidad, cantidad, dias });
        expect((await confirmar(orden)).body.data.advertisementActivated).toBe(true);
        const aviso = await fila(id);
        expect(new Date(aviso.endDate).getTime() - new Date(aviso.startDate).getTime()).toBe(dias * UN_DIA);
        expect(Number(aviso.pricePerDay)).toBe(Math.round(precioDeLaDuracion(20000, unidad, cantidad) / dias));
        expect(await seMuestra(id)).not.toBeNull();
      });

      it('comprar más tiempo nunca sale más caro que comprar menos: lo máximo de cada unidad cuesta menos que la unidad siguiente', async () => {
        const dia = (await request(app).get('/api/advertisements/pricing?adType=model3&unidad=dia&cantidad=4')).body.data.totalPrice;
        const semana = (await request(app).get('/api/advertisements/pricing?adType=model3&unidad=semana&cantidad=1')).body.data.totalPrice;
        const semanas = (await request(app).get('/api/advertisements/pricing?adType=model3&unidad=semana&cantidad=3')).body.data.totalPrice;
        const mes = (await request(app).get('/api/advertisements/pricing?adType=model3&unidad=mes&cantidad=1')).body.data.totalPrice;
        expect(dia).toBeLessThanOrEqual(semana);
        expect(semanas).toBeLessThanOrEqual(mes);
      });
    });

    it('con el tiempo corrido: si el pago llega semanas después de la fecha pedida, se muestra desde ese día y por todo lo comprado', async () => {
      const id = await cargar();
      await aprobar(id);
      await Advertisement.update({ startDate: new Date(Date.now() - 45 * UN_DIA), endDate: new Date(Date.now() - 15 * UN_DIA) } as any, { where: { id } as any });
      const orden = (await pagar(id)).body.data;
      expect((await confirmar(orden)).body.data.advertisementActivated).toBe(true);
      const aviso = await fila(id);
      expect(Math.abs(new Date(aviso.startDate).getTime() - Date.now())).toBeLessThan(60_000);
      expect(new Date(aviso.endDate).getTime() - new Date(aviso.startDate).getTime()).toBe(30 * UN_DIA);
      expect(await seMuestra(id)).not.toBeNull();
    });

    it('con fecha futura queda «pagado, por empezar» y todavía no se muestra', async () => {
      const id = await cargar(anunciante, { startDate: new Date(Date.now() + 20 * UN_DIA).toISOString(), endDate: new Date(Date.now() + 50 * UN_DIA).toISOString() });
      await aprobar(id);
      await confirmar((await pagar(id)).body.data);
      expect(await mio(id)).toMatchObject({ estado: 'programado', acciones: { pausar: false, eliminar: false } });
      expect(await seMuestra(id)).toBeNull();
    });

    it('un pago que Mercado Pago todavía no aprobó no publica nada y no se ofrece pagar de nuevo', async () => {
      const id = await cargar();
      await aprobar(id);
      const orden = (await pagar(id)).body.data;
      const captura = await confirmar(orden, anunciante, { status: 'pending', status_detail: 'pending_waiting_payment' });
      expect(captura.status).toBe(409);
      expect(await mio(id)).toMatchObject({ estado: 'pago_en_revision', acciones: { pagar: false } });
      expect((await pagar(id)).status).toBe(409);
      expect((await fila(id)).paymentStatus).toBe('pending');
      expect(await seMuestra(id)).toBeNull();
    });

    it('si Mercado Pago informa otro monto, queda en revisión; al aprobar el pago el equipo, el aviso se publica', async () => {
      const id = await cargar(anunciante, { startDate: new Date().toISOString() , endDate: new Date(Date.now() + 30 * UN_DIA).toISOString() });
      await aprobar(id);
      const orden = (await pagar(id)).body.data;
      const captura = await confirmar(orden, anunciante, { transaction_amount: 1 });
      expect(captura.body.code).toBe('PAYMENT_UNDER_REVIEW');
      expect(await mio(id)).toMatchObject({ estado: 'pago_en_revision', acciones: { pagar: false } });

      const monto = Number(((await Payment.findByPk(orden.paymentId)) as any).amount);
      mockObtenerPago.mockResolvedValue({ status: 'approved', status_detail: 'accredited', transaction_amount: monto, currency_id: 'ARS', metadata: {} });
      const aprobado = await request(app).post(`/api/admin/payments/${orden.paymentId}/approve`).set(con(dueno)).send({});
      expect([aprobado.status, aprobado.body.newStatus]).toEqual([200, 'completed']);
      expect((await fila(id)).paymentStatus).toBe('paid');
      expect(await mio(id)).toMatchObject({ estado: 'publicado' });
      expect(await seMuestra(id)).not.toBeNull();
    });
  });

  describe('plata que entra sin nada para publicar: alguien se entera siempre', () => {
    const SIN_SERVICIO = 'Publicidad cobrada sin nada para publicar';

    it('pagar dos veces el mismo aviso: el primero publica y el segundo le llega al equipo para devolver', async () => {
      const id = await cargar();
      await aprobar(id);
      const primera = (await pagar(id)).body.data;
      const segunda = (await pagar(id)).body.data;
      expect((await confirmar(primera)).body.data.advertisementActivated).toBe(true);
      const antes = await avisosA(dueno, SIN_SERVICIO);
      const r = await confirmar(segunda);
      expect([r.status, r.body.data.advertisementActivated]).toEqual([200, false]);
      expect(await avisosA(dueno, SIN_SERVICIO)).toBe(antes + 1);
      expect(await avisosA(anunciante, 'Recibimos tu pago: lo revisa el equipo')).toBeGreaterThan(0);
    });

    it.each(['lo elimina quien anuncia', 'lo rechaza el equipo'])('si después de iniciar el pago %s, no se publica y el equipo se entera', async (caso) => {
      const id = await cargar();
      await aprobar(id);
      const orden = (await pagar(id)).body.data;
      if (caso === 'lo elimina quien anuncia') expect((await request(app).delete(`/api/advertisements/${id}`).set(con(anunciante))).status).toBe(200);
      else expect((await request(app).post(`/api/admin/advertisements/${id}/reject`).set(con(marketing)).send({ reason: 'La imagen no corresponde' })).status).toBe(200);
      const antes = await avisosA(dueno, SIN_SERVICIO);
      expect((await confirmar(orden)).body.data.advertisementActivated).toBe(false);
      expect(await avisosA(dueno, SIN_SERVICIO)).toBe(antes + 1);
      expect(await seMuestra(id)).toBeNull();
    });
  });

  describe('ya publicado', () => {
    const publicado = async () => {
      const id = await cargar(anunciante, { startDate: new Date().toISOString(), endDate: new Date(Date.now() + 30 * UN_DIA).toISOString() });
      await aprobar(id);
      const orden = (await pagar(id)).body.data;
      await confirmar(orden);
      return { id, pagoId: String(orden.paymentId) };
    };

    it('la pausa lo esconde y reanudar lo vuelve a mostrar', async () => {
      const { id } = await publicado();
      expect((await request(app).post(`/api/advertisements/${id}/pause`).set(con(anunciante))).status).toBe(200);
      expect(await seMuestra(id)).toBeNull();
      expect(await mio(id)).toMatchObject({ estado: 'en_pausa', acciones: { reanudar: true, eliminar: false } });
      expect((await request(app).post(`/api/advertisements/${id}/resume`).set(con(anunciante))).status).toBe(200);
      expect(await seMuestra(id)).not.toBeNull();
    });

    it.each([['se devuelve', 'refunded', 'pago_devuelto'], ['entra en disputa', 'disputed', 'pago_en_revision']])('si el pago %s, deja de mostrarse (lo haga la puerta que lo haga)', async (_caso, estadoDelPago, estado) => {
      const { id, pagoId } = await publicado();
      await Payment.update({ status: estadoDelPago } as any, { where: { id: pagoId } as any });
      expect(await seMuestra(id)).toBeNull();
      expect(await mio(id)).toMatchObject({ estado, acciones: { pagar: false, eliminar: false } });
    });

    it('nadie lo borra; el equipo lo puede sacar de la web con un motivo, sin tocar la plata', async () => {
      const { id, pagoId } = await publicado();
      expect((await request(app).delete(`/api/advertisements/${id}`).set(con(anunciante))).status).toBe(409);
      expect((await request(app).delete(`/api/admin/advertisements/${id}`).set(con(dueno))).status).toBe(409);
      expect(await fila(id)).not.toBeNull();
      const r = await request(app).post(`/api/admin/advertisements/${id}/reject`).set(con(marketing)).send({ reason: 'La oferta ya no existe' });
      expect([r.status, r.body.data.estado]).toEqual([200, 'rechazado']);
      expect(r.body.message).toContain('Pagos');
      expect(await seMuestra(id)).toBeNull();
      expect(((await Payment.findByPk(pagoId)) as any).status).toBe('completed');
      expect(await avisosA(anunciante, 'Sacamos tu aviso de la web')).toBeGreaterThan(0);
      expect((await request(app).post(`/api/advertisements/${id}/resume`).set(con(anunciante))).status).toBe(409);
    });

    it('al cumplirse el período queda terminado y se avisa una sola vez', async () => {
      const { id } = await publicado();
      await Advertisement.update({ startDate: new Date(Date.now() - 31 * UN_DIA), endDate: new Date(Date.now() - UN_DIA) } as any, { where: { id } as any });
      const antes = await avisosA(anunciante, 'Tu aviso terminó');
      await vencerAvisos();
      await vencerAvisos();
      expect((await fila(id)).status).toBe('expired');
      expect(await avisosA(anunciante, 'Tu aviso terminó')).toBe(antes + 1);
      expect(await mio(id)).toMatchObject({ estado: 'terminado', acciones: { pausar: false, reanudar: false, eliminar: false } });
    });

    it('los totales de quien anuncia salen (antes la ruta daba error)', async () => {
      await publicado();
      const r = await request(app).get('/api/advertisements/stats/overview').set(con(anunciante));
      expect([r.status, r.body.data.totalAds, r.body.data.activeAds, r.body.data.totalSpent]).toEqual([200, 1, 1, 20000]);
    });
  });

  it('el aviso automático de Mercado Pago no procesa pagos de publicidad (los trataba como el de un contrato)', () => {
    expect(TIPOS_QUE_CONFIRMA_EL_RETORNO).toEqual(expect.arrayContaining(['advertisement', 'profile_promotion']));
  });

  /**
   * Pedido del dueño (2026-12-07): «puedo aceptar una publicidad a pesar de que no esté el pago realizado» y «no veo la publicidad de perfiles en el feed». Las
   * promociones de perfil reservadas y sin pagar aparecían en el panel como «En revisión» con «Aprobar»; aprobarlas no las publicaba (falta la plata), así que
   * tampoco salían en el inicio. Una promoción de perfil no pasa por revisión: se activa sola al pagarse.
   */
  describe('promoción de perfil reservada sin pagar', () => {
    const reservar = async (quien: any = anunciante) => {
      const inicio = new Date(Date.now() + UN_DIA);
      const a: any = await Advertisement.create({
        advertiserId: quien.id, adType: 'profile', title: quien.name, description: `Perfil de ${quien.name}`,
        status: 'pending', paymentStatus: 'pending', pricePerDay: 3000, totalPrice: 3000,
        startDate: inicio, endDate: new Date(inicio.getTime() + UN_DIA - 1),
      } as any);
      return String(a.id);
    };

    it('el panel la muestra como «Reservado, falta pagar», sin «Aprobar», y no cuenta entre los avisos para revisar', async () => {
      const antes = (await request(app).get('/api/admin/advertisements/stats/platform').set(con(marketing))).body.data.overview.pendingApproval;
      const id = await reservar();
      const lista = await request(app).get('/api/admin/advertisements?limit=100').set(con(marketing));
      expect(lista.body.data.advertisements.find((a: any) => a.id === id)).toMatchObject({ estado: 'esperando_pago', rotulo: 'Reservado, falta pagar', acciones: { aprobar: false } });
      const pendientes = await request(app).get('/api/admin/advertisements/pending').set(con(marketing));
      expect(pendientes.body.data.map((a: any) => a.id)).not.toContain(id);
      const despues = (await request(app).get('/api/admin/advertisements/stats/platform').set(con(marketing))).body.data.overview.pendingApproval;
      expect(despues).toBe(antes);
    });

    it('no se puede aprobar sin pago: se activa sola cuando la persona paga', async () => {
      const id = await reservar();
      const r = await aprobar(id);
      expect(r.status).toBe(409);
      expect(r.body.message).toMatch(/se activa sola/);
      expect((await fila(id)).isApproved).toBe(false);
    });

    it('quien la reservó ve en el inicio que le falta pagarla (antes no veía nada)', async () => {
      await reservar();
      const r = await request(app).get('/api/profile-promotion/mi-tarjeta').set(con(anunciante));
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ tarjeta: null, diasSinPagar: 1 });
    });
  });
});
