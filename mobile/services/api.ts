import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { avisarTerminosNuevos } from './terminosNuevos';
import { Platform } from 'react-native';
import { ApiResponse, PaginatedResponse } from '../types';
import { anotarRespuestaFallida } from './redDeErrores';

// Configuración de la API
// En desarrollo web, usa el servidor local para evitar CORS
// En producción o mobile, usa la URL de producción
const getApiUrl = () => {
  // En web development, siempre usar localhost (browser corre en la misma máquina)
  if (Platform.OS === 'web' && __DEV__) {
    return 'http://localhost:3001/api';
  }
  // En mobile nativo, usar la IP del servidor (env var o producción)
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL;
  }
  return 'https://doapparg.com/api';
};

const API_URL = getApiUrl();

/**
 * Lo que dice la app cuando NO hay conexión con el servidor. El sistema responde en inglés y en seco («Failed to fetch», «Network request failed») y la persona no sabe
 * qué hacer (reporte del dueño, 2026-11-17: «quiero registrarme y dice failed to fetch»). Cualquier otro error pasa tal cual.
 */
export function mensajeDeRed(error: { message?: string } | null | undefined): string {
  const original = String(error?.message ?? '');
  if (/failed to fetch|network request failed|load failed|networkerror|network error/i.test(original)) {
    const pista = __DEV__ && Platform.OS === 'web' ? ` (En desarrollo la app apunta a ${API_URL}: ¿está encendido el servidor?)` : '';
    return `No pudimos conectar con DOAPP. Revisá tu conexión a internet y probá de nuevo.${pista}`;
  }
  return original;
}

// Keys para almacenamiento seguro
const TOKEN_KEY = 'auth_token';
const USER_KEY = 'auth_user';
/** El pase que se recibe al poner la clave de panel (solo quienes tienen un rol). Vence a las 8 horas. */
const PASE_KEY = 'panel_pass';

// Helper para detectar si SecureStore está disponible
const isSecureStoreAvailable = Platform.OS !== 'web';

/**
 * Obtiene el token de autenticación almacenado
 */
export async function getToken(): Promise<string | null> {
  try {
    if (isSecureStoreAvailable) {
      return await SecureStore.getItemAsync(TOKEN_KEY);
    }
    // Fallback a AsyncStorage para web
    return await AsyncStorage.getItem(TOKEN_KEY);
  } catch (error) {
    console.error('Error getting token:', error);
    return null;
  }
}

/**
 * Guarda el token de autenticación
 */
export async function setToken(token: string): Promise<void> {
  try {
    if (isSecureStoreAvailable) {
      await SecureStore.setItemAsync(TOKEN_KEY, token);
    } else {
      // Fallback a AsyncStorage para web
      await AsyncStorage.setItem(TOKEN_KEY, token);
    }
  } catch (error) {
    console.error('Error saving token:', error);
  }
}

/**
 * Elimina el token de autenticación
 */
export async function removeToken(): Promise<void> {
  try {
    if (isSecureStoreAvailable) {
      await SecureStore.deleteItemAsync(TOKEN_KEY);
    } else {
      await AsyncStorage.removeItem(TOKEN_KEY);
    }
  } catch (error) {
    console.error('Error removing token:', error);
  }
}

export async function getPaseDePanel(): Promise<string | null> {
  try {
    return isSecureStoreAvailable ? await SecureStore.getItemAsync(PASE_KEY) : await AsyncStorage.getItem(PASE_KEY);
  } catch {
    return null;
  }
}

export async function setPaseDePanel(pase: string | null): Promise<void> {
  try {
    if (isSecureStoreAvailable) {
      if (pase) await SecureStore.setItemAsync(PASE_KEY, pase);
      else await SecureStore.deleteItemAsync(PASE_KEY);
    } else if (pase) await AsyncStorage.setItem(PASE_KEY, pase);
    else await AsyncStorage.removeItem(PASE_KEY);
  } catch (error) {
    console.error('Error saving panel pass:', error);
  }
}

/**
 * Guarda los datos del usuario
 */
export async function setUser(user: any): Promise<void> {
  try {
    const userData = JSON.stringify(user);
    if (isSecureStoreAvailable) {
      await SecureStore.setItemAsync(USER_KEY, userData);
    } else {
      await AsyncStorage.setItem(USER_KEY, userData);
    }
  } catch (error) {
    console.error('Error saving user:', error);
  }
}

/**
 * Obtiene los datos del usuario almacenados
 */
export async function getUser(): Promise<any | null> {
  try {
    let userData: string | null;
    if (isSecureStoreAvailable) {
      userData = await SecureStore.getItemAsync(USER_KEY);
    } else {
      userData = await AsyncStorage.getItem(USER_KEY);
    }
    return userData ? JSON.parse(userData) : null;
  } catch (error) {
    console.error('Error getting user:', error);
    return null;
  }
}

/**
 * Elimina los datos del usuario
 */
export async function removeUser(): Promise<void> {
  try {
    if (isSecureStoreAvailable) {
      await SecureStore.deleteItemAsync(USER_KEY);
    } else {
      await AsyncStorage.removeItem(USER_KEY);
    }
  } catch (error) {
    console.error('Error removing user:', error);
  }
}

/**
 * Limpia todos los datos de autenticación
 */
export async function clearAuth(): Promise<void> {
  await Promise.all([removeToken(), removeUser(), setPaseDePanel(null)]);
}

/**
 * Headers por defecto para las peticiones
 */
async function getHeaders(includeAuth: boolean = true): Promise<HeadersInit> {
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'Accept-Encoding': 'identity',
  };

  if (includeAuth) {
    const token = await getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
      const pase = await getPaseDePanel();
      if (pase) headers['X-Clave-De-Panel'] = pase;
    }
  }

  return headers;
}

/**
 * Función base para hacer peticiones a la API
 */
async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  includeAuth: boolean = true
): Promise<ApiResponse<T>> {
  try {
    const headers = await getHeaders(includeAuth);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    let response: Response;
    try {
      response = await fetch(`${API_URL}${endpoint}`, {
        ...options,
        headers: {
          ...headers,
          ...(options.headers || {}),
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    const text = await response.text();
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      console.error('API: non-JSON response:', text.substring(0, 200));
      anotarRespuestaFallida({ metodo: String(options.method || 'GET'), url: `/api${endpoint}`, status: response.status >= 400 ? response.status : 500 });
      return {
        success: false,
        message: 'Error del servidor',
        error: 'PARSE_ERROR',
        status: response.status,
      };
    }

    if (!response.ok) {
      // Spec 009, T28b: faltan aceptar los Términos nuevos (428 TERMINOS_NUEVOS). La pantalla de aceptación se abre desde _layout.
      if (response.status === 428) avisarTerminosNuevos();
      anotarRespuestaFallida({ metodo: String(options.method || 'GET'), url: `/api${endpoint}`, status: response.status, cuerpo: data });
      return {
        // El cuerpo se conserva entero. Antes se descartaba todo menos el
        // mensaje, y hay respuestas de error que traen datos que el llamador
        // necesita para reaccionar -- un 402 que dice cuánto falta pagar, por
        // ejemplo. Perderlos convertía una acción posible en un error seco.
        ...data,
        success: false,
        status: response.status,
        message: data.message || 'Error en la petición',
        error: data.error,
      };
    }

    return data;
  } catch (error: any) {
    console.error('API Error:', error);
    anotarRespuestaFallida({ metodo: String(options.method || 'GET'), url: `/api${endpoint}` });
    const isTimeout = error.name === 'AbortError';
    return {
      success: false,
      message: isTimeout ? 'Tiempo de espera agotado. Verifica tu conexión.' : (mensajeDeRed(error) || 'Error de conexión'),
      error: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
    };
  }
}

/**
 * GET request
 */
export async function get<T>(endpoint: string, includeAuth: boolean = true): Promise<ApiResponse<T>> {
  return request<T>(endpoint, { method: 'GET' }, includeAuth);
}

/**
 * POST request
 */
export async function post<T>(
  endpoint: string,
  body: any,
  includeAuth: boolean = true
): Promise<ApiResponse<T>> {
  return request<T>(
    endpoint,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    includeAuth
  );
}

/**
 * PUT request
 */
export async function put<T>(
  endpoint: string,
  body: any,
  includeAuth: boolean = true
): Promise<ApiResponse<T>> {
  return request<T>(
    endpoint,
    {
      method: 'PUT',
      body: JSON.stringify(body),
    },
    includeAuth
  );
}

/**
 * PATCH request
 */
export async function patch<T>(
  endpoint: string,
  body: any,
  includeAuth: boolean = true
): Promise<ApiResponse<T>> {
  return request<T>(
    endpoint,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
    includeAuth
  );
}

/**
 * DELETE request
 */
export async function del<T>(endpoint: string, includeAuth: boolean = true): Promise<ApiResponse<T>> {
  return request<T>(endpoint, { method: 'DELETE' }, includeAuth);
}

/**
 * Upload file with multipart form data
 */
export async function upload<T>(
  endpoint: string,
  formData: FormData,
  includeAuth: boolean = true
): Promise<ApiResponse<T>> {
  try {
    const token = await getToken();
    const headers: HeadersInit = {
      'Accept': 'application/json',
      'Accept-Encoding': 'identity',
    };

    if (includeAuth && token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(`${API_URL}${endpoint}`, {
      method: 'POST',
      headers,
      body: formData,
    });

    const text = await response.text();
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      console.error('Upload: non-JSON response:', text.substring(0, 200));
      return {
        success: false,
        message: 'Error del servidor (respuesta no válida)',
        error: 'PARSE_ERROR',
      };
    }

    if (!response.ok) {
      // Spec 009, T28b: faltan aceptar los Términos nuevos (428 TERMINOS_NUEVOS). La pantalla de aceptación se abre desde _layout.
      if (response.status === 428) avisarTerminosNuevos();
      anotarRespuestaFallida({ metodo: 'POST', url: `/api${endpoint}`, status: response.status, cuerpo: data });
      return {
        success: false,
        message: data.message || 'Error al subir archivo',
        error: data.error,
      };
    }

    return data;
  } catch (error: any) {
    console.error('Upload Error:', error);
    anotarRespuestaFallida({ metodo: 'POST', url: `/api${endpoint}` });
    return {
      success: false,
      message: mensajeDeRed(error) || 'Error de conexión',
      error: 'NETWORK_ERROR',
    };
  }
}

// Base URL for uploads (without /api suffix)
const UPLOADS_BASE_URL = API_URL.replace(/\/api$/, '');

/**
 * Get full image URL from relative path
 * Handles /uploads/... paths by prefixing with backend URL
 */
export function getImageUrl(path: string | undefined | null): string | undefined {
  if (!path) return undefined;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  if (path.startsWith('/uploads')) return `${UPLOADS_BASE_URL}${path}`;
  if (!path.startsWith('/')) return `${UPLOADS_BASE_URL}/uploads/${path}`;
  return path;
}

// Export API URL for use in other services
export { API_URL };
