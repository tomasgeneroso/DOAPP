import { useCallback, useRef, useState } from 'react';

/**
 * La ubicación aproximada de quien busca, para ordenar los resultados por cercanía (informe de staging, 2026-12-10). Se pide solo al tocar «Cerca de mí» y el navegador
 * pregunta si se permite. Va redondeada a ~1 km (dos decimales) y NO se guarda en ningún lado: ni en el navegador ni en el servidor (solo viaja en el pedido de esa búsqueda).
 */
export type EstadoDeUbicacion = 'sin-pedir' | 'buscando' | 'lista' | 'negada' | 'no-disponible';

export interface PuntoAproximado {
  lat: number;
  lng: number;
}

const aKilometro = (grados: number): number => Math.round(grados * 100) / 100;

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
        setPunto({ lat: aKilometro(p.coords.latitude), lng: aKilometro(p.coords.longitude) });
        setEstado('lista');
      },
      () => {
        if (mio !== pedido.current) return;
        setPunto(null);
        setEstado('negada');
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 600_000 },
    );
  }, []);

  const quitar = useCallback(() => {
    pedido.current++;
    setPunto(null);
    setEstado('sin-pedir');
  }, []);

  return { punto, estado, pedir, quitar };
}
