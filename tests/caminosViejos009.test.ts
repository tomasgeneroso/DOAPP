import { describe, it, expect } from '@jest/globals';
import { execSync } from 'child_process';
import { readFileSync } from 'fs';
import ts from 'typescript';

/**
 * Spec 009, T12 (R6: «que quede una ruta vieja viva, asegurate que no suceda»): guardia del CI contra los caminos viejos de la plata que sale.
 * Lee el código del servidor (sin los comentarios, para que nombrar un camino viejo en una explicación no lo haga fallar) y falla si:
 *   - se llama a `refundPayment(` (devolver al medio de pago) fuera de services/mercadopago.ts, salvo los lugares que el bloque E todavía tiene
 *     que pasar al saldo (y la lista solo se achica: un lugar que ya no lo llama tiene que salir de ella);
 *   - se escribe `pending_payout` fuera de los dos cierres del contrato (es la marca de «cobro sin acreditar», T11) o se escribe
 *     `confirmed_for_payout` en cualquier lado (ya no existe «confirmar para pagar»);
 *   - una ruta de pending-payments que no sea el historial, o las de confirmar para pagar y volver a la garantía, no responde con `caminoReemplazado`.
 * Que esas rutas respondan 410 con cualquier rol lo prueba la integración (tests/integration/rutasViejas009.test.ts).
 */

/** El texto de un archivo sin sus comentarios (los strings y los templates quedan tal cual). */
export function sinComentarios(texto: string): string {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, texto);
  let salida = '';
  for (let t = scanner.scan(); t !== ts.SyntaxKind.EndOfFileToken; t = scanner.scan()) {
    if (t === ts.SyntaxKind.SingleLineCommentTrivia || t === ts.SyntaxKind.MultiLineCommentTrivia) {
      salida += scanner.getTokenText().replace(/[^\n]/g, ' ');
      continue;
    }
    salida += scanner.getTokenText();
  }
  return salida;
}

const archivosDelServidor = () =>
  execSync('git ls-files -- "server/*.ts"', { encoding: 'utf8' })
    .split('\n')
    .filter((f) => f && !f.includes('/migrations/'));

const codigo = new Map(archivosDelServidor().map((f) => [f, sinComentarios(readFileSync(f, 'utf8'))]));

const contar = (texto: string, patrones: RegExp[]) => patrones.reduce((n, p) => n + (texto.match(new RegExp(p.source, 'g'))?.length || 0), 0);

/** Escrituras de un valor en un campo: asignación, el primer argumento de update/create/set, y SET de SQL. Una comparación (`===`, un `where`) es lectura. */
const escrituras = (campoJs: string, campoSql: string, valor: string): RegExp[] => [
  new RegExp(`\\.${campoJs}\\s*=(?!=)\\s*['"\`]${valor}['"\`]`),
  new RegExp(`\\.(?:update|create|set)\\(\\s*\\{[^}]*\\b${campoJs}\\s*:\\s*['"\`]${valor}['"\`]`),
  new RegExp(`\\bSET\\b[^;'"\`]*\\b${campoSql}\\s*=\\s*'${valor}'`, 'i'),
];

describe('009 T12 · no vuelve ningún camino viejo de la plata que sale', () => {
  it('sinComentarios borra los comentarios y deja el código y los strings', () => {
    const t = sinComentarios("// refundPayment(x)\nconst a = 'https://x'; /* contract.paymentStatus = 'pending_payout' */ b();");
    expect(t).not.toContain('refundPayment');
    expect(t).not.toContain('pending_payout');
    expect(t).toContain("const a = 'https://x';");
    expect(t).toContain('b();');
  });

  it('refundPayment( solo en mercadopago.ts y en los lugares que el bloque E todavía tiene que pasar al saldo', () => {
    // Cada tarea del bloque E saca su lugar de esta lista cuando la devolución pasa al saldo.
    // T16 sacó el último (la devolución desde el panel): ya ningún lugar le pide un reembolso a Mercado Pago.
    const PENDIENTES_DEL_BLOQUE_E: Record<string, string> = {};
    const conLlamada = [...codigo].filter(([f, t]) => f !== 'server/services/mercadopago.ts' && /\brefundPayment\s*\(/.test(t)).map(([f]) => f).sort();
    expect(conLlamada).toEqual(Object.keys(PENDIENTES_DEL_BLOQUE_E).sort());
  });

  it('un reclamo lo resuelve solo un admin: resolverDisputa( y ejecutarAcuerdo( se llaman solo desde el panel (spec 009, T15)', () => {
    // Resolver un reclamo ajusta el cobro del trabajador (lo anula o le descuenta lo devuelto): decisión del dueño, 2026-12-26, siempre con la
    // resolución de un admin. `reclamoDirecto.ts` es `ejecutarAcuerdo`, que solo llama la ruta del panel.
    const llaman = (fn: string, propio: string) =>
      [...codigo].filter(([f, t]) => f !== propio && new RegExp(`\\b${fn}\\s*\\(`).test(t.replace(new RegExp(`export async function ${fn}\\s*\\(`, 'g'), ''))).map(([f]) => f).sort();
    expect(llaman('resolverDisputa', 'server/services/disputeResolution.ts')).toEqual(['server/routes/admin/disputes.ts', 'server/services/reclamoDirecto.ts']);
    expect(llaman('ejecutarAcuerdo', 'server/services/reclamoDirecto.ts')).toEqual(['server/routes/admin/disputes.ts']);
  });

  it('pending_payout solo lo escriben los dos cierres del contrato, y confirmed_for_payout no lo escribe nadie', () => {
    const marca = escrituras('paymentStatus', 'payment_status', 'pending_payout');
    const porArchivo = Object.fromEntries([...codigo].map(([f, t]) => [f, contar(t, marca)]).filter(([, n]) => (n as number) > 0));
    // contracts.ts: el cierre que se reclama una sola vez (update) y el contrato en memoria; autoConfirmContracts.ts: la confirmación automática.
    expect(porArchivo).toEqual({ 'server/routes/contracts.ts': 2, 'server/jobs/autoConfirmContracts.ts': 1 });

    const confirmado = [...escrituras('status', 'status', 'confirmed_for_payout'), ...escrituras('paymentStatus', 'payment_status', 'confirmed_for_payout')];
    const conConfirmado = [...codigo].filter(([, t]) => contar(t, confirmado) > 0).map(([f]) => f);
    expect(conConfirmado).toEqual([]);
  });

  it('el reembolso de una transferencia no ofrece el banco: ni la pantalla lo manda ni el servicio lo acepta (spec 009, T17)', () => {
    const pantalla = readFileSync('client/components/admin/ReembolsoPorTransferenciaModal.tsx', 'utf8');
    expect(pantalla).not.toMatch(/["']banco["']/);
    expect(pantalla).not.toMatch(/comprobanteUrl/);
    const servicio = codigo.get('server/services/reembolsoPorTransferencia.ts') ?? '';
    expect(servicio).toContain("if (destino === 'banco') return falla(REEMBOLSO_AL_BANCO_REEMPLAZADO.status");
    expect(servicio).not.toMatch(/refundedAmount\s*=\s*r2\(/);
  });

  it('los textos de devolución dicen «vuelve a tu saldo», no el medio de pago ni «cuando Mercado Pago libera el pago original» (spec 009, T18)', () => {
    const archivos = [
      'client/components/jobDetail/CancelJobModal.tsx',
      'client/components/jobDetail/CancelacionResultadoModal.tsx',
      'client/pages/WithdrawalRequestPage.tsx',
      'server/services/jobCancellation.ts',
      'server/services/quotePayment.ts',
      'server/services/presupuestoDelTrabajo.ts',
      'server/services/disputeResolution.ts',
      'server/routes/jobs.ts',
      'server/routes/admin/jobs.ts',
      'server/routes/admin/contracts.ts',
    ];
    const prohibidas = [/medio con que pag/i, /libera el pago original/i, /Mercado Pago liber[oó] el pago/i, /Devolvérmelo/i, /Devuelto a tu medio de pago/i, /Vuelve a tu tarjeta/i];
    for (const f of archivos) {
      const t = readFileSync(f, 'utf8');
      expect([f, prohibidas.filter((p) => p.test(t)).map(String)]).toEqual([f, []]);
    }
    expect(readFileSync('client/components/jobDetail/CancelJobModal.tsx', 'utf8')).toContain('data-testid="cancelacion-al-saldo"');
  });

  it('las rutas viejas responden con caminoReemplazado; solo el historial sigue vivo', () => {
    const pendientes = codigo.get('server/routes/admin/pendingPayments.ts')!;
    const rutas = [...pendientes.matchAll(/router\.(get|post|put|patch|delete)\(\s*["'`]([^"'`]+)["'`]([^)]*)\)/g)].map((m) => ({ ruta: `${m[1]} ${m[2]}`, args: m[3] }));
    const vivas = rutas.filter((r) => !/\bcaminoReemplazado\b/.test(r.args)).map((r) => r.ruta);
    expect(vivas).toEqual(['get /completed/list']);
    expect(rutas.length).toBeGreaterThanOrEqual(9);

    const pagos = codigo.get('server/routes/admin/payments.ts')!;
    for (const ruta of ['/:paymentId/confirm-for-payout', '/:paymentId/back-to-escrow']) {
      const declaraciones = [...pagos.matchAll(new RegExp(`router\\.\\w+\\(\\s*["'\`]${ruta.replace(/[/:]/g, (c) => `\\${c}`)}["'\`]([^)]*)\\)`, 'g'))];
      expect([ruta, declaraciones.length]).toEqual([ruta, 1]);
      expect([ruta, /\bcaminoReemplazado\b/.test(declaraciones[0][1])]).toEqual([ruta, true]);
    }
  });
});
