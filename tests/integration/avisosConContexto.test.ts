import { describe, it, expect, beforeEach, afterAll, jest } from '@jest/globals';

/**
 * Avisos según lo que la persona hizo (plan «Momentos DOAPP», pedido del dueño 2026-11-29): trabajo por confirmar, puntuación pendiente y publicación sin
 * postulaciones, con un tope semanal compartido. Con la base real y con el tiempo corrido.
 */
const correos = jest.fn<(plantilla: string, ...a: unknown[]) => void>();
jest.mock('../../server/services/email.js', () => ({
  __esModule: true,
  default: new Proxy({}, { get: (_t, nombre) => async (...a: unknown[]) => { correos(String(nombre), ...a); return true; } }),
}));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: { sendToUser: async () => true } }));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: () => undefined } }));

import { QueryTypes } from 'sequelize';
import { sequelize } from '../../server/config/database.js';
import { Notification } from '../../server/models/sql/Notification.model.js';
import { Review } from '../../server/models/sql/Review.model.js';
import { Contract } from '../../server/models/sql/Contract.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { User } from '../../server/models/sql/User.model.js';
import { enviarRecordatoriosDeConfirmacion } from '../../server/jobs/sendConfirmationReminders.js';
import { avisarPuntuacionesPendientes } from '../../server/jobs/avisoPuntuacionPendiente.js';
import { avisarPublicacionesSinPostulaciones } from '../../server/jobs/avisoSinPostulaciones.js';
import { crearContrato, crearTrabajo, crearUsuario } from '../helpers/fixtures.js';

const DIA = 86_400_000;
const personas: any[] = [];
const persona = async (extra: Record<string, unknown> = {}) => {
  const u = await crearUsuario(extra);
  personas.push(u);
  return u;
};
const avisos = async (u: any, titulo: string) => Notification.findAll({ where: { recipientId: u.id, title: titulo } as any }) as Promise<any[]>;
const marcas = async (u: any): Promise<string[]> =>
  ((await sequelize.query('SELECT moment_key FROM user_moments WHERE user_id = :id ORDER BY moment_key', { replacements: { id: u.id }, type: QueryTypes.SELECT })) as any[]).map((m) => m.moment_key);
const marcar = async (u: any, clave: string, haceDias: number) =>
  sequelize.query('INSERT INTO user_moments (user_id, moment_key, seen_at) VALUES (:id, :clave, :cuando)', { replacements: { id: u.id, clave, cuando: new Date(Date.now() - haceDias * DIA).toISOString() } });
const correosA = (u: any) => correos.mock.calls.filter((c) => JSON.stringify(c.slice(1)).includes(u.email) || JSON.stringify(c.slice(1)).includes(String(u.id))).length;

/** Un contrato entre dos personas nuevas, con su trabajo. */
async function armar(contrato: Record<string, unknown> = {}, trabajo: Record<string, unknown> = {}, cliente: any = null, trabajador: any = null) {
  const c = cliente || (await persona());
  const d = trabajador || (await persona({ role: 'doer' }));
  const t = await crearTrabajo(c.id, { title: 'Pintar la cocina', status: 'in_progress', ...trabajo });
  const k = await crearContrato({ jobId: t.id, clientId: c.id, doerId: d.id }, contrato);
  return { cliente: c, trabajador: d, trabajo: t, contrato: k };
}
/** Cómo queda un contrato terminado: las dos confirmaciones, y la segunda es la que lo cierra. */
const cerradoHace = (dias: number) => ({ status: 'completed', clientConfirmed: true, doerConfirmed: true, clientConfirmedAt: new Date(Date.now() - (dias + 1) * DIA), doerConfirmedAt: new Date(Date.now() - dias * DIA) });
const terminado = (haceDias: number) => armar(cerradoHace(haceDias), { status: 'completed' });

describe('avisos según lo que la persona hizo', () => {
  beforeEach(() => { correos.mockClear(); });

  afterAll(async () => {
    try {
      const ids = personas.map((p) => p.id);
      await sequelize.query('DELETE FROM user_moments WHERE user_id IN (:ids)', { replacements: { ids } });
      await Notification.destroy({ where: { recipientId: ids } as any });
      await Review.destroy({ where: { reviewerId: ids } as any });
      await Contract.destroy({ where: { clientId: ids } as any });
      await Job.destroy({ where: { clientId: ids } as any, force: true });
      await User.destroy({ where: { id: ids } as any, force: true });
    } catch { /* la limpieza no hace fallar la prueba */ }
  });

  describe('trabajo por confirmar', () => {
    const vencido = (contrato: Record<string, unknown> = {}) => armar(contrato, { startDate: new Date(Date.now() - 2 * DIA), endDate: new Date(Date.now() - 3_600_000) });

    it('al llegar la fecha de fin avisa a las dos partes una sola vez, dice el plazo y cuenta para el tope', async () => {
      const { cliente, trabajador, contrato } = await vencido();
      await enviarRecordatoriosDeConfirmacion();
      await enviarRecordatoriosDeConfirmacion();
      for (const u of [cliente, trabajador]) {
        const a = await avisos(u, 'Falta tu confirmación');
        expect(a).toHaveLength(1);
        expect(a[0].message).toContain('24 horas');
        expect(a[0].type).toBe('confirm_remind');
        // (toda cuenta nueva nace además con la marca del cambio de políticas vigente)
        expect((await marcas(u)).filter((m) => !m.startsWith('politicas:'))).toEqual([`por_confirmar:${contrato.id}`]);
        expect(correosA(u)).toBe(1);
      }
      expect(((await Contract.findByPk(contrato.id)) as any).confirmationReminderSent).toBe(true);
    });

    it('solo a quien todavía no confirmó, y sale aunque el tope de la semana esté lleno', async () => {
      const { cliente, trabajador } = await vencido({ doerConfirmed: true });
      await marcar(cliente, 'resena_pendiente:aaaaaaaa-0000-0000-0000-000000000001', 1);
      await marcar(cliente, 'sin_postulaciones:aaaaaaaa-0000-0000-0000-000000000002', 2);
      await enviarRecordatoriosDeConfirmacion();
      expect(await avisos(cliente, 'Falta tu confirmación')).toHaveLength(1);
      expect(await avisos(trabajador, 'Falta tu confirmación')).toHaveLength(0);
    });

    it('antes de la fecha de fin no avisa', async () => {
      const { cliente } = await armar({}, { startDate: new Date(Date.now() - DIA), endDate: new Date(Date.now() + 2 * DIA) });
      await enviarRecordatoriosDeConfirmacion();
      expect(await avisos(cliente, 'Falta tu confirmación')).toHaveLength(0);
    });
  });

  describe('puntuación pendiente', () => {
    const TITULO = 'Falta tu puntuación';

    it('a los 2 días avisa a las dos partes, por la campana y por correo, una sola vez', async () => {
      const { cliente, trabajador, contrato } = await terminado(3);
      await avisarPuntuacionesPendientes();
      await avisarPuntuacionesPendientes();
      for (const u of [cliente, trabajador]) {
        const a = await avisos(u, TITULO);
        expect(a).toHaveLength(1);
        expect([a[0].actionUrl, String(a[0].relatedId)]).toEqual([`/contracts/${contrato.id}`, String(contrato.id)]);
        expect(correosA(u)).toBe(1);
      }
    });

    it.each([['recién terminado (1 día)', 1], ['terminado hace más de 3 semanas', 30]])('%s: no avisa', async (_caso, dias) => {
      const { cliente } = await terminado(dias);
      await avisarPuntuacionesPendientes();
      expect(await avisos(cliente, TITULO)).toHaveLength(0);
    });

    it('quien ya puntuó no recibe nada; quien dejó la puntuación a medias, sí', async () => {
      const { cliente, trabajador, contrato } = await terminado(3);
      await Review.create({ contractId: contrato.id, reviewerId: cliente.id, reviewedId: trabajador.id, reviewedRole: 'doer', rating: 5, comment: 'Muy bien hecho todo', source: 'full' } as any);
      await Review.create({ contractId: contrato.id, reviewerId: trabajador.id, reviewedId: cliente.id, reviewedRole: 'client', rating: 4, comment: 'A medias todavía', source: 'post_work_draft' } as any);
      await avisarPuntuacionesPendientes();
      expect(await avisos(cliente, TITULO)).toHaveLength(0);
      expect(await avisos(trabajador, TITULO)).toHaveLength(1);
    });

    it('quien apagó los avisos de contratos no lo recibe; quien apagó los correos lo ve solo en la campana', async () => {
      const sinAvisos = await persona({ notificationPreferences: { email: true, contractUpdate: false } });
      const sinCorreos = await persona({ role: 'doer', notificationPreferences: { email: false, contractUpdate: true } });
      await armar(cerradoHace(3), { status: 'completed' }, sinAvisos, sinCorreos);
      await avisarPuntuacionesPendientes();
      expect(await avisos(sinAvisos, TITULO)).toHaveLength(0);
      expect(await avisos(sinCorreos, TITULO)).toHaveLength(1);
      expect(correosA(sinCorreos)).toBe(0);
    });

    it('con dos avisos en los últimos 7 días espera; con marcas viejas o de otra cosa, avisa', async () => {
      const lleno = await terminado(3);
      await marcar(lleno.cliente, 'sin_postulaciones:aaaaaaaa-0000-0000-0000-000000000003', 1);
      await marcar(lleno.cliente, 'por_confirmar:aaaaaaaa-0000-0000-0000-000000000004', 6);
      const libre = await terminado(3);
      await marcar(libre.cliente, 'sin_postulaciones:aaaaaaaa-0000-0000-0000-000000000005', 8);
      await marcar(libre.cliente, 'por_confirmar:aaaaaaaa-0000-0000-0000-000000000006', 20);
      await marcar(libre.cliente, 'bienvenida', 1);
      await marcar(libre.cliente, 'primer_cobro', 1);
      await avisarPuntuacionesPendientes();
      expect(await avisos(lleno.cliente, TITULO)).toHaveLength(0);
      expect(await avisos(libre.cliente, TITULO)).toHaveLength(1);
    });

    it('con varios trabajos terminados a la vez, llega uno por corrida y nunca más de dos en la semana', async () => {
      const cliente = await persona();
      for (let i = 0; i < 4; i++) await armar(cerradoHace(3 + i), { status: 'completed' }, cliente);
      await avisarPuntuacionesPendientes();
      expect(await avisos(cliente, TITULO)).toHaveLength(1);
      await avisarPuntuacionesPendientes();
      await avisarPuntuacionesPendientes();
      expect(await avisos(cliente, TITULO)).toHaveLength(2);
    });
  });

  describe('publicación sin postulaciones: también respeta el tope compartido', () => {
    const TITULO = 'Tu publicación puede recibir más respuestas';
    const publicar = async (c: any) => crearTrabajo(c.id, { status: 'open', createdAt: new Date(Date.now() - 2 * DIA), reviewedAt: new Date(Date.now() - 2 * DIA) });

    it('con lugar avisa; con el tope lleno por otros avisos, espera', async () => {
      const conLugar = await persona();
      const lleno = await persona();
      await publicar(conLugar);
      await publicar(lleno);
      await marcar(lleno, 'resena_pendiente:aaaaaaaa-0000-0000-0000-000000000007', 1);
      await marcar(lleno, 'por_confirmar:aaaaaaaa-0000-0000-0000-000000000008', 2);
      await avisarPublicacionesSinPostulaciones();
      expect(await avisos(conLugar, TITULO)).toHaveLength(1);
      expect(await avisos(lleno, TITULO)).toHaveLength(0);
    });
  });
});
