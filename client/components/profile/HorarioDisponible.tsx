import { useId, useState } from "react";
import { ChevronDown, Clock } from "lucide-react";
import Transicion from "../ui/Transicion";
import { horarioPorDia } from "../../../shared/perfil/horarioDisponible";

/**
 * El horario disponible de una persona, en su perfil, si lo hizo público (pedido del dueño, 2026-12-02). Lo manda el servidor solo cuando es público; sin tramos no se dibuja nada.
 * El horario está en hora de Argentina.
 *
 * Desplegable (pedido del dueño, 2026-12-08: «Horario disponible desplegable» y «"¿Necesitás otro horario? ..." cuando hacés hover en el horario»): nace cerrado
 * con cuántos días tiene; abierto muestra los tramos y, al pasar el mouse por encima (o al tocarlo / llegar con el teclado), el aviso de que se puede pedir otro.
 */
export default function HorarioDisponible({ tramos, nombre }: { tramos?: unknown; nombre?: string }) {
  const [abierto, setAbierto] = useState(false);
  const idDelDetalle = useId();
  const idDelAviso = useId();
  const dias = horarioPorDia(tramos);
  if (dias.length === 0) return null;
  const cuantos = dias.length === 7 ? "todos los días" : dias.length === 1 ? "1 día" : `${dias.length} días`;
  return (
    <section className="mt-3 w-full max-w-2xl rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300" aria-label="Horario disponible" data-testid="horario-disponible">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        aria-controls={idDelDetalle}
        className="flex w-full items-center gap-1 rounded-lg p-3 text-left font-semibold text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-700/60"
        data-testid="abrir-horario"
      >
        <Clock className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" /> Horario disponible
        <span className="font-normal text-slate-500 dark:text-slate-400">· {cuantos} · hora de Argentina</span>
        <ChevronDown className={`ml-auto h-4 w-4 flex-shrink-0 transition-transform ${abierto ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      <Transicion mostrar={abierto}>
        {abierto && (
          <div id={idDelDetalle} className="px-3 pb-3">
            <div className="group rounded-md outline-none focus-visible:ring-2 focus-visible:ring-sky-500" tabIndex={0} aria-describedby={idDelAviso} data-testid="tramos-del-horario">
              <dl className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-1">
                {dias.map((d) => (
                  <div key={d.dia} className="contents" data-testid={`horario-${d.nombre.toLowerCase()}`}>
                    <dt className="font-medium text-slate-700 dark:text-slate-200">{d.nombre}</dt>
                    <dd>{d.tramos.map((t) => `${t.desde} a ${t.hasta}`).join(" · ")}</dd>
                  </div>
                ))}
              </dl>
              <p
                id={idDelAviso}
                role="tooltip"
                className="pointer-events-none mt-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white opacity-0 shadow transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 dark:bg-slate-100 dark:text-slate-900"
                data-testid="aviso-otro-horario"
              >
                ¿Necesitás otro horario? Escribile a {nombre?.split(" ")[0] || "esta persona"}: muchas veces se puede arreglar.
              </p>
            </div>
          </div>
        )}
      </Transicion>
    </section>
  );
}
