import { useCallback, useEffect } from 'react';
import { sumarTiempoVisible, terminarVisitaDePromocion, visitaEnCurso } from '../utils/visitaDePromocion';

/**
 * En el perfil de alguien al que se llegó tocando su tarjeta promocionada: mide cuánto se queda la persona y si escribe (ver `utils/visitaDePromocion.ts`). Solo cuenta el tiempo con la
 * pestaña a la vista. `activa` es verdadera cuando se llegó desde la tarjeta y no es el perfil propio; `perfilId` es el de la persona cuyo perfil se está viendo (la visita tiene que
 * ser de ese perfil). La visita se informa al salir del perfil o al cerrar la pestaña, una sola vez.
 */
export function useVisitaDePromocion(activa: boolean, perfilId?: string | null) {
  useEffect(() => {
    if (!activa || !perfilId) return;
    const v = visitaEnCurso();
    if (!v || v.perfilId !== perfilId) return;
    // Si la pantalla se monta dos veces seguidas (desarrollo) es la misma visita: se cancela la salida pendiente.
    if (v.salida) {
      clearTimeout(v.salida);
      v.salida = null;
    }
    if (v.visibleDesde === null && document.visibilityState === 'visible') v.visibleDesde = Date.now();
    const alCambiarLaVista = () => {
      if (document.visibilityState === 'hidden') sumarTiempoVisible(v);
      else if (v.visibleDesde === null) v.visibleDesde = Date.now();
    };
    const alCerrarLaPagina = () => void terminarVisitaDePromocion(v, true);
    document.addEventListener('visibilitychange', alCambiarLaVista);
    window.addEventListener('pagehide', alCerrarLaPagina);
    return () => {
      document.removeEventListener('visibilitychange', alCambiarLaVista);
      window.removeEventListener('pagehide', alCerrarLaPagina);
      // Si en un instante se vuelve a montar es la misma visita; si no, la persona se fue del perfil.
      v.salida = setTimeout(() => void terminarVisitaDePromocion(v, false), 150);
    };
  }, [activa, perfilId]);

  /** La persona tocó «Enviar mensaje»: esta visita terminó en una consulta. */
  const anotarContacto = useCallback(() => {
    const v = visitaEnCurso();
    if (v) v.contacto = true;
  }, []);

  return { anotarContacto };
}

export default useVisitaDePromocion;
