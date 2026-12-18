/**
 * Spec 008, T18f — completa la huella del ID de la operación de Binance (`payment_proofs.binance_transaction_hash`) en los comprobantes
 * que se subieron antes de que existiera. Hace falta la clave del servidor para descifrar el ID, por eso no va en la migración.
 *
 * Solo toca comprobantes con ID de operación y sin huella; se puede correr las veces que haga falta. Imprime números, nunca IDs.
 * Uso: npx tsx server/scripts/rellenarHuellasDeBinance.ts
 */
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { huellaDeOperacionDeBinance } from '../utils/operacionDeBinance.js';

export async function rellenarHuellasDeBinance(): Promise<{ completadas: number; ilegibles: number }> {
  const filas = await sequelize.query<{ id: string; operacion: string }>(
    `SELECT id, binance_transaction_id AS operacion FROM payment_proofs
      WHERE binance_transaction_id IS NOT NULL AND binance_transaction_id <> '' AND binance_transaction_hash IS NULL`,
    { type: QueryTypes.SELECT },
  );
  let completadas = 0;
  let ilegibles = 0;
  for (const fila of filas) {
    let huella: string | null = null;
    try {
      huella = huellaDeOperacionDeBinance(fila.operacion);
    } catch {
      ilegibles++;
      continue;
    }
    if (!huella) continue;
    await sequelize.query('UPDATE payment_proofs SET binance_transaction_hash = :huella WHERE id = :id AND binance_transaction_hash IS NULL', {
      replacements: { huella, id: fila.id },
    });
    completadas++;
  }
  return { completadas, ilegibles };
}

async function principal(): Promise<void> {
  const { completadas, ilegibles } = await rellenarHuellasDeBinance();
  console.log(`Huellas de operaciones de Binance completadas: ${completadas}${ilegibles ? ` (sin poder leer: ${ilegibles})` : ''}`);
  await sequelize.close();
  process.exit(0);
}

if (process.argv[1]?.endsWith('rellenarHuellasDeBinance.ts')) void principal();
