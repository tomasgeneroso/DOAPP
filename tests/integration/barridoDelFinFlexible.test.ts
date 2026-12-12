import { describe, it, expect, afterAll, jest } from '@jest/globals';

/**
 * H-03 (informe del 12/12): L2755 (a cotizar, 2 lugares, «No lo sé aún», inicio a menos de 24 h) seguía abierta más de 12 h después del plazo.
 * Se reproduce el caso con la corrida del barrido a una hora dada, y se comprueba que una segunda corrida no la reabre ni repite el aviso.
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';
import { barrerFinesFlexibles } from '../../server/jobs/suspendFlexibleEndDateJobs.js';

describe('barrido de la fecha de fin flexible (H-03)', () => {
  const usuarios: string[] = [];
  const trabajos: string[] = [];

  const trabajo = async (over: Record<string, unknown>) => {
    const u = await crearUsuario({ role: 'client' });
    usuarios.push(u.id);
    const j = await crearTrabajo(u.id, { endDate: null, endDateFlexible: true, ...over });
    trabajos.push(j.id);
    return j;
  };

  afterAll(async () => {
    try {
      await Notification.destroy({ where: { relatedId: trabajos } });
      await Job.destroy({ where: { id: trabajos }, force: true });
      await User.destroy({ where: { id: usuarios }, force: true });
    } catch { /* la limpieza no puede hacer fallar el test */ }
  });

  it('una a cotizar de 2 lugares, sin fin y con el inicio en 11 h: se cancela sola una vez', async () => {
    const j = await trabajo({ pricingMode: 'quote', price: 0, maxWorkers: 2, publicationPaid: false, startDate: new Date(Date.now() + 11 * 3_600_000) });
    await barrerFinesFlexibles();
    expect((await Job.findByPk(j.id))!.status).toBe('suspended');
    await barrerFinesFlexibles();
    expect((await Job.findByPk(j.id))!.status).toBe('suspended');
    expect(await Notification.count({ where: { relatedId: j.id, recipientId: j.clientId } })).toBe(1);
  });

  it('cancelada por falta de fin que ya cargó la fecha de fin: vuelve a publicarse; una que suspendió un admin, no', async () => {
    const inicio = new Date(Date.now() + 10 * 3_600_000);
    const conFinNuevo = await trabajo({ status: 'suspended', startDate: inicio, endDate: new Date(inicio.getTime() + 86_400_000) });
    const sinFin = await trabajo({ status: 'suspended', startDate: inicio });
    const delAdmin = await trabajo({ status: 'suspended', previousStatus: 'open', startDate: inicio, endDate: new Date(inicio.getTime() + 86_400_000) });
    await barrerFinesFlexibles();
    const reabierta = (await Job.findByPk(conFinNuevo.id))!;
    expect(reabierta.status).toBe('open');
    expect(reabierta.endDateFlexible).toBe(false);
    expect((await Job.findByPk(sinFin.id))!.status).toBe('suspended');
    expect((await Job.findByPk(delAdmin.id))!.status).toBe('suspended');
  });

  it('con más de 24 h para el inicio no se toca; con fecha de fin tampoco', async () => {
    const lejos = await trabajo({ startDate: new Date(Date.now() + 30 * 3_600_000) });
    const conFin = await trabajo({ endDateFlexible: false, startDate: new Date(Date.now() + 5 * 3_600_000), endDate: new Date(Date.now() + 30 * 3_600_000) });
    await barrerFinesFlexibles();
    expect((await Job.findByPk(lejos.id))!.status).toBe('open');
    expect((await Job.findByPk(conFin.id))!.status).toBe('open');
  });
});
