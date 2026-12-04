import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { AlertCircle, CheckCircle2, Gift, Loader2, LogIn, UserPlus } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import Transicion from '../components/ui/Transicion';
import { POLITICAS } from '../../shared/constants/policies';
import { TEXTO_DEL_REGALO, formatearCodigoDeRegalo, normalizarCodigoDeRegalo } from '../../shared/encuesta/preguntas';

/**
 * Canje del regalo de la encuesta (pedido del dueño, 2026-12-05): UNA publicación libre de comisión, de uso único. Se llega por el enlace del correo (`/regalo/ENC-XXXX-XXXX`) o escribiendo
 * el código en `/regalo`. Ver el estado del código no pide cuenta; canjearlo sí (con el correo confirmado: el servidor lo exige y dice cómo seguir).
 * Si el código no se puede usar (ya usado, vencido, mal escrito) se dice por qué y no se ofrece el botón.
 */
type Estado = 'sin_codigo' | 'cargando' | 'disponible' | 'usado' | 'vencido' | 'no_existe' | 'error';

const MENSAJE_DEL_ESTADO: Partial<Record<Estado, { titulo: string; texto: string }>> = {
  usado: { titulo: 'Este regalo ya se usó', texto: 'Es de un solo uso: ya fue canjeado y no se puede volver a usar.' },
  vencido: { titulo: 'Este regalo venció', texto: `Los regalos valen ${POLITICAS.REGALO_DE_ENCUESTA_VENCE_DIAS} días desde que se mandan. Este ya pasó su fecha.` },
  no_existe: { titulo: 'No encontramos ese código', texto: 'Revisalo en el correo del regalo: empieza con ENC y tiene dos grupos de cuatro letras o números (ENC-XXXX-XXXX).' },
};

const boton = 'inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60';
const botonPrimario = `${boton} bg-sky-600 text-white hover:bg-sky-700`;
const botonSecundario = `${boton} border border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700`;

export default function Regalo() {
  const { codigo: delEnlace = '' } = useParams();
  const navigate = useNavigate();
  const { user, isAuthenticated, isLoading, refreshUser } = useAuth() as any;

  const cuerpo = normalizarCodigoDeRegalo(delEnlace);
  const codigoLindo = cuerpo ? formatearCodigoDeRegalo(cuerpo) : '';

  const [escrito, setEscrito] = useState(delEnlace);
  const [aviso, setAviso] = useState<string | null>(null);
  const [estado, setEstado] = useState<Estado>(delEnlace ? 'cargando' : 'sin_codigo');
  const [canjeando, setCanjeando] = useState(false);
  const [canje, setCanje] = useState<{ ok: boolean; texto: string } | null>(null);
  const [intento, setIntento] = useState(0);

  // Mirar en qué estado está el código del enlace (sin cuenta).
  useEffect(() => {
    setCanje(null);
    if (!delEnlace) {
      setEstado('sin_codigo');
      return;
    }
    if (!cuerpo) {
      setEstado('no_existe');
      return;
    }
    let vivo = true;
    setEstado('cargando');
    fetch(`/api/encuesta/regalo/${encodeURIComponent(cuerpo)}`)
      .then(async (r) => ({ ok: r.ok, d: await r.json().catch(() => ({})) }))
      .then(({ ok, d }) => {
        if (!vivo) return;
        const e = d?.estado;
        setEstado(ok && (e === 'disponible' || e === 'usado' || e === 'vencido' || e === 'no_existe') ? e : 'error');
      })
      .catch(() => vivo && setEstado('error'));
    return () => {
      vivo = false;
    };
  }, [delEnlace, cuerpo, intento]);

  const revisar = () => {
    const c = normalizarCodigoDeRegalo(escrito);
    if (!c) {
      setAviso('El código no tiene el formato correcto. Es el del correo del regalo: ENC-XXXX-XXXX.');
      return;
    }
    setAviso(null);
    navigate(`/regalo/${formatearCodigoDeRegalo(c)}`);
  };

  const canjear = useCallback(async () => {
    if (!cuerpo || canjeando) return;
    setCanjeando(true);
    setCanje(null);
    try {
      const r = await fetch('/api/encuesta/regalo/canjear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo: cuerpo }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d?.success) {
        setCanje({ ok: true, texto: d.message || '¡Listo! Sumamos una publicación libre de comisión a tu cuenta.' });
        setEstado('usado');
        await refreshUser?.();
      } else if (r.status === 401) {
        setCanje({ ok: false, texto: 'Tu sesión venció. Ingresá de nuevo y volvé a tocar «Canjear».' });
      } else {
        setCanje({ ok: false, texto: d?.message || 'No pudimos canjear el regalo. Probá de nuevo en un rato.' });
        // Si el servidor dice que ya no se puede usar, la pantalla se pone al día en vez de seguir ofreciendo el botón.
        if (d?.code === 'REGALO_YA_USADO') setEstado('usado');
        else if (d?.code === 'REGALO_VENCIDO') setEstado('vencido');
        else if (d?.code === 'REGALO_INEXISTENTE') setEstado('no_existe');
      }
    } catch (e) {
      setCanje({ ok: false, texto: e instanceof Error && e.message ? e.message : 'No pudimos conectarnos. Revisá tu conexión y probá de nuevo.' });
    } finally {
      setCanjeando(false);
    }
  }, [cuerpo, canjeando, refreshUser]);

  const volverAca = encodeURIComponent(codigoLindo ? `/regalo/${codigoLindo}` : '/regalo');
  const tieneNumero = typeof user?.freeContractsRemaining === 'number';
  const mensaje = MENSAJE_DEL_ESTADO[estado];
  const canjeado = canje?.ok === true;

  return (
    <>
      <Helmet>
        <title>Canjear tu regalo · DOAPP</title>
        <meta name="robots" content="noindex" />
      </Helmet>
      <div className="fixed inset-0 -z-10 bg-slate-50 dark:bg-slate-900" aria-hidden="true" />
      <main className="mx-auto w-full max-w-md px-4 py-8 sm:py-12">
        <p className="mb-6 text-center">
          <Link to="/" className="text-3xl font-bold text-sky-600 hover:text-sky-700 dark:text-sky-400">
            DOAPP
          </Link>
        </p>

        <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-lg dark:border-slate-700 dark:bg-slate-800 sm:p-8" aria-labelledby="regalo-titulo">
          <Gift className="mx-auto h-10 w-10 text-emerald-500" aria-hidden="true" />
          <h1 id="regalo-titulo" className="text-2xl font-bold text-slate-900 dark:text-white">
            {canjeado ? '¡Regalo canjeado!' : 'Tu regalo de DOAPP'}
          </h1>

          {/* Sin código: se escribe acá. */}
          {estado === 'sin_codigo' && (
            <div className="space-y-3 text-left">
              <p className="text-center text-sm text-slate-600 dark:text-slate-300">
                Por completar la encuesta te regalamos <strong>{TEXTO_DEL_REGALO}</strong>. Escribí el código que te llegó por correo.
              </p>
              <label htmlFor="codigo-del-regalo" className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                Código del regalo
              </label>
              <input
                id="codigo-del-regalo"
                type="text"
                value={escrito}
                onChange={(e) => {
                  setEscrito(e.target.value.toUpperCase());
                  setAviso(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    revisar();
                  }
                }}
                placeholder="ENC-XXXX-XXXX"
                maxLength={20}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={!!aviso || undefined}
                aria-describedby={aviso ? 'aviso-del-codigo' : undefined}
                className="block h-11 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-base uppercase tracking-wider text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white"
              />
              <Transicion mostrar={!!aviso}>
                <p id="aviso-del-codigo" role="alert" className="flex items-start gap-1.5 text-sm text-red-600 dark:text-red-400">
                  <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
                  {aviso}
                </p>
              </Transicion>
              <button type="button" onClick={revisar} disabled={!escrito.trim()} className={botonPrimario}>
                Revisar mi código
              </button>
            </div>
          )}

          {estado === 'cargando' && <Loader2 className="mx-auto h-8 w-8 animate-spin text-sky-600" aria-label="Revisando el código" />}

          {estado === 'error' && (
            <div className="space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-300">No pudimos revisar el código. Probá de nuevo en un rato.</p>
              <button type="button" onClick={() => setIntento((n) => n + 1)} className={botonSecundario}>
                Reintentar
              </button>
            </div>
          )}

          {/* Un código que no se puede usar: se dice por qué y no se ofrece el botón. */}
          {mensaje && !canjeado && (
            <div className="space-y-3">
              <AlertCircle className="mx-auto h-8 w-8 text-amber-500" aria-hidden="true" />
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">{mensaje.titulo}</h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">{mensaje.texto}</p>
              <Link to="/regalo" className={botonSecundario}>
                Probar con otro código
              </Link>
            </div>
          )}

          {/* Disponible: canjear con cuenta, o entrar/crear una. */}
          {estado === 'disponible' && !canjeado && (
            <div className="space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                El código <strong className="font-mono">{codigoLindo}</strong> está disponible: es <strong>{TEXTO_DEL_REGALO}</strong>, de un solo uso.
              </p>
              {isLoading ? (
                <Loader2 className="mx-auto h-6 w-6 animate-spin text-sky-600" aria-label="Cargando tu sesión" />
              ) : isAuthenticated ? (
                <>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Se suma a tu cuenta: <strong className="break-all">{user?.email || user?.name}</strong>. Hace falta tener el correo confirmado.
                  </p>
                  <button type="button" onClick={canjear} disabled={canjeando} className={botonPrimario}>
                    {canjeando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Gift className="h-4 w-4" aria-hidden="true" />}
                    Canjear mi regalo
                  </button>
                </>
              ) : (
                <>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Para canjearlo necesitás una cuenta de DOAPP con el correo confirmado. Es gratis.</p>
                  <Link to={`/login?redirect=${volverAca}`} className={botonPrimario}>
                    <LogIn className="h-4 w-4" aria-hidden="true" /> Ingresar y canjear
                  </Link>
                  <Link to={`/register?redirect=${volverAca}`} className={botonSecundario}>
                    <UserPlus className="h-4 w-4" aria-hidden="true" /> Crear mi cuenta
                  </Link>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Si te registrás ahora, confirmá tu correo y volvé a este enlace (o escribí el código en doapparg.com/regalo): el regalo te espera.</p>
                </>
              )}
            </div>
          )}

          <Transicion mostrar={!!canje && !canjeado}>
            <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-left text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
              {canje?.texto}
            </p>
          </Transicion>

          {canjeado && (
            <div className="space-y-4" role="status">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" aria-hidden="true" />
              <p className="text-sm text-slate-600 dark:text-slate-300">{canje?.texto}</p>
              {tieneNumero && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ahora tenés {user.freeContractsRemaining} {user.freeContractsRemaining === 1 ? 'publicación libre' : 'publicaciones libres'} de comisión en tu cuenta. Se usa sola en tu próximo trabajo con comisión.
                </p>
              )}
              <Link to="/contracts/create" className={botonPrimario}>
                Publicar un trabajo
              </Link>
              <Link to="/" className={botonSecundario}>
                Ir al inicio
              </Link>
            </div>
          )}
        </section>
      </main>
    </>
  );
}
