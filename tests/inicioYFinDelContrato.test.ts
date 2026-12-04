import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  AVISO_DE_EMPEZAR_ANTES,
  AVISO_DE_FINALIZAR_ANTES,
  AVISO_DEL_INICIO_PARA_QUIEN_CONTRATA,
  AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA,
  DESCRIPCION_DEL_EMPAREJAMIENTO,
  MINUTOS_DE_ESPERA_PARA_EMPEZAR,
  MINUTOS_PARA_EMPEZAR_ANTES,
  laHoraDeInicioYaPaso,
  momentoDesdeElQueSePuedeEmpezarAntes,
  momentoEnQueEmpiezaSolo,
  sePuedeEmpezarAntes,
  terminaAntesDeLaHora,
  textoDeTerminar,
  yaSeDaPorIniciado,
} from '../shared/contratos/inicioYFinDelContrato.js';
import { POLITICAS } from '../shared/constants/policies.js';

/**
 * Cómo empieza y termina un contrato (reglas del dueño, 2026-12-04 y 2026-12-05):
 *  - sin emparejamiento, el trabajo se da por iniciado 10 minutos después de la hora de inicio y por terminado al llegar la fecha de fin;
 *  - con emparejamiento (o «Empezar el trabajo antes») empieza cuando las dos partes lo confirman, desde unos minutos antes de la hora de inicio;
 *  - «Finalizar antes» = terminar antes de la hora de fin con la confirmación de las dos partes;
 *  - no se contrata con la hora de inicio ya pasada;
 *  - «verificar garantía» no arranca contratos antes de su fecha.
 */
const leer = (ruta: string) => readFileSync(join(process.cwd(), ruta), 'utf8').replace(/\r\n/g, '\n');
const MIN = 60_000;

describe('cuándo se da por iniciado un contrato', () => {
  it('son 10 minutos y salen de las políticas (una sola copia del número)', () => {
    expect(POLITICAS.INICIO_AUTOMATICO_MINUTOS).toBe(10);
    expect(MINUTOS_DE_ESPERA_PARA_EMPEZAR).toBe(POLITICAS.INICIO_AUTOMATICO_MINUTOS);
  });

  it('empieza 10 minutos después de la hora de inicio (acepta fecha o texto)', () => {
    const inicio = new Date('2031-03-10T15:00:00.000Z');
    expect(momentoEnQueEmpiezaSolo(inicio).toISOString()).toBe('2031-03-10T15:10:00.000Z');
    expect(momentoEnQueEmpiezaSolo(inicio.toISOString()).toISOString()).toBe('2031-03-10T15:10:00.000Z');
  });

  it('antes de los 10 minutos no, a los 10 justos sí', () => {
    const inicio = new Date('2031-03-10T15:00:00.000Z');
    expect(yaSeDaPorIniciado(inicio, new Date(inicio.getTime() - MIN))).toBe(false);
    expect(yaSeDaPorIniciado(inicio, inicio)).toBe(false);
    expect(yaSeDaPorIniciado(inicio, new Date(inicio.getTime() + 9 * MIN + 59_000))).toBe(false);
    expect(yaSeDaPorIniciado(inicio, new Date(inicio.getTime() + 10 * MIN))).toBe(true);
    expect(yaSeDaPorIniciado(inicio, new Date(inicio.getTime() + 3 * 60 * MIN))).toBe(true);
  });
});

describe('«Empezar el trabajo antes»: la ventana', () => {
  it('sale de las políticas (una sola copia del número) y es mayor que la espera de los 10 minutos', () => {
    expect(MINUTOS_PARA_EMPEZAR_ANTES).toBe(POLITICAS.EMPEZAR_ANTES_MINUTOS);
    expect(MINUTOS_PARA_EMPEZAR_ANTES).toBeGreaterThanOrEqual(10);
  });

  it('se habilita desde esos minutos antes de la hora de inicio y no antes', () => {
    const inicio = new Date('2031-03-10T15:00:00.000Z');
    expect(momentoDesdeElQueSePuedeEmpezarAntes(inicio).getTime()).toBe(inicio.getTime() - MINUTOS_PARA_EMPEZAR_ANTES * MIN);
    expect(sePuedeEmpezarAntes(inicio, new Date(inicio.getTime() - 24 * 60 * MIN))).toBe(false);
    expect(sePuedeEmpezarAntes(inicio, new Date(inicio.getTime() - (MINUTOS_PARA_EMPEZAR_ANTES + 1) * MIN))).toBe(false);
    expect(sePuedeEmpezarAntes(inicio, new Date(inicio.getTime() - MINUTOS_PARA_EMPEZAR_ANTES * MIN))).toBe(true);
    expect(sePuedeEmpezarAntes(inicio, new Date(inicio.getTime() - 10 * MIN))).toBe(true);
    expect(sePuedeEmpezarAntes(inicio, inicio)).toBe(true);
  });
});

describe('«Finalizar antes»', () => {
  it('es terminar antes de la hora de fin; a la hora de fin o después ya no; sin fecha de fin tampoco', () => {
    const fin = new Date('2031-03-10T18:00:00.000Z');
    expect(terminaAntesDeLaHora(fin, new Date(fin.getTime() - MIN))).toBe(true);
    expect(terminaAntesDeLaHora(fin, fin)).toBe(false);
    expect(terminaAntesDeLaHora(fin, new Date(fin.getTime() + MIN))).toBe(false);
    expect(terminaAntesDeLaHora(null)).toBe(false);
    expect(terminaAntesDeLaHora(undefined)).toBe(false);
  });

  it('el botón dice «Finalizar antes» antes de la hora y conserva «Completé el trabajo» después', () => {
    expect(textoDeTerminar(true, true)).toMatch(/^Finalizar antes/);
    expect(textoDeTerminar(false, true)).toMatch(/^Finalizar antes/);
    expect(textoDeTerminar(true, false)).toBe('Completé el trabajo');
    expect(textoDeTerminar(false, false)).toBe('El trabajo está terminado: confirmar');
  });

  it('el aviso dice que las dos partes tienen que confirmar y que termina a la hora pactada si no', () => {
    expect(AVISO_DE_FINALIZAR_ANTES).toMatch(/las dos partes tienen que confirmar/);
    expect(AVISO_DE_FINALIZAR_ANTES).toMatch(/hora de fin pactada/);
  });
});

describe('no se contrata con la hora de inicio pasada', () => {
  it('la regla compartida: pasada es pasada; sin fecha no hay hora que pasar', () => {
    const ahora = new Date('2031-03-10T15:00:00.000Z');
    expect(laHoraDeInicioYaPaso(new Date(ahora.getTime() - MIN), ahora)).toBe(true);
    expect(laHoraDeInicioYaPaso(ahora, ahora)).toBe(true);
    expect(laHoraDeInicioYaPaso(new Date(ahora.getTime() + MIN), ahora)).toBe(false);
    expect(laHoraDeInicioYaPaso(null, ahora)).toBe(false);
    expect(laHoraDeInicioYaPaso(undefined, ahora)).toBe(false);
  });

  it('la puerta única de contratar la frena (salvo el script de reparación) y la tarea automática no la cuenta como falla', () => {
    const f = leer('server/services/contratacion.ts');
    expect(f).toContain("'HORA_DE_INICIO_PASADA'");
    expect(f).toMatch(/!p\.reparacion && laHoraDeInicioYaPaso\(job\.startDate\)/);
    expect(leer('server/jobs/autoSelectWorker.ts')).toContain("error.code === 'HORA_DE_INICIO_PASADA'");
  });
});

describe('lo que leen las dos partes antes de contratar', () => {
  it('quien contrata: se le aconseja el emparejamiento, es opcional, los 10 minutos, empezar y finalizar antes, la fecha de fin', () => {
    const t = AVISO_DEL_INICIO_PARA_QUIEN_CONTRATA;
    expect(t).toMatch(/recomendamos/i);
    expect(t).toMatch(/emparejamiento/);
    expect(t).toMatch(/opcional/);
    expect(t).toContain('10 minutos');
    expect(t).toMatch(/Empezar el trabajo antes/);
    expect(t).toMatch(/Finalizar antes/);
    expect(t).toMatch(/hora de fin pactada/);
    expect(t).toMatch(/reclamo/);
    expect(t).toMatch(/la otra parte lo tiene que aceptar/);
  });

  it('quien trabaja: lo mismo, y que la fecha solo se mueve si acepta', () => {
    const t = AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA;
    expect(t).toMatch(/emparejamiento/);
    expect(t).toMatch(/opcional/);
    expect(t).toContain('10 minutos');
    expect(t).toMatch(/Empezar el trabajo antes/);
    expect(t).toMatch(/Finalizar antes/);
    expect(t).toMatch(/hora de fin pactada/);
    expect(t).toMatch(/solo se mueve si aceptás/);
  });

  it('el aviso del botón de empezar dice que cambia nada más y que termina a la misma hora', () => {
    expect(AVISO_DE_EMPEZAR_ANTES).toMatch(/las dos partes/);
    expect(AVISO_DE_EMPEZAR_ANTES).toMatch(/termina a la misma hora/);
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

describe('las dos puertas manuales para empezar piden lo mismo que el ciclo automático', () => {
  const rutas = leer('server/routes/contracts.ts');
  const trozo = (desde: string, hasta: string) => rutas.slice(rutas.indexOf(desde), rutas.indexOf(hasta));

  it('emparejarse con el código: la hora, la plata asegurada y ningún pedido abierto', () => {
    const t = trozo('router.post("/:id/confirm-pairing"', 'router.post("/:id/force-start-pairing"');
    expect(t.length).toBeGreaterThan(500);
    expect(t).toContain('motivoParaNoEmpezarAntes(contract)');
  });

  it('«Empezar el trabajo antes» (inicio sin código): lo mismo', () => {
    const t = trozo('router.post("/:id/force-start-pairing"', '// Modify contract price');
    expect(t.length).toBeGreaterThan(500);
    expect(t).toContain('motivoParaNoEmpezarAntes(contract)');
  });

  it('el servicio compara la ventana, el trabajo activo, la plata y los pedidos abiertos', () => {
    const f = leer('server/services/cicloDelContrato.ts');
    const t = f.slice(f.indexOf('export async function motivoParaNoEmpezarAntes'), f.indexOf('const avisar ='));
    for (const codigo of ['TODAVIA_NO_SE_PUEDE_EMPEZAR', 'TRABAJO_NO_ACTIVO', 'PLATA_SIN_ASEGURAR', 'EQUIPO_INCOMPLETO', 'HAY_UN_PEDIDO_ABIERTO']) expect(t).toContain(codigo);
  });

  it('web y app ofrecen el botón «Empezar el trabajo antes» y «Finalizar antes»', () => {
    const web = leer('client/pages/ContractDetail.tsx');
    expect(web).toContain('data-testid="boton-empezar-antes"');
    expect(web).toContain('textoDeTerminar(isDoer, true)');
    expect(leer('client/components/jobs/WorkInProgress.tsx')).toContain('textoDeTerminar(true, terminaAntesDeLaHora(');
    expect(leer('mobile/components/EmparejamientoDelContrato.tsx')).toContain('testID="boton-empezar-antes"');
    expect(leer('mobile/app/contracts/[id].tsx')).toContain("'Finalizar antes'");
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
  it('el servicio usa la misma función que las pantallas, sin el caso «creado tarde» (ya no se crea)', () => {
    const f = leer('server/services/cicloDelContrato.ts');
    expect(f).toContain("from '../../shared/contratos/inicioYFinDelContrato.js'");
    expect(f).toContain('momentoEnQueEmpiezaSolo(contrato.startDate)');
  });
  it('la pantalla del trabajo no dice que algo anda mal durante la espera', () => {
    const f = leer('client/pages/JobDetail.tsx');
    expect(f).toContain('yaSeDaPorIniciado(job.startDate)');
    expect(f).not.toMatch(/const horaDeInicioPaso = !!job\.startDate && new Date\(job\.startDate\) <= new Date\(\)/);
  });
});
