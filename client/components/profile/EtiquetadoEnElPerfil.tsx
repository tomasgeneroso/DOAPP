import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Briefcase, FileText, Loader2 } from "lucide-react";
import { getImageUrl } from "../../utils/imageUrl";

interface PublicacionEtiquetada {
  id: string;
  title: string;
  description: string;
  image: string | null;
  createdAt: string;
  author: { id: string; name: string; avatar: string | null } | null;
  trabajo: { id: string; title: string; status: string } | null;
}

const ESTADO_DEL_TRABAJO: Record<string, string> = {
  open: "Abierto",
  in_progress: "En curso",
  completed: "Terminado",
  cancelled: "Cancelado",
  paused: "Pausado",
  pending_approval: "En revisión",
};

const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { year: "numeric", month: "short", day: "numeric" });

/**
 * «Etiquetado» en MI perfil (pedido del dueño, 2026-12-02): las publicaciones en las que me etiquetaron y los trabajos a los que están unidas. Solo lo ve la persona etiquetada: acá
 * no hay nada que se muestre a otras personas.
 */
export default function EtiquetadoEnElPerfil({ token }: { token?: string | null }) {
  const [publicaciones, setPublicaciones] = useState<PublicacionEtiquetada[] | null>(null);
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    let vivo = true;
    fetch("/api/posts/etiquetado", { credentials: "include", headers: token ? { Authorization: `Bearer ${token}` } : undefined })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!vivo) return;
        if (!d?.success || !Array.isArray(d.posts)) setFallo(true);
        else setPublicaciones(d.posts as PublicacionEtiquetada[]);
      })
      .catch(() => {
        if (vivo) setFallo(true);
      });
    return () => {
      vivo = false;
    };
  }, [token]);

  // Los trabajos, sin repetir, con la primera publicación que los nombra.
  const trabajos = (publicaciones ?? []).reduce<Array<{ id: string; title: string; status: string; enLaPublicacion: string }>>((lista, p) => {
    if (p.trabajo && !lista.some((t) => t.id === p.trabajo!.id)) lista.push({ ...p.trabajo, enLaPublicacion: p.title });
    return lista;
  }, []);

  return (
    <div className="space-y-6" data-testid="etiquetado-en-mi-perfil">
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="p-6 border-b border-slate-200 dark:border-slate-700">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Publicaciones en las que te etiquetaron</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {publicaciones === null ? " " : `${publicaciones.length} ${publicaciones.length === 1 ? "publicación" : "publicaciones"}`} · Solo lo ves vos.
          </p>
        </div>
        <div className="p-6">
          {publicaciones === null && !fallo ? (
            <div className="text-center py-10">
              <Loader2 className="h-8 w-8 animate-spin text-sky-500 mx-auto" aria-label="Cargando" />
            </div>
          ) : fallo ? (
            <p className="text-center text-sm text-slate-600 dark:text-slate-400 py-8" role="alert">No pudimos cargar lo que te etiquetaron. Probá de nuevo en un momento.</p>
          ) : publicaciones && publicaciones.length === 0 ? (
            <div className="text-center py-10" data-testid="etiquetado-vacio">
              <FileText className="w-14 h-14 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <p className="font-semibold text-slate-900 dark:text-white">Todavía no te etiquetaron en nada</p>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                Cuando alguien te etiquete en una publicación de un trabajo en el que participaste, la vas a ver acá. Si no querés que te etiqueten, podés cambiarlo en{" "}
                <Link to="/settings" className="font-medium text-sky-600 hover:underline dark:text-sky-400">Configuración</Link>.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {(publicaciones ?? []).map((p) => (
                <li key={p.id} className="animate-fadeIn">
                  <Link
                    to={`/posts/${p.id}`}
                    data-testid="publicacion-etiquetada"
                    className="flex gap-4 rounded-xl border border-slate-200 dark:border-slate-700 p-4 hover:border-sky-300 dark:hover:border-sky-700 transition-colors"
                  >
                    {p.image && (
                      <img
                        src={getImageUrl(p.image)}
                        alt={p.title || "Publicación"}
                        className="w-20 h-20 flex-shrink-0 object-cover rounded-lg bg-slate-100 dark:bg-slate-700"
                        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900 dark:text-white">{p.title || "Publicación sin título"}</p>
                      {p.description && <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 line-clamp-2">{p.description}</p>}
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        {p.author ? `De ${p.author.name} · ` : ""}{fecha(p.createdAt)}
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {trabajos.length > 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden" data-testid="trabajos-etiquetado">
          <div className="p-6 border-b border-slate-200 dark:border-slate-700">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Trabajos de esas publicaciones</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{trabajos.length} {trabajos.length === 1 ? "trabajo" : "trabajos"}</p>
          </div>
          <ul className="p-6 space-y-3">
            {trabajos.map((t) => (
              <li key={t.id} className="animate-fadeIn">
                <Link
                  to={`/jobs/${t.id}`}
                  className="block rounded-xl border border-slate-200 dark:border-slate-700 p-4 hover:border-sky-300 dark:hover:border-sky-700 transition-colors"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
                      <Briefcase className="h-4 w-4 text-slate-400" aria-hidden="true" /> {t.title}
                    </p>
                    <span className="rounded-full px-2.5 py-0.5 text-xs font-medium bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300">{ESTADO_DEL_TRABAJO[t.status] ?? t.status}</span>
                  </div>
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">En la publicación «{t.enLaPublicacion || "sin título"}»</p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
