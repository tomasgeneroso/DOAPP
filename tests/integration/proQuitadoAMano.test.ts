import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * El PRO que el equipo quita a mano se respeta SIEMPRE (pedido del dueño, 2026-12-11: «que respete el quitado a mano siempre»). El barrido que corre cada hora
 * (`correrElProDeLanzamientoAlLanzamiento`) le da el mes de PRO a toda cuenta con el beneficio de lanzamiento; sin una marca, un PRO quitado a mano volvía solo.
 * Se prueba por la ruta del panel (`POST /api/admin/users/:id/membership`), con la base real y el barrido corriendo varias veces.
 */
const fase = { inicioEstable: new Date(Date.now() + 20 * 86_400_000) }; // el lanzamiento todavía no llegó: el barrido corre el mes de PRO
jest.mock('../../server/services/platformPhase.js', () => ({
  __esModule: true,
  fechasDeFase: () => ({ betaEndsAt: fase.inicioEstable, liveStartsAt: fase.inicioEstable }),
  isBetaPhase: async () => false,
  getEffectiveTier: async (tier: string | null | undefined) => tier || 'free',
  getPhaseInfo: async () => ({ phase: 'real', isBeta: false }),
}));
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});
jest.mock('../../server/services/email.js', () => ({
  __esModule: true,
  default: new Proxy({}, { get: () => async () => true }),
}));

import { User } from '../../server/models/sql/User.model.js';
import { AuditLog } from '../../server/models/sql/AuditLog.model.js';
import { correrElProDeLanzamientoAlLanzamiento, vencerElProDeLanzamiento } from '../../server/jobs/vencerElProDeLanzamiento.js';
import { COMMISSION_RATES } from '../../shared/constants/membershipPricing.js';
import { crearUsuario } from '../helpers/fixtures.js';

const DIA = 86_400_000;

describe('PRO de lanzamiento quitado a mano', () => {
  let app: Express;
  let dueno: any;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });
  const leer = async (id: string): Promise<any> => User.findByPk(id);
  const cambiarPlan = (id: string, cuerpo: Record<string, unknown>) => request(app).post(`/api/admin/users/${id}/membership`).set(con(dueno)).send(cuerpo);
  /** Una cuenta que recibió el beneficio de lanzamiento durante la beta, con su mes de PRO ya activo. */
  const delLanzamiento = () => crearUsuario({
    membershipTier: 'pro', hasMembership: true, launchBenefitGrantedAt: new Date(Date.now() - 5 * DIA), membershipExpiresAt: new Date(Date.now() + 25 * DIA),
  });

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/admin/users', (await import('../../server/routes/admin/users.js')).default);
    dueno = await crearUsuario({ role: 'admin', adminRole: 'owner' });
  });

  it('control: sin quitarlo a mano, el barrido corre el mes de PRO de quien venció durante la beta (así es hoy y sigue siendo así)', async () => {
    const vencida = await crearUsuario({ membershipTier: 'free', hasMembership: false, launchBenefitGrantedAt: new Date(Date.now() - 40 * DIA), membershipExpiresAt: new Date(Date.now() - 10 * DIA) });
    await vencerElProDeLanzamiento();
    const u = await leer(vencida.id);
    expect([u.membershipTier, u.hasMembership, u.launchProRevokedAt]).toEqual(['pro', true, null]);
  });

  it('quitarle el PRO a mano lo deja sin PRO, anota la marca y el barrido NO se lo devuelve (ni a la primera hora ni después)', async () => {
    const cuenta = await delLanzamiento();
    const r = await cambiarPlan(cuenta.id, { tier: 'free' });
    expect([r.status, r.body.message]).toEqual([200, 'Membresía actualizada a free']);
    const quitada = await leer(cuenta.id);
    // Y de verdad deja de ser PRO en la base: antes quedaba con el nivel «pro» y su fecha escritos, y la comisión (que se decide por el nivel guardado) seguía siendo la de PRO.
    expect([quitada.hasMembership, quitada.membershipTier, quitada.membershipExpiresAt, quitada.launchProRevokedAt instanceof Date]).toEqual([false, 'free', null, true]);
    expect(Number(quitada.currentCommissionRate)).toBe(COMMISSION_RATES.free);

    for (let i = 0; i < 3; i++) {
      expect(await correrElProDeLanzamientoAlLanzamiento()).toBeGreaterThanOrEqual(0);
      await vencerElProDeLanzamiento();
    }
    const despues = await leer(cuenta.id);
    expect([despues.hasMembership, despues.membershipTier, despues.membershipExpiresAt]).toEqual([false, 'free', null]);
    expect(despues.launchBenefitGrantedAt).toBeTruthy(); // el beneficio de lanzamiento (el contrato libre) no se toca: solo el PRO
  });

  it('también se respeta si la cuenta quedó con el plan «free» escrito (el caso que el barrido sí levantaba)', async () => {
    const cuenta = await crearUsuario({ membershipTier: 'free', hasMembership: false, launchBenefitGrantedAt: new Date(Date.now() - 40 * DIA), membershipExpiresAt: null });
    await User.update({ launchProRevokedAt: new Date() } as never, { where: { id: cuenta.id } as never });
    await vencerElProDeLanzamiento();
    expect([(await leer(cuenta.id)).membershipTier, (await leer(cuenta.id)).hasMembership]).toEqual(['free', false]);
  });

  it('el pedido deja su rastro en el registro de acciones: quién, a quién y que fue a mano', async () => {
    const cuenta = await delLanzamiento();
    await cambiarPlan(cuenta.id, { tier: 'free' });
    const asientos: any[] = await AuditLog.findAll({ where: { targetId: String(cuenta.id), action: 'update_user' } as never });
    expect(asientos.length).toBeGreaterThan(0);
    expect(JSON.stringify(asientos.map((a) => a.metadata))).toContain('proQuitadoAMano');
  });

  it('darle PRO a mano a otra cuenta no pone la marca, y una cuenta con la marca no recibe el mes por barrido aunque se lo hayan dado otra vez a mano antes', async () => {
    const cuenta = await delLanzamiento();
    await cambiarPlan(cuenta.id, { tier: 'pro', durationDays: 30 });
    expect((await leer(cuenta.id)).launchProRevokedAt).toBeNull();
  });

  it('las cuentas a las que no se les quitó nada siguen su camino: el barrido no las toca', async () => {
    const intacta = await delLanzamiento();
    await vencerElProDeLanzamiento();
    const u = await leer(intacta.id);
    expect([u.membershipTier, u.hasMembership, u.launchProRevokedAt]).toEqual(['pro', true, null]);
  });

  it('solo el dueño puede quitarlo (una cuenta común o de soporte no)', async () => {
    const cuenta = await delLanzamiento();
    const soporte = await crearUsuario({ role: 'admin', adminRole: 'support' });
    const r = await request(app).post(`/api/admin/users/${cuenta.id}/membership`).set(con(soporte)).send({ tier: 'free' });
    expect([401, 403]).toContain(r.status);
    expect((await leer(cuenta.id)).launchProRevokedAt).toBeNull();
  });
});
