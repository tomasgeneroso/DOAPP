import { describe, it, expect } from '@jest/globals';
import {
  motivoParaNoAgregarTareas,
  sePuedenAgregarTareas,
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
