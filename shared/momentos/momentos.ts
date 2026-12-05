/**
 * Momentos importantes (plan «Momentos DOAPP», 2026-11-26): reglas y textos que comparten el servidor y las pantallas.
 * Los textos van en positivo y solo prometen lo que DOAPP hace (no dice «verificados»: DOAPP no comprueba identidad ni antecedentes).
 */

/** Claves que una pantalla puede marcar como vistas (nada más se acepta). */
export const CLAVE_PRIMER_COBRO = 'primer_cobro';
export const CLAVE_BIENVENIDA = 'bienvenida';
/** La pregunta de bienvenida solo tiene sentido al principio. */
export const DIAS_DE_CUENTA_NUEVA = 14;
export const esClaveQueSePuedeMarcar = (c: unknown): c is string =>
  typeof c === 'string' && (c === CLAVE_PRIMER_COBRO || c === CLAVE_BIENVENIDA || /^politicas:[1-9]\d{0,3}$/.test(c));

/** Con menos personas que esto no se dice cuántas son: un número muy chico puede señalar a alguien concreto y desalienta publicar. */
export const MINIMO_PARA_DECIR_CUANTOS = 3;

export function textoDeOferta(personas: number, rubro: string): string {
  return personas >= MINIMO_PARA_DECIR_CUANTOS
    ? `${personas} personas ofrecen ${rubro.toLowerCase()} en DOAPP. Publicá y quienes puedan hacerlo te escriben.`
    : 'Publicá y quienes puedan hacerlo te escriben.';
}

export interface TrabajoDeOcasion { titulo: string; categoria: string }
export interface Ocasion { id: string; titulo: string; frase: string; trabajos: TrabajoDeOcasion[] }

/** Paquetes por ocasión: cada trabajo se publica por separado (no cambia nada del cobro). Las categorías son ids de shared/constants/categories.ts. */
export const OCASIONES: Ocasion[] = [
  {
    id: 'mudanza', titulo: 'Me mudo', frase: 'Tu casa nueva, lista para el primer día.',
    trabajos: [
      { titulo: 'Flete y mudanza', categoria: 'mudanzas' },
      { titulo: 'Limpieza antes de entrar', categoria: 'limpieza' },
      { titulo: 'Pintura de la casa nueva', categoria: 'pintura' },
      { titulo: 'Armado de muebles', categoria: 'armado_muebles' },
    ],
  },
  {
    id: 'visitas', titulo: 'Viene gente a casa', frase: 'Todo listo para recibir.',
    trabajos: [
      { titulo: 'Limpieza a fondo', categoria: 'limpieza' },
      { titulo: 'Arreglo del jardín o patio', categoria: 'jardineria' },
      { titulo: 'Arreglos chicos pendientes', categoria: 'reparaciones' },
    ],
  },
  {
    id: 'obra', titulo: 'Terminé una obra', frase: 'Del polvo a la casa en orden.',
    trabajos: [
      { titulo: 'Limpieza de fin de obra', categoria: 'limpieza' },
      { titulo: 'Pintura y retoques', categoria: 'pintura' },
      { titulo: 'Revisión de luz e instalaciones', categoria: 'electricidad' },
    ],
  },
];

export interface ResumenAnual {
  desde: string;
  hasta: string;
  trabajosTerminados: number;
  rubros: Array<{ rubro: string; cantidad: number }>;
  resenas: number;
  calificacionMedia: number | null;
}

/** El texto que la persona puede compartir de su año. Solo cuenta lo suyo: no nombra clientes, montos ni direcciones. */
export function textoDelResumen(r: ResumenAnual): string {
  const partes = [`En el último año terminé ${r.trabajosTerminados} ${r.trabajosTerminados === 1 ? 'trabajo' : 'trabajos'} con DOAPP.`];
  if (r.rubros.length > 0) partes.push(`Sobre todo: ${r.rubros.slice(0, 3).map((x) => x.rubro.toLowerCase()).join(', ')}.`);
  if (r.calificacionMedia !== null && r.resenas > 0) partes.push(`Mi puntuación: ${r.calificacionMedia.toLocaleString('es-AR', { maximumFractionDigits: 1 })} de 5 en ${r.resenas} ${r.resenas === 1 ? 'reseña' : 'reseñas'}.`);
  return partes.join(' ');
}

/** Aviso de publicación sin postulaciones: cuándo corresponde y cada cuánto, como mucho. */
export const HORAS_SIN_POSTULACIONES_PARA_AVISAR = 24;
export const DIAS_ENTRE_AVISOS_A_LA_MISMA_PERSONA = 7;
export const claveDelAvisoSinPostulaciones = (jobId: string): string => `sin_postulaciones:${jobId}`;

/**
 * Avisos según lo que la persona hizo (plan «Momentos DOAPP»: «hacer, con un tope por semana»): publicación sin postulaciones, trabajo por confirmar y puntuación
 * pendiente. Entre los tres, como mucho `TOPE_DE_AVISOS_CON_CONTEXTO_POR_SEMANA` por persona cada `DIAS_DEL_TOPE` días. El de confirmación sale SIEMPRE (a las 24
 * horas el trabajo se confirma solo), pero cuenta para el tope: las sugerencias esperan.
 */
export const TOPE_DE_AVISOS_CON_CONTEXTO_POR_SEMANA = 2;
export const DIAS_DEL_TOPE = 7;
/** La puntuación pendiente se recuerda recién a los 2 días de terminado el trabajo, y nunca después de 3 semanas. */
export const DIAS_PARA_RECORDAR_LA_PUNTUACION = 2;
export const DIAS_MAXIMOS_PARA_RECORDAR_LA_PUNTUACION = 21;
export const claveDeLaPuntuacionPendiente = (contractId: string): string => `resena_pendiente:${contractId}`;
export const claveDeLaConfirmacion = (contractId: string): string => `por_confirmar:${contractId}`;
/**
 * Publicación guardada que quedó SIN PAGAR (pedido del dueño, 2026-12-05: «me quedó por enviar el pago de una publicación y no recibí ninguna notificación»): se recuerda UNA vez
 * por publicación, a las `HORAS_SIN_PAGAR_PARA_AVISAR` de la última vez que se tocó y hasta `DIAS_MAXIMOS_PARA_AVISAR_SIN_PAGAR` días (una publicación abandonada hace más no se
 * persigue), y como mucho una por persona cada 24 horas. Sale aunque el tope semanal esté lleno (es plata que quedó a medias) pero cuenta para él: las sugerencias esperan.
 */
export const HORAS_SIN_PAGAR_PARA_AVISAR = 3;
export const DIAS_MAXIMOS_PARA_AVISAR_SIN_PAGAR = 3;
export const claveDelAvisoSinPagar = (jobId: string): string => `sin_pagar:${jobId}`;
/** Cómo empiezan las claves que cuentan para el tope. */
export const PREFIJOS_DE_AVISOS_CON_CONTEXTO = ['sin_postulaciones:', 'resena_pendiente:', 'por_confirmar:', 'sin_pagar:'] as const;

/** Lo que dice el aviso de una publicación sin pagar: si ya había una transferencia en marcha, lo que falta es el comprobante. */
export function avisoDePublicacionSinPagar(titulo: string, faltaElComprobante: boolean): { titulo: string; mensaje: string } {
  const nombre = String(titulo ?? '').replace(/\s+/g, ' ').trim();
  const trabajo = nombre ? `«${nombre.length > 80 ? `${nombre.slice(0, 77)}…` : nombre}»` : 'Tu publicación';
  return faltaElComprobante
    ? { titulo: 'Falta el comprobante de tu pago', mensaje: `${trabajo} sigue sin publicarse: falta que subas el comprobante de la transferencia para que un administrador pueda aprobar el pago.` }
    : { titulo: 'Tu publicación está guardada, falta pagarla', mensaje: `${trabajo} todavía no se pagó, así que no se publica. Pagala cuando quieras: el equipo la revisa y sale publicada.` };
}

/** Lo que se acepta al contratar (T&C 6.8). Se muestra donde se elige a un trabajador y donde alguien se postula, en la web y en la app. */
export const AVISO_DE_FOTOS_AL_CONTRATAR =
  'Al contratar, las dos partes autorizan que las fotos del trabajo se publiquen en DOAPP (Términos, punto 6.8). Quien trabaja puede mostrarlas en su perfil como parte de su trabajo.';

/** Fotos que se pueden elegir de cada lado en un antes y después. */
export const FOTOS_POR_LADO = 3;
