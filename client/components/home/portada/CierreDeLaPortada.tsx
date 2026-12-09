import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { analytics } from '../../../utils/analytics';
import { ESTILO_BOTON_PRINCIPAL, ESTILO_BOTON_SECUNDARIO, irA } from './HeroDeLaPortada';

/** El último llamado: los mismos dos caminos del principio, y crear la cuenta para quien ya se decidió. */
export default function CierreDeLaPortada({ mensaje }: { mensaje: string }) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="titulo-cierre" className="px-4 pb-20 pt-14 sm:pb-28 sm:pt-20">
      <div className="mx-auto max-w-3xl text-center">
        <h2 id="titulo-cierre" className="text-2xl font-extrabold text-white sm:text-4xl">
          {t('portada.cierre.titulo', 'Tu próxima solución o tu próxima oportunidad puede empezar acá.')}
        </h2>
        <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <a
            href="#necesito-contratar"
            onClick={(e) => { e.preventDefault(); analytics.portadaCamino('contratar', 'cierre', mensaje); irA('necesito-contratar'); }}
            className={ESTILO_BOTON_PRINCIPAL}
          >
            {t('portada.cierre.contratar', 'Contratar un servicio')}
          </a>
          <a
            href="#trabajos"
            onClick={(e) => { e.preventDefault(); analytics.portadaCamino('trabajar', 'cierre', mensaje); irA('trabajos'); }}
            className={ESTILO_BOTON_SECUNDARIO}
          >
            {t('portada.cierre.trabajar', 'Encontrar trabajos')}
          </a>
        </div>
        <Link
          to="/register"
          onClick={() => analytics.portadaCamino('registro', 'cierre', mensaje)}
          className="mt-5 inline-block text-sm font-semibold text-slate-200 underline decoration-marca-cielo/60 underline-offset-4 hover:text-white"
        >
          {t('home.registerFree', 'Crear cuenta gratis')}
        </Link>
      </div>
    </section>
  );
}
