import { useId, useState, type ReactNode } from "react";
import { ChevronDown, ShieldCheck, Receipt } from "lucide-react";
import Transicion from "../ui/Transicion";
import Dato from "../ui/Dato";
import RegistroDeMercadoPago from "../payments/detalle/RegistroDeMercadoPago";
import ComprobanteOpcional from "../payments/detalle/ComprobanteOpcional";
import PartesDelCobro from "../payments/detalle/PartesDelCobro";
import HistoriaDelPago from "../payments/detalle/HistoriaDelPago";
import { pesosArgentinos } from "../../../shared/pagos/pesos";
import type { DetalleDelPagoDeLaPublicacion } from "../../../shared/pagos/detalleDelPagoDeLaPublicacion";

/**
 * «Detalles del pago» de una publicación, plegable. Lo ve el equipo (con más cosas adentro: comprobante y enlaces, por `children`) y la persona que publicó el
 * trabajo. Dice cuándo se aprobó el pago y cuándo el trabajo, y si fue automático o lo hizo una persona del equipo.
 */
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
          {`${detalle.estadoDelPago} · ${pesosArgentinos(detalle.monto)}`}
        </span>
        <ChevronDown className={`h-5 w-5 text-slate-500 transition-transform ${abierto ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>

      <Transicion mostrar={abierto}>
        <div id={idDelPanel} className="space-y-4 px-5 pb-5">
          <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
            <Dato rotulo="Estado del pago" valor={detalle.estadoDelPago} />
            <Dato rotulo="Monto" valor={`${pesosArgentinos(detalle.monto)} ARS`} />
            <Dato rotulo="Comisión de DOAPP (importe)" valor={pesosArgentinos(detalle.comision)} testid="dato-comision" />
            <Dato rotulo="Tasa de comisión" valor={`${detalle.tasaDeComision.toFixed(1)} %`} testid="dato-tasa" />
            <PartesDelCobro partes={detalle.partes ?? []} className="sm:col-span-2" />
            {detalle.metodo && <Dato rotulo="Método de pago" valor={detalle.metodo} testid="dato-metodo" />}
            {/* Pagado con saldo: cuánto había antes de pagar y cuánto quedó (pedido del dueño, 2026-12-05) */}
            {detalle.pagadoConSaldo && detalle.saldo && (
              <>
                <Dato rotulo="Saldo antes de pagar" valor={pesosArgentinos(detalle.saldo.antes)} testid="dato-saldo-antes" />
                <Dato rotulo="Se descontó" valor={`−${pesosArgentinos(detalle.saldo.descontado)}`} testid="dato-saldo-descontado" />
                <Dato rotulo="Saldo después de pagar" valor={pesosArgentinos(detalle.saldo.despues)} testid="dato-saldo-despues" />
              </>
            )}
            {detalle.pagador && <Dato rotulo="Pagó" valor={detalle.pagador} />}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            La <strong>comisión</strong> es el importe en pesos que cobra DOAPP; la <strong>tasa</strong> es el porcentaje del precio con el que se calculó ese importe. Si la tasa es 0 %, no se cobró comisión.
          </p>

          {detalle.registroMp && <RegistroDeMercadoPago r={detalle.registroMp} />}
          {!paraEquipo && detalle.admiteComprobanteOpcional && detalle.pagoId && <ComprobanteOpcional pagoId={detalle.pagoId} />}

          <HistoriaDelPago historia={detalle.historia} />

          {children}
        </div>
      </Transicion>
    </section>
  );
}
