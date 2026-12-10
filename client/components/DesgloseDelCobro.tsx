import { useId, useState } from 'react';
import { AlertTriangle, ChevronDown } from 'lucide-react';
import Transicion from './ui/Transicion';
import { pesosDelDesglose, type DesgloseDelCobro } from '../../shared/pagos/desgloseDelCobro';

/**
 * De dónde sale lo que cobra quien trabajó (hallazgo 21 del informe UX, pedido del dueño 2026-12-10): su parte, lo devuelto a quien contrató por un reclamo, lo que le
 * corresponde y lo que figura registrado. Si lo registrado no coincide, lo dice con la diferencia y que no es el total. Los datos y las frases vienen del servidor y de
 * `shared/pagos/desgloseDelCobro.ts` (la app dice lo mismo).
 */
export function DesgloseDelCobroDetalle({ desglose }: { desglose: DesgloseDelCobro }) {
  return (
    <div data-testid="desglose-del-cobro" className="space-y-2 text-xs text-slate-700 dark:text-slate-200">
      <dl className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-800">
        {desglose.renglones.map((r) => (
          <div key={r.clave} className="flex items-center justify-between gap-3 px-3 py-2" data-testid={`desglose-${r.clave}`}>
            <dt className={r.clave === 'corresponde' ? 'font-semibold' : ''}>{r.rotulo}</dt>
            <dd className={`tabular-nums ${r.clave === 'corresponde' ? 'font-bold' : ''}`}>{r.monto < 0 ? '−' : ''}{pesosDelDesglose(Math.abs(r.monto))}</dd>
          </div>
        ))}
      </dl>
      <p className="leading-snug text-slate-600 dark:text-slate-300">{desglose.sinDescuentos}</p>
      {desglose.aviso && (
        <p role="note" data-testid="desglose-aviso" className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2.5 leading-snug text-amber-900 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-100">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{desglose.aviso}</span>
        </p>
      )}
    </div>
  );
}

/** El desglose plegado bajo un movimiento del historial («Ver cómo se calculó»). Si hay una diferencia, el botón la anticipa. */
export default function DesgloseDelCobroPlegable({ desglose }: { desglose?: DesgloseDelCobro | null }) {
  const [abierto, setAbierto] = useState(false);
  const idDelPanel = useId();
  if (!desglose) return null;
  return (
    <div className="mt-2" data-testid="cobro-con-desglose">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        aria-controls={idDelPanel}
        className={`inline-flex items-center gap-1 text-xs font-medium hover:underline ${desglose.aviso ? 'text-amber-700 dark:text-amber-300' : 'text-sky-700 dark:text-sky-300'}`}
        data-testid="desglose-del-cobro-boton"
      >
        {desglose.aviso ? 'Ver por qué el monto es distinto' : 'Ver cómo se calculó'}
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${abierto ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      <Transicion mostrar={abierto}>
        <div id={idDelPanel} className="mt-2 max-w-md">
          <DesgloseDelCobroDetalle desglose={desglose} />
        </div>
      </Transicion>
    </div>
  );
}
