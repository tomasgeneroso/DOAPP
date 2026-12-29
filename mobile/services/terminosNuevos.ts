/**
 * Spec 009, T28b (R5): el servidor responde 428 `TERMINOS_NUEVOS` a cualquier pedido mientras falte aceptar la versión vigente de los Términos (T27).
 * `request()` lo avisa acá, venga de la pantalla que venga, y `_layout` manda a la pantalla de aceptación. Es el mismo camino que la web
 * (`EVENTO_TERMINOS_NUEVOS`).
 */
type Oyente = () => void;
const oyentes = new Set<Oyente>();

export function avisarTerminosNuevos(): void {
  oyentes.forEach((o) => {
    try {
      o();
    } catch {
      /* un oyente roto no frena a los demás */
    }
  });
}

/** Se suscribe al aviso; devuelve cómo darse de baja. */
export function alRecibirTerminosNuevos(oyente: Oyente): () => void {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

export { RUTA_DE_ACEPTACION, pantallaLibreSinTerminos } from '../../shared/legal/aceptacionDeTerminos';
