import { Wallet } from 'lucide-react';
import { SALDO_SIN_ASIENTO, pesosDelSaldo, type SaldoDelPago } from '../../../shared/pagos/saldoDelPago';

/**
 * Un pago hecho con el SALDO de DOAPP (pedido del dueño, 2026-12-05): no tiene comprobante ni pasarela, y lo que importa es cuánto saldo tenía la persona
 * ANTES de pagar y cuánto le quedó DESPUÉS. La cuenta sale de `shared/pagos/saldoDelPago.ts` (la misma para la lista, el detalle y la línea de tiempo).
 * Sin el asiento (datos viejos) lo dice: nunca inventa un número.
 */
export default function SaldoDelPagoTarjeta({ saldo }: { saldo: SaldoDelPago | null | undefined }) {
  return (
    <div className="inline-flex flex-col gap-0.5 text-xs" data-testid="saldo-del-pago">
      <span className="inline-flex items-center gap-1 font-medium text-violet-700 dark:text-violet-300">
        <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
        Pagado con saldo
      </span>
      {saldo ? (
        <dl className="grid grid-cols-[auto_auto] gap-x-2 whitespace-nowrap text-gray-600 dark:text-gray-300">
          <dt>Saldo antes</dt>
          <dd className="text-right font-medium text-gray-900 dark:text-white" data-testid="saldo-antes">{pesosDelSaldo(saldo.antes)}</dd>
          <dt>Se descontó</dt>
          <dd className="text-right font-medium text-gray-900 dark:text-white" data-testid="saldo-descontado">−{pesosDelSaldo(saldo.descontado)}</dd>
          <dt>Saldo después</dt>
          <dd className="text-right font-medium text-gray-900 dark:text-white" data-testid="saldo-despues">{pesosDelSaldo(saldo.despues)}</dd>
        </dl>
      ) : (
        <span className="max-w-[16rem] text-gray-500 dark:text-gray-400" data-testid="saldo-sin-asiento">{SALDO_SIN_ASIENTO}</span>
      )}
    </div>
  );
}
