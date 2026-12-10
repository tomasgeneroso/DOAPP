import { useId, useState } from "react";
import { ChevronDown, MapPin } from "lucide-react";
import Transicion from "../ui/Transicion";
import InfoIcono from "../ui/InfoIcono";
import { FICHA, FICHA_CABECERA, FICHA_CUERPO, FICHA_FLECHA, FICHA_ICONO, FICHA_RESUMEN } from "./estiloDeFicha";

/**
 * «Dónde trabaja» en el perfil (pedido del dueño, 2026-11-19; desplegable desde el 2026-12-10: «"Dónde trabaja" debe ser desplegable»). Nace cerrado con un resumen
 * (la primera zona y cuántas más) y abierto cuenta dónde puede trabajar la persona. El aviso de que se puede consultar por otra zona («¿Tu trabajo es en otra
 * zona? Escribile…») ya no ocupa un renglón: va en el botoncito «i» (`AYUDAS['Dónde trabaja']`), que abre al pasar el mouse, al enfocar con el teclado o al tocar.
 *
 * Solo recibe lo que el servidor ya publica del perfil: la ciudad, los nombres de las zonas (sin el dibujo) y el radio.
 */
export default function DondeTrabajaDelPerfil({
  nombre,
  ciudad,
  zonas,
  radioKm,
}: {
  nombre?: string | null;
  ciudad?: string | null;
  zonas?: Array<{ name: string; enMapa?: boolean }> | null;
  radioKm?: number | null;
}) {
  const [abierto, setAbierto] = useState(false);
  const idDelDetalle = useId();
  const lugares = [ciudad, ...(zonas || []).map((z) => z.name)].filter((x): x is string => !!x);
  const radio = radioKm && radioKm > 0 ? radioKm : null;
  if (lugares.length === 0 && !radio) return null;
  const resumen = [lugares.length > 0 ? `${lugares[0]}${lugares.length > 1 ? ` y ${lugares.length - 1} más` : ""}` : "", radio ? `hasta ${radio} km` : ""].filter(Boolean).join(" · ");
  const algunaEnMapa = (zonas || []).some((z) => z.enMapa);
  return (
    <section className={`mt-1 ${FICHA}`} aria-label="Dónde trabaja" data-testid="donde-trabaja">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        aria-controls={idDelDetalle}
        className={FICHA_CABECERA}
        data-testid="abrir-donde-trabaja"
      >
        <span className={FICHA_ICONO}>
          <MapPin className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          Dónde trabaja
          {resumen && <span className={`ml-2 ${FICHA_RESUMEN}`}>· {resumen}</span>}
        </span>
        <ChevronDown className={`${FICHA_FLECHA} ${abierto ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      <Transicion mostrar={abierto}>
        {abierto && (
          <div id={idDelDetalle} className={`${FICHA_CUERPO} text-sm leading-relaxed text-slate-600 dark:text-slate-300`}>
            <p>
              {nombre?.split(" ")[0] || "Esta persona"} puede trabajar en <strong className="text-slate-800 dark:text-slate-100">{lugares.join(", ") || "su zona"}</strong>
              {radio ? <> y hasta <strong className="text-slate-800 dark:text-slate-100">{radio} km</strong> a la redonda de su domicilio</> : null}.
              {algunaEnMapa ? " Algunas zonas las marcó en un mapa." : ""}
              <InfoIcono ayuda="Dónde trabaja" className="ml-1" />
            </p>
          </div>
        )}
      </Transicion>
    </section>
  );
}
