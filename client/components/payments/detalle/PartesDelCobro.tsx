import { pesosArgentinos } from "../../../../shared/pagos/pesos";
import type { ParteDelCobro } from "../../../../shared/pagos/detalleDelPagoDeLaPublicacion";

/** «Qué incluye el total», según el pago guardado (QA-006-09). Lo que no cierra se muestra como «sin identificar», no se supone. */
export default function PartesDelCobro({ partes, className = "" }: { partes: ParteDelCobro[]; className?: string }) {
  if (partes.length === 0) return null;
  return (
    <div className={className} data-testid="partes-del-cobro">
      <p className="text-xs text-slate-500 dark:text-slate-400">Qué incluye el total</p>
      <ul className="mt-1 space-y-0.5 text-sm">
        {partes.map((x) => (
          <li key={x.clave} className={`flex justify-between gap-3 ${x.clave === "sin_identificar" ? "text-amber-700 dark:text-amber-300" : "text-slate-700 dark:text-slate-200"}`} data-testid={`parte-${x.clave}`}>
            <span>{x.rotulo}</span>
            <span className="font-medium">{pesosArgentinos(x.monto)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
