import type { EventoDeHistoria, ModoDeAprobacion } from "../../../../shared/pagos/detalleDelPagoDeLaPublicacion";
import { fechaYHoraCorta } from "./fecha";

const ROTULO_DEL_MODO: Record<ModoDeAprobacion, string> = {
  automatico: "Automático",
  administrador: "Por un administrador",
  pendiente: "Pendiente",
  no_llego: "No llegó a aprobarse",
  sin_dato: "Sin dato",
};
const COLOR_DEL_MODO: Record<ModoDeAprobacion, string> = {
  automatico: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200",
  administrador: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200",
  pendiente: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  no_llego: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200",
  sin_dato: "bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200",
};

/** La historia del pago y del trabajo, de lo más reciente a lo más viejo (lo que todavía falta, arriba de todo). */
export default function HistoriaDelPago({ historia }: { historia: EventoDeHistoria[] }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">Historia</h3>
      <ol className="relative ml-2 border-l border-slate-200 dark:border-slate-700" aria-label="Historia del pago y del trabajo, de lo más reciente a lo más viejo" data-testid="historia-del-pago">
        {historia.map((h, i) => (
          <li key={`${h.clave}-${i}`} className="mb-4 ml-5 last:mb-0" data-testid={`evento-${h.clave}`} data-pendiente={h.pendiente ? "true" : "false"}>
            <span
              className={`absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white dark:ring-slate-800 ${
                h.pendiente ? "bg-amber-400" : h.clave === "trabajo_cancelado" || h.clave === "trabajo_no_aprobado" ? "bg-rose-500" : "bg-emerald-500"
              }`}
              aria-hidden="true"
            />
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-900 dark:text-white">{h.titulo}</span>
              {h.modo && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${COLOR_DEL_MODO[h.modo]}`}>{ROTULO_DEL_MODO[h.modo]}</span>}
            </div>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{h.texto}</p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{h.cuando ? fechaYHoraCorta(h.cuando) : h.pendiente ? "Todavía no pasó" : "Sin fecha registrada"}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
