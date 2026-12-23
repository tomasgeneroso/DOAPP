import { TrendingUp } from "lucide-react";
import { pesosArgentinos } from "../../../../shared/pagos/pesos";
import type { CambioDeMonto as Cambio } from "../../../../shared/pagos/cambioDeMonto";

/**
 * «Este pago es por una modificación del monto»: de cuánto a cuánto, la diferencia y el motivo (pedido del dueño, 2026-12-23). Lo usan el
 * panel de pagos (la fila y la ventana de aprobar) y el detalle del pago. `compacto` para la fila de una tabla.
 */
export default function CambioDeMonto({ cambio, compacto = false }: { cambio: Cambio; compacto?: boolean }) {
  const conNumeros = cambio.precioAnterior !== null && cambio.precioNuevo !== null;
  return (
    <div
      className={`rounded-lg border border-violet-300 bg-violet-50 text-violet-900 dark:border-violet-700 dark:bg-violet-900/20 dark:text-violet-100 ${compacto ? "mt-1 px-2 py-1 text-[11px]" : "p-3 text-sm"}`}
      data-testid="cambio-de-monto"
    >
      <p className="flex items-center gap-1 font-semibold">
        <TrendingUp className={compacto ? "h-3 w-3" : "h-4 w-4"} aria-hidden="true" />
        {cambio.rotulo}
      </p>
      {conNumeros ? (
        <p data-testid="cambio-de-monto-montos">
          {pesosArgentinos(cambio.precioAnterior)} → {pesosArgentinos(cambio.precioNuevo)}
          {cambio.diferencia !== null && <span className="font-semibold"> ({cambio.diferencia >= 0 ? "+" : "−"}{pesosArgentinos(Math.abs(cambio.diferencia))})</span>}
        </p>
      ) : (
        <p className="opacity-80">Sin el dato del monto anterior.</p>
      )}
      {cambio.sinAplicar && (
        <p className="mt-1 font-semibold text-rose-700 dark:text-rose-300" role="alert" data-testid="cambio-de-monto-sin-aplicar">
          ⚠️ El pago se aprobó pero el precio no cambió. Devolvé el pago o pedí el cambio de nuevo.
        </p>
      )}
      {cambio.motivo && <p className={compacto ? "truncate opacity-80" : "opacity-80"} title={cambio.motivo}>Motivo: {cambio.motivo}</p>}
    </div>
  );
}
