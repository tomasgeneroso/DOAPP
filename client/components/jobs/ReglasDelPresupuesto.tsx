import { reglasDelPresupuestoAntesDePagar } from '../../../shared/jobs/cambioDePresupuesto';

/** En el resumen previo al pago: cuándo se va a poder cambiar el presupuesto y cuándo no. El texto sale de la regla que hace cumplir el servidor. */
export default function ReglasDelPresupuesto({ startDate }: { startDate?: string | null }) {
  const { reglas, atencion } = reglasDelPresupuestoAntesDePagar({ startDate });
  return (
    <section data-testid="reglas-del-presupuesto" aria-labelledby="titulo-reglas-del-presupuesto" className="border-b border-gray-200 p-6 dark:border-gray-700">
      <h2 id="titulo-reglas-del-presupuesto" className="mb-1 text-lg font-semibold text-gray-900 dark:text-white">¿Cuándo vas a poder cambiar el presupuesto?</h2>
      <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">Revisalo antes de pagar.</p>
      {atencion && (
        <p role="note" data-testid="atencion-del-presupuesto" className="mb-4 animate-fadeIn rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-100">
          {atencion}
        </p>
      )}
      <dl className="divide-y divide-gray-200 text-sm dark:divide-gray-700">
        {reglas.map((r) => (
          <div key={r.cuando} className="py-2 sm:grid sm:grid-cols-[minmax(0,15rem)_1fr] sm:gap-4">
            <dt className="font-medium text-gray-900 dark:text-white">{r.cuando}</dt>
            <dd className="text-gray-600 dark:text-gray-300">{r.que}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
