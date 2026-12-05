import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronUp, History } from "lucide-react";
import Transicion from "../ui/Transicion";
import { useAuth } from "../../hooks/useAuth";
import { useEventoEnVivo } from "../../hooks/useSocket";
import { COLOR_DEL_ESTADO, PedidoPendiente, cuando } from "./CambiosDeTareas";
import { ROTULO_DEL_ESTADO_DEL_CAMBIO, avanceDelPedido, type ModoDeCambio } from "../../../shared/jobs/cambiosDeTareas";
import { fraseDelCambioDelTrabajo, lineasDelCambioDelTrabajo, type CambioDelTrabajo } from "../../../shared/jobs/cambiosDelTrabajo";

/**
 * Cambiar el trabajo con alguien elegido (pedido del dueño, 2026-12-03): el pedido que espera respuesta (con los botones que le tocan a cada persona) y la cronología de todos los pedidos
 * en un desplegable, para quien contrató y las personas elegidas. La regla está en `shared/jobs/cambiosDelTrabajo.ts`; acá solo se muestra lo que contesta el servidor.
 * `alCambiar` avisa a la pantalla del trabajo que algo se aplicó, para que vuelva a pedir el trabajo.
 */
function EntradaDelHistorial({ c }: { c: CambioDelTrabajo }) {
  const [abierta, setAbierta] = useState(false);
  const lineas = lineasDelCambioDelTrabajo(c);
  const hayMas = lineas.length > 0 || c.respuestas.length > 0 || c.estado === "pending";
  return (
    <li className="relative pl-5" data-testid="cambio-del-trabajo" data-estado={c.estado}>
      <span className="absolute left-0 top-2 h-2.5 w-2.5 -translate-x-[5px] rounded-full bg-slate-400 ring-2 ring-white dark:bg-slate-500 dark:ring-slate-800" aria-hidden="true" />
      <button type="button" onClick={() => setAbierta((v) => !v)} disabled={!hayMas} aria-expanded={abierta} className="flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50 disabled:cursor-default disabled:hover:bg-transparent dark:hover:bg-slate-700/40">
        <span className="min-w-0">
          <span className="block text-xs text-slate-500 dark:text-slate-400">{cuando(c.el)}</span>
          <span className="block text-sm text-slate-900 dark:text-white">{fraseDelCambioDelTrabajo(c)}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${COLOR_DEL_ESTADO[c.estado]}`} data-testid="estado-del-cambio">{ROTULO_DEL_ESTADO_DEL_CAMBIO[c.estado]}</span>
          {hayMas && (abierta ? <ChevronUp className="h-4 w-4 text-slate-400" aria-hidden="true" /> : <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />)}
        </span>
      </button>
      <Transicion mostrar={abierta && hayMas}>
        {abierta && hayMas && (
          <div className="space-y-1 px-2 pb-2 text-sm text-slate-700 dark:text-slate-300" data-testid="detalle-del-cambio">
            {lineas.map((l) => (
              <p key={l}>{l}</p>
            ))}
            {c.respuestas.map((r) => (
              <p key={r.id}>
                {r.nombre} {r.acepta ? "aceptó" : "rechazó"} el {cuando(r.el)}
                {r.motivo ? `: «${r.motivo}»` : ""}
              </p>
            ))}
            {c.estado === "pending" && <p>{avanceDelPedido(c)}</p>}
          </div>
        )}
      </Transicion>
    </li>
  );
}

/** La cronología de los pedidos de cambio del trabajo, de lo más viejo a lo más nuevo, en un desplegable. Sin pedidos no se dibuja. */
export function HistorialDeCambiosDelTrabajo({ cambios, testid = "historial-de-cambios-del-trabajo", abiertoAlInicio = false }: { cambios: CambioDelTrabajo[]; testid?: string; abiertoAlInicio?: boolean }) {
  const [abierto, setAbierto] = useState(abiertoAlInicio);
  if (cambios.length === 0) return null;
  return (
    <section className="mt-3 rounded-lg border border-slate-200 dark:border-slate-700" data-testid={testid} aria-label="Historial de cambios del trabajo">
      <button type="button" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto} className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-700/40" data-testid="abrir-historial-de-cambios-del-trabajo">
        <span className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
          <History className="h-4 w-4 text-slate-500" aria-hidden="true" /> Historial de cambios del trabajo
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300">{cambios.length}</span>
        </span>
        {abierto ? <ChevronUp className="h-4 w-4 text-slate-400" aria-hidden="true" /> : <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />}
      </button>
      <Transicion mostrar={abierto}>
        {abierto && (
          <ol className="ml-4 space-y-1 border-l border-slate-200 px-2 pb-3 pt-1 dark:border-slate-700" data-testid="lista-de-cambios-del-trabajo">
            {cambios.map((c) => (
              <EntradaDelHistorial key={c.id} c={c} />
            ))}
          </ol>
        )}
      </Transicion>
    </section>
  );
}

interface Props {
  jobId: string;
  /** Se llama cuando un pedido se aplicó o cambió de estado: la pantalla del trabajo vuelve a pedir lo suyo. */
  alCambiar?: () => void;
}

export default function CambiosDelTrabajo({ jobId, alCambiar }: Props) {
  const { user, token } = useAuth();
  const yoId = user?.id ? String(user.id) : undefined;
  const [cambios, setCambios] = useState<CambioDelTrabajo[]>([]);
  const [modo, setModo] = useState<ModoDeCambio | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await fetch(`/api/jobs/${jobId}/cambios`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) {
        // 403: quien mira no es parte del trabajo (no ve este bloque). Cualquier otra falla se dice.
        if (r.status !== 403 && r.status !== 404) setError("No se pudieron cargar los cambios del trabajo.");
        return;
      }
      const data = await r.json();
      if (data.success) {
        setCambios(Array.isArray(data.cambios) ? data.cambios : []);
        setModo(data.modoDeCambio ?? null);
        setError(null);
      }
    } catch {
      setError("No se pudieron cargar los cambios del trabajo.");
    }
  }, [jobId, token]);

  useEffect(() => {
    void cargar();
  }, [cargar]);
  useEventoEnVivo(["job:updated", "socket:reconectado"], () => void cargar());

  const alRecibirRespuesta = (data: any) => {
    if (data.success) {
      setCambios(Array.isArray(data.cambios) ? data.cambios : []);
      setModo(data.modoDeCambio ?? modo);
      setAviso(data.message || null);
      alCambiar?.();
    } else {
      setError(data.message || "No se pudo completar la acción.");
      void cargar();
    }
  };

  const responder = async (c: CambioDelTrabajo, acepta: boolean, motivo?: string) => {
    setOcupado(true);
    setError(null);
    setAviso(null);
    try {
      const r = await fetch(`/api/jobs/${jobId}/cambios/${c.id}/responder`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ acepta, motivo }) });
      alRecibirRespuesta(await r.json());
    } catch (err: any) {
      setError(err.message || "No se pudo enviar tu respuesta.");
    } finally {
      setOcupado(false);
    }
  };

  const retirar = async (c: CambioDelTrabajo) => {
    setOcupado(true);
    setError(null);
    setAviso(null);
    try {
      const r = await fetch(`/api/jobs/${jobId}/cambios/${c.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
      alRecibirRespuesta(await r.json());
    } catch (err: any) {
      setError(err.message || "No se pudo retirar el pedido.");
    } finally {
      setOcupado(false);
    }
  };

  const pendiente = cambios.find((c) => c.estado === "pending");
  if (!pendiente && cambios.length === 0 && !error && !aviso) return null;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800" data-testid="cambios-del-trabajo" aria-label="Cambios del trabajo">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Cambios del trabajo</h3>
      <Transicion mostrar={!!aviso}>
        {aviso && <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-200" role="status" data-testid="aviso-de-cambios-del-trabajo">{aviso}</p>}
      </Transicion>
      <Transicion mostrar={!!error}>
        {error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-200" role="alert" data-testid="error-de-cambios-del-trabajo">{error}</p>}
      </Transicion>
      {pendiente && (
        <PedidoPendiente
          pedido={pendiente}
          frase={fraseDelCambioDelTrabajo(pendiente)}
          lineas={lineasDelCambioDelTrabajo(pendiente)}
          avance={avanceDelPedido(pendiente)}
          leyenda="hasta que todas las personas elegidas lo acepten, el trabajo queda como está."
          etiqueta="Pedido de cambio del trabajo"
          advertir={pendiente.deben.some((d) => d.id === yoId)}
          yoId={yoId}
          ocupado={ocupado}
          onResponder={(acepta, motivo) => void responder(pendiente, acepta, motivo)}
          onRetirar={() => void retirar(pendiente)}
        />
      )}
      {!pendiente && modo === "cerrado" && cambios.length > 0 && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">El trabajo ya no admite cambios.</p>}
      <HistorialDeCambiosDelTrabajo cambios={cambios} />
    </section>
  );
}
