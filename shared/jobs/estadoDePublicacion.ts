/**
 * En qué está una publicación y qué sigue, dicho para quien la publicó («Mis trabajos»).
 *
 * Un estado a secas («Borrador», «Pendiente de aprobación») no le dice a la persona si tiene que hacer algo, si está esperando a
 * alguien o por qué su trabajo no aparece en el muro. Acá cada estado trae su explicación y, cuando hay algo para hacer, el enlace.
 */
export interface EstadoDePublicacion {
  /** El estado en pocas palabras. */
  etiqueta: string;
  /** Qué significa y qué pasa después. */
  explicacion: string;
  /** Lo que la persona puede hacer ahora, si hay algo. */
  accion?: { texto: string; ruta: string };
  /** ¿Está visible en el muro? */
  enElMuro: boolean;
  /** Para elegir el color: info, atención (hay algo para hacer), espera, bien, cierre. */
  tono: 'atencion' | 'espera' | 'bien' | 'info' | 'cierre';
}

export function estadoDePublicacion(job: { id: string; status: string; pricingMode?: string | null }): EstadoDePublicacion {
  const pagar = { texto: 'Pagar y publicar', ruta: `/jobs/${job.id}/payment` };
  // A cotizar: no se paga al publicar (se paga al aceptar una cotización). Nunca «falta pagar» ni «ya está pagado» (QA-006-01).
  if (job.pricingMode === 'quote') {
    if (job.status === 'draft') {
      return { etiqueta: 'Sin publicar', explicacion: 'Es a cotizar: no tenés que pagar nada ahora. Para publicarla falta completar tu registro y confirmar tu correo.', enElMuro: false, tono: 'atencion' };
    }
    if (job.status === 'pending_approval') {
      return { etiqueta: 'Pendiente de aprobación', explicacion: 'Es a cotizar: no hay nada que pagar todavía. Un administrador la revisa y, cuando la aprueba, aparece en el muro.', enElMuro: false, tono: 'espera' };
    }
    if (job.status === 'open' || job.status === 'published') {
      return { etiqueta: 'Publicado · a cotizar', explicacion: 'Está en el muro y recibe cotizaciones. No pagás nada hasta aceptar una.', accion: { texto: 'Ver en el muro', ruta: `/jobs/${job.id}` }, enElMuro: true, tono: 'bien' };
    }
  }
  switch (job.status) {
    case 'draft':
      return {
        etiqueta: 'Sin publicar',
        explicacion: 'Todavía no está en el muro: falta pagar la publicación (y, si no lo hiciste, completar tu registro y confirmar tu correo).',
        accion: pagar,
        enElMuro: false,
        tono: 'atencion',
      };
    case 'pending_payment':
      return {
        etiqueta: 'Pago en proceso',
        explicacion: 'Estamos esperando que se acredite tu pago. Cuando se confirme pasa a revisión.',
        accion: { texto: 'Ver el pago', ruta: `/jobs/${job.id}/payment` },
        enElMuro: false,
        tono: 'espera',
      };
    case 'pending_approval':
      return {
        etiqueta: 'Pendiente de aprobación',
        explicacion: 'Ya está pagado. Un administrador lo revisa y, cuando lo aprueba, aparece en el muro.',
        enElMuro: false,
        tono: 'espera',
      };
    case 'open':
    case 'published':
      return { etiqueta: 'Publicado', explicacion: 'Está en el muro: los trabajadores ya pueden postularse.', accion: { texto: 'Ver en el muro', ruta: `/jobs/${job.id}` }, enElMuro: true, tono: 'bien' };
    case 'paused':
      return { etiqueta: 'Pausado', explicacion: 'No se muestra en el muro hasta que lo reanudes.', accion: { texto: 'Abrir el trabajo', ruta: `/jobs/${job.id}` }, enElMuro: false, tono: 'atencion' };
    case 'in_progress':
      return { etiqueta: 'En curso', explicacion: 'Ya tiene un trabajador contratado y está en marcha.', enElMuro: false, tono: 'info' };
    case 'completed':
      // «Completado» y «Pago aprobado» juntos hacían pensar que ya se había pagado al trabajador: acá solo se dice que el TRABAJO terminó; el pago se cuenta en su propia etiqueta.
      return { etiqueta: 'Trabajo terminado', explicacion: 'Las partes confirmaron que terminó. Cómo sigue el pago al trabajador lo dice la etiqueta de abajo.', enElMuro: false, tono: 'cierre' };
    case 'cancelled':
      return { etiqueta: 'Cancelado', explicacion: 'Se canceló y ya no está en el muro.', enElMuro: false, tono: 'cierre' };
    case 'disputed':
      return { etiqueta: 'En disputa', explicacion: 'Hay un reclamo abierto: un administrador lo está revisando.', enElMuro: false, tono: 'atencion' };
    default:
      return { etiqueta: job.status, explicacion: '', enElMuro: false, tono: 'info' };
  }
}
