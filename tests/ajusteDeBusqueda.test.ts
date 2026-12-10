import { describe, it, expect } from '@jest/globals';
import {
  CERCANIA_DESCONOCIDA, TOLERANCIA_DE_PRESUPUESTO, ajusteDePresupuesto, ajusteDeUnCandidato, compararPorAjuste, criteriosPedidos, diaDeLaSemana, disponibleEseDia,
  escalonDeCercania, hayCriteriosDeAjuste, kmHastaLaZona, type CandidatoOrdenable,
} from '../shared/busqueda/ajuste';
import { LARGO_MAXIMO_DEL_TERMINO, terminoParaGuardar } from '../shared/busqueda/terminosBuscados';

/**
 * Orden por cercanía, presupuesto y disponibilidad (informe de staging, 2026-12-10; el dueño eligió el orden «distancia, presupuesto, disponibilidad») y qué texto de lo
 * buscado se guarda. Las dos son reglas puras: las usan el servidor y las pruebas con base real (`tests/integration/ordenDeBusqueda.test.ts`).
 */

const PALERMO = { lat: -34.58, lng: -58.42 };
const radio = (lat: number, lng: number, radiusKm: number) => ({ name: 'zona', area: { tipo: 'radio', lat, lng, radiusKm } });
const LUNES = '2026-12-14';
const DOMINGO = '2026-12-13';

describe('criterios que pide quien busca', () => {
  it('toma lo válido y deja afuera lo que no sirve (sin romper la búsqueda)', () => {
    expect(criteriosPedidos({ lat: '-34.5812', lng: '-58.4209', presupuesto: '35000.4', cuando: '2026-12-14' })).toEqual({ punto: { lat: -34.58, lng: -58.42 }, presupuesto: 35000, dia: '2026-12-14' });
    expect(criteriosPedidos({ lat: 'x', lng: '1', presupuesto: '-5', cuando: 'mañana' })).toEqual({ punto: null, presupuesto: null, dia: null });
    expect(criteriosPedidos({ lat: '95', lng: '10', presupuesto: '1e12', cuando: '2026-13-45' })).toEqual({ punto: null, presupuesto: null, dia: null });
    expect(criteriosPedidos({})).toEqual({ punto: null, presupuesto: null, dia: null });
  });

  it('con un solo dato ya es una búsqueda con orden', () => {
    expect(hayCriteriosDeAjuste({})).toBe(false);
    expect(hayCriteriosDeAjuste({ presupuesto: 100 })).toBe(true);
    expect(hayCriteriosDeAjuste({ dia: LUNES })).toBe(true);
    expect(hayCriteriosDeAjuste({ punto: PALERMO })).toBe(true);
  });
});

describe('cercanía a la zona de trabajo', () => {
  it('adentro de un círculo marcado en el mapa es 0 km', () => {
    expect(kmHastaLaZona(PALERMO, [radio(-34.58, -58.42, 5)])).toBe(0);
  });

  it('afuera: la distancia hasta el borde del círculo, no hasta el centro', () => {
    // Quilmes está a unos 22 km de Palermo en línea recta; con un radio de 3 km el borde queda a unos 19 km.
    const km = kmHastaLaZona(PALERMO, [radio(-34.72, -58.26, 3)]) as number;
    expect(km).toBeGreaterThan(15);
    expect(km).toBeLessThan(25);
  });

  it('un polígono: adentro 0 y afuera una distancia', () => {
    const cuadrado = { name: 'cuadrado', area: { tipo: 'poligono', puntos: [[-34.55, -58.45], [-34.55, -58.39], [-34.61, -58.39], [-34.61, -58.45]] } };
    expect(kmHastaLaZona(PALERMO, [cuadrado])).toBe(0);
    expect(kmHastaLaZona({ lat: -34.8, lng: -58.42 }, [cuadrado]) as number).toBeGreaterThan(15);
  });

  it('con varias zonas vale la más cercana; sin zona marcada en el mapa no se sabe (null), y una zona solo con nombre no cuenta', () => {
    expect(kmHastaLaZona(PALERMO, [radio(-32.95, -60.64, 5), radio(-34.58, -58.42, 2)])).toBe(0);
    expect(kmHastaLaZona(PALERMO, [{ name: 'Palermo' }])).toBeNull();
    expect(kmHastaLaZona(PALERMO, null)).toBeNull();
    expect(kmHastaLaZona(PALERMO, [{ name: 'rota', area: { tipo: 'radio', lat: 999, lng: 0, radiusKm: 5 } }])).toBeNull();
  });

  it('los escalones: adentro, hasta 10, 30 y 100 km, más lejos, y desconocido al final', () => {
    expect([0, 0.1, 10, 10.1, 30, 30.1, 100, 100.1].map(escalonDeCercania)).toEqual([0, 1, 1, 2, 2, 3, 3, 4]);
    expect(escalonDeCercania(null)).toBe(CERCANIA_DESCONOCIDA);
    expect(CERCANIA_DESCONOCIDA).toBeGreaterThan(escalonDeCercania(5000));
  });
});

describe('disponibilidad', () => {
  const lunes = { publico: true, tramos: [{ day: 1, start: '09:00', end: '18:00' }] };

  it('el día de la semana sale de la fecha argentina (sin correrse por el huso)', () => {
    expect(diaDeLaSemana(LUNES)).toBe(1);
    expect(diaDeLaSemana(DOMINGO)).toBe(0);
  });

  it('con horario público: atiende ese día o no', () => {
    expect(disponibleEseDia(lunes, LUNES)).toBe(true);
    expect(disponibleEseDia(lunes, DOMINGO)).toBe(false);
  });

  it('horario privado o sin tramos válidos: no se sabe (no descalifica)', () => {
    expect(disponibleEseDia({ publico: false, tramos: lunes.tramos }, LUNES)).toBeNull();
    expect(disponibleEseDia({ publico: true, tramos: [] }, LUNES)).toBeNull();
    expect(disponibleEseDia({ publico: true, tramos: [{ day: 9, start: '25:00', end: '26:00' }] }, LUNES)).toBeNull();
  });
});

describe('presupuesto', () => {
  it('entra si el precio habitual no pasa del presupuesto más la tolerancia', () => {
    expect(ajusteDePresupuesto(30_000, 30_000)).toBe('entra');
    expect(ajusteDePresupuesto(30_000 * TOLERANCIA_DE_PRESUPUESTO, 30_000)).toBe('entra');
    expect(ajusteDePresupuesto(30_000 * TOLERANCIA_DE_PRESUPUESTO + 1, 30_000)).toBe('no-entra');
  });

  it('sin precio habitual o sin presupuesto no se sabe', () => {
    expect(ajusteDePresupuesto(null, 30_000)).toBeNull();
    expect(ajusteDePresupuesto(30_000, null)).toBeNull();
    expect(ajusteDePresupuesto(0, 30_000)).toBeNull();
  });
});

describe('el orden: relevancia, cercanía, presupuesto, disponibilidad, puntuación', () => {
  const criterios = { punto: PALERMO, presupuesto: 30_000, dia: LUNES };
  const quien = (nombre: string, datos: { zonas?: unknown; precio?: number | null; horario?: { publico: boolean; tramos: unknown }; relevancia?: number; rating?: number }): CandidatoOrdenable & { nombre: string } => ({
    nombre,
    relevancia: datos.relevancia ?? 0,
    rating: datos.rating ?? 4,
    completedJobs: 0,
    ajuste: ajusteDeUnCandidato({ zonas: datos.zonas ?? null, horario: datos.horario ?? { publico: false, tramos: [] }, precioHabitual: datos.precio ?? null }, criterios),
  });
  const ordenar = (lista: Array<CandidatoOrdenable & { nombre: string }>) => [...lista].sort(compararPorAjuste).map((c) => c.nombre);

  it('la cercanía manda sobre el presupuesto, y el presupuesto sobre la disponibilidad', () => {
    const cercaCaro = quien('cerca-caro', { zonas: [radio(-34.58, -58.42, 5)], precio: 90_000 });
    const lejosBarato = quien('lejos-barato', { zonas: [radio(-32.95, -60.64, 5)], precio: 10_000 });
    expect(ordenar([lejosBarato, cercaCaro])).toEqual(['cerca-caro', 'lejos-barato']);

    const baratoSinHorario = quien('barato', { precio: 10_000 });
    const caroDisponible = quien('caro-disponible', { precio: 90_000, horario: { publico: true, tramos: [{ day: 1, start: '09:00', end: '18:00' }] } });
    // sin zona de ninguno de los dos (misma cercanía desconocida): decide el presupuesto
    expect(ordenar([caroDisponible, baratoSinHorario])).toEqual(['barato', 'caro-disponible']);
  });

  it('desempatan la disponibilidad y, al final, la puntuación', () => {
    const atiende = quien('atiende', { horario: { publico: true, tramos: [{ day: 1, start: '09:00', end: '12:00' }] }, rating: 3.5 });
    const noAtiende = quien('no-atiende', { horario: { publico: true, tramos: [{ day: 0, start: '09:00', end: '12:00' }] }, rating: 5 });
    const nose = quien('no-se', { rating: 4.8 });
    expect(ordenar([noAtiende, nose, atiende])).toEqual(['atiende', 'no-se', 'no-atiende']);
    const igual1 = quien('uno', { rating: 4.1 });
    const igual2 = quien('dos', { rating: 4.7 });
    expect(ordenar([igual1, igual2])).toEqual(['dos', 'uno']);
  });

  it('lo que no se sabe va después de quien cumple y antes de quien no cumple', () => {
    const cumple = quien('cumple', { precio: 20_000 });
    const nose = quien('no-se', { precio: null });
    const noCumple = quien('no-cumple', { precio: 80_000 });
    expect(ordenar([noCumple, nose, cumple])).toEqual(['cumple', 'no-se', 'no-cumple']);
    // y una zona desconocida va después de una zona lejana conocida
    const lejos = quien('lejos', { zonas: [radio(-32.95, -60.64, 5)] });
    const sinZona = quien('sin-zona', {});
    expect(ordenar([sinZona, lejos])).toEqual(['lejos', 'sin-zona']);
  });

  it('lo escrito manda sobre todo: la relevancia va primero', () => {
    const exacto = quien('exacto', { relevancia: 0, precio: 90_000 });
    const porRubro = quien('por-rubro', { relevancia: 1, zonas: [radio(-34.58, -58.42, 5)], precio: 10_000 });
    expect(ordenar([porRubro, exacto])).toEqual(['exacto', 'por-rubro']);
  });

  it('un criterio que quien busca no dio no decide nada', () => {
    const sin = { punto: null, presupuesto: null, dia: null };
    const a = ajusteDeUnCandidato({ zonas: [radio(-32.95, -60.64, 5)], horario: { publico: true, tramos: [{ day: 1, start: '09:00', end: '12:00' }] }, precioHabitual: 90_000 }, sin);
    const b = ajusteDeUnCandidato({ zonas: null, horario: { publico: false, tramos: [] }, precioHabitual: null }, sin);
    expect(a).toEqual({ cercania: 0, enZona: false, presupuesto: null, disponible: null });
    expect(b).toEqual(a);
  });
});

describe('qué texto buscado se guarda (Política de privacidad 1.8)', () => {
  it('se guarda en minúsculas, sin tildes y sin espacios de más', () => {
    expect(terminoParaGuardar('  Electricista   Matriculado ')).toBe('electricista matriculado');
    expect(terminoParaGuardar('Albañil')).toBe('albanil');
    expect(terminoParaGuardar('Marcos Pérez')).toBe('marcos perez');
  });

  it('un nombre sí se guarda (decisión del dueño: «no importa si es un nombre»)', () => {
    expect(terminoParaGuardar('Sergio Gómez')).toBe('sergio gomez');
  });

  it('lo que parece un contacto o un documento no se guarda', () => {
    for (const t of ['alguien@correo.com', 'mi mail es a@b.ar', 'https://sitio.com/x', 'www.sitio.com', '1155554444', '11 5555-4444', 'dni 30123456', '2850590940000012345678', 'plomero 1155554444']) {
      expect({ t, guardado: terminoParaGuardar(t) }).toEqual({ t, guardado: null });
    }
  });

  it('con pocas cifras sí se guarda (un número de calle o una cantidad no es un documento)', () => {
    expect(terminoParaGuardar('cambiar 3 tomas')).toBe('cambiar 3 tomas');
    expect(terminoParaGuardar('pintar 2 ambientes')).toBe('pintar 2 ambientes');
  });

  it('vacío, de una letra, sin letras, muy largo o con marcado: no se guarda', () => {
    expect(terminoParaGuardar('')).toBeNull();
    expect(terminoParaGuardar(' a ')).toBeNull();
    expect(terminoParaGuardar('12 3')).toBeNull();
    expect(terminoParaGuardar('x'.repeat(LARGO_MAXIMO_DEL_TERMINO + 1))).toBeNull();
    expect(terminoParaGuardar('x'.repeat(LARGO_MAXIMO_DEL_TERMINO))).toBe('x'.repeat(LARGO_MAXIMO_DEL_TERMINO));
    expect(terminoParaGuardar('<script>alert(1)</script>')).toBeNull();
    expect(terminoParaGuardar(null)).toBeNull();
    expect(terminoParaGuardar(12345)).toBeNull();
  });
});
