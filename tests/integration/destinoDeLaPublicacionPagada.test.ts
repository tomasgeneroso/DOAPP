import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 008, T11 (criterio 20): adónde va una publicación pagada, con una sola regla para todos los lugares que confirman el pago.
 *
 * - Mercado Pago verificado (al volver de pagar o con el aviso de Mercado Pago, aunque el cliente no vuelva): publicada y «sin revisar».
 * - Transferencia y saldo: pendiente de aprobación hasta que un administrador la apruebe.
 * - Módulo «Aprobación de publicaciones pagadas» encendido (freno de emergencia, arranca apagado): también Mercado Pago espera.
 *
 * Antes: la vuelta del pago la dejaba en revisión con el módulo sin fila (se leía «encendido»), y el aviso de Mercado Pago no confirmaba
 * publicaciones (solo guardaba el número de operación): quien pagaba y cerraba la pestaña dejaba la publicación en borrador.
 */

const mockObtenerPago = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('../../server/services/mercadopago.js', () => ({
  __esModule: true,
  default: {
    createPayment: async () => ({ paymentId: 'pref-x', checkoutUrl: 'https://mp.test/checkout' }),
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
jest.mock('../../server/index.js', () => ({
  __esModule: true,
  socketService: new Proxy({}, { get: () => () => undefined }),
}));
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { Job } from '../../server/models/sql/Job.model.js';
import { User } from '../../server/models/sql/User.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { PaymentProof } from '../../server/models/sql/PaymentProof.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { ModuleConfig } from '../../server/models/sql/ModuleConfig.model.js';
import { olvidarModulos } from '../../server/services/moduleFlags.js';
import { pagarPublicacionConSaldo } from '../../server/services/creditoDePublicacion.js';
import { MODULO_APROBACION_DE_PUBLICACIONES } from '../../shared/constants/modulos.js';
import { diaArgentino } from '../../shared/fechas/zonaArgentina.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('adónde va una publicación pagada (T11)', () => {
  let app: Express;
  let cliente: any, admin: any;
  const trabajos: string[] = [];
  let idMp = 8_100_000;
  const entornoOriginal = { ...process.env };
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const aprobado = (monto = 10000, extra: Record<string, unknown> = {}) => ({
    status: 'approved', status_detail: 'accredited', transaction_amount: monto, currency_id: 'ARS', metadata: {}, ...extra,
  });

  /** Una publicación esperando su pago de Mercado Pago, como la deja create-order. */
  const armar = async (over: Record<string, unknown> = {}) => {
    const trabajo: any = await crearTrabajo(cliente.id, { status: 'pending_payment', price: 10000 });
    trabajos.push(trabajo.id);
    const pago: any = await Payment.create({
      payerId: cliente.id, recipientId: null, contractId: null, amount: 10000, currency: 'ARS', status: 'pending',
      paymentType: 'job_publication', mercadopagoPreferenceId: `pref-t11-${trabajo.id.slice(0, 8)}`, description: 'Publicación T11',
      platformFee: 0, platformFeePercentage: 0, isEscrow: false, ...over,
    } as any);
    await trabajo.update({ publicationPaymentId: pago.id });
    return { trabajo, pago };
  };
  const volverDePagar = (pago: any, mp = String(++idMp)) =>
    request(app).post('/api/payments/capture-order').set(con(cliente)).send({ preference_id: pago.mercadopagoPreferenceId, paymentId: mp });
  const avisoDeMp = (mp: string) =>
    request(app).post('/api/webhooks/mercadopago').send({ type: 'payment', action: 'payment.updated', data: { id: mp } });
  const trabajoDe = async (id: string) => (await Job.findByPk(id)) as any;
  const esperar = async (condicion: () => Promise<boolean>, ms = 4000) => {
    const limite = Date.now() + ms;
    while (Date.now() < limite) {
      if (await condicion()) return true;
      await new Promise((r) => setTimeout(r, 50));
    }
    return false;
  };
  const freno = async (encendido: boolean) => {
    await ModuleConfig.upsert({ moduleId: MODULO_APROBACION_DE_PUBLICACIONES, category: 'feature', name: 'Aprobación', description: 'x', isActive: encendido } as any);
    olvidarModulos();
  };
  /** Lo que ve el muro (el listado público), sin la caché de búsquedas: cada consulta lleva otro tope. */
  let consulta = 100;
  const enElMuro = async (id: string) => {
    const r = await request(app).get('/api/jobs').query({ client: cliente.id, limit: ++consulta });
    expect(r.status).toBe(200);
    return (r.body.jobs as any[]).some((j) => String(j.id ?? j._id) === String(id));
  };

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/payments', (await import('../../server/routes/payments.js')).default);
    app.use('/api/webhooks', (await import('../../server/routes/webhooks.js')).default);
    app.use('/api/jobs', (await import('../../server/routes/jobs.js')).default);
    cliente = await crearUsuario({ role: 'client', dniVerified: true });
    admin = await crearUsuario({ role: 'admin', adminRole: 'admin' });
  });

  beforeEach(async () => {
    await ModuleConfig.destroy({ where: { moduleId: MODULO_APROBACION_DE_PUBLICACIONES } });
    olvidarModulos();
    mockObtenerPago.mockReset();
    mockObtenerPago.mockResolvedValue(aprobado());
    delete process.env.MERCADOPAGO_WEBHOOK_SECRET;
    process.env.MP_WEBHOOK_PROCESA_PAGOS = 'true';
  });

  afterEach(async () => {
    process.env = { ...entornoOriginal };
    await Notification.destroy({ where: { recipientId: [cliente.id, admin.id] } });
  });

  afterAll(async () => {
    try {
      await ModuleConfig.destroy({ where: { moduleId: MODULO_APROBACION_DE_PUBLICACIONES } });
      olvidarModulos();
      const pagos = (await Payment.findAll({ where: { payerId: cliente.id }, attributes: ['id'] })).map((p: any) => p.id);
      await PaymentProof.destroy({ where: { paymentId: pagos } });
      await Payment.destroy({ where: { payerId: cliente.id } });
      await Job.destroy({ where: { id: trabajos }, force: true });
      await User.destroy({ where: { id: [cliente.id, admin.id] }, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  describe('Mercado Pago, al volver de pagar', () => {
    it('sin fila del módulo (arranca apagado): queda PUBLICADA, en el muro, «sin revisar» y con aviso al administrador', async () => {
      const { trabajo, pago } = await armar();

      const r = await volverDePagar(pago);

      expect(r.status).toBe(200);
      expect([r.body.data.jobPublished, r.body.data.jobPendingApproval]).toEqual([true, false]);
      const t = await trabajoDe(trabajo.id);
      expect([t.status, t.publicationPaid, t.reviewedAt, t.reviewedBy]).toEqual(['open', true, null, null]);
      expect(((await Payment.findByPk(pago.id)) as any).status).toBe('completed');
      expect(await enElMuro(trabajo.id)).toBe(true);
      const alAdmin = (await Notification.findAll({ where: { recipientId: admin.id } })).map((n: any) => n.title);
      expect(alAdmin).toContain('Publicación nueva sin revisar');
      expect(alAdmin).not.toContain('Publicación pagada para aprobar');
    });

    it('con el freno encendido: espera la aprobación y no está en el muro', async () => {
      await freno(true);
      const { trabajo, pago } = await armar();

      const r = await volverDePagar(pago);

      expect([r.body.data.jobPublished, r.body.data.jobPendingApproval]).toEqual([false, true]);
      expect((await trabajoDe(trabajo.id)).status).toBe('pending_approval');
      expect(await enElMuro(trabajo.id)).toBe(false);
    });
  });

  describe('Mercado Pago, con el aviso automático y sin que el cliente vuelva', () => {
    it('queda PUBLICADA y «sin revisar», con el pago completado (antes quedaba en borrador)', async () => {
      const { trabajo, pago } = await armar();
      const mp = String(++idMp);
      mockObtenerPago.mockResolvedValue(aprobado(10000, { metadata: { payment_id: pago.id } }));

      expect((await avisoDeMp(mp)).status).toBe(200);
      expect(await esperar(async () => (await trabajoDe(trabajo.id)).status !== 'pending_payment')).toBe(true);

      const t = await trabajoDe(trabajo.id);
      expect([t.status, t.publicationPaid, t.reviewedAt]).toEqual(['open', true, null]);
      const p: any = await Payment.findByPk(pago.id);
      expect([p.status, p.mercadopagoPaymentId]).toEqual(['completed', mp]);
      expect(await Notification.count({ where: { recipientId: cliente.id, title: 'Trabajo publicado' } })).toBe(1);
    });

    it('con el freno encendido, el aviso también la deja esperando la aprobación', async () => {
      await freno(true);
      const { trabajo, pago } = await armar();
      mockObtenerPago.mockResolvedValue(aprobado(10000, { metadata: { payment_id: pago.id } }));

      await avisoDeMp(String(++idMp));
      expect(await esperar(async () => (await trabajoDe(trabajo.id)).status !== 'pending_payment')).toBe(true);

      expect((await trabajoDe(trabajo.id)).status).toBe('pending_approval');
      expect(((await Payment.findByPk(pago.id)) as any).status).toBe('completed');
    });

    it('el aviso y la vuelta del cliente juntos publican y avisan UNA sola vez; la vuelta responde «publicada»', async () => {
      const { trabajo, pago } = await armar();
      const mp = String(++idMp);
      mockObtenerPago.mockResolvedValue(aprobado(10000, { metadata: { payment_id: pago.id } }));

      await avisoDeMp(mp);
      expect(await esperar(async () => (await trabajoDe(trabajo.id)).status === 'open')).toBe(true);
      const r = await volverDePagar(pago, mp);

      expect(r.status).toBe(200);
      expect(r.body.data.jobPublished).toBe(true);
      expect(await Notification.count({ where: { recipientId: cliente.id, title: 'Trabajo publicado' } })).toBe(1);
      expect(await Notification.count({ where: { recipientId: admin.id, title: 'Publicación nueva sin revisar' } })).toBe(1);
    });

    it('un aviso con otro monto no publica: el pago queda en revisión y la publicación esperando', async () => {
      const { trabajo, pago } = await armar();
      mockObtenerPago.mockResolvedValue(aprobado(9999, { metadata: { payment_id: pago.id } }));

      await avisoDeMp(String(++idMp));
      expect(await esperar(async () => ((await Payment.findByPk(pago.id)) as any).status !== 'pending')).toBe(true);

      expect(((await Payment.findByPk(pago.id)) as any).status).toBe('pending_verification');
      expect((await trabajoDe(trabajo.id)).status).toBe('pending_payment');
    });

    it('un pago en cuotas que llega por el aviso y por la vuelta: un solo aviso a administración, y la vuelta responde «en revisión»', async () => {
      const { trabajo, pago } = await armar();
      const mp = String(++idMp);
      mockObtenerPago.mockResolvedValue(aprobado(10000, { installments: 3, metadata: { payment_id: pago.id } }));

      await avisoDeMp(mp);
      expect(await esperar(async () => ((await Payment.findByPk(pago.id)) as any).status === 'pending_verification')).toBe(true);
      const r = await volverDePagar(pago, mp);

      expect([r.status, r.body.code]).toEqual([409, 'PAYMENT_UNDER_REVIEW']);
      expect(r.body.message).toMatch(/cuotas/);
      // El aviso de Mercado Pago crea el aviso a administración unos pasos DESPUÉS de pasar el pago a revisión: se espera a que llegue (en CI, más
      // lento, contarlo enseguida daba 0) y después se mira que la vuelta no sumó otro.
      const avisosAAdministracion = () => Notification.count({ where: { recipientId: admin.id, relatedId: pago.id, title: 'Pago en cuotas o con cupón' } as any });
      expect(await esperar(async () => (await avisosAAdministracion()) >= 1)).toBe(true);
      await new Promise((listo) => setTimeout(listo, 300));
      expect(await avisosAAdministracion()).toBe(1);
      expect((await trabajoDe(trabajo.id)).status).toBe('pending_payment');
    });

    it('la vuelta que lee el pago JUSTO cuando el aviso lo pasa a revisión también responde «en revisión», no un error', async () => {
      // La carrera que vio el navegador con carga: el aviso pasaba el pago a revisión en una escritura y guardaba el número de Mercado
      // Pago en otra; la vuelta que leía en el medio no reconocía el caso y el cliente veía «error al capturar el pago, contactá a
      // soporte». El gancho hace la vuelta exactamente después de la escritura que pasa el pago a revisión.
      const { trabajo, pago } = await armar();
      const mp = String(++idMp);
      mockObtenerPago.mockResolvedValue(aprobado(10000, { installments: 3, metadata: { payment_id: pago.id } }));
      // El gancho ESPERA la vuelta: Sequelize espera a los ganchos, así que el aviso queda frenado justo después de esa escritura.
      let r: any = null;
      const gancho = async (opciones: any) => {
        if (!r && opciones?.attributes?.status === 'pending_verification' && String(opciones?.where?.id) === String(pago.id)) {
          r = await volverDePagar(pago, mp);
        }
      };
      Payment.addHook('afterBulkUpdate', 'vueltaEnElMedio', gancho);
      try {
        await avisoDeMp(mp);
        expect(await esperar(async () => r !== null, 10_000)).toBe(true);

        expect([r.status, r.body.code]).toEqual([409, 'PAYMENT_UNDER_REVIEW']);
        expect(r.body.message).toMatch(/no hace falta que pagues de nuevo/);
        expect((await trabajoDe(trabajo.id)).status).toBe('pending_payment');
      } finally {
        Payment.removeHook('afterBulkUpdate', 'vueltaEnElMedio');
      }
    });

    it('al revés (primero la vuelta, después el aviso): también un solo aviso a administración', async () => {
      const { pago } = await armar();
      const mp = String(++idMp);
      mockObtenerPago.mockResolvedValue(aprobado(10000, { installments: 3, metadata: { payment_id: pago.id } }));

      const r = await volverDePagar(pago, mp);
      expect([r.status, r.body.code]).toEqual([409, 'PAYMENT_UNDER_REVIEW']);
      await avisoDeMp(mp);
      await new Promise((res) => setTimeout(res, 600));

      // Contados por SU pago: un aviso tardío de otro caso no se mezcla.
      expect(await Notification.count({ where: { recipientId: admin.id, relatedId: pago.id, title: 'Pago en cuotas o con cupón' } as any })).toBe(1);
    });

    it('una publicación ya cancelada no se reabre aunque llegue el aviso', async () => {
      const { trabajo, pago } = await armar();
      await Job.update({ status: 'cancelled' } as any, { where: { id: trabajo.id } });
      mockObtenerPago.mockResolvedValue(aprobado(10000, { metadata: { payment_id: pago.id } }));

      await avisoDeMp(String(++idMp));
      expect(await esperar(async () => ((await Payment.findByPk(pago.id)) as any).status !== 'pending')).toBe(true);

      expect((await trabajoDe(trabajo.id)).status).toBe('cancelled');
    });
  });

  describe('otros medios: esperan la aprobación con el freno apagado', () => {
    it('transferencia con comprobante: pendiente de aprobación y fuera del muro', async () => {
      const { trabajo, pago } = await armar({ status: 'pending_verification', paymentMethod: 'bank_transfer', amount: 5280.49 });

      const r = await request(app).post(`/api/payments/${pago.id}/upload-proof`).set(con(cliente))
        .field('bankReference', `OP-T11-${Date.now()}`).field('senderName', 'Persona Prueba').field('senderDocument', '40182662')
        .field('senderBankName', 'Banco').field('transferDate', diaArgentino())
        .attach('proof', Buffer.from('%PDF-1.4 t11'), { filename: 'c.pdf', contentType: 'application/pdf' });

      expect(r.status).toBe(200);
      expect((await trabajoDe(trabajo.id)).status).toBe('pending_approval');
      expect(await enElMuro(trabajo.id)).toBe(false);
    });

    it('saldo a favor: pendiente de aprobación', async () => {
      const conSaldo: any = await crearUsuario({ role: 'client', balanceArs: 20000 } as any);
      const trabajo: any = await crearTrabajo(conSaldo.id, { status: 'pending_payment', price: 10000 });
      trabajos.push(trabajo.id);
      try {
        const r = await pagarPublicacionConSaldo(trabajo, conSaldo.id, 10000, { monto: 0, porcentaje: 0 });
        expect(r.estado).toBe('pending_approval');
        expect((await trabajoDe(trabajo.id)).status).toBe('pending_approval');
      } finally {
        await Notification.destroy({ where: { recipientId: conSaldo.id } });
      }
    });
  });
});
