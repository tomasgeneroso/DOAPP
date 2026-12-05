import cron from 'node-cron';
import { iniciarContratosQueLlegaronASuHora, cerrarContratosQueTerminaron } from '../services/cicloDelContrato.js';
import { completarTrabajosYaTerminados } from '../services/trabajoTerminado.js';
import { fallaDeTarea } from '../services/avisarFalla.js';
import { vencerPedidosDeCambio } from '../services/cambioDePresupuesto.js';
import { vencerPedidosDeCambiosDelTrabajo } from '../services/vencimientoDeCambios.js';
import { sincronizarEstadosDeTrabajos } from '../services/coherenciaDeEstados.js';

/**
 * Cada 5 minutos: empieza los contratos a los que les llegó la hora de inicio y pasa a «esperando confirmación» los que llegaron a su hora de fin sin
 * que nadie confirmara (24 h después se dan por terminados). Las reglas y el porqué están en services/cicloDelContrato.ts; la confirmación automática (pago) sigue en autoConfirmContracts.ts.
 */
export function startCicloDelContratoJob() {
  cron.schedule('*/5 * * * *', async () => {
    try {
      const empezaron = await iniciarContratosQueLlegaronASuHora();
      const terminaron = await cerrarContratosQueTerminaron();
      // Trabajos que quedaron «en curso» con todos sus contratos ya terminados (de antes de la corrección, o con el aviso caído).
      const trabajosCerrados = await completarTrabajosYaTerminados();
      // Un cambio de presupuesto sin contestar no queda abierto sobre un trabajo que ya se está cerrando.
      await vencerPedidosDeCambio();
      // Un pedido de cambio de una tarea o del trabajo que nadie respondió vence cuando termina el contrato (pedido del dueño, 2026-12-03).
      await vencerPedidosDeCambiosDelTrabajo();
      // El trabajo sigue a sus contratos: lo que quedó desparejo y no tiene dudas se acomoda acá. Lo demás se muestra en el panel.
      const sincronizados = await sincronizarEstadosDeTrabajos();
      if (sincronizados.fallos.length > 0) fallaDeTarea('cicloDelContrato', '❌ [CRON] No se pudo acomodar el estado de algún trabajo:', sincronizados.fallos.join(' | '));
      if (empezaron || terminaron || trabajosCerrados) console.log(`🔄 [CRON] Ciclo del contrato: ${empezaron} empezaron, ${terminaron} terminaron, ${trabajosCerrados} trabajos cerrados`);
    } catch (error) {
      fallaDeTarea('cicloDelContrato', '❌ [CRON] Error en el ciclo del contrato:', error);
    }
  });
  console.log('✅ [CRON] Ciclo del contrato iniciado (cada 5 minutos)');
}
