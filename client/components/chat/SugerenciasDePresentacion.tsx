import { useState } from 'react';
import { ChevronRight, Sparkles } from 'lucide-react';
import { SUGERENCIAS_DE_PRESENTACION } from '../../../shared/chat/avisosDelContrato';

/** Tres textos para romper el hielo cuando la conversación todavía no tiene mensajes. Al tocar uno, queda escrito en la caja para editarlo. */
export default function SugerenciasDePresentacion({ alElegir }: { alElegir: (texto: string) => void }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <div className="border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-800" data-testid="sugerencias-de-presentacion">
      <div className="mx-auto max-w-4xl">
        <button
          type="button"
          onClick={() => setAbierto((v) => !v)}
          aria-expanded={abierto}
          className="mb-2 flex items-center gap-2 text-xs font-medium text-sky-700 hover:text-sky-800 dark:text-sky-400"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Sugerencias de presentación
          <ChevronRight className={`h-3.5 w-3.5 transition-transform ${abierto ? 'rotate-90' : ''}`} aria-hidden="true" />
        </button>
        {abierto && (
          <div className="flex flex-col gap-1.5">
            {SUGERENCIAS_DE_PRESENTACION.map((texto) => (
              <button
                key={texto}
                type="button"
                onClick={() => {
                  alElegir(texto);
                  setAbierto(false);
                }}
                className="line-clamp-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-left text-xs text-slate-700 transition-colors hover:bg-sky-100 dark:border-sky-700 dark:bg-sky-900/20 dark:text-slate-300 dark:hover:bg-sky-900/40"
              >
                {texto}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
