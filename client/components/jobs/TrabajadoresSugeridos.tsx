import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, MapPin, RefreshCw, Star, UserPlus } from 'lucide-react';
import AvatarConInicial from '../ui/AvatarConInicial';
import Transicion from '../ui/Transicion';
import { useCarruselInfinito } from '../../hooks/useCarruselInfinito';
import { getImageUrl } from '../../utils/imageUrl';
import { mostrarRating } from '../../../shared/rating/display';
import {
  AYUDA_DE_TRABAJADORES_SUGERIDOS,
  TITULO_DE_TRABAJADORES_SUGERIDOS,
  etiquetasDeUnTrabajadorSugerido,
  leerPaginaDeTrabajadores,
  leerRespuestaDeInvitar,
  type AparteDeTrabajadores,
  type RespuestaDePagina,
  type TrabajadorSugerido,
} from '../../../shared/sugerencias/sugerencias';

/**
 * Personas que podrían hacer el trabajo, para invitarlas a postularse (pedido del dueño, 2026-12-10: «un carrusel infinito de sugerencias para invitar a aplicar al contrato
 * en la vista de trabajo siendo cliente»). Lo ve solo quien publicó. El orden lo decide el servidor (`shared/sugerencias/sugerencias.ts`: cercanía por escalones de 1 km,
 * rubro, puntaje, experiencia y un empujón a las cuentas PRO); acá solo se dibuja y se piden más tarjetas al llegar al final (`useCarruselInfinito`).
 *
 * Invitar no elige ni obliga a nadie: la persona recibe un aviso en DOAPP y decide si se postula. Una persona se invita una sola vez por trabajo.
 */
type Sugerido = TrabajadorSugerido;

export default function TrabajadoresSugeridos({ jobId }: { jobId: string }) {
  const [invitando, setInvitando] = useState<string | null>(null);
  const [avisos, setAvisos] = useState<Record<string, string>>({});
  // Las que se invitaron en esta pantalla; las que ya venían invitadas del servidor traen `invitado`.
  const [invitados, setInvitados] = useState<Set<string>>(new Set());

  const pedirPagina = useCallback(
    async (pagina: number): Promise<RespuestaDePagina<Sugerido, AparteDeTrabajadores>> => {
      const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/trabajadores-sugeridos?pagina=${pagina}`, { credentials: 'include' });
      return leerPaginaDeTrabajadores(res.ok, await res.json().catch(() => null));
    },
    [jobId],
  );
  const { items: lista, hayMas, cargando, error, extra, reintentar, mover, carril, centinela } = useCarruselInfinito<Sugerido, AparteDeTrabajadores>(jobId, pedirPagina);

  const invitar = async (p: Sugerido) => {
    if (invitando) return;
    setInvitando(p.id);
    setAvisos((a) => ({ ...a, [p.id]: '' }));
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/invitaciones`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trabajadorId: p.id }),
      });
      // Ya estaba invitada (otra pestaña, o un doble toque): se muestra como invitada y no es un error.
      const r = leerRespuestaDeInvitar(res.ok, await res.json().catch(() => null));
      if (r.ok) {
        setInvitados((a) => new Set(a).add(p.id));
        return;
      }
      setAvisos((a) => ({ ...a, [p.id]: r.mensaje }));
    } catch {
      setAvisos((a) => ({ ...a, [p.id]: 'No pudimos mandar la invitación. Revisá tu conexión y probá de nuevo.' }));
    } finally {
      setInvitando(null);
    }
  };

  // Si el trabajo no admite invitar (sin lugar, hora de inicio pasada…) el resto de la pantalla ya lo dice: no se dibuja un cartel de más.
  if (extra?.puedeInvitar === false) return null;

  const sinUbicacion = Boolean(extra?.sinUbicacion);
  const hayAlgo = lista.length > 0;
  const primeraCarga = cargando && !hayAlgo && !error;

  return (
    <section aria-label={TITULO_DE_TRABAJADORES_SUGERIDOS} data-testid="trabajadores-sugeridos" className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white">
          <UserPlus className="h-5 w-5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          {TITULO_DE_TRABAJADORES_SUGERIDOS}
        </h3>
        {hayAlgo && (
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => mover(-1)}
              aria-label="Ver personas anteriores"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-300 text-slate-700 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => mover(1)}
              aria-label="Ver más personas"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-300 text-slate-700 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      <p className="mb-3 text-xs text-slate-600 dark:text-slate-300">{AYUDA_DE_TRABAJADORES_SUGERIDOS}</p>

      <Transicion mostrar={sinUbicacion && hayAlgo}>
        {sinUbicacion && hayAlgo && (
          <p data-testid="sugeridos-sin-ubicacion" className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
            Este trabajo no tiene una dirección en el mapa, así que no pudimos ordenar por cercanía: te mostramos primero a quienes hacen el rubro.
          </p>
        )}
      </Transicion>

      <Transicion mostrar={!!error}>
        {error && (
          <div role="alert" data-testid="sugeridos-error" className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-700 dark:bg-red-950 dark:text-red-100">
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
        <div className="flex gap-3 overflow-hidden" aria-busy="true" aria-label="Cargando personas sugeridas">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-48 w-64 shrink-0 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-700" />
          ))}
        </div>
      )}

      {!primeraCarga && !hayAlgo && !error && (
        <p data-testid="sugeridos-vacio" className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600 dark:bg-slate-900/40 dark:text-slate-300">
          Todavía no encontramos personas que hagan este rubro. Cuando se sume alguien, aparece acá; mientras tanto, tu publicación sigue abierta a postulaciones.
        </p>
      )}

      {hayAlgo && (
        <ul
          ref={carril}
          data-testid="carrusel-de-sugeridos"
          tabIndex={0}
          aria-label="Personas sugeridas: deslizá para ver más"
          className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
        >
          {lista.map((p) => {
            const r = mostrarRating(p.rating, p.reviewsCount);
            const lugar = [p.city, p.state].filter(Boolean).join(', ');
            const rubros = p.workAnyCategory ? [{ id: 'cualquiera', label: 'Cualquier rubro' }] : p.rubros;
            const etiquetas = etiquetasDeUnTrabajadorSugerido(p);
            const yaInvitado = p.invitado || invitados.has(p.id);
            const aviso = avisos[p.id];
            return (
              <li key={p.id} data-testid="sugerido" className="flex w-64 shrink-0 snap-start flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
                <div className="flex items-center gap-3">
                  <AvatarConInicial src={p.avatar ? getImageUrl(p.avatar) : null} nombre={p.name} className="h-12 w-12 shrink-0 rounded-full text-base" />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                      <span className="truncate">{p.name}</span>
                      {p.pro && <span className="shrink-0 rounded bg-gradient-to-r from-amber-500 to-orange-500 px-1.5 py-0.5 text-[10px] font-bold text-white">PRO</span>}
                    </p>
                    <p className="flex items-center gap-1 text-sm text-amber-700 dark:text-amber-400">
                      <Star className={`h-3.5 w-3.5 ${r.tieneCalificacion ? 'fill-current' : ''}`} aria-hidden="true" />
                      <span>{r.texto}</span>
                      {r.tieneCalificacion && <span className="text-xs text-slate-500 dark:text-slate-400">({p.reviewsCount})</span>}
                    </p>
                  </div>
                </div>
                {p.profession && <p className="truncate text-sm text-slate-700 dark:text-slate-300">{p.profession}</p>}
                {etiquetas.length > 0 && (
                  <div className="flex flex-wrap gap-1" data-testid="coincidencias-del-sugerido">
                    {etiquetas.map((e) => (
                      <span key={e} className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300">
                        {e}
                      </span>
                    ))}
                  </div>
                )}
                {rubros.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {rubros.slice(0, 2).map((x) => (
                      <span key={x.id} className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:bg-sky-900/30 dark:text-sky-300">
                        {x.label}
                      </span>
                    ))}
                    {rubros.length > 2 && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 dark:bg-slate-700 dark:text-slate-300">+{rubros.length - 2}</span>}
                  </div>
                )}
                <div className="space-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                  {lugar && (
                    <p className="flex items-center gap-1">
                      <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">{lugar}</span>
                    </p>
                  )}
                  {p.completedJobs > 0 && (
                    <p className="pl-4">
                      {p.completedJobs} trabajo{p.completedJobs === 1 ? '' : 's'} completado{p.completedJobs === 1 ? '' : 's'}
                    </p>
                  )}
                </div>
                <div className="mt-auto flex flex-col gap-2">
                  {yaInvitado ? (
                    <span data-testid="sugerido-invitado" className="inline-flex min-h-[2.5rem] items-center justify-center rounded-lg bg-emerald-50 px-3 text-sm font-semibold text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300">
                      Invitado
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void invitar(p)}
                      disabled={invitando === p.id}
                      data-testid="invitar-a-postularse"
                      className="inline-flex min-h-[2.5rem] items-center justify-center rounded-lg bg-marca-accion px-3 py-2 text-sm font-bold text-marca-noche transition-colors hover:bg-marca-accion-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-marca-cielo-texto focus-visible:ring-offset-2 disabled:opacity-60 dark:focus-visible:ring-marca-cielo dark:focus-visible:ring-offset-marca-noche"
                    >
                      {invitando === p.id ? 'Invitando…' : 'Invitar a postularse'}
                    </button>
                  )}
                  <Link
                    to={`/profile/${p.username || p.id}`}
                    className="text-center text-xs font-semibold text-sky-700 underline hover:text-sky-800 dark:text-sky-300 dark:hover:text-sky-200"
                  >
                    Ver perfil
                  </Link>
                  <Transicion mostrar={!!aviso}>
                    {aviso && (
                      <p role="alert" data-testid="sugerido-aviso" className="text-xs text-red-700 dark:text-red-300">
                        {aviso}
                      </p>
                    )}
                  </Transicion>
                </div>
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
    </section>
  );
}
