import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Loader2, Megaphone, Plus } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useEventoEnVivo } from '../hooks/useSocket';
import useDialog from '../hooks/useDialog';
import { useToast } from '../components/ui/Toast';
import Transicion from '../components/ui/Transicion';
import { pedirAlServidor } from '../components/admin/pedirAlServidor';
import { getImageUrl } from '../utils/imageUrl';
import {
  DIAS_DE_LA_UNIDAD, DIAS_POR_MES, FORMATOS_DE_AVISO, ROTULO_DEL_FORMATO, ROTULO_POR_UNIDAD, TEXTO_DE_LA_PAUSA, UNIDADES_DE_DURACION,
  etiquetaDeLaDuracion, finDeLaDuracion, maximoDeLaUnidad,
  type EstadoDelAviso, type UnidadDeDuracion, type accionesDeQuienAnuncia,
} from '../../shared/publicidad/avisos';
import { diaArgentino, fechaDelPedido } from '../../shared/fechas/zonaArgentina';
import { sinEnviarConEnter } from "../utils/senalarCampo";

/**
 * Publicidad de anunciantes: precios, carga de un aviso, su situación y el pago. Qué botones tiene cada aviso lo decide el servidor con la regla de
 * `shared/publicidad/avisos.ts`; el pago se hace después de que el equipo lo aprueba.
 */
interface MiAviso {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  targetUrl: string;
  adType: string;
  startDate: string;
  endDate: string;
  meses: number;
  /** Lo comprado, dicho como se compró: «3 días», «2 semanas», «1 mes». */
  duracion: { unidad: UnidadDeDuracion; cantidad: number; dias: number; etiqueta: string };
  totalPrice: number;
  impressions: number;
  clicks: number;
  ctr: number;
  pagado: boolean;
  rejectionReason: string | null;
  estado: EstadoDelAviso;
  rotulo: string;
  explicacion: string;
  acciones: ReturnType<typeof accionesDeQuienAnuncia>;
}

interface Precio {
  totalPrice: number;
  desglose: { neto: number; iva: number; procesamiento: number; ivaProcesamiento: number; total: number };
}

const pesos = (n: number) => `$${Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
const fecha = (d: string) => new Date(d).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
const hoy = () => diaArgentino();

/** Cómo se llama cada unidad en el selector (la regla y los límites viven en `shared/publicidad/avisos.ts`). */
const NOMBRE_DE_LA_UNIDAD: Record<UnidadDeDuracion, string> = { dia: 'Días', semana: 'Semanas (7 días cada una)', mes: 'Meses (30 días cada uno)' };

const TONOS: Record<EstadoDelAviso, string> = {
  en_revision: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  esperando_pago: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200',
  pago_en_revision: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  programado: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200',
  publicado: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  en_pausa: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200',
  terminado: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200',
  rechazado: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  pago_devuelto: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200',
};

const CAMPO = 'mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-700 dark:text-white';
const BOTON = 'rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50';
const BOTON_SUAVE = 'rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700';
const TARJETA = 'rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-800';

function Desglose({ precio }: { precio: Precio }) {
  const d = precio.desglose;
  const filas: Array<[string, number]> = [['Precio', d.neto], ['IVA', d.iva], ['Costo de procesamiento', d.procesamiento], ['IVA del procesamiento', d.ivaProcesamiento]];
  return (
    <dl data-testid="desglose-del-aviso" className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-900/50">
      {filas.map(([nombre, valor]) => (
        <div key={nombre} className="flex justify-between gap-4 text-slate-600 dark:text-slate-300"><dt>{nombre}</dt><dd>{pesos(valor)}</dd></div>
      ))}
      <div className="flex justify-between gap-4 border-t border-slate-200 pt-1 font-semibold text-slate-900 dark:border-slate-700 dark:text-white"><dt>Total</dt><dd>{pesos(d.total)}</dd></div>
    </dl>
  );
}

function usePrecio(adType: string, unidad: UnidadDeDuracion, cantidad: number, activo: boolean) {
  const [precio, setPrecio] = useState<Precio | null>(null);
  useEffect(() => {
    if (!activo) return;
    let vigente = true;
    setPrecio(null);
    pedirAlServidor(`/api/advertisements/pricing?adType=${adType}&unidad=${unidad}&cantidad=${cantidad}`)
      .then((d) => vigente && setPrecio(d.data))
      .catch(() => undefined);
    return () => { vigente = false; };
  }, [adType, unidad, cantidad, activo]);
  return precio;
}

const VACIO = { title: '', description: '', imageUrl: '', targetUrl: '', adType: 'model3', desde: '', unidad: 'mes' as UnidadDeDuracion, cantidad: 1 };

function FormularioDeAviso({ token, onCargado, onCancelar }: { token: string | null; onCargado: () => void; onCancelar: () => void }) {
  const toast = useToast();
  const [v, setV] = useState({ ...VACIO, desde: hoy() });
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const precio = usePrecio(v.adType, v.unidad, v.cantidad, true);
  const cambiar = (campo: keyof typeof VACIO) => (e: { target: { value: string } }) => setV((x) => {
    if (campo === 'cantidad') return { ...x, cantidad: Number(e.target.value) };
    // Cada unidad llega hasta donde no sale más caro que la siguiente: al cambiarla se vuelve a 1 para no pasarse.
    if (campo === 'unidad') return { ...x, unidad: e.target.value as UnidadDeDuracion, cantidad: 1 };
    return { ...x, [campo]: e.target.value };
  });
  const completo = v.title.trim() && v.description.trim() && v.imageUrl.startsWith('https://') && v.targetUrl.startsWith('https://') && v.desde;

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    setError(null);
    try {
      // Si empieza hoy, desde este momento; si no, desde las 0 h del día elegido en el reloj de la persona.
      const inicio = v.desde === hoy() ? new Date() : fechaDelPedido(v.desde);
      const fin = finDeLaDuracion(inicio, v.unidad, v.cantidad);
      await pedirAlServidor('/api/advertisements', { metodo: 'POST', token, cuerpo: { title: v.title, description: v.description, imageUrl: v.imageUrl.trim(), targetUrl: v.targetUrl.trim(), adType: v.adType, startDate: inicio.toISOString(), endDate: fin.toISOString() } });
      toast.success('Tu aviso quedó en revisión');
      onCargado();
    } catch (x) {
      setError((x as Error).message);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form onKeyDown={sinEnviarConEnter} onSubmit={enviar} data-testid="formulario-de-aviso" className={`${TARJETA} space-y-4`}>
      <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Tu aviso</h2>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Formato
          <select value={v.adType} onChange={cambiar('adType')} className={CAMPO}>{FORMATOS_DE_AVISO.map((f) => <option key={f} value={f}>{ROTULO_DEL_FORMATO[f]}</option>)}</select>
        </label>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Título
          <input value={v.title} maxLength={100} onChange={cambiar('title')} className={CAMPO} />
        </label>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 md:col-span-2">Texto
          <textarea value={v.description} maxLength={500} rows={3} onChange={cambiar('description')} className={CAMPO} />
        </label>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Dirección de la imagen (https)
          <input type="url" inputMode="url" placeholder="https://…" value={v.imageUrl} onChange={cambiar('imageUrl')} className={CAMPO} />
        </label>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">A dónde lleva el aviso (https)
          <input type="url" inputMode="url" placeholder="https://…" value={v.targetUrl} onChange={cambiar('targetUrl')} className={CAMPO} />
        </label>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Desde
          <input type="date" min={hoy()} value={v.desde} onChange={cambiar('desde')} className={CAMPO} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Se paga por
            <select data-testid="unidad-del-aviso" value={v.unidad} onChange={cambiar('unidad')} className={CAMPO}>{UNIDADES_DE_DURACION.map((u) => <option key={u} value={u}>{NOMBRE_DE_LA_UNIDAD[u]}</option>)}</select>
          </label>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Por cuánto tiempo
            <select value={v.cantidad} onChange={cambiar('cantidad')} className={CAMPO}>{Array.from({ length: maximoDeLaUnidad(v.unidad) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{etiquetaDeLaDuracion({ unidad: v.unidad, cantidad: n })}</option>)}</select>
          </label>
        </div>
      </div>
      <Transicion mostrar={v.imageUrl.startsWith('https://')}>
        <img src={v.imageUrl} alt="Vista previa de la imagen del aviso" className="max-h-48 rounded-lg border border-slate-200 object-contain dark:border-slate-700" />
      </Transicion>
      {precio ? <Desglose precio={precio} /> : <p className="text-sm text-slate-500 dark:text-slate-400">Calculando el precio…</p>}
      <p data-testid="aclaracion-de-la-duracion" className="text-xs text-slate-500 dark:text-slate-400">Elegiste {etiquetaDeLaDuracion({ unidad: v.unidad, cantidad: v.cantidad })}{v.unidad === 'dia' ? '' : ` (${v.cantidad * DIAS_DE_LA_UNIDAD[v.unidad]} días de aviso)`}. Un mes son {DIAS_POR_MES} días y por mes cada día sale más barato que por semana o por día. Se paga cuando el equipo lo aprueba, con el dólar del día del pago. Si el pago llega después de la fecha elegida, se muestra desde ese día y por todo el tiempo comprado.</p>
      <Transicion mostrar={!!error}><p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-700 dark:bg-red-900/20 dark:text-red-300">{error}</p></Transicion>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={enviando || !completo} className={BOTON}>{enviando ? 'Enviando…' : 'Enviar a revisión'}</button>
        <button type="button" onClick={onCancelar} className={BOTON_SUAVE}>Cerrar</button>
      </div>
    </form>
  );
}

function TarjetaDeAviso({ a, token, onCambio }: { a: MiAviso; token: string | null; onCambio: () => Promise<void> | void }) {
  const toast = useToast();
  const { confirm, dialog } = useDialog();
  const [panel, setPanel] = useState<'pagar' | 'editar' | null>(null);
  const [edicion, setEdicion] = useState({ title: a.title, description: a.description, imageUrl: a.imageUrl, targetUrl: a.targetUrl });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const precio = usePrecio(a.adType, a.duracion.unidad, a.duracion.cantidad, panel === 'pagar');

  const hacer = async (accion: () => Promise<any>, exito?: string) => {
    if (ocupado) return;
    setOcupado(true);
    setError(null);
    try {
      await accion();
      if (exito) toast.success(exito);
      setPanel(null);
    } catch (x) {
      setError((x as Error).message);
    } finally {
      setOcupado(false);
      await onCambio();
    }
  };
  const irAPagar = () => hacer(async () => {
    const r = await pedirAlServidor(`/api/advertisements/${a.id}/pay`, { metodo: 'POST', token });
    window.location.assign(r.data.paymentUrl);
  });
  const guardar = (e: FormEvent) => {
    e.preventDefault();
    void hacer(() => pedirAlServidor(`/api/advertisements/${a.id}`, { metodo: 'PUT', cuerpo: edicion, token }), 'Cambios guardados');
  };

  return (
    <li data-testid="mi-aviso" className={`${TARJETA} space-y-3`}>
      <div className="flex gap-4">
        <img src={getImageUrl(a.imageUrl)} alt="" className="h-20 w-20 shrink-0 rounded-lg object-cover" />
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-slate-900 dark:text-white">{a.title}</h3>
            <span data-testid="estado-del-aviso" className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONOS[a.estado]}`}>{a.rotulo}</span>
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-300">{a.explicacion}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {ROTULO_DEL_FORMATO[a.adType]} · {a.duracion.etiqueta} · {a.pagado ? `del ${fecha(a.startDate)} al ${fecha(a.endDate)}` : `desde el ${fecha(a.startDate)}`}
            {' · '}{a.pagado ? `pagaste ${pesos(a.totalPrice)} + IVA y procesamiento` : `precio de referencia ${pesos(a.totalPrice)} + IVA y procesamiento`}
          </p>
          {a.rejectionReason && a.estado === 'rechazado' && <p className="text-sm text-red-700 dark:text-red-300">Motivo: {a.rejectionReason} <Link to="/help" className="font-semibold underline">Escribir a soporte</Link></p>}
          {a.pagado && <p className="text-xs text-slate-500 dark:text-slate-400">Vistas: {a.impressions.toLocaleString('es-AR')} · Clics: {a.clicks.toLocaleString('es-AR')} · {a.ctr.toFixed(2)} % de las vistas hizo clic</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {a.acciones.pagar && <button type="button" disabled={ocupado} aria-expanded={panel === 'pagar'} onClick={() => setPanel(panel === 'pagar' ? null : 'pagar')} className={BOTON}>Pagar</button>}
        {a.acciones.editar && <button type="button" disabled={ocupado} aria-expanded={panel === 'editar'} onClick={() => setPanel(panel === 'editar' ? null : 'editar')} className={BOTON_SUAVE}>Editar</button>}
        {a.acciones.pausar && <button type="button" disabled={ocupado} onClick={() => confirm({ title: 'Pausar el aviso', message: TEXTO_DE_LA_PAUSA, confirmLabel: 'Pausar', tone: 'warning', onConfirm: () => hacer(() => pedirAlServidor(`/api/advertisements/${a.id}/pause`, { metodo: 'POST', token }), 'Aviso en pausa') })} className={BOTON_SUAVE}>Pausar</button>}
        {a.acciones.reanudar && <button type="button" disabled={ocupado} onClick={() => void hacer(() => pedirAlServidor(`/api/advertisements/${a.id}/resume`, { metodo: 'POST', token }), 'Aviso publicado de nuevo')} className={BOTON}>Reanudar</button>}
        {a.acciones.eliminar && <button type="button" disabled={ocupado} onClick={() => confirm({ title: 'Eliminar el aviso', message: `«${a.title}» se borra y no se recupera. No pagaste nada por él.`, confirmLabel: 'Sí, eliminar', tone: 'danger', onConfirm: () => hacer(() => pedirAlServidor(`/api/advertisements/${a.id}`, { metodo: 'DELETE', token }), 'Aviso eliminado') })} className="ml-auto rounded-lg px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-900/20">Eliminar</button>}
      </div>
      <Transicion mostrar={panel === 'pagar' && a.acciones.pagar}>
        <div className="space-y-3">
          {precio ? <Desglose precio={precio} /> : <p className="text-sm text-slate-500 dark:text-slate-400">Calculando el precio de hoy…</p>}
          <button type="button" disabled={ocupado || !precio} onClick={() => void irAPagar()} className={BOTON}>{ocupado ? 'Abriendo Mercado Pago…' : 'Ir a pagar con Mercado Pago'}</button>
        </div>
      </Transicion>
      <Transicion mostrar={panel === 'editar' && a.acciones.editar}>
        <form onKeyDown={sinEnviarConEnter} onSubmit={guardar} className="space-y-2">
          <input aria-label="Título" value={edicion.title} maxLength={100} onChange={(e) => setEdicion({ ...edicion, title: e.target.value })} className={CAMPO} />
          <textarea aria-label="Texto" value={edicion.description} maxLength={500} rows={3} onChange={(e) => setEdicion({ ...edicion, description: e.target.value })} className={CAMPO} />
          <input aria-label="Dirección de la imagen" type="url" value={edicion.imageUrl} onChange={(e) => setEdicion({ ...edicion, imageUrl: e.target.value })} className={CAMPO} />
          <input aria-label="A dónde lleva el aviso" type="url" value={edicion.targetUrl} onChange={(e) => setEdicion({ ...edicion, targetUrl: e.target.value })} className={CAMPO} />
          <button type="submit" disabled={ocupado} className={BOTON}>Guardar cambios</button>
        </form>
      </Transicion>
      <Transicion mostrar={!!error}><p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-700 dark:bg-red-900/20 dark:text-red-300">{error}</p></Transicion>
      {dialog}
    </li>
  );
}

export default function AdvertisementManager() {
  const { user, token } = useAuth();
  const [parametros] = useSearchParams();
  const [avisos, setAvisos] = useState<MiAviso[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [precios, setPrecios] = useState<Record<string, { pricePerMonth: number; pricePerWeek: number; pricePerDay: number }> | null>(null);

  const cargar = useCallback(async () => {
    if (!user) return;
    try {
      const d = await pedirAlServidor('/api/advertisements?limit=100', { token });
      setAvisos(d.data.advertisements);
      setError(null);
    } catch (x) {
      setError((x as Error).message);
    }
  }, [user, token]);

  useEffect(() => { void cargar(); }, [cargar]);
  useEventoEnVivo(['publicidad:actualizada', 'socket:reconectado'], () => void cargar());
  useEffect(() => {
    pedirAlServidor('/api/advertisements/pricing').then((d) => setPrecios(d.data.basePricing)).catch(() => undefined);
  }, []);

  const pasos = ['Cargás tu aviso.', 'Lo revisa el equipo.', 'Cuando lo aprueba, lo pagás con Mercado Pago.', 'Se publica por el tiempo que elegiste, entre los trabajos del inicio, para quienes entraron con su cuenta.'];

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-8">
      <Helmet><title>Publicitá en DOAPP</title></Helmet>
      <header className="space-y-2">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-white"><Megaphone className="h-6 w-6 text-sky-600" />Publicitá en DOAPP</h1>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">{pasos.map((p) => <li key={p}>{p}</li>)}</ol>
      </header>

      <Transicion mostrar={parametros.get('pago') === 'cancelado'}><p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">El pago quedó sin completar. Cuando quieras, tocá «Pagar» en tu aviso.</p></Transicion>

      {precios && (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {FORMATOS_DE_AVISO.map((f) => (
            <li key={f} className={TARJETA}>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">{ROTULO_DEL_FORMATO[f]}</p>
              <p className="text-xl font-bold text-sky-700 dark:text-sky-300" data-testid={`precio-por-mes-${f}`}>{pesos(precios[f]?.pricePerMonth)} <span className="text-sm font-semibold">{ROTULO_POR_UNIDAD.mes}</span></p>
              <p className="text-sm text-slate-700 dark:text-slate-300" data-testid={`precio-por-semana-${f}`}>{pesos(precios[f]?.pricePerWeek)} <span className="text-xs text-slate-500 dark:text-slate-400">{ROTULO_POR_UNIDAD.semana}</span></p>
              <p className="text-sm text-slate-700 dark:text-slate-300" data-testid={`precio-por-dia-${f}`}>{pesos(precios[f]?.pricePerDay)} <span className="text-xs text-slate-500 dark:text-slate-400">{ROTULO_POR_UNIDAD.dia}</span></p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">+ IVA y costo de procesamiento. Por mes cada día sale más barato.</p>
            </li>
          ))}
        </ul>
      )}

      {!user ? (
        <div className={TARJETA}>
          <p className="mb-3 text-sm text-slate-700 dark:text-slate-300">Para cargar un aviso entrá con tu cuenta de DOAPP (con el correo confirmado).</p>
          <Link to="/login" className={`${BOTON} inline-block`}>Ingresar</Link>
        </div>
      ) : (
        <>
          <Transicion mostrar={!cargando}><button type="button" onClick={() => setCargando(true)} className={`${BOTON} inline-flex items-center gap-2`}><Plus className="h-4 w-4" />Cargar un aviso</button></Transicion>
          <Transicion mostrar={cargando}>{cargando && <FormularioDeAviso token={token} onCancelar={() => setCargando(false)} onCargado={() => { setCargando(false); void cargar(); }} />}</Transicion>
          <section aria-labelledby="mis-avisos" className="space-y-3">
            <h2 id="mis-avisos" className="text-lg font-semibold text-slate-900 dark:text-white">Mis avisos</h2>
            <Transicion mostrar={!!error}><p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-700 dark:bg-red-900/20 dark:text-red-300">{error}</p></Transicion>
            {avisos === null ? (
              !error && <Loader2 className="mx-auto my-8 h-6 w-6 animate-spin text-sky-500" aria-label="Cargando" />
            ) : avisos.length === 0 ? (
              <p className={`${TARJETA} text-center text-sm text-slate-500 dark:text-slate-400`}>Todavía no cargaste ningún aviso.</p>
            ) : (
              <ul className="space-y-3">{avisos.map((a) => <TarjetaDeAviso key={a.id} a={a} token={token} onCambio={cargar} />)}</ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
