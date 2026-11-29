import { useCallback, useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { ChevronDown, Loader2, Mail, Send, Trash2 } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useCambiosDeAdministracion } from '../../hooks/useSocket';
import useDialog from '../../hooks/useDialog';
import { useToast } from '../../components/ui/Toast';
import Transicion from '../../components/ui/Transicion';
import { BarraDePestanas, PanelDePestana, usePestana, type Pestana } from '../../components/admin/Pestanas';
import { pedirAlServidor } from '../../components/admin/pedirAlServidor';

/** Lo que llega por el formulario de contacto del sitio. Además sale por correo a la casilla de soporte; acá se atiende y queda registrado quién respondió. */
interface Mensaje {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: 'pending' | 'in_progress' | 'resolved' | 'closed';
  response?: string | null;
  respondedAt?: string | null;
  createdAt: string;
  assignee?: { name: string } | null;
  responder?: { name: string } | null;
}

const TEMAS: Record<string, string> = { support: 'Soporte', advertising: 'Publicidad', general: 'Consulta o sugerencia', complaint: 'Reclamo', other: 'Otro' };
const ESTADOS: Record<Mensaje['status'], { rotulo: string; color: string }> = {
  pending: { rotulo: 'Sin atender', color: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' },
  in_progress: { rotulo: 'En curso', color: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200' },
  resolved: { rotulo: 'Respondido', color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200' },
  closed: { rotulo: 'Cerrado', color: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200' },
};
const PESTANAS: Pestana[] = [
  { id: 'pending', rotulo: 'Sin atender' },
  { id: 'in_progress', rotulo: 'En curso' },
  { id: 'resolved', rotulo: 'Respondidos' },
  { id: 'closed', rotulo: 'Cerrados' },
];

export default function MensajesDeContacto() {
  const { token } = useAuth();
  const toast = useToast();
  const { confirm, dialog } = useDialog();
  const [estado, cambiarEstado] = usePestana(PESTANAS);
  const [mensajes, setMensajes] = useState<Mensaje[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [respuesta, setRespuesta] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const d = await pedirAlServidor(`/api/admin/contact?status=${estado}&limit=100`, { token });
      setMensajes(d.data.messages);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [estado, token]);

  useEffect(() => {
    setMensajes(null);
    setAbierto(null);
    void cargar();
  }, [cargar]);
  useCambiosDeAdministracion(['contacto'], () => void cargar());

  const hacer = async (accion: () => Promise<{ message?: string; correoEnviado?: boolean }>, exito: string) => {
    if (ocupado) return;
    setOcupado(true);
    setError(null);
    try {
      const r = await accion();
      if (r.correoEnviado === false) toast.error('El correo no salió', r.message || '');
      else toast.success(exito);
      setRespuesta('');
      await cargar();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };
  const cambiarA = (m: Mensaje, status: Mensaje['status'], exito: string) => hacer(() => pedirAlServidor(`/api/admin/contact/${m.id}/status`, { metodo: 'PUT', cuerpo: { status }, token }), exito);

  const eliminar = (m: Mensaje) =>
    confirm({
      title: 'Eliminar el mensaje',
      message: 'Se borra de esta lista y no se recupera. En el registro de acciones queda qué se eliminó.',
      confirmLabel: 'Sí, eliminar',
      tone: 'danger',
      onConfirm: () => hacer(() => pedirAlServidor(`/api/admin/contact/${m.id}`, { metodo: 'DELETE', token }), 'Mensaje eliminado'),
    });

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <Helmet><title>Mensajes de contacto · Administración</title></Helmet>
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Mensajes de contacto</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Lo que llega por el formulario del sitio. La respuesta que escribas acá se envía por correo desde la casilla de soporte.</p>
      </div>
      <BarraDePestanas pestanas={PESTANAS} actual={estado} onCambiar={cambiarEstado} etiqueta="Estado de los mensajes" />
      <Transicion mostrar={!!error}><div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-700 dark:bg-red-900/20 dark:text-red-300">{error}</div></Transicion>

      <PanelDePestana id={estado}>
        {mensajes === null ? (
          !error && <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-sky-500" aria-label="Cargando" />
        ) : mensajes.length === 0 ? (
          <p className="rounded-lg bg-white p-8 text-center text-slate-500 shadow dark:bg-slate-800 dark:text-slate-400">No hay mensajes en este estado.</p>
        ) : (
          <ul className="space-y-3">
            {mensajes.map((m) => {
              const esteAbierto = abierto === m.id;
              return (
                <li key={m.id} data-testid="mensaje-de-contacto" className="rounded-lg bg-white shadow dark:bg-slate-800">
                  <button type="button" aria-expanded={esteAbierto} onClick={() => { setAbierto(esteAbierto ? null : m.id); setRespuesta(''); }} className="flex w-full items-start gap-3 p-4 text-left">
                    <Mail className="mt-0.5 h-5 w-5 flex-shrink-0 text-sky-500" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">{m.name}</span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700 dark:bg-slate-700 dark:text-slate-200">{TEMAS[m.subject] || m.subject}</span>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ESTADOS[m.status].color}`}>{ESTADOS[m.status].rotulo}</span>
                      </span>
                      <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{new Date(m.createdAt).toLocaleString('es-AR')}{m.assignee ? ` · lo atiende ${m.assignee.name}` : ''}</span>
                      {!esteAbierto && <span className="mt-1 line-clamp-2 block text-sm text-slate-700 dark:text-slate-300">{m.message}</span>}
                    </span>
                    <ChevronDown className={`h-5 w-5 flex-shrink-0 text-slate-400 transition-transform ${esteAbierto ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                  <Transicion mostrar={esteAbierto}>
                    {esteAbierto && (
                      <div className="space-y-3 border-t border-slate-200 p-4 dark:border-slate-700">
                        <p className="text-sm text-slate-600 dark:text-slate-400">Escribe desde: <a href={`mailto:${m.email}`} className="text-sky-600 hover:underline dark:text-sky-400">{m.email}</a></p>
                        <p className="whitespace-pre-wrap break-words text-sm text-slate-900 dark:text-slate-100">{m.message}</p>
                        {m.response && (
                          <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-100">
                            <p className="mb-1 font-semibold">Respondió {m.responder?.name || 'el equipo'}{m.respondedAt ? ` el ${new Date(m.respondedAt).toLocaleString('es-AR')}` : ''}</p>
                            <p className="whitespace-pre-wrap">{m.response}</p>
                          </div>
                        )}
                        {m.status !== 'closed' && (
                          <label className="block">
                            <span className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">{m.response ? 'Responder otra vez' : 'Tu respuesta'}</span>
                            <textarea value={respuesta} onChange={(e) => setRespuesta(e.target.value)} rows={4} maxLength={2000} className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-700 dark:text-white" />
                          </label>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {m.status !== 'closed' && (
                            <button type="button" disabled={ocupado || !respuesta.trim()} onClick={() => void hacer(() => pedirAlServidor(`/api/admin/contact/${m.id}/respond`, { metodo: 'POST', cuerpo: { response: respuesta.trim() }, token }), 'Respuesta enviada')} className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50">
                              {ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Enviar respuesta
                            </button>
                          )}
                          {m.status === 'pending' && <button type="button" disabled={ocupado} onClick={() => void hacer(() => pedirAlServidor(`/api/admin/contact/${m.id}/assign`, { metodo: 'PUT', token }), 'Quedó a tu nombre')} className="rounded-lg border border-sky-300 px-4 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-50 disabled:opacity-50 dark:border-sky-700 dark:text-sky-300 dark:hover:bg-sky-900/20">Lo tomo</button>}
                          {m.status !== 'closed'
                            ? <button type="button" disabled={ocupado} onClick={() => void cambiarA(m, 'closed', 'Mensaje cerrado')} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700">Cerrar</button>
                            : <button type="button" disabled={ocupado} onClick={() => void cambiarA(m, 'in_progress', 'Mensaje reabierto')} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700">Reabrir</button>}
                          <button type="button" disabled={ocupado} onClick={() => eliminar(m)} className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-900/20"><Trash2 className="h-4 w-4" /> Eliminar</button>
                        </div>
                      </div>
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
