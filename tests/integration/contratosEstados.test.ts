import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * La máquina de estados de los contratos.
 *
 * Lo que había: casi ninguna ruta miraba en qué estado estaba el contrato antes de moverlo.
 *  - POST /contracts creaba contratos sin postulación y sin mirar lo pagado (hoy está cerrada).
 *  - POST /:id/confirm "completaba" un contrato pendiente, cancelado o en disputa.
 *  - generate-pairing lo podía usar cualquiera (pisaba el código de un contrato ajeno).
 *  - confirm-pairing y force-start-pairing arrancaban un contrato pendiente o cancelado.
 *  - PUT /:id/complete completaba cualquier contrato sin mirar nada, sin idempotencia.
 *
 * Base de pruebas real; los avisos por mail y socket son simulacros.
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
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { ContractChangeRequest } from '../../server/models/sql/ContractChangeRequest.model.js';
import { AuditLog } from '../../server/models/sql/AuditLog.model.js';
import { leerMetadata } from '../../server/utils/auditLog.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';
import { ESTADO_PARA_UN_AJENO } from '../helpers/ajeno.js';

describe('contratos: cada ruta mira el estado antes de mover nada', () => {
  let app: Express;
  let cliente: any, trabajador: any, ajeno: any;
  const jobs: string[] = [];
  const contratos: string[] = [];
  const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000);
  const token = (u: any) => jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret');
  const como = (u: any) => ({ Authorization: `Bearer ${token(u)}` });

  const trabajoEn = async (status: string, over: Record<string, unknown> = {}) => {
    const t = await crearTrabajo(cliente.id, { status, price: 5000, ...over });
    jobs.push(t.id);
    return t;
  };
  const contratoEn = async (status: string, over: Record<string, unknown> = {}) => {
    const t = await trabajoEn('in_progress');
    const c = await crearContrato(
      { jobId: t.id, clientId: cliente.id, doerId: trabajador.id },
      { status, paymentStatus: 'pending', price: 5000, ...over },
    );
    contratos.push(c.id);
    return c;
  };
  const estado = async (id: string) => ((await Contract.findByPk(id)) as any).status as string;

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    const rutas = await import('../../server/routes/contracts.js');
    app.use('/api/contracts', rutas.default);
    cliente = await crearUsuario({ role: 'client' });
    trabajador = await crearUsuario({ role: 'doer' });
    ajeno = await crearUsuario({ role: 'doer' });
  });

  afterAll(async () => {
    try {
      await Notification.destroy({ where: { recipientId: [cliente.id, trabajador.id, ajeno.id] } });
      await Contract.destroy({ where: { id: contratos }, force: true });
      await Contract.destroy({ where: { jobId: jobs }, force: true });
      await Job.destroy({ where: { id: jobs }, force: true });
      await User.destroy({ where: { id: [cliente.id, trabajador.id, ajeno.id] }, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /* ---------------- POST /contracts ---------------- */

  describe('POST /api/contracts', () => {
    it('está cerrada (410): se contrata aceptando una postulación, y no cambia nada', async () => {
      const t = await trabajoEn('open');
      const r = await request(app).post('/api/contracts').set(como(cliente)).send({
        job: t.id,
        doer: trabajador.id,
        price: 999999,
        startDate: new Date(Date.now() + 86_400_000).toISOString(),
        endDate: new Date(Date.now() + 3 * 86_400_000).toISOString(),
        termsAccepted: true,
      });
      expect(r.status).toBe(410);
      expect(r.body.code).toBe('SE_CONTRATA_DESDE_LA_POSTULACION');
      expect(await Contract.count({ where: { jobId: t.id } })).toBe(0);
      expect(((await Job.findByPk(t.id)) as any).status).toBe('open');
    });
  });

  /* ---------------- PUT /:id/complete ---------------- */

  describe('PUT /api/contracts/:id/complete', () => {
    it('ya no existe (410): no completa nada, ni suma trabajos terminados', async () => {
      const c = await contratoEn('pending');
      const antes = Number(((await User.findByPk(trabajador.id)) as any).completedJobs || 0);
      const r = await request(app).put(`/api/contracts/${c.id}/complete`).set(como(cliente)).send({});
      expect(r.status).toBe(410);
      expect(await estado(c.id)).toBe('pending');
      expect(Number(((await User.findByPk(trabajador.id)) as any).completedJobs || 0)).toBe(antes);
    });
  });

  /* ---------------- POST /:id/confirm ---------------- */

  describe('POST /api/contracts/:id/confirm', () => {
    const confirmar = (id: string, quien = cliente) => request(app).post(`/api/contracts/${id}/confirm`).set(como(quien)).send({});

    it.each(['pending', 'ready', 'accepted', 'cancelled', 'disputed', 'completed', 'rejected'])(
      'un contrato "%s" no se puede confirmar (409): no cambia nada',
      async (st) => {
        const c = await contratoEn(st);
        const r = await confirmar(c.id);
        expect([st, r.status]).toEqual([st, 409]);
        // Terminado lo frena antes el guardián de contrato cerrado (spec 009, T4).
        expect(r.body.code).toBe(st === 'completed' ? 'CONTRATO_TERMINADO' : 'CONTRACT_NOT_CONFIRMABLE');
        const despues: any = await Contract.findByPk(c.id);
        expect(despues.status).toBe(st);
        expect(despues.clientConfirmed).toBeFalsy();
        expect(despues.paymentStatus).toBe('pending');
      },
    );

    it('uno en progreso: la primera parte propone las horas y pasa a "esperando confirmación"', async () => {
      const c = await contratoEn('in_progress', { startDate: hace(5), endDate: hace(1) });
      const r = await confirmar(c.id);
      expect(r.status).toBe(200);
      expect(await estado(c.id)).toBe('awaiting_confirmation');
      // la misma parte no puede confirmar dos veces
      expect((await confirmar(c.id)).status).toBe(400);
    });

    it('quien no es parte del contrato recibe 403', async () => {
      const c = await contratoEn('in_progress');
      expect((await confirmar(c.id, ajeno)).status).toBe(ESTADO_PARA_UN_AJENO);
      expect(await estado(c.id)).toBe('in_progress');
    });
  });

  /* ---------------- pareamiento ---------------- */

  describe('pareamiento', () => {
    const generar = (id: string, quien: any) => request(app).post(`/api/contracts/${id}/generate-pairing`).set(como(quien)).send({});
    const confirmarCodigo = (id: string, quien: any, code: string) =>
      request(app).post(`/api/contracts/${id}/confirm-pairing`).set(como(quien)).send({ code });
    const iniciar = (id: string, quien: any) => request(app).post(`/api/contracts/${id}/force-start-pairing`).set(como(quien)).send({});
    // pairing_code es único entre TODOS los contratos: cada uno lleva el suyo.
    let n = 0;
    const codigo = () => 'Z' + String(++n).padStart(5, '0');
    const proximo = { startDate: new Date(Date.now() + 2 * 3_600_000), endDate: new Date(Date.now() + 8 * 3_600_000) };
    // Dentro de la ventana de «Empezar el trabajo antes» (empieza en 10 minutos) y con la plata asegurada: lo que piden las dos puertas manuales para arrancar.
    const enLaVentana = { startDate: new Date(Date.now() + 10 * 60_000), endDate: new Date(Date.now() + 3 * 3_600_000), paymentStatus: 'escrow' };

    it('generate-pairing: un usuario ajeno recibe 403 y NO pisa el código del contrato', async () => {
      const real = codigo();
      const c = await contratoEn('accepted', { ...proximo, pairingCode: real, pairingExpiry: new Date(Date.now() + 3_600_000) });
      const r = await generar(c.id, ajeno);
      expect(r.status).toBe(ESTADO_PARA_UN_AJENO);
      expect(((await Contract.findByPk(c.id)) as any).pairingCode).toBe(real);
    });

    it('un contrato YA iniciado: poner el código (bien o mal) o pedirlo no da error y no cambia nada', async () => {
      const cod = codigo();
      const c = await contratoEn('in_progress', { pairingCode: cod, pairingExpiry: new Date(Date.now() + 3_600_000) });
      for (const intento of [cod, 'CODIGO-EQUIVOCADO']) {
        for (const quien of [cliente, trabajador]) {
          const r = await confirmarCodigo(c.id, quien, intento);
          expect([intento, r.status]).toEqual([intento, 200]);
          expect(r.body.alreadyStarted).toBe(true);
        }
      }
      const g = await generar(c.id, cliente);
      expect(g.status).toBe(200);
      expect(g.body.alreadyStarted).toBe(true);
      const despues: any = await Contract.findByPk(c.id);
      expect(despues.status).toBe('in_progress');
      expect(despues.pairingCode).toBe(cod); // no se pisó
    });

    it('un usuario ajeno no obtiene "ya iniciado": sigue siendo 403 aunque el contrato esté en curso', async () => {
      const c = await contratoEn('in_progress', {});
      expect((await confirmarCodigo(c.id, ajeno, 'XXXXXX')).status).toBe(ESTADO_PARA_UN_AJENO);
      expect((await generar(c.id, ajeno)).status).toBe(ESTADO_PARA_UN_AJENO);
    });

    it('generate-pairing: sólo en un contrato aceptado', async () => {
      for (const st of ['pending', 'ready', 'cancelled', 'completed']) {
        const c = await contratoEn(st, proximo);
        const r = await generar(c.id, cliente);
        expect([st, r.status]).toEqual([st, 409]);
        expect(((await Contract.findByPk(c.id)) as any).pairingCode).toBeFalsy();
      }
    });

    it('generate-pairing: una parte, en un contrato aceptado, obtiene su código', async () => {
      const c = await contratoEn('accepted', proximo);
      const r = await generar(c.id, cliente);
      expect(r.status).toBe(200);
      expect(r.body.pairingCode).toBe(((await User.findByPk(cliente.id)) as any).personalPairingCode);
    });

    it('confirm-pairing: en un contrato que no está "aceptado" nunca pasa a "en progreso"', async () => {
      for (const st of ['pending', 'ready', 'cancelled', 'disputed', 'completed']) {
        const cod = codigo();
        const c = await contratoEn(st, { pairingCode: cod, pairingExpiry: new Date(Date.now() + 3_600_000) });
        const a = await confirmarCodigo(c.id, cliente, cod);
        const b = await confirmarCodigo(c.id, trabajador, cod);
        expect([st, a.status, b.status]).toEqual([st, 409, 409]);
        expect(await estado(c.id)).toBe(st);
      }
    });

    it('confirm-pairing: en un contrato aceptado, con el código y las dos partes, arranca', async () => {
      const cod = codigo();
      const c = await contratoEn('accepted', { ...enLaVentana, pairingCode: cod, pairingExpiry: new Date(Date.now() + 3_600_000) });
      expect((await confirmarCodigo(c.id, cliente, cod)).status).toBe(200);
      expect(await estado(c.id)).toBe('accepted');
      expect((await confirmarCodigo(c.id, trabajador, cod.toLowerCase())).status).toBe(200);
      expect(await estado(c.id)).toBe('in_progress');
    });

    it('confirm-pairing: un código equivocado no arranca nada', async () => {
      const c = await contratoEn('accepted', { ...enLaVentana, pairingCode: codigo(), pairingExpiry: new Date(Date.now() + 3_600_000) });
      expect((await confirmarCodigo(c.id, cliente, 'QQQQQQ')).status).toBe(400);
      expect(await estado(c.id)).toBe('accepted');
    });

    it('force-start-pairing: desde "pendiente" o "listo" NO arranca (se saltearía aceptación y revisión)', async () => {
      for (const st of ['pending', 'ready', 'cancelled', 'disputed']) {
        const c = await contratoEn(st);
        const a = await iniciar(c.id, cliente);
        const b = await iniciar(c.id, trabajador);
        expect([st, a.status, b.status]).toEqual([st, 400, 400]);
        expect(await estado(c.id)).toBe(st);
      }
    });

    it('force-start-pairing («Empezar el trabajo antes»): desde "aceptado", con las dos partes, arranca y NO mueve la hora de fin', async () => {
      const c = await contratoEn('accepted', enLaVentana);
      expect((await iniciar(c.id, cliente)).status).toBe(200);
      expect(await estado(c.id)).toBe('accepted');
      const r = await iniciar(c.id, trabajador);
      expect(r.status).toBe(200);
      expect(r.body.graceMode).toBe(true);
      expect(await estado(c.id)).toBe('in_progress');
      const despues: any = await Contract.findByPk(c.id);
      expect(new Date(despues.endDate).getTime()).toBe(enLaVentana.endDate.getTime());
    });

    it('«Empezar el trabajo antes» antes de la ventana (más de EMPEZAR_ANTES_MINUTOS antes del inicio): 409 TODAVIA_NO_SE_PUEDE_EMPEZAR, y no queda nada anotado', async () => {
      const c = await contratoEn('accepted', { startDate: new Date(Date.now() + 3 * 3_600_000), endDate: new Date(Date.now() + 8 * 3_600_000), paymentStatus: 'escrow' });
      const r = await iniciar(c.id, cliente);
      expect([r.status, r.body.code]).toEqual([409, 'TODAVIA_NO_SE_PUEDE_EMPEZAR']);
      // El inicio es dentro de 3 horas: después de las 21 de Argentina cae al otro día y el mensaje suma la fecha («29/12 00:09»). Es lo buscado
      // (`textoDeHoraArgentina`), y la prueba fallaba tres horas por día (T29a de la spec 009).
      expect(r.body.message).toMatch(/Todavía no se puede empezar el trabajo: se habilita a las (\d{2}\/\d{2} )?\d{2}:\d{2} \(hora de Argentina\)/);
      const leido: any = await Contract.findByPk(c.id);
      expect([leido.status, leido.clientConfirmedPairing]).toEqual(['accepted', false]);
    });

    it('emparejarse con el código antes de la ventana tampoco arranca nada', async () => {
      const cod = codigo();
      const c = await contratoEn('accepted', { startDate: new Date(Date.now() + 3 * 3_600_000), endDate: new Date(Date.now() + 8 * 3_600_000), paymentStatus: 'escrow', pairingCode: cod, pairingExpiry: new Date(Date.now() + 3_600_000) });
      const r = await confirmarCodigo(c.id, cliente, cod);
      expect([r.status, r.body.code]).toEqual([409, 'TODAVIA_NO_SE_PUEDE_EMPEZAR']);
      expect(((await Contract.findByPk(c.id)) as any).clientConfirmedPairing).toBe(false);
    });

    it('sin la plata asegurada no se puede empezar antes (PLATA_SIN_ASEGURAR), con o sin código', async () => {
      const cod = codigo();
      const c = await contratoEn('accepted', { ...enLaVentana, paymentStatus: 'pending', escrowStatus: 'pending', pairingCode: cod, pairingExpiry: new Date(Date.now() + 3_600_000) });
      const a = await iniciar(c.id, cliente);
      const b = await confirmarCodigo(c.id, cliente, cod);
      expect([a.status, a.body.code, b.status, b.body.code]).toEqual([409, 'PLATA_SIN_ASEGURAR', 409, 'PLATA_SIN_ASEGURAR']);
      expect(await estado(c.id)).toBe('accepted');
    });

    it('con un pedido de cambio abierto no se puede empezar antes (HAY_UN_PEDIDO_ABIERTO)', async () => {
      const c = await contratoEn('accepted', enLaVentana);
      await ContractChangeRequest.create(
        { contractId: c.id, requestedBy: cliente.id, type: 'modify', status: 'pending', reason: 'Quiero mover la fecha de fin', newTerms: { note: 'prueba' }, expiresAt: new Date(Date.now() + 2 * 86_400_000) } as any,
        { validate: false },
      );
      const r = await iniciar(c.id, trabajador);
      expect([r.status, r.body.code]).toEqual([409, 'HAY_UN_PEDIDO_ABIERTO']);
      expect(await estado(c.id)).toBe('accepted');
      await ContractChangeRequest.destroy({ where: { contractId: c.id } });
    });
  });

  /* ---------------- extensiones ---------------- */

  describe('POST /api/contracts/:id/reject-extension', () => {
    it('una extensión rechazada queda rechazada de verdad: no se puede aprobar después', async () => {
      const c = await contratoEn('in_progress');
      await Contract.update(
        { extensionRequestedBy: cliente.id, extensionRequestedAt: new Date(), extensionDays: 3, extensionAmount: 6000 } as any,
        { where: { id: c.id } },
      );

      const rechazo = await request(app).post(`/api/contracts/${c.id}/reject-extension`).set(como(trabajador)).send({ reason: 'No puedo' });
      expect(rechazo.status).toBe(200);

      // antes: extensionRequestedBy quedaba puesto (Sequelize ignora los undefined al guardar)
      const fila: any = await Contract.findByPk(c.id);
      expect(fila.extensionRequestedBy ?? null).toBeNull();
      expect(fila.extensionDays ?? null).toBeNull();

      const aprobacion = await request(app).post(`/api/contracts/${c.id}/approve-extension`).set(como(trabajador)).send({});
      expect(aprobacion.status).toBe(400);
      expect(aprobacion.body.message).toContain('No hay solicitud de extensión pendiente');
    });

    it('queda anotado qué se pidió, quién lo pidió, quién lo rechazó, cuándo y por qué (no se pierde al vaciar la solicitud)', async () => {
      const c = await contratoEn('in_progress');
      const pedidaEl = new Date(Date.now() - 3_600_000);
      await Contract.update(
        { extensionRequestedBy: cliente.id, extensionRequestedAt: pedidaEl, extensionDays: 3, extensionAmount: 6000 } as any,
        { where: { id: c.id } },
      );

      const rechazo = await request(app).post(`/api/contracts/${c.id}/reject-extension`).set(como(trabajador)).send({ reason: 'No tengo lugar esa semana' });
      expect(rechazo.status).toBe(200);

      // en el propio contrato
      const fila: any = await Contract.findByPk(c.id);
      expect(fila.extensionHistory).toHaveLength(1);
      const h = fila.extensionHistory[0];
      expect(h).toMatchObject({
        status: 'rejected',
        extensionDays: 3,
        requestedBy: String(cliente.id),
        rejectedBy: String(trabajador.id),
        rejectionReason: 'No tengo lugar esa semana',
      });
      expect(Number(h.extensionAmount)).toBe(6000);
      expect(new Date(h.requestedAt).getTime()).toBe(pedidaEl.getTime());
      expect(h.rejectedAt).toBeTruthy();

      // y en el registro de auditoría, con la fecha que pone la base
      const evento: any = await AuditLog.findOne({ where: { action: 'CONTRACT_EXTENSION_REJECTED', targetId: String(c.id) } });
      expect(evento).not.toBeNull();
      expect(evento.createdAt).toBeTruthy();
      expect(String(evento.performedBy)).toBe(String(trabajador.id));
      const meta: any = leerMetadata(evento);
      expect(meta).toMatchObject({
        rechazadaPor: String(trabajador.id),
        pedidaPor: String(cliente.id),
        clienteId: String(cliente.id),
        trabajadorId: String(trabajador.id),
        motivo: 'No tengo lugar esa semana',
      });
      expect(Number(meta.dias)).toBe(3);
      expect(Number(meta.monto)).toBe(6000);
    });

    it('un segundo rechazo AGREGA al historial, no lo pisa', async () => {
      const c = await contratoEn('in_progress');
      const pedir = (dias: number) => Contract.update(
        { extensionRequestedBy: cliente.id, extensionRequestedAt: new Date(), extensionDays: dias, extensionAmount: 1000 } as any,
        { where: { id: c.id } },
      );

      await pedir(2);
      await request(app).post(`/api/contracts/${c.id}/reject-extension`).set(como(trabajador)).send({ reason: 'Primero no' });
      await pedir(5);
      await request(app).post(`/api/contracts/${c.id}/reject-extension`).set(como(trabajador)).send({ reason: 'Tampoco' });

      const fila: any = await Contract.findByPk(c.id);
      expect(fila.extensionHistory.map((h: any) => [h.extensionDays, h.rejectionReason])).toEqual([[2, 'Primero no'], [5, 'Tampoco']]);
    });

    it('sin motivo igual queda anotado el rechazo (motivo vacío, no perdido)', async () => {
      const c = await contratoEn('in_progress');
      await Contract.update(
        { extensionRequestedBy: cliente.id, extensionRequestedAt: new Date(), extensionDays: 1, extensionAmount: 0 } as any,
        { where: { id: c.id } },
      );

      const r = await request(app).post(`/api/contracts/${c.id}/reject-extension`).set(como(trabajador)).send({});

      expect(r.status).toBe(200);
      const fila: any = await Contract.findByPk(c.id);
      expect(fila.extensionHistory[0]).toMatchObject({ status: 'rejected', rejectedBy: String(trabajador.id) });
      expect(fila.extensionHistory[0].rejectionReason ?? null).toBeNull();
    });
  });

  describe('POST /api/contracts/:id/approve-extension', () => {
    it('una ampliación aprobada también queda en el historial del contrato, con quién la pidió y quién la aprobó', async () => {
      const c = await contratoEn('in_progress');
      const pedidaEl = new Date(Date.now() - 3_600_000);
      await Contract.update(
        { extensionRequestedBy: cliente.id, extensionRequestedAt: pedidaEl, extensionDays: 2, extensionAmount: 0 } as any,
        { where: { id: c.id } },
      );

      const r = await request(app).post(`/api/contracts/${c.id}/approve-extension`).set(como(trabajador)).send({});
      expect(r.status).toBe(200);

      const fila: any = await Contract.findByPk(c.id);
      expect(fila.hasBeenExtended).toBe(true);
      expect(fila.extensionHistory).toHaveLength(1);
      expect(fila.extensionHistory[0]).toMatchObject({
        status: 'approved',
        extensionDays: 2,
        requestedBy: String(cliente.id),
        approvedBy: String(trabajador.id),
      });
    });
  });

  /* ---------------- aceptar ---------------- */

  describe('POST /api/contracts/:id/accept', () => {
    it('al aceptar las dos partes pasa a "aceptado" SIN declarar dinero retenido que no existe', async () => {
      const c = await contratoEn('ready', { termsAcceptedByClient: false, termsAcceptedByDoer: false });
      const a = await request(app).put(`/api/contracts/${c.id}/accept`).set(como(cliente)).send({});
      expect(a.status).toBe(200);
      const b = await request(app).put(`/api/contracts/${c.id}/accept`).set(como(trabajador)).send({});
      expect(b.status).toBe(200);
      const despues: any = await Contract.findByPk(c.id);
      expect(despues.status).toBe('accepted');
      expect(despues.paymentStatus).toBe('pending'); // antes quedaba en "held" aunque no hubiera pago
    });
  });
});
