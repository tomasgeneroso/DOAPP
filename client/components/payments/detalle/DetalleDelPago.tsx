import { Link } from "react-router-dom";
import { ArrowRight, Upload } from "lucide-react";
import Dato from "../../ui/Dato";
import Insignia from "../../ui/Insignia";
import RegistroDeMercadoPago from "./RegistroDeMercadoPago";
import CambioDeMonto from "./CambioDeMonto";
import PlazosDeLaGarantia from "./PlazosDeLaGarantia";
import DetallesDelPago from "../../jobs/DetallesDelPago";
import { fechaYHoraCorta } from "./fecha";
import { pesosArgentinos } from "../../../../shared/pagos/pesos";
import type { DetalleDelPago as Detalle } from "../../../../shared/pagos/detalleDelPago";

/**
 * El detalle de UN pago, cualquiera (pedido del dueño, 2026-12-23): qué es, en qué está, cuánto, por qué medio, a quién y a dónde ir. Usa las
 * mismas piezas que los «Detalles del pago» de la ficha de un trabajo (`Dato`, `Insignia`, `RegistroDeMercadoPago`); si es el pago de una
 * publicación, debajo van esos mismos detalles, abiertos, con su historia.
 */
export default function DetalleDelPago({ detalle }: { detalle: Detalle }) {
  const d = detalle;
  return (
    <div className="space-y-4" data-testid="detalle-del-pago">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400" data-testid="detalle-tipo">{d.tipo}</p>
            <h1 className="mt-0.5 text-xl font-bold text-slate-900 dark:text-white">{d.titulo}</h1>
            <div className="mt-2">
              <Insignia tono={d.estado.tono} testid="detalle-estado">{d.estado.rotulo}</Insignia>
            </div>
          </div>
          <p className={`text-2xl font-bold ${d.rol === "recibiste" ? "text-emerald-600 dark:text-emerald-400" : "text-slate-900 dark:text-white"}`} data-testid="detalle-monto">
            {d.rol === "recibiste" ? "+" : ""}{pesosArgentinos(d.monto)} <span className="text-sm font-medium text-slate-500">{d.moneda}</span>
          </p>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
          <Dato rotulo="Fecha" valor={fechaYHoraCorta(d.fecha)} />
          {d.aprobadoEl && <Dato rotulo="Acreditado" valor={fechaYHoraCorta(d.aprobadoEl)} />}
          {d.metodo && <Dato rotulo="Medio de pago" valor={d.metodo} testid="detalle-metodo" />}
          {d.contraparte && <Dato rotulo={d.rol === "recibiste" ? "Te pagó" : "Pagaste a"} valor={d.contraparte} testid="detalle-contraparte" />}
          {d.comision !== null && <Dato rotulo="Comisión de DOAPP incluida" valor={pesosArgentinos(d.comision)} />}
        </div>

        {d.cambioDeMonto && (
          <div className="mt-4">
            <CambioDeMonto cambio={d.cambioDeMonto} />
          </div>
        )}

        {d.plazos && (
          <div className="mt-4">
            <PlazosDeLaGarantia plazos={d.plazos} />
          </div>
        )}

        {(d.relacion || d.comprobante) && (
          <div className="mt-5 flex flex-wrap gap-2">
            {d.comprobante && (
              <Link to={d.comprobante.ruta} className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-700" data-testid="detalle-subir-comprobante">
                <Upload className="h-4 w-4" aria-hidden="true" /> Subir el comprobante
              </Link>
            )}
            {d.relacion && (
              <Link to={d.relacion.ruta} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700" data-testid="detalle-relacion">
                {d.relacion.rotulo} <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
          </div>
        )}
      </section>

      {d.publicacion ? <DetallesDelPago detalle={d.publicacion} abiertoAlInicio /> : d.registroMp && <RegistroDeMercadoPago r={d.registroMp} />}
    </div>
  );
}
