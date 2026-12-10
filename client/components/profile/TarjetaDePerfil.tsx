import { Link } from 'react-router-dom';
import { MapPin, Star } from 'lucide-react';
import AvatarConInicial from '../ui/AvatarConInicial';
import { getImageUrl } from '../../utils/imageUrl';
import { mostrarRating } from '../../../shared/rating/display';

/**
 * La tarjeta de un perfil en los resultados del buscador de la portada y del feed (pedido del dueño, 2026-11-12): foto, nombre, reputación y rubros. Datos de
 * `GET /api/users/directory` (público: sin contacto ni la calle del domicilio). Antes vivía en la página `/profesionales`, que se eliminó el 2026-12-10 («esto debe
 * llevarte directo al buscador del feed»): hoy los perfiles se buscan desde el buscador del inicio (pestaña «Perfiles»).
 */
export interface Tarjeta {
  id: string;
  name: string;
  username: string;
  avatar?: string | null;
  rating: number;
  reviewsCount: number;
  completedJobs: number;
  role: string;
  profession?: string | null;
  city?: string | null;
  state?: string | null;
  rubros: Array<{ id: string; label: string }>;
  workAnyCategory: boolean;
  workZones: Array<{ name: string; radiusKm?: number }>;
  workRadiusKm?: number | null;
  membershipTier?: string | null;
  hasMembership?: boolean | null;
  /** Solo viene si quien busca dio su ubicación, su presupuesto o un día; trae únicamente lo que SÍ cumple (nunca distancias ni precios). */
  ajuste?: { enZona: boolean; dentroDelPresupuesto: boolean; disponibleEseDia: boolean };
}

/** Las insignias de lo que coincide con lo que pidió quien busca. */
function insigniasDelAjuste(a: Tarjeta['ajuste']): string[] {
  if (!a) return [];
  return [a.enZona ? 'Trabaja en tu zona' : '', a.dentroDelPresupuesto ? 'Su precio habitual entra en tu presupuesto' : '', a.disponibleEseDia ? 'Atiende ese día' : ''].filter(Boolean);
}

export default function TarjetaDePerfil({ u }: { u: Tarjeta }) {
  const r = mostrarRating(u.rating, u.reviewsCount);
  const lugar = [u.city, u.state].filter(Boolean).join(', ');
  const rubros = u.workAnyCategory ? [{ id: 'cualquiera', label: 'Cualquier rubro' }] : u.rubros;
  const coincidencias = insigniasDelAjuste(u.ajuste);
  return (
    <li>
      <Link
        to={`/profile/${u.username}`}
        className="flex h-full flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-sky-400 hover:shadow-md dark:border-slate-700 dark:bg-slate-800"
        data-testid="tarjeta-de-perfil"
      >
        <div className="flex items-center gap-3">
          <AvatarConInicial src={u.avatar ? getImageUrl(u.avatar) : null} nombre={u.name} className="h-14 w-14 shrink-0 rounded-full text-lg" />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
              <span className="truncate">{u.name}</span>
              {u.membershipTier === 'pro' && u.hasMembership && (
                <span className="shrink-0 rounded bg-gradient-to-r from-amber-500 to-orange-500 px-1.5 py-0.5 text-[10px] font-bold text-white">PRO</span>
              )}
            </p>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">@{u.username}</p>
            <p className="mt-0.5 flex items-center gap-1 text-sm text-amber-600 dark:text-amber-400">
              <Star className={`h-3.5 w-3.5 ${r.tieneCalificacion ? 'fill-current' : ''}`} aria-hidden="true" />
              <span>{r.texto}</span>
              {r.tieneCalificacion && <span className="text-xs text-slate-400">({u.reviewsCount})</span>}
            </p>
          </div>
        </div>
        {u.profession && <p className="text-sm text-slate-700 dark:text-slate-300">{u.profession}</p>}
        {coincidencias.length > 0 && (
          <div className="flex flex-wrap gap-1" data-testid="coincidencias-del-perfil">
            {coincidencias.map((c) => (
              <span key={c} className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300">{c}</span>
            ))}
          </div>
        )}
        {rubros.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {rubros.slice(0, 3).map((x) => (
              <span key={x.id} className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:bg-sky-900/30 dark:text-sky-300">{x.label}</span>
            ))}
            {rubros.length > 3 && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 dark:bg-slate-700 dark:text-slate-300">+{rubros.length - 3}</span>}
          </div>
        )}
        <div className="mt-auto space-y-0.5 text-xs text-slate-500 dark:text-slate-400">
          {(lugar || u.workRadiusKm) && (
            <p className="flex items-center gap-1">
              <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{lugar || 'Zona de trabajo'}{u.workRadiusKm ? ` · hasta ${u.workRadiusKm} km` : ''}</span>
            </p>
          )}
          {u.workZones.length > 0 && <p className="truncate pl-4">También: {u.workZones.map((z) => z.name).join(', ')}</p>}
          {u.completedJobs > 0 && <p className="pl-4">{u.completedJobs} trabajo{u.completedJobs === 1 ? '' : 's'} completado{u.completedJobs === 1 ? '' : 's'}</p>}
        </div>
      </Link>
    </li>
  );
}
