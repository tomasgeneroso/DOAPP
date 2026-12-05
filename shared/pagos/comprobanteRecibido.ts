/**
 * Lo que se le dice a quien pagó cuando su comprobante llegó (pedido del dueño, 2026-12-05: «lo envié y tampoco recibí otra [notificación] diciendo que espere a la
 * confirmación de un admin»). Hasta entonces el sistema le avisaba solo al equipo; quien pagaba se quedaba con un cartel que se va a los 5 segundos.
 *
 * UN solo texto para el aviso de la campana (servidor) y para el cartel de la pantalla de pago (web), con el mismo plazo.
 */

/** Cuánto suele tardar un administrador en revisar el comprobante, según cómo se pagó. */
export const TIEMPO_DE_VERIFICACION = {
  bank_transfer: '24-48 hs hábiles',
  binance: '5-15 minutos',
} as const;

export function tiempoDeVerificacion(metodo: string | null | undefined): string {
  return metodo === 'binance' ? TIEMPO_DE_VERIFICACION.binance : TIEMPO_DE_VERIFICACION.bank_transfer;
}

export const TITULO_DEL_COMPROBANTE_RECIBIDO = 'Recibimos tu comprobante';

export interface AvisoDelComprobante {
  titulo: string;
  mensaje: string;
}

/** El título del trabajo entre comillas, acortado para que el aviso no se haga larguísimo. */
const entreComillas = (titulo: string | null | undefined): string => {
  const limpio = String(titulo ?? '').replace(/\s+/g, ' ').trim();
  if (!limpio) return 'tu publicación';
  return `«${limpio.length > 80 ? `${limpio.slice(0, 77)}…` : limpio}»`;
};

/** El aviso de «tu comprobante llegó y falta que lo apruebe un administrador», según qué se estaba pagando. */
export function avisoDelComprobanteRecibido(o: { metodo?: string | null; tipo?: string | null; trabajo?: string | null }): AvisoDelComprobante {
  const revision = `Un administrador lo va a revisar (suele tardar ${tiempoDeVerificacion(o.metodo)}).`;
  const cierre = 'Esperá la confirmación: te avisamos acá apenas esté aprobado o si necesitamos algo más.';
  if (o.tipo === 'job_publication') {
    return { titulo: TITULO_DEL_COMPROBANTE_RECIBIDO, mensaje: `${revision} Hasta que se apruebe el pago, ${entreComillas(o.trabajo)} no se publica. ${cierre}` };
  }
  if (o.tipo === 'budget_increase') {
    return { titulo: TITULO_DEL_COMPROBANTE_RECIBIDO, mensaje: `${revision} Una vez aprobado, el presupuesto de ${entreComillas(o.trabajo)} se actualiza y el trabajo se reactiva solo. ${cierre}` };
  }
  return { titulo: TITULO_DEL_COMPROBANTE_RECIBIDO, mensaje: `${revision} ${cierre}` };
}
