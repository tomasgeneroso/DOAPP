import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Key, Copy, Check } from 'lucide-react';
import { codigoDelTrabajo } from '../../../shared/chat/avisosDelContrato';

/** El código corto del trabajo de la conversación (#ABCD1234), con un toque para copiarlo. */
export default function InsigniaDelTrabajo({ jobId }: { jobId: string | null | undefined }) {
  const { t } = useTranslation();
  const [copiado, setCopiado] = useState(false);
  const codigo = codigoDelTrabajo(jobId);
  if (!codigo) return null;

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(codigo);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 3000);
    } catch {
      /* el navegador no dejó copiar: el código sigue a la vista para seleccionarlo a mano */
    }
  };

  return (
    <button
      type="button"
      onClick={copiar}
      data-testid="codigo-del-trabajo"
      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-100 px-2.5 py-1 font-mono text-sm font-bold text-sky-700 transition-colors hover:bg-sky-200 dark:border-sky-700 dark:bg-sky-900/40 dark:text-sky-300 dark:hover:bg-sky-900/60"
      title={t('chat.copyJobCode', 'Copiar el código del trabajo')}
      aria-label={t('chat.copyJobCode', 'Copiar el código del trabajo')}
    >
      <Key className="h-3.5 w-3.5" aria-hidden="true" />#{codigo}
      {copiado ? <Check className="h-3.5 w-3.5 text-green-500" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />}
    </button>
  );
}
