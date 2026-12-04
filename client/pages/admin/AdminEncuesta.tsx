import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Check, Copy, Download, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import Transicion from '../../components/ui/Transicion';
import { RUTA_DE_LA_ENCUESTA, textoDeLaInvitacion } from '../../../shared/encuesta/preguntas';
import { MINIMO_DE_RESPUESTAS, type ResultadosDeLaEncuesta, type ResumenDePregunta } from '../../../shared/encuesta/resumen';

/**
 * Resultados de la encuesta de mercado para el dueño y marketing (pedido del dueño, 2026-12-05). Solo totales: las respuestas se guardan sin correo, nombre, dirección de
 * internet ni hora (Política de privacidad 1.6) y lo escrito a mano sale solo si se pide. Con pocas respuestas lo dice (nunca un porcentaje que parezca firme) y una pregunta que
 * nadie contestó dice que no hay datos, en vez de un cero. Arriba, el enlace de la encuesta y el mensaje de invitación, listos para copiar.
 *
 * No escucha avisos en vivo A PROPÓSITO (tests/administracionEnVivo.test.ts): avisar «llegó una respuesta» en el mismo instante en que llega el correo del regalo permitiría
 * unir las dos cosas y la encuesta es anónima. Se actualiza sola cada minuto y con «Actualizar».
 */

const CAJA = 'rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800';
const APAGADO = 'text-slate-500 dark:text-slate-400';
const BOTON = 'inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50';
const SONDEO_MS = 60_000;

const numero = (v: number, decimales = 0) => v.toLocaleString('es-AR', { maximumFractionDigits: decimales, minimumFractionDigits: 0 });
const fecha = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Copia al portapapeles; si el navegador no deja (sin permiso, página sin https), selecciona el texto para copiarlo a mano. */
async function copiar(texto: string, campo: HTMLInputElement | HTMLTextAreaElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    campo?.select();
    return false;
  }
}

function BotonCopiar({ texto, campo, etiqueta }: { texto: string; campo: () => HTMLInputElement | HTMLTextAreaElement | null; etiqueta: string }) {
  const [estado, setEstado] = useState<'' | 'copiado' | 'manual'>('');
  useEffect(() => {
    if (!estado) return;
    const id = window.setTimeout(() => setEstado(''), 2500);
    return () => window.clearTimeout(id);
  }, [estado]);
  return (
    <button
      type="button"
      onClick={async () => setEstado((await copiar(texto, campo())) ? 'copiado' : 'manual')}
      className={BOTON}
      aria-label={etiqueta}
    >
      {estado === 'copiado' ? <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
      <span role="status">{estado === 'copiado' ? 'Copiado' : estado === 'manual' ? 'Seleccionado: copiá con Ctrl+C' : 'Copiar'}</span>
    </button>
  );
}

function EnlaceYInvitacion() {
  const enlace = `${window.location.origin}${RUTA_DE_LA_ENCUESTA}`;
  const invitacion = textoDeLaInvitacion(enlace);
  const campoEnlace = useCampo<HTMLInputElement>();
  const campoInvitacion = useCampo<HTMLTextAreaElement>();
  return (
    <section aria-labelledby="enc-enlace" className={`${CAJA} space-y-4 p-4`} data-testid="encuesta-enlace-e-invitacion">
      <div>
        <h2 id="enc-enlace" className="text-sm font-semibold text-slate-900 dark:text-white">Enlace de la encuesta</h2>
        <p className={`mt-1 text-xs ${APAGADO}`}>Es pública: se contesta sin cuenta. Este es el que se comparte en redes, WhatsApp o por correo.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            ref={campoEnlace.ref}
            readOnly
            value={enlace}
            aria-label="Enlace de la encuesta"
            onFocus={(e) => e.currentTarget.select()}
            className="min-w-0 flex-1 basis-64 rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
          />
          <BotonCopiar texto={enlace} campo={campoEnlace.leer} etiqueta="Copiar el enlace de la encuesta" />
          <a href={RUTA_DE_LA_ENCUESTA} target="_blank" rel="noopener noreferrer" className={BOTON}>
            <ExternalLink className="h-4 w-4" aria-hidden="true" /> Abrir
          </a>
        </div>
      </div>
      <div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Mensaje de invitación</h3>
        <p className={`mt-1 text-xs ${APAGADO}`}>Listo para pegar: ya lleva el enlace y avisa del regalo.</p>
        <textarea
          ref={campoInvitacion.ref}
          readOnly
          rows={7}
          value={invitacion}
          aria-label="Mensaje de invitación a la encuesta"
          onFocus={(e) => e.currentTarget.select()}
          className="mt-2 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
        />
        <div className="mt-2">
          <BotonCopiar texto={invitacion} campo={campoInvitacion.leer} etiqueta="Copiar el mensaje de invitación" />
        </div>
      </div>
    </section>
  );
}

/** Un campo que se puede seleccionar desde el botón de copiar (sin pasar por el DOM a mano). */
function useCampo<T extends HTMLInputElement | HTMLTextAreaElement>() {
  const [elemento, setElemento] = useState<T | null>(null);
  return { ref: setElemento, leer: () => elemento };
}

function Pregunta({ p }: { p: ResumenDePregunta }) {
  return (
    <article className={`${CAJA} p-4`} data-pregunta={p.id}>
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{p.titulo}</h3>
      <p className={`mt-0.5 text-xs ${APAGADO}`}>Contestaron {numero(p.contestaron)}</p>
      {p.contestaron === 0 ? (
        <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">Sin datos: nadie la contestó.</p>
      ) : p.opciones ? (
        <ul className="mt-3 space-y-2.5">
          {p.opciones.map((o) => (
            <li key={o.opcion} title={`${o.opcion}: ${o.cantidad}`}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-slate-700 dark:text-slate-200">{o.opcion}</span>
                <span className={`shrink-0 text-xs ${APAGADO}`}>{numero(o.cantidad)} · {numero(o.porcentaje, 1)} %</span>
              </div>
              <div className="mt-1 h-2 rounded-r bg-slate-100 dark:bg-slate-700">
                <div className="h-2 rounded-r bg-sky-600 dark:bg-sky-500 transition-[width] duration-500" style={{ width: `${Math.max(0, Math.min(100, o.porcentaje))}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ) : p.textos ? (
        <details className="mt-2 text-sm" open>
          <summary className="cursor-pointer text-sky-700 dark:text-sky-400">Lo que escribieron ({numero(p.textos.length)})</summary>
          <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto pr-1 text-slate-700 dark:text-slate-200">
            {p.textos.map((t, i) => <li key={i} className="rounded bg-slate-50 dark:bg-slate-900 px-2 py-1 break-words">{t}</li>)}
          </ul>
        </details>
      ) : (
        <p className={`mt-2 text-sm ${APAGADO}`}>Es de texto libre: tocá «Mostrar lo escrito» arriba para leerlo.</p>
      )}
    </article>
  );
}

function RespuestasPorDia({ dias }: { dias: ResultadosDeLaEncuesta['porDia'] }) {
  // Vienen del más nuevo al más viejo: el gráfico va de izquierda (viejo) a derecha (nuevo).
  const orden = [...dias].reverse();
  const tope = Math.max(1, ...orden.map((d) => d.cantidad));
  return (
    <div className={`${CAJA} p-4`}>
      <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">Respuestas por día (últimos 30 días con respuestas)</h3>
      <div className="overflow-x-auto">
        <div className="flex h-24 min-w-full items-end gap-0.5 border-b border-slate-200 dark:border-slate-700">
          {orden.map((d) => (
            <div key={d.dia} className="flex h-full min-w-[6px] max-w-8 flex-1 items-end" title={`${fecha(d.dia)}: ${d.cantidad}`}>
              <span className="block w-full rounded-t bg-sky-600 dark:bg-sky-500" style={{ height: `${(d.cantidad / tope) * 100}%` }} />
            </div>
          ))}
        </div>
      </div>
      <div className={`mt-1 flex justify-between text-xs ${APAGADO}`}><span>{fecha(orden[0].dia)}</span><span>máximo {numero(tope)} en un día</span><span>{fecha(orden[orden.length - 1].dia)}</span></div>
    </div>
  );
}

function Numero({ titulo, valor, nota, testid }: { titulo: string; valor: number; nota?: string; testid: string }) {
  return (
    <div className={`${CAJA} p-4`} data-testid={testid}>
      <h3 className={`text-sm font-medium ${APAGADO}`}>{titulo}</h3>
      <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">{numero(valor)}</p>
      {nota && <p className={`mt-0.5 text-xs ${APAGADO}`}>{nota}</p>}
    </div>
  );
}

export default function AdminEncuesta() {
  const [datos, setDatos] = useState<ResultadosDeLaEncuesta | null>(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(true);
  const [version, setVersion] = useState('');
  const [conTextos, setConTextos] = useState(false);
  const [bajando, setBajando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const consulta = new URLSearchParams();
      if (version) consulta.set('version', version);
      if (conTextos) consulta.set('textos', '1');
      const r = await fetch(`/api/admin/encuesta?${consulta}`, { credentials: 'include' });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.success || !j.data?.resumen) throw new Error(j?.message || 'No pudimos cargar los resultados de la encuesta.');
      setDatos(j.data);
      setError('');
    } catch (e: any) {
      setError(e?.message || 'No pudimos cargar los resultados de la encuesta.');
    } finally {
      setCargando(false);
    }
  }, [version, conTextos]);

  useEffect(() => { void cargar(); }, [cargar]);
  useEffect(() => {
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') void cargar(); }, SONDEO_MS);
    return () => window.clearInterval(id);
  }, [cargar]);

  const descargar = async () => {
    setBajando(true);
    try {
      const r = await fetch(`/api/admin/encuesta/csv?version=${encodeURIComponent(datos?.version ?? '')}`, { credentials: 'include' });
      if (!r.ok) throw new Error('No pudimos armar la planilla. Probá de nuevo.');
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `encuesta-${datos?.version ?? 'actual'}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setError('');
    } catch (e: any) {
      setError(e?.message || 'No pudimos armar la planilla. Probá de nuevo.');
    } finally {
      setBajando(false);
    }
  };

  if (cargando && !datos) return <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-sky-500" /></div>;

  const secciones = datos ? [...new Set(datos.resumen.preguntas.map((p) => p.seccion))] : [];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Encuesta de mercado</h1>
          <p className={`mt-1 text-sm ${APAGADO}`}>Solo totales: las respuestas se guardan sin correo, nombre, dirección de internet ni hora. Se actualiza sola cada minuto.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {datos && datos.versiones.length > 1 && (
            <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
              Versión
              <select
                value={datos.version}
                onChange={(e) => { setCargando(true); setVersion(e.target.value); }}
                className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-2 text-sm text-slate-900 dark:text-white"
              >
                {datos.versiones.map((v) => <option key={v} value={v}>{v}{v === datos.versionVigente ? ' (vigente)' : ''}</option>)}
              </select>
            </label>
          )}
          <button type="button" onClick={() => { void cargar(); }} className={BOTON}><RefreshCw className="h-4 w-4" aria-hidden="true" /> Actualizar</button>
          <button type="button" onClick={() => void descargar()} disabled={bajando || !datos || datos.resumen.total === 0} className={BOTON}>
            {bajando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />} Planilla (CSV)
          </button>
        </div>
      </header>

      <Transicion mostrar={!!error}>
        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-3 text-sm text-red-800 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {error}
          </p>
        )}
      </Transicion>

      <EnlaceYInvitacion />

      {datos && (
        <>
          <Transicion mostrar={!!datos.resumen.aviso}>
            {datos.resumen.aviso && (
              <p role="status" data-testid="encuesta-aviso" className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3 text-sm text-amber-900 dark:text-amber-200">
                {datos.resumen.aviso}
              </p>
            )}
          </Transicion>

          <section aria-labelledby="enc-numeros">
            <h2 id="enc-numeros" className="mb-3 text-lg font-semibold text-slate-900 dark:text-white">En números</h2>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
              <Numero testid="encuesta-total" titulo="Respuestas" valor={datos.resumen.total} nota={datos.resumen.total < MINIMO_DE_RESPUESTAS ? `Se pueden leer conclusiones desde ${MINIMO_DE_RESPUESTAS}` : undefined} />
              <Numero testid="regalos-pedidos" titulo="Regalos pedidos" valor={datos.regalos.pedidos} nota="Dejaron su correo" />
              <Numero testid="regalos-enviados" titulo="Enviados" valor={datos.regalos.enviados} />
              <Numero testid="regalos-canjeados" titulo="Canjeados" valor={datos.regalos.canjeados} />
              <Numero testid="regalos-sin-enviar" titulo="Sin enviar" valor={datos.regalos.sinEnviar} nota="Se reintentan solos" />
              <Numero testid="regalos-vencidos" titulo="Vencidos" valor={datos.regalos.vencidos} nota="Sin canjear a tiempo" />
            </div>
            <p className={`mt-2 text-xs ${APAGADO}`}>Los regalos son los de todas las versiones: se cuentan aparte de las respuestas porque el correo y lo contestado no se pueden unir.</p>
          </section>

          {datos.porDia.length > 0 && <RespuestasPorDia dias={datos.porDia} />}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Respuestas por pregunta</h2>
            <button type="button" onClick={() => setConTextos((v) => !v)} aria-pressed={conTextos} className={BOTON}>
              {conTextos ? 'Ocultar lo escrito' : 'Mostrar lo escrito'}
            </button>
          </div>
          <p className={`-mt-3 text-xs ${APAGADO}`}>Lo escrito a mano (localidad, precio máximo, comentarios) puede traer datos que la persona decidió contar: se muestra solo si lo pedís.</p>

          {datos.resumen.total === 0 ? (
            <p className={`${CAJA} p-4 text-sm text-slate-700 dark:text-slate-300`}>Todavía no hay respuestas: cuando lleguen, cada pregunta muestra sus totales acá.</p>
          ) : (
            secciones.map((s, i) => (
              <section key={s} aria-labelledby={`enc-s-${i}`}>
                <h3 id={`enc-s-${i}`} className="mb-3 text-base font-semibold text-slate-900 dark:text-white">{s}</h3>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {datos.resumen.preguntas.filter((p) => p.seccion === s).map((p) => <Pregunta key={p.id} p={p} />)}
                </div>
              </section>
            ))
          )}
        </>
      )}
    </div>
  );
}
