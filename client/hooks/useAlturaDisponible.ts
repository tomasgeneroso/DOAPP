import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Alto que le queda a un bloque desde donde empieza hasta el final de la ventana visible.
 *
 * El chat usaba `h-screen` debajo de la cabecera y del aviso de la beta: a 390 × 844 el bloque medía 844 px desde
 * y=194 y la caja de escritura quedaba en y=986 (informe UX 2026-12-05, hallazgo 9). Con este alto el historial se
 * desplaza dentro del hilo y el compositor queda a la vista. Escucha `visualViewport` para que, al abrirse el teclado
 * virtual, el compositor siga alcanzable.
 */
export function useAlturaDisponible<T extends HTMLElement>(minimo = 320) {
  const ref = useRef<T | null>(null);
  const [alto, setAlto] = useState<number | null>(null);

  const medir = useCallback(() => {
    const el = ref.current;
    if (!el || typeof window === "undefined") return;
    const vista = window.visualViewport;
    const altoVisible = vista ? vista.height : window.innerHeight;
    // Distancia desde el borde superior del documento: no cambia al desplazar la página.
    const arriba = el.getBoundingClientRect().top + window.scrollY;
    const desplazado = vista ? vista.offsetTop : 0;
    setAlto(Math.max(minimo, Math.floor(altoVisible + desplazado - arriba)));
  }, [minimo]);

  // El callback ref mide apenas el bloque aparece (la pantalla primero muestra un esqueleto y luego el chat).
  const refDelBloque = useCallback(
    (el: T | null) => {
      ref.current = el;
      if (el) medir();
    },
    [medir],
  );

  useEffect(() => {
    medir();
    const vista = window.visualViewport;
    window.addEventListener("resize", medir);
    vista?.addEventListener("resize", medir);
    // La cabecera o el aviso de la beta pueden cambiar de alto (plegar el aviso): se vuelve a medir.
    const observador = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => medir()) : null;
    const cabecera = document.querySelector("header");
    if (cabecera && observador) observador.observe(cabecera);
    const aviso = cabecera?.nextElementSibling;
    if (aviso && observador) observador.observe(aviso);
    return () => {
      window.removeEventListener("resize", medir);
      vista?.removeEventListener("resize", medir);
      observador?.disconnect();
    };
  }, [medir]);

  return { ref: refDelBloque, alto };
}
