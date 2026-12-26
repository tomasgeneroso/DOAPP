import { describe, it, test, expect, beforeAll, beforeEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import { Dispute } from '../../server/models/sql/Dispute.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import jwt from 'jsonwebtoken';
import { crearEscenario, crearDisputa, crearUsuario } from '../helpers/fixtures.js';

// MercadoPago responde bien: este archivo prueba las rutas, no la pasarela. Sin esto el reembolso se intentaba
// contra la API real (sin red ni credenciales), fallaba, y la ruta vieja cerraba la disputa como "reembolsada"
// igual. Qué pasa cuando MercadoPago falla se prueba en tests/integration/disputasDinero.test.ts.
jest.mock('../../server/services/mercadopago.js', () => ({
  __esModule: true,
  default: { refundPayment: async () => ({ refundId: 'refund-test-1' }), getPayment: async () => ({}) },
}));

describe('Admin Dispute Routes', () => {
  let app: Express;
  let adminToken: string;
  let adminUser: any;
  let clientUser: any;
  let doerUser: any;
  let job: any;
  let contract: any;
  let payment: any;
  let dispute: any;

  beforeAll(async () => {
    app = express();
    app.use(express.json());

    const adminDisputeRoutes = await import('../../server/routes/admin/disputes.js');
    app.use('/api/admin/disputes', adminDisputeRoutes.default);
  });

  /**
   * Este setup venía de cuando la base era Mongo: `client: clientUser.id`,
   * `job: job.id`, `contract.id`, y un token firmado con `_id`. Sequelize
   * descarta esos campos en silencio (las columnas se llaman clientId, jobId,
   * id) y después falla por los obligatorios que quedaron vacíos. Toda la
   * suite fallaba por eso, no por las rutas que dice probar.
   */
  beforeEach(async () => {
    adminUser = await crearUsuario({
      name: 'Admin User',
      role: 'admin',
      adminRole: 'super_admin',
    });

    const escenario = await crearEscenario({
      usuario: { name: 'Test Client' },
      trabajador: { name: 'Test Doer' },
      trabajo: { title: 'Test Job', price: 10000, status: 'in_progress' },
      contrato: { price: 10000 },
    });
    clientUser = escenario.cliente;
    doerUser = escenario.trabajador;
    job = escenario.job;
    contract = escenario.contrato;

    payment = await Payment.create({
      contractId: contract.id,
      payerId: clientUser.id,
      recipientId: doerUser.id,
      amount: 10000,
      amountArs: 10000,
      currency: 'ARS',
      status: 'held_escrow',
      paymentType: 'escrow_deposit',
      mercadopagoPaymentId: `MP-${Date.now()}`,
      isEscrow: true,
    } as any);

    dispute = await crearDisputa(
      { contractId: contract.id, initiatedBy: clientUser.id, against: doerUser.id },
      {
        paymentId: payment.id,
        reason: 'Work not completed',
        category: 'incomplete_work',
        status: 'open',
        priority: 'medium',
      },
    );

    // El token lleva `id`: es lo que lee `protect` para buscar al usuario.
    adminToken = jwt.sign(
      { id: adminUser.id, email: adminUser.email, role: 'admin' },
      process.env.JWT_SECRET || 'test-secret',
    );
  });

  describe('GET /api/admin/disputes', () => {
    it('should return all disputes for admin', async () => {
      const response = await request(app)
        .get('/api/admin/disputes')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(Array.isArray(response.body.data)).toBe(true);
      expect(response.body.pagination).toBeDefined();
    });

    it('should filter disputes by status', async () => {
      const response = await request(app)
        .get('/api/admin/disputes?status=open')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.every((d: any) => d.status === 'open')).toBe(true);
    });

    it('should filter disputes by priority', async () => {
      const response = await request(app)
        .get('/api/admin/disputes?priority=medium')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.every((d: any) => d.priority === 'medium')).toBe(true);
    });

    it('should paginate results', async () => {
      // 25 disputas para que haya más de una página. Van por el fixture: el
      // campo obligatorio se llama detailedDescription, y `description` lo
      // descartaba Sequelize dejando el create fallando por un null.
      for (let i = 0; i < 25; i++) {
        await crearDisputa(
          { contractId: contract.id, initiatedBy: clientUser.id, against: doerUser.id },
          { paymentId: payment.id, reason: `Dispute ${i}`, category: 'quality_issues', status: 'open' },
        );
      }

      const response = await request(app)
        .get('/api/admin/disputes?page=1&limit=10')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body.data.length).toBeLessThanOrEqual(10);
      expect(response.body.pagination.page).toBe(1);
      expect(response.body.pagination.limit).toBe(10);
    });
  });

  describe('PUT /api/admin/disputes/:id/assign', () => {
    it('should assign dispute to admin', async () => {
      const response = await request(app)
        .put(`/api/admin/disputes/${dispute.id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ assignedTo: adminUser.id.toString() })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.assignedTo).toBeDefined();
      expect(response.body.data.status).toBe('in_review');
    });

    it('should add log entry when assigning', async () => {
      const response = await request(app)
        .put(`/api/admin/disputes/${dispute.id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ assignedTo: adminUser.id.toString() })
        .expect(200);

      expect(response.body.data.logs.length).toBeGreaterThan(0);
      expect(response.body.data.logs[0].action).toContain('asignada');
    });
  });

  describe('PUT /api/admin/disputes/:id/priority', () => {
    it('should update dispute priority', async () => {
      const response = await request(app)
        .put(`/api/admin/disputes/${dispute.id}/priority`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ priority: 'urgent' })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.priority).toBe('urgent');
    });

    it('should reject invalid priority values', async () => {
      const response = await request(app)
        .put(`/api/admin/disputes/${dispute.id}/priority`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ priority: 'invalid_priority' })
        .expect(400);

      expect(response.body.success).toBe(false);
    });

    it('should add log entry when updating priority', async () => {
      const response = await request(app)
        .put(`/api/admin/disputes/${dispute.id}/priority`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ priority: 'high' })
        .expect(200);

      expect(response.body.data.logs.length).toBeGreaterThan(0);
      expect(response.body.data.logs[0].action).toContain('Prioridad actualizada');
    });
  });

  describe('POST /api/admin/disputes/:id/resolve', () => {
    it('should resolve dispute with full_release', async () => {
      const response = await request(app)
        .post(`/api/admin/disputes/${dispute.id}/resolve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          resolution: 'Work was completed satisfactorily',
          resolutionType: 'full_release',
        })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.status).toBe('resolved_released');
      expect(response.body.data.resolutionType).toBe('full_release');

      // Verify contract status updated
      const updatedContract = await Contract.findByPk(contract.id);
      expect(updatedContract?.status).toBe('completed');
      // Spec 009, T15: a favor del trabajador, su cobro entra al saldo; `completed` es «cobro acreditado» (T11).
      expect(updatedContract?.paymentStatus).toBe('completed');

      // Verify payment status updated
      const updatedPayment = await Payment.findByPk(payment.id);
      expect(updatedPayment?.status).toBe('completed');
    });

    it('should resolve dispute with full_refund', async () => {
      const response = await request(app)
        .post(`/api/admin/disputes/${dispute.id}/resolve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          resolution: 'Client is right, work was not delivered',
          resolutionType: 'full_refund',
        })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.status).toBe('resolved_refunded');

      // Verify contract cancelled
      const updatedContract = await Contract.findByPk(contract.id);
      expect(updatedContract?.status).toBe('cancelled');
      expect(updatedContract?.paymentStatus).toBe('refunded');

      // Verify platform fee NOT refunded
      expect(response.body.data.platformFeeRefunded).toBe(false);
    });

    it('should resolve dispute with partial_refund', async () => {
      const response = await request(app)
        .post(`/api/admin/disputes/${dispute.id}/resolve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          resolution: 'Partial work completed',
          resolutionType: 'partial_refund',
          refundAmount: 5000, // 50% refund
        })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.status).toBe('resolved_partial');
      // La respuesta trae lo guardado en la base (un DECIMAL, que llega como texto), no el eco del pedido.
      expect(Number(response.body.data.refundAmount)).toBe(5000);
    });

    it('should reject invalid resolution types', async () => {
      const response = await request(app)
        .post(`/api/admin/disputes/${dispute.id}/resolve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          resolution: 'Test',
          resolutionType: 'invalid_type',
        })
        .expect(400);

      expect(response.body.success).toBe(false);
    });

    it('should require resolution text', async () => {
      const response = await request(app)
        .post(`/api/admin/disputes/${dispute.id}/resolve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          resolutionType: 'full_release',
          // Missing resolution
        })
        .expect(400);

      expect(response.body.success).toBe(false);
    });

    it('should add log entry when resolving', async () => {
      const response = await request(app)
        .post(`/api/admin/disputes/${dispute.id}/resolve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          resolution: 'Resolved',
          resolutionType: 'full_release',
        })
        .expect(200);

      expect(response.body.data.logs.length).toBeGreaterThan(0);
      expect(response.body.data.logs.some((log: any) => log.action.includes('resuelta'))).toBe(
        true
      );
    });
  });

  describe('POST /api/admin/disputes/:id/note', () => {
    it('should add admin note to dispute', async () => {
      const response = await request(app)
        .post(`/api/admin/disputes/${dispute.id}/note`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ note: 'Admin note: investigating this case' })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.logs.length).toBeGreaterThan(0);
    });

    it('should reject empty notes', async () => {
      const response = await request(app)
        .post(`/api/admin/disputes/${dispute.id}/note`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ note: '' })
        .expect(400);

      expect(response.body.success).toBe(false);
    });
  });

  describe('GET /api/admin/disputes/stats/overview', () => {
    beforeEach(async () => {
      // Una de cada estado, para que las cuentas del panel tengan qué contar.
      await crearDisputa(
        { contractId: contract.id, initiatedBy: clientUser.id, against: doerUser.id },
        { paymentId: payment.id, reason: 'Open dispute', category: 'quality_issues', status: 'open', priority: 'high' },
      );
      await crearDisputa(
        { contractId: contract.id, initiatedBy: doerUser.id, against: clientUser.id },
        { paymentId: payment.id, reason: 'In review dispute', category: 'payment_issues', status: 'in_review', priority: 'urgent' },
      );
      await crearDisputa(
        { contractId: contract.id, initiatedBy: clientUser.id, against: doerUser.id },
        {
          paymentId: payment.id,
          reason: 'Resolved dispute',
          category: 'other',
          status: 'resolved_released',
          priority: 'low',
          resolutionType: 'full_release',
        },
      );
    });

    it('should return dispute statistics', async () => {
      const response = await request(app)
        .get('/api/admin/disputes/stats/overview')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveProperty('total');
      expect(response.body.data).toHaveProperty('open');
      expect(response.body.data).toHaveProperty('inReview');
      expect(response.body.data).toHaveProperty('resolved');
      expect(response.body.data).toHaveProperty('byPriority');
      expect(response.body.data).toHaveProperty('byResolutionType');
    });

    it('should correctly count disputes by status', async () => {
      const response = await request(app)
        .get('/api/admin/disputes/stats/overview')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body.data.total).toBeGreaterThan(0);
      expect(response.body.data.open).toBeGreaterThan(0);
      expect(response.body.data.inReview).toBeGreaterThan(0);
      expect(response.body.data.resolved).toBeGreaterThan(0);
    });
  });

  describe('Authorization', () => {
    let regularUserToken: string;

    beforeEach(async () => {
      // Por el fixture, que genera un email único: con 'regular@test.com' fijo
      // el segundo test del bloque chocaba contra el índice único de email y
      // fallaba en el beforeEach, antes de llegar a probar nada.
      const regularUser = await crearUsuario({ name: 'Regular User', role: 'client' });

      regularUserToken = jwt.sign(
        { id: regularUser.id, email: regularUser.email, role: 'client' },
        process.env.JWT_SECRET || 'test-secret'
      );
    });

    it('should reject non-admin users', async () => {
      const response = await request(app)
        .get('/api/admin/disputes')
        .set('Authorization', `Bearer ${regularUserToken}`)
        .expect(403);

      expect(response.body.success).toBe(false);
    });

    it('should allow super_admin access', async () => {
      const response = await request(app)
        .get('/api/admin/disputes')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
    });
  });
});
