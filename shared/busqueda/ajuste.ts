import { kmEntre, puntoEnArea, sanearArea, sanearPunto, type AreaEnMapa } from '../perfiles/zonaDeTrabajo.js';
import { tramosValidos } from '../perfil/horarioDisponible.js';

/**
 * Cómo se ordena una búsqueda de perfiles cuando quien busca da más datos (informe de staging, 2026-12-10; el dueño eligió el orden: «distancia, presupuesto,
 * disponibilidad»). Primero SIEMPRE lo que se pidió con palabras (el oficio: lo decide la consulta), y entre los que empatan:
 *
 *   1. **Cercanía** a la zona donde la persona dice trabajar (solo si quien busca dio su ubicación).
 *   2. **Presupuesto**: que su precio habitual entre en lo que quien busca quiere gastar (solo si lo dio).
 *   3. **Disponibilidad** el día que quien busca lo necesita (solo si lo dio).
 *   4. Después, como siempre: puntuación y trabajos hechos.
 *
 * Un dato que no se sabe NO descalifica: queda después de quien se sabe que sí cumple y antes de quien se sabe que no. Nada de esto filtra: solo ordena.
 *
 * Qué se sabe de cada persona sin pedirle nada nuevo:
 * - la zona: las áreas que marcó en el mapa (`work_zones[].area`); sin área marcada, la distancia no se conoce;
 * - su precio habitual: la mediana de lo que cobró en sus contratos terminados (de ese rubro, si se sabe cuál se busca);
 * - su disponibilidad: el horario semanal SOLO si lo hizo público.
 */

/** Hasta cuánto por encima del presupuesto se sigue considerando «dentro»: los precios de un trabajo se hablan, no son una tarifa fija. */
export const TOLERANCIA_DE_PRESUPUESTO = 1.15;
/** Con menos trabajos terminados que estos no se llama «habitual» a un precio: es un solo dato. */
export const MINIMO_DE_TRABAJOS_PARA_PRECIO_HABITUAL = 2;
/** Cuánto atrás se mira para el precio habitual. */
export const MESES_PARA_EL_PRECIO_HABITUAL = 24;
/** Tope de candidatos que se ordenan en memoria (la consulta ya los trae por relevancia y puntuación). */
export const MAXIMO_DE_CANDIDATOS_A_ORDENAR = 400;

/** Los escalones de cercanía, en km hasta el borde de la zona de trabajo: 0 = adentro. Un escalón evita que 3,2 km y 3,4 km decidan quién va primero. */
export const ESCALONES_DE_CERCANIA_KM = [0, 10, 30, 100] as const;
export const CERCANIA_DESCONOCIDA = ESCALONES_DE_CERCANIA_KM.length + 1;

export interface CriteriosDeAjuste {
  /** Dónde está quien busca (ya redondeado, ~1 km). */
  punto?: { lat: number; lng: number } | null;
  /** Cuánto quiere gastar, en pesos. */
  presupuesto?: number | null;
  /** El día que lo necesita, `AAAA-MM-DD` en hora argentina. */
  dia?: string | null;
}

export interface DatosDelCandidato {
  /** `work_zones` tal como está guardado. */
  zonas: unknown;
  /** Horario semanal y si es público. */
  horario: { publico: boolean; tramos: unknown };
  /** Mediana de lo cobrado en contratos terminados; `null` si no hay suficientes. */
  precioHabitual: number | null;
}

export interface AjusteDeUnCandidato {
  /** 0 = adentro de su zona … `CERCANIA_DESCONOCIDA`. Solo cuenta si hay `punto`. */
  cercania: number;
  enZona: boolean;
  presupuesto: 'entra' | 'no-entra' | null;
  disponible: boolean | null;
}

/** Los criterios que llegan en la dirección, saneados. Lo que no sirve se ignora (no es un error: la búsqueda sigue sin ese criterio). */
export function criteriosPedidos(entrada: { lat?: unknown; lng?: unknown; presupuesto?: unknown; cuando?: unknown }): CriteriosDeAjuste {
  const punto = sanearPunto(entrada.lat, entrada.lng);
  const monto = Number(entrada.presupuesto);
  const presupuesto = Number.isFinite(monto) && monto > 0 && monto <= 1_000_000_000 ? Math.round(monto) : null;
  const cuando = typeof entrada.cuando === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entrada.cuando) && !Number.isNaN(new Date(`${entrada.cuando}T12:00:00-03:00`).getTime()) ? entrada.cuando : null;
  return { punto, presupuesto, dia: cuando };
}

export const hayCriteriosDeAjuste = (c: CriteriosDeAjuste): boolean => !!c.punto || !!c.presupuesto || !!c.dia;

/** Km desde un punto hasta la zona más cercana marcada en el mapa (0 si está adentro). `null` si la persona no marcó ninguna. */
export function kmHastaLaZona(punto: { lat: number; lng: number }, zonas: unknown): number | null {
  if (!Array.isArray(zonas)) return null;
  let mejor: number | null = null;
  for (const z of zonas) {
    const area = sanearArea((z as { area?: unknown } | null)?.area);
    if (!area) continue;
    const km = kmHastaElArea(punto, area);
    if (mejor === null || km < mejor) mejor = km;
  }
  return mejor;
}

function kmHastaElArea(punto: { lat: number; lng: number }, area: AreaEnMapa): number {
  if (puntoEnArea(punto.lat, punto.lng, area)) return 0;
  if (area.tipo === 'radio') return Math.max(0, kmEntre(area.lat, area.lng, punto.lat, punto.lng) - area.radiusKm);
  // Polígono: el vértice o el punto medio de un lado más cercano (una aproximación por encima de la distancia real al borde; alcanza para escalones de 10 km).
  let menor = Infinity;
  for (let i = 0; i < area.puntos.length; i++) {
    const [la, lo] = area.puntos[i];
    const [lb, lp] = area.puntos[(i + 1) % area.puntos.length];
    menor = Math.min(menor, kmEntre(punto.lat, punto.lng, la, lo), kmEntre(punto.lat, punto.lng, (la + lb) / 2, (lo + lp) / 2));
  }
  return menor;
}

/** El escalón de una distancia: 0 adentro, 1 hasta 10 km, 2 hasta 30, 3 hasta 100, 4 más lejos, 5 si no se sabe. */
export function escalonDeCercania(km: number | null): number {
  if (km === null) return CERCANIA_DESCONOCIDA;
  if (km <= 0) return 0;
  const i = ESCALONES_DE_CERCANIA_KM.findIndex((tope, k) => k > 0 && km <= tope);
  return i === -1 ? ESCALONES_DE_CERCANIA_KM.length : i;
}

/** El día de la semana (0 = domingo) de una fecha `AAAA-MM-DD` de Argentina. */
export function diaDeLaSemana(dia: string): number {
  return new Date(`${dia}T12:00:00-03:00`).getUTCDay();
}

/** ¿Trabaja ese día? `null` si no se sabe: horario privado o sin tramos cargados. */
export function disponibleEseDia(horario: DatosDelCandidato['horario'], dia: string): boolean | null {
  if (!horario.publico) return null;
  const tramos = tramosValidos(horario.tramos);
  if (tramos.length === 0) return null;
  const semana = diaDeLaSemana(dia);
  return tramos.some((t) => t.day === semana);
}

export function ajusteDePresupuesto(precioHabitual: number | null, presupuesto: number | null | undefined): 'entra' | 'no-entra' | null {
  if (!presupuesto || precioHabitual === null || !Number.isFinite(precioHabitual) || precioHabitual <= 0) return null;
  return precioHabitual <= presupuesto * TOLERANCIA_DE_PRESUPUESTO ? 'entra' : 'no-entra';
}

export function ajusteDeUnCandidato(c: DatosDelCandidato, criterios: CriteriosDeAjuste): AjusteDeUnCandidato {
  const km = criterios.punto ? kmHastaLaZona(criterios.punto, c.zonas) : null;
  return {
    cercania: criterios.punto ? escalonDeCercania(km) : 0,
    enZona: km === 0,
    presupuesto: ajusteDePresupuesto(c.precioHabitual, criterios.presupuesto),
    disponible: criterios.dia ? disponibleEseDia(c.horario, criterios.dia) : null,
  };
}

const rangoDePresupuesto = (p: AjusteDeUnCandidato['presupuesto']): number => (p === 'entra' ? 0 : p === null ? 1 : 2);
const rangoDeDisponibilidad = (d: boolean | null): number => (d === true ? 0 : d === null ? 1 : 2);

export interface CandidatoOrdenable {
  relevancia: number;
  ajuste: AjusteDeUnCandidato;
  rating: number;
  completedJobs: number;
}

/**
 * Compara dos candidatos: negativo si `a` va antes. Relevancia primero (lo escrito manda), después cercanía, presupuesto y disponibilidad; si nada de eso decide, la
 * puntuación y los trabajos hechos, como en el orden de siempre. Un criterio que quien busca no dio queda igual para todos, así que no decide nada.
 */
export function compararPorAjuste(a: CandidatoOrdenable, b: CandidatoOrdenable): number {
  return (
    a.relevancia - b.relevancia ||
    a.ajuste.cercania - b.ajuste.cercania ||
    rangoDePresupuesto(a.ajuste.presupuesto) - rangoDePresupuesto(b.ajuste.presupuesto) ||
    rangoDeDisponibilidad(a.ajuste.disponible) - rangoDeDisponibilidad(b.ajuste.disponible) ||
    b.rating - a.rating ||
    b.completedJobs - a.completedJobs
  );
}
