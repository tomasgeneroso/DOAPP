import { describe, it, expect } from '@jest/globals';
import {
  CAMPOS_QUE_SE_CAMBIAN_DIRECTO,
  COLUMNAS_QUE_SE_PUEDEN_APLICAR,
  GRUPOS_DE_LO_ACORDADO,
  camposDelTrabajoQueCambian,
  elPedidoVencio,
  fraseDelCambioDelTrabajo,
  lineasDelCambioDelTrabajo,
  modoDeCambioDelTrabajo,
  valorParaComparar,
  valorParaGuardar,
  valorParaMostrar,
  type CambioDelTrabajo,
} from '../shared/jobs/cambiosDelTrabajo.js';
import { ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR } from '../shared/jobs/revisarAntesDeAceptar.js';
import { avanceDelPedido } from '../shared/jobs/cambiosDeTareas.js';

/**
 * Cambiar el trabajo con alguien elegido (pedido del dueño, 2026-12-03): estados × acciones, qué cuenta como un cambio de lo acordado, cuándo vence un pedido y cómo se cuenta cada línea.
 * La regla vive en `shared/jobs/cambiosDelTrabajo.ts`; el servidor la aplica en `PUT /jobs/:id` y las pantallas muestran lo que contesta.
 */
describe('modoDeCambioDelTrabajo: estados × cambiar lo acordado', () => {
  it.each(['draft', 'pending_payment', 'pending_approval', 'cancelled', 'rejected'])('«%s»: todavía no hay nada acordado, se cambia directo (aunque haya alguien anotado)', (estado) => {
    for (const elegidos of [0, 2]) expect(modoDeCambioDelTrabajo({ estadoDelTrabajo: estado, elegidos, contratoTerminado: false })).toEqual({ modo: 'directo', motivo: null });
  });

  it.each(['open', 'paused', 'in_progress'])('«%s» sin nadie elegido: directo', (estado) => {
    expect(modoDeCambioDelTrabajo({ estadoDelTrabajo: estado, elegidos: 0, contratoTerminado: false }).modo).toBe('directo');
  });

  it.each(['open', 'paused', 'in_progress'])('«%s» con alguien elegido: se PIDE y aceptan las personas elegidas', (estado) => {
    for (const elegidos of [1, 3]) expect(modoDeCambioDelTrabajo({ estadoDelTrabajo: estado, elegidos, contratoTerminado: false })).toEqual({ modo: 'con_aceptacion', motivo: null });
  });

  it('con alguien elegido y el contrato ya terminado: cerrado, con su motivo', () => {
    expect(modoDeCambioDelTrabajo({ estadoDelTrabajo: 'in_progress', elegidos: 1, contratoTerminado: true })).toMatchObject({ modo: 'cerrado', motivo: expect.stringMatching(/contrato ya llegó a su fin/) });
  });

  it('terminado: cerrado siempre', () => {
    for (const elegidos of [0, 2]) for (const contratoTerminado of [false, true]) expect(modoDeCambioDelTrabajo({ estadoDelTrabajo: 'completed', elegidos, contratoTerminado }).modo).toBe('cerrado');
  });

  it('sin nadie elegido el fin del contrato no cierra nada (no hay contrato)', () => {
    expect(modoDeCambioDelTrabajo({ estadoDelTrabajo: 'open', elegidos: 0, contratoTerminado: true }).modo).toBe('directo');
  });
});

describe('elPedidoVencio: un pedido sin responder vence cuando termina el contrato', () => {
  const fin = new Date('2026-12-20T15:00:00.000Z');
  it('antes del fin sigue vivo; en el instante del fin y después, vence', () => {
    expect(elPedidoVencio({ ahora: new Date('2026-12-20T14:59:59.999Z'), finDelContrato: fin })).toBe(false);
    expect(elPedidoVencio({ ahora: fin, finDelContrato: fin })).toBe(true);
    expect(elPedidoVencio({ ahora: new Date('2027-01-01T00:00:00.000Z'), finDelContrato: fin })).toBe(true);
  });
  it('sin fecha de fin (fin flexible) no vence por fecha', () => {
    expect(elPedidoVencio({ ahora: new Date('2030-01-01T00:00:00.000Z'), finDelContrato: null })).toBe(false);
  });
});

describe('lo acordado y lo que se cambia directo', () => {
  it('ninguna columna acordada está dos veces ni coincide con lo que se cambia directo', () => {
    const columnas = GRUPOS_DE_LO_ACORDADO.flatMap((g) => g.columnas);
    expect(new Set(columnas).size).toBe(columnas.length);
    for (const libre of CAMPOS_QUE_SE_CAMBIAN_DIRECTO) expect(columnas).not.toContain(libre);
    expect(COLUMNAS_QUE_SE_PUEDEN_APLICAR).toEqual(columnas);
  });

  it('el precio, las fechas y el estado NO son parte de lo acordado por esta puerta (tienen la suya)', () => {
    for (const aparte of ['price', 'startDate', 'endDate', 'endDateFlexible', 'status', 'clientId', 'publicationPaid']) expect(COLUMNAS_QUE_SE_PUEDEN_APLICAR).not.toContain(aparte);
  });

  it('cada grupo tiene clave, rótulo y al menos una columna', () => {
    for (const g of GRUPOS_DE_LO_ACORDADO) {
      expect(g.clave).toBeTruthy();
      expect(g.etiqueta).toBeTruthy();
      expect(g.columnas.length).toBeGreaterThan(0);
    }
  });
});

describe('camposDelTrabajoQueCambian: solo lo que cambia de verdad', () => {
  const antes = { title: 'Pintar la casa', description: 'Dos manos', location: 'Corrientes', neighborhood: 'Centro', images: ['a.jpg', 'b.jpg'], remoteOk: false, latitude: -27.4698, tags: ['pintura'] };

  it('el formulario manda todo cada vez: lo igual no es un cambio (texto con espacios, números como texto, sí/no como texto)', () => {
    const despues = { title: ' Pintar la casa ', description: 'Dos manos', location: 'Corrientes', neighborhood: 'Centro', images: JSON.stringify(['a.jpg', 'b.jpg']), remoteOk: 'false', latitude: '-27.4698', tags: ['pintura'] };
    expect(camposDelTrabajoQueCambian(antes, despues)).toEqual([]);
  });

  it('lo que no viene en el pedido no se toca', () => {
    expect(camposDelTrabajoQueCambian(antes, {})).toEqual([]);
  });

  it('un cambio de descripción lo cuenta con el antes y el después y trae la columna lista para aplicar', () => {
    const r = camposDelTrabajoQueCambian(antes, { description: 'Tres manos' });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ clave: 'description', etiqueta: 'Descripción', de: 'Dos manos', a: 'Tres manos', columnas: { description: 'Tres manos' } });
  });

  it('el lugar es UN cambio aunque cambien varias columnas', () => {
    const r = camposDelTrabajoQueCambian(antes, { location: 'Resistencia', neighborhood: 'Norte', addressStreet: 'San Martín', addressNumber: '123' });
    expect(r.map((c) => c.clave)).toEqual(['lugar']);
    expect(r[0].a).toContain('Resistencia');
    expect(r[0].a).toContain('San Martín 123');
    expect(r[0].de).toContain('Corrientes');
  });

  it('las fotos: sacar una es un cambio y se cuenta en fotos', () => {
    const r = camposDelTrabajoQueCambian(antes, { images: ['a.jpg'] });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ clave: 'fotos', de: '2 fotos', a: '1 foto' });
  });

  it('un sí/no que llega como texto se guarda como booleano', () => {
    const r = camposDelTrabajoQueCambian(antes, { remoteOk: 'true' });
    expect(r[0]).toMatchObject({ clave: 'remoteOk', de: 'No', a: 'Sí', columnas: { remoteOk: true } });
  });

  it('lo que no es de lo acordado (precio, fechas, permitir contraofertas) nunca aparece como cambio acordado', () => {
    expect(camposDelTrabajoQueCambian(antes, { price: 999, startDate: '2027-01-01', allowCounterOffers: true, status: 'open' })).toEqual([]);
  });
});

describe('valores: cómo se comparan, se guardan y se muestran', () => {
  it('vacío, nulo e indefinido son lo mismo; una lista vacía también', () => {
    for (const v of [null, undefined, '', [], '   ']) expect(valorParaComparar('description', v)).toBe(valorParaComparar('description', null));
  });
  it('los números llegan como texto o número', () => {
    expect(valorParaComparar('latitude', '-27.4698')).toBe(valorParaComparar('latitude', -27.4698));
    expect(valorParaGuardar('latitude', '')).toBeNull();
    expect(valorParaGuardar('latitude', 'abc')).toBeNull();
    expect(valorParaGuardar('latitude', '-27.5')).toBe(-27.5);
  });
  it('un JSON en texto se guarda armado; un texto común que empieza con corchete queda como texto', () => {
    expect(valorParaGuardar('tags', '["a","b"]')).toEqual(['a', 'b']);
    expect(valorParaGuardar('description', '[Importante] pintar')).toBe('[Importante] pintar');
  });
  it('el orden de las claves de un objeto no cuenta', () => {
    expect(valorParaComparar('completionRequirements', { b: 1, a: 2 })).toBe(valorParaComparar('completionRequirements', { a: 2, b: 1 }));
  });
  it('se muestra en palabras', () => {
    expect(valorParaMostrar('images', [])).toBe('sin fotos');
    expect(valorParaMostrar('images', ['a'])).toBe('1 foto');
    expect(valorParaMostrar('remoteOk', true)).toBe('Sí');
    expect(valorParaMostrar('description', null)).toBe('sin dato');
    expect(valorParaMostrar('tags', ['a', 'b'])).toBe('a, b');
  });
});

describe('cómo se cuenta cada pedido del trabajo', () => {
  const cambio = (over: Partial<CambioDelTrabajo> = {}): CambioDelTrabajo => ({
    id: 'c1',
    estado: 'pending',
    quien: { id: 'd', nombre: 'Ana' },
    el: '2026-12-03T12:00:00.000Z',
    cambios: [
      { clave: 'description', etiqueta: 'Descripción', de: 'Dos manos', a: 'Tres manos' },
      { clave: 'lugar', etiqueta: 'Lugar', de: 'Corrientes', a: 'Resistencia' },
    ],
    deben: [{ id: 'a', nombre: 'Luis' }, { id: 'b', nombre: 'Marta' }],
    respuestas: [],
    resueltoEl: null,
    ...over,
  });

  it('la frase dice quién y qué cambia', () => {
    expect(fraseDelCambioDelTrabajo(cambio())).toBe('Ana (quien contrató) pidió cambiar el trabajo: descripción, lugar');
  });
  it('las líneas dicen el antes y el después de cada campo', () => {
    expect(lineasDelCambioDelTrabajo(cambio())).toEqual(['Descripción: «Dos manos» → «Tres manos»', 'Lugar: «Corrientes» → «Resistencia»']);
  });
  it('el avance sirve igual que el de las tareas, también cuando venció', () => {
    expect(avanceDelPedido(cambio())).toBe('Falta Luis, Marta');
    expect(avanceDelPedido(cambio({ estado: 'expired' }))).toBe('Venció al terminar el contrato');
  });
});

describe('la advertencia de revisar antes de aceptar', () => {
  it('es una sola, no vacía y habla de aceptar', () => {
    expect(ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR.length).toBeGreaterThan(30);
    expect(ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR).toMatch(/aceptar/);
  });
});
