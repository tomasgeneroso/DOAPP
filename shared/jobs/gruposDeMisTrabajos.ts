/**
 * En qué grupo de «Mis trabajos» cae cada trabajo propio (pedido del dueño, 2026-12-05: «siempre fallan esas cards»).
 *
 * Las tarjetas de arriba (Total, Publicados, Pago pendiente, Borradores…) cada una tenía su propia cuenta: «Borradores» solo contaba los borradores YA PAGADOS (casi
 * ninguno, porque un borrador sin pagar cae en «Pago pendiente») y los trabajos «en curso» o «pausados» no tenían tarjeta: sumando las tarjetas no daba el total. Ahora cada
 * trabajo cae en UN solo grupo, las tarjetas cuentan por grupo y la lista filtra por el mismo grupo: la suma de las tarjetas siempre es el total.
 */
export type GrupoDeMiTrabajo =
  | 'pending_payment'
  | 'pending_approval'
  | 'published'
  | 'in_progress'
  | 'paused'
  | 'completed'
  | 'disputed'
  | 'cancelled'
  | 'draft';

export interface TrabajoParaAgrupar {
  status: string;
  publicationPaid?: boolean | null;
  payment?: { status?: string | null; requiresProof?: boolean | null; proofSubmitted?: boolean | null } | null;
}

/** Un trabajo creado pero sin pagar (estado «draft» sin publicación pagada), o con una transferencia que todavía no subió su comprobante. */
export function estaPendienteDePago(job: TrabajoParaAgrupar): boolean {
  return (
    job.status === 'pending_payment' ||
    (job.status === 'draft' && !job.publicationPaid) ||
    (job.payment?.status === 'pending' && !!job.payment?.requiresProof && !job.payment?.proofSubmitted)
  );
}

export function grupoDeMiTrabajo(job: TrabajoParaAgrupar): GrupoDeMiTrabajo {
  if (estaPendienteDePago(job)) return 'pending_payment';
  switch (job.status) {
    case 'pending_approval':
      return 'pending_approval';
    case 'open':
    case 'published':
      return 'published';
    case 'in_progress':
      return 'in_progress';
    case 'paused':
      return 'paused';
    case 'completed':
      return 'completed';
    case 'disputed':
      return 'disputed';
    case 'cancelled':
    // H-10 (informe del 13/12): la que se canceló sola por falta de fecha de fin se rotula «Cancelada: falta la fecha de fin» y caía en «Borradores»;
    // el contador de Cancelados decía 0 al lado de una tarjeta «Cancelada». Solo agrupa: el estado guardado sigue siendo `suspended`.
    case 'suspended':
      return 'cancelled';
    default:
      // «draft» con la publicación pagada y cualquier estado que no conocemos: a «Borradores», que es donde la persona lo va a buscar para seguir.
      return 'draft';
  }
}

export function contarMisTrabajos(trabajos: readonly TrabajoParaAgrupar[]): Record<GrupoDeMiTrabajo, number> & { total: number } {
  const cuenta: Record<GrupoDeMiTrabajo, number> = {
    pending_payment: 0, pending_approval: 0, published: 0, in_progress: 0, paused: 0, completed: 0, disputed: 0, cancelled: 0, draft: 0,
  };
  for (const t of trabajos) cuenta[grupoDeMiTrabajo(t)] += 1;
  return { ...cuenta, total: trabajos.length };
}
