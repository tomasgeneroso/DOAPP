import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Briefcase, DollarSign, Loader2, Send, X } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { esACotizar, precioParaMostrar } from '../../../shared/jobs/modalidadDePrecio';

export interface TrabajoParaProponer {
  id: string;
  title: string;
  price: number;
  /** 'quote' = a cotizar: no tiene precio publicado y no se muestra como $0 (H-02 del informe del 12/12). */
  pricingMode?: string | null;
  /** Quién lo publicó: un trabajo propio no se ofrece (M06 del informe QA 006). */
  clientId?: string | null;
}

/** El id de quien publicó, venga como `clientId` o como `client` (objeto o id). */
const duenoDe = (j: any): string | null => {
  const c = j?.clientId ?? (typeof j?.client === 'object' ? j?.client?.id : j?.client);
  return c ? String(c) : null;
};

interface Props {
  /** El id del trabajo de esta conversación, si tiene uno: se pide, va primero y viene elegido. */
  trabajoId: string | null;
  /** Se mandó la propuesta. `conversationId` es la conversación donde quedó (puede ser otra: la del dueño de ese trabajo). */
  alEnviar: (conversationId: string | null) => void;
  alCerrar: () => void;
}

/**
 * «Proponer precio» dentro del chat: se elige el trabajo, se escribe el monto en pesos y se manda como contraoferta.
 * Es la contraoferta de siempre (`POST /api/proposals`): el servidor la pone en la conversación con quien publicó ese trabajo
 * y le avisa. Si falla, dice por qué (antes el panel se quedaba como estaba, sin una palabra).
 */
export default function ProponerPrecioEnElChat({ trabajoId, alEnviar, alCerrar }: Props) {
  const { t } = useTranslation();
  const { token, user } = useAuth();
  const [abiertos, setAbiertos] = useState<TrabajoParaProponer[]>([]);
  const [cargando, setCargando] = useState(true);
  const [trabajoDeLaConversacion, setTrabajoDeLaConversacion] = useState<TrabajoParaProponer | null>(null);
  const [elegido, setElegido] = useState<TrabajoParaProponer | null>(null);
  const [monto, setMonto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  // El trabajo de la conversación (si tiene) va primero y queda elegido, salvo que la persona ya haya tocado otro.
  useEffect(() => {
    if (!token || !trabajoId) {
      setTrabajoDeLaConversacion(null);
      return;
    }
    let vigente = true;
    fetch(`/api/jobs/${encodeURIComponent(trabajoId)}`, { headers: { Authorization: `Bearer ${token}` }, credentials: 'include' })
      .then((r) => r.json())
      .then((datos) => {
        if (!vigente || !datos.success || !datos.job) return;
        const trabajo: TrabajoParaProponer = { id: String(datos.job.id), title: datos.job.title, price: Number(datos.job.price), pricingMode: datos.job.pricingMode ?? null, clientId: duenoDe(datos.job) };
        setTrabajoDeLaConversacion(trabajo);
        if (!(user?.id && trabajo.clientId && String(trabajo.clientId) === String(user.id))) setElegido((actual) => actual ?? trabajo);
      })
      .catch(() => {
        /* sin respuesta: se puede elegir entre los trabajos abiertos de la lista */
      });
    return () => {
      vigente = false;
    };
  }, [token, trabajoId]);

  useEffect(() => {
    if (!token) return;
    let vigente = true;
    setCargando(true);
    fetch('/api/jobs?status=open&limit=50', { headers: { Authorization: `Bearer ${token}` }, credentials: 'include' })
      .then((r) => r.json())
      .then((datos) => {
        if (vigente && datos.success) setAbiertos((datos.jobs || []).map((j: any) => ({ id: String(j.id), title: j.title, price: Number(j.price), pricingMode: j.pricingMode ?? null, clientId: duenoDe(j) })));
      })
      .catch(() => {
        /* sin respuesta: queda solo el trabajo de la conversación, si lo hay */
      })
      .finally(() => {
        if (vigente) setCargando(false);
      });
    return () => {
      vigente = false;
    };
  }, [token]);

  // M06 (informe QA 006): no se ofrece un trabajo propio — el servidor lo rechaza («No puedes enviar una propuesta a tu propio trabajo»).
  const esMio = (j: TrabajoParaProponer) => !!user?.id && !!j.clientId && String(j.clientId) === String(user.id);
  const opciones: TrabajoParaProponer[] = [
    ...(trabajoDeLaConversacion && !esMio(trabajoDeLaConversacion) ? [trabajoDeLaConversacion] : []),
    ...abiertos.filter((j) => j.id !== trabajoDeLaConversacion?.id && !esMio(j)),
  ];

  const enviar = async () => {
    if (!monto || !elegido || !token || enviando) return;
    const importe = parseFloat(monto);
    if (!Number.isFinite(importe) || importe <= 0) {
      setError(t('chat.priceInvalid', 'Escribí un monto mayor a cero.'));
      return;
    }
    setEnviando(true);
    setError('');
    try {
      const respuesta = await fetch('/api/proposals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        credentials: 'include',
        body: JSON.stringify({
          job: elegido.id,
          // A cotizar no hay precio publicado contra el cual hacer una contraoferta: es una cotización.
          coverLetter: esACotizar(elegido)
            ? `Te cotizo $${importe.toLocaleString('es-AR')} ARS para este trabajo.`
            : `Te propongo un precio de $${importe.toLocaleString('es-AR')} ARS para este trabajo.`,
          proposedPrice: importe,
          estimatedDuration: 1,
          isCounterOffer: !esACotizar(elegido),
          ...(esACotizar(elegido) ? {} : { originalJobPrice: elegido.price }),
        }),
      });
      const datos = await respuesta.json().catch(() => ({}));
      if (!respuesta.ok || !datos.success) {
        setError(datos.message || t('chat.errorSendingProposal', 'No pudimos enviar tu propuesta. Probá de nuevo.'));
        return;
      }
      setMonto('');
      alEnviar(datos.conversationId ? String(datos.conversationId) : null);
    } catch (e: any) {
      setError(e?.message === 'Failed to fetch' ? 'No pudimos conectar con DOAPP. Revisá tu conexión y probá de nuevo.' : t('chat.errorSendingProposal', 'No pudimos enviar tu propuesta. Probá de nuevo.'));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="border-b border-amber-200 bg-amber-50 px-4 py-4 dark:border-amber-700 dark:bg-amber-900/20" data-testid="panel-proponer-precio">
      <div className="mx-auto max-w-4xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <DollarSign className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span className="text-sm font-semibold text-amber-800 dark:text-amber-200">Proponer precio</span>
          </div>
          <button type="button" onClick={alCerrar} aria-label="Cerrar" className="rounded-lg p-1 text-amber-500 transition-colors hover:bg-amber-100 hover:text-amber-700 dark:hover:bg-amber-800/40">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mb-3">
          <p className="mb-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">{t('chat.selectJob', 'Elegí el trabajo')}</p>
          {cargando && opciones.length === 0 ? (
            <div className="flex items-center gap-2 text-xs text-amber-600"><Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> Cargando trabajos...</div>
          ) : opciones.length === 0 ? (
            <p className="text-xs text-amber-600 dark:text-amber-400">{t('chat.noOpenJobs', 'No hay trabajos abiertos por ahora')}</p>
          ) : (
            <div className="flex max-h-28 flex-wrap gap-2 overflow-y-auto">
              {opciones.map((trabajo) => (
                <button
                  key={trabajo.id}
                  type="button"
                  onClick={() => setElegido(trabajo)}
                  className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all ${
                    elegido?.id === trabajo.id
                      ? 'border-amber-500 bg-amber-500 text-white'
                      : 'border-amber-300 bg-white text-amber-800 hover:border-amber-500 dark:border-amber-600 dark:bg-slate-700 dark:text-amber-200'
                  }`}
                >
                  <Briefcase className="h-3 w-3" aria-hidden="true" />
                  {trabajo.title}
                  <span className="opacity-70" data-testid="precio-de-la-opcion">{precioParaMostrar(trabajo)}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {elegido && (
          <div className="mb-3 flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-100/60 px-3 py-2.5 dark:border-amber-700 dark:bg-amber-900/30">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-amber-900 dark:text-amber-100">{elegido.title}</p>
              <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">{esACotizar(elegido) ? `${precioParaMostrar(elegido)}: escribí tu cotización` : `Precio publicado: ${precioParaMostrar(elegido)} ARS`}</p>
            </div>
            <Link to={`/jobs/${elegido.id}`} target="_blank" className="flex shrink-0 items-center gap-1 text-xs font-semibold text-amber-700 hover:underline dark:text-amber-400">
              <Briefcase className="h-3 w-3" aria-hidden="true" /> Ver
            </Link>
          </div>
        )}

        <div className="flex items-center gap-3">
          <div className="relative max-w-xs flex-1">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-500 dark:text-slate-400">$</span>
            <input
              type="number"
              min="0"
              step="1"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
              placeholder={elegido && !esACotizar(elegido) ? String(elegido.price) : 'Tu importe'}
              aria-label="Monto en pesos"
              className="w-full rounded-lg border border-amber-300 bg-white py-2.5 pl-8 pr-4 text-base font-semibold text-slate-900 focus:border-transparent focus:ring-2 focus:ring-amber-400 dark:border-amber-600 dark:bg-slate-700 dark:text-white"
              autoFocus
            />
          </div>
          <span className="text-sm font-medium text-amber-700 dark:text-amber-300">ARS</span>
          <button
            type="button"
            onClick={enviar}
            disabled={enviando || !monto || !elegido}
            className="flex items-center gap-2 rounded-lg bg-amber-500 px-5 py-2.5 font-semibold text-white transition-colors hover:bg-amber-600 active:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {enviando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
            Enviar
          </button>
        </div>
        {error && (
          <p role="alert" data-testid="error-de-la-propuesta" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-900/20 dark:text-red-200">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
