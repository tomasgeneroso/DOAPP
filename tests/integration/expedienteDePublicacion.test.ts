import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * El expediente de una publicación en el panel de administración: quién la creó/revisó/canceló, el pago que la respalda, los movimientos de
 * saldo que generó (con quién los hizo), una cronología y alertas de lo que no cierra (por ejemplo, plata devuelta de una publicación sin ningún pago
 * detrás; el caso de un pago aprobado por quien pagó está en pagoAprobadoPorQuienPago.test.ts).
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import BalanceTransaction from '../../server/models/sql/BalanceTransaction.model.js';
import { alertasDeLaPublicacion } from '../../server/services/expedienteDePublicacion.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('expediente de una publicación (admin)', () => {
  let app: Express;
  let admin: any, dueno: any, comun: any;
  const jobs: string[] = [];
  const pagos: string[] = [];
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/jobs', (await import('../../server/routes/admin/jobs.js')).default);
    admin = await crearUsuario({ role: 'admin', adminRole: 'admin' });
    dueno = await crearUsuario({ role: 'client', dniVerified: true });
    comun = await crearUsuario({ role: 'client' });
  });

  afterAll(async () => {
    try {
      await Notification.destroy({ where: { recipientId: [admin.id, dueno.id] } });
      await BalanceTransaction.destroy({ where: { userId: dueno.id }, force: true } as any);
      await Job.destroy({ where: { id: jobs }, force: true });
      await Payment.destroy({ where: { id: pagos }, force: true } as any);
      await User.destroy({ where: { id: [admin.id, dueno.id, comun.id] }, force: true });
    } catch {
      /* la limpieza no puede hacer fallar el test */
    }
  });

  it('una devolución de una publicación sin pago se marca como alerta ALTA, con quién la canceló y la cronología en orden', async () => {
    const { acreditarSaldo } = await import('../../server/services/quotePayment.js');
    const t = await crearTrabajo(dueno.id, {
      title: 'try', status: 'cancelled', price: 400000, publicationPaid: true, publicationPaymentId: null,
      cancelledById: dueno.id, cancelledByRole: 'owner', cancelledAt: new Date(), cancellationReason: 'Lo cancelé yo',
    });
    jobs.push(t.id);
    await acreditarSaldo(String(dueno.id), 431956.8, 'Saldo a favor por cancelación de "try"', {
      relatedModel: 'Job', relatedId: t.id, tipo: 'refund',
      metadata: { origen: 'cancelacion', reason: 'job_cancelled_sin_trabajador', jobId: String(t.id), jobPrice: 400000, actor: { id: String(dueno.id), tipo: 'cliente' }, disponibleDesde: new Date().toISOString() },
    });

    const r = await request(app).get(`/api/admin/jobs/${t.id}/expediente`).set(con(admin));
    expect(r.status).toBe(200);
    const e = r.body.data;

    expect(e.publicacion.titulo).toBe('try');
    expect(e.publicacion.canceladaPor.email).toBe(dueno.email);
    expect(e.publicacion.canceladaComo).toBe('owner');
    expect(e.pago).toBeNull();

    // la alerta que importa
    const alta = e.alertas.find((a: any) => a.nivel === 'alta');
    expect(alta.titulo).toMatch(/nunca se cobró/);
    expect(alta.detalle).toContain('431.956,80');
    expect(alta.queHacer).toMatch(/ajustarSaldo/);

    // el movimiento dice quién lo hizo y que no tiene pago detrás
    const m = e.movimientos.find((x: any) => x.tipo === 'refund');
    expect(m.sinPago).toBe(true);
    expect(m.hechoPor.tipo).toBe('cliente');
    expect(m.hechoPor.persona.email).toBe(dueno.email);
    expect(m.usuario.email).toBe(dueno.email);

    // cronología ordenada, con la publicación, la devolución y la cancelación
    const fechas = e.linea.map((x: any) => x.fecha);
    expect([...fechas].sort()).toEqual(fechas);
    expect(e.linea.map((x: any) => x.titulo).join('|')).toMatch(/Publicación creada.*|Cancelada/);
    expect(e.linea.some((x: any) => /Devolución \(sin pago detrás\)/.test(x.titulo))).toBe(true);
  });

  it('con un pago real detrás no hay alerta alta; aparecen el pago y quién lo confirmó', async () => {
    const { acreditarSaldo } = await import('../../server/services/quotePayment.js');
    const p: any = await Payment.create({
      payerId: dueno.id, recipientId: dueno.id, amount: 5000, amountArs: 5000, currency: 'ARS', status: 'held_escrow', paymentType: 'job_publication',
      paymentMethod: 'mercadopago', platformFee: 0, mercadopagoStatus: 'approved', mercadopagoPaymentId: 'MP-123',
    } as any);
    pagos.push(p.id);
    const t = await crearTrabajo(dueno.id, { title: 'con pago', status: 'cancelled', price: 5000, publicationPaid: true, publicationPaymentId: p.id });
    jobs.push(t.id);
    await acreditarSaldo(String(dueno.id), 5000, 'Saldo a favor', { relatedModel: 'Job', relatedId: t.id, tipo: 'refund', metadata: { origen: 'cancelacion', reason: 'job_cancelled_sin_trabajador', jobId: String(t.id), pagoId: String(p.id), actor: { id: String(dueno.id), tipo: 'cliente' } } });

    const e = (await request(app).get(`/api/admin/jobs/${t.id}/expediente`).set(con(admin))).body.data;
    expect(e.alertas.filter((a: any) => a.nivel === 'alta')).toEqual([]);
    expect(e.pago.monto).toBe(5000);
    expect(e.pago.confirmadoPor).toMatch(/Mercado Pago/);
    expect(e.pago.mercadoPago.id).toBe('MP-123');
  });

  it('después de descontarlo con un ajuste manual atado a la publicación, la alerta pasa a ser un dato («ya se corrigió») y el ajuste figura en el expediente', async () => {
    const { acreditarSaldo, debitarSaldo } = await import('../../server/services/quotePayment.js');
    const t = await crearTrabajo(dueno.id, { title: 'corregida', status: 'cancelled', price: 3000, publicationPaid: true, publicationPaymentId: null, cancelledById: dueno.id, cancelledByRole: 'owner' });
    jobs.push(t.id);
    await acreditarSaldo(String(dueno.id), 3000, 'Saldo a favor', { relatedModel: 'Job', relatedId: t.id, tipo: 'refund', metadata: { origen: 'cancelacion', reason: 'job_cancelled_sin_trabajador', jobId: String(t.id), actor: { id: String(dueno.id), tipo: 'cliente' }, disponibleDesde: new Date().toISOString() } });
    expect(((await request(app).get(`/api/admin/jobs/${t.id}/expediente`).set(con(admin))).body.data.alertas[0]).nivel).toBe('alta');

    await debitarSaldo(String(dueno.id), 3000, 'Ajuste manual: devolución sin cobro', { tipo: 'adjustment', metadata: { origen: 'ajuste_manual', motivo: 'sin cobro', corrigeLaPublicacion: String(t.id) } });
    const e = (await request(app).get(`/api/admin/jobs/${t.id}/expediente`).set(con(admin))).body.data;
    expect(e.alertas.filter((a: any) => a.nivel === 'alta')).toEqual([]);
    expect(e.alertas.some((a: any) => /ya se corrigió/.test(a.titulo))).toBe(true);
    expect(e.movimientos.some((m: any) => m.origen === 'ajuste_manual' && m.monto === -3000)).toBe(true);
    expect(e.linea.some((x: any) => /Ajuste manual/.test(x.titulo))).toBe(true);
  });

  it('el caso de la captura del dueño: muestra con cuánto se creó, el cambio de precio, las postulaciones, y avisa que figura en curso sin contrato', async () => {
    const { Proposal } = await import('../../server/models/sql/Proposal.model.js');
    const persona: any = await crearUsuario({ role: 'doer' });
    const t = await crearTrabajo(dueno.id, {
      title: 'flete', status: 'in_progress', price: 20000, selectedWorkers: [persona.id],
      workerAllocations: [{ workerId: persona.id, allocatedAmount: 40000, percentage: 100, allocatedAt: new Date(Date.now() - 7_200_000).toISOString() }],
      priceHistory: [
        { oldPrice: 40000, newPrice: 35000, reason: 'Pedido que no se aceptó', changedAt: new Date(Date.now() - 5_400_000), pedidoEl: new Date(Date.now() - 6_000_000).toISOString(), resultado: 'rechazado' },
        { oldPrice: 40000, newPrice: 20000, reason: 'Menos cosas para llevar', changedAt: new Date(Date.now() - 3_600_000), refundedToBalance: 20000 },
      ],
    });
    jobs.push(t.id);
    await Proposal.create({ jobId: t.id, clientId: dueno.id, freelancerId: persona.id, coverLetter: 'Me interesa', proposedPrice: 40000, estimatedDuration: 1, status: 'approved', approvedBy: 'cliente', approvedAt: new Date(Date.now() - 7_200_000) } as any);

    const e = (await request(app).get(`/api/admin/jobs/${t.id}/expediente`).set(con(admin))).body.data;
    expect([e.publicacion.precio, e.publicacion.precioOriginal]).toEqual([20000, 40000]);
    const titulos = e.linea.map((x: any) => x.titulo);
    expect(e.linea.find((x: any) => x.titulo === 'Publicación creada').monto).toBe(40000);
    expect(titulos).toEqual(expect.arrayContaining([
      'Cambio de precio pedido: $40.000,00 → $35.000,00',
      'Cambio de precio sin aplicar (no se aceptó): $40.000,00 → $35.000,00',
      'Precio cambiado: $40.000,00 → $20.000,00',
      'Postulación recibida', 'Postulación elegida: a mano (quien publicó)', 'Persona elegida: se le asignó el presupuesto',
    ]));
    expect(e.linea.find((x: any) => x.titulo === 'Precio cambiado: $40.000,00 → $20.000,00').detalle).toBe('Menos cosas para llevar · $20.000,00 a favor del dueño');
    expect(e.postulaciones.lista).toEqual([expect.objectContaining({ estado: 'approved', elegidaPor: 'cliente', elegidaEl: expect.any(String), persona: expect.objectContaining({ id: persona.id }) })]);
    expect(e.alertas.find((a: any) => a.codigo === 'en-curso-sin-contrato')).toMatchObject({ nivel: 'alta' });
  });

  it('un cambio todavía esperando respuesta también figura; un trabajo en curso CON contrato no da esa alerta', async () => {
    const { crearContrato } = await import('../helpers/fixtures.js');
    const persona: any = await crearUsuario({ role: 'doer' });
    const t = await crearTrabajo(dueno.id, {
      title: 'con pedido', status: 'in_progress', price: 40000,
      budgetChangeRequest: { id: 'p', estado: 'esperando_respuesta', precioAnterior: 40000, precioNuevo: 30000, motivo: 'Menos trabajo', pedidoPor: dueno.id, pedidoEl: new Date().toISOString(), elegidos: [] },
    });
    jobs.push(t.id);
    await crearContrato({ jobId: t.id, clientId: dueno.id, doerId: persona.id }, { status: 'in_progress' });
    const e = (await request(app).get(`/api/admin/jobs/${t.id}/expediente`).set(con(admin))).body.data;
    expect(e.linea.find((x: any) => /Cambio de precio pedido y todavía sin aplicar/.test(x.titulo)).detalle).toBe('Menos trabajo · falta que acepten');
    expect(e.publicacion.precioOriginal).toBe(40000);
    expect(e.alertas.some((a: any) => a.codigo === 'en-curso-sin-contrato')).toBe(false);
  });

  it('cada renglón muestra lo que valía EN ESE MOMENTO, sin códigos internos ni pasos repetidos', async () => {
    const { crearContrato } = await import('../helpers/fixtures.js');
    const { Proposal } = await import('../../server/models/sql/Proposal.model.js');
    const { AuditLog } = await import('../../server/models/sql/AuditLog.model.js');
    const persona: any = await crearUsuario({ role: 'doer' });
    const hace = (min: number) => new Date(Date.now() - min * 60_000);
    // Se eligió por $40.000 y después el presupuesto bajó a $32.000: el contrato y la asignación hoy dicen $32.000.
    const t = await crearTrabajo(dueno.id, {
      title: 'bajó después de elegir', status: 'in_progress', price: 32000, selectedWorkers: [persona.id],
      workerAllocations: [{ workerId: persona.id, allocatedAmount: 32000, percentage: 100, allocatedAt: hace(60).toISOString() }],
      priceHistory: [{ oldPrice: 40000, newPrice: 32000, reason: 'Habitación más chica', changedAt: hace(10), pedidoEl: hace(30).toISOString() }],
    });
    jobs.push(t.id);
    await Proposal.create({ jobId: t.id, clientId: dueno.id, freelancerId: persona.id, coverLetter: 'Me interesa', proposedPrice: 40000, estimatedDuration: 1, status: 'approved', approvedBy: 'cliente', approvedAt: hace(60) } as any);
    await crearContrato({ jobId: t.id, clientId: dueno.id, doerId: persona.id }, { status: 'pending', price: 32000, originalPrice: 40000, priceModificationHistory: [{ previousPrice: 40000, newPrice: 32000, modifiedBy: dueno.id, modifiedAt: hace(10), reason: 'Habitación más chica' }] });
    for (const [accion, quien] of [['budget.change_requested', dueno.id], ['budget.change_accepted', persona.id], ['budget.change_applied', null]] as Array<[string, string | null]>) {
      await AuditLog.create({ action: accion, category: 'payment', severity: 'medium', description: `paso ${accion}`, targetModel: 'Job', targetId: t.id, performedBy: quien || undefined, actor: quien ? `user:${quien}` : 'system' } as any);
    }

    const e = (await request(app).get(`/api/admin/jobs/${t.id}/expediente`).set(con(admin))).body.data;
    const renglon = (titulo: RegExp) => e.linea.find((x: any) => titulo.test(x.titulo));
    expect(renglon(/^Persona elegida/).monto).toBe(40000);
    expect(renglon(/^Contrato creado/).monto).toBe(40000);
    // El contrato de hoy sigue diciendo lo de hoy.
    expect(e.contratos[0].precio).toBe(32000);
    const titulos: string[] = e.linea.map((x: any) => x.titulo);
    expect(titulos.filter((x) => x.startsWith('budget.'))).toEqual([]);
    expect(titulos).toContain('Aceptaron el cambio de presupuesto');
    expect(titulos.filter((x) => /Cambio de precio pedido/.test(x))).toHaveLength(1);
    expect(titulos.filter((x) => /Precio cambiado/.test(x))).toHaveLength(1);
    expect(renglon(/^Postulación recibida/).detalle).toBe('hoy: aceptada');
    // La pestaña de auditoría conserva todos los pasos.
    expect(e.auditoria.map((a: any) => a.accion)).toEqual(expect.arrayContaining(['budget.change_requested', 'budget.change_accepted', 'budget.change_applied']));
  });

  it('el del 27/11: dice cuándo quedó aceptada y que no la eligió nadie, y con cuánto se creó aunque la baja no esté en el historial', async () => {
    const { Proposal } = await import('../../server/models/sql/Proposal.model.js');
    const { acreditarSaldo } = await import('../../server/services/quotePayment.js');
    const persona: any = await crearUsuario({ role: 'doer' });
    // Como lo dejó el código viejo y su corrección: el historial solo tiene la CORRECCIÓN ($20.000 → $40.000).
    const t = await crearTrabajo(dueno.id, {
      title: 'flete del 27', status: 'in_progress', price: 40000, doerId: persona.id,
      priceHistory: [{ oldPrice: 20000, newPrice: 40000, reason: 'Corrección: se había bajado el presupuesto con una persona ya elegida', changedAt: new Date(Date.now() + 60_000) }],
    });
    jobs.push(t.id);
    // La postulación nació aceptada (botón «aceptar directo»): sin hora de elección ni quién.
    const p: any = await Proposal.create({ jobId: t.id, clientId: dueno.id, freelancerId: persona.id, coverLetter: 'Aplicación directa', proposedPrice: 40000, estimatedDuration: 1, status: 'approved' } as any);
    await acreditarSaldo(String(dueno.id), 20000, 'Saldo a favor por bajar el precio', { relatedModel: 'Job', relatedId: t.id, tipo: 'refund', metadata: { origen: 'baja_de_precio', reason: 'price_decrease', jobId: String(t.id), oldPrice: 40000, newPrice: 20000, disponibleDesde: new Date().toISOString() } });

    const e = (await request(app).get(`/api/admin/jobs/${t.id}/expediente`).set(con(admin))).body.data;

    expect(e.publicacion.precioOriginal).toBe(40000);
    expect(e.linea.find((x: any) => x.titulo === 'Publicación creada').monto).toBe(40000);
    expect(e.linea.find((x: any) => x.titulo === 'Precio cambiado: $40.000,00 → $20.000,00').detalle).toBe('Quedó anotado solo en el movimiento de plata.');
    const eleccion = e.linea.find((x: any) => x.titulo === 'Postulación aceptada al enviarse (no la eligió nadie)');
    expect(eleccion).toBeTruthy();
    expect(new Date(eleccion.fecha).getTime()).toBe(new Date(p.createdAt).getTime());
    expect(eleccion.detalle).toContain('No fue la selección automática');
    expect(e.postulaciones.lista[0]).toMatchObject({ elegidaPor: 'directa', horaAproximada: false, elegidaEl: expect.any(String) });
    expect(e.alertas.find((a: any) => a.codigo === 'en-curso-sin-contrato').queHacer).toContain(`revisarCoherenciaDeEstados.ts --publicacion=${t.id}`);
  });

  it('solo administradores; uno inexistente es 404; un id inválido es 400', async () => {
    expect((await request(app).get(`/api/admin/jobs/${jobs[0]}/expediente`).set(con(comun))).status).toBeGreaterThanOrEqual(401);
    expect((await request(app).get('/api/admin/jobs/00000000-0000-4000-8000-000000000000/expediente').set(con(admin))).status).toBe(404);
    expect((await request(app).get('/api/admin/jobs/no-es-un-id/expediente').set(con(admin))).status).toBe(400);
  });

  it('las alertas por sí solas: devolver más de lo pagado, doble devolución y pago sin confirmar', () => {
    const base = {
      estado: 'cancelled', precio: 5000, figuraPagada: true, pagoId: 'p1', pagadaConSaldo: false, creditoVinculado: 0, pausadaPorAdmin: false, reprogramada: false, duenoNombre: 'Ana',
      pago: { monto: 5000, moneda: 'ARS', estado: 'held_escrow' },
    };
    expect(alertasDeLaPublicacion({ ...base, devoluciones: [{ monto: 5000, pagoId: 'p1' }] })).toEqual([]);
    const demas = alertasDeLaPublicacion({ ...base, devoluciones: [{ monto: 5000, pagoId: 'p1' }, { monto: 5000, pagoId: 'p1' }] });
    expect(demas.map((a) => a.titulo)).toEqual(expect.arrayContaining(['Se devolvió más de lo que se pagó', 'El mismo pago se devolvió más de una vez']));
    expect(demas.every((a) => a.nivel === 'alta')).toBe(true);
    const sinConfirmar = alertasDeLaPublicacion({ ...base, pago: { monto: 5000, moneda: 'ARS', estado: 'pending_verification' }, devoluciones: [] });
    expect(sinConfirmar[0].titulo).toMatch(/pending_verification/);
    // pagada con saldo: la devolución sin pago anotado es legítima
    expect(alertasDeLaPublicacion({ ...base, pagoId: null, pago: null, pagadaConSaldo: true, devoluciones: [{ monto: 5000, pagoId: null }] })).toEqual([]);
  });

  it('plata a favor del dueño pendiente de liquidar: se avisa (informativo) con el monto y la fecha, y NO cuenta como devuelta', () => {
    const base = {
      estado: 'cancelled', precio: 5000, figuraPagada: true, pagoId: 'p1', pagadaConSaldo: false, creditoVinculado: 0, pausadaPorAdmin: false, reprogramada: false, duenoNombre: 'Ana',
      pago: { monto: 5000, moneda: 'ARS', estado: 'held_escrow' }, devoluciones: [] as Array<{ monto: number; pagoId: string | null }>,
    };
    const alertas = alertasDeLaPublicacion({ ...base, pendientes: [{ monto: 5000, disponibleDesde: '2026-11-02T12:00:00.000Z' }] });
    expect(alertas).toHaveLength(1);
    expect(alertas[0]).toMatchObject({ nivel: 'info', titulo: 'Hay plata a favor del dueño pendiente de liquidar' });
    expect(alertas[0].detalle).toContain('$5.000');
    expect(alertas[0].detalle).toMatch(/NO están en el saldo de Ana/);
    expect(alertas[0].detalle).toContain(new Date('2026-11-02T12:00:00.000Z').toLocaleDateString('es-AR'));
    // sin pendientes, ninguna alerta nueva
    expect(alertasDeLaPublicacion({ ...base, pendientes: [] })).toEqual([]);
  });
});
