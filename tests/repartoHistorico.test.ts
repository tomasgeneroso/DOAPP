import { describe, it, expect } from '@jest/globals';
import { equipoEnFormacion, textoDelRepartoAplicado, textoDeLaPublicacionSiEmpiezaConMenos } from '../shared/jobs/plazasSinCubrir';

/** Informe QA 006, QA-006-07: B4163, completado antes de la regla del 100 %, mostraba la regla nueva en vez de lo pactado. */
describe('reparto de un equipo ya cerrado (QA-006-07)', () => {
  it('B4163: 1 de 2, contrato de $7.500 sobre $15.000 — se dice lo pactado y no «cobra el 100 %»', () => {
    const t = textoDelRepartoAplicado({ lugares: 2, presupuesto: 15000, montos: [7500] });
    expect(t).toBe('Se contrató con 1 de 2: el contrato pactó $7.500,00, sobre un presupuesto de $15.000,00. $7.500,00 no forman parte de ningún contrato.');
    expect(t).not.toContain('100 %');
  });

  it('equipo completo: la suma cierra con el presupuesto y no habla de plazas sin cubrir', () => {
    expect(textoDelRepartoAplicado({ lugares: 2, presupuesto: 15000, montos: [7500, 7500] })).toBe(
      'Se contrató con 2 de 2: los contratos pactaron $7.500,00 cada uno (suma $15.000,00), sobre un presupuesto de $15.000,00.',
    );
    expect(textoDelRepartoAplicado({ lugares: 3, presupuesto: 9000, montos: [5000, 4000] })).toContain('$5.000,00 + $4.000,00');
  });

  it('la regla vigente se explica solo mientras el equipo se arma', () => {
    for (const e of ['open', 'pending_approval', 'paused', 'suspended']) expect(equipoEnFormacion(e)).toBe(true);
    for (const e of ['in_progress', 'completed', 'cancelled']) expect(equipoEnFormacion(e)).toBe(false);
    // Para los equipos nuevos, la regla aprobada el 10/12 sigue igual.
    expect(textoDeLaPublicacionSiEmpiezaConMenos(2)).toContain('100 %');
  });
});
