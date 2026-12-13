import { CATEGORIAS_DE_TICKET } from './reportes.js';
export const CATEGORIAS = {
  bug: ['Error', 'Bug'], feature: ['Sugerencia', 'Feature'], support: ['Soporte', 'Support'],
  report_user: ['Denuncia usuario', 'User report'], report_contract: ['Denuncia contrato', 'Contract report'],
  dispute: ['Disputa', 'Dispute'], payment: ['Pago', 'Payment'], other: ['Otro', 'Other'],
} as const satisfies Record<(typeof CATEGORIAS_DE_TICKET)[number], readonly [string, string]>;
export const PRIORIDADES = { low: ['Baja','Low'], medium: ['Media','Medium'], high: ['Alta','High'], urgent: ['Urgente','Urgent'] } as const;
export const ESTADOS = { open: ['Abierto','Open'], assigned: ['Asignado','Assigned'], in_progress: ['En curso','In progress'], waiting_user: ['Esperando respuesta','Waiting for user'], resolved: ['Resuelto','Resolved'], closed: ['Cerrado','Closed'] } as const;
/** Nombres viejos que todavía pueden estar guardados: se muestran con el rótulo del estado actual. */
const ALIAS: Record<string, string> = { waiting_response: 'waiting_user' };
export function rotuloTicket(lista: Record<string, readonly [string,string]>, valor: string, idioma = 'es'): string {
  return (lista[valor] ?? lista[ALIAS[valor]])?.[idioma.startsWith('en') ? 1 : 0] ?? valor;
}
export function opcionesTicket(lista: Record<string, readonly [string,string]>, idioma = 'es') {
  return Object.keys(lista).map(value => ({ value, label: rotuloTicket(lista, value, idioma) }));
}
