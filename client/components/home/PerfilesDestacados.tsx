import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { PromotedCard } from '../profile/ProfilePromotion';
import Transicion from '../ui/Transicion';
import { iniciarVisitaDePromocion } from '../../utils/visitaDePromocion';

/**
 * Los perfiles que pagaron días de promoción, en el muro de trabajos («Promocionar perfil», Configuración). Antes la promoción se reservaba pero no se mostraba en ningún lado:
 * nadie podía ver lo que se compraba. Se piden los que están vigentes HOY (pagos y activos), se mezclan para que todos tengan su turno y se muestran hasta tres, con la marca
 * «Promocionado» (siempre se aclara que es publicidad).
 *
 * Quien pagó ve además SU tarjeta, marcada como suya (pedido del dueño, 2026-11-30: pagó y no la veía, porque el muro dejaba afuera a quien lo mira). Verla no cuenta como vista.
 */
interface Perfil {
  id: string;
  username: string | null;
  name: string;
  avatar: string | null;
  rating: number;
  reviewsCount: number;
  skills: string[];
  location: string | null;
}

interface MiTarjeta {
  /** null si solo tiene días reservados sin pagar. */
  tarjeta: Perfil | null;
  seVeHoy?: boolean;
  proximoDia?: string | null;
  diasPagados?: number;
  vistasDeHoy?: number;
  clicsDeHoy?: number;
  /** Días reservados que todavía no se pagaron: no se muestran hasta pagarse (2026-12-07). */
  diasSinPagar?: number;
}

const Tarjeta = ({ p }: { p: Perfil }) => (
  <PromotedCard p={{ name: p.name, avatar: p.avatar, rating: p.rating, reviewsCount: p.reviewsCount, skills: p.skills, location: p.location }} />
);

const diaLargo = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'long', day: 'numeric', month: 'numeric' });

export default function PerfilesDestacados({ excluirId }: { excluirId?: string }) {
  const [perfiles, setPerfiles] = useState<Perfil[]>([]);
  const [mia, setMia] = useState<MiTarjeta | null>(null);
  const { search } = useLocation();
  const pidioVerLaSuya = new URLSearchParams(search).has('mi-promocion');
  const laMia = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vigente = true;
    // El servidor sortea quiénes se muestran y cuenta la impresión de cada uno.
    fetch(`/api/profile-promotion/activos${excluirId ? `?excluir=${encodeURIComponent(excluirId)}` : ''}`)
      .then((r) => r.json())
      .then((d) => {
        if (!vigente || !d?.success || !Array.isArray(d.data)) return;
        setPerfiles(d.data as Perfil[]);
      })
      .catch(() => {
        /* sin destacados: el muro se ve igual */
      });
    if (excluirId) {
      fetch('/api/profile-promotion/mi-tarjeta', { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } })
        .then((r) => r.json())
        .then((d) => {
          if (vigente && d?.success && (d.data?.tarjeta || d.data?.diasSinPagar > 0)) setMia(d.data as MiTarjeta);
        })
        .catch(() => {
          /* sin la tarjeta propia: el muro se ve igual */
        });
    }
    return () => {
      vigente = false;
    };
  }, [excluirId]);

  // Quien viene de «Ver mi promoción en el muro» llega hasta su tarjeta.
  useEffect(() => {
    if (mia && pidioVerLaSuya) laMia.current?.scrollIntoView({ block: 'center' });
  }, [mia, pidioVerLaSuya]);

  const sinPagar = mia?.diasSinPagar ?? 0;

  return (
    <>
      {/* Reservó días y no los pagó: hasta pagarlos no se muestran (antes no había nada que lo dijera y parecía que la promoción no andaba). */}
      <Transicion mostrar={sinPagar > 0}>
        {sinPagar > 0 && (
          <p data-testid="promocion-sin-pagar" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
            Reservaste {sinPagar} {sinPagar === 1 ? 'día' : 'días'} de promoción de tu perfil. Se muestran en el inicio cuando los pagues.{' '}
            <Link to="/settings?tab=promotion" className="font-semibold underline">
              Pagar mis días
            </Link>
          </p>
        )}
      </Transicion>
      <Transicion mostrar={!!mia?.tarjeta}>
        {mia?.tarjeta && (
          <section ref={laMia} aria-label="Tu promoción" className="mb-6" data-testid="mi-promocion-en-el-muro">
            <h3 className="mb-1 text-sm font-semibold text-slate-700 dark:text-slate-300">
              {mia.seVeHoy ? 'Tu promoción: así la ven hoy los demás' : `Tu promoción empieza el ${diaLargo(mia.proximoDia as string)}. Así se va a ver`}
            </h3>
            {/* La tarjeta lleva a tu perfil (como la ven los demás). Mirarla o tocarla vos no suma vistas ni clics. */}
            <Link
              to={`/profile/${mia.tarjeta.username || mia.tarjeta.id}`}
              aria-label="Ver mi perfil"
              data-testid="mi-tarjeta-lleva-al-perfil"
              className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 sm:max-w-sm"
            >
              <Tarjeta p={mia.tarjeta} />
            </Link>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {mia.seVeHoy ? `Hoy: ${mia.vistasDeHoy} ${mia.vistasDeHoy === 1 ? 'vista' : 'vistas'} y ${mia.clicsDeHoy} ${mia.clicsDeHoy === 1 ? 'clic' : 'clics'}. Mirarla vos no suma vistas. ` : ''}
              <Link to="/settings?tab=promotion" className="font-semibold text-sky-700 underline dark:text-sky-300">
                Ver mis días y sus números
              </Link>
            </p>
          </section>
        )}
      </Transicion>
      {perfiles.length > 0 && (
        <section aria-label="Profesionales destacados" className="mb-6" data-testid="perfiles-destacados">
          <h3 className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-300">Profesionales destacados</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {perfiles.map((p) => (
              <Link
                key={p.id}
                to={`/profile/${p.username || p.id}`}
                // Se llega desde la tarjeta promocionada: el perfil mide cuánto se queda la persona y si escribe (sin guardar quién es).
                state={{ desdePromocion: true }}
                onClick={() => {
                  // un clic más para sus estadísticas, y empieza la visita (no frena la navegación)
                  iniciarVisitaDePromocion(p.id);
                }}
                className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
                <Tarjeta p={p} />
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
