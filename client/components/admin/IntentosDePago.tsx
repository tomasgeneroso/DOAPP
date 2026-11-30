import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import Transicion from '../ui/Transicion';
import { rotuloDelEstadoDeUnPago } from '../../../shared/admin/resumenDePublicacion';
import { rotuloDelMetodo } from '../../../shared/pagos/detalleDelPagoDeLaPublicacion';
import { nombreDelTipoDePago } from '../../../shared/pagos/tiposDePago';

/**
 * Los intentos de pago, siempre PLEGADOS hasta que se piden (pedido del dueño, 2026-11-30: «debo poder plegar o desplegar estos»).
 */

const cuando = (f: string) => new Date(f).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const plata = (n: unknown) => `$${Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const metodo = (m: unknown) => rotuloDelMetodo(m as string) ?? 'Método sin dato';

export interface IntentoAnidado {
  id: string;
  createdAt: string;
  status: string;
  amount: number | string;
  paymentMethod?: string | null;
}

/** Los intentos anteriores de una operación, debajo del pago que cuenta. */
export function IntentosAnteriores({ intentos, renderId }: { intentos: IntentoAnidado[]; renderId?: (id: string) => React.ReactNode }) {
  const [abierto, setAbierto] = useState(false);
  const texto = intentos.length === 1 ? '1 intento de pago anterior' : `${intentos.length} intentos de pago anteriores`;
  return (
    <div className="ml-6 border-l-2 border-gray-300 pl-3 dark:border-gray-600">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        data-testid="ver-intentos"
        className="flex items-center gap-1 py-0.5 text-left text-xs font-medium text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
      >
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${abierto ? 'rotate-180' : ''}`} aria-hidden="true" />
        {texto} de esta operación, sin completar (solo rastro, no movieron dinero)
      </button>
      <Transicion mostrar={abierto}>
        {abierto && (
          <div className="mt-1 space-y-1">
            {[...intentos].reverse().map((intento, posicion) => (
              <div
                key={intento.id}
                data-testid="intento-de-pago"
                className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
              >
                <span className="font-semibold text-gray-800 dark:text-gray-100">Intento de pago {intentos.length - posicion}</span>
                <span>{cuando(intento.createdAt)}</span>
                <span>{plata(intento.amount)}</span>
                <span data-testid="metodo-del-intento">{metodo(intento.paymentMethod)}</span>
                <span>{rotuloDelEstadoDeUnPago(intento.status).rotulo}</span>
                {renderId?.(intento.id)}
              </div>
            ))}
          </div>
        )}
      </Transicion>
    </div>
  );
}

export interface PagoSinPagar {
  id: string;
  createdAt: string;
  paymentType: string;
  paymentMethod?: string | null;
  amount: number | string;
  descripcion?: string | null;
  pagador?: { id: string; name?: string | null; email?: string | null } | null;
  intentosAnteriores: number;
}

/** Los pagos que se empezaron y nunca se pagaron: no cuentan como «por verificar», pero se pueden mirar. */
export function IntentosSinPagar({ pagos, onAbrir }: { pagos: PagoSinPagar[]; onAbrir: (id: string) => void }) {
  const [abierto, setAbierto] = useState(false);
  if (pagos.length === 0) return null;
  return (
    <section className="rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800" data-testid="intentos-sin-pagar">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold text-gray-800 dark:text-gray-100"
      >
        <span>Intentos que no se pagaron ({pagos.length}) · no cuentan como pagos por verificar</span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${abierto ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      <Transicion mostrar={abierto}>
        {abierto && (
          <div className="space-y-2 border-t border-gray-200 px-4 py-3 dark:border-gray-700">
            <p className="text-xs text-gray-600 dark:text-gray-400">
              Alguien tocó «Pagar» y el pago quedó sin completar: no hay número de Mercado Pago, ni confirmación, ni comprobante. Si la persona dice que sí pagó, abrí
              ese pago y buscá la plata en Mercado Pago o en el banco antes de aprobarlo.
            </p>
            {pagos.map((p) => (
              <div key={p.id} data-testid="pago-sin-pagar" className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-gray-200 px-3 py-2 text-xs text-gray-700 dark:border-gray-700 dark:text-gray-300">
                <span className="font-semibold text-gray-900 dark:text-white">{nombreDelTipoDePago(p.paymentType)}</span>
                <span>{p.pagador?.name || p.pagador?.email || 'Sin pagador'}</span>
                <span>{cuando(p.createdAt)}</span>
                <span>{plata(p.amount)}</span>
                <span>{metodo(p.paymentMethod)}</span>
                {p.descripcion && <span className="min-w-0 max-w-full truncate text-gray-500 dark:text-gray-400">{p.descripcion}</span>}
                {p.intentosAnteriores > 0 && <span>+{p.intentosAnteriores} {p.intentosAnteriores === 1 ? 'intento anterior' : 'intentos anteriores'}</span>}
                <button type="button" onClick={() => onAbrir(p.id)} className="ml-auto font-semibold text-sky-700 underline dark:text-sky-300">
                  Abrir este pago
                </button>
              </div>
            ))}
          </div>
        )}
      </Transicion>
    </section>
  );
}
