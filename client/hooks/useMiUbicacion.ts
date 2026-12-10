import { useCallback, useRef, useState } from 'react';
import { redondearAKilometro, type EstadoDeUbicacion, type PuntoAproximado } from '../../shared/busqueda/enLaPantalla';

/**
 * La ubicación aproximada de quien busca, para ordenar los resultados por cercanía (informe de staging, 2026-12-10). Se pide solo al tocar «Cerca de mí» y el navegador
 * pregunta si se permite. Va redondeada a ~1 km (dos decimales) y NO se guarda en ningún lado: ni en el navegador ni en el servidor (solo viaja en el pedido de esa búsqueda).
 * Los estados y el redondeo son los mismos de la app (`shared/busqueda/enLaPantalla.ts`).
 */
export type { EstadoDeUbicacion, PuntoAproximado };

/** Cuánto se espera la respuesta a la pregunta del navegador antes de dar la ubicación por no concedida. */
const ESPERA_MAXIMA_DE_LA_PREGUNTA_MS = 20_000;

export function useMiUbicacion() {
  const [punto, setPunto] = useState<PuntoAproximado | null>(null);
  const [estado, setEstado] = useState<EstadoDeUbicacion>('sin-pedir');
  // Si la persona quita la ubicación mientras el navegador todavía contesta, esa respuesta ya no vale.
  const pedido = useRef(0);

  const pedir = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setEstado('no-disponible');
      return;
    }
    const mio = ++pedido.current;
    setEstado('buscando');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (mio !== pedido.current) return;
        setPunto({ lat: redondearAKilometro(p.coords.latitude), lng: redondearAKilometro(p.coords.longitude) });
        setEstado('lista');
      },
      () => {
        if (mio !== pedido.current) return;
        setPunto(null);
        setEstado('negada');
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 600_000 },
    );
    // El plazo de arriba empieza a correr recién cuando la persona contesta la pregunta del navegador. Si nunca la contesta (o la cierra sin elegir, que en algunos
    // navegadores no avisa nada), el botón quedaba en «Buscando tu ubicación…» y apagado para siempre. Pasado un rato se lo da por no concedido (y se puede probar de nuevo);
    // si la respuesta llega después, igual se usa.
    window.setTimeout(() => {
      if (mio !== pedido.current) return;
      setEstado((actual) => (actual === 'buscando' ? 'negada' : actual));
    }, ESPERA_MAXIMA_DE_LA_PREGUNTA_MS);
  }, []);

  const quitar = useCallback(() => {
    pedido.current++;
    setPunto(null);
    setEstado('sin-pedir');
  }, []);

  return { punto, estado, pedir, quitar };
}
