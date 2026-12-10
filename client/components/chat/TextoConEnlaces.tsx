import { Link } from 'react-router-dom';
import { enlaceInterno } from '../../../shared/chat/enlacesDeDoapp';

/**
 * El texto de un mensaje con sus enlaces. Una página de DOAPP (publicación, artículo, trabajo o perfil) se ve como tarjeta y abre
 * dentro de la app; cualquier otro enlace abre en otra pestaña.
 */
export default function TextoConEnlaces({ texto }: { texto: string }) {
  return (
    <>
      {texto.split(/(https?:\/\/[^\s]+)/g).map((parte, i) => {
        if (!/^https?:\/\//.test(parte)) return parte;
        const interno = enlaceInterno(parte, window.location.origin);
        if (interno) {
          return (
            <Link
              key={i}
              to={interno.ruta}
              data-testid="enlace-de-doapp"
              className="mt-1 flex w-fit items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-50 dark:border-slate-600 dark:bg-slate-800 dark:text-sky-300"
            >
              {interno.rotulo} →
            </Link>
          );
        }
        return (
          <a key={i} href={parte} target="_blank" rel="noopener noreferrer" className="underline break-all font-medium">
            {parte}
          </a>
        );
      })}
    </>
  );
}
