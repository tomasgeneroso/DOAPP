import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Loader2, Star } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useCambiosDeAdministracion } from '../../hooks/useSocket';
import { useToast } from '../../components/ui/Toast';
import Transicion from '../../components/ui/Transicion';
import { BarraDePestanas, PanelDePestana, usePestana, type Pestana } from '../../components/admin/Pestanas';
import { pedirAlServidor } from '../../components/admin/pedirAlServidor';

/** Las denuncias de reseñas no llegaban a ninguna pantalla. Acá se decide: ocultar (con motivo, sale del perfil y de la puntuación), dejarla o restaurarla. */
interface Resena {
  id: string;
  rating: number | null;
  comment?: string | null;
  response?: string | null;
  flagReason?: string | null;
  createdAt: string;
  moderatedAt?: string | null;
  reviewer?: { id: string; name: string } | null;
  reviewed?: { id: string; name: string } | null;
  moderator?: { name: string } | null;
}

const MINIMO_DEL_MOTIVO = 10;

export default function ResenasDenunciadas() {
  const { token } = useAuth();
  const toast = useToast();
  const [totales, setTotales] = useState({ denunciadas: 0, ocultas: 0 });
  const pestanas: Pestana[] = [
    { id: 'denunciadas', rotulo: 'Denunciadas', insignia: totales.denunciadas || undefined },
    { id: 'ocultas', rotulo: 'Ocultas', insignia: totales.ocultas || undefined },
  ];
  const [vista, cambiarVista] = usePestana(pestanas);
  const [resenas, setResenas] = useState<Resena[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocultando, setOcultando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const d = await pedirAlServidor(`/api/reviews/moderacion?estado=${vista}`, { token });
      setResenas(d.data);
      setTotales(d.totales);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [vista, token]);

  useEffect(() => {
    setResenas(null);
    setOcultando(null);
    void cargar();
  }, [cargar]);
  useCambiosDeAdministracion(['resena'], () => void cargar());

  const moderar = async (id: string, accion: 'ocultar' | 'dejar' | 'restaurar') => {
    if (ocupado) return;
    setOcupado(true);
    setError(null);
    try {
      const d = await pedirAlServidor(`/api/reviews/${id}/moderar`, { metodo: 'POST', cuerpo: { accion, motivo: motivo.trim() }, token });
      toast.success(d.message);
      setOcultando(null);
      setMotivo('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(false);
      await cargar();
    }
  };

  const persona = (p?: { id: string; name: string } | null) => (p ? <Link to={`/profile/${p.id}`} className="font-medium text-sky-700 hover:underline dark:text-sky-300">{p.name}</Link> : 'Cuenta eliminada');

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <Helmet><title>Reseñas denunciadas · Administración</title></Helmet>
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Reseñas denunciadas</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Una reseña oculta deja de verse en el perfil y de contar en la puntuación. Las dos personas reciben el aviso con el motivo.</p>
      </div>
      <BarraDePestanas pestanas={pestanas} actual={vista} onCambiar={cambiarVista} etiqueta="Reseñas por revisar" />
      <Transicion mostrar={!!error}><div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-700 dark:bg-red-900/20 dark:text-red-300">{error}</div></Transicion>

      <PanelDePestana id={vista}>
        {resenas === null ? (
          !error && <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-sky-500" aria-label="Cargando" />
        ) : resenas.length === 0 ? (
          <p className="rounded-lg bg-white p-8 text-center text-slate-500 shadow dark:bg-slate-800 dark:text-slate-400">{vista === 'ocultas' ? 'No hay reseñas ocultas.' : 'No hay denuncias por revisar.'}</p>
        ) : (
          <ul className="space-y-3">
            {resenas.map((r) => (
              <li key={r.id} data-testid="resena-por-revisar" className="space-y-3 rounded-lg bg-white p-4 shadow dark:bg-slate-800">
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                  <span>{persona(r.reviewer)} sobre {persona(r.reviewed)}</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400"><Star className="h-4 w-4 fill-current" aria-hidden="true" /> {r.rating ?? '—'}</span>
                  <span className="text-xs text-slate-500">{new Date(r.createdAt).toLocaleDateString('es-AR')}</span>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm text-slate-900 dark:text-slate-100">{r.comment || 'Sin comentario.'}</p>
                {r.response && <p className="ml-4 border-l-4 border-sky-400 pl-3 text-sm text-slate-700 dark:text-slate-300">Respuesta: {r.response}</p>}
                {vista === 'denunciadas' && r.flagReason && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100"><strong>Motivo de la denuncia:</strong> {r.flagReason}</p>}
                {vista === 'ocultas' && <p className="text-xs text-slate-500 dark:text-slate-400">La ocultó {r.moderator?.name || 'el equipo'}{r.moderatedAt ? ` el ${new Date(r.moderatedAt).toLocaleString('es-AR')}` : ''}.</p>}

                <div className="flex flex-wrap gap-2">
                  {vista === 'denunciadas' ? (
                    <>
                      <button type="button" disabled={ocupado} onClick={() => { setOcultando(ocultando === r.id ? null : r.id); setMotivo(''); }} aria-expanded={ocultando === r.id} className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/20">Ocultar</button>
                      <button type="button" disabled={ocupado} onClick={() => void moderar(r.id, 'dejar')} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700">Dejarla publicada</button>
                    </>
                  ) : (
                    <button type="button" disabled={ocupado} onClick={() => void moderar(r.id, 'restaurar')} className="rounded-lg border border-sky-300 px-4 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-50 disabled:opacity-50 dark:border-sky-700 dark:text-sky-300 dark:hover:bg-sky-900/20">Volver a publicarla</button>
                  )}
                </div>
                <Transicion mostrar={ocultando === r.id}>
                  {ocultando === r.id && (
                    <div className="space-y-2">
                      <label className="block">
                        <span className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">Motivo (lo leen las dos personas)</span>
                        <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} maxLength={500} className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-700 dark:text-white" />
                      </label>
                      <button type="button" disabled={ocupado || motivo.trim().length < MINIMO_DEL_MOTIVO} onClick={() => void moderar(r.id, 'ocultar')} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">Confirmar y ocultar</button>
                    </div>
                  )}
                </Transicion>
              </li>
            ))}
          </ul>
        )}
      </PanelDePestana>
    </div>
  );
}
