/**
 * Los textos de los avisos que cada acción de un trabajo deja en el chat entre las dos partes (server/services/avisosEnElChat.ts).
 *
 * Los leen las DOS personas de la conversación, así que van en tercera persona: `{de}` es quien hizo la acción y `{para}` la otra; el
 * servicio los cambia por sus nombres. Ninguno dice «te» ni «vos». El formato es el de los demás mensajes del sistema:
 * «encabezado||título del trabajo||detalle», que la web y la app ya saben dibujar como aviso.
 */

export type AccionDelAviso =
  | 'invitacion'
  | 'elegido'
  | 'no_elegido'
  | 'postulacion_retirada'
  | 'etiqueta'
  | 'contrato_aceptado'
  | 'contrato_aceptado_por_los_dos'
  | 'inicio_confirmado'
  | 'fin_confirmado'
  | 'fin_rechazado'
  | 'reclamo'
  | 'pedido_de_cancelacion'
  | 'no_puede_hacerlo'
  | 'contrato_cancelado'
  | 'pedido_de_mas_tiempo'
  | 'mas_tiempo_aprobado'
  | 'mas_tiempo_rechazado'
  | 'resena'
  | 'acuerdo_propuesto'
  | 'acuerdo_rechazado'
  | 'acuerdo_aceptado'
  | 'reclamo_retirado'
  | 'reclamo_escalado'
  | 'reclamo_por_vencer'
  | 'reclamo_resuelto';

export interface AvisoDelChat {
  accion: AccionDelAviso;
  encabezado: string;
  detalle?: string;
  /** Lo que el chat necesita para enlazar (postId, contractId…). Nunca `proposalId`: lo convertiría en una tarjeta de postulación. */
  datos?: Record<string, unknown>;
}

const pesos = (n: unknown) => `$${(Number(n) || 0).toLocaleString('es-AR')} ARS`;
const conNota = (base: string, nota?: string | null) => (nota && nota.trim() ? `${base}\n**Nota:** ${nota.trim().slice(0, 400)}` : base);
const conMotivo = (base: string, motivo?: string | null) => (motivo && motivo.trim() ? `${base}\n**Motivo:** ${motivo.trim().slice(0, 400)}` : base);

export const avisos = {
  invitacion: (): AvisoDelChat => ({
    accion: 'invitacion',
    encabezado: '📩 {de} invitó a {para} a postularse',
    detalle: 'La postulación se hace desde el trabajo. Las dudas sobre el trabajo se pueden hablar por acá.',
  }),
  elegido: (precio?: unknown, contratoId?: string): AvisoDelChat => ({
    accion: 'elegido',
    encabezado: '✅ {de} eligió a {para} para el trabajo',
    detalle: precio ? `Ya hay contrato. **Precio acordado:** ${pesos(precio)}` : 'Ya hay contrato.',
    datos: contratoId ? { contractId: contratoId } : undefined,
  }),
  noElegido: (): AvisoDelChat => ({
    accion: 'no_elegido',
    encabezado: '{de} no eligió la postulación de {para}',
    detalle: 'Esta vez se eligió a otra persona o se cerró la búsqueda.',
  }),
  postulacionRetirada: (): AvisoDelChat => ({
    accion: 'postulacion_retirada',
    encabezado: '↩️ {de} retiró su postulación',
  }),
  etiqueta: (tituloDeLaPublicacion: string, postId: string): AvisoDelChat => ({
    accion: 'etiqueta',
    encabezado: '🏷️ {de} etiquetó a {para} en una publicación',
    detalle: `«${tituloDeLaPublicacion}»`,
    datos: { postId },
  }),
  contratoAceptado: (porLosDos: boolean, contratoId: string): AvisoDelChat =>
    porLosDos
      ? { accion: 'contrato_aceptado_por_los_dos', encabezado: '🤝 {de} aceptó el contrato', detalle: 'Ya lo aceptaron los dos.', datos: { contractId: contratoId } }
      : { accion: 'contrato_aceptado', encabezado: '{de} aceptó el contrato', detalle: 'Falta que lo acepte {para}.', datos: { contractId: contratoId } },
  inicioConfirmado: (contratoId: string): AvisoDelChat => ({
    accion: 'inicio_confirmado',
    encabezado: '▶️ Empezó el trabajo',
    detalle: '{de} confirmó el inicio con el código de los dos.',
    datos: { contractId: contratoId },
  }),
  finConfirmado: (faltaLaOtraParte: boolean, contratoId: string): AvisoDelChat => ({
    accion: 'fin_confirmado',
    encabezado: '🏁 {de} confirmó que el trabajo terminó',
    detalle: faltaLaOtraParte ? 'Falta que lo confirme {para}.' : 'Lo confirmaron los dos.',
    datos: { contractId: contratoId },
  }),
  finRechazado: (motivo: string | null | undefined, contratoId: string): AvisoDelChat => ({
    accion: 'fin_rechazado',
    encabezado: '{de} indicó que el trabajo todavía no terminó',
    detalle: conMotivo('Se puede hablar por acá qué falta.', motivo),
    datos: { contractId: contratoId },
  }),
  reclamo: (horasParaArreglarlo: number, contratoId: string): AvisoDelChat => ({
    accion: 'reclamo',
    encabezado: '⚠️ {de} abrió un reclamo',
    detalle: `Hay ${horasParaArreglarlo} horas para arreglarlo entre las dos partes, por acá; después interviene el equipo de DOAPP.`,
    datos: { contractId: contratoId },
  }),
  pedidoDeCancelacion: (motivo: string | null | undefined, contratoId: string): AvisoDelChat => ({
    accion: 'pedido_de_cancelacion',
    encabezado: '{de} pidió cancelar el contrato',
    detalle: conMotivo('El equipo de DOAPP revisa el pedido.', motivo),
    datos: { contractId: contratoId },
  }),
  noPuedeHacerlo: (motivo: string | null | undefined, contratoId: string): AvisoDelChat => ({
    accion: 'no_puede_hacerlo',
    encabezado: '{de} avisó que no puede hacer el trabajo',
    detalle: conMotivo('', motivo).trim() || undefined,
    datos: { contractId: contratoId },
  }),
  /** Quien contrató resolvió el aviso de que el trabajador no puede: se cancela ese contrato y el trabajo vuelve a publicarse. */
  canceladoPorqueNoPuede: (contratoId: string): AvisoDelChat => ({
    accion: 'contrato_cancelado',
    encabezado: '{de} canceló el contrato',
    detalle: 'Como {para} avisó que no puede hacerlo, el trabajo volvió a publicarse.',
    datos: { contractId: contratoId },
  }),
  pedidoDeMasTiempo: (dias: unknown, motivo: string | null | undefined, contratoId: string): AvisoDelChat => ({
    accion: 'pedido_de_mas_tiempo',
    encabezado: '⏱️ {de} pidió más tiempo',
    detalle: conMotivo(Number(dias) > 0 ? `**Días más:** ${Number(dias)}` : 'Falta la respuesta de {para}.', motivo),
    datos: { contractId: contratoId },
  }),
  masTiempoAprobado: (contratoId: string): AvisoDelChat => ({
    accion: 'mas_tiempo_aprobado',
    encabezado: '{de} aprobó el pedido de más tiempo',
    datos: { contractId: contratoId },
  }),
  masTiempoRechazado: (contratoId: string): AvisoDelChat => ({
    accion: 'mas_tiempo_rechazado',
    encabezado: '{de} no aprobó el pedido de más tiempo',
    datos: { contractId: contratoId },
  }),
  resena: (puntaje: unknown, contratoId: string): AvisoDelChat => ({
    accion: 'resena',
    encabezado: '⭐ {de} dejó una reseña a {para}',
    detalle: Number(puntaje) > 0 ? `**Puntaje:** ${Number(puntaje)} de 5` : undefined,
    datos: { contractId: contratoId },
  }),

  // ── Los pasos del reclamo (disputa). `propuesta` llega ya escrita: «Devolver una parte al cliente ($5.000)». ──
  acuerdoPropuesto: (propuesta: string, nota: string | null | undefined, disputaId: string): AvisoDelChat => ({
    accion: 'acuerdo_propuesto',
    encabezado: '🤝 {de} propuso un acuerdo',
    detalle: conNota(`**Propuesta:** ${propuesta}\nSi {para} la acepta, el reclamo se cierra. Si no, pasa a un administrador de DOAPP.`, nota),
    datos: { disputeId: disputaId },
  }),
  acuerdoRechazado: (propuesta: string, nota: string | null | undefined, disputaId: string): AvisoDelChat => ({
    accion: 'acuerdo_rechazado',
    encabezado: '{de} no aceptó la propuesta de acuerdo',
    detalle: conNota(`**Propuesta:** ${propuesta}\nComo no hubo acuerdo, el reclamo pasa a un administrador de DOAPP, que va a revisarlo y decidir.`, nota),
    datos: { disputeId: disputaId },
  }),
  acuerdoAceptado: (propuesta: string, sinPlata: boolean, disputaId: string): AvisoDelChat => ({
    accion: 'acuerdo_aceptado',
    encabezado: '✅ {de} aceptó el acuerdo',
    detalle: sinPlata
      ? `**Acuerdo:** ${propuesta}\nEl reclamo se cerró y el trabajo sigue en curso.`
      : `**Acuerdo:** ${propuesta}\nUn administrador de DOAPP ejecuta la transacción: ningún pago sale sin que una persona lo revise.`,
    datos: { disputeId: disputaId },
  }),
  reclamoRetirado: (disputaId: string): AvisoDelChat => ({
    accion: 'reclamo_retirado',
    encabezado: '↩️ {de} retiró el reclamo',
    detalle: 'El contrato sigue como estaba y el pago deja de estar congelado.',
    datos: { disputeId: disputaId },
  }),
  pidioUnAdministrador: (disputaId: string): AvisoDelChat => ({
    accion: 'reclamo_escalado',
    encabezado: '⚖️ {de} pidió que intervenga un administrador',
    detalle: 'Un administrador de DOAPP va a revisar el reclamo y decidir. Se pueden seguir sumando pruebas en el reclamo.',
    datos: { disputeId: disputaId },
  }),
  // Los que siguen no los hace ninguna de las partes: van a nombre de DOAPP y les llegan a las dos.
  intervieneUnAdministrador: (porque: 'plazo_vencido' | 'intervencion_admin', horas: number, disputaId: string): AvisoDelChat => ({
    accion: 'reclamo_escalado',
    encabezado: '⚖️ Interviene un administrador de DOAPP',
    detalle: porque === 'plazo_vencido'
      ? `Pasaron ${horas} horas sin acuerdo entre las partes. Un administrador va a revisar el reclamo y decidir.`
      : 'Un administrador decidió intervenir en el reclamo antes del plazo. Va a revisarlo y decidir.',
    datos: { disputeId: disputaId },
  }),
  reclamoPorVencer: (horas: number, disputaId: string): AvisoDelChat => ({
    accion: 'reclamo_por_vencer',
    encabezado: `⏳ Quedan ${horas} h para arreglar el reclamo`,
    detalle: 'Si no hay acuerdo, interviene un administrador de DOAPP. Todavía se puede proponer un acuerdo o retirar el reclamo.',
    datos: { disputeId: disputaId },
  }),
  reclamoResuelto: (resolucion: string | null | undefined, disputaId: string): AvisoDelChat => ({
    accion: 'reclamo_resuelto',
    encabezado: '✅ DOAPP resolvió el reclamo',
    detalle: String(resolucion || '').trim() ? `**Resolución:** ${String(resolucion).trim().slice(0, 600)}` : 'El detalle está en el reclamo.',
    datos: { disputeId: disputaId },
  }),
};

/** El texto del mensaje del chat y el resumen para la lista de conversaciones, con los nombres puestos. */
export function textoDelAviso(aviso: AvisoDelChat, tituloDelTrabajo: string, nombres: { de: string; para: string }): { mensaje: string; resumen: string } {
  const poner = (s: string) => s.replace(/\{de\}/g, nombres.de || 'Alguien').replace(/\{para\}/g, nombres.para || 'la otra persona');
  const encabezado = poner(aviso.encabezado).replace(/\|\|/g, '|');
  // Siempre las tres partes: la app, sin detalle, mostraba el texto entero con los «||».
  const detalle = aviso.detalle?.trim() ? poner(aviso.detalle).replace(/\|\|/g, '|') : 'Los detalles están en el trabajo.';
  const titulo = (tituloDelTrabajo || 'el trabajo').replace(/\|\|/g, '|');
  return { mensaje: `${encabezado}||${titulo}||${detalle}`, resumen: encabezado };
}
