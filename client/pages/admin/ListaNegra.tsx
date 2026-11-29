import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Loader2, Search } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useCambiosDeAdministracion } from '../../hooks/useSocket';
import useDialog from '../../hooks/useDialog';
import { useToast } from '../../components/ui/Toast';
import Transicion from '../../components/ui/Transicion';
import { BarraDePestanas, PanelDePestana, usePestana, type Pestana } from '../../components/admin/Pestanas';
import { pedirAlServidor } from '../../components/admin/pedirAlServidor';

/**
 * Lista negra e infracciones. Agregar a la lista suspende la cuenta; quitarla la vuelve a habilitar. Con la quinta infracción la cuenta se suspende sola.
 * (La pestaña «Seguridad» bloquea direcciones de internet: es otra cosa.)
 */
interface Persona { id: string; name: string; email?: string; infractions?: number; trustScore?: number; isBanned?: boolean }
interface Entrada {
  id: number | string;
  userId: string;
  type: string;
  severity: 'low' | 'medium' | 'high';
  reason: string;
  autoAdded: boolean;
  createdAt: string;
  resolvedAt?: string | null;
  resolutionNotes?: string | null;
  user?: Persona | null;
  addedByUser?: { name: string } | null;
}

const TIPOS: Record<string, string> = { fraud: 'Fraude', repeated_violations: 'Faltas repetidas', payment_issues: 'Problemas de pago', abuse: 'Maltrato o abuso', spam: 'Publicidad no deseada', other: 'Otro' };
const GRAVEDAD: Record<string, string> = { low: 'Baja', medium: 'Media', high: 'Alta' };
const PESTANAS: Pestana[] = [{ id: 'active', rotulo: 'En la lista' }, { id: 'resolved', rotulo: 'Quitadas' }];
const campo = 'w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-700 dark:text-white';
const rotulo = 'mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300';

export default function ListaNegra() {
  const { token } = useAuth();
  const toast = useToast();
  const { confirm, dialog } = useDialog();
  const [estado, cambiarEstado] = usePestana(PESTANAS);
  const [entradas, setEntradas] = useState<Entrada[] | null>(null);
  const [enRiesgo, setEnRiesgo] = useState<Persona[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const [busqueda, setBusqueda] = useState('');
  const [resultados, setResultados] = useState<Persona[]>([]);
  const [elegida, setElegida] = useState<Persona | null>(null);
  const [tipo, setTipo] = useState('fraud');
  const [gravedad, setGravedad] = useState('medium');
  const [motivo, setMotivo] = useState('');
  const turno = useRef(0);

  const cargar = useCallback(async () => {
    try {
      const d = await pedirAlServidor(`/api/admin/blacklist?status=${estado}&limit=100`, { token });
      setEntradas(d.data);
      setEnRiesgo(d.highRiskUsers || []);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [estado, token]);

  useEffect(() => {
    setEntradas(null);
    void cargar();
  }, [cargar]);
  useCambiosDeAdministracion(['listaNegra', 'user'], () => void cargar());

  useEffect(() => {
    const t = busqueda.trim();
    const mio = ++turno.current;
    if (t.length < 2) {
      setResultados([]);
      return;
    }
    const reloj = setTimeout(async () => {
      try {
        const d = await pedirAlServidor(`/api/admin/users?search=${encodeURIComponent(t)}&limit=8`, { token });
        if (mio === turno.current) setResultados(d.data || []);
      } catch (e) {
        if (mio === turno.current) setError((e as Error).message);
      }
    }, 350);
    return () => clearTimeout(reloj);
  }, [busqueda, token]);

  const hacer = async (accion: () => Promise<{ message?: string }>) => {
    if (ocupado) return;
    setOcupado(true);
    setError(null);
    try {
      const r = await accion();
      toast.success(r.message || 'Listo');
      setElegida(null);
      setMotivo('');
      setBusqueda('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(false);
      await cargar();
    }
  };

  const agregar = () => {
    if (!elegida) return;
    confirm({
      title: `Suspender a ${elegida.name}`,
      message: 'La cuenta entra en la lista negra y queda suspendida hasta que la quites de la lista.',
      confirmLabel: 'Sí, suspender',
      tone: 'danger',
      onConfirm: () => hacer(() => pedirAlServidor(`/api/admin/blacklist/${elegida.id}/add`, { metodo: 'POST', cuerpo: { type: tipo, severity: gravedad, reason: motivo.trim() }, token })),
    });
  };
  const anotarInfraccion = () => {
    if (!elegida) return;
    confirm({
      title: `Anotar una infracción a ${elegida.name}`,
      message: 'Suma una infracción y baja su puntaje de confianza. Con la quinta, la cuenta se suspende sola.',
      confirmLabel: 'Anotar',
      tone: 'warning',
      onConfirm: () => hacer(() => pedirAlServidor(`/api/admin/blacklist/${elegida.id}/infraction`, { metodo: 'POST', cuerpo: { reason: motivo.trim() }, token })),
    });
  };
  const quitar = (e: Entrada) =>
    confirm({
      title: `Quitar de la lista a ${e.user?.name || 'esta cuenta'}`,
      message: 'La cuenta vuelve a quedar habilitada. El historial se conserva.',
      confirmLabel: 'Quitar y habilitar',
      tone: 'warning',
      onConfirm: () => hacer(() => pedirAlServidor(`/api/admin/blacklist/${e.userId}/remove`, { metodo: 'POST', cuerpo: {}, token })),
    });

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <Helmet><title>Lista negra · Administración</title></Helmet>
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Lista negra</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Cuentas suspendidas por conducta, y las infracciones de cada una.</p>
      </div>
      <Transicion mostrar={!!error}><div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-700 dark:bg-red-900/20 dark:text-red-300">{error}</div></Transicion>

      <section aria-labelledby="titulo-sumar" className="space-y-3 rounded-lg bg-white p-4 shadow dark:bg-slate-800">
        <h2 id="titulo-sumar" className="font-semibold text-slate-900 dark:text-white">Sumar una cuenta o anotar una infracción</h2>
        {elegida ? (
          <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
            <strong className="text-slate-900 dark:text-white">{elegida.name}</strong> {elegida.email} · {elegida.infractions || 0} infracciones
            <button type="button" onClick={() => setElegida(null)} className="text-sky-600 hover:underline dark:text-sky-400">Elegir otra</button>
          </p>
        ) : (
          <div>
            <label htmlFor="buscar-cuenta" className={rotulo}>Buscar la cuenta (nombre o correo)</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input id="buscar-cuenta" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} className={`${campo} pl-9`} autoComplete="off" />
            </div>
            {resultados.length > 0 && (
              <ul className="animate-fadeIn mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
                {resultados.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => { setElegida(p); setResultados([]); }} className="w-full p-2.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-700">
                      <span className="font-medium text-slate-900 dark:text-white">{p.name}</span> <span className="text-slate-500 dark:text-slate-400">{p.email}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <Transicion mostrar={!!elegida}>
          {elegida && (
            <div className="space-y-3">
              <label className="block">
                <span className={rotulo}>Motivo (10 caracteres o más)</span>
                <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} maxLength={300} className={campo} />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block"><span className={rotulo}>Tipo (para la lista)</span>
                  <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={campo}>{Object.entries(TIPOS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
                </label>
                <label className="block"><span className={rotulo}>Gravedad (para la lista)</span>
                  <select value={gravedad} onChange={(e) => setGravedad(e.target.value)} className={campo}>{Object.entries(GRAVEDAD).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={ocupado || motivo.trim().length < 10} onClick={agregar} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">Agregar a la lista y suspender</button>
                <button type="button" disabled={ocupado || motivo.trim().length < 10} onClick={anotarInfraccion} className="rounded-lg border border-amber-400 px-4 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50 dark:border-amber-600 dark:text-amber-200 dark:hover:bg-amber-900/20">Anotar una infracción</button>
              </div>
            </div>
          )}
        </Transicion>
      </section>

      {enRiesgo.length > 0 && (
        <section aria-labelledby="titulo-riesgo" className="animate-fadeIn rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-900/20">
          <h2 id="titulo-riesgo" className="mb-2 font-semibold text-amber-900 dark:text-amber-100">Con 3 infracciones o más y todavía habilitadas</h2>
          <ul className="space-y-1 text-sm text-amber-900 dark:text-amber-100">
            {enRiesgo.map((p) => <li key={p.id}><Link to={`/profile/${p.id}`} className="font-medium underline">{p.name}</Link> · {p.infractions} infracciones · confianza {p.trustScore}</li>)}
          </ul>
        </section>
      )}

      <BarraDePestanas pestanas={PESTANAS} actual={estado} onCambiar={cambiarEstado} etiqueta="Entradas de la lista" />
      <PanelDePestana id={estado}>
        {entradas === null ? (
          !error && <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-sky-500" aria-label="Cargando" />
        ) : entradas.length === 0 ? (
          <p className="rounded-lg bg-white p-8 text-center text-slate-500 shadow dark:bg-slate-800 dark:text-slate-400">{estado === 'active' ? 'No hay cuentas en la lista.' : 'Todavía no se quitó ninguna.'}</p>
        ) : (
          <ul className="space-y-3">
            {entradas.map((e) => (
              <li key={e.id} data-testid="entrada-de-la-lista" className="rounded-lg bg-white p-4 shadow dark:bg-slate-800">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <Link to={`/profile/${e.userId}`} className="font-semibold text-slate-900 hover:underline dark:text-white">{e.user?.name || 'Cuenta eliminada'}</Link>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700 dark:bg-slate-700 dark:text-slate-200">{TIPOS[e.type] || e.type}</span>
                  <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800 dark:bg-red-900/40 dark:text-red-200">Gravedad {GRAVEDAD[e.severity]?.toLowerCase()}</span>
                </p>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700 dark:text-slate-300">{e.reason}</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{e.autoAdded ? 'Se agregó sola al llegar al tope de infracciones' : `La agregó ${e.addedByUser?.name || 'el equipo'}`} el {new Date(e.createdAt).toLocaleDateString('es-AR')}{e.resolvedAt ? ` · quitada el ${new Date(e.resolvedAt).toLocaleDateString('es-AR')}` : ''}</p>
                {estado === 'active' && <button type="button" disabled={ocupado} onClick={() => quitar(e)} className="mt-3 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700">Quitar de la lista</button>}
              </li>
            ))}
          </ul>
        )}
      </PanelDePestana>
      {dialog}
    </div>
  );
}
