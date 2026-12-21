import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";

const API_URL = import.meta.env.VITE_API_URL || "/api";

interface Duplicada {
  jobId: string;
  pagoId: string | null;
  excedente: number;
  estado: "corregida" | "ya_corregida" | "vista_previa" | "no_se_pudo";
  devoluciones: number;
  titulo: string | null;
  userId: string;
  email: string | null;
  saldo: number;
}

const pesos = (n: number) => `$${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Publicaciones que devolvieron su plata al saldo más de una vez por el mismo pago (invariante 9). Corregir deja la primera devolución y
 * descuenta el resto del saldo, con un asiento de ajuste y rastro en la auditoría. Solo owner y admin (el servidor lo vuelve a controlar).
 */
export default function DevolucionesDuplicadas({ token, alCorregir }: { token: string | null; alCorregir?: () => void }) {
  const [lista, setLista] = useState<Duplicada[] | null>(null);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);

  const clave = (d: Duplicada) => `${d.jobId}|${d.pagoId ?? ""}`;

  const cargar = useCallback(async () => {
    const res = await fetch(`${API_URL}/admin/hubs/devoluciones-duplicadas`, { headers: { Authorization: `Bearer ${token}` } });
    const d = await res.json().catch(() => ({}));
    setLista(d.success ? d.data : []);
  }, [token]);

  useEffect(() => { void cargar(); }, [cargar]);

  const corregir = async (d: Duplicada) => {
    setTrabajando(clave(d));
    setMensaje(null);
    try {
      const res = await fetch(`${API_URL}/admin/hubs/devoluciones-duplicadas/corregir`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ jobId: d.jobId, pagoId: d.pagoId }),
      });
      const r = await res.json().catch(() => ({}));
      setMensaje(r.success
        ? { tipo: "ok", texto: `Corregida: se descontaron ${pesos(d.excedente)} del saldo de ${d.email}.` }
        : { tipo: "error", texto: r.message || "No se pudo corregir" });
    } finally {
      setTrabajando(null);
      setConfirmando(null);
      await cargar();
      alCorregir?.();
    }
  };

  if (!lista) return null;
  const pendientes = lista.filter((d) => d.estado !== "ya_corregida");

  return (
    <section data-testid="devoluciones-duplicadas" className="rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
      <div className="border-b border-slate-200 p-4 dark:border-slate-700">
        <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Devoluciones duplicadas</h2>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
          Publicaciones que devolvieron su plata al saldo más de una vez por el mismo pago. Corregir deja la primera devolución y descuenta el
          resto del saldo del cliente; queda en su libro y en la auditoría con tu nombre.
        </p>
      </div>
      {mensaje && (
        <p role="status" className={`px-4 pt-3 text-sm ${mensaje.tipo === "ok" ? "text-emerald-700 dark:text-emerald-300" : "text-red-600 dark:text-red-400"}`}>{mensaje.texto}</p>
      )}
      {pendientes.length === 0 ? (
        <p className="p-4 text-sm text-emerald-700 dark:text-emerald-300">No hay devoluciones duplicadas para corregir.</p>
      ) : (
        <ul className="divide-y divide-slate-200 dark:divide-slate-700">
          {pendientes.map((d) => (
            <li key={clave(d)} className="flex flex-wrap items-start gap-3 p-3 text-sm" data-testid={`duplicada-${d.jobId}`}>
              <div className="min-w-0 flex-1">
                <div className="font-medium text-slate-800 dark:text-slate-100">«{d.titulo}» · {d.email}</div>
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  {d.devoluciones} devoluciones del mismo pago · de más: {pesos(d.excedente)} · saldo actual: {pesos(d.saldo)}
                  {d.saldo < d.excedente && " · el saldo no alcanza: hay que resolverlo a mano"}
                </div>
                <Link to={`/admin/jobs/${d.jobId}/expediente`} className="text-xs text-sky-600 hover:underline dark:text-sky-400">expediente de la publicación</Link>
              </div>
              {confirmando === clave(d) ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-slate-700 dark:text-slate-200">¿Descontar {pesos(d.excedente)} del saldo de {d.email}?</span>
                  <button
                    onClick={() => corregir(d)}
                    disabled={trabajando !== null}
                    className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                  >
                    {trabajando === clave(d) && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Sí, descontar
                  </button>
                  <button onClick={() => setConfirmando(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-600 dark:text-slate-200">Cancelar</button>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmando(clave(d))}
                  disabled={d.saldo < d.excedente}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  Corregir
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
