import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Gift, Loader2, Lock, Mail, Send } from 'lucide-react';
import Transicion from '../components/ui/Transicion';
import { usePlatformPhase } from '@/hooks/usePlatformPhase';
import { POLITICAS } from '../../shared/constants/policies';
import {
  ROL_AMBOS,
  ROL_CONTRATA,
  ROL_NINGUNO,
  ROL_OFRECE,
  TEXTO_DEL_REGALO,
  normalizarCorreoDeLaEncuesta,
  seccionesActivas,
  validarSeccion,
  type Pregunta,
} from '../../shared/encuesta/preguntas';

/**
 * Encuesta de mercado de DOAPP (pedido del dueño, 2026-12-05). Pública (sin cuenta), anónima y con un regalo al terminar: si la persona deja su correo en el último paso, le llega un
 * código por correo para canjear UNA publicación libre de comisión (`/regalo`). La definición de las preguntas y sus reglas son las de `shared/encuesta/preguntas.ts`, las mismas
 * que aplica el servidor: acá solo se avisa antes de mandar. No es un `<form>`: nada se envía con Enter, solo con el botón.
 *
 * Qué se guarda y qué no: las respuestas SIN correo, nombre, IP ni hora (solo el día); el correo, aparte y solo para mandar el regalo (Política de privacidad, 1.6).
 */
type Dato = Record<string, string | string[]>;
type ErrorDeLaPantalla = { texto: string; preguntaId?: string };
type Regalo = 'enviado' | 'pendiente' | 'sin_correo';

const sinMovimiento = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const irArriba = () => window.scrollTo({ top: 0, behavior: sinMovimiento() ? 'auto' : 'smooth' });
const enfocarPregunta = (id: string) => {
  const el = document.getElementById(`p-${id}`);
  el?.scrollIntoView({ block: 'center', behavior: sinMovimiento() ? 'auto' : 'smooth' });
  window.setTimeout(() => el?.focus({ preventScroll: true }), 0);
};

/** Cuántas preguntas tiene la encuesta según lo que hace la persona (sale de la definición: no se escribe a mano). */
const cuantasPreguntas = (rol: string): number => seccionesActivas(rol).reduce((n, s) => n + s.preguntas.length, 0);
const CANTIDADES = [ROL_OFRECE, ROL_CONTRATA, ROL_AMBOS, ROL_NINGUNO].map(cuantasPreguntas);
const MINIMO_DE_PREGUNTAS = Math.min(...CANTIDADES);
const MAXIMO_DE_PREGUNTAS = Math.max(...CANTIDADES);

const campo =
  'block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white';
const botonPrimario = 'inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-5 py-3 text-sm font-semibold text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60';
const botonSecundario =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700';

function PreguntaCampo({ p, valor, error, alElegir, alAlternar }: { p: Pregunta; valor: string | string[] | undefined; error: string | null; alElegir: (v: string) => void; alAlternar: (opcion: string) => void }) {
  const ayudaId = p.ayuda ? `ayuda-${p.id}` : undefined;
  const errorId = `error-${p.id}`;
  const describedBy = [ayudaId, error ? errorId : null].filter(Boolean).join(' ') || undefined;
  const titulo = (
    <>
      {p.titulo}
      {!p.obligatoria && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 align-middle text-[11px] font-medium text-slate-500 dark:bg-slate-700 dark:text-slate-300">Opcional</span>}
    </>
  );
  const ayuda = p.ayuda && (
    <p id={ayudaId} className="mt-1 text-xs text-slate-500 dark:text-slate-400">
      {p.ayuda}
    </p>
  );
  const aviso = (
    <Transicion mostrar={!!error}>
      <p id={errorId} role="alert" className="mt-2 flex items-start gap-1.5 text-sm text-red-600 dark:text-red-400">
        <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
        {error}
      </p>
    </Transicion>
  );
  const tituloClase = `text-sm font-semibold ${error ? 'text-red-700 dark:text-red-300' : 'text-slate-900 dark:text-white'}`;

  if (p.tipo === 'radio' || p.tipo === 'check') {
    const esCheck = p.tipo === 'check';
    const elegidas = esCheck ? (Array.isArray(valor) ? valor : []) : typeof valor === 'string' ? [valor] : [];
    const muchas = (p.opciones?.length ?? 0) >= 8;
    return (
      <fieldset id={`p-${p.id}`} tabIndex={-1} aria-describedby={describedBy} aria-invalid={!!error || undefined} className="min-w-0 rounded-xl focus:outline-none">
        <legend className={tituloClase}>{titulo}</legend>
        {esCheck && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Podés marcar más de una.</p>}
        {ayuda}
        <div className={`mt-3 grid gap-2 ${muchas ? 'sm:grid-cols-2' : ''}`}>
          {p.opciones?.map((o) => {
            const marcada = elegidas.includes(o);
            return (
              <label
                key={o}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-sm transition-colors focus-within:ring-2 focus-within:ring-sky-500 ${
                  marcada ? 'border-sky-500 bg-sky-50 text-slate-900 dark:border-sky-400 dark:bg-sky-900/20 dark:text-white' : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-700/40'
                }`}
              >
                <input
                  type={esCheck ? 'checkbox' : 'radio'}
                  name={p.id}
                  checked={marcada}
                  onChange={() => (esCheck ? alAlternar(o) : alElegir(o))}
                  className="mt-0.5 h-4 w-4 flex-shrink-0 accent-sky-600"
                />
                <span>{o}</span>
              </label>
            );
          })}
        </div>
        {aviso}
      </fieldset>
    );
  }

  const entrada =
    p.tipo === 'select' ? (
      <select id={`p-${p.id}`} value={typeof valor === 'string' ? valor : ''} onChange={(e) => alElegir(e.target.value)} aria-describedby={describedBy} aria-invalid={!!error || undefined} className={`${campo} mt-2`}>
        <option value="">Elegí una opción</option>
        {p.opciones?.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    ) : p.tipo === 'textarea' ? (
      <>
        <textarea
          id={`p-${p.id}`}
          value={typeof valor === 'string' ? valor : ''}
          onChange={(e) => alElegir(e.target.value)}
          maxLength={p.maximo}
          rows={4}
          aria-describedby={describedBy}
          aria-invalid={!!error || undefined}
          className={`${campo} mt-2 resize-y`}
        />
        <p className="mt-1 text-right text-xs text-slate-400">
          {(typeof valor === 'string' ? valor : '').length} / {p.maximo}
        </p>
      </>
    ) : (
      <input id={`p-${p.id}`} type="text" value={typeof valor === 'string' ? valor : ''} onChange={(e) => alElegir(e.target.value)} maxLength={p.maximo} aria-describedby={describedBy} aria-invalid={!!error || undefined} autoComplete="off" className={`${campo} mt-2`} />
    );
  return (
    <div className="min-w-0">
      <label htmlFor={`p-${p.id}`} className={tituloClase}>
        {titulo}
      </label>
      {ayuda}
      {entrada}
      {aviso}
    </div>
  );
}

export default function Encuesta() {
  const { phase } = usePlatformPhase();
  const [fase, setFase] = useState<'intro' | 'preguntas' | 'gracias'>('intro');
  const [acepto, setAcepto] = useState(false);
  const [dato, setDato] = useState<Dato>({});
  const [paso, setPaso] = useState(0);
  const [correo, setCorreo] = useState('');
  const [sitioWeb, setSitioWeb] = useState(''); // campo escondido: una persona no lo ve; un programa sí
  const [error, setError] = useState<ErrorDeLaPantalla | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<{ regalo: Regalo; correo: string } | null>(null);
  const abiertaEn = useRef(Date.now());
  const enviandoRef = useRef(false);
  const tituloRef = useRef<HTMLHeadingElement>(null);

  const secciones = useMemo(() => seccionesActivas(dato.rol), [dato.rol]);
  const total = secciones.length + 1; // las secciones y el paso del regalo
  const pasoActual = Math.min(paso, secciones.length);
  const esElDelRegalo = pasoActual >= secciones.length;
  const seccion = esElDelRegalo ? null : secciones[pasoActual];

  // Al cambiar de paso (o al terminar) el foco va al título: quien usa lector de pantalla no se queda en un botón que ya no está.
  useEffect(() => {
    if (fase !== 'intro') tituloRef.current?.focus({ preventScroll: true });
  }, [fase, pasoActual]);

  const poner = (p: Pregunta, valor: string | string[]) => {
    setDato((d) => ({ ...d, [p.id]: valor }));
    setError((e) => (e?.preguntaId === p.id ? null : e));
  };
  const alternar = (p: Pregunta, opcion: string) => {
    const actual = Array.isArray(dato[p.id]) ? (dato[p.id] as string[]) : [];
    let siguiente: string[];
    if (actual.includes(opcion)) siguiente = actual.filter((x) => x !== opcion);
    else if (p.excluyentes?.includes(opcion)) siguiente = [opcion]; // «Ninguno» deja sin marcar lo demás
    else siguiente = [...actual.filter((x) => !p.excluyentes?.includes(x)), opcion];
    poner(p, siguiente);
  };

  const empezar = () => {
    setFase('preguntas');
    setPaso(0);
    irArriba();
  };
  const volver = () => {
    setError(null);
    setPaso(Math.max(0, pasoActual - 1));
    irArriba();
  };
  const seguir = () => {
    if (!seccion) return;
    const r = validarSeccion(seccion, dato);
    if (r.ok === false) {
      setError({ texto: r.motivo, preguntaId: r.preguntaId });
      enfocarPregunta(r.preguntaId);
      return;
    }
    setError(null);
    setPaso(pasoActual + 1);
    irArriba();
  };

  const enviar = async () => {
    if (enviandoRef.current) return;
    // Se revisa todo otra vez: si algo quedó mal (por ejemplo se cambió el rol al volver), se lleva a ese paso.
    for (let i = 0; i < secciones.length; i++) {
      const r = validarSeccion(secciones[i], dato);
      if (r.ok === false) {
        setPaso(i);
        setError({ texto: r.motivo, preguntaId: r.preguntaId });
        window.setTimeout(() => enfocarPregunta(r.preguntaId), 50);
        return;
      }
    }
    const escrito = correo.trim();
    if (escrito !== '' && !normalizarCorreoDeLaEncuesta(escrito)) {
      setError({ texto: 'Revisá el correo: no parece una dirección válida. Si preferís no recibir el regalo, dejalo vacío.', preguntaId: 'correo' });
      document.getElementById('correo-del-regalo')?.focus();
      return;
    }
    // Solo las respuestas de lo que le tocó (el servidor también descarta el resto).
    const respuestas: Dato = {};
    for (const p of secciones.flatMap((s) => s.preguntas)) if (dato[p.id] !== undefined) respuestas[p.id] = dato[p.id];

    enviandoRef.current = true;
    setEnviando(true);
    setError(null);
    try {
      const r = await fetch('/api/encuesta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acepto: true, empezoEn: abiertaEn.current, respuestas, correo: escrito, sitioWeb }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d?.success) {
        setResultado({ regalo: d.regalo === 'enviado' || d.regalo === 'pendiente' ? d.regalo : 'sin_correo', correo: escrito });
        setDato({});
        setCorreo('');
        setFase('gracias');
        irArriba();
      } else {
        setError({ texto: d?.message || 'No pudimos enviar tus respuestas. Probá de nuevo en un rato: siguen acá.' });
      }
    } catch (e) {
      setError({ texto: e instanceof Error && e.message ? `${e.message} Tus respuestas siguen acá: probá de nuevo.` : 'No pudimos conectarnos. Revisá tu conexión y probá de nuevo: tus respuestas siguen acá.' });
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  };

  const enBeta = !!phase?.isBeta;
  const tituloDelPaso = esElDelRegalo ? 'Tu regalo' : seccion?.titulo;
  const errorGeneral = error && !error.preguntaId ? error.texto : null;

  return (
    <>
      <Helmet>
        <title>Encuesta de DOAPP · Contanos cómo trabajás</title>
        <meta name="robots" content="noindex" />
      </Helmet>
      <div className="fixed inset-0 -z-10 bg-slate-50 dark:bg-slate-900" aria-hidden="true" />
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:py-12">
        <p className="mb-6 text-center">
          <Link to="/" className="text-3xl font-bold text-sky-600 hover:text-sky-700 dark:text-sky-400">
            DOAPP
          </Link>
        </p>

        {fase === 'intro' && (
          <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-lg dark:border-slate-700 dark:bg-slate-800 sm:p-8" aria-labelledby="encuesta-titulo">
            <h1 id="encuesta-titulo" ref={tituloRef} tabIndex={-1} className="text-2xl font-bold text-slate-900 focus:outline-none dark:text-white">
              Contanos cómo trabajás y contratás servicios
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Estamos armando DOAPP con la gente que trabaja y contrata en Argentina. Son entre {MINIMO_DE_PREGUNTAS} y {MAXIMO_DE_PREGUNTAS} preguntas, según lo que hagas: la mayoría se contesta tocando una opción y lleva unos 3 minutos.
            </p>

            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-200">
              <Gift className="mt-0.5 h-5 w-5 flex-shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">Un regalo al terminar</p>
                <p>
                  Si completás la encuesta, al final te enviamos por correo <strong>{TEXTO_DEL_REGALO}</strong>: un código de un solo uso, que se canjea con el enlace del correo o escribiéndolo. Tenés {POLITICAS.REGALO_DE_ENCUESTA_VENCE_DIAS} días para canjearlo desde que lo recibís.
                </p>
                {enBeta && <p className="text-emerald-800/90 dark:text-emerald-300/90">Hoy DOAPP no cobra comisión (beta): el regalo queda guardado en tu cuenta y se usa en tu primer trabajo con comisión.</p>}
              </div>
            </div>

            <div className="flex items-start gap-3 text-sm text-slate-600 dark:text-slate-300">
              <Lock className="mt-0.5 h-5 w-5 flex-shrink-0 text-slate-400" aria-hidden="true" />
              <p>
                Es anónima: guardamos tus respuestas sin tu nombre, sin tu correo, sin tu dirección de internet y sin la hora. El correo es opcional y se usa solo para mandarte el regalo. Más en la{' '}
                <Link to="/legal/privacidad" className="font-medium text-sky-700 underline hover:text-sky-800 dark:text-sky-300">
                  Política de privacidad
                </Link>
                .
              </p>
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm text-slate-800 focus-within:ring-2 focus-within:ring-sky-500 dark:border-slate-700 dark:text-slate-100">
              <input type="checkbox" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} className="mt-0.5 h-4 w-4 flex-shrink-0 accent-sky-600" />
              <span>Participo de forma voluntaria y soy mayor de 18 años.</span>
            </label>

            <button type="button" onClick={empezar} disabled={!acepto} className={`${botonPrimario} w-full`}>
              Empezar la encuesta <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
            {!acepto && <p className="-mt-2 text-center text-xs text-slate-500 dark:text-slate-400">Marcá la casilla para poder empezar.</p>}
          </section>
        )}

        {fase === 'preguntas' && (
          <section className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-lg dark:border-slate-700 dark:bg-slate-800 sm:p-8" aria-labelledby="encuesta-paso">
            <div>
              <div className="mb-2 flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>
                  Paso {pasoActual + 1} de {total}
                </span>
                {esElDelRegalo && (
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                    <Gift className="h-3.5 w-3.5" aria-hidden="true" /> Último paso
                  </span>
                )}
              </div>
              <div role="progressbar" aria-label="Avance de la encuesta" aria-valuemin={1} aria-valuemax={total} aria-valuenow={pasoActual + 1} className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                <div className="h-full rounded-full bg-sky-600 transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${((pasoActual + 1) / total) * 100}%` }} />
              </div>
            </div>

            <h1 id="encuesta-paso" ref={tituloRef} tabIndex={-1} className="text-xl font-bold text-slate-900 focus:outline-none dark:text-white">
              {tituloDelPaso}
            </h1>

            {seccion && (
              <div className="space-y-6">
                {seccion.preguntas.map((p) => (
                  <PreguntaCampo key={p.id} p={p} valor={dato[p.id]} error={error?.preguntaId === p.id ? error.texto : null} alElegir={(v) => poner(p, v)} alAlternar={(o) => alternar(p, o)} />
                ))}
              </div>
            )}

            {esElDelRegalo && (
              <div className="space-y-4">
                <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-200">
                  <Gift className="mt-0.5 h-5 w-5 flex-shrink-0" aria-hidden="true" />
                  <p>
                    ¡Terminaste! Dejanos tu correo y te enviamos <strong>{TEXTO_DEL_REGALO}</strong> (un código de un solo uso, con su enlace).
                  </p>
                </div>
                <div>
                  <label htmlFor="correo-del-regalo" className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                    <Mail className="h-4 w-4" aria-hidden="true" /> Tu correo para recibir el regalo
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500 dark:bg-slate-700 dark:text-slate-300">Opcional</span>
                  </label>
                  <input
                    id="correo-del-regalo"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={correo}
                    onChange={(e) => {
                      setCorreo(e.target.value);
                      setError((x) => (x?.preguntaId === 'correo' ? null : x));
                    }}
                    maxLength={254}
                    placeholder="tucorreo@ejemplo.com"
                    aria-invalid={error?.preguntaId === 'correo' || undefined}
                    aria-describedby="ayuda-correo-del-regalo"
                    className={`${campo} mt-2`}
                  />
                  <p id="ayuda-correo-del-regalo" className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Lo usamos solo para mandarte el regalo: no te anotamos en ninguna lista ni lo unimos a tus respuestas. Sin correo no podemos enviarte el regalo.
                  </p>
                  <Transicion mostrar={error?.preguntaId === 'correo'}>
                    <p role="alert" className="mt-2 flex items-start gap-1.5 text-sm text-red-600 dark:text-red-400">
                      <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
                      {error?.preguntaId === 'correo' ? error.texto : ''}
                    </p>
                  </Transicion>
                </div>
                {/* Campo trampa: está fuera de la pantalla y fuera del orden de tabulación. Si viene lleno, quien mandó fue un programa. */}
                <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}>
                  <label>
                    No completar este campo
                    <input type="text" name="sitioWeb" tabIndex={-1} autoComplete="off" value={sitioWeb} onChange={(e) => setSitioWeb(e.target.value)} />
                  </label>
                </div>
              </div>
            )}

            <Transicion mostrar={!!errorGeneral}>
              <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-300">
                <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
                {errorGeneral}
              </p>
            </Transicion>

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
              <button type="button" onClick={volver} disabled={pasoActual === 0 || enviando} className={botonSecundario}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Atrás
              </button>
              {esElDelRegalo ? (
                <button type="button" onClick={enviar} disabled={enviando} className={botonPrimario}>
                  {enviando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
                  {correo.trim() ? 'Enviar y recibir mi regalo' : 'Enviar mis respuestas'}
                </button>
              ) : (
                <button type="button" onClick={seguir} className={botonPrimario}>
                  Siguiente <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </section>
        )}

        {fase === 'gracias' && resultado && (
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-lg dark:border-slate-700 dark:bg-slate-800 sm:p-8" aria-labelledby="encuesta-gracias">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" aria-hidden="true" />
            <h1 id="encuesta-gracias" ref={tituloRef} tabIndex={-1} className="text-2xl font-bold text-slate-900 focus:outline-none dark:text-white">
              ¡Gracias por tu tiempo!
            </h1>
            {resultado.regalo === 'enviado' && (
              <>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Te mandamos el regalo a <strong className="break-all">{resultado.correo}</strong>: {TEXTO_DEL_REGALO}. Si no lo ves en unos minutos, revisá la carpeta de spam o promociones.
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Si ya habías participado con ese correo, el regalo es el que te llegó la primera vez: hay uno por persona.</p>
              </>
            )}
            {resultado.regalo === 'pendiente' && (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Recibimos tus respuestas. El correo del regalo se está demorando: lo seguimos intentando durante unos días y te va a llegar a <strong className="break-all">{resultado.correo}</strong>.
              </p>
            )}
            {resultado.regalo === 'sin_correo' && <p className="text-sm text-slate-600 dark:text-slate-300">Recibimos tus respuestas. Como no dejaste un correo, no hay regalo para enviarte. Tus respuestas nos ayudan igual.</p>}
            <div className="flex flex-col justify-center gap-3 pt-2 sm:flex-row">
              <Link to="/" className={botonPrimario}>
                Conocer DOAPP
              </Link>
              {resultado.regalo !== 'sin_correo' && (
                <Link to="/regalo" className={botonSecundario}>
                  Ya tengo mi código
                </Link>
              )}
            </div>
          </section>
        )}
      </main>
    </>
  );
}
