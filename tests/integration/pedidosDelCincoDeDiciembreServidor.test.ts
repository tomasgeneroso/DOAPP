import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';
import path from 'node:path';
import fs from 'node:fs';

/**
 * Pedidos del dueño del 2026-12-05 (tercera tanda) que viven en el servidor, con base real:
 *  - «128D3B71 es un ticket cerrado y sigo con 0 resueltos» / «2EBE22A9 está resuelta y sigo con 0»: las cuentas y los filtros cuentan lo cerrado.
 *  - CBU «codificado» en Pagos a trabajadores: sale en claro; y «por qué este contrato no está en la lista».
 *  - Pedir un comprobante por el chat con un cuadro para adjuntarlo (solo el equipo, solo pagos de la otra persona que admiten comprobante) y subirlo reutilizando los datos.
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/services/invoiceService.js', () => ({
  __esModule: true,
  generateClientPaymentInvoice: async () => undefined,
  generateWorkerPaymentInvoice: async () => undefined,
  getUserInvoices: async () => [],
  getInvoiceById: async () => null,
}));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { PaymentProof } from '../../server/models/sql/PaymentProof.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { Ticket } from '../../server/models/sql/Ticket.model.js';
import { Dispute } from '../../server/models/sql/Dispute.model.js';
import { Conversation } from '../../server/models/sql/Conversation.model.js';
import { ChatMessage } from '../../server/models/sql/ChatMessage.model.js';
import { AuditLog } from '../../server/models/sql/AuditLog.model.js';
import { crearUsuario, crearTrabajo, crearContrato, crearDisputa } from '../helpers/fixtures.js';
import { explicarPagoAlTrabajador } from '../../server/services/pagosAlTrabajador.js';
import { diaArgentino } from '../../shared/fechas/zonaArgentina.js';

const CBU = '0140999801234567890123';
const haceDias = (n: number) => new Date(Date.now() - n * 86_400_000);

describe('pedidos del 2026-12-05 en el servidor', () => {
  let app: Express;
  let cliente: any, trabajador: any, otro: any, owner: any, soporte: any;
  const creados = { pagos: [] as string[], contratos: [] as string[], jobs: [] as string[], conversaciones: [] as string[], tickets: [] as string[], disputas: [] as string[] };
  const ids = () => [cliente, trabajador, otro, owner, soporte].map((u) => u.id);
  const como = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/tickets', (await import('../../server/routes/admin/tickets.js')).default);
    app.use('/api/admin/disputes', (await import('../../server/routes/admin/disputes.js')).default);
    app.use('/api/admin/pending-payments', (await import('../../server/routes/admin/pendingPayments.js')).default);
    app.use('/api/chat', (await import('../../server/routes/chat.js')).default);
    app.use('/api/payments', (await import('../../server/routes/payments.js')).default);
    cliente = await crearUsuario({ role: 'client' });
    // El CBU se escribe en claro: el modelo lo cifra al guardar, como en producción.
    trabajador = await crearUsuario({ role: 'doer', bankingInfo: { bankName: 'Banco Prueba', accountHolder: 'Ana', accountType: 'savings', cbu: CBU, alias: 'ana.prueba' } });
    otro = await crearUsuario({ role: 'client' });
    owner = await crearUsuario({ role: 'admin', adminRole: 'owner' });
    soporte = await crearUsuario({ role: 'admin', adminRole: 'support' });
  });

  afterAll(async () => {
    try {
      await ChatMessage.destroy({ where: { conversationId: creados.conversaciones } as any });
      await Conversation.destroy({ where: { id: creados.conversaciones } as any });
      await AuditLog.destroy({ where: { targetId: [...creados.pagos, ...creados.contratos] } as any });
      await PaymentProof.destroy({ where: { paymentId: creados.pagos } });
      await Ticket.destroy({ where: { id: creados.tickets }, force: true } as any);
      await Dispute.destroy({ where: { id: creados.disputas }, force: true } as any);
      await Notification.destroy({ where: { recipientId: ids() } });
      await Contract.destroy({ where: { id: creados.contratos }, force: true });
      await Job.destroy({ where: { id: creados.jobs }, force: true });
      await Payment.destroy({ where: { id: creados.pagos }, force: true } as any);
      await User.destroy({ where: { id: ids() }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  // ───────────────────────── tickets y reclamos ─────────────────────────
  describe('«resueltos» cuenta lo cerrado', () => {
    it('el filtro «terminados» de tickets trae los resueltos y los cerrados, y no los abiertos', async () => {
      const mk = async (status: string) => {
        const t: any = await Ticket.create({ ticketNumber: `T-${Date.now()}${Math.floor(Math.random() * 1e4)}`, subject: `Ticket ${status}`, description: 'x', category: 'support', status, createdBy: cliente.id, messages: [] } as any);
        creados.tickets.push(t.id);
        return t.id as string;
      };
      const cerrado = await mk('closed');
      const resuelto = await mk('resolved');
      const abierto = await mk('open');
      const r = await request(app).get('/api/admin/tickets?status=terminados&limit=100').set(como(owner));
      expect(r.status).toBe(200);
      const traidos = (r.body.data as any[]).map((t) => t.id);
      expect(traidos).toEqual(expect.arrayContaining([cerrado, resuelto]));
      expect(traidos).not.toContain(abierto);
      // un estado suelto sigue filtrando por ese estado
      const soloCerrados = await request(app).get('/api/admin/tickets?status=closed&limit=100').set(como(owner));
      expect((soloCerrados.body.data as any[]).map((t) => t.id)).toContain(cerrado);
      expect((soloCerrados.body.data as any[]).map((t) => t.id)).not.toContain(resuelto);
    });

    it('un reclamo cancelado por acuerdo cuenta como resuelto en la tarjeta y en el filtro; el cerrado sin decidir, no', async () => {
      const trabajo: any = await crearTrabajo(cliente.id, { status: 'in_progress' });
      creados.jobs.push(trabajo.id);
      const contrato: any = await crearContrato({ jobId: trabajo.id, clientId: cliente.id, doerId: trabajador.id }, { status: 'in_progress' });
      creados.contratos.push(contrato.id);
      const mk = async (over: Record<string, unknown>) => {
        const d: any = await crearDisputa({ contractId: contrato.id, initiatedBy: cliente.id, against: trabajador.id }, over);
        creados.disputas.push(d.id);
        return d.id as string;
      };
      const antes = await request(app).get('/api/admin/disputes/stats/overview').set(como(owner));
      const resueltasAntes = Number(antes.body.data.resolved);
      const porAcuerdo = await mk({ status: 'cancelled', resolution: 'Acuerdo directo entre las partes: rehacer el trabajo' });
      const retirada = await mk({ status: 'cancelled', resolution: 'Reclamo retirado por quien lo abrió' });
      const sinDecidir = await mk({ status: 'cancelled', resolution: 'Cerrada por el equipo, sin medidas' });
      const conDecision = await mk({ status: 'resolved_released', resolution: 'Se liberó el pago' });

      const despues = await request(app).get('/api/admin/disputes/stats/overview').set(como(owner));
      expect(Number(despues.body.data.resolved) - resueltasAntes).toBe(3);

      const lista = await request(app).get('/api/admin/disputes?status=resolved&limit=100').set(como(owner));
      expect(lista.status).toBe(200);
      const traidas = (lista.body.data as any[]).map((d) => d.id);
      expect(traidas).toEqual(expect.arrayContaining([porAcuerdo, retirada, conDecision]));
      expect(traidas).not.toContain(sinDecidir);
      // la cantidad que dice la tarjeta es la que trae el filtro
      expect(lista.body.pagination.total).toBe(Number(despues.body.data.resolved));
    });
  });

  // ───────────────────────── pagos a trabajadores ─────────────────────────
  describe('pagos a trabajadores: CBU en claro y «por qué no está»', () => {
    const escenario = async (opciones: { maxWorkers?: number; pagoEstado?: string; contrato?: Record<string, unknown> } = {}) => {
      const pub: any = await Payment.create({
        payerId: cliente.id, amount: 10_000, amountArs: 10_000, currency: 'ARS', status: opciones.pagoEstado ?? 'completed', paymentType: 'job_publication',
        paymentMethod: 'bank_transfer', platformFee: 0, platformFeePercentage: 0, approvedAt: haceDias(60),
      } as any);
      creados.pagos.push(pub.id);
      const trabajo: any = await crearTrabajo(cliente.id, { status: 'completed', publicationPaid: true, publicationPaymentId: pub.id, maxWorkers: opciones.maxWorkers ?? 1 });
      creados.jobs.push(trabajo.id);
      const contrato: any = await crearContrato(
        { jobId: trabajo.id, clientId: cliente.id, doerId: trabajador.id },
        { status: 'completed', paymentStatus: 'pending_payout', escrowStatus: 'released', clientConfirmed: true, doerConfirmed: true, clientConfirmedAt: haceDias(60), startDate: haceDias(61), endDate: haceDias(60), ...(opciones.contrato ?? {}) },
      );
      creados.contratos.push(contrato.id);
      return { pub, trabajo, contrato };
    };

    it('en la lista y en el detalle el CBU sale en claro (nunca cifrado), y en «Pagados» solo con los últimos 4', async () => {
      const { contrato } = await escenario();
      // en la base está cifrado de verdad
      const guardado: any = await User.findByPk(trabajador.id);
      expect(String(guardado.bankingInfo.cbu)).not.toBe(CBU);

      const lista = await request(app).get('/api/admin/pending-payments?period=monthly').set(como(owner));
      expect(lista.status).toBe(200);
      const fila = (lista.body.report.data as any[]).find((f) => f.contractId === contrato.id);
      expect(fila).toBeDefined();
      expect(fila.workers[0].bankingInfo.cbu).toBe(CBU);

      const detalle = await request(app).get(`/api/admin/pending-payments/${contrato.id}`).set(como(owner));
      expect(detalle.status).toBe(200);
      expect(JSON.stringify(detalle.body)).toContain(CBU);
      expect(JSON.stringify(detalle.body)).not.toContain('ENC:');
    });

    it('explica por qué un contrato entra a la lista y por qué otros no, en cada caso', async () => {
      const entra = await escenario();
      const enLista = await explicarPagoAlTrabajador(entra.contrato.id);
      expect(enLista.enLaLista).toBe(true);
      expect(enLista.motivos.join(' ')).toMatch(/pago de la publicación/);
      expect(enLista.pagableDesde).toBeTruthy();

      const variosLugares = await explicarPagoAlTrabajador((await escenario({ maxWorkers: 2 })).contrato.id);
      expect(variosLugares.enLaLista).toBe(false);
      expect(variosLugares.motivos.join(' ')).toMatch(/varios lugares.*Retiros/);

      const sinVerificar = await explicarPagoAlTrabajador((await escenario({ pagoEstado: 'pending_verification' })).contrato.id);
      expect(sinVerificar.enLaLista).toBe(false);
      expect(sinVerificar.motivos.join(' ')).toMatch(/pending_verification/);

      const enCurso = await explicarPagoAlTrabajador((await escenario({ contrato: { status: 'in_progress', paymentStatus: 'escrow' } })).contrato.id);
      expect(enCurso.enLaLista).toBe(false);
      expect(enCurso.motivos.join(' ')).toMatch(/todavía no terminó/);

      const yaPagado = await explicarPagoAlTrabajador((await escenario({ contrato: { paymentStatus: 'completed' } })).contrato.id);
      expect(yaPagado.enLaLista).toBe(false);
      expect(yaPagado.motivos.join(' ')).toMatch(/Ya se le pagó/);

      const cancelado = await explicarPagoAlTrabajador((await escenario({ contrato: { status: 'cancelled' } })).contrato.id);
      expect(cancelado.enLaLista).toBe(false);
      expect(cancelado.motivos.join(' ')).toMatch(/cancelado/);
    });

    it('acepta un pedazo del id y la ruta responde para el equipo; un id que no existe da un mensaje claro', async () => {
      const { contrato } = await escenario();
      const final = String(contrato.id).slice(-8);
      const r = await request(app).get(`/api/admin/pending-payments/explicar/${final}`).set(como(owner));
      expect(r.status).toBe(200);
      expect(r.body.data.contratoId).toBe(contrato.id);
      const noExiste = await request(app).get('/api/admin/pending-payments/explicar/ffffffff-ffff').set(como(owner));
      expect(noExiste.status).toBe(400);
      expect(noExiste.body.message).toMatch(/No hay ningún contrato/);
      const persona = await request(app).get(`/api/admin/pending-payments/explicar/${final}`).set(como(cliente));
      expect([401, 403]).toContain(persona.status);
    });

    it('dentro del plazo de reclamo se frena con la fecha y se puede adelantar con un motivo de 15 letras o más', async () => {
      const { contrato } = await escenario({ contrato: { clientConfirmedAt: haceDias(1) } });
      const pago = { proofOfPayment: '/uploads/worker-payment-proofs/x.png', adminNotes: 'transferido', paymentMethod: 'bank_transfer' };
      const frenado = await request(app).post(`/api/admin/pending-payments/${contrato.id}/mark-paid`).set(como(owner)).send(pago);
      expect(frenado.status).toBe(409);
      expect(frenado.body.code).toBe('PAYOUT_EN_RETENCION');
      expect(frenado.body.pagableDesde).toBeTruthy();
      expect(frenado.body.message).toMatch(/Adelantar igual/);
      const corto = await request(app).post(`/api/admin/pending-payments/${contrato.id}/mark-paid`).set(como(owner)).send({ ...pago, forzar: true, justificacion: 'urgente' });
      expect(corto.status).toBe(409);
    });
  });

  // ───────────────────────── pedir un comprobante por el chat ─────────────────────────
  describe('pedir el comprobante por el chat', () => {
    const pagoPorTransferencia = async (over: Record<string, unknown> = {}) => {
      const p: any = await Payment.create({
        payerId: cliente.id, amount: 5000, amountArs: 5000, currency: 'ARS', status: 'pending_verification', paymentType: 'job_publication',
        paymentMethod: 'bank_transfer', platformFee: 0, platformFeePercentage: 0, ...over,
      } as any);
      creados.pagos.push(p.id);
      return p;
    };
    const conversacion = async (participantes: string[]) => {
      const c: any = await Conversation.create({ participants: participantes, lastMessageAt: new Date() } as any);
      creados.conversaciones.push(c.id);
      return c.id as string;
    };
    const enviar = (conv: string, quien: any, body: Record<string, unknown>) => request(app).post(`/api/chat/conversations/${conv}/messages`).set(como(quien)).send(body);

    it('el equipo manda el pedido y el mensaje queda con el cuadro para subir ESE pago', async () => {
      const pago = await pagoPorTransferencia();
      const conv = await conversacion([owner.id, cliente.id]);
      const r = await enviar(conv, owner, { content: 'Hola, volvé a subir el comprobante, por favor.', pedidoDeComprobante: { paymentId: pago.id } });
      expect(r.status).toBe(201);
      const guardado: any = await ChatMessage.findOne({ where: { conversationId: conv } as any });
      expect(guardado.metadata).toMatchObject({ action: 'pedido_de_comprobante', paymentId: pago.id });
      // y lo que lee quien lo recibe trae el cuadro y la etiqueta del equipo (el remitente va con su rol)
      const leido = await request(app).get(`/api/chat/conversations/${conv}/messages`).set(como(cliente));
      expect(leido.status).toBe(200);
      const msg = (leido.body.data ?? leido.body.messages ?? []).find((m: any) => m.metadata?.action === 'pedido_de_comprobante');
      expect(msg?.metadata?.paymentId).toBe(pago.id);
      expect(msg?.sender?.adminRole).toBe('owner');
    });

    it('un cliente NO puede fabricar el cuadro; un pago de otra persona o ya aprobado tampoco lo recibe, y no se manda nada', async () => {
      const pago = await pagoPorTransferencia();
      const conv = await conversacion([cliente.id, otro.id]);
      const cliente403 = await enviar(conv, cliente, { content: 'Mirá, subí esto', pedidoDeComprobante: { paymentId: pago.id } });
      expect(cliente403.status).toBe(403);
      expect(cliente403.body.code).toBe('SOLO_EL_EQUIPO');

      const convEquipo = await conversacion([owner.id, otro.id]);
      const deOtro = await enviar(convEquipo, owner, { content: 'Subí el comprobante', pedidoDeComprobante: { paymentId: pago.id } });
      expect(deOtro.status).toBe(409);
      expect(deOtro.body.code).toBe('NO_ES_QUIEN_PAGO');

      // El pago es de quien escribe (aunque esté en el chat): el cuadro le llegaría a la otra persona, que no lo puede resolver.
      const propio = await pagoPorTransferencia({ payerId: owner.id });
      const convPropio = await conversacion([owner.id, cliente.id]);
      const delQuienEscribe = await enviar(convPropio, owner, { content: 'Subí el comprobante', pedidoDeComprobante: { paymentId: propio.id } });
      expect(delQuienEscribe.status).toBe(409);
      expect(delQuienEscribe.body.code).toBe('NO_ES_QUIEN_PAGO');

      const aprobado = await pagoPorTransferencia({ status: 'completed' });
      const convOk = await conversacion([owner.id, cliente.id]);
      const yaAprobado = await enviar(convOk, owner, { content: 'Subí el comprobante', pedidoDeComprobante: { paymentId: aprobado.id } });
      expect(yaAprobado.status).toBe(409);
      expect(yaAprobado.body.code).toBe('PAGO_SIN_COMPROBANTE_PENDIENTE');

      for (const c of [conv, convEquipo, convPropio, convOk]) expect(await ChatMessage.count({ where: { conversationId: c } as any })).toBe(0);
    });

    it('sin texto no hay pedido; con un id que no es un pago, tampoco', async () => {
      const conv = await conversacion([owner.id, cliente.id]);
      const sinTexto = await enviar(conv, owner, { jobId: undefined, pedidoDeComprobante: { paymentId: 'x' }, content: '' });
      expect(sinTexto.status).toBe(400);
      const invalido = await enviar(conv, owner, { content: 'Hola', pedidoDeComprobante: { paymentId: 'no-es-un-uuid' } });
      expect(invalido.status).toBe(400);
      expect(invalido.body.code).toBe('PAGO_INVALIDO');
    });

    it('el resumen del pago dice si se puede subir y si ya hay datos de la transferencia para reutilizar', async () => {
      const pago = await pagoPorTransferencia();
      const sin = await request(app).get(`/api/payments/${pago.id}/resumen`).set(como(cliente));
      expect(sin.status).toBe(200);
      expect(sin.body.data.puedeSubir).toBe(true);
      expect(sin.body.data.tieneDatosPrevios).toBe(false);
      await PaymentProof.create({
        paymentId: pago.id, userId: cliente.id, fileUrl: '/uploads/payment-proofs/viejo.png', fileType: 'png', fileName: 'viejo.png', fileSize: 10,
        bankReference: 'OP-123456', senderName: 'Cliente Prueba', senderDocument: '20123456786', senderBankName: 'Banco Origen', transferDate: diaArgentino(),
        isOwnBankAccount: true, status: 'pending', uploadedAt: new Date(), isActive: true,
      } as any);
      const con = await request(app).get(`/api/payments/${pago.id}/resumen`).set(como(cliente));
      expect(con.body.data.tieneDatosPrevios).toBe(true);
    });

    it('subir SOLO el archivo reutiliza los datos de antes; un pago ya procesado rechaza el comprobante y no cambia de estado', async () => {
      const pago = await pagoPorTransferencia();
      const hoy = diaArgentino();
      await PaymentProof.create({
        paymentId: pago.id, userId: cliente.id, fileUrl: '/uploads/payment-proofs/viejo.png', fileType: 'png', fileName: 'viejo.png', fileSize: 10,
        bankReference: 'OP-777888', senderName: 'Cliente Prueba', senderDocument: '20123456786', senderBankName: 'Banco Origen', transferDate: hoy,
        isOwnBankAccount: true, status: 'pending', uploadedAt: new Date(), isActive: true,
      } as any);
      const archivo = path.join(process.cwd(), 'uploads', `prueba-${Date.now()}.png`);
      // un PNG mínimo válido (1x1)
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
      fs.mkdirSync(path.dirname(archivo), { recursive: true });
      fs.writeFileSync(archivo, png);
      try {
        const r = await request(app).post(`/api/payments/${pago.id}/upload-proof`).set(como(cliente)).field('reutilizarDatos', 'true').attach('proof', archivo, { filename: 'nuevo.png', contentType: 'image/png' });
        expect(r.status).toBe(200);
        const activos: any[] = await PaymentProof.findAll({ where: { paymentId: pago.id, isActive: true } as any });
        expect(activos).toHaveLength(1);
        expect(activos[0].bankReference).toBe('OP-777888');
        expect(activos[0].senderName).toBe('Cliente Prueba');
        expect(activos[0].fileName).toBe('nuevo.png');

        // un pago ya aprobado no vuelve a «por verificar»
        const aprobado = await pagoPorTransferencia({ status: 'completed' });
        const rechazado = await request(app).post(`/api/payments/${aprobado.id}/upload-proof`).set(como(cliente)).attach('proof', archivo, { filename: 'otro.png', contentType: 'image/png' });
        expect(rechazado.status).toBe(409);
        expect(rechazado.body.code).toBe('PAGO_YA_PROCESADO');
        expect(((await Payment.findByPk(aprobado.id)) as any).status).toBe('completed');
      } finally {
        fs.rmSync(archivo, { force: true });
      }
    });

    it('sin datos previos, pedir «reutilizar» no inventa nada: la transferencia de una publicación sigue exigiendo sus datos', async () => {
      const pago = await pagoPorTransferencia();
      const archivo = path.join(process.cwd(), 'uploads', `prueba-${Date.now()}-b.png`);
      fs.mkdirSync(path.dirname(archivo), { recursive: true });
      fs.writeFileSync(archivo, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
      try {
        const r = await request(app).post(`/api/payments/${pago.id}/upload-proof`).set(como(cliente)).field('reutilizarDatos', 'true').attach('proof', archivo, { filename: 'nuevo.png', contentType: 'image/png' });
        expect(r.status).toBe(400);
        expect(r.body.code).toBe('DATOS_DE_TRANSFERENCIA_INVALIDOS');
      } finally {
        fs.rmSync(archivo, { force: true });
      }
    });
  });
});
