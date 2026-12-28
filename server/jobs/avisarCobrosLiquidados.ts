import cron from 'node-cron';
import { avisarCobrosLiquidados } from '../services/avisosDelCobro.js';
import { fallaDeTarea } from '../services/avisarFalla.js';

/**
 * Spec 009, T24a: «ya podés retirar $X» cuando un crédito del saldo se liquida. Las fechas de liquidación son días, así que alcanza con mirar cada hora
 * (al minuto 12, para no caer junto a los barridos de las horas en punto). Idempotente: un aviso no se manda dos veces.
 */
export function startAvisarCobrosLiquidadosJob() {
  cron.schedule('12 * * * *', async () => {
    try {
      const n = await avisarCobrosLiquidados();
      if (n > 0) console.log(`💸 [CRON] Avisos «ya podés retirar»: ${n}`);
    } catch (e: any) {
      fallaDeTarea('avisarCobrosLiquidados', '❌ [CRON] No se pudieron avisar los cobros liquidados:', e?.message);
    }
  });
  console.log('⏰ Avisos «ya podés retirar»: cada hora');
}
