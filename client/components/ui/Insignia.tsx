import type { ReactNode } from "react";
import type { TonoDeEstado } from "../../../shared/admin/resumenDePublicacion";

/**
 * Los colores de un estado según lo que pide de la persona (`TonoDeEstado`, en `shared/admin/resumenDePublicacion.ts`): atender (rojo), espera
 * (ámbar), en marcha (celeste), terminado (verde), cancelado (gris). El rótulo y el tono salen de las reglas compartidas (por ejemplo,
 * `rotuloDelEstadoDeUnPago`), nunca de un mapa armado en la pantalla: así un mismo estado se ve igual en toda la plataforma.
 */
export const TONOS: Record<TonoDeEstado, string> = {
  atender: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200",
  espera: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  marcha: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200",
  fin: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
  cancelada: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200",
};

export default function Insignia({ tono, children, testid }: { tono: TonoDeEstado; children: ReactNode; testid?: string }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${TONOS[tono]}`} data-testid={testid}>
      {children}
    </span>
  );
}
