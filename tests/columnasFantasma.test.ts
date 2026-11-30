import { describe, it, expect } from '@jest/globals';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

/**
 * «Columnas fantasma»: `(contrato as any).completedAt = ahora` no falla y NO SE GUARDA, porque el modelo no tiene esa columna. El `as any` apaga justo el aviso
 * que lo habría dicho. El 2026-11-30 un aviso nuevo consultó `contracts.completed_at`, que nunca existió; buscando el patrón aparecieron 8 casos que venían de antes.
 *
 * La lista CONOCIDOS es deuda anotada, no permiso: un caso nuevo hace fallar la prueba, y uno arreglado se borra de la lista (si no, la prueba también falla).
 */
const CONOCIDOS: Record<string, string> = {
  'server/jobs/autoConfirmContracts.ts Contract.completedAt': 'lo leen las estadísticas (salen vacías) y el plazo de reclamo (cae en la confirmación del cliente)',
  'server/routes/jobs.ts Job.pausedAt': 'nadie lo lee',
  'server/routes/mercadopagoOAuth.ts User.prefersMercadopagoPayout': 'la preferencia no se guarda; ninguna pantalla la usa',
  'server/routes/payments.ts Contract.paymentId': 'el vínculo está en Payment.contractId; nadie lo lee',
  'server/routes/quotes.ts Payment.mercadoPagoPreferenceId': 'error de tipeo (va mercadopagoPreferenceId): el pago de cotización por esa ruta no guarda su preferencia',
  'server/services/calendarService.ts User.calendarTokens': 'el calendario no guarda sus permisos; ninguna pantalla lo usa',
};

/** Nombres de variable con los que el código llama a una instancia de cada modelo. */
const VARIABLES: Record<string, string> = {
  contract: 'Contract', contrato: 'Contract', job: 'Job', trabajo: 'Job', payment: 'Payment', pago: 'Payment', user: 'User', usuario: 'User', persona: 'User',
  aviso: 'Advertisement', advertisement: 'Advertisement', proposal: 'Proposal', propuesta: 'Proposal', dispute: 'Dispute', membership: 'Membership', ticket: 'Ticket', review: 'Review',
};

const raiz = process.cwd();
const propiedadesDe = (modelo: string): Set<string> => {
  const clase = readFileSync(join(raiz, 'server/models/sql', `${modelo}.model.ts`), 'utf8').split(/export class /)[1] || '';
  return new Set([...clase.matchAll(/^ {2}(?:declare\s+)?([a-zA-Z_]\w*)[!?]?:/gm)].map((m) => m[1]).concat(['createdAt', 'updatedAt', 'deletedAt', 'id', 'dataValues']));
};

const archivos = (carpeta: string): string[] =>
  readdirSync(join(raiz, carpeta), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === 'scripts' ? [] : archivos(`${carpeta}/${e.name}`)) : e.name.endsWith('.ts') ? [`${carpeta}/${e.name}`] : [],
  );

function buscar(): string[] {
  const propiedades = new Map([...new Set(Object.values(VARIABLES))].map((m) => [m, propiedadesDe(m)] as const));
  const hallados = new Set<string>();
  for (const ruta of archivos('server')) {
    for (const m of readFileSync(join(raiz, ruta), 'utf8').matchAll(/\((\w+) as any\)\.(\w+)\s*=(?!=)/g)) {
      const modelo = VARIABLES[m[1]];
      if (modelo && !propiedades.get(modelo)!.has(m[2])) hallados.add(`${ruta} ${modelo}.${m[2]}`);
      // `completedAt` figura en el archivo de Contract, pero es de las entregas (JSON), no una columna del contrato.
      if (modelo === 'Contract' && m[2] === 'completedAt') hallados.add(`${ruta} Contract.completedAt`);
    }
  }
  return [...hallados].sort();
}

describe('nadie escribe en columnas que no existen', () => {
  const hallados = buscar();

  it('no hay casos nuevos', () => {
    expect(hallados.filter((h) => !CONOCIDOS[h])).toEqual([]);
  });

  it('un caso arreglado se borra de la lista de conocidos', () => {
    expect(Object.keys(CONOCIDOS).filter((k) => !hallados.includes(k))).toEqual([]);
  });

  it('la búsqueda ve las columnas que sí existen (si no, no estaría mirando nada)', () => {
    expect(propiedadesDe('Payment').has('mercadopagoPreferenceId')).toBe(true);
    expect(propiedadesDe('Contract').has('clientConfirmedAt')).toBe(true);
  });
});
