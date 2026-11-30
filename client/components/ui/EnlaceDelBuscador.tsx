/**
 * El enlace que pide el plan de LocationIQ (el tercer buscador de direcciones). Se muestra al pie de las sugerencias solo cuando salieron de ahí.
 */
export default function EnlaceDelBuscador({ sugerencias }: { sugerencias: Array<{ fuente?: string }> }) {
  if (!sugerencias.some((s) => s.fuente === 'locationiq')) return null;
  return (
    <a
      data-testid="enlace-del-buscador"
      href="https://locationiq.com"
      target="_blank"
      rel="noopener noreferrer"
      // Sin esto, al tocarlo el campo pierde el foco y la lista se cierra antes de abrir el enlace.
      onMouseDown={(e) => e.preventDefault()}
      className="block px-3 py-1.5 text-right text-[11px] text-slate-500 underline dark:text-slate-400"
    >
      Search by LocationIQ.com
    </a>
  );
}
