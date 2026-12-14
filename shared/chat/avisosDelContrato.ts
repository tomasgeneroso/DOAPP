/**
 * Avisos que el chat le muestra a quien FUE ELEGIDO para un trabajo (el trabajador del contrato).
 * Regla única, sin pantalla: la usa el cuadro de avisos del chat (`/messages/:id`) y la prueba.
 *
 * Antes vivía dentro de `ChatScreen` (la segunda pantalla de chat de la web, ya sacada: quedó UN solo chat, `/messages`).
 * Se conserva igual, con una corrección: un contrato cancelado, rechazado o terminado no avisa «el trabajo empieza en 3 h».
 */

export type TipoDeAvisoDelContrato = 'seleccionado' | 'pronto' | 'en_curso';

export interface AvisoDelContrato {
  tipo: TipoDeAvisoDelContrato;
  /** Solo en `pronto`: lo que falta para empezar. */
  horas?: number;
  minutos?: number;
}

export interface ContratoParaAvisar {
  status: string;
  job?: { startDate?: string | null; status?: string | null; title?: string | null } | null;
}

/** Estados en los que el contrato ya no tiene nada que avisarle a quien trabaja. */
const ESTADOS_SIN_AVISOS = new Set(['cancelled', 'rejected', 'completed', 'disputed']);

/** ¿El contrato sigue vigente? Uno cancelado, rechazado, terminado o en reclamo no avisa nada ni muestra su código de emparejamiento. */
export function contratoVigenteParaAvisar(status: string | null | undefined): boolean {
  return Boolean(status) && !ESTADOS_SIN_AVISOS.has(String(status));
}

/** Faltan 6 horas o menos para empezar. */
export const HORAS_PARA_AVISAR_EL_INICIO = 6;

export function avisosDelContrato(contrato: ContratoParaAvisar | null | undefined, esQuienTrabaja: boolean, ahora: Date = new Date()): AvisoDelContrato[] {
  if (!contrato || !esQuienTrabaja) return [];
  if (!contratoVigenteParaAvisar(contrato.status)) return [];

  const avisos: AvisoDelContrato[] = [];
  const inicio = contrato.job?.startDate ? new Date(contrato.job.startDate) : null;
  const faltaMs = inicio && !Number.isNaN(inicio.getTime()) ? inicio.getTime() - ahora.getTime() : null;
  const faltaHoras = faltaMs === null ? null : faltaMs / 3_600_000;

  // Lo eligieron: mientras el contrato espera.
  if (contrato.status === 'pending' || contrato.status === 'active') {
    avisos.push({ tipo: 'seleccionado' });
  }

  // Falta poco para empezar.
  if (faltaHoras !== null && faltaHoras > 0 && faltaHoras <= HORAS_PARA_AVISAR_EL_INICIO) {
    const horas = Math.floor(faltaHoras);
    const minutos = Math.floor((faltaHoras - horas) * 60);
    avisos.push({ tipo: 'pronto', horas, minutos });
  }

  // Ya empezó.
  if ((contrato.job?.status === 'in_progress' || contrato.status === 'active' || contrato.status === 'in_progress') && faltaMs !== null && faltaMs <= 0) {
    avisos.push({ tipo: 'en_curso' });
  }

  return avisos;
}

/** El código corto del trabajo que se copia y se dicta por teléfono: los primeros 8 caracteres del id, en mayúsculas. */
export function codigoDelTrabajo(jobId: string | null | undefined): string {
  return jobId ? String(jobId).substring(0, 8).toUpperCase() : '';
}

/** Textos para romper el hielo en una conversación que todavía no tiene mensajes. */
export const SUGERENCIAS_DE_PRESENTACION: readonly string[] = [
  'Hola! Vi tu trabajo y me interesa. Tengo experiencia en el área y puedo comenzar a la brevedad. Quedamos en contacto?',
  'Buenas! Me interesa este trabajo. Soy confiable, puntual y tengo las herramientas necesarias. Cuándo podríamos coordinar?',
  'Hola, vi tu publicación y me parece que puedo ayudarte. Tengo disponibilidad y experiencia. Podemos hablar más del proyecto?',
];

/** Permite pegar el código visible con o sin # y en cualquier combinación de mayúsculas. */
export function normalizarIdDeBusqueda(valor: string): string {
  return valor.trim().replace(/^#/, '').toLowerCase();
}
