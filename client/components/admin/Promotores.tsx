import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { useCambiosDeAdministracion } from '../../hooks/useSocket';
import useDialog from '../../hooks/useDialog';
import { useToast } from '../ui/Toast';
import Transicion from '../ui/Transicion';
import { pedirAlServidor } from './pedirAlServidor';
import { sinEnviarConEnter } from "../../utils/senalarCampo";

/** Los promotores (empresas con un aviso y un plan de pago). Se dan de alta a partir de un aviso que ya existe: la cuenta es la de quien lo cargó. */
export interface AvisoParaPromotor {
  id: string;
  title: string;
  advertiserId: string;
}

interface Promotor {
  id: string;
  companyName: string;
  contactName: string;
  contactEmail: string;
  contactPhone?: string | null;
  status: string;
  paymentPlan: string;
  startDate: string;
  endDate: string;
  pricing: { basePrice?: number; totalPaid?: number; currency?: string; lastPaymentDate?: string };
  advertisement?: { title: string } | null;
}

const ESTADOS: Record<string, string> = { pending: 'Pendiente', active: 'Activo', paused: 'En pausa', ended: 'Terminado' };
const PLANES: Record<string, string> = { monthly: 'Mensual', yearly: 'Anual', impression: 'Por vistas', custom: 'A medida' };
const FORMATOS: Record<string, string> = { banner: 'Banner', sidebar: 'Columna lateral', card: 'Tarjeta' };
const campo = 'w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-700 dark:text-white';
const VACIO = { aviso: '', companyName: '', contactName: '', contactEmail: '', contactPhone: '', startDate: '', endDate: '', adType: 'banner', paymentPlan: 'monthly', basePrice: '', currency: 'ARS' };

export default function Promotores({ token, avisos }: { token: string | null; avisos: AvisoParaPromotor[] }) {
  const toast = useToast();
  const { confirm, dialog } = useDialog();
  const [lista, setLista] = useState<Promotor[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [alta, setAlta] = useState(false);
  const [datos, setDatos] = useState(VACIO);
  const [montos, setMontos] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const d = await pedirAlServidor('/api/admin/marketing/promoters?limit=100', { token });
      setLista(d.promoters);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [token]);
  useEffect(() => {
    void cargar();
  }, [cargar]);
  useCambiosDeAdministracion(['publicidad'], () => void cargar());

  const hacer = async (accion: () => Promise<unknown>, exito: string, despues?: () => void) => {
    if (ocupado) return;
    setOcupado(true);
    setError(null);
    try {
      await accion();
      toast.success(exito);
      despues?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(false);
      await cargar();
    }
  };

  const crear = (e: FormEvent) => {
    e.preventDefault();
    const aviso = avisos.find((a) => a.id === datos.aviso);
    if (!aviso) {
      setError('Elegí el aviso del promotor.');
      return;
    }
    const { aviso: _elegido, basePrice, ...resto } = datos;
    void hacer(
      () => pedirAlServidor('/api/admin/marketing/promoters', { metodo: 'POST', token, cuerpo: { ...resto, userId: aviso.advertiserId, advertisementId: aviso.id, basePrice: Number(basePrice) || 0 } }),
      'Promotor dado de alta',
      () => {
        setAlta(false);
        setDatos(VACIO);
      },
    );
  };
  const registrarPago = (p: Promotor) => {
    const monto = Number(montos[p.id]);
    confirm({
      title: 'Registrar un pago',
      message: `Se anota que ${p.companyName} pagó $${monto.toLocaleString('es-AR')} ${p.pricing.currency || 'ARS'}. Solo deja registro: no mueve dinero.`,
      confirmLabel: 'Registrar',
      tone: 'warning',
      onConfirm: () => hacer(() => pedirAlServidor(`/api/admin/marketing/promoters/${p.id}/payment`, { metodo: 'POST', cuerpo: { amount: monto }, token }), 'Pago registrado', () => setMontos((m) => ({ ...m, [p.id]: '' }))),
    });
  };
  const eliminar = (p: Promotor) =>
    confirm({
      title: 'Eliminar el promotor',
      message: `${p.companyName} se borra de la lista. En el registro de acciones queda cuánto había pagado.`,
      confirmLabel: 'Sí, eliminar',
      tone: 'danger',
      onConfirm: () => hacer(() => pedirAlServidor(`/api/admin/marketing/promoters/${p.id}`, { metodo: 'DELETE', token }), 'Promotor eliminado'),
    });
  const texto = (clave: keyof typeof VACIO, rotulo: string, tipo = 'text', obligatorio = true) => (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">{rotulo}</span>
      <input type={tipo} required={obligatorio} value={datos[clave]} onChange={(e) => setDatos({ ...datos, [clave]: e.target.value })} className={campo} />
    </label>
  );
  const opciones = (clave: keyof typeof VACIO, rotulo: string, valores: Record<string, string>) => (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">{rotulo}</span>
      <select aria-label={rotulo} value={datos[clave]} onChange={(e) => setDatos({ ...datos, [clave]: e.target.value })} className={campo}>
        {Object.entries(valores).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );

  return (
    <div className="space-y-3">
      <Transicion mostrar={!!error}><div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-700 dark:bg-red-900/20 dark:text-red-300">{error}</div></Transicion>
      <button type="button" aria-expanded={alta} onClick={() => setAlta(!alta)} className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700">{alta ? 'Cerrar el alta' : 'Dar de alta un promotor'}</button>
      <Transicion mostrar={alta}>
        {alta && (
          <form onKeyDown={sinEnviarConEnter} onSubmit={crear} className="space-y-3 rounded-lg bg-white p-4 shadow dark:bg-slate-800">
            {avisos.length === 0 && <p className="text-sm text-amber-700 dark:text-amber-300">Un promotor se da de alta sobre un aviso, y todavía no hay ninguno.</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {opciones('aviso', 'Aviso', { '': 'Elegí un aviso', ...Object.fromEntries(avisos.map((a) => [a.id, a.title])) })}
              {texto('companyName', 'Empresa')}
              {texto('contactName', 'Nombre del contacto')}
              {texto('contactEmail', 'Correo del contacto', 'email')}
              {texto('contactPhone', 'Teléfono (opcional)', 'tel', false)}
              {texto('startDate', 'Desde', 'date')}
              {texto('endDate', 'Hasta', 'date')}
              {opciones('adType', 'Formato', FORMATOS)}
              {opciones('paymentPlan', 'Plan', PLANES)}
              {texto('basePrice', 'Precio del plan', 'number')}
              {opciones('currency', 'Moneda', { ARS: 'Pesos', USD: 'Dólares' })}
            </div>
            <button type="submit" disabled={ocupado || !datos.aviso} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">Guardar</button>
          </form>
        )}
      </Transicion>

      {lista === null ? (
        !error && <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-sky-500" aria-label="Cargando" />
      ) : lista.length === 0 ? (
        <p className="rounded-lg bg-white p-8 text-center text-slate-500 shadow dark:bg-slate-800 dark:text-slate-400">Todavía no hay promotores.</p>
      ) : (
        <ul className="space-y-3">
          {lista.map((p) => (
            <li key={p.id} data-testid="promotor" className="space-y-3 rounded-lg bg-white p-4 shadow dark:bg-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold text-slate-900 dark:text-white">{p.companyName}</h2>
                <select aria-label={`Estado de ${p.companyName}`} value={p.status} disabled={ocupado} onChange={(e) => void hacer(() => pedirAlServidor(`/api/admin/marketing/promoters/${p.id}`, { metodo: 'PUT', cuerpo: { status: e.target.value }, token }), 'Estado guardado')} className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-600 dark:bg-slate-700 dark:text-white">
                  {Object.entries(ESTADOS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300">{p.contactName} · {p.contactEmail}{p.contactPhone ? ` · ${p.contactPhone}` : ''}</p>
              <p className="text-sm text-slate-700 dark:text-slate-300">
                Plan {PLANES[p.paymentPlan]?.toLowerCase() || p.paymentPlan} de ${Number(p.pricing?.basePrice || 0).toLocaleString('es-AR')} {p.pricing?.currency || 'ARS'} · <strong>pagó ${Number(p.pricing?.totalPaid || 0).toLocaleString('es-AR')}</strong>
                {p.advertisement ? ` · aviso «${p.advertisement.title}»` : ''}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input type="number" min="1" aria-label={`Monto pagado por ${p.companyName}`} placeholder="Monto pagado" value={montos[p.id] || ''} onChange={(e) => setMontos({ ...montos, [p.id]: e.target.value })} className="w-40 rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-700 dark:text-white" />
                <button type="button" disabled={ocupado || !(Number(montos[p.id]) > 0)} onClick={() => registrarPago(p)} className="rounded-lg border border-sky-300 px-4 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-50 disabled:opacity-50 dark:border-sky-700 dark:text-sky-300 dark:hover:bg-sky-900/20">Registrar pago</button>
                <button type="button" disabled={ocupado} onClick={() => eliminar(p)} className="ml-auto rounded-lg px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-900/20">Eliminar</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {dialog}
    </div>
  );
}
