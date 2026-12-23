import { CheckCircle2 } from "lucide-react";
import Dato from "../../ui/Dato";
import { pesosArgentinos } from "../../../../shared/pagos/pesos";
import { fechaYHoraCorta } from "./fecha";
import type { RegistroDeMercadoPago as Registro } from "../../../../shared/pagos/detalleDelPagoDeLaPublicacion";

/** El registro de la operación de Mercado Pago: hace de comprobante (spec 008, D9). */
export default function RegistroDeMercadoPago({ r }: { r: Registro }) {
  return (
    <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 dark:border-sky-800 dark:bg-sky-900/20" data-testid="registro-mp">
      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-sky-900 dark:text-sky-100">
        <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Registro de Mercado Pago
      </h3>
      <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <Dato rotulo="Operación" valor={r.operacion} testid="registro-mp-operacion" />
        <Dato rotulo="Monto" valor={`${pesosArgentinos(r.monto)} ${r.moneda}`} />
        <Dato rotulo="Fecha" valor={fechaYHoraCorta(r.fecha)} />
        {r.medio && <Dato rotulo="Medio" valor={r.medio} />}
        {r.tarjeta && <Dato rotulo="Tarjeta" valor={r.tarjeta} testid="registro-mp-tarjeta" />}
      </div>
      {r.controles.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Controles que pasó el pago">
          {r.controles.map((c) => (
            <li key={c} className="rounded-full bg-white px-2 py-0.5 text-xs text-sky-800 ring-1 ring-sky-200 dark:bg-sky-950 dark:text-sky-200 dark:ring-sky-800">✓ {c}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
