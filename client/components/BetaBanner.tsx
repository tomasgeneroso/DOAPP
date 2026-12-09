import { useState } from "react";
import { Link } from "react-router-dom";
import { Rocket, PartyPopper, ChevronDown } from "lucide-react";
import { formatBetaEnd, usePlatformPhase } from "@/hooks/usePlatformPhase";
import { BETA_POST_SLUG } from "../../shared/content/betaPost";
import { COMMISSION_RATES, MEMBERSHIP_PRICES_EUR } from "../../shared/constants/membershipPricing";
import { POLITICAS } from "../../shared/constants/policies";

/**
 * Standing notice that the platform is in its beta phase.
 *
 * Not dismissible on purpose (se puede PLEGAR, no cerrar: el título con la promesa queda a la vista). The beta is why people pay no commission and get
 * the PRO membership's features, and it ends on a fixed date — so the offer and its expiry have to
 * travel together. A banner someone closed in week one is exactly how a
 * scheduled price change turns into a broken promise.
 *
 * Reads `platform` off the user payload, so there is no extra request and no
 * screen can render pricing without it.
 */
export default function BetaBanner() {
  // usePlatformPhase, not the user object: the banner has to render for
  // visitors too. Someone deciding whether to sign up is exactly who the
  // "no cobramos comisión" line is for, and they have no session yet.
  const { phase: platform } = usePlatformPhase();
  // El «ahora» se toma una vez al montar (llamar a Date.now() en el render hace que el resultado cambie entre dibujos).
  const [ahora] = useState(() => Date.now());
  // Plegable (pedido del dueño, 2026-11-12): el título queda siempre a la vista (la promesa y su fecha no desaparecen), el detalle se pliega.
  // Se recuerda en este navegador; sin almacenamiento, arranca desplegado.
  // En pantallas angostas (sin preferencia guardada) arranca plegado: el título con la promesa sigue a la vista, pero el
  // detalle ya no empuja el contenido debajo del primer pantallazo (informe UX 2026-12-05, hallazgo 4).
  const [plegado, setPlegado] = useState(() => {
    try {
      const guardado = localStorage.getItem("doapp:beta-banner-plegado");
      if (guardado !== null) return guardado === "1";
    } catch {
      /* sin almacenamiento */
    }
    try {
      return typeof window !== "undefined" && window.matchMedia?.("(max-width: 639px)").matches === true;
    } catch {
      return false;
    }
  });
  const alternar = () => {
    setPlegado((p) => {
      try {
        localStorage.setItem("doapp:beta-banner-plegado", p ? "0" : "1");
      } catch {
        /* sin almacenamiento */
      }
      return !p;
    });
  };

  // Out of beta: announce it for a while instead of the banner simply
  // vanishing. The free period was stated loudly, so its end has to be too —
  // a price change nobody was told about is the same as a broken promise.
  // LAUNCH_NOTICE_DAYS keeps it from becoming permanent furniture.
  const LAUNCH_NOTICE_DAYS = 30;
  if (!platform?.isBeta) {
    // Prefer the moment the owner actually flipped it; fall back to the
    // scheduled end for the case where the beta simply expired on its own.
    const ref = platform?.phaseChangedAt || platform?.betaEndsAt;
    const endedAt = ref ? new Date(ref).getTime() : 0;
    const daysSince = endedAt ? (ahora - endedAt) / 86_400_000 : Infinity;
    if (!endedAt || daysSince > LAUNCH_NOTICE_DAYS || daysSince < 0) return null;
    return (
      <div className="bg-emerald-50 dark:bg-emerald-900/20 border-b border-emerald-200 dark:border-emerald-800">
        <div className="container mx-auto px-4 py-2 flex items-start gap-2 text-xs sm:text-sm text-emerald-900 dark:text-emerald-200">
          <PartyPopper className="h-4 w-4 mt-0.5 flex-shrink-0 text-emerald-600 dark:text-emerald-400" />
          <p>
            <strong className="font-semibold">DOAPP salió de la beta.</strong>{" "}
            Ya estamos en la versión estable: desde ahora se cobra una comisión a cargo del cliente
            del {COMMISSION_RATES.free}% en el plan gratuito y del {COMMISSION_RATES.pro}% con PRO, que suma un contrato libre de
            comisión por mes. La membresía PRO (€{MEMBERSHIP_PRICES_EUR.pro} por mes) está a la venta. Las primeras{" "}
            {POLITICAS.PRIMEROS_USUARIOS_CON_CONTRATOS_LIBRES.toLocaleString("es-AR")} personas que completaron el registro ya tienen
            su mes de PRO gratis y su contrato sin comisión. Gracias por haber sido parte de la prueba.
          </p>
        </div>
      </div>
    );
  }

  const endsAt = formatBetaEnd(platform.betaEndsAt);

  return (
    <div className="bg-amber-50 dark:bg-amber-900/20 border-b border-amber-200 dark:border-amber-800">
      <div className="container mx-auto px-4 py-2 flex items-start gap-2 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
        <Rocket className="h-4 w-4 mt-0.5 flex-shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="flex-1 min-w-0">
          <button
            type="button"
            onClick={alternar}
            aria-expanded={!plegado}
            aria-controls="detalle-de-la-beta"
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <strong className="font-semibold">Estás en la beta de DOAPP.</strong>
            <span className="flex items-center gap-1 text-amber-700 dark:text-amber-300">
              <span className="hidden sm:inline">{plegado ? "Ver detalle" : "Ocultar"}</span>
              <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${plegado ? "" : "rotate-180"}`} aria-hidden="true" />
            </span>
          </button>
          <div
            id="detalle-de-la-beta"
            className={`grid transition-all duration-200 ease-out ${plegado ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100"}`}
            aria-hidden={plegado}
          >
            <div className="overflow-hidden">
              <p>
                No cobramos comisión por los contratos. Todas las cuentas tienen las funciones de la
                membresía <strong className="font-semibold">PRO</strong> disponibles
                para que las pruebes. La versión beta está disponible hasta el{" "}
                <strong className="font-semibold">{endsAt}</strong>
                {typeof platform.betaDaysLeft === "number" && platform.betaDaysLeft > 0
                  ? ` (faltan ${platform.betaDaysLeft} días)`
                  : ""}
                ; luego se cobra la comisión y la membresía PRO pasa a ser paga.{" "}
                {/* The banner states the offer; the article states its limits. Anyone
                    deciding based on "gratis" deserves one click to the detail. */}
                <Link
                  to={`/blog/${BETA_POST_SLUG}`}
                  tabIndex={plegado ? -1 : 0}
                  className="underline font-semibold hover:no-underline"
                >
                  Para más info hacé clic acá
                </Link>
                .
              </p>
              {/* El beneficio de lanzamiento vive en este aviso (pedido del dueño, 2026-12-08: antes estaba en la portada) y dice CUÁNDO se usa: en la beta no hay
                  comisión que eximir y todas las cuentas ya tienen PRO, así que el mes de PRO empieza con la versión estable (`correrElProDeLanzamientoAlLanzamiento`). */}
              <p className="mt-1" data-testid="beneficio-de-lanzamiento">
                Las primeras {POLITICAS.PRIMEROS_USUARIOS_CON_CONTRATOS_LIBRES.toLocaleString("es-AR")} personas que completan el registro
                reciben además <strong className="font-semibold">{POLITICAS.CONTRATOS_LIBRES_DE_LANZAMIENTO} contrato sin comisión</strong> (una sola vez)
                y <strong className="font-semibold">{POLITICAS.MESES_DE_PRO_DE_LANZAMIENTO} mes de PRO gratis</strong>, para usar a partir del fin de la
                beta: el mes de PRO empieza ese día.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
