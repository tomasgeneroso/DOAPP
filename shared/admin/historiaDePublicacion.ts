/**
 * Cómo se reconstruye la historia de una publicación para su ficha, también con datos guardados antes de que la app anotara todo
 * (pedido del dueño, 2026-11-30: «la cronología debe mostrar cuándo se eligió a alguien y si fue automático o no»).
 *
 * Funciones puras. Cuando algo se deduce y no está anotado, se dice («hora aproximada», «no quedó registrado»): nunca se inventa.
 */

export type ComoSeEligio = 'automatica' | 'cliente' | 'directa' | 'sin_dato';

export const TITULO_DE_LA_ELECCION: Readonly<Record<ComoSeEligio, string>> = {
  automatica: 'Postulación elegida: automática (la eligió la app)',
  cliente: 'Postulación elegida: a mano (quien publicó)',
  directa: 'Postulación aceptada al enviarse (no la eligió nadie)',
  sin_dato: 'Postulación elegida (no quedó anotado si fue automática o a mano)',
};

export const COMO_SE_ELIGIO: Readonly<Record<ComoSeEligio, string>> = {
  automatica: 'Automática',
  cliente: 'A mano, por quien publicó',
  directa: 'Aceptada al postularse',
  sin_dato: 'Sin dato de quién',
};

export interface PostulacionDeLaHistoria {
  status?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  approvedAt?: unknown;
  approvedBy?: unknown;
}

export interface Eleccion {
  fecha: string;
  como: ComoSeEligio;
  titulo: string;
  detalle: string;
  horaExacta: boolean;
}

const ms = (d: unknown): number => (d ? new Date(d as string).getTime() : NaN);
const iso = (n: number): string => new Date(n).toISOString();

export function eleccionDeLaPostulacion(p: PostulacionDeLaHistoria, pistas: { contratoCreadoEl?: unknown; autoEnElChat?: boolean } = {}): Eleccion | null {
  if (String(p.status) !== 'approved' && !p.approvedAt) return null;
  const creada = ms(p.createdAt);
  const cambiada = ms(p.updatedAt);
  // Una postulación que nunca cambió desde que se creó y está aceptada, nació aceptada: eso solo lo hacía el botón «aceptar directo».
  const nacioAceptada = Number.isFinite(creada) && Number.isFinite(cambiada) && Math.abs(cambiada - creada) < 1000;
  const anotado = ['automatica', 'cliente', 'directa'].includes(String(p.approvedBy)) ? (String(p.approvedBy) as ComoSeEligio) : null;
  const como: ComoSeEligio = anotado ?? (pistas.autoEnElChat ? 'automatica' : !p.approvedAt && nacioAceptada ? 'directa' : 'sin_dato');

  let fecha = ms(p.approvedAt);
  let horaExacta = Number.isFinite(fecha);
  let origen = '';
  if (!horaExacta) {
    if (nacioAceptada) {
      fecha = creada;
      horaExacta = true;
    } else if (Number.isFinite(ms(pistas.contratoCreadoEl))) {
      fecha = ms(pistas.contratoCreadoEl);
      origen = 'Hora aproximada: es la de la creación del contrato.';
    } else {
      fecha = cambiada;
      origen = 'Hora aproximada: es la del último cambio de la postulación.';
    }
  }
  if (!Number.isFinite(fecha)) return null;

  const explicacion =
    como === 'directa'
      ? 'No fue la selección automática ni la eligió quien publicó: quedó aceptada en el momento de postularse.'
      : como === 'automatica'
        ? 'Faltaban menos de 24 h para el inicio y nadie había elegido.'
        : como === 'cliente'
          ? 'La eligió quien publicó.'
          : 'Se guardó antes de que la app anotara quién elegía.';
  return { fecha: iso(fecha), como, titulo: TITULO_DE_LA_ELECCION[como], detalle: [explicacion, origen].filter(Boolean).join(' '), horaExacta };
}

export interface CambioDePrecio {
  fecha: string;
  anterior: number;
  nuevo: number;
}

interface MovimientoConDatos {
  createdAt?: unknown;
  metadata?: Record<string, any> | null;
}

const num = (v: unknown): number => Number(v) || 0;

/**
 * Los cambios de precio que quedaron anotados SOLO en un movimiento de plata: el código viejo bajaba el precio, acreditaba la diferencia y
 * no lo escribía en el historial de la publicación.
 */
export function cambiosDePrecioSinAnotar(historial: readonly any[], movimientos: readonly MovimientoConDatos[]): CambioDePrecio[] {
  const salida: CambioDePrecio[] = [];
  const cerca = (a: unknown, b: unknown) => Math.abs(ms(a) - ms(b)) < 10 * 60_000;
  for (const m of [...movimientos].sort((a, b) => ms(a.createdAt) - ms(b.createdAt))) {
    const anterior = num(m.metadata?.oldPrice);
    const nuevo = num(m.metadata?.newPrice);
    if (!anterior || !nuevo || !Number.isFinite(ms(m.createdAt))) continue;
    const mismo = (x: { oldPrice?: unknown; newPrice?: unknown }) => num(x.oldPrice) === anterior && num(x.newPrice) === nuevo;
    if (historial.some((h) => mismo(h) && cerca(h.changedAt, m.createdAt))) continue;
    if (salida.some((c) => c.anterior === anterior && c.nuevo === nuevo && cerca(c.fecha, m.createdAt))) continue;
    salida.push({ fecha: iso(ms(m.createdAt)), anterior, nuevo });
  }
  return salida;
}

/** El precio con el que se creó: lo que había antes del PRIMER cambio que conste, en el historial o en los movimientos de plata. */
export function precioConQueSeCreo(
  trabajo: { price?: unknown; originalPrice?: unknown; priceHistory?: unknown },
  movimientos: readonly MovimientoConDatos[] = [],
): number {
  const historial: any[] = Array.isArray(trabajo.priceHistory) ? trabajo.priceHistory : [];
  const cambios = [
    ...historial.map((h) => ({ cuando: ms(h.pedidoEl ?? h.changedAt), anterior: num(h.oldPrice) })),
    ...cambiosDePrecioSinAnotar(historial, movimientos).map((c) => ({ cuando: ms(c.fecha), anterior: c.anterior })),
  ]
    .filter((c) => c.anterior > 0)
    // Sin fecha, vale el orden en que se guardaron.
    .sort((a, b) => (Number.isFinite(a.cuando) && Number.isFinite(b.cuando) ? a.cuando - b.cuando : 0));
  return cambios[0]?.anterior || num(trabajo.originalPrice) || num(trabajo.price);
}
