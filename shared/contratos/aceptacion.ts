/** Quién aceptó una postulación y cuándo (pedido del dueño, 2026-11-27: «no muestra si la aceptación fue por el dueño del trabajo ni si fue automática»). */
import { POLITICAS } from '../constants/policies.js';

export type ComoSeAcepto = 'cliente' | 'automatica' | 'directa';

export interface Aceptacion {
  como: ComoSeAcepto;
  cuando: string | null;
}

// Reloj de 24 horas: con «p. m.» la frase terminaba en dos puntos seguidos.
const fecha = (iso: string) => new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function textoDeAceptacion(a: { como?: string | null; cuando?: string | null } | null | undefined, miro: 'quien_publico' | 'quien_trabaja' | 'otro'): string | null {
  if (!a?.como) return null;
  const cuando = a.cuando ? ` el ${fecha(a.cuando)}` : '';
  if (a.como === 'automatica') return `Elección automática${cuando}: faltaban menos de ${POLITICAS.SELECCION_AUTOMATICA_HORAS_ANTES} horas para el inicio y no se había elegido a nadie.`;
  if (a.como === 'directa') return `Aceptada de forma directa${cuando}.`;
  if (miro === 'quien_publico') return `La aceptaste vos${cuando}.`;
  return `La aceptó quien publicó el trabajo${cuando}.`;
}

/**
 * Si un contrato ya está aceptado por las dos partes, para decidir si el trabajo puede empezar (por ejemplo «Empezar con 1 de 2» en un equipo flexible).
 *
 * La única puerta de contratar (server/services/contratacion.ts) crea el contrato en «pending» con las DOS aceptaciones ya marcadas: quien publicó al
 * elegir y quien trabaja al postularse. Nada lo pasa después a «accepted» (aceptarlo otra vez responde «Ya has aceptado este contrato»). Mirar solo el
 * estado dejaba a un equipo flexible sin poder empezar con menos (regresión 006, 2026-12-15). Cuenta como aceptado:
 *   - «accepted» o «in_progress», o
 *   - «pending» / «ready» con las dos aceptaciones.
 */
export const ESTADOS_ACEPTADOS = ['accepted', 'in_progress'] as const;
const ESTADOS_POR_EMPEZAR = ['pending', 'ready'];

export function contratoAceptadoPorLasDosPartes(c: { status?: unknown; termsAcceptedByClient?: unknown; termsAcceptedByDoer?: unknown } | null | undefined): boolean {
  if (!c) return false;
  const estado = String(c.status ?? '');
  if ((ESTADOS_ACEPTADOS as readonly string[]).includes(estado)) return true;
  return ESTADOS_POR_EMPEZAR.includes(estado) && c.termsAcceptedByClient === true && c.termsAcceptedByDoer === true;
}
