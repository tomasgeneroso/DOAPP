import crypto from 'crypto';

// Configuración de encriptación
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;

// Prefijo para identificar datos encriptados
const ENCRYPTED_PREFIX = 'ENC:';

/**
 * Obtiene la clave de encriptación desde las variables de entorno
 * Si no existe, genera una clave segura (solo para desarrollo)
 */
/**
 * La clave derivada se calcula una vez por valor de ENCRYPTION_KEY: `scryptSync` tarda ~30 ms y se llamaba en CADA cifrado y descifrado. Con el DNI
 * cifrado (spec 001, H2) un listado de 50 personas pagaba más de un segundo solo en esto.
 */
const clavesDerivadas = new Map<string, Buffer>();

function getEncryptionKey(): Buffer {
  const origen = process.env.ENCRYPTION_KEY || '';
  const guardada = clavesDerivadas.get(origen);
  if (guardada) return guardada;
  const derivada = derivarClave();
  clavesDerivadas.set(origen, derivada);
  return derivada;
}

function derivarClave(): Buffer {
  const key = process.env.ENCRYPTION_KEY;

  if (!key) {
    console.warn('⚠️  ENCRYPTION_KEY not found in environment variables. Using fallback key (NOT SECURE FOR PRODUCTION)');
    // En producción, esto debería lanzar un error
    return crypto.scryptSync('DOAPP_FALLBACK_KEY_CHANGE_IN_PRODUCTION', 'salt', 32);
  }

  // Deriva una clave de 32 bytes desde la clave de entorno
  return crypto.scryptSync(key, 'doapp-salt', 32);
}

/**
 * Verifica si un string ya está encriptado
 * @param text - El texto a verificar
 * @returns true si ya está encriptado
 */
export function isEncrypted(text: string): boolean {
  if (!text) return false;

  // Verificar si tiene el prefijo de encriptación
  if (text.startsWith(ENCRYPTED_PREFIX)) return true;

  // También verificar el formato antiguo (iv:authTag:data)
  const parts = text.split(':');
  if (parts.length === 3) {
    const [iv, authTag, data] = parts;
    // Verificar que iv y authTag tengan la longitud correcta en hex
    if (iv.length === IV_LENGTH * 2 && authTag.length === AUTH_TAG_LENGTH * 2) {
      return true;
    }
  }

  return false;
}

/**
 * Encripta un string usando AES-256-GCM
 * @param text - El texto a encriptar (ej: CBU bancario)
 * @returns El texto encriptado en formato: iv:authTag:encryptedData (en hex)
 */
export function encrypt(text: string): string {
  if (!text) {
    throw new Error('Cannot encrypt empty text');
  }

  try {
    const key = getEncryptionKey();
    const iv = crypto.randomBytes(IV_LENGTH);

    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');

    const authTag = cipher.getAuthTag();

    // Formato: iv:authTag:encryptedData (todo en hex)
    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
  } catch (error) {
    console.error('Encryption error:', error);
    throw new Error('Failed to encrypt data');
  }
}

/**
 * Desencripta un string encriptado con AES-256-GCM
 * @param encryptedText - El texto encriptado en formato: iv:authTag:encryptedData
 * @returns El texto desencriptado original
 */
export function decrypt(encryptedText: string): string {
  if (!encryptedText) {
    throw new Error('Cannot decrypt empty text');
  }

  try {
    const key = getEncryptionKey();
    const parts = encryptedText.split(':');

    if (parts.length !== 3) {
      throw new Error('Invalid encrypted text format');
    }

    const iv = Buffer.from(parts[0], 'hex');
    const authTag = Buffer.from(parts[1], 'hex');
    const encrypted = parts[2];

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
  } catch (error) {
    console.error('Decryption error:', error);
    throw new Error('Failed to decrypt data');
  }
}

/**
 * Encripta un archivo (o cualquier binario) con AES-256-GCM.
 * Formato: iv (16 bytes) | authTag (16 bytes) | datos encriptados.
 */
export function encryptBuffer(data: Buffer): Buffer {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
}

/** Desencripta lo que produjo encryptBuffer. Lanza si la clave no es la misma o el archivo fue alterado. */
export function decryptBuffer(blob: Buffer): Buffer {
  if (!Buffer.isBuffer(blob) || blob.length < IV_LENGTH + AUTH_TAG_LENGTH + 1) {
    throw new Error("Invalid encrypted file");
  }
  const key = getEncryptionKey();
  const iv = blob.subarray(0, IV_LENGTH);
  const authTag = blob.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const data = blob.subarray(IV_LENGTH + AUTH_TAG_LENGTH);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

/**
 * Hashea un string usando SHA-256 (para comparaciones sin revelar el original)
 * Útil para verificar CBU sin necesidad de desencriptar
 * @param text - El texto a hashear
 * @returns El hash en formato hexadecimal
 */
export function hash(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

/**
 * Firma (HMAC-SHA256) un texto con la clave del servidor: sirve para COMPARAR sin guardar el texto. Se usa para la clave de persona («PEREZ|MARIA|1990-05-15»):
 * en la base queda esta huella y no el nombre ni la fecha de nacimiento. Con un hash simple, quien se llevara la base podría probar nombres y fechas hasta dar con
 * el mismo valor; con la clave del servidor no. Sin `ENCRYPTION_KEY` usa la de reserva (solo para desarrollo, igual que el resto de este archivo).
 */
export function huellaDePersona(texto: string): string {
  return crypto.createHmac('sha256', getEncryptionKey()).update(texto).digest('hex');
}

/**
 * Encripta CBU bancario específicamente
 * Valida el formato antes de encriptar
 * @param cbu - El CBU a encriptar (22 dígitos)
 * @returns El CBU encriptado
 */
export function encryptCBU(cbu: string): string {
  // Validar formato de CBU (22 dígitos)
  const cbuRegex = /^\d{22}$/;

  if (!cbuRegex.test(cbu)) {
    throw new Error('Invalid CBU format. Must be 22 digits.');
  }

  return encrypt(cbu);
}

/**
 * Desencripta CBU bancario y valida el formato
 * @param encryptedCBU - El CBU encriptado
 * @returns El CBU desencriptado (22 dígitos)
 */
export function decryptCBU(encryptedCBU: string): string {
  const cbu = decrypt(encryptedCBU);

  // Validar que el resultado sea un CBU válido
  const cbuRegex = /^\d{22}$/;

  if (!cbuRegex.test(cbu)) {
    throw new Error('Decrypted CBU is not in valid format');
  }

  return cbu;
}

/**
 * El CBU/CVU «a la vista» para quien lo necesita para transferir (el equipo en el panel de pagos): en la base está cifrado
 * (`ENC:…`) y mandarlo así lo dejaba ilegible en pantalla («sale codificado», 2026-12-05). Si ya viene en claro (22 dígitos) se
 * devuelve igual; si no se puede descifrar, `null` (nunca el texto cifrado). Una sola función para todas las rutas del panel.
 */
export function cbuEnClaro(valor: unknown): string | null {
  if (typeof valor !== 'string' || !valor.trim()) return null;
  const texto = valor.trim();
  if (/^\d{22}$/.test(texto)) return texto;
  try {
    return decryptCBU(texto);
  } catch {
    return null;
  }
}

/**
 * Máscara para mostrar CBU de forma segura (muestra solo los últimos 4 dígitos)
 * @param cbu - El CBU a enmascarar
 * @returns CBU enmascarado (ej: ******************1234)
 */
export function maskCBU(cbu: string): string {
  if (cbu.length !== 22) {
    return '**********************';
  }

  return '*'.repeat(18) + cbu.slice(-4);
}

/**
 * Encripta un número de teléfono
 * @param phone - El teléfono a encriptar
 * @returns El teléfono encriptado
 */
export function encryptPhone(phone: string): string {
  if (!phone) return phone;

  // Si ya está encriptado, no volver a encriptar
  if (isEncrypted(phone)) {
    return phone;
  }

  // Limpiar el teléfono (solo números y +)
  const cleanPhone = phone.replace(/[^0-9+]/g, '');

  if (!cleanPhone) {
    throw new Error('Invalid phone number');
  }

  return encrypt(cleanPhone);
}

/**
 * Desencripta un número de teléfono
 * @param encryptedPhone - El teléfono encriptado
 * @returns El teléfono desencriptado
 */
export function decryptPhone(encryptedPhone: string): string {
  if (!encryptedPhone) return encryptedPhone;

  // Si no está encriptado, devolver tal cual
  if (!isEncrypted(encryptedPhone)) {
    return encryptedPhone;
  }

  return decrypt(encryptedPhone);
}

/**
 * Máscara para mostrar teléfono de forma segura
 * @param phone - El teléfono a enmascarar
 * @returns Teléfono enmascarado (ej: ******1234)
 */
export function maskPhone(phone: string): string {
  if (!phone || phone.length < 4) {
    return '**********';
  }

  return '*'.repeat(Math.max(phone.length - 4, 0)) + phone.slice(-4);
}

/**
 * Encripta un ID de Binance
 * @param binanceId - El Binance ID a encriptar
 * @returns El Binance ID encriptado
 */
export function encryptBinanceId(binanceId: string): string {
  if (!binanceId) return binanceId;

  // Si ya está encriptado, no volver a encriptar
  if (isEncrypted(binanceId)) {
    return binanceId;
  }

  return encrypt(binanceId);
}

/**
 * Desencripta un ID de Binance
 * @param encryptedBinanceId - El Binance ID encriptado
 * @returns El Binance ID desencriptado
 */
export function decryptBinanceId(encryptedBinanceId: string): string {
  if (!encryptedBinanceId) return encryptedBinanceId;

  // Si no está encriptado, devolver tal cual
  if (!isEncrypted(encryptedBinanceId)) {
    return encryptedBinanceId;
  }

  return decrypt(encryptedBinanceId);
}

/**
 * Máscara para mostrar Binance ID de forma segura
 * @param binanceId - El Binance ID a enmascarar
 * @returns Binance ID enmascarado (ej: ****1234)
 */
export function maskBinanceId(binanceId: string): string {
  if (!binanceId || binanceId.length < 4) {
    return '********';
  }

  return '*'.repeat(Math.max(binanceId.length - 4, 0)) + binanceId.slice(-4);
}

/**
 * Encripta datos sensibles genéricos
 * @param data - El dato a encriptar
 * @returns El dato encriptado
 */
export function encryptSensitive(data: string): string {
  if (!data) return data;

  // Si ya está encriptado, no volver a encriptar
  if (isEncrypted(data)) {
    return data;
  }

  return encrypt(data);
}

/**
 * Desencripta datos sensibles genéricos
 * @param encryptedData - El dato encriptado
 * @returns El dato desencriptado
 */
export function decryptSensitive(encryptedData: string): string {
  if (!encryptedData) return encryptedData;

  // Si no está encriptado, devolver tal cual
  if (!isEncrypted(encryptedData)) {
    return encryptedData;
  }

  return decrypt(encryptedData);
}

/**
 * Encripta campos sensibles de un objeto
 * @param obj - El objeto con datos
 * @param fields - Los campos a encriptar
 * @returns El objeto con campos encriptados
 */
export function encryptFields<T extends Record<string, any>>(obj: T, fields: string[]): T {
  const result = { ...obj };

  for (const field of fields) {
    if (result[field] && typeof result[field] === 'string' && !isEncrypted(result[field])) {
      (result as any)[field] = encrypt(result[field]);
    }
  }

  return result;
}

/**
 * Desencripta campos sensibles de un objeto
 * @param obj - El objeto con datos encriptados
 * @param fields - Los campos a desencriptar
 * @returns El objeto con campos desencriptados
 */
export function decryptFields<T extends Record<string, any>>(obj: T, fields: string[]): T {
  const result = { ...obj };

  for (const field of fields) {
    if (result[field] && typeof result[field] === 'string' && isEncrypted(result[field])) {
      try {
        (result as any)[field] = decrypt(result[field]);
      } catch (error) {
        console.error(`Error decrypting field ${field}:`, error);
      }
    }
  }

  return result;
}

/**
 * Campos sensibles por modelo
 */
export const SENSITIVE_FIELDS = {
  User: ['phone', 'legalInfo.idNumber'],
  PaymentProof: ['binanceTransactionId', 'binanceNickname'],
  WithdrawalRequest: ['cbu', 'bankAlias'],
  BankingInfo: ['cbu', 'accountNumber'],
};

/**
 * Fields that must never be included in public API responses
 */
export const PUBLIC_STRIP_FIELDS = [
  'password', 'twoFactorSecret', 'twoFactorBackupCodes',
  'verificationToken', 'verificationTokenExpiry',
  'bankingInfo', 'legalInfo',
  'fcmTokens', 'bannedBy',
  // Datos de contacto e identidad. No estaban en la lista, asi que el
  // middleware de "minimizacion" dejaba pasar email y telefono a cualquiera
  // que pidiera un perfil publico, mientras el registro promete lo contrario.
  'email', 'phone', 'dni', 'address',
];
