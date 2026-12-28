/**
 * Spec 009, T25d (R14, dueño, 2026-12-28): «Se frena por denuncias o casos abiertos relacionados a estafas, malos trabajos o problemas de contrato.»
 * Quién lo marca: «Lo confirma el equipo». Un reporte frena el saldo de la persona reportada solo cuando alguien del equipo, al revisarlo, le confirma uno de
 * estos motivos. Quien reporta no lo puede marcar: la ruta del ticket descarta estas etiquetas si llegan en el pedido.
 *
 * Se guarda como una etiqueta del ticket (`conducta:<motivo>`), sin columna nueva. Servidor y panel leen de este archivo.
 */

export const MOTIVOS_QUE_FRENAN = ['estafa', 'mal_trabajo', 'problema_de_contrato'] as const;
export type MotivoQueFrena = (typeof MOTIVOS_QUE_FRENAN)[number];

export const ROTULOS_DE_MOTIVO: Record<MotivoQueFrena, string> = {
  estafa: 'Estafa',
  mal_trabajo: 'Mal trabajo',
  problema_de_contrato: 'Problema con el contrato',
};

export const PREFIJO_DE_CONDUCTA = 'conducta:';
/** Las etiquetas que hacen que un reporte frene (las que busca la consulta del freno). */
export const ETIQUETAS_QUE_FRENAN: readonly string[] = MOTIVOS_QUE_FRENAN.map((m) => `${PREFIJO_DE_CONDUCTA}${m}`);

export const esMotivoQueFrena = (v: unknown): v is MotivoQueFrena => typeof v === 'string' && (MOTIVOS_QUE_FRENAN as readonly string[]).includes(v);

/** El motivo confirmado de un ticket, o null si no tiene ninguno. */
export function motivoDeConductaDe(tags: unknown): MotivoQueFrena | null {
  if (!Array.isArray(tags)) return null;
  for (const t of tags) {
    if (typeof t === 'string' && t.startsWith(PREFIJO_DE_CONDUCTA)) {
      const m = t.slice(PREFIJO_DE_CONDUCTA.length);
      if (esMotivoQueFrena(m)) return m;
    }
  }
  return null;
}

/** Las etiquetas sin ninguna de conducta: lo que queda de lo que mandó quien crea el ticket. */
export function sinEtiquetasDeConducta(tags: unknown): string[] {
  // Un formulario multipart puede mandarlas como texto: una lista en JSON o una sola etiqueta.
  if (typeof tags === 'string') {
    let lista: unknown = [tags];
    try {
      const leido = JSON.parse(tags);
      if (Array.isArray(leido)) lista = leido;
    } catch {
      /* no es JSON: es una sola etiqueta */
    }
    return sinEtiquetasDeConducta(lista);
  }
  if (!Array.isArray(tags)) return [];
  return tags.filter((t): t is string => typeof t === 'string' && !t.toLowerCase().startsWith(PREFIJO_DE_CONDUCTA));
}

/** Las etiquetas con el motivo nuevo (o sin ninguno, si es null). */
export function conMotivoDeConducta(tags: unknown, motivo: MotivoQueFrena | null): string[] {
  const resto = sinEtiquetasDeConducta(tags);
  return motivo ? [...resto, `${PREFIJO_DE_CONDUCTA}${motivo}`] : resto;
}
