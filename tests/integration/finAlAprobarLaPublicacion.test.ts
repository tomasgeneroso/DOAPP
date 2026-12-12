import { describe, it, expect, afterAll, jest } from '@jest/globals';

/**
 * D-QA-02 (decisión del dueño, 12/12/2026): cuando el administrador aprueba una publicación con «No lo sé aún», se revisa en el momento
 * la regla de la fecha de fin para ese trabajo (no se agrega un barrido cada 5 minutos). Si el plazo ya venció, se cancela sola; si falta
 * menos de una hora, se le avisa al administrador; si falta más, no pasa nada.
 */
jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, { get: () => () => undefined }) }));
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));

import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';
import { revisarElFinAlPublicar, AVISO_AL_ADMIN_MINUTOS } from '../../server/jobs/suspendFlexibleEndDateJobs.js';
import { vencimientoDelFin } from '../../shared/jobs/fechaDeFinFlexible.js';

describe('Fecha de fin revisada al aprobar la publicación (D-QA-02)', () => {
  const usuarios: string[] = [];
  const trabajos: string[] = [];
  const inicio = new Date(Date.now() + 3 * 86_400_000);
  const vence = vencimientoDelFin(inicio);

  const trabajo = async (over: Record<string, unknown> = {}) => {
    const u = await crearUsuario({ role: 'client' });
    usuarios.push(u.id);
    const j = await crearTrabajo(u.id, { startDate: inicio, endDate: null, endDateFlexible: true, ...over });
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

  it('con el plazo vencido: se cancela sola, se le avisa a quien publicó y el admin recibe el motivo', async () => {
    const j = await trabajo();
    const r = await revisarElFinAlPublicar(j, new Date(vence.getTime() + 60_000));
    expect(r.suspendida).toBe(true);
    expect(r.avisoAlAdmin).toContain('se canceló sola');
    expect((await Job.findByPk(j.id))!.status).toBe('suspended');
    expect(await Notification.count({ where: { relatedId: j.id, recipientId: j.clientId } })).toBe(1);
  });

  it(`a menos de ${AVISO_AL_ADMIN_MINUTOS} min del vencimiento: queda publicada y el admin recibe el aviso`, async () => {
    const j = await trabajo();
    const r = await revisarElFinAlPublicar(j, new Date(vence.getTime() - 30 * 60_000));
    expect(r.suspendida).toBe(false);
    expect(r.avisoAlAdmin).toContain('en 30 min');
    expect((await Job.findByPk(j.id))!.status).toBe('open');
  });

  it('a más de una hora: sin aviso y sin cambios', async () => {
    const j = await trabajo();
    const r = await revisarElFinAlPublicar(j, new Date(vence.getTime() - 2 * 3_600_000));
    expect(r).toEqual({ suspendida: false, avisoAlAdmin: null });
    expect((await Job.findByPk(j.id))!.status).toBe('open');
  });

  it('con fecha de fin, o si no quedó abierta: no se revisa', async () => {
    const conFin = await trabajo({ endDateFlexible: false, endDate: new Date(inicio.getTime() + 86_400_000) });
    const rechazada = await trabajo({ status: 'cancelled' });
    const tarde = new Date(vence.getTime() + 60_000);
    expect((await revisarElFinAlPublicar(conFin, tarde)).avisoAlAdmin).toBeNull();
    expect((await revisarElFinAlPublicar(rechazada, tarde)).suspendida).toBe(false);
    expect((await Job.findByPk(rechazada.id))!.status).toBe('cancelled');
  });
});
