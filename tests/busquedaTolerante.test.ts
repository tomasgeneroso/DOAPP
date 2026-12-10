import { describe, it, expect } from '@jest/globals';
import {
  GRUPOS_DE_OFICIOS,
  distanciaDeEdicion,
  erroresPermitidos,
  interpretarBusqueda,
  normalizarBusqueda,
  raizDe,
  sinTildes,
} from '../shared/busqueda/tolerancia.js';
import { JOB_CATEGORIES } from '../shared/constants/categories.js';
import { LETRAS_CON_TILDE, LETRAS_SIN_TILDE } from '../server/utils/busquedaTolerante.js';
import { contadoresDeUnaBusqueda } from '../server/services/registroDeUso.js';
import { CONTADORES_DE_BUSQUEDA, MS_DE_BUSQUEDA_LENTA, MS_DE_BUSQUEDA_RAPIDA } from '../shared/metricas/definiciones.js';

/**
 * Búsqueda tolerante (informe de staging, 2026-12-10: «electricsta» devolvió cero). Esta prueba fija el módulo que interpreta lo escrito; lo que responden la ruta de perfiles y la
 * de trabajos está en `tests/integration/busquedaTolerante.test.ts` (con el cuadro antes / después).
 */
describe('normalizar', () => {
  it('sin tildes, sin eñe, en minúsculas y con los espacios en orden', () => {
    expect(sinTildes('Albañil')).toBe('albanil');
    expect(sinTildes('PLOMERÍA')).toBe('plomeria');
    expect(sinTildes('Pingüino')).toBe('pinguino');
    expect(normalizarBusqueda('  Diseñador   WEB ')).toBe('disenador web');
    expect(normalizarBusqueda(undefined)).toBe('');
    expect(normalizarBusqueda('x'.repeat(500)).length).toBe(80);
  });

  it('la base compara con las mismas letras que el navegador (misma cantidad de letras de cada lado)', () => {
    expect([...LETRAS_CON_TILDE].length).toBe([...LETRAS_SIN_TILDE].length);
    // cada letra con tilde se convierte en la que le da `sinTildes`
    [...LETRAS_CON_TILDE].forEach((letra, i) => expect(LETRAS_SIN_TILDE[i]).toBe(letra.normalize('NFD').replace(/[̀-ͯ]/g, '')));
  });
});

describe('distancia de edición', () => {
  it('cuenta una letra de más, de menos, cambiada o dos intercambiadas como 1', () => {
    expect(distanciaDeEdicion('electricista', 'electricsta', 2)).toBe(1);
    expect(distanciaDeEdicion('electricista', 'electrisista', 2)).toBe(1);
    expect(distanciaDeEdicion('electricista', 'electrciista', 2)).toBe(1);
    expect(distanciaDeEdicion('plomero', 'plomero', 2)).toBe(0);
  });
  it('corta cuando ya supera el máximo', () => {
    expect(distanciaDeEdicion('electricista', 'plomero', 2)).toBe(3);
    expect(distanciaDeEdicion('a', 'abcdef', 2)).toBe(3);
  });
  it('la raíz iguala género y número y el largo decide cuántos errores se admiten', () => {
    expect(raizDe('plomeros')).toBe(raizDe('plomera'));
    expect(raizDe('pintoras')).toBe(raizDe('pintor'));
    expect(erroresPermitidos('pint')).toBe(0);
    expect(erroresPermitidos('albanil')).toBe(1);
    expect(erroresPermitidos('electricist')).toBe(2);
  });
});

describe('interpretar lo escrito', () => {
  const rubrosDe = (t: string, corregir = true) => interpretarBusqueda(t, { corregir }).grupos.flatMap((g) => g.rubros);

  it('un oficio bien escrito trae sus sinónimos y su rubro, sin «corrección»', () => {
    const b = interpretarBusqueda('Electricista');
    expect(b.corregida).toBeNull();
    expect(b.grupos).toHaveLength(1);
    expect(b.grupos[0].rubros).toEqual(['electricidad']);
    expect(b.grupos[0].variantes).toEqual(expect.arrayContaining(['electricista', 'electricidad', 'instalador electrico']));
  });

  it('un error de tipeo se corrige al oficio y se avisa qué se entendió', () => {
    for (const mal of ['electricsta', 'electrisista', 'elctricista', 'electrciista']) {
      const b = interpretarBusqueda(mal);
      expect({ mal, corregida: b.corregida }).toEqual({ mal, corregida: 'electricista' });
      expect(b.grupos[0].rubros).toEqual(['electricidad']);
      // lo escrito se sigue buscando tal cual
      expect(b.grupos[0].variantes).toContain(mal);
    }
  });

  it('sin permiso para corregir, el error de tipeo queda como texto común', () => {
    const b = interpretarBusqueda('electricsta', { corregir: false });
    expect(b.corregida).toBeNull();
    expect(b.grupos[0].rubros).toEqual([]);
    expect(b.grupos[0].variantes).toEqual(['electricsta']);
  });

  it('sinónimos y tildes: plomería, gasista, albañil, pintora, flete', () => {
    expect(rubrosDe('plomeria')).toEqual(['plomeria']);
    expect(rubrosDe('Plomería')).toEqual(['plomeria']);
    expect(rubrosDe('gasista')).toEqual(['plomeria']);
    expect(rubrosDe('albañil')).toEqual(['construccion']);
    expect(rubrosDe('pintora')).toEqual(['pintura']);
    expect(rubrosDe('fletero')).toEqual(['mudanzas']);
    expect(rubrosDe('aire acondicionado')).toEqual(['climatizacion']);
  });

  it('las frases se reconocen enteras y el resto se busca como palabra', () => {
    const b = interpretarBusqueda('Diseñador web palermo');
    expect(b.grupos.map((g) => g.texto)).toEqual(['disenador web', 'palermo']);
    expect(b.grupos[0].rubros).toEqual(['tecnologia']);
    expect(b.grupos[1].rubros).toEqual([]);
  });

  it('las palabras vacías no cuentan cuando hay otras', () => {
    expect(interpretarBusqueda('plomero de la zona').grupos.map((g) => g.texto)).toEqual(['plomero', 'zona']);
    expect(interpretarBusqueda('de').grupos.map((g) => g.texto)).toEqual(['de']);
  });

  it('un nombre o una palabra cualquiera no se corrige a un oficio', () => {
    for (const nombre of ['Marcos', 'Julián', 'Núñez', 'Sergio', 'xqzwv', 'ele', 'pint']) {
      expect({ nombre, corregida: interpretarBusqueda(nombre).corregida }).toEqual({ nombre, corregida: null });
    }
  });

  it('nada o solo espacios no busca nada', () => {
    expect(interpretarBusqueda('').grupos).toEqual([]);
    expect(interpretarBusqueda('   ').grupos).toEqual([]);
    expect(interpretarBusqueda(null).grupos).toEqual([]);
  });

  it('un texto larguísimo se recorta (no se arma una consulta gigante)', () => {
    const b = interpretarBusqueda('plomero '.repeat(40));
    expect(b.grupos.length).toBeLessThanOrEqual(6);
  });
});

describe('contadores de búsqueda: qué se anota (sin texto)', () => {
  const C = CONTADORES_DE_BUSQUEDA;
  it('una búsqueda normal de perfiles suma la búsqueda y su velocidad', () => {
    expect(contadoresDeUnaBusqueda({ tipo: 'perfiles', sinResultados: false, ms: 120 })).toEqual([C.perfiles, C.rapida]);
  });
  it('sin resultados y corregida suman lo suyo (la corrección solo existe en perfiles)', () => {
    expect(contadoresDeUnaBusqueda({ tipo: 'perfiles', sinResultados: true, corregida: true, ms: 400 })).toEqual([C.perfiles, C.perfilesSinResultados, C.perfilesCorregidas, C.normal]);
    expect(contadoresDeUnaBusqueda({ tipo: 'trabajos', sinResultados: true, corregida: true, ms: 50 })).toEqual([C.trabajos, C.trabajosSinResultados, C.rapida]);
  });
  it('la velocidad se parte en rápida, normal y lenta con los límites de la definición', () => {
    const velocidad = (ms: number) => contadoresDeUnaBusqueda({ tipo: 'trabajos', sinResultados: false, ms }).slice(-1)[0];
    expect(velocidad(MS_DE_BUSQUEDA_RAPIDA - 1)).toBe(C.rapida);
    expect(velocidad(MS_DE_BUSQUEDA_RAPIDA)).toBe(C.normal);
    expect(velocidad(MS_DE_BUSQUEDA_LENTA - 1)).toBe(C.normal);
    expect(velocidad(MS_DE_BUSQUEDA_LENTA)).toBe(C.lenta);
  });
  it('los nombres de los contadores caben en la columna (40) y son fijos: no llevan nada de lo que se escribe', () => {
    for (const nombre of Object.values(C)) {
      expect(nombre.length).toBeLessThanOrEqual(40);
      expect(nombre).toMatch(/^busq_[a-z_]+$/);
    }
  });
});

describe('el vocabulario de oficios', () => {
  it('cada grupo apunta a un rubro que existe', () => {
    const ids = new Set(JOB_CATEGORIES.map((c) => c.id));
    for (const g of GRUPOS_DE_OFICIOS) expect({ rubro: g.rubro, existe: ids.has(g.rubro as any) }).toEqual({ rubro: g.rubro, existe: true });
  });

  it('todas las palabras están ya normalizadas (minúsculas, sin tildes) y tienen al menos 3 letras', () => {
    for (const g of GRUPOS_DE_OFICIOS) {
      for (const p of g.palabras) {
        expect({ p, normalizada: normalizarBusqueda(p) }).toEqual({ p, normalizada: p });
        expect(p.length).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('cada palabra pertenece a un solo oficio (si no, una búsqueda trae oficios que no pidió)', () => {
    const vistas = new Map<string, string>();
    const repetidas: string[] = [];
    for (const g of GRUPOS_DE_OFICIOS) {
      for (const p of g.palabras) {
        if (vistas.has(p) && vistas.get(p) !== g.rubro) repetidas.push(p);
        vistas.set(p, g.rubro);
      }
    }
    expect(repetidas).toEqual([]);
  });

  it('ninguna palabra común del español se «corrige» a un oficio por error', () => {
    // palabras que se parecen a un oficio y NO lo son: la corrección es solo para quien tipeó mal un oficio
    for (const comun of ['servicio', 'trabajo', 'gracias', 'persona', 'garantia', 'precio', 'hogar', 'urgente', 'barato']) {
      expect({ comun, corregida: interpretarBusqueda(comun).corregida }).toEqual({ comun, corregida: null });
    }
  });
});
