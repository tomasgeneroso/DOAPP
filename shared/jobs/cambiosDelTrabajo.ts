import type { EstadoDelCambio, ModoDeCambio, PersonaDelCambio, RespuestaAlCambio } from './cambiosDeTareas.js';
import { requisitosParaComparar } from './listaDeTareas.js';

/**
 * Cambiar el trabajo con alguien elegido (pedido del dueño, 2026-12-03: «también debe pedir aceptación para descripción, fechas y cualquier otra modificación siempre que haya postulados
 * confirmados»). Con al menos una persona elegida, quien contrató NO cambia la descripción, el lugar ni nada de lo acordado por su cuenta: lo PIDE y tienen que aceptar TODAS las personas
 * elegidas; hasta entonces el trabajo queda como estaba. Sin nadie elegido se edita como siempre.
 *
 * Estados × acciones (la regla vive acá; el servidor la aplica en la puerta `PUT /jobs/:id` y la pantalla muestra lo que el servidor contesta):
 *
 *   trabajo                                              cambiar lo acordado
 *   borrador, sin pagar, en revisión, rechazado, cancelado   directo (todavía no hay nada acordado con nadie)
 *   abierto o en curso, sin nadie elegido                directo
 *   abierto o en curso, con alguien elegido              se PIDE; aceptan todas las personas elegidas
 *   con alguien elegido y el contrato ya llegó a su fin  cerrado (el pedido venció)
 *   terminado                                            cerrado
 *
 * Quedan por sus propias puertas: el PRECIO (`PATCH /jobs/:id/budget`), las FECHAS (el pedido de cambio del contrato, que acepta la otra parte) y SUMAR requisitos de finalización (cerrado
 * al contratar). `allowCounterOffers` no es un acuerdo con quien ya fue elegido (solo vale para postulaciones nuevas): se cambia directo.
 */
export const CAMPOS_QUE_SE_CAMBIAN_DIRECTO = ['allowCounterOffers'] as const;

/** Estados del trabajo en los que todavía no puede haber nada acordado con nadie. */
export const ESTADOS_SIN_NADA_ACORDADO = ['draft', 'pending_payment', 'pending_approval', 'cancelled', 'rejected'];

export interface GrupoDeCampos {
  clave: string;
  etiqueta: string;
  /** Las columnas del trabajo que se guardan juntas bajo este rótulo. */
  columnas: string[];
}

/** Lo que se acuerda al contratar y por lo tanto necesita la aceptación de las personas elegidas para cambiar. */
export const GRUPOS_DE_LO_ACORDADO: GrupoDeCampos[] = [
  { clave: 'title', etiqueta: 'Título', columnas: ['title'] },
  { clave: 'summary', etiqueta: 'Resumen', columnas: ['summary'] },
  { clave: 'description', etiqueta: 'Descripción', columnas: ['description'] },
  { clave: 'requirements', etiqueta: 'Requisitos', columnas: ['requirements'] },
  { clave: 'category', etiqueta: 'Categoría', columnas: ['category'] },
  { clave: 'tags', etiqueta: 'Etiquetas', columnas: ['tags'] },
  { clave: 'lugar', etiqueta: 'Lugar', columnas: ['location', 'neighborhood', 'postalCode', 'addressStreet', 'addressNumber', 'addressDetails', 'latitude', 'longitude'] },
  { clave: 'destination', etiqueta: 'Destino', columnas: ['destination'] },
  { clave: 'fotos', etiqueta: 'Fotos del pedido', columnas: ['images', 'imageCaptions'] },
  { clave: 'remoteOk', etiqueta: 'Trabajo remoto', columnas: ['remoteOk'] },
  { clave: 'singleDelivery', etiqueta: 'Entrega única', columnas: ['singleDelivery'] },
  { clave: 'urgency', etiqueta: 'Urgencia', columnas: ['urgency'] },
  { clave: 'experienceLevel', etiqueta: 'Nivel de experiencia', columnas: ['experienceLevel'] },
  { clave: 'partialStartAllowed', etiqueta: 'Empezar con el equipo incompleto', columnas: ['partialStartAllowed'] },
  { clave: 'completionRequirements', etiqueta: 'Requisitos de finalización', columnas: ['completionRequirements'] },
  { clave: 'vacancyTaskAssignments', etiqueta: 'Tareas por lugar', columnas: ['vacancyTaskAssignments'] },
];

/** Todas las columnas que un pedido puede aplicar (lo demás se ignora al aplicar: defensa si alguien manipula la fila). */
export const COLUMNAS_QUE_SE_PUEDEN_APLICAR: string[] = GRUPOS_DE_LO_ACORDADO.flatMap((g) => g.columnas);

const COLUMNAS_NUMERICAS = new Set(['latitude', 'longitude']);
const COLUMNAS_SI_NO = new Set(['remoteOk', 'singleDelivery', 'partialStartAllowed']);

function ordenado(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(ordenado);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, ordenado(x)]));
  return v;
}

/** Cómo se compara un valor guardado con el que llega del formulario: lo vacío es lo mismo, el texto se recorta, las coordenadas llegan como texto o número y los sí/no como texto o booleano. */
export function valorParaComparar(columna: string, v: unknown): string {
  // Los requisitos de finalización ya tenían su propia regla de «lo mismo»: sin mayúsculas ni espacios de más y sin importar el orden (`shared/jobs/listaDeTareas.ts`).
  if (columna === 'completionRequirements') return requisitosParaComparar(v);
  if (v === null || v === undefined || v === '') return '';
  if (COLUMNAS_NUMERICAS.has(columna)) {
    const n = Number(v);
    return Number.isFinite(n) ? n.toFixed(6) : '';
  }
  if (COLUMNAS_SI_NO.has(columna)) return v === true || v === 'true' || v === 1 || v === '1' ? 'si' : 'no';
  if (typeof v === 'string') {
    const texto = v.trim();
    // Un valor que llega como JSON en texto (formularios con archivos) se compara por lo que dice.
    if ((texto.startsWith('[') || texto.startsWith('{')) && texto.length > 1) {
      try {
        return JSON.stringify(ordenado(JSON.parse(texto)));
      } catch {
        /* es un texto común que empieza con corchete */
      }
    }
    return texto;
  }
  if (typeof v === 'object') {
    const valor = v instanceof Date ? v.toISOString() : ordenado(v);
    if (Array.isArray(valor) && valor.length === 0) return '';
    return typeof valor === 'string' ? valor : JSON.stringify(valor);
  }
  return String(v);
}

/** Cómo se guarda un valor que llegó de un formulario: los sí/no como booleanos, las coordenadas como número y las listas u objetos que llegaron como texto JSON, ya armados. */
export function valorParaGuardar(columna: string, v: unknown): unknown {
  if (COLUMNAS_SI_NO.has(columna)) return v === true || v === 'true' || v === 1 || v === '1';
  if (COLUMNAS_NUMERICAS.has(columna)) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  if (typeof v === 'string') {
    const texto = v.trim();
    if ((texto.startsWith('[') || texto.startsWith('{')) && texto.length > 1) {
      try {
        return JSON.parse(texto);
      } catch {
        return v;
      }
    }
  }
  return v;
}

const clip = (s: string, n = 140): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Cómo se lee un valor en el historial («3 fotos», «Sí», «Corrientes»). */
export function valorParaMostrar(columna: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return 'sin dato';
  if (COLUMNAS_SI_NO.has(columna)) return v === true || v === 'true' || v === 1 || v === '1' ? 'Sí' : 'No';
  if (columna === 'images') {
    const n = Array.isArray(v) ? v.length : 0;
    return n === 0 ? 'sin fotos' : n === 1 ? '1 foto' : `${n} fotos`;
  }
  let valor: unknown = v;
  if (typeof v === 'string' && (v.trim().startsWith('[') || v.trim().startsWith('{'))) {
    try {
      valor = JSON.parse(v);
    } catch {
      valor = v;
    }
  }
  if (Array.isArray(valor)) {
    if (valor.length === 0) return 'sin dato';
    if (valor.every((x) => typeof x === 'string' || typeof x === 'number')) return clip(valor.join(', '));
    return valor.length === 1 ? '1 elemento' : `${valor.length} elementos`;
  }
  if (valor && typeof valor === 'object') return 'modificado';
  return clip(String(valor).trim()) || 'sin dato';
}

export interface CampoDelTrabajoQueCambia {
  clave: string;
  etiqueta: string;
  de: string;
  a: string;
  /** Las columnas con los valores nuevos, listas para aplicar. */
  columnas: Record<string, unknown>;
}

/**
 * Qué cambia de verdad: se mira cada grupo de lo acordado y solo cuenta si alguna de sus columnas que VIENEN en el pedido es distinta de la guardada. Lo que no viene no se toca (el formulario
 * manda todo cada vez: lo igual no es un cambio).
 */
export function camposDelTrabajoQueCambian(antes: Record<string, unknown>, despues: Record<string, unknown>): CampoDelTrabajoQueCambia[] {
  const salida: CampoDelTrabajoQueCambia[] = [];
  for (const g of GRUPOS_DE_LO_ACORDADO) {
    const vienen = g.columnas.filter((c) => despues[c] !== undefined);
    const cambian = vienen.filter((c) => valorParaComparar(c, antes[c]) !== valorParaComparar(c, despues[c]));
    if (cambian.length === 0) continue;
    const principal = cambian[0];
    const texto = (valores: Record<string, unknown>): string => {
      if (g.clave === 'lugar') {
        const calle = [valores.addressStreet, valores.addressNumber].filter((x) => x !== undefined && x !== null && String(x).trim() !== '').join(' ');
        return clip([valores.location, valores.neighborhood, calle].filter((x) => x !== undefined && x !== null && String(x).trim() !== '').join(', ')) || 'sin dato';
      }
      return valorParaMostrar(principal, valores[principal]);
    };
    // Para el texto de «antes» del lugar se usan los valores guardados completos; para «después», los guardados mezclados con los nuevos.
    const mezclado = { ...antes, ...Object.fromEntries(vienen.map((c) => [c, despues[c]])) };
    salida.push({ clave: g.clave, etiqueta: g.etiqueta, de: texto(antes), a: texto(mezclado), columnas: Object.fromEntries(vienen.map((c) => [c, valorParaGuardar(c, despues[c])])) });
  }
  return salida;
}

/** Cómo se cambia el trabajo AHORA. `contratoTerminado`: la fecha de fin del contrato ya pasó. */
export function modoDeCambioDelTrabajo(s: { estadoDelTrabajo: string; elegidos: number; contratoTerminado: boolean }): { modo: ModoDeCambio; motivo: string | null } {
  if (s.estadoDelTrabajo === 'completed') return { modo: 'cerrado', motivo: 'El trabajo ya terminó: no se modifica.' };
  if (ESTADOS_SIN_NADA_ACORDADO.includes(s.estadoDelTrabajo) || s.elegidos === 0) return { modo: 'directo', motivo: null };
  if (s.contratoTerminado) return { modo: 'cerrado', motivo: 'El contrato ya llegó a su fin: el trabajo queda como estaba.' };
  return { modo: 'con_aceptacion', motivo: null };
}

/** Un pedido sin responder vence cuando termina el contrato (pedido del dueño, 2026-12-03). Sin fecha de fin (fin flexible) no vence por fecha: lo retira el cierre o la cancelación. */
export function elPedidoVencio(p: { ahora: Date; finDelContrato: Date | null }): boolean {
  return !!p.finDelContrato && p.ahora.getTime() >= p.finDelContrato.getTime();
}

/** Un pedido de cambio del trabajo tal como lo ven las pantallas (con los nombres ya resueltos). */
export interface CambioDelTrabajo {
  id: string;
  estado: EstadoDelCambio;
  quien: PersonaDelCambio;
  el: string;
  cambios: Array<{ clave: string; etiqueta: string; de: string; a: string }>;
  deben: PersonaDelCambio[];
  respuestas: RespuestaAlCambio[];
  resueltoEl: string | null;
}

/** La frase de una línea del historial. */
export function fraseDelCambioDelTrabajo(c: CambioDelTrabajo): string {
  const que = c.cambios.map((x) => x.etiqueta.toLowerCase()).join(', ');
  return `${c.quien.nombre} (quien contrató) pidió cambiar el trabajo${que ? `: ${que}` : ''}`;
}

/** Qué se cambia, una línea por campo («Descripción: «A» → «B»»). */
export function lineasDelCambioDelTrabajo(c: CambioDelTrabajo): string[] {
  return c.cambios.map((x) => `${x.etiqueta}: «${x.de}» → «${x.a}»`);
}
