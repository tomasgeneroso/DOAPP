import { useState } from "react";
import { Check, ChevronDown, ChevronUp, History, Loader2, X } from "lucide-react";
import Transicion from "../ui/Transicion";
import {
  ROTULO_DEL_ESTADO_DEL_CAMBIO,
  avanceDelPedido,
  fraseDelCambio,
  lineasDelCambio,
  type CambioDeTarea,
  type EstadoDelCambio,
} from "../../../shared/jobs/cambiosDeTareas";
import { ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR } from "../../../shared/jobs/revisarAntesDeAceptar";

/**
 * Cambiar o quitar una tarea con alguien elegido (pedido del dueño, 2026-12-03): el aviso de un pedido que espera respuesta y la cronología de todos los cambios (desplegable). La regla
 * está en `shared/jobs/cambiosDeTareas.ts`; acá solo se muestra lo que contesta el servidor. La cronología la ven quien contrató, quien trabaja y el equipo (en la ficha de la publicación).
 */
export const cuando = (iso: string) => new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export const COLOR_DEL_ESTADO: Record<EstadoDelCambio, string> = {
  pending: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200",
  applied: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200",
  rejected: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-200",
  cancelled: "bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300",
  direct: "bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-200",
  expired: "bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300",
};

/** Un pedido que espera respuesta, debajo de su tarea: quién lo pidió y qué, cómo va y los botones que le tocan a cada persona. */
export function PedidoDeCambio({
  cambio,
  yoId,
  ocupado,
  onResponder,
  onRetirar,
}: {
  cambio: CambioDeTarea;
  yoId?: string;
  ocupado: boolean;
  onResponder: (acepta: boolean, motivo?: string) => void;
  onRetirar: () => void;
}) {
  return (
    <PedidoPendiente
      pedido={cambio}
      frase={fraseDelCambio(cambio)}
      lineas={lineasDelCambio(cambio)}
      avance={avanceDelPedido(cambio)}
      leyenda="hasta que lo respondan, la tarea queda como está."
      etiqueta="Pedido de cambio de la tarea"
      advertir={cambio.quien.rol === "client"}
      yoId={yoId}
      ocupado={ocupado}
      onResponder={onResponder}
      onRetirar={onRetirar}
    />
  );
}

/** Lo que el bloque necesita saber de un pedido, sea de una tarea o del trabajo. */
export interface PedidoParaResponder {
  quien: { id: string; nombre: string };
  deben: Array<{ id: string; nombre: string }>;
  respuestas: Array<{ id: string }>;
  motivo?: string | null;
}

/**
 * El bloque de un pedido de cambio que espera respuesta (tarea o trabajo): la frase, lo que cambia, cómo va y los botones. A quien tiene que aceptar y trabaja se le muestra siempre la advertencia
 * de revisar el trabajo antes de aceptar (`advertir`).
 */
export function PedidoPendiente({
  pedido: cambio,
  frase,
  lineas,
  avance,
  leyenda,
  etiqueta,
  advertir,
  yoId,
  ocupado,
  onResponder,
  onRetirar,
}: {
  pedido: PedidoParaResponder;
  frase: string;
  lineas: string[];
  avance: string;
  leyenda: string;
  etiqueta: string;
  advertir: boolean;
  yoId?: string;
  ocupado: boolean;
  onResponder: (acepta: boolean, motivo?: string) => void;
  onRetirar: () => void;
}) {
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const leToca = !!yoId && cambio.deben.some((d) => d.id === yoId) && !cambio.respuestas.some((r) => r.id === yoId);
  const esMio = !!yoId && cambio.quien.id === yoId;
  const faltan = cambio.deben.filter((d) => !cambio.respuestas.some((r) => r.id === d.id)).map((d) => d.nombre);

  return (
    <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-100" data-testid="pedido-de-cambio" role="group" aria-label={etiqueta}>
      <p className="font-semibold">{frase}</p>
      {lineas.map((l) => (
        <p key={l} className="mt-0.5" data-testid="linea-del-pedido">{l}</p>
      ))}
      {cambio.motivo && <p className="mt-0.5">Motivo: {cambio.motivo}</p>}
      <p className="mt-1 text-xs opacity-80" data-testid="avance-del-pedido">{avance} · {leyenda}</p>

      {leToca && (
        <div className="mt-2 space-y-2">
          {advertir && (
            <p className="rounded-md bg-white/70 px-2 py-1 text-xs font-medium dark:bg-slate-900/40" data-testid="advertencia-revisar-antes-de-aceptar">{ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={ocupado} onClick={() => onResponder(true)} data-testid="aceptar-el-cambio" className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
              {ocupado ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" aria-hidden="true" />} Aceptar
            </button>
            <button type="button" disabled={ocupado} aria-expanded={rechazando} onClick={() => setRechazando((v) => !v)} data-testid="rechazar-el-cambio" className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/20">
              <X className="h-3.5 w-3.5" aria-hidden="true" /> Rechazar
            </button>
          </div>
          <Transicion mostrar={rechazando}>
            {rechazando && (
              <div className="flex flex-col gap-2 sm:flex-row">
                <input aria-label="Motivo del rechazo (opcional)" placeholder="Motivo (opcional)" value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white" data-testid="motivo-del-rechazo" />
                <button type="button" disabled={ocupado} onClick={() => onResponder(false, motivo.trim() || undefined)} data-testid="confirmar-el-rechazo" className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50">
                  Confirmar el rechazo
                </button>
              </div>
            )}
          </Transicion>
        </div>
      )}

      {!leToca && esMio && (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <p className="text-xs">Esperando la respuesta de {faltan.join(", ") || "la otra parte"}.</p>
          <button type="button" disabled={ocupado} onClick={onRetirar} data-testid="retirar-el-pedido" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700">
            Retirar el pedido
          </button>
        </div>
      )}
      {!leToca && !esMio && <p className="mt-2 text-xs">Esperando la respuesta de {faltan.join(", ") || "la otra parte"}.</p>}
    </div>
  );
}

function EntradaDelHistorial({ c }: { c: CambioDeTarea }) {
  const [abierta, setAbierta] = useState(false);
  const lineas = lineasDelCambio(c);
  const hayMas = lineas.length > 0 || !!c.motivo || c.respuestas.length > 0 || c.estado === "pending";
  return (
    <li className="relative pl-5" data-testid="cambio-de-tarea" data-estado={c.estado}>
      <span className="absolute left-0 top-2 h-2.5 w-2.5 -translate-x-[5px] rounded-full bg-slate-400 ring-2 ring-white dark:bg-slate-500 dark:ring-slate-800" aria-hidden="true" />
      <button type="button" onClick={() => setAbierta((v) => !v)} disabled={!hayMas} aria-expanded={abierta} className="flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50 disabled:cursor-default disabled:hover:bg-transparent dark:hover:bg-slate-700/40">
        <span className="min-w-0">
          <span className="block text-xs text-slate-500 dark:text-slate-400">{cuando(c.el)}</span>
          <span className="block text-sm text-slate-900 dark:text-white">{fraseDelCambio(c)}</span>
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
            {c.motivo && <p>Motivo: {c.motivo}</p>}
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

/** La cronología de los cambios de las tareas, de lo más viejo a lo más nuevo, en un desplegable. Cada cambio se despliega para ver qué cambió y quién respondió. */
export function HistorialDeCambios({ cambios, testid = "historial-de-cambios-de-tareas", abiertoAlInicio = false }: { cambios: CambioDeTarea[]; testid?: string; abiertoAlInicio?: boolean }) {
  const [abierto, setAbierto] = useState(abiertoAlInicio);
  if (cambios.length === 0) return null;
  return (
    <section className="mt-4 rounded-lg border border-slate-200 dark:border-slate-700" data-testid={testid} aria-label="Historial de cambios de las tareas">
      <button type="button" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto} className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-700/40" data-testid="abrir-historial-de-cambios">
        <span className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
          <History className="h-4 w-4 text-slate-500" aria-hidden="true" /> Historial de cambios de las tareas
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300">{cambios.length}</span>
        </span>
        {abierto ? <ChevronUp className="h-4 w-4 text-slate-400" aria-hidden="true" /> : <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />}
      </button>
      <Transicion mostrar={abierto}>
        {abierto && (
          <ol className="ml-4 space-y-1 border-l border-slate-200 px-2 pb-3 pt-1 dark:border-slate-700" data-testid="lista-de-cambios-de-tareas">
            {cambios.map((c) => (
              <EntradaDelHistorial key={c.id} c={c} />
            ))}
          </ol>
        )}
      </Transicion>
    </section>
  );
}
