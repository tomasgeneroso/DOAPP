import { describe, it, expect } from '@jest/globals';
import { correspondeLaTareaDeMatricula, esProfesionRegulada } from '../shared/perfil/profesionesReguladas';

describe('la tarea «Datos de matrícula»', () => {
  it('no aparece para Limpieza, Pintor ni Jardinero (adenda de QA, 2026-12-23)', () => {
    for (const profession of ['limpieza', 'pintor', 'jardinero', 'otro']) expect(correspondeLaTareaDeMatricula({ profession })).toBe(false);
  });
  it('aparece para las profesiones que la piden', () => {
    expect(correspondeLaTareaDeMatricula({ profession: 'gasista' })).toBe(true);
    expect(esProfesionRegulada('electricista')).toBe(true);
  });
  it('si ya empezó a cargarla, sigue para que pueda completarla', () => {
    expect(correspondeLaTareaDeMatricula({ profession: 'limpieza', licenseNumber: 'A-1' })).toBe(true);
  });
});
