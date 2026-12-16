import { Link } from 'react-router-dom';
import { Briefcase, ChevronRight, Camera, ClipboardList } from 'lucide-react';
import { getImageUrl } from '../../utils/imageUrl';
import useImageViewer from '../../hooks/useImageViewer';

/**
 * El trabajo al que pertenece la publicación de un trabajo compartido (pedido del dueño, 2026-12-02): se puede abrir («Ver el trabajo») y las fotos del PEDIDO, lo que
 * había que arreglar, se ven aparte y con su propio título; las del TRABAJO TERMINADO son las de la galería de la publicación (título «Fotos del trabajo terminado»).
 * El servidor manda las fotos del pedido solo si las dos partes autorizaron publicarlas al contratar (cláusula 6.8).
 */
export interface TrabajoRealizado {
  id: string;
  title: string;
  status: string;
  rolDelAutor: 'trabajador' | 'cliente';
  fotosDelPedido: Array<{ url: string; caption?: string }>;
}

const ESTADO: Record<string, string> = {
  open: 'Abierto',
  in_progress: 'En curso',
  completed: 'Terminado',
  cancelled: 'Cancelado',
  paused: 'Pausado',
  pending_approval: 'Pendiente de aprobación',
};

/** El título que va arriba de las fotos que subió quien compartió. */
export function TituloDeLasFotosTerminadas() {
  return (
    <p className="flex items-center gap-2 px-4 pb-2 text-sm font-semibold text-slate-700 dark:text-slate-300" data-testid="titulo-fotos-del-trabajo-terminado">
      <Camera className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
      Fotos del trabajo terminado
    </p>
  );
}

/** `soloEnlace`: en una lista compacta (el perfil) se muestra el enlace al trabajo y las fotos del pedido quedan para la página de la publicación. */
export default function TrabajoDeLaPublicacion({ trabajo, conPadding = true, soloEnlace = false }: { trabajo?: TrabajoRealizado | null; conPadding?: boolean; soloEnlace?: boolean }) {
  const { openImage, viewer } = useImageViewer();
  if (!trabajo) return null;
  const fotos = soloEnlace ? [] : trabajo.fotosDelPedido ?? [];
  return (
    <div className={conPadding ? 'px-4 pb-4 pt-3' : 'pt-3'} data-testid="trabajo-de-la-publicacion">
      <Link
        to={`/jobs/${trabajo.id}`}
        data-testid="ver-el-trabajo-realizado"
        className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 transition-colors hover:border-sky-300 dark:border-slate-700 dark:hover:border-sky-700"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-600 dark:bg-sky-900/20 dark:text-sky-300">
          <Briefcase className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-slate-500 dark:text-slate-400">{trabajo.rolDelAutor === 'trabajador' ? 'Trabajo realizado' : 'Trabajo contratado'}</span>
          <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">{trabajo.title}</span>
        </span>
        <span className="hidden shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-700 dark:text-slate-300 sm:inline">{ESTADO[trabajo.status] ?? trabajo.status}</span>
        <span className="inline-flex shrink-0 items-center gap-0.5 text-sm font-medium text-sky-700 dark:text-sky-300">
          Ver el trabajo <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </Link>

      {fotos.length > 0 && (
        <div className="mt-3" data-testid="fotos-del-pedido">
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300">
            <ClipboardList className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            Fotos del pedido
            <span className="font-normal text-slate-500 dark:text-slate-400">· lo que había que arreglar</span>
          </p>
          <ul className="mt-2 flex gap-2 overflow-x-auto pb-1">
            {fotos.map((f) => (
              <li key={f.url} className="shrink-0">
                <button type="button" onClick={() => openImage(getImageUrl(f.url), f.caption || trabajo.title)} className="block cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-lg" aria-label={f.caption ? `Ampliar la foto del pedido: ${f.caption}` : 'Ampliar la foto del pedido'}>
                  <img src={getImageUrl(f.url)} alt={f.caption || `Foto del pedido de ${trabajo.title}`} className="h-24 w-32 rounded-lg bg-slate-100 object-cover dark:bg-slate-700" loading="lazy" draggable={false} />
                </button>
                {f.caption && <p className="mt-1 w-32 truncate text-xs text-slate-500 dark:text-slate-400">{f.caption}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {viewer}
    </div>
  );
}
