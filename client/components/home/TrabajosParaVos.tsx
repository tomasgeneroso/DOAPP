import { useCallback } from 'react';
import ImagenDelTrabajo from "@/components/jobs/ImagenDelTrabajo";
import { Link } from 'react-router-dom';
import { Calendar, ChevronLeft, ChevronRight, LocateFixed, MapPin, RefreshCw, Sparkles, Star } from 'lucide-react';
import Transicion from '../ui/Transicion';
import InfoIcono from '../ui/InfoIcono';
import Desplegable from '../ui/Desplegable';
import { useCarruselInfinito } from '../../hooks/useCarruselInfinito';
import { useMiUbicacion } from '../../hooks/useMiUbicacion';
import { textoDeUbicacion } from '../../../shared/busqueda/enLaPantalla';
import {
  AVISO_DEL_ORIGEN_DEL_PUNTO,
  TITULO_DE_TRABAJOS_SUGERIDOS,
  etiquetasDeUnTrabajoSugerido,
  leerPaginaDeTrabajos,
  type OrigenDelPunto,
  type RespuestaDePagina,
  type TrabajoSugerido,
} from '../../../shared/sugerencias/sugerencias';
import { precioParaMostrar } from '../../../shared/jobs/modalidadDePrecio';

/**
 * «Trabajos para vos» (pedido del dueño, 2026-12-10): para quien ofrece servicios, un carrusel infinito con trabajos que van con sus intereses (rubros) y están cerca. Si
 * agrega una ubicación, se ordena por cercanía a ella; si no, el servidor usa la dirección de su perfil (y se lo decimos). Que quien publicó tenga cuenta PRO NO cuenta ni se
 * marca (pedido del dueño, 2026-12-11: al ver una publicación no importa); el orden lo decide el servidor (`shared/sugerencias/sugerencias.ts`). La ubicación solo ordena la
 * lista y no se guarda. La explicación va en la «i» del título.
 */
export default function TrabajosParaVos() {
  const { punto, estado, pedir, quitar } = useMiUbicacion();
  const claveDeLaUbicacion = punto ? `${punto.lat},${punto.lng}` : 'sin-punto';

  const pedirPagina = useCallback(
    async (pagina: number): Promise<RespuestaDePagina<TrabajoSugerido, OrigenDelPunto>> => {
      const consulta = new URLSearchParams({ pagina: String(pagina) });
      if (punto) {
        consulta.set('lat', String(punto.lat));
        consulta.set('lng', String(punto.lng));
      }
      const res = await fetch(`/api/jobs/sugeridos?${consulta.toString()}`, { credentials: 'include' });
      return leerPaginaDeTrabajos(res.ok, await res.json().catch(() => null));
    },
    [punto],
  );
  const { items, hayMas, cargando, error, extra: origen, reintentar, mover, carril, centinela } = useCarruselInfinito<TrabajoSugerido, OrigenDelPunto>(claveDeLaUbicacion, pedirPagina);

  const hayAlgo = items.length > 0;
  const primeraCarga = cargando && !hayAlgo && !error;
  const sinNada = !cargando && !hayAlgo && !error;
  // Sin trabajos que sugerir y con desde dónde medir, no se dibuja un cartel de más; sin desde dónde medir, se explica cómo conseguir sugerencias.
  if (sinNada && origen !== 'ninguno' && estado !== 'buscando') return null;

  // Lo de siempre («primero lo que va con tus intereses… desde la ubicación que elijas o la dirección del perfil») vive en la «i» del título (pedido del dueño, 2026-12-11).
  // A la vista queda solo lo que pide algo o responde a lo que la persona acaba de tocar: si la ubicación no se pudo ver, se dice por qué Y desde dónde se mide en su
  // lugar (la dirección del perfil); y si no hay desde dónde medir, se dice cómo conseguirlo.
  const fallo = textoDeUbicacion(estado);
  const aviso = fallo ? [fallo, origen ? AVISO_DEL_ORIGEN_DEL_PUNTO[origen] : null].filter(Boolean).join(' ') : origen === 'ninguno' ? AVISO_DEL_ORIGEN_DEL_PUNTO.ninguno : null;

  return (
    <Desplegable
      testid="trabajos-para-vos"
      ariaLabel={TITULO_DE_TRABAJOS_SUGERIDOS}
      encabezado="h3"
      className="mb-2 mt-8 rounded-2xl sm:mt-10"
      clave="doapp:desplegable:trabajos-para-vos"
      montadoSiempre
      titulo={
        <span className="flex items-center gap-2 text-lg">
          <Sparkles className="h-5 w-5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          {TITULO_DE_TRABAJOS_SUGERIDOS}
        </span>
      }
      acciones={
        <div className="flex flex-wrap items-center gap-2">
          <InfoIcono ayuda="Trabajos para vos" />
          {punto ? (
            <button
              type="button"
              onClick={quitar}
              data-testid="quitar-ubicacion-sugeridos"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Quitar mi ubicación
            </button>
          ) : (
            <button
              type="button"
              onClick={pedir}
              disabled={estado === 'buscando'}
              data-testid="usar-mi-ubicacion-sugeridos"
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-600 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 disabled:opacity-60 dark:border-sky-400 dark:text-sky-300 dark:hover:bg-sky-900/30"
            >
              <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
              {estado === 'buscando' ? 'Buscando…' : 'Usar mi ubicación'}
            </button>
          )}
          {hayAlgo && (
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => mover(-1)}
                aria-label="Ver trabajos anteriores"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-300 text-slate-700 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => mover(1)}
                aria-label="Ver más trabajos"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-300 text-slate-700 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      }
    >
      {aviso && (
        <p data-testid="origen-de-la-ubicacion" className="mb-3 text-xs text-slate-600 dark:text-slate-400">
          {aviso}
        </p>
      )}

      <Transicion mostrar={!!error}>
        {error && (
          <div role="alert" data-testid="trabajos-para-vos-error" className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-700 dark:bg-red-950 dark:text-red-100">
            <span className="min-w-0 flex-1">{error}</span>
            <button
              type="button"
              onClick={reintentar}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-400 px-3 py-1.5 text-xs font-semibold hover:bg-red-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:border-red-600 dark:hover:bg-red-900"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Reintentar
            </button>
          </div>
        )}
      </Transicion>

      {primeraCarga && (
        <div className="flex gap-3 overflow-hidden" aria-busy="true" aria-label="Cargando trabajos sugeridos">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-44 w-72 shrink-0 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-700" />
          ))}
        </div>
      )}

      {sinNada && (
        <p data-testid="trabajos-para-vos-vacio" className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600 dark:bg-slate-900/40 dark:text-slate-300">
          Todavía no tenemos trabajos para sugerirte. Elegí tus rubros y cargá tu dirección en{' '}
          <Link to="/settings?tab=address" data-testid="cargar-mi-direccion" className="font-semibold text-sky-700 underline hover:text-sky-800 dark:text-sky-300 dark:hover:text-sky-200">
            Configuración → Domicilio y zona
          </Link>
          , o tocá «Usar mi ubicación» y te mostramos los que están cerca.
        </p>
      )}

      {hayAlgo && (
        <ul
          ref={carril}
          data-testid="carrusel-de-trabajos"
          tabIndex={0}
          aria-label="Trabajos sugeridos: deslizá para ver más"
          className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
        >
          {items.map((job) => {
            const etiquetas = etiquetasDeUnTrabajoSugerido(job.sugerencia);
            const calificacion = Number(job.client?.rating) || 0;
            const donde = [job.neighborhood, job.location].filter(Boolean).join(', ');
            return (
              <li key={job.id} data-testid="trabajo-sugerido" className="flex w-72 shrink-0 snap-start">
                <Link
                  to={`/jobs/${job.id}`}
                  className="flex w-full flex-col gap-2 overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-sky-400 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-700 dark:bg-slate-900"
                >
                  <ImagenDelTrabajo trabajo={job} className="-mx-4 -mt-4 mb-1 h-28" />
                  <div className="flex flex-wrap items-center gap-1.5">
                    {job.sugerencia?.invitado && (
                      <span data-testid="trabajo-te-invitaron" className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200">
                        Te invitaron
                      </span>
                    )}
                    <span className="ml-auto text-sm font-bold text-slate-900 dark:text-white">{precioParaMostrar(job as any)}</span>
                  </div>
                  <h4 className="line-clamp-2 text-base font-bold text-slate-900 dark:text-white">{job.title}</h4>
                  {etiquetas.length > 0 && (
                    <div className="flex flex-wrap gap-1" data-testid="coincidencias-del-trabajo">
                      {etiquetas.map((e) => (
                        <span key={e} className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300">
                          {e}
                        </span>
                      ))}
                    </div>
                  )}
                  {job.summary && <p className="line-clamp-2 text-sm text-slate-600 dark:text-slate-400">{job.summary}</p>}
                  <div className="mt-auto space-y-1 pt-1 text-xs text-slate-600 dark:text-slate-400">
                    {donde && (
                      <p className="flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{donde}</span>
                      </p>
                    )}
                    <p className="flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{new Date(job.startDate).toLocaleDateString('es-AR')}</span>
                      {calificacion > 0 && (
                        <span className="ml-auto flex items-center gap-1 text-amber-700 dark:text-amber-400">
                          <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                          {calificacion.toFixed(1)}
                        </span>
                      )}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
          {hayMas && (
            <li ref={centinela} aria-hidden="true" className="flex w-16 shrink-0 snap-start items-center justify-center">
              {cargando && <RefreshCw className="h-5 w-5 animate-spin text-slate-400" />}
            </li>
          )}
        </ul>
      )}
    </Desplegable>
  );
}
