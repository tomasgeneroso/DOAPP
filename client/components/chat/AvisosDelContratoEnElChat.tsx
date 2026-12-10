import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Briefcase, CheckCircle, Check, Clock, Copy, Key } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useEventoEnVivo } from '../../hooks/useSocket';
import { avisosDelContrato, contratoVigenteParaAvisar, type AvisoDelContrato } from '../../../shared/chat/avisosDelContrato';

interface ContratoDelChat {
  id: string;
  status: string;
  doerId: string;
  clientId: string;
  pairingCode?: string;
  pairingExpiry?: string;
  job?: { id: string; title: string; startDate: string; endDate: string; status: string };
}

const COLORES: Record<AvisoDelContrato['tipo'], { caja: string; icono: string; texto: string }> = {
  seleccionado: {
    caja: 'bg-green-50 dark:bg-green-900/20 border-green-300 dark:border-green-600',
    icono: 'bg-green-100 dark:bg-green-800',
    texto: 'text-green-700 dark:text-green-300',
  },
  pronto: {
    caja: 'bg-amber-50 dark:bg-amber-900/20 border-amber-300 dark:border-amber-600',
    icono: 'bg-amber-100 dark:bg-amber-800',
    texto: 'text-amber-700 dark:text-amber-300',
  },
  en_curso: {
    caja: 'bg-blue-50 dark:bg-blue-900/20 border-blue-300 dark:border-blue-600',
    icono: 'bg-blue-100 dark:bg-blue-800',
    texto: 'text-blue-700 dark:text-blue-300',
  },
};

/**
 * Lo que el chat le dice a quien fue elegido para el trabajo: «te eligieron», «empieza en 2 h 10 min», «el trabajo está en curso» y su código de
 * emparejamiento (para mostrárselo a quien contrató al llegar). Lee el contrato de ESTA conversación y se actualiza con los avisos en vivo
 * (antes solo lo pedía una vez: el código y el estado quedaban viejos hasta recargar). Quien contrató no ve nada acá.
 */
export default function AvisosDelContratoEnElChat({ contractId }: { contractId: string | null | undefined }) {
  const { t } = useTranslation();
  const { user, token } = useAuth();
  const [contrato, setContrato] = useState<ContratoDelChat | null>(null);
  const [copiado, setCopiado] = useState(false);

  const cargar = useCallback(async () => {
    if (!contractId || !token) {
      setContrato(null);
      return;
    }
    try {
      const respuesta = await fetch(`/api/contracts/${contractId}`, { headers: { Authorization: `Bearer ${token}` }, credentials: 'include' });
      const datos = await respuesta.json();
      if (datos.success && datos.contract) {
        const c = datos.contract;
        setContrato({
          id: c.id,
          status: c.status,
          doerId: c.doerId,
          clientId: c.clientId,
          pairingCode: c.pairingCode,
          pairingExpiry: c.pairingExpiry,
          job: c.job ? { id: c.job.id, title: c.job.title, startDate: c.job.startDate, endDate: c.job.endDate, status: c.job.status } : undefined,
        });
      }
    } catch {
      /* sin respuesta: los avisos quedan como estaban y se vuelven a pedir con el próximo cambio del contrato */
    }
  }, [contractId, token]);

  useEffect(() => {
    setContrato(null);
    void cargar();
  }, [cargar]);
  useEventoEnVivo(['contract:updated', 'job:updated', 'socket:reconectado'], () => { void cargar(); });

  // El reloj de «empieza en…» se vuelve a mirar cada minuto.
  const [, setAhora] = useState(0);
  useEffect(() => {
    const cada = window.setInterval(() => setAhora((n) => n + 1), 60_000);
    return () => window.clearInterval(cada);
  }, []);

  const esQuienTrabaja = Boolean(contrato && user?.id && contrato.doerId === user.id);
  if (!contrato || !esQuienTrabaja || !contratoVigenteParaAvisar(contrato.status)) return null;

  const avisos = avisosDelContrato(contrato, esQuienTrabaja);
  const copiar = async () => {
    if (!contrato.pairingCode) return;
    try {
      await navigator.clipboard.writeText(contrato.pairingCode);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 3000);
    } catch {
      /* el navegador no dejó copiar: el código sigue a la vista para anotarlo */
    }
  };

  const mensaje = (aviso: AvisoDelContrato): string => {
    if (aviso.tipo === 'seleccionado') {
      return t('chat.selectedForJob', 'Te eligieron para "{{title}}"!', { title: contrato.job?.title || t('chat.thisJob', 'este trabajo') });
    }
    if (aviso.tipo === 'pronto') {
      const tiempo = `${aviso.horas ? `${aviso.horas} h ` : ''}${aviso.minutos} min`;
      return t('chat.jobStartsIn', 'El trabajo empieza en {{time}}', { time: tiempo });
    }
    return t('chat.jobInProgress', 'El trabajo está en curso');
  };

  return (
    <div className="space-y-3" data-testid="avisos-del-contrato-en-el-chat">
      {avisos.map((aviso) => (
        <div key={aviso.tipo} className={`flex items-center gap-3 rounded-xl border-2 p-4 ${COLORES[aviso.tipo].caja}`}>
          <div className={`rounded-full p-2 ${COLORES[aviso.tipo].icono}`}>
            {aviso.tipo === 'seleccionado' && <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400" aria-hidden="true" />}
            {aviso.tipo === 'pronto' && <Clock className="h-5 w-5 text-amber-600 dark:text-amber-400" aria-hidden="true" />}
            {aviso.tipo === 'en_curso' && <Briefcase className="h-5 w-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />}
          </div>
          <div className="flex-1">
            <p className={`font-semibold ${COLORES[aviso.tipo].texto}`}>{mensaje(aviso)}</p>
            {aviso.tipo === 'seleccionado' && (
              <Link to={`/contracts/${contrato.id}`} className="mt-1 inline-block text-sm text-green-700 hover:underline dark:text-green-400">
                {t('chat.viewContractDetails', 'Ver el contrato')} &rarr;
              </Link>
            )}
          </div>
        </div>
      ))}

      {contrato.pairingCode && (
        <div className="rounded-xl border-2 border-purple-200 bg-gradient-to-r from-purple-50 to-indigo-50 p-5 shadow-md dark:border-purple-700 dark:from-purple-900/20 dark:to-indigo-900/20" data-testid="codigo-de-emparejamiento">
          <div className="flex items-start gap-4">
            <div className="rounded-lg bg-purple-100 p-3 dark:bg-purple-900/50">
              <Key className="h-6 w-6 text-purple-600 dark:text-purple-400" aria-hidden="true" />
            </div>
            <div className="flex-1">
              <h4 className="mb-1 text-lg font-bold text-purple-900 dark:text-purple-100">{t('chat.pairingCode', 'Código de emparejamiento')}</h4>
              <p className="mb-3 text-sm text-purple-700 dark:text-purple-300">
                {t('chat.showCodeToClient', 'Mostrale este código a quien te contrató cuando llegues al lugar de trabajo')}
              </p>
              <div className="flex items-center gap-3">
                <div className="flex-1 rounded-lg border-2 border-purple-300 bg-white p-3 dark:border-purple-600 dark:bg-slate-800">
                  <p className="text-center font-mono text-2xl font-bold tracking-widest text-purple-700 dark:text-purple-300">{contrato.pairingCode}</p>
                </div>
                <button
                  type="button"
                  onClick={copiar}
                  className="rounded-lg bg-purple-100 p-3 transition-colors hover:bg-purple-200 dark:bg-purple-900/50 dark:hover:bg-purple-800/50"
                  title={t('chat.copyCode', 'Copiar el código')}
                  aria-label={t('chat.copyCode', 'Copiar el código')}
                >
                  {copiado ? <Check className="h-5 w-5 text-green-600 dark:text-green-400" aria-hidden="true" /> : <Copy className="h-5 w-5 text-purple-600 dark:text-purple-400" aria-hidden="true" />}
                </button>
              </div>
              {copiado && <p className="mt-2 text-sm text-green-600 dark:text-green-400">{t('chat.codeCopied', '¡Código copiado!')}</p>}
              {contrato.pairingExpiry && (
                <p className="mt-2 text-xs text-purple-600 dark:text-purple-400">
                  {t('chat.expires', 'Vence')}: {new Date(contrato.pairingExpiry).toLocaleString('es-AR')}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
