/**
 * El horario disponible de un perfil (pedido del dueño, 2026-12-02: «se debe ver el horario disponible en el perfil si este es público»). Cada persona lo carga en «Mis trabajos»
 * (web) o en «Editar perfil» (app) y decide con un interruptor si es público. Acá se arma lo que se muestra: solo tramos válidos, agrupados por día y empezando en lunes.
 * El horario está en hora de Argentina (como todo en DOAPP).
 */
export interface TramoHorario {
  /** 0 = domingo … 6 = sábado. */
  day: number;
  /** HH:mm */
  start: string;
  /** HH:mm */
  end: string;
}

export const NOMBRES_DE_DIA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'] as const;
/** En Argentina la semana arranca el lunes. */
const ORDEN_DE_LA_SEMANA = [1, 2, 3, 4, 5, 6, 0] as const;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAXIMO_DE_TRAMOS = 70;

/** Los tramos bien formados (día 0 a 6, horas HH:mm y el fin después del inicio), sin repetidos. Lo demás se descarta: lo que llega de la base no se muestra tal cual. */
export function tramosValidos(crudo: unknown): TramoHorario[] {
  if (!Array.isArray(crudo)) return [];
  const vistos = new Set<string>();
  const salida: TramoHorario[] = [];
  for (const t of crudo as Array<Record<string, unknown>>) {
    const day = Number(t?.day);
    const start = String(t?.start ?? '');
    const end = String(t?.end ?? '');
    if (!Number.isInteger(day) || day < 0 || day > 6 || !HORA.test(start) || !HORA.test(end) || start >= end) continue;
    const clave = `${day}|${start}|${end}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    salida.push({ day, start, end });
    if (salida.length >= MAXIMO_DE_TRAMOS) break;
  }
  return salida;
}

export interface DiaDeHorario {
  dia: number;
  nombre: string;
  tramos: Array<{ desde: string; hasta: string }>;
}

/** Los días que tienen horario, de lunes a domingo, con sus tramos de menor a mayor. Un día sin tramos no figura. */
export function horarioPorDia(crudo: unknown): DiaDeHorario[] {
  const tramos = tramosValidos(crudo);
  return ORDEN_DE_LA_SEMANA.flatMap((dia) => {
    const deEseDia = tramos.filter((t) => t.day === dia).sort((a, b) => a.start.localeCompare(b.start));
    return deEseDia.length > 0 ? [{ dia, nombre: NOMBRES_DE_DIA[dia], tramos: deEseDia.map((t) => ({ desde: t.start, hasta: t.end })) }] : [];
  });
}

/** Lo que el servidor manda en un perfil PÚBLICO: nada si el horario es privado y, si es público, solo los tramos (las excepciones con sus motivos no salen). */
export function horarioParaElPerfilPublico(usuario: { isAvailabilityPublic?: boolean | null; availabilitySchedule?: { slots?: unknown } | null }): {
  isAvailabilityPublic: boolean;
  availabilitySchedule?: { timezone: string; slots: TramoHorario[] };
} {
  const publico = usuario.isAvailabilityPublic === true;
  return publico
    ? { isAvailabilityPublic: true, availabilitySchedule: { timezone: 'America/Argentina/Buenos_Aires', slots: tramosValidos(usuario.availabilitySchedule?.slots) } }
    : { isAvailabilityPublic: false };
}
