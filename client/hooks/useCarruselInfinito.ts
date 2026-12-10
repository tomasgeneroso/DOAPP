import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { RespuestaDePagina } from '../../shared/sugerencias/sugerencias';

export type { RespuestaDePagina };

/**
 * Un carrusel que pide más tarjetas al llegar al final (sugerencias de personas y de trabajos, pedido del dueño 2026-12-10). Las dos pantallas comparten esto para que lo difícil
 * esté en un solo lugar: pedir la página que sigue una sola vez, no mezclar lo que contestó un pedido viejo con el actual, no repetir tarjetas y dejar «Reintentar» si algo falla.
 *
 * `clave` identifica lo que se está mirando (un trabajo, una ubicación): cuando cambia, se vuelve a la primera página y se descarta lo anterior.
 * `pedirPagina` devuelve las tarjetas de la página (`items`), si hay más y lo que la pantalla quiera guardar de esa respuesta (`extra`: el último valor gana).
 */
export function useCarruselInfinito<T extends { id: string }, E>(clave: string, pedirPagina: (pagina: number) => Promise<RespuestaDePagina<T, E>>) {
  const [items, setItems] = useState<T[]>([]);
  const [hayMas, setHayMas] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [extra, setExtra] = useState<E | null>(null);

  const carril = useRef<HTMLUListElement>(null);
  const centinela = useRef<HTMLLIElement>(null);
  const pedirActual = useRef(pedirPagina);
  pedirActual.current = pedirPagina;
  // La página que ya llegó (no la que se mostró): evita pedir dos veces la misma si el final se ve dos veces seguidas.
  const paginaPedida = useRef(0);
  const pidiendo = useRef(false);
  // Otra clave, o una pantalla que se cerró, no recibe lo que contesta un pedido viejo.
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
      if (mia === generacion.current) setError('No pudimos cargar las sugerencias. Probá de nuevo.');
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

  // Cuando el final del carril se ve, se pide la página que sigue.
  useEffect(() => {
    const fin = centinela.current;
    const carrilActual = carril.current;
    if (!fin || !carrilActual || !hayMas || cargando || error) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const mira = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((e) => e.isIntersecting)) void pedir(paginaPedida.current + 1);
      },
      { root: carrilActual, rootMargin: '0px 240px 0px 0px' },
    );
    mira.observe(fin);
    return () => mira.disconnect();
  }, [hayMas, cargando, error, items.length, pedir]);

  const mover = useCallback((sentido: -1 | 1) => {
    const c = carril.current;
    if (!c) return;
    c.scrollBy({ left: sentido * Math.max(240, c.clientWidth * 0.8), behavior: 'smooth' });
  }, []);

  const reintentar = useCallback(() => void pedir(paginaPedida.current + 1), [pedir]);

  return { items, hayMas, cargando, error, extra, reintentar, mover, carril: carril as RefObject<HTMLUListElement>, centinela: centinela as RefObject<HTMLLIElement> };
}
