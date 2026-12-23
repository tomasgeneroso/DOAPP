import { useState } from "react";
import { Upload } from "lucide-react";

/** Con Mercado Pago el comprobante es opcional: quien pagó puede sumar el suyo, y no cambia nada del pago (spec 008, D9). */
export default function ComprobanteOpcional({ pagoId }: { pagoId: string }) {
  const [estado, setEstado] = useState<"quieto" | "subiendo" | "listo" | "error">("quieto");
  const [mensaje, setMensaje] = useState("");
  const subir = async (archivo: File | undefined) => {
    if (!archivo) return;
    setEstado("subiendo");
    try {
      const datos = new FormData();
      datos.append("proof", archivo);
      const r = await fetch(`/api/payments/${pagoId}/upload-proof`, {
        method: "POST",
        headers: { Authorization: `Bearer ${localStorage.getItem("token") ?? ""}` },
        body: datos,
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j?.success) { setEstado("listo"); setMensaje(j.message ?? "Comprobante agregado."); }
      else { setEstado("error"); setMensaje(j?.message ?? "No se pudo subir el comprobante."); }
    } catch {
      setEstado("error"); setMensaje("No se pudo subir el comprobante.");
    }
  };
  return (
    <div className="text-sm" data-testid="comprobante-opcional">
      <p className="text-slate-600 dark:text-slate-300">Tu pago ya está acreditado. Si querés, podés sumar tu comprobante (es opcional).</p>
      {estado === "listo" ? (
        <p className="mt-2 text-green-700 dark:text-green-400" role="status">{mensaje}</p>
      ) : (
        <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700">
          <Upload className="h-4 w-4" aria-hidden="true" />
          {estado === "subiendo" ? "Subiendo…" : "Agregar comprobante (opcional)"}
          <input type="file" accept="image/*,application/pdf" className="sr-only" disabled={estado === "subiendo"} onChange={(e) => subir(e.target.files?.[0])} data-testid="input-comprobante-opcional" />
        </label>
      )}
      {estado === "error" && <p className="mt-2 text-red-600 dark:text-red-400" role="alert">{mensaje}</p>}
    </div>
  );
}
