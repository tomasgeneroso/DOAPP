import { describe, it, expect } from '@jest/globals';
import {
  avanceDelPedido,
  camposQueCambian,
  fraseDelCambio,
  lineasDelCambio,
  modoDeCambioDeTareas,
  quienesDebenResponder,
  ROTULO_DEL_ESTADO_DEL_CAMBIO,
  type CambioDeTarea,
} from '../shared/jobs/cambiosDeTareas.js';

/** La regla de cambiar o quitar una tarea (pedido del dueño, 2026-12-03): estados × acciones, quién responde y cómo se cuenta cada línea de la cronología. */
describe('modoDeCambioDeTareas: estados × editar/quitar', () => {
  it.each(['draft', 'pending_payment', 'pending_approval', 'open', 'paused', 'rejected'])('«%s» sin nadie elegido: directo', (estado) => {
    expect(modoDeCambioDeTareas({ estadoDelTrabajo: estado, elegidos: 0 })).toEqual({ modo: 'directo', motivo: null });
  });
  it.each(['open', 'paused', 'in_progress', 'pending_approval'])('«%s» con alguien elegido: con aceptación', (estado) => {
    expect(modoDeCambioDeTareas({ estadoDelTrabajo: estado, elegidos: 1 }).modo).toBe('con_aceptacion');
    expect(modoDeCambioDeTareas({ estadoDelTrabajo: estado, elegidos: 3 }).modo).toBe('con_aceptacion');
  });
  it('cancelado y terminado: cerrado, con su motivo (también con elegidos)', () => {
    for (const elegidos of [0, 2]) {
      expect(modoDeCambioDeTareas({ estadoDelTrabajo: 'cancelled', elegidos })).toMatchObject({ modo: 'cerrado', motivo: expect.stringMatching(/cancelado/) });
      expect(modoDeCambioDeTareas({ estadoDelTrabajo: 'completed', elegidos })).toMatchObject({ modo: 'cerrado', motivo: expect.stringMatching(/terminó/) });
    }
  });
});

describe('contrato terminado: un pedido sin responder vence y las tareas se cierran (pedido del dueño, 2026-12-03)', () => {
  it('con alguien elegido y el contrato ya terminado, las tareas quedan cerradas con su motivo', () => {
    expect(modoDeCambioDeTareas({ estadoDelTrabajo: 'in_progress', elegidos: 1, contratoTerminado: true })).toMatchObject({ modo: 'cerrado', motivo: expect.stringMatching(/contrato ya llegó a su fin/) });
  });
  it('sin nadie elegido el fin del contrato no importa: no hay contrato', () => {
    expect(modoDeCambioDeTareas({ estadoDelTrabajo: 'open', elegidos: 0, contratoTerminado: true }).modo).toBe('directo');
  });
  it('un pedido vencido se cuenta como vencido, no como rechazado ni retirado', () => {
    const base = { estado: 'expired' as const, respuestas: [], deben: [{ id: 'a', nombre: 'Luis' }] };
    expect(avanceDelPedido(base)).toBe('Venció al terminar el contrato');
    expect(ROTULO_DEL_ESTADO_DEL_CAMBIO.expired).toBe('Venció al terminar el contrato');
  });
});

describe('quienesDebenResponder', () => {
  it('si pide quien contrató, responden TODAS las personas elegidas', () => {
    expect(quienesDebenResponder({ proponente: 'client', elegidos: ['a', 'b'], duenoId: 'd' })).toEqual(['a', 'b']);
  });
  it('si pide quien trabaja, responde quien contrató (aunque haya más personas elegidas)', () => {
    expect(quienesDebenResponder({ proponente: 'worker', elegidos: ['a', 'b'], duenoId: 'd' })).toEqual(['d']);
  });
  it('no cuenta repetidos ni a quien contrató entre las elegidas', () => {
    expect(quienesDebenResponder({ proponente: 'client', elegidos: ['a', 'a', 'd'], duenoId: 'd' })).toEqual(['a']);
  });
});

describe('camposQueCambian', () => {
  const antes = { title: 'Pintar el living', description: 'Dos manos', dueDate: '2026-12-10T15:00:00.000Z' };
  it('solo lo que cambia de verdad: lo igual (con espacios de más) no cuenta', () => {
    expect(camposQueCambian(antes, { title: '  Pintar el living ', description: 'Dos manos' })).toEqual([]);
    expect(camposQueCambian(antes, { title: 'Pintar el comedor' }).map((c) => c.campo)).toEqual(['title']);
  });
  it('lo que no se pide no se toca', () => {
    expect(camposQueCambian(antes, {})).toEqual([]);
  });
  it('el día se compara por día argentino, no por la hora', () => {
    expect(camposQueCambian(antes, { dueDate: '2026-12-10T18:00:00.000Z' })).toEqual([]); // mismo día en Argentina
    expect(camposQueCambian(antes, { dueDate: '2026-12-11T15:00:00.000Z' })).toEqual([{ campo: 'dueDate', etiqueta: 'Día de entrega', de: '10/12/2026', a: '11/12/2026' }]);
  });
  it('sacar la descripción o el día es un cambio', () => {
    expect(camposQueCambian(antes, { description: null }).map((c) => c.campo)).toEqual(['description']);
    expect(camposQueCambian(antes, { dueDate: null })).toEqual([{ campo: 'dueDate', etiqueta: 'Día de entrega', de: '10/12/2026', a: 'sin día' }]);
  });
});

describe('cómo se cuenta cada cambio', () => {
  const cambio = (over: Partial<CambioDeTarea> = {}): CambioDeTarea => ({
    id: 'c1',
    tareaId: 't1',
    tipo: 'edit',
    estado: 'pending',
    quien: { id: 'd', nombre: 'Ana', rol: 'client' },
    el: '2026-12-03T12:00:00.000Z',
    antes: { title: 'Pintar el living', description: null, dueDate: null },
    despues: { title: 'Pintar el living dos manos' },
    motivo: null,
    deben: [{ id: 'a', nombre: 'Luis' }, { id: 'b', nombre: 'Marta' }],
    respuestas: [],
    resueltoEl: null,
    ...over,
  });

  it('la frase dice quién y qué', () => {
    expect(fraseDelCambio(cambio())).toBe('Ana (quien contrató) pidió cambiar la tarea «Pintar el living»');
    expect(fraseDelCambio(cambio({ tipo: 'delete', quien: { id: 'a', nombre: 'Luis', rol: 'worker' } }))).toBe('Luis (quien trabaja) pidió quitar la tarea «Pintar el living»');
  });
  it('un cambio directo se cuenta como hecho, no como pedido', () => {
    expect(fraseDelCambio(cambio({ estado: 'direct', deben: [] }))).toBe('Ana (quien contrató) cambió la tarea «Pintar el living»');
    expect(fraseDelCambio(cambio({ estado: 'direct', tipo: 'delete', deben: [] }))).toBe('Ana (quien contrató) quitó la tarea «Pintar el living»');
  });
  it('las líneas dicen qué cambia; quitar no tiene líneas', () => {
    expect(lineasDelCambio(cambio())).toEqual(['Título: «Pintar el living» → «Pintar el living dos manos»']);
    expect(lineasDelCambio(cambio({ tipo: 'delete', despues: null }))).toEqual([]);
  });
  it('el avance dice quién aceptó y a quién le falta', () => {
    expect(avanceDelPedido(cambio())).toBe('Falta Luis, Marta');
    expect(avanceDelPedido(cambio({ respuestas: [{ id: 'a', nombre: 'Luis', acepta: true, el: '2026-12-03T13:00:00.000Z' }] }))).toBe('Aceptó Luis · Falta Marta');
  });
  it('y cómo terminó', () => {
    const acepto = { id: 'a', nombre: 'Luis', acepta: true, el: '2026-12-03T13:00:00.000Z' };
    expect(avanceDelPedido(cambio({ estado: 'applied', respuestas: [acepto] }))).toBe('Aceptó Luis: ya se aplicó');
    expect(avanceDelPedido(cambio({ estado: 'rejected', respuestas: [{ ...acepto, acepta: false }] }))).toBe('Rechazó Luis');
    expect(avanceDelPedido(cambio({ estado: 'cancelled' }))).toBe('Retirado');
    expect(avanceDelPedido(cambio({ estado: 'direct', deben: [] }))).toBe('Hecho antes de contratar');
  });
});
