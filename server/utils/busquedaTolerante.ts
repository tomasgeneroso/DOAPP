import { Op, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import type { BusquedaInterpretada } from '../../shared/busqueda/tolerancia.js';

/**
 * Cómo se traduce una búsqueda interpretada (`shared/busqueda/tolerancia.ts`) a la base.
 *
 * La comparación es SIN tildes de los dos lados: el texto escrito ya viene normalizado y la columna se pasa por `translate` + `lower` (ambas funciones vienen con
 * Postgres; no hace falta ninguna extensión como `unaccent` o `pg_trgm`, que en el servidor del cliente dependen de permisos). La eñe pasa a «n» igual que en `sinTildes`.
 */
const DE = 'ÁÉÍÓÚÜÑÀÈÌÒÙÂÊÎÔÛáéíóúüñàèìòùâêîôû';
const A = 'AEIOUUNAEIOUAEIOUaeiouunaeiouaeiou';

export const LETRAS_CON_TILDE = DE;
export const LETRAS_SIN_TILDE = A;

/** `lower(translate(columna, …))`: la columna lista para compararla con texto normalizado. */
export function columnaSinTildes(columna: string): string {
  return `lower(translate(${columna}::text, '${DE}', '${A}'))`;
}

/** `%texto%` con los comodines de LIKE escritos por la persona tratados como texto, ya escapado como literal SQL. */
function comodin(texto: string): string {
  return sequelize.escape('%' + texto.replace(/[\\%_]/g, (c) => '\\' + c) + '%');
}

export interface OpcionesDeCondicion {
  /** Columnas de texto donde se busca, ya calificadas (`"User"."name"`). */
  columnas: string[];
  /** Columna del modelo con los rubros del oficio (arreglo de ids) donde también se busca. Solo si el oficio tiene rubro. */
  columnaDeRubros?: string;
  /** Columna del modelo con UN id de rubro (ej. la categoría de un trabajo). */
  columnaDeCategoria?: string;
}

/**
 * Condición de la consulta: TODAS las palabras tienen que aparecer (en cualquier columna o por rubro) y, de cada palabra, vale cualquiera de sus variantes (lo escrito y los
 * sinónimos del oficio). `null` si no hay nada que buscar.
 */
export function condicionDeTexto(busqueda: BusquedaInterpretada, opciones: OpcionesDeCondicion): any | null {
  if (busqueda.grupos.length === 0) return null;
  const porPalabra = busqueda.grupos.map((g) => {
    const alternativas: any[] = [];
    for (const variante of g.variantes) {
      for (const col of opciones.columnas) alternativas.push(literal(`${columnaSinTildes(col)} LIKE ${comodin(variante)}`));
    }
    if (g.rubros.length > 0) {
      if (opciones.columnaDeRubros) alternativas.push({ [opciones.columnaDeRubros]: { [Op.overlap]: g.rubros } });
      if (opciones.columnaDeCategoria) alternativas.push({ [opciones.columnaDeCategoria]: { [Op.in]: g.rubros } });
    }
    return { [Op.or]: alternativas };
  });
  return { [Op.and]: porPalabra };
}

/**
 * Orden por relevancia: primero quien tiene la palabra (o un sinónimo) escrita en la columna principal (su profesión), después el que solo coincide por rubro o por nombre.
 * `null` si no hay nada que ordenar.
 */
export function ordenPorCoincidencia(busqueda: BusquedaInterpretada, columnaPrincipal: string): any | null {
  const variantes = [...new Set(busqueda.grupos.flatMap((g) => g.variantes))];
  if (variantes.length === 0) return null;
  const coincide = variantes.map((v) => `${columnaSinTildes(columnaPrincipal)} LIKE ${comodin(v)}`).join(' OR ');
  return literal(`CASE WHEN (${coincide}) THEN 0 ELSE 1 END`);
}
