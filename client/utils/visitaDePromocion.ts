/**
 * Medir qué pasa después de tocar la tarjeta de un perfil promocionado (pedido del dueño, 2026-12-02): cuánto se quedó la persona en el perfil, si se fue enseguida y si escribió.
 * Son contadores por día de promoción, SIN personas ni direcciones de internet (Política de Privacidad, punto 1.5). El servidor entrega, junto con el clic, un token de UNA visita;
 * con él se informa cómo terminó. Mirar o tocar la propia tarjeta no mide nada (el servidor no entrega token).
 *
 * El estado vive acá (no en la pantalla) para que sobreviva a que la pantalla se monte dos veces seguidas (desarrollo) y a que el perfil se cargue un rato después del clic.
 */
interface Visita {
  perfilId: string;
  token: string | null;
  tokenPromesa: Promise<string | null>;
  visibleDesde: number | null;
  acumuladoMs: number;
  contacto: boolean;
  enviada: boolean;
  salida: ReturnType<typeof setTimeout> | null;
}

let actual: Visita | null = null;

const sumarTiempoVisible = (v: Visita) => {
  if (v.visibleDesde !== null) {
    v.acumuladoMs += Date.now() - v.visibleDesde;
    v.visibleDesde = null;
  }
};

/** Se toca la tarjeta: se cuenta el clic y empieza la visita. No frena la navegación y, si falla, nadie se entera (es una medición, no una acción). */
export function iniciarVisitaDePromocion(perfilId: string): void {
  const tokenPromesa = fetch('/api/profile-promotion/clic', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ perfilId }),
    keepalive: true,
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => (typeof d?.visita === 'string' ? (d.visita as string) : null))
    .catch(() => null);
  // El tiempo cuenta desde el clic (con la pestaña a la vista): incluye lo que tarda en cargar el perfil, que también lo espera la persona.
  const visibleDesde = typeof document !== 'undefined' && document.visibilityState === 'visible' ? Date.now() : null;
  const v: Visita = { perfilId, token: null, tokenPromesa, visibleDesde, acumuladoMs: 0, contacto: false, enviada: false, salida: null };
  void tokenPromesa.then((t) => {
    v.token = t;
  });
  actual = v;
}

/** La visita que empezó el último clic y todavía no se informó. */
export const visitaEnCurso = (): Visita | null => (actual && !actual.enviada ? actual : null);

/** La persona terminó de mirar el perfil: se informa cuánto se quedó y si escribió. Una visita se informa una sola vez. */
export async function terminarVisitaDePromocion(v: Visita, alCerrarLaPagina: boolean): Promise<void> {
  if (v.enviada) return;
  v.enviada = true;
  if (actual === v) actual = null;
  sumarTiempoVisible(v);
  // Al cerrar la pestaña no hay tiempo de esperar: se manda lo que haya. Si no, se espera el token (casi siempre ya llegó).
  const token = v.token ?? (alCerrarLaPagina ? null : await v.tokenPromesa);
  if (!token) return;
  const cuerpo = JSON.stringify({ visita: token, segundos: Math.round(v.acumuladoMs / 1000), contacto: v.contacto });
  try {
    if (alCerrarLaPagina && typeof navigator !== 'undefined' && navigator.sendBeacon) {
      navigator.sendBeacon('/api/profile-promotion/visita', new Blob([cuerpo], { type: 'application/json' }));
      return;
    }
    await fetch('/api/profile-promotion/visita', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: cuerpo, keepalive: true });
  } catch {
    /* es una medición: si no se pudo, no se cuenta */
  }
}

export { sumarTiempoVisible };
export type { Visita };
