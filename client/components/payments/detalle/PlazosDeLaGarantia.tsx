import { CalendarClock } from "lucide-react";
import { fechaArgentinaCorta, type PlazosDeLaGarantia as Plazos } from "../../../../shared/pagos/plazosDeLaGarantia";

/**
 * Lo que sigue con la plata de un contrato, con fechas: cuándo empieza el trabajo, cuándo termina y desde cuándo se puede retirar el cobro
 * (pedido del dueño, 2026-12-24: «siempre informar sobre fechas y plazos siguientes»). Lo usan el detalle del pago y la línea de tiempo del
 * panel. Las fechas salen del servidor (`plazosDeLaGarantia`), con la misma regla que usa para liquidar.
 *
 * Spec 009, T25: el cobro entra al saldo y se liquida en su fecha (C3, «se liquida el X»); desde ese día se puede usar o retirar. Ya no
 * «se le paga al trabajador»: nadie le transfiere a mano. Con la fecha ya pasada, dice que se liquidó.
 */
export default function PlazosDeLaGarantia({ plazos, compacto = false, ahora = new Date() }: { plazos: Plazos; compacto?: boolean; ahora?: Date }) {
  const yaSeLiquido = !!plazos.seLibera && !plazos.estimada && new Date(plazos.seLibera).getTime() <= ahora.getTime();
  const rotuloDelRetiro = yaSeLiquido ? "Se liquidó el" : plazos.estimada ? "Se puede retirar desde (estimado)" : "Se puede retirar desde";
  const filas: Array<[string, string | null, boolean]> = [
    ["Empieza el trabajo", plazos.empieza, true],
    ["Termina el trabajo", plazos.termina, true],
    [rotuloDelRetiro, plazos.seLibera, false],
  ];
  return (
    <div
      className={`rounded-lg border border-sky-200 bg-sky-50/70 text-sky-900 dark:border-sky-800 dark:bg-sky-900/10 dark:text-sky-100 ${compacto ? "p-2 text-xs" : "p-3 text-sm"}`}
      data-testid="plazos-de-la-garantia"
      data-etapa={plazos.etapa}
    >
      <p className="flex items-center gap-1 font-semibold">
        <CalendarClock className={compacto ? "h-3.5 w-3.5" : "h-4 w-4"} aria-hidden="true" /> Lo que sigue
      </p>
      <p className="mt-1" data-testid="plazos-proximo">{plazos.proximo}</p>
      {plazos.etapa !== "sin_contrato" && plazos.etapa !== "cancelado" && (
        <dl className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-3">
          {filas.map(([rotulo, valor, conHora], i) => (
            <div key={rotulo} {...(i === 2 ? { "data-testid": "plazos-se-puede-retirar" } : {})}>
              <dt className="text-[11px] uppercase tracking-wide opacity-70">{rotulo}</dt>
              <dd className="font-medium">{valor ? fechaArgentinaCorta(valor, conHora) : "—"}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
