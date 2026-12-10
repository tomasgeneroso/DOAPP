jest.mock('../services/api', () => ({ __esModule: true, get: jest.fn() }));
import { get } from '../services/api';
import { buscarPerfiles, consultaDePerfiles, leerPerfiles, ordenDeTrabajosPorCercania } from '../services/busqueda';
import {
  AYUDA_DEL_ORDEN_DE_PERFILES,
  avisoDeCercaniaDeTrabajos,
  diasParaElegir,
  etiquetasDelAjuste,
  presupuestoEscrito,
  redondearAKilometro,
  textoDeUbicacion,
  textoDelOrden,
} from '../../shared/busqueda/enLaPantalla';

const mockGet = get as jest.Mock;

describe('consulta de perfiles de la app', () => {
  it('una búsqueda que se va escribiendo NO se guarda: sin guardar=1', () => {
    expect(consultaDePerfiles({ texto: 'electricsta' })).toBe('q=electricsta&limit=24');
  });

  it('solo la confirmada con texto lleva guardar=1', () => {
    expect(consultaDePerfiles({ texto: 'electricista', confirmada: true })).toContain('guardar=1');
    // Sin texto no hay qué guardar, aunque venga «confirmada».
    expect(consultaDePerfiles({ texto: '   ', confirmada: true })).not.toContain('guardar');
    expect(consultaDePerfiles({ texto: '', confirmada: true })).not.toContain('guardar');
  });

  it('el texto va escapado y los filtros de siempre siguen', () => {
    const q = consultaDePerfiles({ texto: 'pérez & hijos', rubro: 'plomeria', lugar: ' Rosario ', puntaje: 4.5 });
    expect(q).toBe('q=p%C3%A9rez%20%26%20hijos&limit=24&rubro=plomeria&location=Rosario&minRating=4.5');
  });

  it('presupuesto y día se mandan solo si son válidos: «30.000» son 30000 pesos', () => {
    expect(consultaDePerfiles({ texto: 'x', presupuesto: '30.000', cuando: '2026-12-14' })).toBe('q=x&limit=24&presupuesto=30000&cuando=2026-12-14');
    expect(consultaDePerfiles({ texto: 'x', presupuesto: '$ 1.500,50' })).toContain('presupuesto=1500');
    for (const malo of ['', '0', 'abc', '-5', '99999999999']) expect(consultaDePerfiles({ texto: 'x', presupuesto: malo })).not.toContain('presupuesto');
    for (const malo of [null, '', 'mañana', '14/12/2026', "2026-12-14'; DROP"]) expect(consultaDePerfiles({ texto: 'x', cuando: malo as any })).not.toContain('cuando');
  });

  it('sin «Cerca de mí» no manda ninguna ubicación', () => {
    for (const sin of [undefined, null]) {
      expect(consultaDePerfiles({ texto: 'x', presupuesto: '1000', cuando: '2026-12-14', confirmada: true, cerca: sin })).not.toMatch(/lat=|lng=/);
    }
  });

  it('con «Cerca de mí» manda solo el punto aproximado (lat y lng), junto a lo demás', () => {
    expect(consultaDePerfiles({ texto: 'x', cerca: { lat: -34.6, lng: -58.38 } })).toBe('q=x&limit=24&lat=-34.6&lng=-58.38');
    expect(consultaDePerfiles({ texto: 'x', presupuesto: '1000', cerca: { lat: -34.6, lng: -58.38 }, confirmada: true })).toBe('q=x&limit=24&presupuesto=1000&lat=-34.6&lng=-58.38&guardar=1');
  });

  it('un punto que no es un número no se manda', () => {
    expect(consultaDePerfiles({ texto: 'x', cerca: { lat: NaN, lng: -58.38 } })).not.toMatch(/lat=|lng=/);
    expect(consultaDePerfiles({ texto: 'x', cerca: { lat: -34.6, lng: Infinity } })).not.toMatch(/lat=|lng=/);
  });
});

describe('«Más cercanos» en la lista de trabajos', () => {
  it('con punto: ordena por cercanía midiendo desde ahí; sin punto no pide ningún orden', () => {
    expect(ordenDeTrabajosPorCercania({ lat: -34.6, lng: -58.38 })).toEqual({ sortBy: 'proximity', nearLat: -34.6, nearLng: -58.38 });
    expect(ordenDeTrabajosPorCercania(null)).toEqual({});
    expect(ordenDeTrabajosPorCercania(undefined)).toEqual({});
  });
});

describe('la ubicación aproximada que comparten la web y la app', () => {
  it('se redondea a dos decimales (~1 km): nunca sale el lugar exacto', () => {
    expect(redondearAKilometro(-34.603722)).toBe(-34.6);
    expect(redondearAKilometro(-58.381592)).toBe(-58.38);
    expect(redondearAKilometro(-32.9468)).toBe(-32.95);
    expect(redondearAKilometro(0)).toBe(0);
  });

  it('por qué no hay ubicación: la app habla del teléfono y la web del navegador; si no hay problema, nada', () => {
    expect(textoDeUbicacion('negada', 'app')).toContain('ajustes del teléfono');
    expect(textoDeUbicacion('negada')).toBe('No pudimos ver tu ubicación: revisá el permiso del navegador.');
    expect(textoDeUbicacion('no-disponible', 'app')).toBe('Tu teléfono no permite ubicarte.');
    expect(textoDeUbicacion('no-disponible')).toBe('Tu navegador no permite ubicarte.');
    for (const e of ['sin-pedir', 'buscando', 'lista'] as const) expect(textoDeUbicacion(e, 'app')).toBeNull();
  });

  it('la línea de «Más cercanos» dice qué pasa: buscando, ordenado (y que no se guarda), por qué no, o qué falta', () => {
    expect(avisoDeCercaniaDeTrabajos('buscando', false, 'app')).toBe('Buscando tu ubicación…');
    expect(avisoDeCercaniaDeTrabajos('lista', true, 'app')).toContain('no se guarda');
    expect(avisoDeCercaniaDeTrabajos('lista', true, 'app')).toContain('van al final');
    expect(avisoDeCercaniaDeTrabajos('negada', false, 'app')).toContain('permiso de ubicación');
    expect(avisoDeCercaniaDeTrabajos('sin-pedir', false, 'app')).toBe('Para ordenar por cercanía necesitamos tu ubicación aproximada.');
  });

  it('la ayuda de perfiles promete lo que la app hace: la ubicación solo ordena y no se guarda', () => {
    expect(AYUDA_DEL_ORDEN_DE_PERFILES).toContain('no se guarda');
    expect(AYUDA_DEL_ORDEN_DE_PERFILES).toContain('solo ordena');
  });
});

describe('lo que contesta el servidor', () => {
  it('lee perfiles, el aviso de corrección y el orden', () => {
    const r = leerPerfiles({
      success: true,
      users: [{ id: 'u1', name: 'Ana', ajuste: { enZona: false, dentroDelPresupuesto: true, disponibleEseDia: false } }],
      busqueda: { corregida: 'electricista' },
      orden: { cercania: false, presupuesto: true, disponibilidad: false },
    });
    expect(r.perfiles).toHaveLength(1);
    expect(r.corregida).toBe('electricista');
    expect(r.orden).toEqual({ cercania: false, presupuesto: true, disponibilidad: false });
  });

  it('una respuesta rara es «sin resultados», nunca un error en la pantalla', () => {
    for (const rara of [undefined, null, {}, { success: false, message: 'Error de conexión' }, { success: true, users: 'no es una lista' }]) {
      expect(leerPerfiles(rara)).toEqual({ perfiles: [], corregida: null, orden: null });
    }
  });

  it('sin criterio de orden no hay línea de orden ni aviso', () => {
    const r = leerPerfiles({ success: true, users: [], busqueda: { corregida: null }, orden: { cercania: false, presupuesto: false, disponibilidad: false } });
    expect(r.corregida).toBeNull();
    expect(r.orden).toBeNull();
    expect(leerPerfiles({ success: true, users: [], busqueda: { corregida: '  ' } }).corregida).toBeNull();
  });

  it('buscarPerfiles pide al directorio con la consulta armada y no lanza aunque la red falle', async () => {
    mockGet.mockReset();
    mockGet.mockResolvedValueOnce({ success: true, users: [{ id: 'u1', name: 'Ana' }] });
    expect((await buscarPerfiles({ texto: 'ana', confirmada: true })).perfiles).toHaveLength(1);
    expect(mockGet).toHaveBeenCalledWith('/users/directory?q=ana&limit=24&guardar=1');
    mockGet.mockRejectedValueOnce(new Error('sin red'));
    expect(await buscarPerfiles({ texto: 'ana' })).toEqual({ perfiles: [], corregida: null, orden: null });
  });
});

describe('textos compartidos con la web', () => {
  it('etiquetas: solo lo que coincide, en el orden zona → presupuesto → día', () => {
    expect(etiquetasDelAjuste(undefined)).toEqual([]);
    expect(etiquetasDelAjuste({ enZona: false, dentroDelPresupuesto: false, disponibleEseDia: false })).toEqual([]);
    expect(etiquetasDelAjuste({ enZona: true, dentroDelPresupuesto: true, disponibleEseDia: true })).toEqual(['Trabaja en tu zona', 'Su precio habitual entra en tu presupuesto', 'Atiende ese día']);
    expect(etiquetasDelAjuste({ disponibleEseDia: true })).toEqual(['Atiende ese día']);
  });

  it('la frase del orden nombra solo lo que se pidió y concuerda con una, dos o tres cosas', () => {
    expect(textoDelOrden(null)).toBeNull();
    expect(textoDelOrden({ cercania: false, presupuesto: false, disponibilidad: false })).toBeNull();
    expect(textoDelOrden({ presupuesto: true })).toBe('Ordenados por lo que escribiste, tu presupuesto.');
    expect(textoDelOrden({ cercania: true, presupuesto: true })).toBe('Ordenados por lo que escribiste, cercanía a tu ubicación y tu presupuesto.');
    expect(textoDelOrden({ cercania: true, presupuesto: true, disponibilidad: true })).toBe('Ordenados por lo que escribiste, cercanía a tu ubicación, tu presupuesto y el día que lo necesitás.');
  });

  it('los días para elegir arrancan hoy, siguen en orden y nombran el día de la semana', () => {
    // 2026-12-10 es jueves.
    const dias = diasParaElegir('2026-12-10', 7);
    expect(dias.map((d) => d.valor)).toEqual(['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16']);
    expect(dias.map((d) => d.texto)).toEqual(['Hoy', 'Mañana', 'sáb 12', 'dom 13', 'lun 14', 'mar 15', 'mié 16']);
    // Cruza el fin de mes y de año sin salirse del calendario.
    expect(diasParaElegir('2026-12-30', 4).map((d) => d.valor)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(diasParaElegir('2026-12-10', 0)).toEqual([]);
  });

  it('presupuesto escrito: miles con punto, decimales con coma, y nada de letras ni ceros', () => {
    expect(presupuestoEscrito('30000')).toBe(30000);
    expect(presupuestoEscrito('30.000')).toBe(30000);
    expect(presupuestoEscrito('$ 30.000,99')).toBe(30000);
    expect(presupuestoEscrito(' 1 500 ')).toBe(1500);
    for (const malo of ['', '   ', '0', '0,5', 'abc', null, undefined, '12345678901', '1000000001']) expect(presupuestoEscrito(malo)).toBeNull();
  });
});
