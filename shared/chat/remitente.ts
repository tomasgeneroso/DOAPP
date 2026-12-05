/**
 * Cómo se muestra quién escribió un mensaje del chat (pedido del dueño, 2026-12-05: «cuando un admin me manda un mensaje, poner la etiqueta de admin en el chat»).
 *
 * La etiqueta existía solo en una de las tres pantallas de chat (la de un chat suelto, `ChatScreen`): «Mensajes» —donde la persona recibía el aviso del equipo— y la app
 * mostraban el nombre pelado, igual que a cualquier usuario. Ahora las tres leen esta función. Nunca se muestra el rol exacto del equipo (solo si es soporte o administración).
 */
export interface RemitenteDeUnMensaje {
  id?: string | null;
  name?: string | null;
  adminRole?: string | null;
}

export const ETIQUETA_DE_SOPORTE = 'Soporte DOAPP';
export const ETIQUETA_DE_ADMIN = 'Admin DOAPP';

export interface PresentacionDelRemitente {
  /** Es una persona del equipo de DOAPP. */
  esEquipo: boolean;
  /** El nombre que va arriba del mensaje (solo el nombre de pila para el equipo: no se publican apellidos). */
  nombre: string;
  /** La insignia («Soporte DOAPP» / «Admin DOAPP»), o `null` si es una persona común. */
  etiqueta: string | null;
}

export function presentacionDelRemitente(sender: RemitenteDeUnMensaje | null | undefined): PresentacionDelRemitente {
  const nombreCompleto = String(sender?.name || '').trim();
  const rol = String(sender?.adminRole || '').trim();
  if (!rol) return { esEquipo: false, nombre: nombreCompleto, etiqueta: null };
  return {
    esEquipo: true,
    nombre: nombreCompleto.split(/\s+/)[0] || 'DOAPP',
    etiqueta: rol === 'support' ? ETIQUETA_DE_SOPORTE : ETIQUETA_DE_ADMIN,
  };
}
