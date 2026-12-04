/**
 * Quién escribe contratos (auditoría de puertas del contrato, pedido del dueño, 2026-12-04: «3. sí quiero»).
 *
 * Un contrato mueve plata y fechas, así que cada archivo del servidor que lo crea, lo actualiza o lo guarda está anotado acá con QUIÉN lo dispara y
 * QUÉ cambia. `tests/inventarioDeReglas.test.ts` recorre el servidor y compara con esta lista: si aparece un archivo nuevo que escribe contratos (o
 * uno de la lista deja de hacerlo), la prueba falla y obliga a decidir a conciencia — mirar el inventario de reglas (`inventarioDeReglas.ts`) y
 * confirmar que la puerta nueva respeta las que le tocan (plata asegurada, hora de inicio, pedidos abiertos, tope diario, aprobación propia).
 *
 * Los scripts del servidor (`server/scripts`, que se corren por SSH y con vista previa) no cuentan: son reparaciones puntuales, no una puerta.
 */
export type QuienEscribeElContrato = 'persona' | 'equipo' | 'automatico' | 'pasarela';

export interface PuertaDelContrato {
  archivo: string;
  quien: QuienEscribeElContrato[];
  /** Qué parte del contrato toca, en una frase. */
  que: string;
}

export const PUERTAS_QUE_ESCRIBEN_EL_CONTRATO: PuertaDelContrato[] = [
  { archivo: 'server/services/contratacion.ts', quien: ['persona', 'automatico'], que: 'ÚNICA puerta que CREA contratos (con la postulación y el trabajo, en una transacción).' },
  { archivo: 'server/services/cicloDelContrato.ts', quien: ['automatico'], que: 'Empieza el contrato a su hora (con la plata asegurada) y lo pasa a «esperando confirmación» a su hora de fin.' },
  { archivo: 'server/jobs/autoConfirmContracts.ts', quien: ['automatico'], que: 'Da por terminado el contrato a las 24 h sin respuesta y anota el cobro.' },
  { archivo: 'server/jobs/sendConfirmationReminders.ts', quien: ['automatico'], que: 'Solo marca que ya se mandó el recordatorio de confirmación.' },
  { archivo: 'server/jobs/autoCancelExpiredJobs.ts', quien: ['automatico'], que: 'Cancela los contratos de un trabajo vencido.' },
  { archivo: 'server/routes/contracts.ts', quien: ['persona'], que: 'Aceptar, confirmar el trabajo, emparejar, iniciar flexible, ampliar, reclamar tareas, cancelar y abrir reclamo.' },
  { archivo: 'server/routes/jobs.ts', quien: ['persona'], que: 'Cancelar el trabajo cancela su contrato.' },
  { archivo: 'server/routes/disputes.ts', quien: ['persona'], que: 'Abrir un reclamo pasa el contrato a «en disputa».' },
  { archivo: 'server/routes/payments.ts', quien: ['persona', 'pasarela'], que: 'Estado de la garantía y del pago del contrato al pagar o capturar.' },
  { archivo: 'server/routes/webhooks.ts', quien: ['pasarela'], que: 'Mercado Pago avisa un pago, una devolución o una disputa: el contrato sigue al dinero.' },
  { archivo: 'server/routes/admin/contracts.ts', quien: ['equipo'], que: 'Aprobar, rechazar, cancelar y resolver pedidos de cancelación (con tope diario y aprobación propia).' },
  { archivo: 'server/routes/admin/disputes.ts', quien: ['equipo'], que: 'Pasar el contrato a «en disputa» desde el panel.' },
  { archivo: 'server/routes/admin/payments.ts', quien: ['equipo'], que: 'Verificar, aprobar o devolver el pago del contrato (garantía y estado del pago).' },
  { archivo: 'server/routes/admin/pendingPayments.ts', quien: ['equipo'], que: 'Marcar pagado al trabajador.' },
  { archivo: 'server/services/disputeResolution.ts', quien: ['equipo', 'automatico'], que: 'Resolver un reclamo: liberar, devolver o volver el contrato a su estado anterior.' },
  { archivo: 'server/services/escrowAutomation.ts', quien: ['automatico'], que: 'Libera la garantía del contrato.' },
  { archivo: 'server/services/pagoAlTerminar.ts', quien: ['automatico', 'persona'], que: 'Estado del pago del contrato al terminarse.' },
  { archivo: 'server/services/cobrosDelTrabajador.ts', quien: ['persona'], que: 'Marca que el trabajador pidió el cobro (no mueve plata).' },
  { archivo: 'server/services/problemasDelTrabajo.ts', quien: ['persona'], que: '«Hubo problemas»: pausa la confirmación del contrato.' },
  { archivo: 'server/services/quotePayment.ts', quien: ['persona', 'equipo'], que: 'Anota el cobro del contrato y cancela el contrato de una cotización.' },
  { archivo: 'server/services/cambioDePresupuesto.ts', quien: ['persona'], que: 'Aplica el nuevo precio al contrato de las personas elegidas (con su aceptación).' },
  { archivo: 'server/services/reversionDeBaja.ts', quien: ['equipo'], que: 'Deshace una baja de presupuesto indebida.' },
  { archivo: 'server/services/solicitudesDeCambio.ts', quien: ['persona', 'automatico'], que: 'Aplica fechas y notas acordadas por las dos partes.' },
];
