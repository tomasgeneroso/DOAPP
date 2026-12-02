import { Clock } from "lucide-react";
import { horarioPorDia } from "../../../shared/perfil/horarioDisponible";

/**
 * El horario disponible de una persona, en su perfil, si lo hizo público (pedido del dueño, 2026-12-02). Lo manda el servidor solo cuando es público; sin tramos no se dibuja nada.
 * El horario está en hora de Argentina.
 */
export default function HorarioDisponible({ tramos, nombre }: { tramos?: unknown; nombre?: string }) {
  const dias = horarioPorDia(tramos);
  if (dias.length === 0) return null;
  return (
    <section className="mt-3 w-full max-w-2xl rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300" aria-label="Horario disponible" data-testid="horario-disponible">
      <p className="mb-2 flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-100">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" /> Horario disponible
        <span className="font-normal text-slate-500 dark:text-slate-400">· hora de Argentina</span>
      </p>
      <dl className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-1">
        {dias.map((d) => (
          <div key={d.dia} className="contents" data-testid={`horario-${d.nombre.toLowerCase()}`}>
            <dt className="font-medium text-slate-700 dark:text-slate-200">{d.nombre}</dt>
            <dd>{d.tramos.map((t) => `${t.desde} a ${t.hasta}`).join(" · ")}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2">¿Necesitás otro horario? Escribile a {nombre?.split(" ")[0] || "esta persona"}: muchas veces se puede arreglar.</p>
    </section>
  );
}
