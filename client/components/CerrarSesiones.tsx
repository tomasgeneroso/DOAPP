import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import useDialog from '../hooks/useDialog';
import { useToast } from './ui/Toast';
import Transicion from './ui/Transicion';

/** Cierra la sesión en todos los dispositivos, incluido este (para un teléfono perdido o una sesión que quedó abierta en otro equipo). */
export default function CerrarSesiones() {
  const { token, logout } = useAuth();
  const navigate = useNavigate();
  const { confirm, dialog } = useDialog();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);

  const cerrar = () =>
    confirm({
      title: 'Cerrar sesión en todos los dispositivos',
      message: 'Se cierra en todos lados, incluido este: vas a tener que ingresar de nuevo.',
      confirmLabel: 'Cerrar todas',
      tone: 'warning',
      onConfirm: async () => {
        setError(null);
        try {
          const res = await fetch('/api/auth/logout-all', { method: 'POST', credentials: 'include', headers: token ? { Authorization: `Bearer ${token}` } : {} });
          const datos = await res.json().catch(() => ({}));
          if (!res.ok || !datos.success) throw new Error(datos.message || 'No se pudieron cerrar las sesiones. Probá de nuevo.');
        } catch (e) {
          setError((e as Error).message);
          return;
        }
        await logout();
        toast.success('Sesiones cerradas', 'Ingresá de nuevo para seguir.');
        navigate('/login');
      },
    });

  return (
    <div>
      <h3 className="text-base font-semibold text-gray-900 dark:text-white">Sesiones abiertas</h3>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">Si perdiste un teléfono o dejaste tu cuenta abierta en otro equipo, cerrá la sesión en todos.</p>
      <button type="button" data-testid="cerrar-todas-las-sesiones" onClick={cerrar} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700">
        <LogOut className="h-4 w-4" aria-hidden="true" /> Cerrar sesión en todos los dispositivos
      </button>
      <Transicion mostrar={!!error}><p role="alert" className="mt-2 text-sm font-medium text-red-700 dark:text-red-300">{error}</p></Transicion>
      {dialog}
    </div>
  );
}
