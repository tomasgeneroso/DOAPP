import { SECCIONES, type Respuestas, type TipoDePregunta } from './preguntas.js';

/**
 * Cómo se leen los resultados de la encuesta (2026-12-05): totales por pregunta, sin personas (las respuestas se guardan sin correo, nombre, dirección de internet ni hora).
 * Función pura: el script del servidor (`server/scripts/resumenDeEncuesta.ts`) y las pruebas usan esta misma.
 *
 * Reglas de lectura (las mismas de los índices del producto): sin respuestas, cada pregunta dice que no hay datos (nunca un 0 inventado) y con menos de
 * `MINIMO_DE_RESPUESTAS` se avisa «pocos datos». El porcentaje de cada opción es sobre quienes CONTESTARON esa pregunta (no sobre el total: no todas les tocaban).
 */
export const MINIMO_DE_RESPUESTAS = 30;

export interface ResumenDeOpcion {
  opcion: string;
  cantidad: number;
  /** Sobre quienes contestaron la pregunta, con un decimal. */
  porcentaje: number;
}

export interface ResumenDePregunta {
  id: string;
  seccion: string;
  titulo: string;
  tipo: TipoDePregunta;
  /** Cuántas personas la contestaron (las opcionales y las que no le tocaban a alguien no suman). */
  contestaron: number;
  /** Para radio, select y check: todas las opciones, en el orden de la encuesta, incluidas las que nadie eligió. */
  opciones?: ResumenDeOpcion[];
  /** Para texto libre: lo escrito (el script solo lo muestra si se pide). */
  textos?: string[];
}

export interface ResumenDeLaEncuesta {
  total: number;
  pocosDatos: boolean;
  /** Qué dice la lectura cuando no se puede decir más. */
  aviso: string | null;
  preguntas: ResumenDePregunta[];
}

/** Cuántos regalos de la encuesta hay en cada situación: números sueltos, nunca correos. */
export interface RegalosDeLaEncuesta {
  /** Correos que pidieron el regalo. */
  pedidos: number;
  enviados: number;
  /** Todavía sin enviar (el reintento automático los vuelve a probar). */
  sinEnviar: number;
  canjeados: number;
  /** Vencieron sin canjearse. */
  vencidos: number;
}

/** Lo que el panel de marketing recibe de `GET /api/admin/encuesta` (lo arma `services/resultadosDeEncuesta.ts`). */
export interface ResultadosDeLaEncuesta {
  /** La versión que se está mirando y las que hay guardadas (la vigente va siempre). */
  version: string;
  versionVigente: string;
  versiones: string[];
  resumen: ResumenDeLaEncuesta;
  /** Respuestas por día argentino, los últimos 30 días con respuestas (el más nuevo primero). */
  porDia: Array<{ dia: string; cantidad: number }>;
  regalos: RegalosDeLaEncuesta;
}

const redondear = (n: number): number => Math.round(n * 10) / 10;

export function resumirRespuestas(todas: ReadonlyArray<Respuestas>): ResumenDeLaEncuesta {
  const total = todas.length;
  const preguntas: ResumenDePregunta[] = [];
  for (const seccion of SECCIONES) {
    for (const p of seccion.preguntas) {
      const contestadas = todas.map((r) => r[p.id]).filter((v): v is string | string[] => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0));
      const base: ResumenDePregunta = { id: p.id, seccion: seccion.titulo, titulo: p.titulo, tipo: p.tipo, contestaron: contestadas.length };
      if (p.opciones) {
        base.opciones = p.opciones.map((opcion) => {
          const cantidad = contestadas.filter((v) => (Array.isArray(v) ? v.includes(opcion) : v === opcion)).length;
          return { opcion, cantidad, porcentaje: contestadas.length === 0 ? 0 : redondear((cantidad / contestadas.length) * 100) };
        });
      } else {
        base.textos = contestadas.filter((v): v is string => typeof v === 'string');
      }
      preguntas.push(base);
    }
  }
  const aviso = total === 0 ? 'Todavía no hay respuestas: no hay nada para leer.' : total < MINIMO_DE_RESPUESTAS ? `Pocos datos: ${total} respuestas (con menos de ${MINIMO_DE_RESPUESTAS} no se pueden sacar conclusiones).` : null;
  return { total, pocosDatos: total < MINIMO_DE_RESPUESTAS, aviso, preguntas };
}

/** Todas las preguntas de la encuesta en el orden en que se muestran (las columnas del CSV). */
export const PREGUNTAS_EN_ORDEN = SECCIONES.flatMap((s) => s.preguntas.map((p) => ({ id: p.id, titulo: p.titulo })));

/** Una celda de las respuestas de una persona: lo marcado (varias opciones separadas por « | ») o lo escrito. */
export const textoDeLaRespuesta = (v: string | string[] | undefined): string => (v === undefined ? '' : Array.isArray(v) ? v.join(' | ') : v);
