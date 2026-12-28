import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { FileText, Loader2, LogOut } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import { cambioVigente } from "../../../shared/legal/cambiosDePoliticas";
import { VERSION_DE_LOS_TERMINOS } from "../../../shared/legal/version";

/** A dónde volver: solo un camino interno, nunca otra página (evita mandar afuera con un enlace armado). */
const destinoSeguro = (volver: string | null): string => (volver && volver.startsWith("/") && !volver.startsWith("//") ? volver : "/");

const FECHA = new Date(`${VERSION_DE_LOS_TERMINOS}T12:00:00`).toLocaleDateString("es-AR", { day: "numeric", month: "long", year: "numeric" });

/**
 * Spec 009, T27 (R5): la pantalla que bloquea hasta aceptar la versión vigente de los Términos. Muestra qué cambió (el último cambio de las políticas),
 * deja leer el texto completo y cerrar sesión. Al aceptar vuelve a donde iba.
 */
export default function AceptarTerminos() {
  const { user, isAuthenticated, isLoading, logout, refreshUser } = useAuth() as any;
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const volver = destinoSeguro(params.get("volver"));
  const [acepto, setAcepto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cambio = cambioVigente();

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) navigate("/login", { replace: true });
    else if (user && user.debeAceptarTerminos === false) navigate(volver, { replace: true });
  }, [isLoading, isAuthenticated, user, navigate, volver]);

  const aceptar = async () => {
    setEnviando(true);
    setError(null);
    try {
      const r = await fetch("/api/auth/aceptar-terminos", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: VERSION_DE_LOS_TERMINOS }),
      });
      const datos = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(datos?.message || "No pudimos guardar tu aceptación. Probá de nuevo en un momento.");
      await refreshUser();
      navigate(volver, { replace: true });
    } catch (e: any) {
      setError(e?.message || "No pudimos guardar tu aceptación. Probá de nuevo en un momento.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-marca-fondo p-4 dark:bg-slate-900">
      <main className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-800" data-testid="aceptar-terminos">
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">
          <FileText className="h-6 w-6 shrink-0 text-sky-600" aria-hidden="true" />
          Actualizamos los Términos y Condiciones
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Para seguir usando DOAPP, leé qué cambió y aceptá la versión vigente desde el {FECHA}.
        </p>

        <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">{cambio.titulo}</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-slate-700 dark:text-slate-200">
          {cambio.puntos.map((p) => <li key={p}>{p}</li>)}
        </ul>
        <Link to={cambio.enlace} className="mt-3 inline-block text-sm font-medium text-sky-700 underline dark:text-sky-300">
          Leer los Términos y Condiciones completos
        </Link>

        <label htmlFor="acepto-terminos" className="mt-5 flex cursor-pointer items-start gap-2 text-sm text-slate-800 dark:text-slate-100">
          <input id="acepto-terminos" type="checkbox" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-400" />
          <span>Leí y acepto los Términos y Condiciones vigentes desde el {FECHA}.</span>
        </label>

        {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">{error}</p>}

        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" onClick={() => { void aceptar(); }} disabled={!acepto || enviando}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50">
            {enviando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Aceptar y seguir
          </button>
          <button type="button" onClick={() => logout()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 dark:border-slate-600 dark:text-slate-200">
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Cerrar sesión
          </button>
        </div>
      </main>
    </div>
  );
}
