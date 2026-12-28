/**
 * Spec 009, T24a: manda un aviso de plata por los tres canales (en la app, push y correo), UNA vez por hito.
 *
 * La marca de que ya se mandó es la de siempre (`user_moments`, `reservarElAviso`): la clave dice el hito y de qué (`cobro_terminado:<contrato>`,
 * `cobro_liquidado:<movimiento>`). Estos prefijos NO están en el tope semanal de los avisos «según lo que la persona hizo»
 * (`PREFIJOS_DE_AVISOS_CON_CONTEXTO`): un aviso de plata no compite con una sugerencia. El push y el correo son de mejor esfuerzo: si fallan queda el
 * aviso en la app, y la falla en el registro; un aviso nunca frena el movimiento de plata que lo produjo.
 */
import Notification from '../models/sql/Notification.model.js';
import { conSistema } from '../db/contextoRls.js';
import { reservarElAviso } from './avisosConContexto.js';
import { avisoDeCobroLiquidado, type TextoDeAviso } from '../../shared/pagos/avisosDelCobro.js';

export const PREFIJOS_DE_AVISOS_DEL_COBRO = ['cobro_terminado:', 'cobro_liquidado:', 'contrato_empezo:', 'cobro_congelado:', 'devolucion:'] as const;
export type PrefijoDeAvisoDelCobro = (typeof PREFIJOS_DE_AVISOS_DEL_COBRO)[number];

export interface AvisoDelCobro {
  userId: string;
  prefijo: PrefijoDeAvisoDelCobro;
  /** De qué es el hito: el contrato o el movimiento del libro. */
  de: string;
  texto: TextoDeAviso;
  relatedModel?: 'Contract' | 'BalanceTransaction';
  /** `payment` (por defecto) o `contract` para los avisos del contrato con fecha (empezó). */
  categoria?: 'payment' | 'contract';
  tipo?: 'success' | 'info' | 'warning';
  /** Sin correo: cuando ese momento ya tiene el suyo (al abrirse un reclamo, las dos partes reciben «Disputa abierta»). */
  sinCorreo?: boolean;
  relatedId?: string;
  datos?: Record<string, unknown>;
}

/** true si se mandó; false si ya se había mandado este hito (no se repite) o si no se pudo anotar. */
export async function avisarDelCobro(a: AvisoDelCobro): Promise<boolean> {
  const reservado = await conSistema(() => reservarElAviso(a.userId, `${a.prefijo}${a.de}`)).catch((e) => {
    console.error('[avisosDelCobro] no se pudo anotar el aviso', a.prefijo, a.de, e);
    return false;
  });
  if (!reservado) return false;

  await conSistema(() =>
    Notification.create({
      recipientId: a.userId,
      type: a.tipo ?? 'success',
      category: a.categoria ?? 'payment',
      title: a.texto.titulo,
      message: a.texto.mensaje,
      relatedModel: a.relatedModel,
      relatedId: a.relatedId,
      actionText: a.texto.textoDelEnlace,
      actionUrl: a.texto.enlace,
      data: { hito: a.prefijo.replace(/:$/, ''), ...(a.datos || {}) },
      read: false,
    } as any),
  );

  const [{ default: fcmService }, { default: emailService }] = await Promise.all([import('./fcm.js'), import('./email.js')]);
  await Promise.all([
    fcmService
      .sendToUser({ userId: a.userId, title: a.texto.titulo, body: a.texto.mensaje, data: { url: a.texto.enlace, hito: a.prefijo.replace(/:$/, '') } })
      .catch((e: unknown) => console.error('[avisosDelCobro] push', a.prefijo, a.de, e)),
    a.sinCorreo
      ? Promise.resolve(false)
      : emailService
          .sendAvisoDeCobro(a.userId, a.texto.titulo, a.texto.mensaje, a.texto.enlace, a.texto.textoDelEnlace)
          .catch((e: unknown) => console.error('[avisosDelCobro] correo', a.prefijo, a.de, e)),
  ]);
  return true;
}

/**
 * Desde cuándo se avisa «ya podés retirar»: solo los créditos que se liquidan desde que salió este aviso. Sin el corte, el primer barrido le mandaría a
 * cada persona un aviso (y un correo) por cada crédito viejo ya liquidado.
 */
export const AVISOS_DE_LIQUIDACION_DESDE = '2026-12-28T00:00:00.000Z';

/**
 * Spec 009, T24a: «ya podés retirar $X» el día en que un crédito del saldo se liquida (llegó su `disponibleDesde`) y nada lo frena (un reclamo abierto,
 * un trabajo cancelado: `creditosDelSaldo` lo da con `espera`). Cubre el cobro de quien trabajó y la devolución que estaba a favor pendiente (al
 * liquidarse queda `completed` con su fecha). Un crédito frenado se avisa cuando se destraba: la consulta no mira una ventana de fechas, sino lo que todavía
 * no tiene su marca. Idempotente: la marca de `user_moments` no deja mandar dos veces el mismo.
 */
export async function avisarCobrosLiquidados(ahora: Date = new Date()): Promise<number> {
  const [{ QueryTypes }, { sequelize }, { creditosDelSaldo }] = await Promise.all([
    import('sequelize'),
    import('../config/database.js'),
    import('./creditosParaRetirar.js'),
  ]);
  const personas = (await conSistema(() =>
    sequelize.query(
      `SELECT DISTINCT b.user_id AS "userId" FROM balance_transactions b
        WHERE b.status = 'completed' AND b.amount > 0 AND b.metadata ? 'disponibleDesde'
          AND (b.metadata->>'disponibleDesde') >= :desde AND (b.metadata->>'disponibleDesde') <= :ahora
          AND NOT EXISTS (SELECT 1 FROM user_moments m WHERE m.user_id = b.user_id AND m.moment_key = 'cobro_liquidado:' || b.id::text)
        LIMIT 500`,
      { replacements: { desde: AVISOS_DE_LIQUIDACION_DESDE, ahora: ahora.toISOString() }, type: QueryTypes.SELECT },
    ),
  )) as Array<{ userId: string }>;

  let avisados = 0;
  for (const { userId } of personas) {
    try {
      const creditos = await creditosDelSaldo(String(userId), { ahora });
      for (const c of creditos) {
        if (c.espera || !c.disponibleDesde) continue;
        if (c.disponibleDesde < AVISOS_DE_LIQUIDACION_DESDE || new Date(c.disponibleDesde).getTime() > ahora.getTime()) continue;
        const mandado = await avisarDelCobro({
          userId: String(userId),
          prefijo: 'cobro_liquidado:',
          de: c.movimientoId,
          texto: avisoDeCobroLiquidado({ titulo: c.trabajoTitulo, monto: c.monto, concepto: c.concepto === 'cobro_del_trabajo' ? 'cobro' : 'devolucion' }),
          relatedModel: 'BalanceTransaction',
          relatedId: c.movimientoId,
          datos: { movimientoId: c.movimientoId, amount: c.monto, contractId: c.contratoId },
        });
        if (mandado) avisados++;
      }
    } catch (e) {
      console.error('[avisosDelCobro] no se pudo revisar lo liquidado de', userId, e);
    }
  }
  return avisados;
}
