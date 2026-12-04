import { useState } from 'react';
import { AlertCircle, CheckCircle, Loader2, Search } from 'lucide-react';
import Transicion from '../ui/Transicion';
import { sinEnviarConEnter } from '../../utils/senalarCampo';

/**
 * «¿Por qué no aparece un contrato en Pagos a trabajadores?» (pedido del dueño, 2026-12-05: «me sale que debo pagar del contrato 95c6… pero no de b915…»).
 * Se pega el id del contrato (completo o un pedazo) y el servidor repite las condiciones de la lista y dice cuál no se cumple y qué hacer.
 * Solo lee: no cambia nada.
 */
interface Respuesta {
  contratoId: string;
  enLaLista: boolean;
  motivos: string[];
  pagableDesde?: string;
}

export default function PorQueNoEstaEnPagos() {
  const [texto, setTexto] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [respuesta, setRespuesta] = useState<Respuesta | null>(null);

  const revisar = async () => {
    const limpio = texto.trim();
    if (limpio.length < 6) {
      setError('Pegá el id del contrato: el completo o al menos 6 caracteres.');
      setRespuesta(null);
      return;
    }
    setCargando(true);
    setError(null);
    try {
      const r = await fetch(`/api/admin/pending-payments/explicar/${encodeURIComponent(limpio)}`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) {
        setRespuesta(null);
        setError(d.message || 'No se pudo revisar ese contrato.');
      } else {
        setRespuesta(d.data as Respuesta);
      }
    } catch {
      setRespuesta(null);
      setError('No pudimos conectar con DOAPP. Probá de nuevo.');
    } finally {
      setCargando(false);
    }
  };

  return (
    <details className="rounded-lg bg-white shadow dark:bg-gray-800" data-testid="por-que-no-esta">
      <summary className="flex cursor-pointer items-center gap-2 rounded-lg px-4 py-3 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-700/50">
        <Search className="h-4 w-4" aria-hidden="true" />
        ¿Por qué no aparece un contrato en esta lista?
      </summary>
      <div className="space-y-3 border-t border-gray-200 px-4 pb-4 pt-3 dark:border-gray-700">
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Pegá el id del contrato (completo o un pedazo del principio o del final) y te decimos si entra a «Pagos a trabajadores» y, si no, qué falta.
        </p>
        <form
          onKeyDown={sinEnviarConEnter}
          onSubmit={(e) => {
            e.preventDefault();
            void revisar();
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Ej.: b915bea7"
            aria-label="Id del contrato"
            autoComplete="off"
            className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder-gray-400 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
          />
          <button
            type="submit"
            disabled={cargando}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
          >
            {cargando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />}
            Revisar
          </button>
        </form>
        <Transicion mostrar={!!error}>
          {error && (
            <p role="alert" className="flex items-start gap-2 text-sm text-red-600 dark:text-red-400">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}
        </Transicion>
        <Transicion mostrar={!!respuesta}>
          {respuesta && (
            <div
              role="status"
              className={`rounded-lg border p-3 text-sm ${respuesta.enLaLista ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-200' : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200'}`}
              data-testid="por-que-no-esta-respuesta"
            >
              <p className="flex items-center gap-2 font-semibold">
                {respuesta.enLaLista ? <CheckCircle className="h-4 w-4" aria-hidden="true" /> : <AlertCircle className="h-4 w-4" aria-hidden="true" />}
                {respuesta.enLaLista ? 'Este contrato SÍ está en la lista de pagos a trabajadores.' : 'Este contrato NO está en la lista.'}
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {respuesta.motivos.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
              {respuesta.pagableDesde && (
                <p className="mt-2 text-xs">
                  Se puede transferir desde el {new Date(respuesta.pagableDesde).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' })}.
                </p>
              )}
            </div>
          )}
        </Transicion>
      </div>
    </details>
  );
}
