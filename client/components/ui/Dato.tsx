import type { ReactNode } from "react";

/**
 * Un dato con su rótulo arriba («Monto» / «$15.161,35»). Es la pieza de las fichas de detalle (pago, publicación, contrato): todas lo muestran
 * igual. Acomodalos en una grilla (`grid grid-cols-2 gap-4 sm:grid-cols-3`).
 */
export default function Dato({ rotulo, valor, testid }: { rotulo: string; valor: ReactNode; testid?: string }) {
  return (
    <div data-testid={testid}>
      <p className="text-xs text-slate-500 dark:text-slate-400">{rotulo}</p>
      <p className="font-medium text-slate-900 dark:text-white">{valor}</p>
    </div>
  );
}
