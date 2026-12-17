import { useId, useState, type ReactNode } from "react";
import { ChevronDown, ShieldCheck, Receipt, CheckCircle2, Upload } from "lucide-react";
import Transicion from "../ui/Transicion";
import type { DetalleDelPagoDeLaPublicacion, ModoDeAprobacion, RegistroDeMercadoPago } from "../../../shared/pagos/detalleDelPagoDeLaPublicacion";

/**
 * «Detalles del pago» de una publicación, plegable. Lo ve el equipo (con más cosas adentro: comprobante y enlaces, por `children`) y la persona que publicó el
 * trabajo. Dice cuándo se aprobó el pago y cuándo el trabajo, y si fue automático o lo hizo una persona del equipo.
 */
const ROTULO_DEL_MODO: Record<ModoDeAprobacion, string> = {
  automatico: "Automático",
  administrador: "Por un administrador",
  pendiente: "Pendiente",
  no_llego: "No llegó a aprobarse",
  sin_dato: "Sin dato",
};
const COLOR_DEL_MODO: Record<ModoDeAprobacion, string> = {
  automatico: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200",
  administrador: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200",
  pendiente: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  no_llego: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200",
  sin_dato: "bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200",
};

const cuando = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const pesos = (n: number): string => `$${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function Dato({ rotulo, valor, testid }: { rotulo: string; valor: ReactNode; testid?: string }) {
  return (
    <div data-testid={testid}>
      <p className="text-xs text-slate-500 dark:text-slate-400">{rotulo}</p>
      <p className="font-medium text-slate-900 dark:text-white">{valor}</p>
    </div>
  );
}

/** El registro de la operación de Mercado Pago: hace de comprobante (spec 008, D9). */
function RegistroMp({ r }: { r: RegistroDeMercadoPago }) {
  return (
    <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 dark:border-sky-800 dark:bg-sky-900/20" data-testid="registro-mp">
      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-sky-900 dark:text-sky-100">
        <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Registro de Mercado Pago
      </h3>
      <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <Dato rotulo="Operación" valor={r.operacion} testid="registro-mp-operacion" />
        <Dato rotulo="Monto" valor={`${pesos(r.monto)} ${r.moneda}`} />
        <Dato rotulo="Fecha" valor={cuando(r.fecha)} />
        {r.medio && <Dato rotulo="Medio" valor={r.medio} />}
        {r.tarjeta && <Dato rotulo="Tarjeta" valor={r.tarjeta} testid="registro-mp-tarjeta" />}
      </div>
      {r.controles.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Controles que pasó el pago">
          {r.controles.map((c) => (
            <li key={c} className="rounded-full bg-white px-2 py-0.5 text-xs text-sky-800 ring-1 ring-sky-200 dark:bg-sky-950 dark:text-sky-200 dark:ring-sky-800">✓ {c}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Con Mercado Pago el comprobante es opcional: quien pagó puede sumar el suyo, y no cambia nada del pago (spec 008, D9). */
function ComprobanteOpcional({ pagoId }: { pagoId: string }) {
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

export default function DetallesDelPago({
  detalle,
  paraEquipo = false,
  abiertoAlInicio = false,
  children,
}: {
  detalle: DetalleDelPagoDeLaPublicacion;
  paraEquipo?: boolean;
  abiertoAlInicio?: boolean;
  /** Lo que solo ve el equipo (comprobante, enlaces): va al final, adentro del panel plegable. */
  children?: ReactNode;
}) {
  const [abierto, setAbierto] = useState(abiertoAlInicio);
  const idDelPanel = useId();
  const marco = paraEquipo
    ? "border-indigo-200 bg-indigo-50/60 dark:border-indigo-800 dark:bg-indigo-900/20"
    : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800";

  return (
    <section className={`rounded-2xl border shadow-sm ${marco}`} data-testid="detalles-del-pago">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        aria-controls={idDelPanel}
        className="flex w-full items-center gap-2 p-5 text-left"
      >
        {paraEquipo ? <ShieldCheck className="h-5 w-5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" /> : <Receipt className="h-5 w-5 text-sky-600 dark:text-sky-400" aria-hidden="true" />}
        <h2 className="flex-1 text-lg font-bold text-slate-900 dark:text-white">{paraEquipo ? "Detalles del pago (equipo)" : "Detalles del pago"}</h2>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-700 dark:text-slate-200" data-testid="resumen-del-pago">
          {`${detalle.estadoDelPago} · ${pesos(detalle.monto)}`}
        </span>
        <ChevronDown className={`h-5 w-5 text-slate-500 transition-transform ${abierto ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>

      <Transicion mostrar={abierto}>
        <div id={idDelPanel} className="space-y-4 px-5 pb-5">
          <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
            <Dato rotulo="Estado del pago" valor={detalle.estadoDelPago} />
            <Dato rotulo="Monto" valor={`${pesos(detalle.monto)} ARS`} />
            <Dato rotulo="Comisión de DOAPP (importe)" valor={pesos(detalle.comision)} testid="dato-comision" />
            <Dato rotulo="Tasa de comisión" valor={`${detalle.tasaDeComision.toFixed(1)} %`} testid="dato-tasa" />
            {/* QA-006-09: de qué está hecho el total, según el pago guardado. Lo que no cierra se muestra, no se supone. */}
            {(detalle.partes ?? []).length > 0 && (
              <div className="sm:col-span-2" data-testid="partes-del-cobro">
                <p className="text-xs text-slate-500 dark:text-slate-400">Qué incluye el total</p>
                <ul className="mt-1 space-y-0.5 text-sm">
                  {detalle.partes.map((x) => (
                    <li key={x.clave} className={`flex justify-between gap-3 ${x.clave === "sin_identificar" ? "text-amber-700 dark:text-amber-300" : "text-slate-700 dark:text-slate-200"}`} data-testid={`parte-${x.clave}`}>
                      <span>{x.rotulo}</span>
                      <span className="font-medium">{pesos(x.monto)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {detalle.metodo && <Dato rotulo="Método de pago" valor={detalle.metodo} testid="dato-metodo" />}
            {/* Pagado con saldo: cuánto había antes de pagar y cuánto quedó (pedido del dueño, 2026-12-05) */}
            {detalle.pagadoConSaldo && detalle.saldo && (
              <>
                <Dato rotulo="Saldo antes de pagar" valor={pesos(detalle.saldo.antes)} testid="dato-saldo-antes" />
                <Dato rotulo="Se descontó" valor={`−${pesos(detalle.saldo.descontado)}`} testid="dato-saldo-descontado" />
                <Dato rotulo="Saldo después de pagar" valor={pesos(detalle.saldo.despues)} testid="dato-saldo-despues" />
              </>
            )}
            {detalle.pagador && <Dato rotulo="Pagó" valor={detalle.pagador} />}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            La <strong>comisión</strong> es el importe en pesos que cobra DOAPP; la <strong>tasa</strong> es el porcentaje del precio con el que se calculó ese importe. Si la tasa es 0 %, no se cobró comisión.
          </p>

          {detalle.registroMp && <RegistroMp r={detalle.registroMp} />}
          {!paraEquipo && detalle.admiteComprobanteOpcional && detalle.pagoId && <ComprobanteOpcional pagoId={detalle.pagoId} />}

          {/* La historia, de lo más reciente a lo más viejo (lo que todavía falta, arriba de todo) */}
          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">Historia</h3>
            <ol className="relative ml-2 border-l border-slate-200 dark:border-slate-700" aria-label="Historia del pago y del trabajo, de lo más reciente a lo más viejo" data-testid="historia-del-pago">
              {detalle.historia.map((h, i) => (
                <li key={`${h.clave}-${i}`} className="mb-4 ml-5 last:mb-0" data-testid={`evento-${h.clave}`} data-pendiente={h.pendiente ? "true" : "false"}>
                  <span
                    className={`absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white dark:ring-slate-800 ${
                      h.pendiente ? "bg-amber-400" : h.clave === "trabajo_cancelado" || h.clave === "trabajo_no_aprobado" ? "bg-rose-500" : "bg-emerald-500"
                    }`}
                    aria-hidden="true"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">{h.titulo}</span>
                    {h.modo && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${COLOR_DEL_MODO[h.modo]}`}>{ROTULO_DEL_MODO[h.modo]}</span>}
                  </div>
                  <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{h.texto}</p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{h.cuando ? cuando(h.cuando) : h.pendiente ? "Todavía no pasó" : "Sin fecha registrada"}</p>
                </li>
              ))}
            </ol>
          </div>

          {children}
        </div>
      </Transicion>
    </section>
  );
}
