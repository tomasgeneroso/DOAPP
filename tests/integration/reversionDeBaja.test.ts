import { describe, it, expect, jest } from '@jest/globals';

/**
 * El caso real de staging (2026-11-27): un trabajo de $40.000 se bajó a $20.000 con una persona ya elegida y acreditó $20.000. La corrección devuelve el precio y el
 * contrato a $40.000 y saca lo acreditado con un asiento (o anula lo que estaba pendiente), una sola vez.
 */
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => undefined }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { Proposal } from '../../server/models/sql/Proposal.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { sequelize } from '../../server/config/database.js';
import { conSistema } from '../../server/db/contextoRls.js';
import { acreditarSaldo, acreditarSaldoPendiente } from '../../server/services/quotePayment.js';
import { revertirBajaDePresupuesto } from '../../server/services/reversionDeBaja.js';
import { comprobarSaldoContraLibro, acreditadoAlSaldoPorElPago } from '../../server/services/controlesDeDinero.js';
import { saldoRetirable } from '../../server/services/liberacionDeSaldo.js';
import { analizarCambio } from '../../server/services/cambioDePresupuesto.js';
import { crearUsuario, crearTrabajo, crearContrato, pagarLaPublicacion } from '../helpers/fixtures.js';

const callado = () => undefined;

const casoDeStaging = async (opciones: { pendiente: boolean; contratoBajado?: boolean; sinElegido?: boolean }) => {
  const cliente: any = await crearUsuario({ role: 'client' });
  const trabajador: any = await crearUsuario({ role: 'doer' });
  const trabajo: any = await crearTrabajo(cliente.id, { price: 40000, status: 'in_progress', publicationPaid: true, pricingMode: 'fixed' });
  await pagarLaPublicacion(trabajo, { paymentMethod: 'mercadopago' });
  const contrato: any = opciones.sinElegido ? null : await crearContrato({ jobId: trabajo.id, clientId: cliente.id, doerId: trabajador.id }, { status: 'in_progress', price: opciones.contratoBajado ? 20000 : 40000, commission: 0, totalPrice: opciones.contratoBajado ? 20000 : 40000 });
  await conSistema(() => Job.update({ price: 20000 } as any, { where: { id: trabajo.id } as any }));
  const ref = { relatedModel: 'Job', relatedId: trabajo.id, metadata: { reason: 'price_decrease', jobId: trabajo.id, oldPrice: 40000, newPrice: 20000 } };
  if (opciones.pendiente) await conSistema(() => acreditarSaldoPendiente(cliente.id, 20000, 'Saldo a favor por bajar el precio', { ...ref, metadata: { ...ref.metadata, disponibleDesde: new Date(Date.now() + 86_400_000).toISOString() } }));
  else await conSistema(() => acreditarSaldo(cliente.id, 20000, 'Saldo a favor por bajar el precio', ref));
  return { cliente, trabajador, trabajo, contrato };
};
const estado = async (c: any) => {
  const j: any = await conSistema(() => Job.findByPk(c.trabajo.id));
  const k: any = c.contrato ? await conSistema(() => Contract.findByPk(c.contrato.id)) : null;
  const u: any = await conSistema(() => User.findByPk(c.cliente.id));
  return { precio: Number(j.price), contrato: k ? Number(k.price) : null, saldo: Number(u.balanceArs) };
};

describe('deshacer una baja de presupuesto hecha con alguien elegido', () => {
  it('la vista previa dice qué haría y no toca nada', async () => {
    const c = await casoDeStaging({ pendiente: false });
    const lineas: string[] = [];
    const r = await conSistema(() => revertirBajaDePresupuesto({ publicacion: c.trabajo.id, aplicar: false }, (t) => lineas.push(t)));
    expect(r).toMatchObject({ aplicado: false, precioAntes: 20000, precioDespues: 40000, aDescontar: 20000 });
    expect(lineas.join('\n')).toMatch(/vista previa/);
    expect(await estado(c)).toEqual({ precio: 20000, contrato: 40000, saldo: 20000 });
  });

  it.each([[false], [true]])('devuelve el precio a 40.000 y saca lo acreditado (contrato también bajado: %s)', async (contratoBajado) => {
    const c = await casoDeStaging({ pendiente: false, contratoBajado });
    await conSistema(() => revertirBajaDePresupuesto({ publicacion: c.trabajo.id, aplicar: true }, callado));
    expect(await estado(c)).toEqual({ precio: 40000, contrato: 40000, saldo: 0 });
    expect((await conSistema(() => comprobarSaldoContraLibro(c.cliente.id, 0))).cierra).toBe(true);
    await expect(conSistema(() => revertirBajaDePresupuesto({ publicacion: c.trabajo.id, aplicar: true }, callado))).rejects.toThrow(/no tiene bajas/i);
    expect((await estado(c)).saldo).toBe(0);
  });

  it('después de deshacerla no queda rastro que trabe: otra plata se puede retirar, el pago vuelve a figurar sin devolver y una baja legítima se puede hacer', async () => {
    const c = await casoDeStaging({ pendiente: false });
    await conSistema(() => revertirBajaDePresupuesto({ publicacion: c.trabajo.id, aplicar: true }, callado));
    // Plata que no viene de ese trabajo: toda disponible (el crédito anulado ya no «espera»).
    await conSistema(() => acreditarSaldo(c.cliente.id, 7000, 'Otro saldo de la prueba', { tipo: 'bonus' }));
    expect((await conSistema(() => saldoRetirable(c.cliente.id, 7000))).disponible).toBe(7000);
    const j: any = await conSistema(() => Job.findByPk(c.trabajo.id));
    expect(await acreditadoAlSaldoPorElPago(String(j.publicationPaymentId))).toBe(0);
    // Sin el contrato de por medio, bajar de nuevo encuentra el dinero completo.
    await conSistema(() => Contract.destroy({ where: { jobId: c.trabajo.id } as any, force: true }));
    await conSistema(() => j.update({ status: 'open', selectedWorkers: [], doerId: null }));
    const a = await conSistema(() => analizarCambio(j, 30000));
    expect([a.puede, a.bloqueo?.codigo, a.aFavor]).toEqual([true, undefined, 10000]);
  });

  it('si lo acreditado estaba pendiente, se anula y nunca llega al saldo', async () => {
    const c = await casoDeStaging({ pendiente: true });
    const r = await conSistema(() => revertirBajaDePresupuesto({ publicacion: c.trabajo.id, aplicar: true }, callado));
    expect([r.pendienteAnulado, r.aDescontar]).toEqual([20000, 0]);
    expect(await estado(c)).toEqual({ precio: 40000, contrato: 40000, saldo: 0 });
    const fila: any = await conSistema(() => BalanceTransaction.findOne({ where: { userId: c.cliente.id, type: 'refund' } as any }));
    expect(fila.status).toBe('failed');
  });

  it('sin nadie elegido antes de la baja de precio no toca nada, y antes de decirlo muestra la cronología con fechas', async () => {
    const c = await casoDeStaging({ pendiente: false, sinElegido: true });
    const lineas: string[] = [];
    await expect(conSistema(() => revertirBajaDePresupuesto({ publicacion: c.trabajo.id, aplicar: true }, (t) => lineas.push(t)))).rejects.toThrow(/no aparece nadie elegido.*bajas de precio/i);
    const texto = lineas.join('\n');
    expect(texto).toMatch(/Cronología \(hora argentina\)/);
    expect(texto).toMatch(/\d{1,2}\/\d{1,2}\/\d{4}.*BAJA DE PRECIO \$40\.000,00 → \$20\.000,00/);
    expect(texto).toMatch(/Pago [0-9a-f]{8}: job_publication/);
    expect(texto).toMatch(/no encontré a nadie elegido antes de esa hora/);
    expect(texto).not.toMatch(/@/); // sin correos
    expect((await estado(c)).saldo).toBe(20000);
  });

  it('un contrato creado DESPUÉS de la baja no se revierte solo; con --forzar sí, y sin --aplicar sigue siendo vista previa', async () => {
    const c = await casoDeStaging({ pendiente: false, sinElegido: true });
    const despues: any = await crearContrato({ jobId: c.trabajo.id, clientId: c.cliente.id, doerId: c.trabajador.id }, { status: 'in_progress', price: 20000, commission: 0, totalPrice: 20000 });
    await expect(conSistema(() => revertirBajaDePresupuesto({ publicacion: c.trabajo.id, aplicar: true }, callado))).rejects.toThrow(/--forzar/);
    const lineas: string[] = [];
    const vista = await conSistema(() => revertirBajaDePresupuesto({ publicacion: c.trabajo.id, aplicar: false, forzar: true }, (t) => lineas.push(t)));
    expect(vista).toMatchObject({ aplicado: false, precioDespues: 40000, aDescontar: 20000 });
    expect(lineas.join('\n')).toMatch(/con --forzar/);
    expect((await estado(c)).saldo).toBe(20000);
    await conSistema(() => revertirBajaDePresupuesto({ publicacion: c.trabajo.id, aplicar: true, forzar: true }, callado));
    const contrato: any = await conSistema(() => Contract.findByPk(despues.id));
    expect([(await estado(c)).precio, Number(contrato.price), (await estado(c)).saldo]).toEqual([40000, 40000, 0]);
  });

  it('alcanza como prueba una postulación elegida antes de la baja, aunque no haya quedado el contrato', async () => {
    const c = await casoDeStaging({ pendiente: false, sinElegido: true });
    await conSistema(() => Proposal.create({ jobId: c.trabajo.id, clientId: c.cliente.id, freelancerId: c.trabajador.id, coverLetter: 'Me interesa', proposedPrice: 40000, estimatedDuration: 1, status: 'approved', approvedBy: 'cliente', approvedAt: new Date(Date.now() - 3_600_000) } as any));
    const lineas: string[] = [];
    await conSistema(() => revertirBajaDePresupuesto({ publicacion: c.trabajo.id, aplicar: true }, (t) => lineas.push(t)));
    expect(lineas.join('\n')).toMatch(/NO correspondía, la postulación [0-9a-f]{8} se había elegido/);
    expect(await estado(c)).toEqual({ precio: 40000, contrato: null, saldo: 0 });
  });

  it('la cronología dice lo que se le asignó EN ESE MOMENTO, no el monto de hoy', async () => {
    const c = await casoDeStaging({ pendiente: true, sinElegido: true });
    // La asignación y el contrato guardan el monto de HOY ($20.000); al elegir eran $40.000.
    await conSistema(() => Job.update({ workerAllocations: [{ workerId: c.trabajador.id, allocatedAmount: 20000, percentage: 100, allocatedAt: new Date(Date.now() - 3_600_000).toISOString() }] } as any, { where: { id: c.trabajo.id } as any }));
    await conSistema(() => crearContrato({ jobId: c.trabajo.id, clientId: c.cliente.id, doerId: c.trabajador.id }, { status: 'pending', price: 20000, priceModificationHistory: [{ previousPrice: 40000, newPrice: 20000, modifiedBy: c.cliente.id, modifiedAt: new Date(), reason: 'prueba' }] }));
    const { datosDeLaPublicacion, lineasDeLaCronologia } = await import('../../server/services/cronologiaDePublicacion.js');
    const trabajo: any = await conSistema(() => Job.findByPk(c.trabajo.id));
    const texto = lineasDeLaCronologia(trabajo, await datosDeLaPublicacion(trabajo)).join('\n');
    expect(texto).toMatch(/Se le asignó \$40\.000,00 del presupuesto/);
    expect(texto).not.toMatch(/Se le asignó \$20\.000,00/);
    expect(texto).toMatch(/creado \(hoy: pending, \$20\.000,00\)/);
  });

  it('alcanza como prueba que el presupuesto ya estuviera asignado a una persona, aunque no haya contrato ni hora en la postulación', async () => {
    const c = await casoDeStaging({ pendiente: true, sinElegido: true });
    await conSistema(() => Job.update({ workerAllocations: [{ workerId: c.trabajador.id, allocatedAmount: 40000, percentage: 100, allocatedAt: new Date(Date.now() - 3_600_000).toISOString() }] } as any, { where: { id: c.trabajo.id } as any }));
    const lineas: string[] = [];
    await conSistema(() => revertirBajaDePresupuesto({ publicacion: c.trabajo.id, aplicar: true }, (t) => lineas.push(t)));
    const texto = lineas.join('\n');
    expect(texto).toMatch(/Se le asignó \$40\.000,00 del presupuesto/);
    expect(texto).toMatch(/NO correspondía, a la persona [0-9a-f]{8} se le había asignado el presupuesto/);
    expect(texto).toMatch(/todavía no es saldo porque la pasarela no liberó el pago; no tiene que ver con elegir a alguien/);
    expect((await estado(c)).precio).toBe(40000);
  });

  it('también alcanza una postulación que figura elegida y no cambió desde antes de la baja; si cambió después, lo dice y no toca nada', async () => {
    const conPostulacion = async (cambioHace: string) => {
      const c = await casoDeStaging({ pendiente: false, sinElegido: true });
      const p: any = await conSistema(() => Proposal.create({ jobId: c.trabajo.id, clientId: c.cliente.id, freelancerId: c.trabajador.id, coverLetter: 'Me interesa', proposedPrice: 40000, estimatedDuration: 1, status: 'approved' } as any));
      await conSistema(() => sequelize.query(`UPDATE proposals SET created_at = now() - interval '2 hours', updated_at = now() ${cambioHace} WHERE id = :id`, { replacements: { id: p.id } }));
      await conSistema(() => Notification.create({ recipientId: c.trabajador.id, title: '¡Propuesta aprobada!', message: 'x', type: 'success', category: 'contract', relatedModel: 'Job', relatedId: c.trabajo.id } as any));
      return c;
    };
    const antes = await conPostulacion("- interval '1 hour'");
    const lineas: string[] = [];
    await conSistema(() => revertirBajaDePresupuesto({ publicacion: antes.trabajo.id, aplicar: false }, (t) => lineas.push(t)));
    expect(lineas.join('\n')).toMatch(/NO correspondía, la postulación [0-9a-f]{8} figura elegida y no cambió desde/);
    expect(lineas.join('\n')).toMatch(/Aviso enviado: «¡Propuesta aprobada!»/);

    const despues = await conPostulacion('');
    const otras: string[] = [];
    await expect(conSistema(() => revertirBajaDePresupuesto({ publicacion: despues.trabajo.id, aplicar: true }, (t) => otras.push(t)))).rejects.toThrow(/No toqué nada/);
    expect(otras.join('\n')).toMatch(/Postulaciones: [0-9a-f]{8} figura «approved» \(último cambio/);
  });

  it('un contrato anterior que hoy está cancelado no alcanza solo: lo avisa como pista', async () => {
    const c = await casoDeStaging({ pendiente: false });
    await conSistema(() => Contract.update({ status: 'cancelled' } as any, { where: { id: c.contrato.id } as any }));
    const lineas: string[] = [];
    await expect(conSistema(() => revertirBajaDePresupuesto({ publicacion: c.trabajo.id, aplicar: true }, (t) => lineas.push(t)))).rejects.toThrow(/No toqué nada/);
    expect(lineas.join('\n')).toMatch(/Ojo: el contrato [0-9a-f]{8} es anterior y hoy está cancelled/);
  });
});
