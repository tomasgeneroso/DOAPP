import { useEffect, useState, useCallback } from 'react';
import { Megaphone, Star, MapPin, Loader2, Check, AlertCircle, TrendingUp } from 'lucide-react';
import AvatarConInicial from '../ui/AvatarConInicial';
import CalendarioDeDias from './CalendarioDeDias';
import { getImageUrl } from '../../utils/imageUrl';
import { rendimientoDe, type Lectura, type Rendimiento } from '../../../shared/promocion/rendimiento';

/**
 * Promocioná tu perfil.
 *
 * El trabajador elige los días sueltos que quiera, ve exactamente cómo va a quedar su
 * tarjeta en el muro, y paga. La vista previa no es decoración: sin ella hay
 * que imaginarse qué se compra, y lo que se compra es precisamente cómo se ve.
 */

interface Dia { start: string; end: string; label: string; weekday: string; ocupada: boolean; agotada?: boolean; precioEur?: number; precioArs?: number }
interface Factor { clave: string; etiqueta: string; valor: number; explicacion: string }
interface Desglose { neto: number; iva: number; procesamiento: number; ivaProcesamiento: number; total: number }
interface Options {
  precioDiaEur: number;
  precioBaseEur?: number;
  topeEur?: number;
  perfilesPorDia?: number;
  factores?: Factor[];
  pisoPorImpresionesEur?: number | null;
  precioDiaArs: number;
  eurArs: number;
  elegible: boolean;
  motivoNoElegible: string | null;
  dias: Dia[];
  preview: {
    name: string; avatar: string | null; rating: number;
    reviewsCount: number; skills: string[]; location: string | null;
  };
}
interface Promo {
  id: string; startDate: string; endDate: string; status: string;
  paymentStatus: string; totalPrice: number; impressions: number;
  clicks: number; ctr: number | null;
  /** Qué pasó después del clic (contadores del día, sin personas). */
  visits?: number; bounces?: number; visitSeconds?: number; contacts?: number;
}
/** El total de los días ya empezados, contra el promedio de las demás promociones, y qué dicen los números (lo calcula el servidor con shared/promocion/rendimiento.ts). */
interface Resumen { total: Rendimiento; referencia: Rendimiento | null; lectura: Lectura[]; diasContados: number }

const porcentaje = (n: number | null) => (n === null ? '—' : `${String(n).replace('.', ',')}%`);

/** Un número del resumen: si no se pudo calcular, se dice qué falta (nunca un cero inventado). */
function Dato({ titulo, valor, detalle, falta, testid }: { titulo: string; valor: string; detalle?: string; falta?: string; testid: string }) {
  return (
    <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-700/40" data-testid={testid} title={falta}>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{titulo}</p>
      <p className="text-lg font-semibold text-slate-900 dark:text-white">{valor}</p>
      {(detalle || falta) && <p className="text-[11px] text-slate-500 dark:text-slate-400">{valor === '—' ? falta : detalle}</p>}
    </div>
  );
}

const COLOR_DE_LA_LECTURA: Record<Lectura['tono'], string> = {
  bien: 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-100',
  atencion: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-100',
  neutro: 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300',
};

/** «Cómo te va»: los números de todos tus días de promoción ya empezados y qué dicen, con qué probar para mejorar. */
function ComoTeVa({ resumen }: { resumen: Resumen }) {
  const r = resumen.total;
  const ref = resumen.referencia;
  return (
    <div className="mb-3 space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700" data-testid="rendimiento-de-mis-promociones">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
        <TrendingUp className="h-4 w-4" aria-hidden="true" /> Cómo te va
        <span className="text-xs font-normal text-slate-500 dark:text-slate-400">· {resumen.diasContados} {resumen.diasContados === 1 ? 'día' : 'días'} ya empezados</span>
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Dato testid="dato-vistas" titulo="Veces que se mostró" valor={String(r.vistas)} detalle="en el inicio" />
        <Dato testid="dato-clics" titulo="Veces que la tocaron" valor={String(r.clics)} detalle={r.ctr !== null ? `${porcentaje(r.ctr)} de las vistas${ref?.ctr != null ? ` · promedio ${porcentaje(ref.ctr)}` : ''}` : undefined} />
        <Dato testid="dato-visitas" titulo="Entraron a tu perfil" valor={String(r.visitas)} detalle="visitas medidas" />
        <Dato testid="dato-tiempo" titulo="Tiempo que se quedan" valor={r.segundosPromedio === null ? '—' : `${r.segundosPromedio} s`} detalle="en promedio" falta={r.falta.segundosPromedio} />
        <Dato testid="dato-rebote" titulo="Se van enseguida" valor={porcentaje(r.tasaDeRebote)} detalle={`${r.rebotes} de ${r.visitas}, en menos de 10 s`} falta={r.falta.tasaDeRebote} />
        <Dato testid="dato-contactos" titulo="Te escribieron" valor={String(r.contactos)} detalle={r.tasaDeContacto !== null ? `${porcentaje(r.tasaDeContacto)} de las visitas` : undefined} />
        <Dato testid="dato-costo-por-clic" titulo="Costo por clic" valor={r.costoPorClic === null ? '—' : ars(r.costoPorClic)} detalle="con IVA" falta={r.falta.costoPorClic} />
        <Dato testid="dato-costo-por-mensaje" titulo="Costo por mensaje" valor={r.costoPorContacto === null ? '—' : ars(r.costoPorContacto)} detalle="con IVA" falta={r.falta.costoPorContacto} />
      </div>
      {resumen.lectura.length > 0 && (
        <ul className="space-y-1.5" data-testid="lectura-de-mis-promociones" aria-label="Qué dicen los números">
          {resumen.lectura.map((l, i) => (
            <li key={i} className={`rounded-lg border px-3 py-2 text-xs ${COLOR_DE_LA_LECTURA[l.tono]}`}>{l.texto}</li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        Todo se mide sin saber quién es cada persona. «Se van enseguida» cuenta a quien entra a tu perfil y sale en menos de 10 segundos sin escribirte. Tus propios clics y visitas también suman; mirar tu tarjeta en el inicio no suma vistas.
      </p>
    </div>
  );
}

const ars = (n: number) => 'ARS $' + Math.round(n).toLocaleString('es-AR');
const arsConCentavos = (n: number) => 'ARS $' + n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** La tarjeta tal cual se ve en el muro, para que no haya sorpresas. */
export function PromotedCard({ p }: { p: Options['preview'] }) {
  return (
    <div className="relative rounded-xl border-2 border-amber-300 dark:border-amber-600 bg-gradient-to-br from-amber-50 to-white dark:from-amber-900/20 dark:to-slate-800 p-4">
      <span className="absolute top-2 right-2 text-[10px] font-medium uppercase tracking-wide text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-900/40 px-2 py-0.5 rounded">
        Promocionado
      </span>
      <div className="flex items-start gap-3">
        <AvatarConInicial src={p.avatar ? getImageUrl(p.avatar) : null} nombre={p.name} className="h-14 w-14 rounded-full text-lg" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-900 dark:text-white truncate">{p.name}</p>
          <div className="flex items-center gap-1 text-sm text-amber-600 dark:text-amber-400">
            <Star className="h-3.5 w-3.5 fill-current" />
            {p.rating > 0 ? p.rating.toFixed(1) : '—'}
            <span className="text-slate-400 text-xs">({p.reviewsCount})</span>
          </div>
          {p.location && (
            <p className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              <MapPin className="h-3 w-3" /> {p.location}
            </p>
          )}
          {p.skills?.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-2">
              {p.skills.slice(0, 4).map((s) => (
                <span key={s} className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                  {s}
                </span>
              ))}
              {p.skills.length > 4 && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400" title={p.skills.slice(4).join(', ')}>
                  +{p.skills.length - 4}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** «¿Por qué este precio?»: los factores con sus números, en palabras. Lo que se ve acá es el mismo cálculo que hace el servidor. */
function PorQueEstePrecio({ opts }: { opts: Options }) {
  const [abierto, setAbierto] = useState(false);
  if (!opts.factores || opts.factores.length === 0) return null;
  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 text-sm" data-testid="por-que-este-precio">
      <button type="button" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto} className="flex w-full items-center justify-between px-3 py-2 text-left font-medium text-slate-800 dark:text-slate-200">
        ¿Por qué este precio?
        <span aria-hidden="true" className={`transition-transform ${abierto ? 'rotate-180' : ''}`}>⌄</span>
      </button>
      {abierto && (
        <div className="space-y-2 border-t border-slate-100 px-3 py-3 text-slate-600 dark:border-slate-700 dark:text-slate-400">
          <p>
            Cada día parte de € {(opts.precioBaseEur ?? 1).toLocaleString('es-AR')} (sin IVA) y sube con lo que vale esa visibilidad, hasta un tope de € {(opts.topeEur ?? 10).toLocaleString('es-AR')}. Hoy:
          </p>
          <ul className="space-y-1">
            {opts.factores.map((f) => (
              <li key={f.clave}>
                <strong className="text-slate-800 dark:text-slate-200">{f.etiqueta} ×{f.valor.toLocaleString('es-AR')}</strong>: {f.explicacion}
              </li>
            ))}
          </ul>
          {opts.pisoPorImpresionesEur != null && <p>Además, un día nunca vale menos que sus impresiones reales: € {opts.pisoPorImpresionesEur.toLocaleString('es-AR')}.</p>}
          <p className="text-xs">El precio de cada día se ve en el calendario. A eso se le suma el IVA y el costo de procesamiento del pago, y lo ves desglosado antes de pagar.</p>
        </div>
      )}
    </div>
  );
}

export default function ProfilePromotion() {
  const [opts, setOpts] = useState<Options | null>(null);
  const [mine, setMine] = useState<Promo[]>([]);
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [elegidas, setElegidas] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Lo que se va a pagar por los días elegidos (precio + IVA + costo de procesamiento), calculado por el servidor.
  const [cotizacion, setCotizacion] = useState<{ netoArs: number; desglose: Desglose } | null>(null);

  const load = useCallback(async () => {
    const token = localStorage.getItem('token');
    const h = { Authorization: `Bearer ${token}` };
    try {
      const [o, m] = await Promise.all([
        fetch('/api/profile-promotion/options', { headers: h }).then((r) => r.json()),
        fetch('/api/profile-promotion/mine', { headers: h }).then((r) => r.json()),
      ]);
      // Solo si la respuesta trae lo que la pantalla necesita: un dato incompleto no puede tirar abajo Configuración.
      if (o.success && o.data && Array.isArray(o.data.dias) && o.data.preview) setOpts(o.data);
      if (m.success && Array.isArray(m.data)) setMine(m.data);
      if (m.success && m.resumen?.total) setResumen(m.resumen as Resumen);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (elegidas.length === 0) {
      setCotizacion(null);
      return;
    }
    let vigente = true;
    const espera = setTimeout(async () => {
      try {
        const token = localStorage.getItem('token');
        const r = await fetch('/api/profile-promotion/cotizar', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ dias: elegidas }) });
        const d = await r.json();
        if (vigente && d.success) setCotizacion(d.data);
      } catch {
        /* sin cotización: se muestra la estimación de los días */
      }
    }, 250);
    return () => {
      vigente = false;
      clearTimeout(espera);
    };
  }, [elegidas]);

  const toggle = (start: string) =>
    setElegidas((prev) =>
      prev.includes(start) ? prev.filter((s) => s !== start) : [...prev, start],
    );

  /** Crea la orden de Mercado Pago de esos días reservados y lleva a la persona a pagarla. */
  const pagar = async (ids: string[]) => {
    setSaving(true);
    setMsg(null);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch('/api/profile-promotion/pay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ids }),
      });
      const data = await res.json();
      if (data.success && data.data?.paymentUrl) {
        setMsg({ ok: true, text: data.message || 'Te llevamos a Mercado Pago…' });
        window.location.href = data.data.paymentUrl;
        return;
      }
      setMsg({ ok: false, text: data.message || 'No se pudo iniciar el pago' });
      await load();
    } catch (err: any) {
      setMsg({ ok: false, text: err.message || 'Error de conexión' });
    } finally {
      setSaving(false);
    }
  };

  const reservar = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch('/api/profile-promotion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ dias: elegidas }),
      });
      const data = await res.json();
      if (data.success) {
        setElegidas([]);
        // Reservados los días, se sigue directo al pago (antes decía «falta el pago» y no había cómo pagar).
        await pagar(data.data?.ids ?? []);
      } else {
        setMsg({ ok: false, text: data.message || 'No se pudo reservar' });
      }
    } catch (err: any) {
      setMsg({ ok: false, text: err.message || 'Error de conexión' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-sky-500" /></div>;
  }
  if (!opts) return null;

  const porFecha = new Map(opts.dias.map((d) => [d.start, d]));
  // Mientras llega la cotización del servidor se muestra la suma de los días (sin IVA).
  const netoEstimado = elegidas.reduce((s, start) => s + (porFecha.get(start)?.precioArs ?? opts.precioDiaArs), 0);
  const total = cotizacion?.desglose.total ?? netoEstimado;

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <Megaphone className="h-5 w-5 text-amber-500 mt-0.5" />
        <div>
          <h3 className="font-semibold text-slate-900 dark:text-white">Hacete más conocido</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Los días que elijas, tu tarjeta aparece destacada arriba de los trabajos del inicio,
            con la marca «Promocionado», para quienes entran con su cuenta. Pagás sólo esos días.
          </p>
        </div>
      </div>

      {!opts.elegible && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-3 text-sm text-amber-800 dark:text-amber-300">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <div>
            <p className="font-medium">Podés promocionarte cuando cumplas lo siguiente</p>
            {/* Se puede comprar visibilidad, no reputación. */}
            <p className="text-xs mt-0.5">{opts.motivoNoElegible}</p>
          </div>
        </div>
      )}

      {elegidas.length === 0 && (
        <div data-testid="vista-previa-de-la-tarjeta">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
            Así se va a ver tu tarjeta
          </p>
          <PromotedCard p={opts.preview} />
        </div>
      )}

      <div>
        <div className="flex items-baseline justify-between mb-2">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Elegí los días</p>
          {/* Sólo el precio en pesos. Que se cotice en euros es una decisión
              interna y está explicada en las políticas; ponerlo acá hace que
              el usuario sienta que paga en moneda extranjera, y no es así. */}
          <p className="text-xs text-slate-500 dark:text-slate-400">
            desde € {opts.precioDiaEur.toLocaleString('es-AR', { maximumFractionDigits: 2 })} por día + IVA
          </p>
        </div>

        <CalendarioDeDias
          dias={opts.dias}
          elegidas={elegidas}
          deshabilitado={!opts.elegible}
          onToggle={toggle}
          onElegirVarios={(starts, elegir) =>
            setElegidas((prev) => (elegir ? [...new Set([...prev, ...starts])] : prev.filter((s) => !starts.includes(s))))
          }
        />
      </div>

      <PorQueEstePrecio opts={opts} />

      {elegidas.length > 0 && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-4 space-y-2" data-testid="resumen-de-la-promocion">
          <div className="flex justify-between text-sm">
            <span className="text-slate-600 dark:text-slate-400">
              {elegidas.length} {elegidas.length === 1 ? 'día' : 'días'}
            </span>
            <span className="font-semibold text-slate-900 dark:text-white">{arsConCentavos(cotizacion?.desglose.neto ?? netoEstimado)}</span>
          </div>
          {cotizacion && (
            <>
              <div className="flex justify-between text-sm">
                <span className="text-slate-600 dark:text-slate-400">IVA (21 %)</span>
                <span className="text-slate-900 dark:text-white">{arsConCentavos(cotizacion.desglose.iva)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-slate-600 dark:text-slate-400">Costo de procesamiento del pago (con IVA)</span>
                <span className="text-slate-900 dark:text-white">{arsConCentavos(cotizacion.desglose.procesamiento + cotizacion.desglose.ivaProcesamiento)}</span>
              </div>
            </>
          )}
          <div className="flex justify-between text-base font-bold border-t border-slate-200 dark:border-slate-700 pt-2">
            <span className="text-slate-900 dark:text-white">Total a pagar</span>
            <span className="text-amber-600 dark:text-amber-400">{cotizacion ? arsConCentavos(total) : '… calculando'}</span>
          </div>
          <div className="pt-2" data-testid="vista-previa-de-la-tarjeta">
            <p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">Antes de pagar: así se va a ver en el inicio</p>
            <PromotedCard p={opts.preview} />
          </div>
          <button
            onClick={() => void reservar()}
            disabled={saving}
            className="w-full mt-1 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-medium disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Reservar y pagar con Mercado Pago
          </button>
        </div>
      )}

      {msg && (
        <p className={`text-sm ${msg.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
          {msg.text}
        </p>
      )}

      {mine.some((p) => p.paymentStatus !== 'paid' && p.status === 'pending' && new Date(p.endDate) > new Date()) && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-900/20" data-testid="promociones-sin-pagar">
          <p className="font-medium text-amber-900 dark:text-amber-200">Tenés días reservados que todavía no pagaste</p>
          <button
            type="button"
            onClick={() => void pagar(mine.filter((p) => p.paymentStatus !== 'paid' && p.status === 'pending' && new Date(p.endDate) > new Date()).map((p) => p.id))}
            disabled={saving}
            className="mt-2 inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 font-medium text-white hover:bg-amber-600 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Pagar los días reservados
          </button>
        </div>
      )}

      {mine.length > 0 && (
        <div>
          {resumen && resumen.diasContados > 0 && <ComoTeVa resumen={resumen} />}
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-1.5">
            <TrendingUp className="h-3.5 w-3.5" /> Tus promociones
          </p>
          <div className="space-y-2">
            {mine.map((p) => {
              // Lo que pasó ese día después del clic (solo si se midió alguna visita).
              const d = rendimientoDe({ impressions: p.impressions, clicks: p.clicks, visits: p.visits, bounces: p.bounces, visitSeconds: p.visitSeconds, contacts: p.contacts });
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-sm"
                  data-testid="dia-de-promocion"
                >
                  <div>
                    <p className="text-slate-900 dark:text-white">
                      {new Date(p.startDate).toLocaleDateString('es-AR')} —{' '}
                      {new Date(p.endDate).toLocaleDateString('es-AR')}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {p.paymentStatus === 'paid' ? p.status : 'falta pagar'} · {ars(p.totalPrice)}
                    </p>
                  </div>
                  <div className="text-right text-xs text-slate-500 dark:text-slate-400">
                    <p>{p.impressions} vistas</p>
                    <p>{p.clicks} clics {p.ctr !== null ? `(${p.ctr}%)` : ''}</p>
                    {d.visitas > 0 && (
                      <p data-testid="detalle-del-dia">
                        {d.visitas} {d.visitas === 1 ? 'visita' : 'visitas'} · {porcentaje(d.tasaDeRebote)} se fue enseguida · {d.segundosPromedio} s · {d.contactos} {d.contactos === 1 ? 'mensaje' : 'mensajes'}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
