import { useCallback, useEffect, useRef, useState } from 'react';
import { MENSAJE_SIN_SUGERENCIAS, type RespuestaDePagina } from '../../shared/sugerencias/sugerencias';

/**
 * Un carrusel que pide más tarjetas al llegar al final (sugerencias de personas y de trabajos, pedido del dueño 2026-12-10). Espejo del hook de la web
 * (`client/hooks/useCarruselInfinito.ts`): pide la página que sigue una sola vez, no mezcla lo que contestó un pedido viejo con el actual, no repite tarjetas y deja «Reintentar»
 * si algo falla. En la app, `cargarMas` se conecta al `onEndReached` de la lista horizontal.
 *
 * `clave` identifica lo que se está mirando (un trabajo, una ubicación): cuando cambia, se vuelve a la primera página y se descarta lo anterior.
 */
export function useCarruselInfinito<T extends { id: string }, E>(clave: string, pedirPagina: (pagina: number) => Promise<RespuestaDePagina<T, E>>) {
  const [items, setItems] = useState<T[]>([]);
  const [hayMas, setHayMas] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [extra, setExtra] = useState<E | null>(null);

  const pedirActual = useRef(pedirPagina);
  pedirActual.current = pedirPagina;
  const paginaPedida = useRef(0);
  const pidiendo = useRef(false);
  const generacion = useRef(0);

  const pedir = useCallback(async (pagina: number) => {
    if (pidiendo.current) return;
    pidiendo.current = true;
    const mia = generacion.current;
    setCargando(true);
    setError(null);
    try {
      const r = await pedirActual.current(pagina);
      if (mia !== generacion.current) return;
      if (!r.ok) {
        setError(r.mensaje);
        return;
      }
      paginaPedida.current = pagina;
      setHayMas(r.hayMas);
      setExtra(r.extra);
      setItems((antes) => {
        const vistos = new Set(antes.map((x) => x.id));
        return [...antes, ...r.items.filter((x) => !vistos.has(x.id))];
      });
    } catch {
      if (mia === generacion.current) setError(MENSAJE_SIN_SUGERENCIAS);
    } finally {
      // Una respuesta vieja no destraba el pedido de la clave actual.
      if (mia === generacion.current) {
        setCargando(false);
        pidiendo.current = false;
      }
    }
  }, []);

  useEffect(() => {
    generacion.current += 1;
    paginaPedida.current = 0;
    pidiendo.current = false;
    setItems([]);
    setHayMas(false);
    setExtra(null);
    void pedir(1);
    return () => {
      generacion.current += 1;
    };
  }, [clave, pedir]);

  /** Se llama al llegar al final de la lista: pide la página que sigue (si hay, si no se está pidiendo y si no falló la anterior). */
  const cargarMas = useCallback(() => {
    if (paginaPedida.current === 0 || !hayMas || cargando || error) return;
    void pedir(paginaPedida.current + 1);
  }, [hayMas, cargando, error, pedir]);

  const reintentar = useCallback(() => void pedir(paginaPedida.current + 1), [pedir]);

  return { items, hayMas, cargando, error, extra, cargarMas, reintentar };
}
