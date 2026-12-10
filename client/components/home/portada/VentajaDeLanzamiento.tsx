import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Gift } from 'lucide-react';
import { POLITICAS } from '../../../../shared/constants/policies';
import { usePlatformPhase, formatBetaEnd } from '../../../hooks/usePlatformPhase';
import { analytics } from '../../../utils/analytics';
import { ESTILO_BOTON_PRINCIPAL } from './HeroDeLaPortada';

/**
 * La oferta de lanzamiento, DESPUÉS de explicar qué es DOAPP (antes estaba en el primer pantallazo, antes que el producto). El texto de la oferta
 * es el vigente (`home.oferta`, números de POLITICAS): no se cambia sin el dueño. Sin contadores ni «quedan pocos»: no hay un dato público del
 * cupo restante.
 *
 * La fase (beta o no) sale de la plataforma, nunca de un texto fijo (tests/comisionesSincronizadas.test.ts).
 */
export default function VentajaDeLanzamiento({ mensaje }: { mensaje: string }) {
  const { t } = useTranslation();
  const { phase } = usePlatformPhase();

  return (
    <section aria-labelledby="titulo-ventaja" className="px-4 py-14 sm:py-16">
      <div className="mx-auto max-w-3xl rounded-2xl border border-marca-accion/40 bg-white p-6 text-center shadow-sm dark:bg-marca-superficie dark:shadow-none sm:p-10">
        <Gift className="mx-auto h-8 w-8 text-marca-accion" aria-hidden="true" />
        <h2 id="titulo-ventaja" className="mt-3 text-2xl font-extrabold text-slate-900 dark:text-white sm:text-3xl">
          {t('portada.ventaja.titulo', 'Empezá con una ventaja.')}
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-base text-slate-700 dark:text-slate-200" data-testid="oferta-de-lanzamiento">
          {t('home.oferta', {
            cupo: POLITICAS.PRIMEROS_USUARIOS_CON_CONTRATOS_LIBRES.toLocaleString('es-AR'),
            contratos: POLITICAS.CONTRATOS_LIBRES_DE_LANZAMIENTO,
            meses: POLITICAS.MESES_DE_PRO_DE_LANZAMIENTO,
          })}
        </p>
        {phase?.isBeta && (
          <p className="mx-auto mt-3 max-w-xl text-sm text-slate-600 dark:text-slate-300">
            {t('portada.ventaja.beta', 'Además, durante la beta (hasta el {{fin}}) DOAPP no cobra comisión y todas las cuentas tienen las funciones de PRO.', {
              fin: formatBetaEnd(phase.betaEndsAt),
            })}{' '}
            <Link to="/blog/que-incluye-la-beta-de-doapp" className="font-semibold text-marca-cielo-texto underline underline-offset-2 dark:text-marca-cielo">
              {t('portada.ventaja.detalle', 'Qué incluye la beta')}
            </Link>
          </p>
        )}
        <Link to="/register" onClick={() => analytics.portadaCamino('registro', 'ventaja', mensaje)} className={`${ESTILO_BOTON_PRINCIPAL} mt-6`}>
          {t('home.registerFree', 'Crear cuenta gratis')}
        </Link>
      </div>
    </section>
  );
}
