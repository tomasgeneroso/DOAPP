import { CalendarClock } from "lucide-react";
import { fechaArgentinaCorta, type PlazosDeLaGarantia as Plazos } from "../../../../shared/pagos/plazosDeLaGarantia";

/**
 * Lo que sigue con la plata de un contrato, con fechas: cuándo empieza el trabajo, cuándo termina y desde cuándo se le paga al trabajador
 * (pedido del dueño, 2026-12-24: «siempre informar sobre fechas y plazos siguientes»). Lo usan el detalle del pago y la línea de tiempo del
 * panel. Las fechas salen del servidor (`plazosDeLaGarantia`), con la misma regla que usa para pagar.
 */
export default function PlazosDeLaGarantia({ plazos, compacto = false }: { plazos: Plazos; compacto?: boolean }) {
  const filas: Array<[string, string | null]> = [
    ["Empieza el trabajo", plazos.empieza],
    ["Termina el trabajo", plazos.termina],
    [plazos.estimada ? "Se le paga al trabajador desde (estimado)" : "Se le paga al trabajador desde", plazos.seLibera],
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
          {filas.map(([rotulo, valor]) => (
            <div key={rotulo}>
              <dt className="text-[11px] uppercase tracking-wide opacity-70">{rotulo}</dt>
              <dd className="font-medium">{valor ? fechaArgentinaCorta(valor, rotulo.startsWith("Se le paga") ? false : true) : "—"}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
