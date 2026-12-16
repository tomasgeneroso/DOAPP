import { encrypt, decrypt, isEncrypted, huellaDePersona } from './encryption.js';
import { normalizarDni } from '../../shared/identidad/documentos.js';

/**
 * El DNI en la base (spec 001, H2): CIFRADO para mostrarlo y una HUELLA para buscarlo.
 *
 *  - `dni`      → AES-256-GCM con IV al azar (`encrypt`): dos DNI iguales dan textos distintos, así que NO sirve para buscar ni para un índice único.
 *  - `dni_hash` → HMAC-SHA256 con la clave del servidor (`huellaDePersona`) sobre los dígitos del DNI. Determinista: con ella se busca, se frena
 *    un DNI repetido (índice único) y se reconoce un DNI baneado. Sin la clave del servidor no se puede recorrer el espacio de 8 dígitos.
 *
 * Cambiar `ENCRYPTION_KEY` deja inservibles las dos cosas (igual que el CBU cifrado): no se rota sin volver a cifrar.
 */

/** La huella con la que se busca un DNI, o null si no hay dígitos. Siempre sobre los dígitos: «12.345.678» y «12345678» son el mismo. */
export function huellaDeDni(valor: unknown): string | null {
  const digitos = normalizarDni(valor);
  return digitos ? huellaDePersona(`dni:${digitos}`) : null;
}

/** Lo que se guarda: el DNI cifrado y su huella. Vacío → null en los dos. Lo que ya viene cifrado (copiar un valor guardado) no se cifra dos veces. */
export function dniParaGuardar(valor: unknown): { cifrado: string | null; huella: string | null } {
  if (valor === null || valor === undefined) return { cifrado: null, huella: null };
  const texto = String(valor).trim();
  if (texto === '') return { cifrado: null, huella: null };
  if (isEncrypted(texto)) return { cifrado: texto, huella: huellaDeDni(decrypt(texto)) };
  return { cifrado: encrypt(texto), huella: huellaDeDni(texto) };
}

/** Lo que se lee: descifrado. Lo que todavía está en claro (antes del backfill) se devuelve tal cual: se puede desplegar el código antes de cifrar. */
export function dniLeido(valor: unknown): string | null | undefined {
  if (valor === null || valor === undefined) return valor as null | undefined;
  const texto = String(valor);
  if (!isEncrypted(texto)) return texto;
  try {
    return decrypt(texto);
  } catch {
    return null; // cifrado con otra clave: no se muestra basura
  }
}
