import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Loader2, Megaphone, TrendingUp, Users } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useCambiosDeAdministracion } from '../../hooks/useSocket';
import useDialog from '../../hooks/useDialog';
import { useToast } from '../../components/ui/Toast';
import Transicion from '../../components/ui/Transicion';
import { BarraDePestanas, PanelDePestana, usePestana, type Pestana } from '../../components/admin/Pestanas';
import { pedirAlServidor } from '../../components/admin/pedirAlServidor';
import Promotores, { type AvisoParaPromotor } from '../../components/admin/Promotores';
import RendimientoDePromociones from '../../components/admin/RendimientoDePromociones';
import { ROTULO_DEL_FORMATO, type EstadoDelAviso, type accionesDelEquipo } from '../../../shared/publicidad/avisos';
import { sinEnviarConEnter } from "../../utils/senalarCampo";

/**
 * Avisos publicitarios (aprobar, rechazar o sacar de la web, ordenar, eliminar) y promotores. Primero se aprueba y después se paga. Qué botones tiene cada aviso lo
 * decide el servidor con la regla de `shared/publicidad/avisos.ts`.
 */
export interface Aviso extends AvisoParaPromotor {
  description: string;
  imageUrl?: string | null;
  targetUrl?: string | null;
  status: string;
  paymentStatus: string;
  isApproved: boolean;
  priority?: number;
  totalPrice?: number | string;
  startDate: string;
  endDate: string;
  rejectionReason?: string | null;
  advertiser?: { name: string; email?: string } | null;
  adType: string;
  estado: EstadoDelAviso;
  rotulo: string;
  estadoDelPago?: string | null;
  acciones: ReturnType<typeof accionesDelEquipo>;
}

const fecha = (d: string) => new Date(d).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });

export default function Publicidad() {
  const { user, token } = useAuth();
  const toast = useToast();
  const { confirm, dialog } = useDialog();
  // El equipo de marketing aprueba avisos; los promotores (que llevan pagos) quedan para dueño y administración.
  const vePromotores = ['owner', 'super_admin', 'admin'].includes(String(user?.adminRole));
  const pestanas: Pestana[] = [
    { id: 'avisos', rotulo: 'Avisos', icono: Megaphone },
    // Cómo les va a las promociones de perfil (vistas, clics, rebote, mensajes): lo ve todo el equipo que mira publicidad.
    { id: 'promociones', rotulo: 'Promociones de perfil', icono: TrendingUp },
    ...(vePromotores ? [{ id: 'promotores', rotulo: 'Promotores', icono: Users }] : []),
  ];
  const [vista, cambiarVista] = usePestana(pestanas);
  const [avisos, setAvisos] = useState<Aviso[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rechazando, setRechazando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const d = await pedirAlServidor('/api/admin/advertisements?limit=100', { token });
      setAvisos(d.data.advertisements);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [token]);

  useEffect(() => {
    void cargar();
  }, [cargar]);
  useCambiosDeAdministracion(['publicidad'], () => void cargar());

  const hacer = async (accion: () => Promise<unknown>, exito: string) => {
    if (ocupado) return;
    setOcupado(true);
    setError(null);
    try {
      await accion();
      toast.success(exito);
      setRechazando(null);
      setMotivo('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(false);
      await cargar();
    }
  };

  const rechazar = (e: FormEvent, a: Aviso) => {
    e.preventDefault();
    void hacer(() => pedirAlServidor(`/api/admin/advertisements/${a.id}/reject`, { metodo: 'POST', cuerpo: { reason: motivo.trim() }, token }), a.paymentStatus === 'paid' ? 'Aviso sacado de la web' : 'Aviso rechazado');
  };
  const eliminar = (a: Aviso) =>
    confirm({
      title: 'Eliminar el aviso',
      message: `«${a.title}» se borra y no se recupera. Queda anotado en el registro de acciones.`,
      confirmLabel: 'Sí, eliminar',
      tone: 'danger',
      onConfirm: () => hacer(() => pedirAlServidor(`/api/admin/advertisements/${a.id}`, { metodo: 'DELETE', token }), 'Aviso eliminado'),
    });

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <Helmet><title>Publicidad · Administración</title></Helmet>
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Publicidad</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Primero se aprueba y después se paga: al aprobar, quien anuncia recibe el aviso para pagarlo. Los publicados se ven entre los trabajos del inicio, para quienes entraron con su cuenta. Las promociones de perfil no se aprueban: se activan solas cuando la persona las paga (hasta entonces dicen «Reservado, falta pagar»).</p>
      </div>
      <BarraDePestanas pestanas={pestanas} actual={vista} onCambiar={cambiarVista} etiqueta="Publicidad" />
      <Transicion mostrar={!!error}><div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-700 dark:bg-red-900/20 dark:text-red-300">{error}</div></Transicion>

      <PanelDePestana id={vista}>
        {vista === 'promotores' ? (
          <Promotores token={token} avisos={avisos || []} />
        ) : vista === 'promociones' ? (
          <RendimientoDePromociones token={token} />
        ) : avisos === null ? (
          !error && <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-sky-500" aria-label="Cargando" />
        ) : avisos.length === 0 ? (
          <p className="rounded-lg bg-white p-8 text-center text-slate-500 shadow dark:bg-slate-800 dark:text-slate-400">Todavía no hay avisos. Se cargan desde <Link to="/publicidad" className="text-sky-600 hover:underline dark:text-sky-400">Publicitá en DOAPP</Link>, enlazado al pie de la web.</p>
        ) : (
          <ul className="space-y-3">
            {avisos.map((a) => {
              const pagado = a.paymentStatus === 'paid';
              return (
                <li key={a.id} data-testid="aviso-publicitario" className="space-y-3 rounded-lg bg-white p-4 shadow dark:bg-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-slate-900 dark:text-white">{a.title}</h2>
                    <span data-testid="estado-del-aviso" className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">{a.rotulo}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${pagado ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200' : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'}`}>{pagado ? 'Pagado' : 'Sin pagar'}</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">{ROTULO_DEL_FORMATO[a.adType] || a.adType}</span>
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-300">{a.description}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {a.advertiser?.name || 'Sin anunciante'} · del {fecha(a.startDate)} al {fecha(a.endDate)} · ${Number(a.totalPrice || 0).toLocaleString('es-AR')}
                    {a.targetUrl && <> · <a href={a.targetUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-sky-600 hover:underline dark:text-sky-400">ver adónde lleva</a></>}
                  </p>
                  {a.rejectionReason && a.status === 'rejected' && <p className="text-sm text-red-700 dark:text-red-300">Motivo del rechazo: {a.rejectionReason}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    {a.acciones.aprobar && (
                      <button type="button" disabled={ocupado} onClick={() => void hacer(() => pedirAlServidor(`/api/admin/advertisements/${a.id}/approve`, { metodo: 'POST', token }), pagado ? 'Aprobado y publicado' : 'Aprobado: le avisamos para que lo pague')} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">Aprobar</button>
                    )}
                    {a.acciones.rechazar && <button type="button" disabled={ocupado} aria-expanded={rechazando === a.id} onClick={() => { setRechazando(rechazando === a.id ? null : a.id); setMotivo(''); }} className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/20">{pagado ? 'Sacar de la web' : 'Rechazar'}</button>}
                    {a.acciones.prioridad && <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                      Prioridad
                      <select value={a.priority ?? 0} disabled={ocupado} onChange={(e) => void hacer(() => pedirAlServidor(`/api/admin/advertisements/${a.id}/priority`, { metodo: 'PUT', cuerpo: { priority: Number(e.target.value) }, token }), 'Prioridad guardada')} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-700 dark:text-white">
                        {Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i}</option>)}
                      </select>
                    </label>}
                    {a.acciones.eliminar && <button type="button" disabled={ocupado} onClick={() => eliminar(a)} className="ml-auto rounded-lg px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-900/20">Eliminar</button>}
                  </div>
                  {a.estado === 'rechazado' && pagado && a.estadoDelPago === 'completed' && (
                    <p data-testid="pago-sin-devolver" className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
                      Este aviso está fuera de la web y su pago sigue cobrado. Decidí desde <Link to="/admin/pending-payments" className="font-semibold underline">Pagos</Link> si se devuelve.
                    </p>
                  )}
                  <Transicion mostrar={rechazando === a.id}>
                    {rechazando === a.id && (
                      <form onKeyDown={sinEnviarConEnter} onSubmit={(e) => rechazar(e, a)} className="flex flex-col gap-2 sm:flex-row">
                        <input aria-label="Motivo del rechazo" placeholder="Motivo del rechazo" value={motivo} onChange={(e) => setMotivo(e.target.value)} className="flex-1 rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-700 dark:text-white" />
                        <button type="submit" disabled={ocupado || !motivo.trim()} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">Confirmar rechazo</button>
                      </form>
                    )}
                  </Transicion>
                </li>
              );
            })}
          </ul>
        )}
      </PanelDePestana>
      {dialog}
    </div>
  );
}
