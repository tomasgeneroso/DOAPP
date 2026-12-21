import type { FiltrosDePostulaciones as Filtros, TipoDePostulacion } from "../../../shared/jobs/filtrosDePostulaciones";
import { hayFiltros, nombreDeProfesion } from "../../../shared/jobs/filtrosDePostulaciones";

/**
 * Spec 008, T15: filtros de la lista de postulaciones de quien publicó. Solo en la pantalla: el servidor manda la lista completa.
 * Postulados: puntaje y profesión. Ofertas (otro monto o cotización): además, rango de precio.
 */
const campo =
  "rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-white";

export default function FiltrosDePostulaciones({
  filtros,
  alCambiar,
  profesiones,
  mostrando,
  total,
}: {
  filtros: Filtros;
  alCambiar: (f: Filtros) => void;
  profesiones: string[];
  mostrando: number;
  total: number;
}) {
  const poner = (cambio: Partial<Filtros>) => alCambiar({ ...filtros, ...cambio });
  const numeroO = (v: string): number | null => (v.trim() === "" ? null : Number(v));
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900/40" data-testid="filtros-de-postulaciones">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-300">
          Mostrar
          <select className={campo} value={filtros.tipo ?? "todas"} onChange={(e) => poner({ tipo: e.target.value as TipoDePostulacion })} data-testid="filtro-tipo">
            <option value="todas">Todas</option>
            <option value="postulados">Postulados al precio publicado</option>
            <option value="ofertas">Ofertas (otro monto o cotización)</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-300">
          Puntaje mínimo
          <select className={campo} value={String(filtros.puntajeMinimo ?? "")} onChange={(e) => poner({ puntajeMinimo: numeroO(e.target.value) })} data-testid="filtro-puntaje">
            <option value="">Cualquiera</option>
            <option value="3">3 o más</option>
            <option value="4">4 o más</option>
            <option value="4.5">4,5 o más</option>
          </select>
        </label>
        {/* Siempre a la vista (QA de staging, 2026-12-21: «no existe filtro de profesión»): se escondía cuando nadie había cargado su
            profesión en el perfil, y parecía que faltaba. Sin profesiones cargadas queda apagado y lo dice. */}
        <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-300">
          Profesión
          <select
            className={campo}
            value={filtros.profesion ?? ""}
            onChange={(e) => poner({ profesion: e.target.value || null })}
            disabled={profesiones.length === 0}
            title={profesiones.length === 0 ? "Nadie indicó su profesión en el perfil" : undefined}
            data-testid="filtro-profesion"
          >
            <option value="">{profesiones.length === 0 ? "Nadie indicó su profesión" : "Todas"}</option>
            {profesiones.map((p) => (
              <option key={p} value={p}>{nombreDeProfesion(p)}</option>
            ))}
          </select>
        </label>
        {filtros.tipo !== "postulados" && (
          <>
            <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-300">
              Precio desde
              <input type="number" min={0} inputMode="numeric" className={`${campo} w-28`} value={filtros.precioMinimo ?? ""} onChange={(e) => poner({ precioMinimo: numeroO(e.target.value) })} data-testid="filtro-precio-desde" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-300">
              Precio hasta
              <input type="number" min={0} inputMode="numeric" className={`${campo} w-28`} value={filtros.precioMaximo ?? ""} onChange={(e) => poner({ precioMaximo: numeroO(e.target.value) })} data-testid="filtro-precio-hasta" />
            </label>
          </>
        )}
        {hayFiltros(filtros) && (
          <button type="button" onClick={() => alCambiar({})} className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-300" data-testid="limpiar-filtros">
            Limpiar filtros
          </button>
        )}
      </div>
      {hayFiltros(filtros) && (
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400" role="status" data-testid="filtros-mostrando">
          Mostrando {mostrando} de {total}
        </p>
      )}
    </div>
  );
}
