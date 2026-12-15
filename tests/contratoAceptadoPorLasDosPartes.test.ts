import { describe, it, expect } from '@jest/globals';
import { contratoAceptadoPorLasDosPartes } from '../shared/contratos/aceptacion.js';

/**
 * Hallazgo 25 (regresión 2026-12-15): un contrato nace «pendiente» con las dos aceptaciones ya dadas,
 * así que «aceptado por las dos partes» no puede depender sólo del estado «accepted».
 */
describe('contratoAceptadoPorLasDosPartes', () => {
  it('cuenta el contrato recién nacido: pendiente con las dos aceptaciones', () => {
    expect(contratoAceptadoPorLasDosPartes({ status: 'pending', termsAcceptedByClient: true, termsAcceptedByDoer: true })).toBe(true);
    expect(contratoAceptadoPorLasDosPartes({ status: 'ready', termsAcceptedByClient: true, termsAcceptedByDoer: true })).toBe(true);
  });
  it('cuenta los estados ya aceptados aunque no traigan las banderas', () => {
    expect(contratoAceptadoPorLasDosPartes({ status: 'accepted' })).toBe(true);
    expect(contratoAceptadoPorLasDosPartes({ status: 'in_progress' })).toBe(true);
  });
  it('no cuenta si falta una aceptación', () => {
    expect(contratoAceptadoPorLasDosPartes({ status: 'pending', termsAcceptedByClient: true, termsAcceptedByDoer: false })).toBe(false);
    expect(contratoAceptadoPorLasDosPartes({ status: 'pending', termsAcceptedByClient: false, termsAcceptedByDoer: true })).toBe(false);
    expect(contratoAceptadoPorLasDosPartes({ status: 'pending' })).toBe(false);
  });
  it('no cuenta contratos cerrados, cancelados o rechazados aunque tengan las dos aceptaciones', () => {
    for (const status of ['cancelled', 'rejected', 'completed', 'disputed', 'awaiting_confirmation'])
      expect(contratoAceptadoPorLasDosPartes({ status, termsAcceptedByClient: true, termsAcceptedByDoer: true })).toBe(false);
  });
  it('tolera nada', () => {
    expect(contratoAceptadoPorLasDosPartes(null)).toBe(false);
    expect(contratoAceptadoPorLasDosPartes(undefined)).toBe(false);
  });
});
