/**
 * Los mensajes del primer pantallazo de la portada (informe de marketing 2026-12-09, «Estrategia central de comunicación»).
 *
 * Una sola comunicación principal (A: necesidad y oportunidad, la de la captura que aprobó el dueño) y tres variantes para probar de a dos, sin
 * duplicar componentes. La variante se elige por la dirección (`/?mensaje=b`), que es lo que usa un anuncio o una prueba de comprensión con
 * personas: el mensaje del anuncio y el de la portada coinciden. No hay reparto al azar: con el tráfico de hoy dividir la muestra en cuatro
 * no da resultados (ver marketing/CONVERSION_STRATEGY.md). La variante viaja en los eventos de analytics.
 *
 * Los textos son la marca: no prometen resultados (que el trabajo se termine o que el pago llegue) que DOAPP no garantiza.
 */

export type ClaveDeMensaje = 'a' | 'b' | 'c' | 'd';

export interface MensajeDeLaPortada {
  clave: ClaveDeMensaje;
  /** Para analytics y para el informe: qué se está probando. */
  enfoque: string;
  linea1: string;
  linea2: string;
  bajada: string;
}

export const MENSAJES_DE_LA_PORTADA: Record<ClaveDeMensaje, MensajeDeLaPortada> = {
  a: {
    clave: 'a',
    enfoque: 'necesidad_y_oportunidad',
    linea1: 'Resolvé lo que necesitás.',
    linea2: 'Ganá haciendo lo que sabés.',
    bajada: 'Encontrá soluciones y oportunidades. Con acuerdos claros, pagos protegidos y sin vueltas.',
  },
  b: {
    clave: 'b',
    enfoque: 'seguridad_y_confianza',
    linea1: 'Contratá con tranquilidad.',
    linea2: 'Trabajá con confianza.',
    bajada: 'Precio, fecha y tareas quedan acordados antes de empezar, y el pago queda guardado en DOAPP hasta que se confirma el trabajo.',
  },
  c: {
    clave: 'c',
    enfoque: 'cercania_y_empatia',
    linea1: '¿Necesitás una mano?',
    linea2: '¿Tenés una para dar?',
    bajada: 'Changas, oficios y servicios entre personas, con lo acordado por escrito y el pago protegido.',
  },
  d: {
    clave: 'd',
    enfoque: 'rapidez_y_sencillez',
    linea1: 'Menos vueltas.',
    linea2: 'Más soluciones.',
    bajada: 'Publicá lo que necesitás o encontrá trabajo, acordá las condiciones y manejá el pago desde un mismo lugar.',
  },
};

export const MENSAJE_PRINCIPAL: ClaveDeMensaje = 'a';

const CLAVE_GUARDADA = 'doapp-mensaje-de-portada';

/** La variante pedida por la dirección (y recordada en la pestaña, para que no cambie al volver a la portada). Sin pedido, la principal. */
export function elegirMensaje(busqueda: string, guardado: Pick<Storage, 'getItem' | 'setItem'> | null = null): MensajeDeLaPortada {
  const pedida = new URLSearchParams(busqueda).get('mensaje')?.toLowerCase();
  let clave: string | null | undefined = pedida;
  try {
    if (pedida && pedida in MENSAJES_DE_LA_PORTADA) guardado?.setItem(CLAVE_GUARDADA, pedida);
    else clave = guardado?.getItem(CLAVE_GUARDADA);
  } catch {
    /* sin almacenamiento (modo privado): vale la de la dirección o la principal */
  }
  return MENSAJES_DE_LA_PORTADA[(clave && clave in MENSAJES_DE_LA_PORTADA ? clave : MENSAJE_PRINCIPAL) as ClaveDeMensaje];
}
