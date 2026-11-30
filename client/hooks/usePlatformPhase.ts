import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";

export interface PhaseInfo {
  phase: "beta" | "live";
  isBeta: boolean;
  betaEndsAt: string;
  betaDaysLeft: number;
  /** When the owner actually flipped the switch, if they did. */
  phaseChangedAt?: string | null;
  /** Solo en el dato público: si la verificación de identidad (módulo del panel) está encendida. Con sesión viene en `user.capabilities`. */
  verificacionConDidit?: boolean;
}

/**
 * Si DOAPP está comprobando identidades ahora (módulo `identity:didit` del panel). Todo texto que prometa «verificado» depende de esto: DOAPP promete solo lo que
 * hace, y el texto vuelve solo el día que la verificación se enciende. Mientras no se sabe, se responde que no.
 */
export function useVerificacionEncendida(): boolean {
  const { user } = useAuth() as any;
  const { phase } = usePlatformPhase();
  return user?.capabilities?.verificacionConDidit === true || phase?.verificacionConDidit === true;
}

/**
 * The platform phase, wherever you are.
 *
 * Prefers the value already on the user payload — most screens have it and it
 * costs nothing. Falls back to the public endpoint for the screens that need
 * it before there is a session: the registration confirmation and onboarding
 * both announce the beta, and neither has a logged-in user to read.
 */
export function usePlatformPhase(): { phase: PhaseInfo | null; loading: boolean } {
  const { user } = useAuth() as any;
  const fromUser: PhaseInfo | undefined = user?.platform;

  const [pedida, setPedida] = useState<PhaseInfo | null>(null);
  const [terminado, setTerminado] = useState(false);

  useEffect(() => {
    if (fromUser) return;

    let cancelled = false;
    fetch("/api/config/phase")
      .then((r) => r.json())
      .then((d) => { if (!cancelled && d.success) setPedida(d.data); })
      .catch(() => { /* no notice is better than a wrong one */ })
      .finally(() => { if (!cancelled) setTerminado(true); });
    return () => { cancelled = true; };
  }, [fromUser]);

  // Lo que ya viene en el usuario manda; si no, lo que se pidió.
  return { phase: fromUser ?? pedida, loading: !fromUser && !terminado };
}

/**
 * Formats the beta end date, pinned to Argentine time.
 *
 * The deadline is 31 Dec 2026 23:59 ART, which is 1 Jan 2027 in UTC. Without an
 * explicit timeZone the browser formats in its own, so anyone on UTC or in
 * Europe was shown "1 de enero de 2027" — a different end date than the one the
 * terms state, inside a commercial promise. The platform is Argentine and so is
 * the deadline, so everyone sees the Argentine date.
 */
export function formatBetaEnd(iso?: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("es-AR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "America/Argentina/Buenos_Aires",
  });
}
