import { describe, it, expect } from '@jest/globals';
import {
  motivoParaNoAgregarTareas,
  sePuedenAgregarTareas,
  motivoParaNoMarcarTareas,
  sePuedenMarcarTareas,
  MOTIVO_TAREAS_SIN_EMPEZAR,
  requisitosNuevos,
  leerRequisitos,
  MOTIVO_LISTA_FIJADA_AL_CONTRATAR,
} from '../shared/jobs/listaDeTareas.js';

/**
 * La tabla de estados × «agregar tarea» (pedido del dueño, 2026-12-02): con contrato la lista queda fija. Es la misma función que usan el servidor y la pantalla.
 */
describe('motivoParaNoAgregarTareas: estados × agregar tarea', () => {
  it.each([
    ['draft', false],
    ['pending_payment', false],
    ['pending_approval', false],
    ['open', false],
    ['paused', false],
    ['rejected', false],
  ])('trabajo «%s» sin contrato: se puede', (estado, hayContrato) => {
    expect(motivoParaNoAgregarTareas({ estadoDelTrabajo: estado, hayContrato })).toBeNull();
    expect(sePuedenAgregarTareas({ estadoDelTrabajo: estado, hayContrato })).toBe(true);
  });

  it.each(['open', 'paused', 'in_progress', 'pending_approval'])('trabajo «%s» CON contrato: no se puede', (estado) => {
    expect(motivoParaNoAgregarTareas({ estadoDelTrabajo: estado, hayContrato: true })).toBe(MOTIVO_LISTA_FIJADA_AL_CONTRATAR);
  });

  it('un trabajo en curso no recibe tareas ni siquiera si por un error no figura el contrato', () => {
    expect(motivoParaNoAgregarTareas({ estadoDelTrabajo: 'in_progress', hayContrato: false })).toBe(MOTIVO_LISTA_FIJADA_AL_CONTRATAR);
  });

  it('terminado y cancelado tienen su propio motivo', () => {
    expect(motivoParaNoAgregarTareas({ estadoDelTrabajo: 'completed', hayContrato: true })).toMatch(/ya terminó/);
    expect(motivoParaNoAgregarTareas({ estadoDelTrabajo: 'cancelled', hayContrato: false })).toMatch(/cancelado/);
  });

  it('el motivo se dice en positivo y con qué hacer', () => {
    expect(MOTIVO_LISTA_FIJADA_AL_CONTRATAR).toMatch(/chat|otro trabajo/);
  });
});

describe('requisitosNuevos', () => {
  it('detecta lo que no estaba', () => {
    expect(requisitosNuevos(['A', 'B'], ['A', 'B', 'C'])).toEqual(['C']);
  });
  it('quitar no es sumar', () => {
    expect(requisitosNuevos(['A', 'B'], ['A'])).toEqual([]);
  });
  it('no distingue mayúsculas ni espacios de más', () => {
    expect(requisitosNuevos(['Sin telarañas'], ['  sin   TELARAÑAS '])).toEqual([]);
  });
  it('reescribir uno es sumar uno nuevo', () => {
    expect(requisitosNuevos(['Pisos limpios'], ['Pisos impecables'])).toEqual(['Pisos impecables']);
  });
  it('acepta el texto JSON de un formulario y descarta lo vacío o roto', () => {
    expect(requisitosNuevos(['A'], '["A","B"]')).toEqual(['B']);
    expect(leerRequisitos('no es json')).toEqual([]);
    expect(leerRequisitos(['', '  ', 'X'])).toEqual(['X']);
    expect(leerRequisitos(null)).toEqual([]);
  });
});

/**
 * Hallazgo 24 del informe UX (pedido del dueño, 2026-12-10: «se deben habilitar a edición cuando inicie el trabajo»): las tareas se marcan desde que el trabajo empieza.
 */
describe('motivoParaNoMarcarTareas: estados × marcar el avance', () => {
  it.each(['draft', 'pending_payment', 'pending_approval', 'open', 'paused'])('trabajo «%s» que no empezó: no se marca y dice cuándo se habilita', (estado) => {
    expect(motivoParaNoMarcarTareas({ estadoDelTrabajo: estado, empezo: false })).toBe(MOTIVO_TAREAS_SIN_EMPEZAR);
    expect(sePuedenMarcarTareas({ estadoDelTrabajo: estado, empezo: false })).toBe(false);
  });

  it.each(['in_progress', 'completed', 'paused', 'open'])('trabajo «%s» que ya empezó: se marca', (estado) => {
    expect(motivoParaNoMarcarTareas({ estadoDelTrabajo: estado, empezo: true })).toBeNull();
  });

  it('cancelado no se marca ni habiendo empezado, con su propio motivo', () => {
    expect(motivoParaNoMarcarTareas({ estadoDelTrabajo: 'cancelled', empezo: true })).toMatch(/cancelado/);
  });

  it('el motivo se dice en positivo: cuándo se habilita', () => {
    expect(MOTIVO_TAREAS_SIN_EMPEZAR).toMatch(/cuando arranque se habilitan/);
    expect(MOTIVO_TAREAS_SIN_EMPEZAR).not.toMatch(/no se puede|prohibido/i);
  });
});
