import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  AVISO_DEL_INICIO_PARA_QUIEN_CONTRATA,
  AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA,
  DESCRIPCION_DEL_EMPAREJAMIENTO,
  MINUTOS_DE_ESPERA_PARA_EMPEZAR,
  momentoEnQueEmpiezaSolo,
  yaSeDaPorIniciado,
} from '../shared/contratos/inicioYFinDelContrato.js';
import { POLITICAS } from '../shared/constants/policies.js';

/**
 * Cómo empieza y termina un contrato (regla del dueño, 2026-12-04): el emparejamiento es opcional y se aconseja; sin él, el trabajo se da por iniciado 10 minutos después
 * de la hora de inicio y por terminado al llegar la fecha de fin. Las dos partes lo leen ANTES de contratar. «Verificar garantía» no arranca contratos antes de su fecha.
 */
const leer = (ruta: string) => readFileSync(join(process.cwd(), ruta), 'utf8').replace(/\r\n/g, '\n');
const MIN = 60_000;

describe('cuándo se da por iniciado un contrato', () => {
  it('son 10 minutos y salen de las políticas (una sola copia del número)', () => {
    expect(POLITICAS.INICIO_AUTOMATICO_MINUTOS).toBe(10);
    expect(MINUTOS_DE_ESPERA_PARA_EMPEZAR).toBe(POLITICAS.INICIO_AUTOMATICO_MINUTOS);
  });

  it('un contrato creado antes de su hora de inicio empieza 10 minutos después de esa hora', () => {
    const inicio = new Date('2031-03-10T15:00:00.000Z');
    const creado = new Date('2031-03-08T09:00:00.000Z');
    expect(momentoEnQueEmpiezaSolo(inicio, creado).toISOString()).toBe('2031-03-10T15:10:00.000Z');
    expect(momentoEnQueEmpiezaSolo(inicio.toISOString(), creado.toISOString()).toISOString()).toBe('2031-03-10T15:10:00.000Z');
    expect(momentoEnQueEmpiezaSolo(inicio).toISOString()).toBe('2031-03-10T15:10:00.000Z');
  });

  it('un contrato creado DESPUÉS de su hora de inicio empieza cuando se creó (sin esperar los 10 minutos)', () => {
    const inicio = new Date('2031-03-10T15:00:00.000Z');
    const creado = new Date('2031-03-10T15:03:00.000Z');
    expect(momentoEnQueEmpiezaSolo(inicio, creado).toISOString()).toBe(creado.toISOString());
  });

  it('antes de los 10 minutos no, a los 10 justos sí', () => {
    const inicio = new Date('2031-03-10T15:00:00.000Z');
    const creado = new Date('2031-03-01T00:00:00.000Z');
    expect(yaSeDaPorIniciado(inicio, creado, new Date(inicio.getTime() - MIN))).toBe(false);
    expect(yaSeDaPorIniciado(inicio, creado, inicio)).toBe(false);
    expect(yaSeDaPorIniciado(inicio, creado, new Date(inicio.getTime() + 9 * MIN + 59_000))).toBe(false);
    expect(yaSeDaPorIniciado(inicio, creado, new Date(inicio.getTime() + 10 * MIN))).toBe(true);
    expect(yaSeDaPorIniciado(inicio, creado, new Date(inicio.getTime() + 3 * 60 * MIN))).toBe(true);
  });
});

describe('lo que leen las dos partes antes de contratar', () => {
  it('quien contrata: se le aconseja el emparejamiento, se le dice que es opcional, los 10 minutos y que se termina en la fecha de fin', () => {
    const t = AVISO_DEL_INICIO_PARA_QUIEN_CONTRATA;
    expect(t).toMatch(/recomendamos/i);
    expect(t).toMatch(/emparejamiento/);
    expect(t).toMatch(/opcional/);
    expect(t).toContain('10 minutos');
    expect(t).toMatch(/fecha de fin/);
    expect(t).toMatch(/reclamo/);
    expect(t).toMatch(/la otra parte lo tiene que aceptar/);
  });

  it('quien trabaja: lo mismo, y que la fecha solo se mueve si acepta', () => {
    const t = AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA;
    expect(t).toMatch(/emparejamiento/);
    expect(t).toMatch(/opcional/);
    expect(t).toContain('10 minutos');
    expect(t).toMatch(/fecha de fin/);
    expect(t).toMatch(/solo se mueve si aceptás/);
  });

  it('la sección del código ya no dice que sea una puerta para empezar', () => {
    expect(DESCRIPCION_DEL_EMPAREJAMIENTO).toMatch(/opcional/);
    expect(DESCRIPCION_DEL_EMPAREJAMIENTO).toContain('10 minutos');
    for (const ruta of ['client/pages/ContractDetail.tsx', 'mobile/components/EmparejamientoDelContrato.tsx']) {
      expect(leer(ruta)).not.toMatch(/Both parties must confirm the code to start|Las dos partes confirman el código para empezar el trabajo/);
    }
  });

  // Cada pantalla donde alguien elige, se postula o acepta lo muestra (donde ya va el aviso de las fotos, T&C 6.8).
  const PANTALLAS: Array<[string, string]> = [
    ['client/components/jobDetail/SelectWorkerConfirmModal.tsx', 'AVISO_DEL_INICIO_PARA_QUIEN_CONTRATA'],
    ['client/pages/ProposalDetail.tsx', 'AVISO_DEL_INICIO_PARA_QUIEN_CONTRATA'],
    ['client/pages/JobApplicationSummary.tsx', 'AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA'],
    ['client/pages/ContractDetail.tsx', 'AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA'],
    ['mobile/app/proposals/[id].tsx', 'AVISO_DEL_INICIO_PARA_QUIEN_CONTRATA'],
    ['mobile/app/job/apply/[id].tsx', 'AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA'],
    ['mobile/components/EmparejamientoDelContrato.tsx', 'AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA'],
  ];
  it.each(PANTALLAS)('%s muestra el aviso (%s)', (ruta, constante) => {
    const fuente = leer(ruta);
    // Se importa y se usa fuera de la línea del import.
    expect(fuente).toMatch(new RegExp(`import \\{[^}]*\\b${constante}\\b[^}]*\\} from ['"][./]*shared/contratos/inicioYFinDelContrato['"]`));
    expect(fuente.split(constante).length - 1).toBeGreaterThanOrEqual(2);
  });

  it('en todo lugar donde ya se avisa de las fotos al contratar, también se avisa del inicio (no queda una pantalla afuera)', () => {
    const conFotos = ['client/components/jobDetail/SelectWorkerConfirmModal.tsx', 'client/pages/JobApplicationSummary.tsx', 'client/pages/ProposalDetail.tsx', 'mobile/app/job/apply/[id].tsx', 'mobile/app/proposals/[id].tsx'];
    for (const ruta of conFotos) {
      const f = leer(ruta);
      expect(f).toContain('AVISO_DE_FOTOS_AL_CONTRATAR');
      expect(f).toContain('inicioYFinDelContrato');
    }
  });
});

describe('«verificar garantía» no arranca contratos antes de su fecha', () => {
  const pagos = leer('server/routes/admin/payments.ts');
  const trozo = pagos.slice(pagos.indexOf('router.post("/:paymentId/verify-escrow"'), pagos.indexOf('router.post("/:paymentId/confirm-for-payout"'));

  it('la ruta ya no escribe «en curso» en el contrato: lo empieza el ciclo del contrato, con sus controles', () => {
    expect(trozo.length).toBeGreaterThan(500);
    expect(trozo).not.toMatch(/contract\.status\s*=\s*['"]in_progress['"]/);
    expect(trozo).toContain('iniciarContratosQueLlegaronASuHora');
  });

  it('el aviso a quien trabaja ya no dice «podés empezar» a quien todavía no puede', () => {
    expect(trozo).not.toMatch(/Puedes comenzar a trabajar/);
  });
});

describe('el ciclo del contrato espera los minutos', () => {
  it('el servicio usa la misma función que las pantallas', () => {
    const f = leer('server/services/cicloDelContrato.ts');
    expect(f).toContain("from '../../shared/contratos/inicioYFinDelContrato.js'");
    expect(f).toContain('momentoEnQueEmpiezaSolo(');
  });
  it('la pantalla del trabajo no dice que algo anda mal durante la espera', () => {
    const f = leer('client/pages/JobDetail.tsx');
    expect(f).toContain('yaSeDaPorIniciado(job.startDate');
    expect(f).not.toMatch(/const horaDeInicioPaso = !!job\.startDate && new Date\(job\.startDate\) <= new Date\(\)/);
  });
});
