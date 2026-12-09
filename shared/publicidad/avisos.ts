/**
 * Publicidad: en qué situación está un aviso y qué puede hacer cada uno. Una sola regla para el servidor (todas las rutas), la pantalla de quien anuncia y el panel.
 *
 * El recorrido (T&C 14: «aprobación previa y pago anticipado»): se carga → el equipo lo revisa → aprobado, se paga → con el pago confirmado se publica por los meses
 * comprados. Se paga DESPUÉS de aprobado para que nadie pague un aviso que no se va a publicar.
 */

/** Los formatos que carga quien anuncia. `profile` (promoción del perfil) tiene su propio recorrido en Configuración. */
export const FORMATOS_DE_AVISO = ['model1', 'model2', 'model3'] as const;
export type FormatoDeAviso = (typeof FORMATOS_DE_AVISO)[number];

export const ROTULO_DEL_FORMATO: Record<string, string> = {
  model1: 'Banner ancho (3 a 1)',
  model2: 'Columna alta (1 a 2)',
  model3: 'Tarjeta cuadrada (1 a 1)',
  profile: 'Promoción de perfil',
};

export const DIAS_POR_MES = 30;
export const MESES_MAXIMOS = 12;
/** Cuántos avisos sin pagar puede tener una persona a la vez (para que nadie llene la cola de revisión). */
export const AVISOS_SIN_PAGAR_MAXIMOS = 10;

const UN_DIA = 24 * 60 * 60 * 1000;

export type EstadoDelAviso =
  | 'en_revision'
  | 'esperando_pago'
  | 'pago_en_revision'
  | 'programado'
  | 'publicado'
  | 'en_pausa'
  | 'terminado'
  | 'rechazado'
  | 'pago_devuelto';

export interface DatosDelAviso {
  status: string;
  paymentStatus: string;
  isApproved: boolean;
  startDate: Date | string;
  endDate: Date | string;
  /** `profile` = promoción de perfil (ver `esPromocionDePerfil`). */
  adType?: string | null;
}

export const avisoPagado = (a: Pick<DatosDelAviso, 'paymentStatus'>): boolean => a.paymentStatus === 'paid';

/**
 * Una promoción de perfil NO pasa por revisión: se activa sola cuando la persona la paga (`activarPublicidadDeUnPago`). Sin pagar está «reservada, falta pagar» y nadie
 * del equipo la aprueba (pedido del dueño, 2026-12-07: el panel le ofrecía «Aprobar» a reservas sin pagar, y aprobarlas no las mostraba en el inicio).
 */
export const esPromocionDePerfil = (a: Pick<DatosDelAviso, 'adType'>): boolean => a.adType === 'profile';
export const ROTULO_DE_PERFIL_SIN_PAGAR = 'Reservado, falta pagar';

/**
 * `estadoDelPago` es el estado AHORA del pago ligado al aviso (o null si no tiene). Se mira al leer, así un pago devuelto o en disputa por cualquier camino
 * deja de mostrar el aviso sin que ese camino tenga que acordarse.
 */
export function estadoDelAviso(a: DatosDelAviso, estadoDelPago?: string | null, ahora: Date = new Date()): EstadoDelAviso {
  const pagado = avisoPagado(a);
  if (a.paymentStatus === 'refunded' || (pagado && (estadoDelPago === 'refunded' || estadoDelPago === 'cancelled'))) return 'pago_devuelto';
  if (a.status === 'rejected') return 'rechazado';
  if (!pagado) {
    // Mercado Pago todavía no confirmó, o cobró distinto y lo mira una persona: no se ofrece pagar de nuevo.
    if (estadoDelPago === 'processing' || estadoDelPago === 'pending_verification' || estadoDelPago === 'completed') return 'pago_en_revision';
    return a.isApproved || esPromocionDePerfil(a) ? 'esperando_pago' : 'en_revision';
  }
  if (a.status === 'expired' || new Date(a.endDate).getTime() <= ahora.getTime()) return 'terminado';
  if (estadoDelPago && estadoDelPago !== 'completed') return 'pago_en_revision';
  if (!a.isApproved) return 'en_revision';
  if (a.status === 'paused') return 'en_pausa';
  return new Date(a.startDate).getTime() > ahora.getTime() ? 'programado' : 'publicado';
}

export const ROTULO_DEL_ESTADO: Record<EstadoDelAviso, string> = {
  en_revision: 'En revisión',
  esperando_pago: 'Aprobado, falta pagar',
  pago_en_revision: 'Confirmando el pago',
  programado: 'Pagado, por empezar',
  publicado: 'Publicado',
  en_pausa: 'En pausa',
  terminado: 'Terminado',
  rechazado: 'Rechazado',
  pago_devuelto: 'Pago devuelto',
};

/** El rótulo que ve el equipo: el del estado, salvo la promoción de perfil sin pagar, que no fue «aprobada» por nadie. */
export function rotuloDelAviso(a: Pick<DatosDelAviso, 'adType'>, estado: EstadoDelAviso): string {
  return esPromocionDePerfil(a) && estado === 'esperando_pago' ? ROTULO_DE_PERFIL_SIN_PAGAR : ROTULO_DEL_ESTADO[estado];
}

export const TEXTO_DE_LA_PAUSA ='En pausa el aviso no se muestra y los días pagados siguen corriendo.';

export const EXPLICACION_PARA_QUIEN_ANUNCIA: Record<EstadoDelAviso, string> = {
  en_revision: 'Lo está revisando el equipo. Te avisamos cuando lo apruebe; recién ahí se paga.',
  esperando_pago: 'Está aprobado. Pagalo y se publica.',
  pago_en_revision: 'Estamos esperando la confirmación del pago. Con este pago alcanza: esperá el aviso.',
  programado: 'Está pagado. Empieza a mostrarse en la fecha de inicio.',
  publicado: 'Se está mostrando.',
  en_pausa: TEXTO_DE_LA_PAUSA,
  terminado: 'Terminó el período pagado.',
  rechazado: 'Este aviso no se publica. Mirá el motivo; si lo pagaste, escribinos a soporte.',
  pago_devuelto: 'El pago se devolvió, así que el aviso ya no se muestra.',
};

export function accionesDeQuienAnuncia(a: DatosDelAviso, estado: EstadoDelAviso) {
  const pagado = avisoPagado(a);
  return {
    editar: !pagado && estado === 'en_revision',
    pagar: estado === 'esperando_pago',
    pausar: estado === 'publicado',
    reanudar: estado === 'en_pausa',
    eliminar: !pagado && (estado === 'en_revision' || estado === 'esperando_pago' || estado === 'rechazado'),
  };
}

export function accionesDelEquipo(a: DatosDelAviso, estado: EstadoDelAviso) {
  const pagado = avisoPagado(a);
  const cerrado = estado === 'terminado' || estado === 'rechazado' || estado === 'pago_devuelto';
  return {
    aprobar: estado === 'en_revision' && !esPromocionDePerfil(a),
    /** En un aviso ya pagado es «sacar de la web»: la plata se decide aparte, desde «Pagos». */
    rechazar: !cerrado,
    prioridad: !cerrado,
    eliminar: !pagado && (estado === 'en_revision' || estado === 'esperando_pago' || estado === 'rechazado'),
  };
}

/** Los meses que se cobran: se cuentan de a 30 días y cualquier resto es un mes más. */
export function mesesDelAviso(inicio: Date | string, fin: Date | string): number {
  const dias = (new Date(fin).getTime() - new Date(inicio).getTime()) / UN_DIA;
  return Math.max(1, Math.ceil(Math.round(dias * 100) / 100 / DIAS_POR_MES));
}

/**
 * Cuándo se muestra un aviso una vez pagado: desde la fecha pedida, o desde ahora si el pago llegó después, y SIEMPRE por todos los meses comprados (la demora
 * de la revisión o del pago no le quita días a quien paga).
 */
export function periodoAlPublicar(inicioPedido: Date | string, finPedido: Date | string, ahora: Date = new Date()): { inicio: Date; fin: Date; meses: number } {
  const meses = mesesDelAviso(inicioPedido, finPedido);
  const inicio = new Date(Math.max(new Date(inicioPedido).getTime(), ahora.getTime()));
  return { inicio, fin: new Date(inicio.getTime() + meses * DIAS_POR_MES * UN_DIA), meses };
}
