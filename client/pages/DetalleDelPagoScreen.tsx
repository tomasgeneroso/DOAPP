import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import DetalleDelPago from "../components/payments/detalle/DetalleDelPago";
import { Skeleton } from "../components/ui/Skeleton";
import { useEventoEnVivo, useRecargaJuntada } from "../hooks/useSocket";
import type { DetalleDelPago as Detalle } from "../../shared/pagos/detalleDelPago";

/** «Mis pagos» → tocar un pago: su detalle (pedido del dueño, 2026-12-23). */
export default function DetalleDelPagoScreen() {
  const { paymentId } = useParams();
  const [detalle, setDetalle] = useState<Detalle | null>(null);
  const [estado, setEstado] = useState<"cargando" | "listo" | "no_esta" | "error">("cargando");

  const cargar = useCallback(async () => {
    try {
      const r = await fetch(`/api/payments/${paymentId}/detalle`, { credentials: "include" });
      if (r.status === 404) return setEstado("no_esta");
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.success) return setEstado("error");
      setDetalle(j.data);
      setEstado("listo");
    } catch {
      setEstado("error");
    }
  }, [paymentId]);

  useEffect(() => { void cargar(); }, [cargar]); // eslint-disable-line react-hooks/set-state-in-effect -- async fetch, not direct setState
  // Si el pago cambia (se acredita, lo aprueba el equipo) se ve sin recargar.
  const recargar = useRecargaJuntada(() => void cargar());
  useEventoEnVivo(["payment:updated", "socket:reconectado"], recargar);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900">
      <div className="container mx-auto max-w-3xl px-4 py-8">
        <Link to="/payments" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-sky-700 hover:underline dark:text-sky-300">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Mis pagos
        </Link>
        {estado === "cargando" && <Skeleton className="h-64 w-full rounded-2xl" />}
        {estado === "listo" && detalle && <DetalleDelPago detalle={detalle} />}
        {estado === "no_esta" && <p className="rounded-xl bg-white p-6 text-slate-600 dark:bg-slate-800 dark:text-slate-300">No encontramos este pago.</p>}
        {estado === "error" && (
          <p className="rounded-xl bg-white p-6 text-slate-600 dark:bg-slate-800 dark:text-slate-300" role="alert">
            No pudimos cargar el detalle del pago. <button type="button" onClick={() => void cargar()} className="font-medium text-sky-700 underline dark:text-sky-300">Probá de nuevo</button>
          </p>
        )}
      </div>
    </div>
  );
}
