import { decryptBinanceId, huellaDePersona, isEncrypted } from './encryption.js';

/**
 * Spec 008, T18f: el ID de la operación de Binance se guarda cifrado (cada cifrado es distinto), así que para frenar un comprobante que
 * repite una operación ya usada se compara su huella: un HMAC con la clave del servidor, igual que el DNI (spec 001). Mayúsculas, minúsculas
 * y espacios alrededor no cuentan. Vacío → null.
 */
export function huellaDeOperacionDeBinance(valor: unknown): string | null {
  if (valor === null || valor === undefined) return null;
  let texto = String(valor).trim();
  if (texto === '') return null;
  if (isEncrypted(texto)) texto = decryptBinanceId(texto).trim();
  return texto ? huellaDePersona(`binance-op:${texto.toUpperCase()}`) : null;
}
