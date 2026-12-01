import { describe, it, expect } from '@jest/globals';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { incoherenciasDelTrabajo, sePuedeDarPorTerminado, puedeArrancarElTrabajo, INCOHERENCIAS } from '../shared/jobs/coherenciaDeEstados';

/**
 * Contratar cambia tres cosas a la vez (postulación, trabajo y contrato). Cuando cada ruta lo hacía a su manera, una dejaba a la persona
 * «elegida» sin contrato (c713daeb, 30/11). Esta guarda no deja abrir otra puerta: todo pasa por server/services/contratacion.ts.
 */

const raiz = process.cwd();
const archivos = (carpeta: string): string[] =>
  readdirSync(join(raiz, carpeta), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (['node_modules', 'scripts', '__tests__', 'dist'].includes(e.name) ? [] : archivos(`${carpeta}/${e.name}`)) : /\.tsx?$/.test(e.name) ? [`${carpeta}/${e.name}`] : [],
  );
const PUERTA = 'server/services/contratacion.ts';
const servidor = archivos('server').filter((f) => f !== PUERTA && !f.startsWith('server/models/'));
const buscar = (lista: string[], patron: RegExp): string[] =>
  lista.flatMap((f) =>
    readFileSync(join(raiz, f), 'utf8')
      .split(/\r?\n/)
      .filter((linea) => patron.test(linea) && !/^\s*(\/\/|\*|\/\*)/.test(linea))
      .map((linea) => `${f} :: ${linea.trim()}`),
  );

/** La otra forma de escribir lo mismo: `job.update({ doerId })`, `Job.update({ selectedWorkers: … }, …)`, `job.set(…)`, `Job.create(…)`. */
const escriturasEnObjeto = (codigo: string): string[] => {
  const llamada = /(?:\bJob|\bjob\w*|\btrabajo\w*|\(\s*job\w*\s+as\s+any\s*\))\s*(?:as\s+any\s*)?[)!?]*\s*\.\s*(?:update|set|create|upsert)\s*\(/g;
  const halladas: string[] = [];
  for (const m of codigo.matchAll(llamada)) {
    let i = (m.index ?? 0) + m[0].length;
    while (/\s/.test(codigo[i])) i++;
    let cuerpo: string;
    if (codigo[i] === '{') {
      let abiertas = 0;
      let j = i;
      for (; j < codigo.length; j++) {
        if (codigo[j] === '{') abiertas++;
        else if (codigo[j] === '}' && --abiertas === 0) break;
      }
      cuerpo = codigo.slice(i, j + 1);
    } else cuerpo = codigo.slice(i, codigo.indexOf(')', i) + 1);
    if (/\b(doerId|selectedWorkers)\b/.test(cuerpo)) halladas.push(cuerpo.replace(/\s+/g, ' '));
  }
  return halladas;
};

describe('una sola puerta para contratar', () => {
  it('tampoco se anota a un elegido escribiendo un objeto (update, set, create)', () => {
    const PERMITIDAS = [
      // La reparación que reabre un trabajo: QUITA al elegido.
      "server/services/reparacionDeEstados.ts :: { status: 'open', doerId: null, selectedWorkers: [], workerAllocations: [], allocatedTotal: 0, remainingBudget: Number(job.price) }",
    ];
    const halladas = servidor.flatMap((f) => escriturasEnObjeto(readFileSync(join(raiz, f), 'utf8')).map((c) => `${f} :: ${c}`));
    expect(halladas.filter((x) => !PERMITIDAS.includes(x))).toEqual([]);
    expect(PERMITIDAS.filter((x) => !halladas.includes(x))).toEqual([]);
  });

  it('la guarda de objetos detecta de verdad lo que dice (con ejemplos plantados)', () => {
    for (const mala of ['await job.update({ doerId: quien });', 'await Job.update({\n  selectedWorkers: [quien],\n}, { where: { id } });', 'await (job as any).update({ doerId });', "job.set('doerId', quien);"]) {
      expect(escriturasEnObjeto(mala)).toHaveLength(1);
    }
    expect(escriturasEnObjeto("await job.update({ status: 'open' }, { where: { doerId: quien } });")).toEqual([]);
  });

  it('solo la puerta crea contratos', () => {
    expect(buscar(servidor, /\bContract\.(create|bulkCreate|build|upsert|findOrCreate)\(/)).toEqual([]);
  });

  it('solo la puerta marca una postulación como aceptada', () => {
    expect(buscar(servidor, /(proposal|propuesta)[\w)]*\.status\s*=\s*['"]approved['"]|approvedBy\s*[:=]\s*['"](cliente|automatica|directa)['"]|Proposal\.update\(\s*\{[^}]*status:\s*['"]approved['"]/i)).toEqual([]);
  });

  it('solo la puerta anota a alguien como elegido (lo demás solo quita, o repite a quien ya está contratado)', () => {
    // Cada excepción es la línea exacta: una escritura nueva en el mismo archivo también hace fallar la prueba.
    const PERMITIDAS = [
      // Quitan a una persona.
      "server/routes/admin/contracts.ts :: job.selectedWorkers = (Array.isArray(job.selectedWorkers) ? job.selectedWorkers : []).filter((w: string) => String(w) !== String(contract.doerId));",
      'server/routes/contracts.ts :: job.doerId = null as any;',
      'server/services/quotePayment.ts :: (job as any).selectedWorkers = seleccionados;',
      'server/services/quotePayment.ts :: if (String((job as any).doerId) === doerId) (job as any).doerId = seleccionados[0] || null;',
      // «Empezar con los elegidos»: la persona ya fue contratada por la puerta.
      'server/routes/jobs.ts :: if (!(job as any).doerId) (job as any).doerId = elegidos[0] as any;',
    ];
    const escrituras = buscar(servidor, /(\.|\)\.)(doerId|selectedWorkers)\s*=(?!=)/);
    expect(escrituras.filter((x) => !PERMITIDAS.includes(x))).toEqual([]);
    expect(PERMITIDAS.filter((x) => !escrituras.includes(x))).toEqual([]);
  });

  it('ninguna pantalla usa las rutas cerradas', () => {
    expect(buscar([...archivos('client'), ...archivos('mobile/app'), ...archivos('mobile/services')], /apply-and-accept/)).toEqual([]);
  });

  it('la pantalla del trabajo dice «terminó» según el contrato, no según la fecha sola', () => {
    expect(readFileSync(join(raiz, 'client/pages/JobDetail.tsx'), 'utf8')).toContain('const trabajoYaTermino = sePuedeDarPorTerminado(job.endDate, contractData);');
  });
});

describe('qué estados pueden convivir', () => {
  const ana = 'ana';
  const trabajo = (over: Record<string, unknown> = {}) => ({ status: 'open', doerId: null, selectedWorkers: [], maxWorkers: 1, ...over });

  it('lo normal no marca nada', () => {
    expect(incoherenciasDelTrabajo(trabajo(), [], [{ freelancerId: ana, status: 'pending' }])).toEqual([]);
    expect(incoherenciasDelTrabajo(trabajo({ doerId: ana, selectedWorkers: [ana] }), [{ doerId: ana, status: 'pending' }], [{ freelancerId: ana, status: 'approved' }])).toEqual([]);
    expect(incoherenciasDelTrabajo(trabajo({ status: 'in_progress', doerId: ana }), [{ doerId: ana, status: 'in_progress' }])).toEqual([]);
    expect(incoherenciasDelTrabajo(trabajo({ status: 'completed', doerId: ana }), [{ doerId: ana, status: 'completed' }])).toEqual([]);
    expect(incoherenciasDelTrabajo(trabajo({ status: 'cancelled' }), [{ doerId: ana, status: 'cancelled' }], [{ freelancerId: ana, status: 'approved' }])).toEqual([]);
    // Con un reclamo abierto, el trabajo cerrado no está «con un contrato sin cerrar»: lo resuelve el reclamo.
    expect(incoherenciasDelTrabajo(trabajo({ status: 'cancelled' }), [{ doerId: ana, status: 'disputed' }])).toEqual([]);
  });

  it.each([
    ['el del 27/11', trabajo({ status: 'in_progress', doerId: ana }), [], [{ freelancerId: ana, status: 'approved' }], ['en-curso-sin-contrato', 'elegido-sin-contrato', 'aceptada-sin-contrato']],
    ['antes de la hora de inicio', trabajo({ doerId: ana }), [], [], ['elegido-sin-contrato']],
    ['contrato empezado y trabajo publicado', trabajo({ doerId: ana }), [{ doerId: ana, status: 'in_progress' }], [], ['contrato-empezado-trabajo-sin-empezar']],
    ['todos terminados y trabajo en curso', trabajo({ status: 'in_progress' }), [{ doerId: ana, status: 'completed' }], [], ['contratos-terminados-trabajo-abierto']],
    ['cancelado con un contrato vivo', trabajo({ status: 'cancelled' }), [{ doerId: ana, status: 'pending' }], [], ['trabajo-cerrado-con-contrato-abierto']],
  ])('%s', (_nombre, t, contratos, postulaciones, esperado) => {
    expect(incoherenciasDelTrabajo(t, contratos, postulaciones)).toEqual(esperado);
  });

  it('solo se corrige solo lo que no tiene dudas', () => {
    expect(Object.entries(INCOHERENCIAS).filter(([, v]) => v.seCorrigeSolo).map(([k]) => k)).toEqual(['contrato-empezado-trabajo-sin-empezar', 'contratos-terminados-trabajo-abierto']);
  });

  it('un equipo que tiene que estar completo no arranca con la mitad', () => {
    expect(puedeArrancarElTrabajo({ maxWorkers: 2, partialStartAllowed: false, selectedWorkers: [ana] })).toBe(false);
    expect(puedeArrancarElTrabajo({ maxWorkers: 2, partialStartAllowed: true, selectedWorkers: [ana] })).toBe(true);
    expect(puedeArrancarElTrabajo({ maxWorkers: 1, partialStartAllowed: false, selectedWorkers: [] })).toBe(true);
  });

  it('«terminó» pide un contrato empezado y la hora de fin pasada', () => {
    const ahora = new Date('2026-11-27T23:30:00Z');
    const antes = '2026-11-27T23:15:00Z';
    const despues = '2026-11-28T10:00:00Z';
    expect(sePuedeDarPorTerminado(antes, null, ahora)).toBe(false);
    for (const status of ['pending', 'ready', 'accepted', 'cancelled', 'disputed']) expect([status, sePuedeDarPorTerminado(antes, { status }, ahora)]).toEqual([status, false]);
    for (const status of ['in_progress', 'awaiting_confirmation', 'completed']) expect([status, sePuedeDarPorTerminado(antes, { status }, ahora)]).toEqual([status, true]);
    expect(sePuedeDarPorTerminado(despues, { status: 'in_progress' }, ahora)).toBe(false);
    expect(sePuedeDarPorTerminado(null, { status: 'in_progress' }, ahora)).toBe(false);
  });
});
