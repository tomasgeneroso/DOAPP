import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { bloqueoDelPresupuesto, reglasDelPresupuestoAntesDePagar } from '../shared/jobs/cambioDePresupuesto.js';
import { POLITICAS } from '../shared/constants/policies.js';

/** Lo que se le dice a quien publica antes de pagar tiene que ser lo mismo que hace cumplir el servidor. */
const AHORA = new Date('2026-12-01T12:00:00Z');
const en = (horas: number) => new Date(AHORA.getTime() + horas * 3_600_000).toISOString();
const HORAS = POLITICAS.CAMBIO_DE_PRESUPUESTO_HASTA_HORAS_ANTES;
const texto = reglasDelPresupuestoAntesDePagar({ startDate: en(200) }, AHORA).reglas.map((r) => `${r.cuando}: ${r.que}`).join('\n');
const puede = (d: Record<string, unknown>) => bloqueoDelPresupuesto({ status: 'open', publicationPaid: true, hayAlguienElegido: false, startDate: en(200), ...d } as any, AHORA) === null;

describe('reglas del presupuesto en el resumen previo al pago', () => {
  it('el plazo sin nadie elegido es el de la política, y con alguien elegido no hay límite de horas: igual que el servidor', () => {
    expect(texto).toContain(`Publicado y sin nadie elegido: Se puede hasta ${HORAS} horas antes del inicio.`);
    expect([puede({ startDate: en(HORAS + 1) }), puede({ startDate: en(HORAS - 1) })]).toEqual([true, false]);
    expect(texto).toMatch(/Con alguien ya elegido: .*todas las personas elegidas.*no hay límite de horas/);
    expect(puede({ hayAlguienElegido: true, startDate: en(-5) })).toBe(true);
  });

  it('dice cuándo hay que esperar y cuándo el precio queda fijo, y el servidor frena esos mismos casos', () => {
    expect(texto).toMatch(/pago en revisión.*Hay que esperar/);
    expect(texto).toMatch(/Trabajo terminado, cancelado, en confirmación, con un reclamo o con una cancelación pedida: El precio queda fijo/);
    for (const caso of [{ pagoEnRevision: true }, { status: 'pending_approval' }, { status: 'completed' }, { status: 'cancelled' }, { hayAlguienElegido: true, elTrabajoSeEstaCerrando: true }]) {
      expect([caso, puede(caso)]).toEqual([caso, false]);
    }
  });

  it('avisa aparte solo cuando el inicio ya está dentro del plazo', () => {
    expect(reglasDelPresupuestoAntesDePagar({ startDate: en(HORAS + 1) }, AHORA).atencion).toBeNull();
    expect(reglasDelPresupuestoAntesDePagar({ startDate: en(HORAS - 1) }, AHORA).atencion).toContain(`menos de ${HORAS} horas`);
    for (const sinFecha of [undefined, null, '', 'cualquier cosa']) expect(reglasDelPresupuestoAntesDePagar({ startDate: sinFecha as any }, AHORA).atencion).toBeNull();
  });

  it('el resumen previo al pago de la web y el de la app lo muestran', () => {
    expect(readFileSync('client/pages/JobPayment.tsx', 'utf8')).toContain('<ReglasDelPresupuesto startDate={job.startDate} />');
    expect(readFileSync('mobile/app/job/payment/[id].tsx', 'utf8')).toContain('<ReglasDelPresupuesto startDate={job.startDate} />');
    for (const f of ['client/components/jobs/ReglasDelPresupuesto.tsx', 'mobile/components/ReglasDelPresupuesto.tsx']) {
      expect(readFileSync(f, 'utf8')).toContain('reglasDelPresupuestoAntesDePagar');
    }
  });
});
