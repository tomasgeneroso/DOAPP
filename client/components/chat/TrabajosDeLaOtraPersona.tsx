import { useEffect, useState } from 'react';
import ImagenDelTrabajo from "@/components/jobs/ImagenDelTrabajo";
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { DollarSign, Loader2 } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';

interface TrabajoAbierto {
  id: string;
  title: string;
  description: string;
  price: number;
  category: string;
}

/**
 * Los trabajos abiertos de la persona con la que se chatea, para postularse o verlos sin salir de la conversación.
 * Los que ya tienen una postulación mía (que no se retiró ni se rechazó) llevan «Ver trabajo» en vez de «Postularme».
 */
export default function TrabajosDeLaOtraPersona({ personaId, nombre }: { personaId: string; nombre: string }) {
  const { t } = useTranslation();
  const { token } = useAuth();
  const navigate = useNavigate();
  const [trabajos, setTrabajos] = useState<TrabajoAbierto[]>([]);
  const [yaMePostule, setYaMePostule] = useState<Set<string>>(new Set());
  const [cargando, setCargando] = useState(true);
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    if (!token || !personaId) return;
    let vigente = true;
    setCargando(true);
    setFallo(false);
    const cabeceras = { Authorization: `Bearer ${token}` };
    Promise.all([
      fetch(`/api/jobs?client=${encodeURIComponent(personaId)}&status=open`, { headers: cabeceras, credentials: 'include' }).then((r) => r.json()),
      fetch('/api/proposals?type=sent', { headers: cabeceras, credentials: 'include' }).then((r) => r.json()),
    ])
      .then(([trabajosDeLaPersona, misPostulaciones]) => {
        if (!vigente) return;
        if (trabajosDeLaPersona.success) setTrabajos(trabajosDeLaPersona.jobs || []);
        else setFallo(true);
        if (misPostulaciones.success && misPostulaciones.proposals) {
          setYaMePostule(
            new Set<string>(
              misPostulaciones.proposals
                .filter((p: any) => !['withdrawn', 'rejected'].includes(p.status))
                .map((p: any) => String(p.jobId || p.job?.id || '')),
            ),
          );
        }
      })
      .catch(() => {
        if (vigente) setFallo(true);
      })
      .finally(() => {
        if (vigente) setCargando(false);
      });
    return () => {
      vigente = false;
    };
  }, [token, personaId]);

  return (
    <div className="border-b border-slate-200 bg-white px-4 py-4 dark:border-slate-700 dark:bg-slate-800" data-testid="trabajos-de-la-otra-persona">
      <div className="mx-auto max-w-4xl">
        <h3 className="mb-4 text-sm font-semibold text-slate-900 dark:text-white">
          {t('chat.availableJobsOf', 'Trabajos disponibles de {{name}}', { name: nombre })}
        </h3>
        {cargando ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-8 w-8 animate-spin text-sky-500" aria-hidden="true" />
          </div>
        ) : fallo ? (
          <p role="alert" className="py-6 text-center text-sm text-red-700 dark:text-red-300">No pudimos cargar los trabajos. Cerrá y volvé a abrir esta lista para probar de nuevo.</p>
        ) : trabajos.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">{t('chat.noJobsAvailable', 'Los trabajos nuevos aparecen acá: volvé en un rato')}</p>
        ) : (
          <div className="grid max-h-96 gap-3 overflow-y-auto">
            {trabajos.map((trabajo) => (
              <div key={trabajo.id} className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900">
                <ImagenDelTrabajo trabajo={trabajo} className="h-14 w-20 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1">
                  <h4 className="truncate font-semibold text-slate-900 dark:text-white">{trabajo.title}</h4>
                  <p className="mt-1 line-clamp-1 text-sm text-slate-600 dark:text-slate-400">{trabajo.description}</p>
                  <div className="mt-2 flex items-center gap-3">
                    <span className="inline-flex items-center gap-1 text-sm font-medium text-sky-700 dark:text-sky-400">
                      <DollarSign className="h-4 w-4" aria-hidden="true" />
                      {Number(trabajo.price).toLocaleString('es-AR')}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">{trabajo.category}</span>
                  </div>
                </div>
                {yaMePostule.has(trabajo.id) ? (
                  <button type="button" onClick={() => navigate(`/jobs/${trabajo.id}`)} className="whitespace-nowrap rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-800">
                    {t('chat.viewJob', 'Ver trabajo')}
                  </button>
                ) : (
                  <button type="button" onClick={() => navigate(`/jobs/${trabajo.id}/apply`)} className="whitespace-nowrap rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-sky-700">
                    {t('chat.apply', 'Postularme')}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
