import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import useDialog from '../../hooks/useDialog';
import { useToast } from '../ui/Toast';
import Transicion from '../ui/Transicion';
import { pedirAlServidor } from './pedirAlServidor';

/**
 * Cuánto dinero puede mover por día cada rol del equipo (solo lo cambia el dueño). «Sin tope» se elige con su casilla: un campo vacío no lo quita por accidente.
 */
const ROLES: Record<string, string> = { support: 'Soporte', admin: 'Administración', super_admin: 'Super administración', owner: 'Dueño' };
type Valores = Record<string, { sinTope: boolean; monto: string }>;
const aTexto = (v: number | null) => (v === null ? 'sin tope' : `$${v.toLocaleString('es-AR')}`);

export default function TopesDiarios({ token }: { token: string | null }) {
  const toast = useToast();
  const { confirm, dialog } = useDialog();
  const [vigentes, setVigentes] = useState<Record<string, number | null> | null>(null);
  const [porDefecto, setPorDefecto] = useState<Record<string, number | null>>({});
  const [valores, setValores] = useState<Valores>({});
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const d = await pedirAlServidor('/api/admin/platform/daily-caps', { token });
      setVigentes(d.topes);
      setPorDefecto(d.porDefecto);
      setValores(Object.fromEntries(Object.keys(ROLES).map((r) => [r, { sinTope: d.topes[r] === null, monto: d.topes[r] === null ? '' : String(d.topes[r] ?? 0) }])));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [token]);
  useEffect(() => {
    void cargar();
  }, [cargar]);

  const nuevos = (): Record<string, number | null> => Object.fromEntries(Object.entries(valores).map(([r, v]) => [r, v.sinTope ? null : Number(v.monto)]));
  const invalido = Object.values(valores).some((v) => !v.sinTope && (v.monto.trim() === '' || !(Number(v.monto) >= 0)));
  const cambios = vigentes ? Object.entries(nuevos()).filter(([r, v]) => v !== vigentes[r]) : [];

  const guardar = () =>
    confirm({
      title: 'Cambiar los topes diarios',
      message: cambios.map(([r, v]) => `${ROLES[r]}: de ${aTexto(vigentes![r])} a ${aTexto(v)}.`).join(' '),
      confirmLabel: 'Guardar',
      tone: 'warning',
      onConfirm: async () => {
        setOcupado(true);
        setError(null);
        try {
          await pedirAlServidor('/api/admin/platform/daily-caps', { metodo: 'PUT', cuerpo: { topes: nuevos() }, token });
          toast.success('Topes guardados');
          await cargar();
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setOcupado(false);
        }
      },
    });

  return (
    <section data-testid="topes-diarios" aria-labelledby="titulo-topes" className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-800">
      <h2 id="titulo-topes" className="text-lg font-semibold text-slate-900 dark:text-white">Topes diarios de dinero por rol</h2>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Cuánta plata puede mover <strong>cada persona</strong> del equipo en un día, según su rol, al devolverle a un cliente o al transferir un retiro. Si una operación pasa su tope, se frena y la tiene que hacer alguien con más tope. En devoluciones se puede usar como máximo el 30&nbsp;% del tope: con $1.000.000, hasta $300.000. Con tope cero, el rol no mueve dinero.
      </p>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Cómo se suma el día: cuentan las devoluciones y los pagos hechos sobre contratos. Cada retiro y cada devolución por transferencia se compara solo, sin sumarse a lo anterior. «Marcar pagado» al trabajador y resolver una disputa suman, pero no se frenan.
      </p>
      <Transicion mostrar={!!error}><div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-700 dark:bg-red-900/20 dark:text-red-300">{error}</div></Transicion>
      {vigentes === null ? (
        !error && <Loader2 className="h-6 w-6 animate-spin text-sky-500" aria-label="Cargando" />
      ) : (
        <>
          <ul className="divide-y divide-slate-100 dark:divide-slate-700">
            {Object.entries(ROLES).map(([rol, nombre]) => (
              <li key={rol} className="flex flex-wrap items-center gap-3 py-2">
                <span className="w-48 text-sm font-medium text-slate-900 dark:text-white">{nombre}</span>
                <input type="number" min="0" aria-label={`Tope diario de ${nombre}`} disabled={ocupado || valores[rol]?.sinTope} value={valores[rol]?.monto ?? ''} onChange={(e) => setValores({ ...valores, [rol]: { ...valores[rol], monto: e.target.value } })} className="w-44 rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-700 dark:text-white" />
                <label className="flex items-center gap-1.5 text-sm text-slate-700 dark:text-slate-300">
                  <input type="checkbox" disabled={ocupado} checked={!!valores[rol]?.sinTope} onChange={(e) => setValores({ ...valores, [rol]: { ...valores[rol], sinTope: e.target.checked } })} /> Sin tope
                </label>
                <span className="text-xs text-slate-500 dark:text-slate-400">De fábrica: {aTexto(porDefecto[rol] ?? null)}</span>
              </li>
            ))}
          </ul>
          <button type="button" disabled={ocupado || invalido || cambios.length === 0} onClick={guardar} className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50">Guardar topes</button>
        </>
      )}
      {dialog}
    </section>
  );
}
