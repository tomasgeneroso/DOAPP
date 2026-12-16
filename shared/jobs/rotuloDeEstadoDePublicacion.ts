type Trabajo = { status: string; previousStatus?: string | null; pausedByAdmin?: boolean | null; pendingNewPrice?: number | string | null };
const rotulos: Record<string, readonly [string,string]> = {
  suspended: ['Pausada: falta la fecha de fin','Paused: missing end date'],
  paused: ['Pausado','Paused'], draft: ['Borrador','Draft'], pending: ['Pendiente','Pending'],
  pending_payment: ['Esperando pago','Payment pending'], pending_approval: ['Pendiente de aprobación','Pending approval'],
  open: ['Abierto','Open'], published: ['Publicado','Published'], approved: ['Aprobado','Approved'],
  rejected: ['Rechazado','Rejected'], in_progress: ['En curso','In progress'], completed: ['Completado','Completed'],
  cancelled: ['Cancelado','Cancelled'], disputed: ['En disputa','Disputed'],
};
export function rotuloDeEstadoDePublicacion(job: Trabajo, idioma = 'es'): string {
  const en = idioma.startsWith('en');
  if ((job.status === 'suspended' && job.previousStatus) || (job.status === 'paused' && job.pausedByAdmin)) return en ? 'Paused by staff' : 'Pausada por el equipo';
  return rotulos[job.status]?.[en ? 1 : 0] ?? (en ? 'In progress' : 'En proceso');
}
export function sePuedeReanudarDesdeModeracion(job: Trabajo): boolean {
  return Boolean((job.status === 'paused' && job.pausedByAdmin) || (job.status === 'suspended' && job.previousStatus));
}
