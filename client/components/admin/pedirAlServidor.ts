/** Un pedido a la API desde el panel. Si algo sale mal lanza un error con el mensaje del servidor, para mostrarlo (ninguna acción falla en silencio). */
export async function pedirAlServidor<T = any>(url: string, opciones: { metodo?: 'GET' | 'POST' | 'PUT' | 'DELETE'; cuerpo?: unknown; token?: string | null } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: opciones.metodo || 'GET',
      credentials: 'include',
      headers: {
        ...(opciones.cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(opciones.token ? { Authorization: `Bearer ${opciones.token}` } : {}),
      },
      body: opciones.cuerpo !== undefined ? JSON.stringify(opciones.cuerpo) : undefined,
    });
  } catch {
    throw new Error('Sin conexión. Revisá tu internet y probá de nuevo.');
  }
  const datos: any = await res.json().catch(() => ({}));
  if (!res.ok || datos?.success === false) throw new Error(datos?.message || 'No se pudo completar. Probá de nuevo.');
  return datos as T;
}
