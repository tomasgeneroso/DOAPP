/**
 * Un trabajo para varias personas que EMPIEZA con menos de las pedidas (hallazgo 25 del informe UX; el dueño, 2026-12-10: «si el trabajo puede arrancar con 1/2
 * entonces el 100 % será para el único postulado»).
 *
 * Antes lo que correspondía a las plazas sin cubrir volvía al saldo de quien publicó. Ahora, si la publicación admite empezar con menos (`partialStartAllowed`),
 * ese presupuesto lo reparten POR IGUAL quienes empiezan: con 1 de 2 esa persona cobra el 100 % de lo publicado; con 2 de 3, cada una la mitad. Quien publicó ya
 * pagó el total (y su comisión) al publicar, así que no se cobra nada más ni se devuelve nada. Una publicación que exige el equipo completo no empieza con
 * menos (`EQUIPO_COMPLETO_REQUERIDO`): no hay plazas sin cubrir que repartir.
 *
 * Estados × qué pasa con lo de las plazas vacantes, cuando el equipo se cierra (empieza con menos):
 *
 *   admite empezar con menos   contratos que se pueden ajustar        resultado
 *   sí                         al menos uno (aún sin cerrar)           se reparte entre ellos; no queda saldo a favor
 *   sí                         ninguno (todos cobrados o cancelados)   vuelve al saldo de quien publicó (como siempre)
 *   no                         —                                       no empieza con menos
 *   un solo lugar              —                                       una cotización menor deja la diferencia a favor (como siempre)
 *
 * La cuenta, el reparto y los textos viven acá: el servidor (`services/presupuestoDelTrabajo.ts`) y las pantallas (formulario, publicación, postulación,
 * contrato y liquidación, en la web y en la app) dicen lo mismo.
 */

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Reparte `sobrante` entre `cantidad` personas por igual, al centavo: lo que no divide justo se reparte de a un centavo entre las primeras (nadie recibe más de un centavo de diferencia y la suma da siempre exactamente `sobrante`). */
export function repartirPorIgual(sobrante: number, cantidad: number): number[] {
  if (!(cantidad >= 1) || !(sobrante > 0)) return Array.from({ length: Math.max(0, Math.floor(cantidad) || 0) }, () => 0);
  const centavos = Math.round(sobrante * 100);
  const base = Math.floor(centavos / cantidad);
  const resto = centavos - base * cantidad;
  return Array.from({ length: cantidad }, (_, i) => (base + (i < resto ? 1 : 0)) / 100);
}

/** Lo que cobra cada persona después de repartir lo de las plazas sin cubrir: su monto de antes más su parte del sobrante. */
export function montosConElReparto(montosActuales: number[], sobrante: number): number[] {
  const partes = repartirPorIgual(sobrante, montosActuales.length);
  return montosActuales.map((m, i) => r2(m + partes[i]));
}

export const porcentajeDelPresupuesto = (monto: number, presupuesto: number): number => (presupuesto > 0 ? r2((monto / presupuesto) * 100) : 0);

/** Al crear una publicación para varios, junto a la pregunta «¿la cantidad de trabajadores es imprescindible?». */
export const textoDelFormularioSiEmpiezaConMenos = (lugares: number): string =>
  `Si empieza con menos, quienes empiezan se reparten TODO el presupuesto (con 1 de ${lugares}, esa persona cobra el 100 %): ya lo pagaste al publicar y no queda saldo a favor por las plazas sin cubrir.`;

/** En la publicación y antes de postularse: lo que cobra quien trabaja si el equipo empieza incompleto. */
export const textoDeLaPublicacionSiEmpiezaConMenos = (lugares: number): string =>
  `Si empieza con menos de ${lugares}, quienes empiezan se reparten todo el presupuesto: con 1 de ${lugares}, esa persona cobra el 100 %.`;

/** Quien se postula ve, además de lo que le tocaría con el equipo completo, lo que pasa si empieza con menos. */
export const textoParaQuienSePostula = (lugares: number): string =>
  `Si el trabajo empieza con menos de ${lugares} personas, el presupuesto de las plazas sin cubrir se reparte entre quienes empiezan (si sos la única persona, cobrás el 100 %). Lo ves en tu contrato.`;

export interface RepartoAnunciado {
  titulo?: string;
  presupuesto: number;
  personas: number;
  lugares: number;
  /** Lo que cobraba esta persona antes y lo que cobra ahora. */
  antes: number;
  ahora: number;
}

const $ = (n: number) => `$${n.toLocaleString('es-AR')}`;
const entre = (titulo?: string) => (titulo ? ` «${String(titulo).slice(0, 80)}»` : '');

/** Aviso a quien trabaja: su parte creció porque el equipo empezó con menos. */
export function avisoParaQuienTrabaja(r: RepartoAnunciado): { titulo: string; mensaje: string } {
  const todo = r.personas === 1;
  return {
    titulo: todo ? 'Cobrás el 100 % del trabajo' : 'Tu parte del trabajo aumentó',
    mensaje: todo
      ? `En${entre(r.titulo)} quedaron plazas sin cubrir (${r.personas} de ${r.lugares}) y el trabajo empieza con vos: cobrás todo el presupuesto, ${$(r.ahora)} en vez de ${$(r.antes)}.`
      : `En${entre(r.titulo)} quedaron plazas sin cubrir (${r.personas} de ${r.lugares}) y el presupuesto de esas plazas se reparte entre quienes empiezan: tu parte pasa de ${$(r.antes)} a ${$(r.ahora)}.`,
  };
}

/** Aviso a quien publicó: lo que pagó lo cobran quienes empiezan y no queda saldo a favor. */
export function avisoParaQuienPublico(r: Pick<RepartoAnunciado, 'titulo' | 'presupuesto' | 'personas' | 'lugares'>): { titulo: string; mensaje: string } {
  return {
    titulo: 'Las plazas sin cubrir se repartieron entre quienes empiezan',
    mensaje: `En${entre(r.titulo)} el trabajo empieza con ${r.personas} de ${r.lugares}: como la publicación admitía empezar con menos, el presupuesto de las plazas sin cubrir lo cobran ${r.personas === 1 ? 'esa persona' : 'esas personas'} (${$(r.presupuesto)} en total). No queda saldo a favor por esas plazas: ya lo habías pagado al publicar.`,
  };
}

/** El concepto que queda anotado en el contrato (historial de su precio). */
export const MOTIVO_DEL_REPARTO = 'plazas_sin_cubrir: el presupuesto de las plazas sin cubrir se reparte entre quienes empiezan (la publicación admitía empezar con menos).';

/** Renglón de la liquidación y del contrato: de dónde sale la diferencia con el precio de partida. */
export const textoDeLaPartePorPlazasSinCubrir = (antes: number, ahora: number): string =>
  `Tu parte pasó de ${$(antes)} a ${$(ahora)} porque el trabajo empezó con menos personas y el presupuesto de las plazas sin cubrir se repartió entre quienes empezaron.`;

/** Estados en los que el equipo todavía se está armando: ahí rige (y se explica) la regla vigente de las plazas sin cubrir. */
const EQUIPO_EN_FORMACION = new Set(['draft', 'pending_payment', 'pending_approval', 'open', 'paused', 'suspended']);
export const equipoEnFormacion = (estado: unknown): boolean => EQUIPO_EN_FORMACION.has(String(estado));

const enPesos = (n: number) => `$${(Math.round(n * 100) / 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Informe QA 006, QA-006-07: B4163 (completado el 8/12, antes de la regla del 10/12) mostraba «con 1 de 2, esa persona cobra el 100 %» mientras su
 * contrato fue de $7.500 de $15.000. En un trabajo que ya empezó o terminó se cuenta lo que se PACTÓ en sus contratos, sin recalcular nada con la regla
 * nueva. La plaza sin cubrir se nombra con su monto, sin afirmar adónde fue: eso lo dice el libro del pago, no esta pantalla.
 */
export function textoDelRepartoAplicado(p: { lugares: number; presupuesto: number; montos: number[] }): string {
  const n = p.montos.length;
  if (n === 0) return `No quedó ningún contrato vigente en este equipo de ${p.lugares}.`;
  const suma = p.montos.reduce((a, m) => a + (Number(m) || 0), 0);
  const iguales = p.montos.every((m) => Math.abs(m - p.montos[0]) < 0.01);
  const cada = iguales ? (n === 1 ? enPesos(p.montos[0]) : `${enPesos(p.montos[0])} cada uno`) : p.montos.map(enPesos).join(' + ');
  const base = `Se contrató con ${n} de ${p.lugares}: ${n === 1 ? 'el contrato pactó' : 'los contratos pactaron'} ${cada}${n > 1 ? ` (suma ${enPesos(suma)})` : ''}, sobre un presupuesto de ${enPesos(p.presupuesto)}.`;
  const sinCubrir = Math.round((p.presupuesto - suma) * 100) / 100;
  return sinCubrir > 0.009 ? `${base} ${enPesos(sinCubrir)} no forman parte de ningún contrato.` : base;
}

/*
 * Spec 008, T13 (D10): la ficha de un equipo dice el pago total y cómo se reparte, y al ofertar quien trabaja ve su parte. Cada lugar vale
 * total ÷ lugares; no hay montos a medida por trabajador (T14): para pagar distinto, se publica otro trabajo.
 */
type TrabajoDeEquipo = { price?: unknown; maxWorkers?: unknown } | null | undefined;
const lugaresDe = (t: TrabajoDeEquipo): number => {
  const n = Math.floor(Number(t?.maxWorkers));
  return Number.isFinite(n) && n > 1 ? n : 1;
};
const parteDe = (t: TrabajoDeEquipo): number => {
  const total = Number(t?.price);
  return Number.isFinite(total) ? r2(total / lugaresDe(t)) : 0;
};

/** «Pago total $10.000 para 2 lugares: cada lugar cobra $5.000 (el total en partes iguales).» */
export const textoDelPagoDelEquipo = (t: TrabajoDeEquipo): string =>
  `Pago total ${$(Number(t?.price) || 0)} para ${lugaresDe(t)} lugares: cada lugar cobra ${$(parteDe(t))} (el total en partes iguales).`;

/** Lo que pasa con los lugares sin cubrir cuando la publicación exige el equipo completo. */
export const textoSiNoSeCubreElEquipo = (lugares: number): string =>
  `Necesita los ${lugares} trabajadores para empezar: si no se cubren todos los lugares, no empieza y lo pagado vuelve como saldo a favor de quien publicó.`;

export const TEXTO_PARA_PAGAR_DISTINTO = 'Todos los lugares cobran lo mismo: para pagarle distinto a alguien, se publica otro trabajo.';

/** Al ofertar (postularse con otro monto o cotizar): cuánto es su parte y que la oferta es solo por esa parte. */
export const textoDeTuParte = (t: TrabajoDeEquipo): string =>
  `Tu parte es ${$(parteDe(t))}. Tu oferta, con otro monto o con una cotización, es solo por tu parte, no por el total de ${$(Number(t?.price) || 0)}.`;
