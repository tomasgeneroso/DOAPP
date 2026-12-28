import { VERSION_DE_LOS_TERMINOS } from './version.js';

/**
 * Spec 009, T27 (R5): quien tenga guardada otra versión de los Términos que la vigente (o ninguna: las cuentas de antes de esta tarea) los acepta
 * al entrar. Hasta entonces el servidor responde 428 `TERMINOS_NUEVOS` a todo, salvo a lo que hace falta para leerlos, aceptarlos, cerrar sesión o
 * hablar con soporte. El panel del equipo no se frena: quien opera la plataforma no puede quedar afuera por esto (la persona igual ve la pantalla al
 * usar DOAPP como usuario). Los procesos automáticos y los webhooks no pasan por la sesión, así que tampoco se frenan.
 */
export const CODIGO_TERMINOS_NUEVOS = 'TERMINOS_NUEVOS';
export const RUTA_DE_ACEPTACION = '/aceptar-terminos';
/** El aviso que la web dispara al recibir el 428, para mandar a la pantalla de aceptación desde cualquier pedido. */
export const EVENTO_TERMINOS_NUEVOS = 'doapp:terminos-nuevos';

export const debeAceptarTerminos = (version: string | null | undefined): boolean => version !== VERSION_DE_LOS_TERMINOS;

const LIBRES: Array<{ metodo: string; ruta: RegExp }> = [
  { metodo: 'GET', ruta: /^\/api\/auth\/(me|profile)\/?$/ },
  { metodo: 'POST', ruta: /^\/api\/auth\/(logout|aceptar-terminos)\/?$/ },
  // El panel, la clave de panel y el latido de uso (no da ningún poder).
  { metodo: '*', ruta: /^\/api\/(admin|clave-de-panel|actividad)(\/|$)/i },
  // Soporte, igual que con una cuenta suspendida: poder preguntar antes de aceptar.
  { metodo: 'GET', ruta: /^\/api\/tickets(\/[0-9a-f-]{36})?\/?$/i },
  { metodo: 'POST', ruta: /^\/api\/tickets\/?$/ },
  { metodo: 'POST', ruta: /^\/api\/tickets\/[0-9a-f-]{36}\/messages\/?$/i },
];

export function rutaLibreSinTerminos(metodo: string, ruta: string): boolean {
  const m = String(metodo || '').toUpperCase();
  const r = String(ruta || '').split('?')[0];
  return LIBRES.some((l) => (l.metodo === '*' || l.metodo === m) && l.ruta.test(r));
}

/** Pantallas de la web que se pueden ver sin aceptar: la propia aceptación, los textos legales, la ayuda y las de entrar o salir. */
const PANTALLAS_LIBRES = [RUTA_DE_ACEPTACION, '/legal', '/banned', '/login', '/register', '/help', '/contact', '/verify-email', '/admin'];
export const pantallaLibreSinTerminos = (camino: string): boolean =>
  PANTALLAS_LIBRES.some((p) => camino === p || camino.startsWith(`${p}/`));

export const MENSAJE_TERMINOS_NUEVOS = 'Actualizamos los Términos y Condiciones. Para seguir usando DOAPP, leelos y aceptalos.';
