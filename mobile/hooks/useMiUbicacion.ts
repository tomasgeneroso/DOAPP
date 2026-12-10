import { useCallback, useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import { redondearAKilometro, type EstadoDeUbicacion, type PuntoAproximado } from '../../shared/busqueda/enLaPantalla';

/**
 * La ubicación aproximada de quien busca, para ordenar los resultados por cercanía («Cerca de mí» en perfiles y «Más cercanos» en trabajos). Decisión del dueño, 2026-12-10.
 * Espejo del hook de la web (`client/hooks/useMiUbicacion.ts`): se pide SOLO al tocar (el teléfono pregunta si se permite), va redondeada a ~1 km (dos decimales) y NO se guarda en
 * ningún lado: ni en el teléfono ni en el servidor (solo viaja en el pedido de esa búsqueda). Política de privacidad 1.8.
 *
 * Solo ubicación en primer plano y de baja precisión: no se pide la de segundo plano, ni se enciende el GPS si el teléfono ya tiene una posición reciente.
 */
export type { EstadoDeUbicacion, PuntoAproximado };

/** Cuánto se espera la posición antes de rendirse (sin señal el teléfono podría no contestar nunca). */
export const ESPERA_MAXIMA_DE_LA_UBICACION_MS = 10_000;
/** Una posición de hace menos de 10 minutos alcanza para ordenar por ~1 km (igual que en la web). */
const EDAD_MAXIMA_DE_LA_POSICION_MS = 600_000;

function conLimite<T>(promesa: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolver, rechazar) => {
    const reloj = setTimeout(() => rechazar(new Error('SIN_UBICACION_A_TIEMPO')), ms);
    promesa.then(
      (valor) => { clearTimeout(reloj); resolver(valor); },
      (error) => { clearTimeout(reloj); rechazar(error); },
    );
  });
}

export function useMiUbicacion() {
  const [punto, setPunto] = useState<PuntoAproximado | null>(null);
  const [estado, setEstado] = useState<EstadoDeUbicacion>('sin-pedir');
  // Si la persona quita la ubicación (o cambia de pestaña) mientras el teléfono todavía contesta, esa respuesta ya no vale.
  const pedido = useRef(0);

  useEffect(() => () => { pedido.current++; }, []);

  const pedir = useCallback(async () => {
    const mio = ++pedido.current;
    setEstado('buscando');
    try {
      const permiso = await Location.requestForegroundPermissionsAsync();
      if (mio !== pedido.current) return;
      if (permiso.status !== 'granted') {
        setPunto(null);
        setEstado('negada');
        return;
      }
      const posicion = await conLimite(
        (async () =>
          (await Location.getLastKnownPositionAsync({ maxAge: EDAD_MAXIMA_DE_LA_POSICION_MS })) ??
          (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low })))(),
        ESPERA_MAXIMA_DE_LA_UBICACION_MS,
      );
      if (mio !== pedido.current) return;
      setPunto({ lat: redondearAKilometro(posicion.coords.latitude), lng: redondearAKilometro(posicion.coords.longitude) });
      setEstado('lista');
    } catch {
      // Servicio de ubicación apagado, sin señal o el módulo no está en esta versión de la app: no se inventa un lugar.
      if (mio !== pedido.current) return;
      setPunto(null);
      setEstado('no-disponible');
    }
  }, []);

  const quitar = useCallback(() => {
    pedido.current++;
    setPunto(null);
    setEstado('sin-pedir');
  }, []);

  return { punto, estado, pedir, quitar };
}
