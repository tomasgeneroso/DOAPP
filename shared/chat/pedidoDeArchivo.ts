/**
 * Cuando el equipo le pide un archivo a alguien por el chat (pedido del dueño, 2026-12-05: «si se pide un archivo, el mensaje tiene que tener un input para adjuntar el archivo
 * que se pide y autodirigirlo donde va»), el mensaje lleva un cuadro para adjuntarlo ahí mismo y el archivo va solo al lugar que corresponde: antes había que leer el texto,
 * buscar el pago y subir el comprobante por otro camino.
 *
 * Hoy se pide un tipo: el comprobante de un pago (`pedido_de_comprobante`). Lo agrega el SERVIDOR al mensaje (`metadata`): un cliente no puede fabricarlo. Quién lo ve y qué
 * puede hacer depende del estado de AHORA del pago (no de cuando se pidió), así que un pedido viejo no ofrece subir algo a un pago que ya se aprobó.
 */
export const ACCION_PEDIDO_DE_COMPROBANTE = 'pedido_de_comprobante';

export interface MetadataDePedidoDeArchivo {
  action?: string | null;
  paymentId?: string | null;
}

export function esPedidoDeComprobante(metadata: MetadataDePedidoDeArchivo | null | undefined): boolean {
  return metadata?.action === ACCION_PEDIDO_DE_COMPROBANTE && !!metadata.paymentId;
}

export interface ResumenDelPagoParaElPedido {
  status: string;
  proofSubmitted: boolean;
  puedeSubir: boolean;
}

export interface QuePuedeHacerQuienRecibeElPedido {
  /** `subir`: se muestra el cuadro para adjuntar. Los demás solo explican. */
  modo: 'subir' | 'enviado' | 'cerrado';
  texto: string;
}

/** Lo que se le ofrece a quien recibió el pedido, según cómo está el pago AHORA. */
export function queOfrecerEnElPedido(resumen: ResumenDelPagoParaElPedido | null | undefined): QuePuedeHacerQuienRecibeElPedido {
  if (!resumen) return { modo: 'cerrado', texto: 'No pudimos revisar el estado de este pago. Entrá a «Mis pagos» para subir el comprobante.' };
  if (resumen.puedeSubir) {
    return {
      modo: 'subir',
      texto: 'Adjuntá acá el comprobante que te pidió el equipo: se guarda solo en ese pago y el equipo lo revisa.',
    };
  }
  if (['completed', 'verified', 'approved', 'held_escrow', 'confirmed_for_payout'].includes(String(resumen.status))) {
    return { modo: 'cerrado', texto: 'Este pago ya está aprobado: no hace falta que subas nada más.' };
  }
  if (resumen.proofSubmitted) {
    return { modo: 'enviado', texto: 'Ya subiste el comprobante: el equipo lo está revisando y te avisamos cuando esté listo.' };
  }
  return { modo: 'cerrado', texto: 'Este pago ya no admite un comprobante nuevo. Si necesitás ayuda, escribile al equipo por este chat.' };
}
