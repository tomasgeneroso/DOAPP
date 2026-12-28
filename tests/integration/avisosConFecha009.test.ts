import { describe, it, expect, beforeAll, beforeEach, jest } from '@jest/globals';

/**
 * Spec 009, T24a: los avisos de plata dicen la fecha y salen una vez por hito, en la app, push y correo.
 *  - Al terminar un contrato, quien trabajó recibe «Cobraste $X: se liquida el …» con la fecha desde la que lo puede retirar. Un segundo cierre o el
 *    reintento no lo repiten, y ya no sale el aviso viejo («se transfiere», «a tu cuenta bancaria»).
 *  - El día en que un crédito se liquida, «Ya podés retirar $X», una sola vez, y nada para lo que todavía no llegó, lo frenado por un reclamo o lo que
 *    se liquidó antes de que existiera el aviso.
 */
const mockCron: { corrida: null | (() => Promise<void>) } = { corrida: null };
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: (_e: string, fn: () => Promise<void>) => { mockCron.corrida = fn; } } }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});

import { Op } from 'sequelize';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { Payment } from '../../server/models/sql/Payment.model.js';
import emailService from '../../server/services/email.js';
import { crearUsuario, crearTrabajo, crearContrato } from '../helpers/fixtures.js';
import { fechaArgentinaCorta } from '../../shared/pagos/plazosDeLaGarantia.js';

const DIA = 86400000;
const HORA = 3600000;

describe('009 T24a · avisos de plata con fecha, una vez por hito', () => {
  let cliente: any;
  let correo: jest.SpiedFunction<typeof emailService.sendAvisoDeCobro>;
  const avisosDe = (userId: string) => Notification.findAll({ where: { recipientId: userId } as any, order: [['createdAt', 'ASC']] });

  beforeAll(async () => {
    cliente = await crearUsuario();
  });
  beforeEach(() => {
    correo?.mockRestore();
    correo = jest.spyOn(emailService, 'sendAvisoDeCobro').mockResolvedValue(true);
  });

  const contratoTerminado = async (o: { finHace: number; estado?: string; titulo?: string }) => {
    const trabajador = await crearUsuario({ role: 'worker', balanceArs: 0 });
    const fin = new Date(Date.now() - o.finHace);
    const job = await crearTrabajo(cliente.id, { title: o.titulo || `Avisos ${Math.random()}`, status: 'completed', maxWorkers: 1, price: 5000 });
    const contrato: any = await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, {
      startDate: new Date(fin.getTime() - HORA), endDate: fin, status: o.estado || 'completed', price: 5000, commission: 0, paymentStatus: 'pending_payout',
      clientConfirmed: true, doerConfirmed: true, clientConfirmedAt: fin, doerConfirmedAt: fin, completedAt: fin,
    } as any);
    const pago: any = await Payment.create({
      contractId: contrato.id, payerId: cliente.id, recipientId: trabajador.id, amount: 5000, currency: 'ARS', status: 'held_escrow',
      paymentType: 'contract_payment', paymentMethod: 'bank_transfer', isEscrow: true, platformFee: 0, platformFeePercentage: 0, approvedAt: fin,
    } as any);
    return { trabajador, job, contrato, pago };
  };

  it('al terminar: «Cobraste $5.000: se liquida el …» con la fecha de liquidación, una sola vez, por la app y el correo', async () => {
    const { acreditarElCobroAlTerminar } = await import('../../server/services/cobroAlTerminar.js');
    const { trabajador, job, contrato, pago } = await contratoTerminado({ finHace: HORA, titulo: 'Pintar la reja' });

    await acreditarElCobroAlTerminar({ contract: contrato, payment: pago, job, monto: 5000 });
    const credito: any = await BalanceTransaction.findOne({ where: { relatedContractId: contrato.id, type: 'payment' } as any });
    const liquidaEl = fechaArgentinaCorta(credito.metadata.disponibleDesde, false);
    expect(new Date(credito.metadata.disponibleDesde).getTime()).toBeGreaterThan(Date.now() + 6 * DIA);

    let avisos = await avisosDe(trabajador.id);
    expect(avisos).toHaveLength(1);
    expect(avisos[0].title).toBe(`Cobraste $5.000: se liquida el ${liquidaEl}`);
    expect(avisos[0].message).toContain('«Pintar la reja» terminó y $5.000 entraron a tu saldo');
    expect(avisos[0].message).toContain(`Se liquidan el ${liquidaEl}: desde ese día los podés usar en la app o retirar`);
    expect(avisos[0].message).toContain('Si el cliente abre un reclamo antes, la fecha se frena');
    expect(avisos[0].message).not.toMatch(/transfer|cuenta bancaria|pronto/i);
    expect([avisos[0].category, (avisos[0] as any).actionUrl]).toEqual(['payment', '/withdrawals']);
    expect(correo).toHaveBeenCalledTimes(1);
    expect(correo.mock.calls[0].slice(0, 2)).toEqual([String(trabajador.id), `Cobraste $5.000: se liquida el ${liquidaEl}`]);

    // Un segundo cierre (o el reintento) no repite el aviso ni el correo.
    await acreditarElCobroAlTerminar({ contract: contrato, payment: pago, job, monto: 5000 });
    avisos = await avisosDe(trabajador.id);
    expect(avisos).toHaveLength(1);
    expect(correo).toHaveBeenCalledTimes(1);
  });

  it('el cierre automático deja un solo aviso al trabajador: el de la fecha, sin el viejo «se transfiere»', async () => {
    const { trabajador, contrato } = await contratoTerminado({ finHace: 3 * DIA, estado: 'awaiting_confirmation' });
    const { Contract } = await import('../../server/models/sql/Contract.model.js');
    await Contract.update({ status: 'awaiting_confirmation', clientConfirmed: false, doerConfirmed: true, awaitingConfirmationAt: new Date(Date.now() - 3 * DIA) } as any, { where: { id: contrato.id } as any });
    const { startAutoConfirmContractsJob } = await import('../../server/jobs/autoConfirmContracts.js');
    startAutoConfirmContractsJob();
    await mockCron.corrida!();
    await mockCron.corrida!();
    const avisos = await avisosDe(trabajador.id);
    const deCobro = avisos.filter((a: any) => /Cobraste|transfiere|retención/.test(a.title));
    expect(deCobro.map((a: any) => a.title)).toEqual([expect.stringMatching(/^Cobraste \$5\.000: se liquida el \d+\/\d+\/\d{4}$/)]);
    expect(avisos.some((a: any) => /se transfiere|cuenta bancaria/.test(a.message))).toBe(false);
  });

  describe('«ya podés retirar» el día en que se liquida', () => {
    const credito = async (o: { disponibleHace: number; estadoDelContrato?: string }) => {
      const { trabajador, job, contrato } = await contratoTerminado({ finHace: 10 * DIA, estado: o.estadoDelContrato, titulo: 'Arreglar la canilla' });
      const fila: any = await BalanceTransaction.create({
        userId: trabajador.id, type: 'payment', amount: 5000, balanceBefore: 0, balanceAfter: 5000, description: 'Cobro por el trabajo «Arreglar la canilla»',
        status: 'completed', relatedContractId: contrato.id,
        metadata: { jobId: job.id, contractId: contrato.id, disponibleDesde: new Date(Date.now() - o.disponibleHace).toISOString() },
      } as any);
      await trabajador.update({ balanceArs: 5000 } as any);
      return { trabajador, fila };
    };
    const liquidados = async (userId: string) =>
      (await avisosDe(userId)).filter((a: any) => a.title.startsWith('Ya podés retirar'));

    it('llegó la fecha: un aviso, aunque el barrido corra dos veces', async () => {
      const { avisarCobrosLiquidados } = await import('../../server/services/avisosDelCobro.js');
      const { trabajador, fila } = await credito({ disponibleHace: 60000 });
      await avisarCobrosLiquidados();
      await avisarCobrosLiquidados();
      const avisos = await liquidados(trabajador.id);
      expect(avisos).toHaveLength(1);
      expect(avisos[0].title).toBe('Ya podés retirar $5.000');
      expect(avisos[0].message).toBe('Se liquidaron $5.000 por el trabajo «Arreglar la canilla»: ya los podés usar en la app o retirar.');
      expect((avisos[0] as any).relatedId).toBe(String(fila.id));
      expect(correo.mock.calls.filter((c) => c[0] === String(trabajador.id))).toHaveLength(1);
    });

    it('nada para lo que todavía no llegó, lo frenado por un reclamo o lo liquidado antes de que existiera el aviso', async () => {
      const { avisarCobrosLiquidados, AVISOS_DE_LIQUIDACION_DESDE } = await import('../../server/services/avisosDelCobro.js');
      const futuro = await credito({ disponibleHace: -DIA });
      const conReclamo = await credito({ disponibleHace: 60000, estadoDelContrato: 'disputed' });
      const viejo = await credito({ disponibleHace: Date.now() - new Date(AVISOS_DE_LIQUIDACION_DESDE).getTime() + DIA });
      await avisarCobrosLiquidados();
      for (const p of [futuro, conReclamo, viejo]) expect(await liquidados(p.trabajador.id)).toHaveLength(0);

      // El reclamo se resuelve: el siguiente barrido lo avisa.
      const { Contract } = await import('../../server/models/sql/Contract.model.js');
      await Contract.update({ status: 'completed' } as any, { where: { id: conReclamo.fila.relatedContractId } as any });
      await avisarCobrosLiquidados();
      expect(await liquidados(conReclamo.trabajador.id)).toHaveLength(1);
    });
  });

  it('T24b · «Empezó el trabajo»: termina el … y se liquida el …, al trabajador en segunda persona, una sola vez', async () => {
    const trabajador = await crearUsuario({ role: 'worker' });
    const fin = new Date(Date.now() + 5 * HORA);
    const job = await crearTrabajo(cliente.id, { title: 'Cortar el pasto', status: 'in_progress', publicationPaid: true, selectedWorkers: [trabajador.id], maxWorkers: 1, price: 5000 } as any);
    const contrato: any = await crearContrato({ jobId: job.id, clientId: cliente.id, doerId: trabajador.id }, {
      startDate: new Date(Date.now() + HORA), endDate: fin, status: 'pending', price: 5000, commission: 0, paymentStatus: 'pending',
    } as any);
    // Una fecha pasada no pasa la validación al crear: se mueve después, directo en la base (como en cicloDelContrato.test.ts).
    const { sequelize } = await import('../../server/config/database.js');
    await sequelize.query(`UPDATE contracts SET start_date = now() - interval '1 hour' WHERE id = :id`, { replacements: { id: contrato.id } });
    await Payment.create({
      contractId: contrato.id, payerId: cliente.id, recipientId: trabajador.id, amount: 5000, currency: 'ARS', status: 'held_escrow',
      paymentType: 'contract_payment', paymentMethod: 'bank_transfer', isEscrow: true, platformFee: 0, platformFeePercentage: 0,
    } as any);
    const { iniciarContratosQueLlegaronASuHora } = await import('../../server/services/cicloDelContrato.js');
    const { conSistema } = await import('../../server/db/contextoRls.js');
    await conSistema(() => iniciarContratosQueLlegaronASuHora(new Date(), String(contrato.id)));
    await conSistema(() => iniciarContratosQueLlegaronASuHora(new Date(), String(contrato.id)));
    const { Contract } = await import('../../server/models/sql/Contract.model.js');
    expect(String(((await Contract.findByPk(contrato.id)) as any).status)).toBe('in_progress');

    const termina = fechaArgentinaCorta(fin);
    const deEmpezo = async (userId: string) => (await avisosDe(userId)).filter((a: any) => a.title === 'Empezó el trabajo');
    const alTrabajador = await deEmpezo(trabajador.id);
    expect(alTrabajador).toHaveLength(1);
    expect(alTrabajador[0].message).toContain(`El trabajo está en curso y termina el ${termina}.`);
    expect(alTrabajador[0].message).toMatch(/al terminar, el cobro se acredita en tu saldo y se liquida el \d+\/\d+\/\d{4} si no hay reclamos\./);
    expect(alTrabajador[0].message).toContain('tocá «Completé el trabajo»');
    const alCliente = (await deEmpezo(cliente.id)).filter((a: any) => String(a.relatedId) === String(contrato.id));
    expect(alCliente).toHaveLength(1);
    expect(alCliente[0].message).toContain('se acredita en el saldo del trabajador');
    expect(correo.mock.calls.filter((c) => c[1] === 'Empezó el trabajo').map((c) => c[0]).sort()).toEqual([String(cliente.id), String(trabajador.id)].sort());
  });

  it('los avisos de plata no cuentan en el tope semanal de las sugerencias', async () => {
    const { PREFIJOS_DE_AVISOS_CON_CONTEXTO } = await import('../../shared/momentos/momentos.js');
    const { PREFIJOS_DE_AVISOS_DEL_COBRO } = await import('../../server/services/avisosDelCobro.js');
    for (const p of PREFIJOS_DE_AVISOS_DEL_COBRO) expect(PREFIJOS_DE_AVISOS_CON_CONTEXTO.some((q) => p.startsWith(q) || q.startsWith(p))).toBe(false);
    expect(await Notification.count({ where: { title: { [Op.iLike]: '%se transfiere%' } } as any })).toBe(0);
  });
});
