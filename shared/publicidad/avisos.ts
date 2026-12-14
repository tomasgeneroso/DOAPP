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

/* --------------------------------------------------------------------------------------------------------------------------------------------- */
/* Cuánto dura un aviso y cuánto sale: por día, por semana o por mes (pedido del dueño, 2026-12-11)                                                */
/* --------------------------------------------------------------------------------------------------------------------------------------------- */

/**
 * El precio de la lista es el del MES (30 días). Quien no quiere un mes entero puede comprar por semana (7 días) o por día, pero cada día sale más caro que dentro de un mes:
 * el mes es SIEMPRE lo más barato por día. Estos dos números son los que se cambian si el dueño quiere otro descuento por comprar más tiempo; todo lo demás sale de ellos.
 *   - un día suelto sale `RECARGO_POR_UNIDAD.dia` veces lo que vale ese día dentro de un mes;
 *   - un día dentro de una semana, `RECARGO_POR_UNIDAD.semana` veces.
 * Con el mes en 30 000: un día 2 000, una semana 9 800 (1 400 por día), un mes 30 000 (1 000 por día).
 */
export const DIAS_POR_SEMANA = 7;
export type UnidadDeDuracion = 'dia' | 'semana' | 'mes';
export const UNIDADES_DE_DURACION: readonly UnidadDeDuracion[] = ['dia', 'semana', 'mes'];
export const DIAS_DE_LA_UNIDAD: Record<UnidadDeDuracion, number> = { dia: 1, semana: DIAS_POR_SEMANA, mes: DIAS_POR_MES };
export const RECARGO_POR_UNIDAD: Record<UnidadDeDuracion, number> = { dia: 2, semana: 1.4, mes: 1 };

export interface PlanDeDuracion {
  unidad: UnidadDeDuracion;
  cantidad: number;
  /** Los días que se muestra el aviso (los meses cuentan de a 30). */
  dias: number;
}

/** Qué parte del precio del mes vale UNA unidad (el mes vale 1). */
const fraccionDelMes = (unidad: UnidadDeDuracion): number => (DIAS_DE_LA_UNIDAD[unidad] / DIAS_POR_MES) * RECARGO_POR_UNIDAD[unidad];

/** Lo que cuesta comprar `cantidad` unidades, dado el precio de un mes. En pesos enteros. */
export function precioDeLaDuracion(precioDelMes: number, unidad: UnidadDeDuracion, cantidad: number): number {
  return Math.round(precioDelMes * fraccionDelMes(unidad) * cantidad);
}

/**
 * Cuántas unidades se pueden comprar de cada una: hasta donde comprar más de esa unidad no sale más que la unidad siguiente (por ejemplo, 5 días sueltos salen más
 * que una semana entera, así que los días llegan hasta 4). Así comprar más tiempo nunca sale más caro que comprar menos. Los meses llegan a `MESES_MAXIMOS`.
 */
export function maximoDeLaUnidad(unidad: UnidadDeDuracion): number {
  if (unidad === 'mes') return MESES_MAXIMOS;
  const siguiente: UnidadDeDuracion = unidad === 'dia' ? 'semana' : 'mes';
  return Math.max(1, Math.floor(fraccionDelMes(siguiente) / fraccionDelMes(unidad) + 1e-9));
}

export function etiquetaDeLaDuracion(plan: Pick<PlanDeDuracion, 'unidad' | 'cantidad'>): string {
  const n = plan.cantidad;
  if (plan.unidad === 'dia') return `${n} ${n === 1 ? 'día' : 'días'}`;
  if (plan.unidad === 'semana') return `${n} ${n === 1 ? 'semana' : 'semanas'}`;
  return `${n} ${n === 1 ? 'mes' : 'meses'}`;
}

/** Cada unidad dicha sola, para el precio de la lista: «por día», «por semana (7 días)», «por mes (30 días)». */
export const ROTULO_POR_UNIDAD: Record<UnidadDeDuracion, string> = { dia: 'por día', semana: 'por semana (7 días)', mes: 'por mes (30 días)' };

/**
 * Qué se compró según las fechas del aviso. Las fechas no guardan la unidad, pero las duraciones de cada una no se pisan: 1 a 4 días, 7, 14 o 21 días (semanas) y de 30 en 30
 * (meses). Cualquier otra cantidad de días se cobra como antes: meses enteros, y cualquier resto es un mes más.
 */
export function planDeDuracion(inicio: Date | string, fin: Date | string): PlanDeDuracion {
  const dias = Math.round(((new Date(fin).getTime() - new Date(inicio).getTime()) / UN_DIA) * 100) / 100;
  for (const unidad of ['dia', 'semana'] as const) {
    const n = dias / DIAS_DE_LA_UNIDAD[unidad];
    if (Number.isInteger(n) && n >= 1 && n <= maximoDeLaUnidad(unidad)) return { unidad, cantidad: n, dias };
  }
  const meses = Math.max(1, Math.ceil(dias / DIAS_POR_MES));
  return { unidad: 'mes', cantidad: meses, dias: meses * DIAS_POR_MES };
}

/** Los meses que se cobran (solo cuando la duración es en meses; un aviso por día o por semana cuenta como un mes en los números viejos). */
export function mesesDelAviso(inicio: Date | string, fin: Date | string): number {
  const plan = planDeDuracion(inicio, fin);
  return plan.unidad === 'mes' ? plan.cantidad : 1;
}

/**
 * Cuándo se muestra un aviso una vez pagado: desde la fecha pedida, o desde ahora si el pago llegó después, y SIEMPRE por todo el tiempo comprado (la demora
 * de la revisión o del pago no le quita días a quien paga).
 */
export function periodoAlPublicar(inicioPedido: Date | string, finPedido: Date | string, ahora: Date = new Date()): { inicio: Date; fin: Date; meses: number; dias: number; plan: PlanDeDuracion } {
  const plan = planDeDuracion(inicioPedido, finPedido);
  const inicio = new Date(Math.max(new Date(inicioPedido).getTime(), ahora.getTime()));
  return { inicio, fin: new Date(inicio.getTime() + plan.dias * UN_DIA), meses: plan.unidad === 'mes' ? plan.cantidad : 1, dias: plan.dias, plan };
}

/** El fin de un aviso que empieza en `inicio` y dura `cantidad` unidades. La pantalla de quien anuncia y las pruebas arman las fechas con esto. */
export function finDeLaDuracion(inicio: Date | string, unidad: UnidadDeDuracion, cantidad: number): Date {
  return new Date(new Date(inicio).getTime() + cantidad * DIAS_DE_LA_UNIDAD[unidad] * UN_DIA);
}
