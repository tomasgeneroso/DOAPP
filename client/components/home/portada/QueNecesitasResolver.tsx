import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { JOB_CATEGORIES } from '../../../../shared/constants/categories';
import { analytics } from '../../../utils/analytics';
import { ESTILO_BOTON_PRINCIPAL } from './HeroDeLaPortada';
import { rutaDeBusquedaDePerfiles } from '../../../utils/buscarPerfiles';

/**
 * Destino de «Necesito contratar»: por dónde empezar a resolver algo. Dos caminos que existen hoy y se pueden recorrer sin cuenta: mirar quién hace
 * cada rubro (directorio público de perfiles) o publicar lo que se necesita (la publicación sí pide cuenta: al ingresar, se vuelve a ella).
 *
 * Los rubros son los del sistema (shared/constants/categories.ts): ni duplicados ni inventados.
 */
export default function QueNecesitasResolver({ mensaje }: { mensaje: string }) {
  const { t } = useTranslation();
  const rubros = JOB_CATEGORIES.filter((c) => c.id !== 'otros');

  return (
    <section id="necesito-contratar" aria-labelledby="titulo-que-necesitas" className="scroll-mt-20 px-4 py-14 outline-none sm:py-20">
      <div className="mx-auto max-w-5xl">
        <div className="text-center">
          <h2 id="titulo-que-necesitas" className="text-2xl font-extrabold text-slate-900 dark:text-white sm:text-4xl">
            {t('portada.queNecesitas.titulo', '¿Qué necesitás resolver hoy?')}
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-base text-slate-600 dark:text-slate-300">
            {t('portada.queNecesitas.bajada', 'Elegí un rubro y mirá quién lo hace, o contá lo que necesitás y recibí propuestas con precio.')}
          </p>
        </div>

        <ul className="mt-8 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4" data-testid="rubros-de-la-portada">
          {rubros.map((c) => (
            <li key={c.id}>
              <Link
                to={rutaDeBusquedaDePerfiles(c.id)}
                onClick={() => analytics.portadaRubro(c.id, mensaje)}
                className="flex min-h-[3rem] items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-800 shadow-sm transition-colors hover:border-marca-cielo-texto/60 hover:bg-marca-cielo/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-marca-cielo-texto dark:border-white/10 dark:bg-marca-superficie dark:text-slate-100 dark:shadow-none dark:hover:border-marca-cielo/60 dark:focus-visible:ring-marca-cielo"
              >
                <span className="text-xl" aria-hidden="true">{c.icon}</span>
                <span className="leading-tight">{t(c.labelKey, c.label)}</span>
              </Link>
            </li>
          ))}
        </ul>

        <div className="mt-8 flex flex-col items-stretch gap-3 sm:flex-row sm:justify-center">
          <Link to="/contracts/create" onClick={() => analytics.portadaCamino('publicar', 'que_necesitas', mensaje)} className={ESTILO_BOTON_PRINCIPAL} data-testid="publicar-lo-que-necesito">
            {t('portada.queNecesitas.publicar', 'Contar lo que necesito')}
          </Link>
          <Link
            to={rutaDeBusquedaDePerfiles()}
            onClick={() => analytics.portadaCamino('perfiles', 'que_necesitas', mensaje)}
            className="inline-flex min-h-[3.25rem] items-center justify-center rounded-xl border border-slate-300 px-6 py-3.5 text-base font-semibold text-slate-800 transition-colors hover:border-marca-cielo-texto hover:text-marca-cielo-texto focus:outline-none focus-visible:ring-2 focus-visible:ring-marca-cielo-texto dark:border-white/20 dark:text-white dark:hover:border-marca-cielo dark:hover:text-marca-cielo dark:focus-visible:ring-marca-cielo"
          >
            {t('portada.queNecesitas.verPerfiles', 'Ver perfiles')}
          </Link>
        </div>
        <p className="mt-3 text-center text-xs text-slate-600 dark:text-slate-400">
          {t('portada.queNecesitas.notaCuenta', 'Mirar perfiles y trabajos no pide cuenta. Para publicar te pedimos ingresar y volvés al formulario.')}
        </p>
      </div>
    </section>
  );
}
