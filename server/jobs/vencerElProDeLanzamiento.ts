import cron from 'node-cron';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { conSistema } from '../db/contextoRls.js';
import { logEvento } from '../utils/auditLog.js';
import { fallaDeTarea } from '../services/avisarFalla.js';
import { fechasDeFase } from '../services/platformPhase.js';
import { POLITICAS } from '../../shared/constants/policies.js';

/**
 * Cuando se termina el mes de PRO gratis del beneficio de lanzamiento (`otorgarContratosLibres`), la cuenta vuelve a su plan.
 *
 * La comisión de PRO se decide por el nivel guardado en la cuenta (`membership_tier`), no por la fecha de vencimiento: sin este barrido, quien recibió el mes
 * gratis quedaría con la comisión reducida de PRO para siempre. Solo toca cuentas con PRO vencido que recibieron el beneficio de lanzamiento y que NO tienen una
 * membresía paga activa (la tabla `memberships`): a quien paga PRO no se le toca nada.
 *
 * Se ejecuta cada hora. Cada cuenta que vuelve a su plan queda anotada en el registro de auditoría (qué valía y por qué).
 */
/**
 * El mes de PRO del lanzamiento empieza con el lanzamiento a producción (regla del dueño, 2026-12-09; ver
 * `inicioDelProDeLanzamiento`). Las cuentas que lo recibieron durante la beta tienen un vencimiento calculado desde el día en
 * que se otorgó: se corre al inicio de la fase estable más el mes. Si la beta ya les había hecho vencer el mes (volvieron a
 * FREE), se les devuelve. Solo extiende, nunca acorta, y no toca a nadie que haya pagado una membresía (tabla `memberships`):
 * esa cuenta sigue su plan pago. Si el fin de la beta se corre desde el panel, el próximo barrido acompaña la fecha nueva.
 */
export async function correrElProDeLanzamientoAlLanzamiento(ahora: Date = new Date()): Promise<number> {
  return conSistema(async () => {
    const filas = (await sequelize.query(
      `UPDATE users u
          SET membership_tier = 'pro', has_membership = true,
              membership_expires_at = GREATEST(u.launch_benefit_granted_at, CAST(:inicioEstable AS timestamptz)) + make_interval(months => :meses)
        WHERE u.launch_benefit_granted_at IS NOT NULL
          -- Solo lo otorgado ANTES del lanzamiento: lo de después ya nace con el vencimiento correcto (y si alguien lo acortó, no se pisa).
          AND u.launch_benefit_granted_at < CAST(:inicioEstable AS timestamptz)
          AND u.merged_into_id IS NULL
          -- Lo que el equipo quitó a mano se respeta siempre (pedido del dueño, 2026-12-11): esta cuenta no vuelve a recibir el mes de PRO.
          AND u.launch_pro_revoked_at IS NULL
          AND u.membership_tier IN ('free', 'pro')
          AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id)
          AND GREATEST(u.launch_benefit_granted_at, CAST(:inicioEstable AS timestamptz)) + make_interval(months => :meses) > CAST(:ahora AS timestamptz)
          AND (u.membership_expires_at IS NULL
               OR u.membership_expires_at < GREATEST(u.launch_benefit_granted_at, CAST(:inicioEstable AS timestamptz)) + make_interval(months => :meses))
      RETURNING u.id, u.membership_expires_at AS "venceEl"`,
      {
        replacements: { ahora: ahora.toISOString(), inicioEstable: fechasDeFase().liveStartsAt.toISOString(), meses: POLITICAS.MESES_DE_PRO_DE_LANZAMIENTO },
        type: QueryTypes.SELECT,
      },
    )) as Array<{ id: string; venceEl: Date }>;
    for (const f of filas) {
      await logEvento({
        action: 'PRO_DE_LANZAMIENTO_AL_LANZAMIENTO',
        actor: 'cron:vencerElProDeLanzamiento',
        category: 'user',
        severity: 'low',
        description: `El mes de PRO del lanzamiento de la cuenta ${f.id} empieza con el lanzamiento a producción.`,
        targetModel: 'User',
        targetId: String(f.id),
        metadata: { venceEl: new Date(f.venceEl).toISOString() },
      });
    }
    return filas.length;
  });
}

export async function vencerElProDeLanzamiento(ahora: Date = new Date()): Promise<number> {
  await correrElProDeLanzamientoAlLanzamiento(ahora);
  return conSistema(async () => {
    const filas = (await sequelize.query(
      `UPDATE users u
          SET membership_tier = 'free', has_membership = false
        WHERE u.launch_benefit_granted_at IS NOT NULL
          AND u.membership_tier = 'pro' AND u.has_membership = true
          AND u.membership_expires_at IS NOT NULL AND u.membership_expires_at <= CAST(:ahora AS timestamptz)
          AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id AND m.status = 'active')
      RETURNING u.id, u.membership_expires_at AS "vencioEl"`,
      { replacements: { ahora: ahora.toISOString() }, type: QueryTypes.SELECT },
    )) as Array<{ id: string; vencioEl: Date }>;

    for (const f of filas) {
      await logEvento({
        action: 'PRO_DE_LANZAMIENTO_VENCIDO',
        actor: 'cron:vencerElProDeLanzamiento',
        category: 'user',
        severity: 'low',
        description: `Se terminó el mes de PRO gratis de la cuenta ${f.id}: vuelve a su plan.`,
        targetModel: 'User',
        targetId: String(f.id),
        changes: [
          { field: 'membershipTier', oldValue: 'pro', newValue: 'free' },
          { field: 'hasMembership', oldValue: true, newValue: false },
        ],
        metadata: { vencioEl: new Date(f.vencioEl).toISOString() },
      });
    }
    return filas.length;
  });
}

export function startVencerElProDeLanzamientoJob() {
  cron.schedule('0 * * * *', async () => {
    try {
      const n = await vencerElProDeLanzamiento();
      if (n > 0) console.log(`🔄 [CRON] ${n} cuenta(s) terminaron su mes de PRO gratis y vuelven a su plan.`);
    } catch (e) {
      fallaDeTarea('vencerElProDeLanzamiento', '❌ [CRON] vencerElProDeLanzamiento:', (e as Error).message);
    }
  });
}
