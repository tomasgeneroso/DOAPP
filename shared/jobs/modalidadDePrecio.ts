/**
 * Precio fijo o «a cotizar»: una sola regla para todas las pantallas (informe QA 006, 2026-12-12: QA-006-01 y QA-006-04).
 *
 * Cómo funciona hoy en el servidor (server/routes/jobs.ts al crear y server/services/quotePayment.ts al aceptar):
 *   - «A cotizar» (`pricingMode: 'quote'`): se publica con `price = 0` y SIN pagar nada. No hay deuda ni pago de $0: el precio todavía no existe.
 *   - Al aceptar una cotización y pagarla, el trabajo pasa a `pricingMode: 'fixed'`, `price` = lo acordado y `publicationPaid = true`.
 * Entonces, mientras sea `quote`, nunca se dice «$0», «falta pagar», «esperando pago» ni «ya está pagado».
 */
export interface TrabajoConModalidad {
  pricingMode?: string | null;
  price?: number | string | null;
  maxWorkers?: number | null;
  publicationPaid?: boolean | null;
}

/** Todavía no hay precio: se espera una cotización. */
export function esACotizar(t: TrabajoConModalidad | null | undefined): boolean {
  return t?.pricingMode === 'quote';
}

export const ROTULO_A_COTIZAR = 'A cotizar';
export const PRECIO_A_DEFINIR = 'Precio a definir';

/** El texto del precio en la ficha, las tarjetas y los listados. */
export function precioParaMostrar(t: TrabajoConModalidad): string {
  if (esACotizar(t)) return `${ROTULO_A_COTIZAR} · ${PRECIO_A_DEFINIR}`;
  return `$${(Number(t.price) || 0).toLocaleString('es-AR')}`;
}

/** Para quien publicó: por qué no hay nada que pagar todavía. */
export const SIN_PAGO_HASTA_COTIZAR =
  'No pagás nada todavía: el precio se define con una cotización. Cuando aceptes una, ves el importe y la pagás para contratar.';

/** Para quien trabaja: cómo se llega a un precio. */
export const COMO_SE_COTIZA =
  'Este trabajo es a cotizar: no tiene precio publicado. Mandá tu cotización con el importe y el detalle; si el cliente la acepta y la paga, se crea el contrato.';

/**
 * D-QA-04 (dueño, 2026-12-12, opción C1-B de specs/007-equipo-a-cotizar-por-partes/clarify.md): «si es a cotizar o por cotización, es para un solo
 * trabajador». Para varias personas con su propio presupuesto (un plomero y un albañil) se publica un trabajo a cotizar para cada una. Las publicaciones
 * a cotizar que ya existen con varios lugares no se tocan (no se reescriben datos históricos).
 */
export const LUGARES_A_COTIZAR = 1;
export const A_COTIZAR_UN_TRABAJADOR = 'A_COTIZAR_UN_TRABAJADOR';
export const MENSAJE_A_COTIZAR_UN_TRABAJADOR =
  'Una publicación a cotizar es para un solo trabajador. Si necesitás varias personas, cada una con su presupuesto (por ejemplo un plomero y un albañil), publicá un trabajo a cotizar para cada una, o publicalo con precio fijo para el equipo.';

/** Al crear: null si la cantidad de lugares es válida para la modalidad; si no, el motivo. */
export function motivoDeLugaresACotizar(aCotizar: boolean, lugares: number): string | null {
  return aCotizar && lugares > LUGARES_A_COTIZAR ? MENSAJE_A_COTIZAR_UN_TRABAJADOR : null;
}

/**
 * Publicaciones viejas (anteriores a D-QA-04): un equipo a cotizar todavía no tiene un total para repartir. Cómo se reparte cuando el cliente acepta cotizaciones de varias personas NO está definido como
 * regla de producto (decisión pendiente QA-006-04 en specs/006-informe-ux-2026-12-05/spec.md): acá no se promete ningún reparto, solo se dice lo que es cierto.
 */
export function repartoDeUnEquipoACotizar(maxWorkers: number): string {
  return `Este trabajo es para ${maxWorkers} trabajadores y es a cotizar: todavía no tiene precio, así que no hay un total para repartir. Cada persona manda su cotización y el importe se define cuando el cliente acepta una.`;
}

/** Spec 008 (D7): ya no hay «a cotizar»; toda publicación tiene precio base. Se rechaza el modo viejo y el precio vacío o 0. */
export const PRECIO_OBLIGATORIO = 'PRECIO_OBLIGATORIO';
export const MENSAJE_PRECIO_OBLIGATORIO = 'Poné un precio: todas las publicaciones tienen precio base.';
