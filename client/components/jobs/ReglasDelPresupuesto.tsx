import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cuandoSePuedeEditar, TITULO_CUANDO_SE_PUEDE_EDITAR } from '../../../shared/jobs/cuandoSePuedeEditar';
import Transicion from '../ui/Transicion';

/**
 * En el resumen previo al pago: cuándo se puede editar el contrato —el precio y todo lo demás— y cuándo no (pedido del dueño, 2026-12-05). Va plegado: quien quiere leerlo lo abre,
 * pero el aviso de «tu trabajo empieza pronto» se ve siempre. El texto sale de las reglas que hace cumplir el servidor (`shared/jobs/cuandoSePuedeEditar.ts`).
 */
export default function ReglasDelPresupuesto({ startDate }: { startDate?: string | null }) {
  const { resumen, atencion, grupos } = cuandoSePuedeEditar({ startDate });
  const [abierto, setAbierto] = useState(false);
  return (
    <section data-testid="reglas-del-presupuesto" aria-labelledby="titulo-reglas-del-presupuesto" className="border-b border-gray-200 p-6 dark:border-gray-700">
      <h2 id="titulo-reglas-del-presupuesto" className="text-lg font-semibold text-gray-900 dark:text-white">
        <button
          type="button"
          aria-expanded={abierto}
          aria-controls="contenido-reglas-del-presupuesto"
          onClick={() => setAbierto((v) => !v)}
          className="flex w-full items-center justify-between gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        >
          <span>{TITULO_CUANDO_SE_PUEDE_EDITAR}</span>
          <ChevronDown className={`h-5 w-5 flex-shrink-0 text-gray-500 transition-transform duration-300 motion-reduce:transition-none ${abierto ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      </h2>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{resumen}</p>
      {atencion && (
        <p role="note" data-testid="atencion-del-presupuesto" className="mt-3 animate-fadeIn rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-100">
          {atencion}
        </p>
      )}
      <Transicion mostrar={abierto}>
        <div id="contenido-reglas-del-presupuesto" className="mt-4 space-y-5">
          {grupos.map((g) => (
            <div key={g.clave} data-testid={`reglas-de-${g.clave}`}>
              <h3 className="mb-1 text-sm font-semibold text-gray-900 dark:text-white">{g.titulo}</h3>
              <dl className="divide-y divide-gray-200 text-sm dark:divide-gray-700">
                {g.reglas.map((r) => (
                  <div key={r.cuando} className="py-2 sm:grid sm:grid-cols-[minmax(0,15rem)_1fr] sm:gap-4">
                    <dt className="font-medium text-gray-900 dark:text-white">{r.cuando}</dt>
                    <dd className="text-gray-600 dark:text-gray-300">{r.que}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </Transicion>
    </section>
  );
}
