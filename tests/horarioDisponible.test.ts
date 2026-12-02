import { describe, it, expect } from '@jest/globals';
import { tramosValidos, horarioPorDia, horarioParaElPerfilPublico } from '../shared/perfil/horarioDisponible.js';

/** El horario disponible de un perfil (pedido del dueño, 2026-12-02): solo tramos válidos, de lunes a domingo, y nada si es privado. */
describe('tramosValidos', () => {
  it('descarta lo mal formado, lo repetido y lo que termina antes de empezar', () => {
    const crudo = [
      { day: 1, start: '09:00', end: '13:00' },
      { day: 1, start: '09:00', end: '13:00' }, // repetido
      { day: 7, start: '09:00', end: '13:00' }, // no hay día 7
      { day: 2, start: '9:00', end: '13:00' }, // sin cero adelante
      { day: 3, start: '14:00', end: '10:00' }, // termina antes
      { day: 4, start: '10:00', end: '10:00' }, // sin duración
      { day: 5, start: '24:00', end: '25:00' },
      { day: 'x', start: '10:00', end: '11:00' },
      null,
      { day: 6, start: '08:30', end: '12:00' },
    ];
    expect(tramosValidos(crudo)).toEqual([
      { day: 1, start: '09:00', end: '13:00' },
      { day: 6, start: '08:30', end: '12:00' },
    ]);
  });
  it('lo que no es una lista no da nada', () => {
    for (const v of [undefined, null, 'lunes', 42, {}]) expect(tramosValidos(v)).toEqual([]);
  });
});

describe('horarioPorDia', () => {
  it('va de lunes a domingo (no de domingo a sábado) y ordena los tramos de cada día', () => {
    const r = horarioPorDia([
      { day: 0, start: '10:00', end: '12:00' },
      { day: 1, start: '15:00', end: '18:00' },
      { day: 1, start: '09:00', end: '13:00' },
      { day: 6, start: '09:00', end: '11:00' },
    ]);
    expect(r.map((d) => d.nombre)).toEqual(['Lunes', 'Sábado', 'Domingo']);
    expect(r[0].tramos).toEqual([{ desde: '09:00', hasta: '13:00' }, { desde: '15:00', hasta: '18:00' }]);
  });
  it('un día sin tramos no figura', () => {
    expect(horarioPorDia([{ day: 3, start: '09:00', end: '12:00' }]).map((d) => d.nombre)).toEqual(['Miércoles']);
    expect(horarioPorDia([])).toEqual([]);
  });
});

describe('horarioParaElPerfilPublico', () => {
  const usuario = (over: Record<string, unknown>) => ({
    isAvailabilityPublic: true,
    availabilitySchedule: { slots: [{ day: 1, start: '09:00', end: '13:00' }], exceptions: [{ date: '2026-12-24', available: false, reason: 'Operación de mi mamá' }] },
    ...over,
  });
  it('privado: no sale nada del horario', () => {
    expect(horarioParaElPerfilPublico(usuario({ isAvailabilityPublic: false }))).toEqual({ isAvailabilityPublic: false });
    expect(horarioParaElPerfilPublico(usuario({ isAvailabilityPublic: undefined }))).toEqual({ isAvailabilityPublic: false });
  });
  it('público: solo los tramos, con la zona horaria; las excepciones (y sus motivos) no salen', () => {
    const r = horarioParaElPerfilPublico(usuario({}));
    expect(r).toEqual({ isAvailabilityPublic: true, availabilitySchedule: { timezone: 'America/Argentina/Buenos_Aires', slots: [{ day: 1, start: '09:00', end: '13:00' }] } });
    expect(JSON.stringify(r)).not.toMatch(/Operación|exceptions|reason/);
  });
});
