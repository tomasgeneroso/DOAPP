import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle, Loader2, Upload } from 'lucide-react';
import { queOfrecerEnElPedido } from '../../../shared/chat/pedidoDeArchivo';
import Transicion from '../ui/Transicion';

/**
 * El cuadro para adjuntar el comprobante que el equipo pidió por el chat (pedido del dueño, 2026-12-05): se sube ahí mismo y el archivo va solo al pago que corresponde
 * (`POST /api/payments/:id/upload-proof`). Muestra el estado de AHORA del pago (no el de cuando se pidió): si ya se aprobó o ya se subió otro, lo dice y no ofrece subir.
 * Si la transferencia ya tenía sus datos cargados se reutilizan (solo cambia el archivo); si no, se manda a la pantalla completa, que los pide.
 */
interface Resumen {
  id: string;
  method: string;
  status: string;
  proofSubmitted: boolean;
  puedeSubir: boolean;
  tieneDatosPrevios?: boolean;
}

export default function PedidoDeComprobante({ paymentId }: { paymentId: string }) {
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [cargando, setCargando] = useState(true);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subido, setSubido] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await fetch(`/api/payments/${paymentId}/resumen`);
      const d = await r.json().catch(() => ({}));
      setResumen(r.ok && d.success ? (d.data as Resumen) : null);
    } catch {
      setResumen(null);
    } finally {
      setCargando(false);
    }
  }, [paymentId]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const subir = async () => {
    if (!archivo || !resumen) return;
    setEnviando(true);
    setError(null);
    try {
      const cuerpo = new FormData();
      cuerpo.append('proof', archivo);
      if (resumen.method === 'bank_transfer') cuerpo.append('reutilizarDatos', 'true');
      const r = await fetch(`/api/payments/${paymentId}/upload-proof`, { method: 'POST', body: cuerpo });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) {
        setError(d.message || 'No se pudo subir el comprobante.');
        return;
      }
      setSubido(true);
      setArchivo(null);
      await cargar();
    } catch {
      setError('No pudimos conectar con DOAPP. Probá de nuevo.');
    } finally {
      setEnviando(false);
    }
  };

  if (cargando) {
    return <p className="mt-2 flex items-center gap-2 text-xs opacity-80"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Revisando el pago…</p>;
  }

  const oferta = queOfrecerEnElPedido(resumen);
  // Solo una transferencia con sus datos ya cargados se resuelve con el archivo suelto; Binance o una transferencia sin datos van a la pantalla completa, que los pide.
  const necesitaLosDatos = oferta.modo === 'subir' && !!resumen && !(resumen.method === 'bank_transfer' && resumen.tieneDatosPrevios);

  return (
    <div className="mt-3 rounded-xl border border-sky-200 bg-white p-3 text-sm text-slate-800 dark:border-sky-800 dark:bg-slate-900 dark:text-slate-100" data-testid="pedido-de-comprobante">
      <p className="flex items-start gap-2 font-medium">
        {oferta.modo === 'subir' ? <Upload className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" aria-hidden="true" /> : <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />}
        <span>{oferta.texto}</span>
      </p>

      {oferta.modo === 'subir' && !necesitaLosDatos && (
        <div className="mt-2 space-y-2">
          <input
            id="pedido-comprobante-archivo"
            type="file"
            accept="image/png,image/jpeg,application/pdf"
            onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
            aria-label="Archivo del comprobante (imagen o PDF)"
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white"
          />
          <button
            type="button"
            onClick={() => void subir()}
            disabled={!archivo || enviando}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
          >
            {enviando ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Upload className="h-3.5 w-3.5" aria-hidden="true" />}
            Subir comprobante
          </button>
          <p className="text-xs opacity-80">
            Usamos los mismos datos de la transferencia que ya cargaste. ¿Hay algo para corregir?{' '}
            <Link to={`/payments/${paymentId}/comprobante`} className="font-semibold text-sky-600 underline dark:text-sky-400">Completar los datos otra vez</Link>
          </p>
        </div>
      )}

      {oferta.modo === 'subir' && necesitaLosDatos && (
        <>
          <p className="mt-1 text-xs opacity-80" data-testid="pedido-comprobante-lleva-a-la-pantalla">
            Para este pago hay que completar los datos de la transferencia junto con el archivo: el botón te lleva a esa pantalla, ya con este pago elegido.
          </p>
          <Link
            to={`/payments/${paymentId}/comprobante`}
            className="mt-2 inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" /> Subir el comprobante
          </Link>
        </>
      )}

      <Transicion mostrar={!!error}>
        {error && (
          <p role="alert" className="mt-2 flex items-start gap-2 text-xs text-red-600 dark:text-red-400">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}
      </Transicion>
      <Transicion mostrar={subido}>
        {subido && <p role="status" className="mt-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300" data-testid="pedido-comprobante-subido">Comprobante subido. El equipo lo va a revisar.</p>}
      </Transicion>
    </div>
  );
}
