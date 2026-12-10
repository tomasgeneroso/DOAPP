import { useTranslation } from 'react-i18next';
import { ShieldCheck, Handshake, Zap } from 'lucide-react';
import MovilPagoLiberado from '../MovilPagoLiberado';
import { analytics } from '../../../utils/analytics';
import { desplazarAElemento } from '../../../utils/desplazamientoSuave';
import type { MensajeDeLaPortada } from './mensajesDeLaPortada';

/**
 * El primer pantallazo de la portada para quien no tiene sesión (informe de marketing 2026-12-09, captura aprobada por el dueño).
 *
 * Necesidad antes que mecanismo: primero qué resuelve DOAPP y para quién, con dos caminos (contratar / trabajar); la protección acompaña en tres
 * sellos, y el eslogan cierra. No pide crear la cuenta: los dos caminos llevan a algo que se puede mirar sin registrarse. La oferta de lanzamiento
 * ya no está acá: va después de explicar qué es DOAPP.
 *
 * Mobile first: a 320 × 800 los dos botones entran en el primer pantallazo (medido en marketing/capturas).
 */

export const ESTILO_BOTON_PRINCIPAL =
  'inline-flex min-h-[3.25rem] items-center justify-center rounded-xl bg-marca-accion px-6 py-3.5 text-base font-bold text-marca-noche shadow-lg shadow-black/20 transition-colors hover:bg-marca-accion-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-marca-cielo-texto focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-marca-cielo dark:focus-visible:ring-offset-marca-noche';
export const ESTILO_BOTON_SECUNDARIO =
  'inline-flex min-h-[3.25rem] items-center justify-center rounded-xl border-2 border-marca-cielo-texto px-6 py-3.5 text-base font-bold text-marca-cielo-texto transition-colors hover:bg-marca-cielo-texto/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-marca-cielo-texto focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:border-marca-cielo dark:text-marca-cielo dark:hover:bg-marca-cielo/10 dark:focus-visible:ring-marca-cielo dark:focus-visible:ring-offset-marca-noche';

export function irA(id: string) {
  const destino = document.getElementById(id);
  if (!destino) return;
  desplazarAElemento(destino);
  // El foco va al destino: con teclado o lector de pantalla se sigue leyendo desde ahí, no desde el botón.
  destino.setAttribute('tabindex', '-1');
  destino.focus({ preventScroll: true });
}

export default function HeroDeLaPortada({ mensaje }: { mensaje: MensajeDeLaPortada }) {
  const { t } = useTranslation();
  const m = (campo: 'linea1' | 'linea2' | 'bajada') => t(`portada.mensajes.${mensaje.clave}.${campo}`, mensaje[campo]);

  const sellos = [
    { icono: ShieldCheck, texto: t('portada.sellos.pagos', 'Pagos protegidos') },
    { icono: Handshake, texto: t('portada.sellos.acuerdos', 'Acuerdos claros') },
    { icono: Zap, texto: t('portada.sellos.sinVueltas', 'Sin vueltas') },
  ];

  return (
    <section aria-labelledby="titulo-de-la-portada" className="relative px-4 pt-10 pb-12 sm:pt-16 sm:pb-16 lg:pt-24 lg:pb-20 xl:pr-[420px]" data-testid="hero-de-la-portada" data-mensaje={mensaje.clave}>
      {/* El teléfono con el final del proceso: solo desde xl, al costado, donde no tapa el texto. */}
      <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-[420px] items-center justify-center xl:flex">
        <MovilPagoLiberado className="pointer-events-auto" />
      </div>

      <div className="mx-auto max-w-3xl text-center">
        <h1 id="titulo-de-la-portada" className="text-[2rem] font-extrabold leading-[1.15] tracking-tight text-slate-900 dark:text-white sm:text-5xl lg:text-6xl">
          <span className="block">{m('linea1')}</span>
          <span className="block text-marca-cielo-texto dark:text-marca-cielo">{m('linea2')}</span>
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-300 sm:mt-6 sm:text-lg">{m('bajada')}</p>

        <div className="mt-7 grid grid-cols-1 gap-3 sm:mt-9 sm:grid-cols-2 sm:gap-4">
          <a
            href="#necesito-contratar"
            onClick={(e) => { e.preventDefault(); analytics.portadaCamino('contratar', 'hero', mensaje.clave); irA('necesito-contratar'); }}
            className={ESTILO_BOTON_PRINCIPAL}
            data-testid="cta-contratar"
          >
            {t('portada.ctaContratar', 'Necesito contratar')}
          </a>
          <a
            href="#trabajos"
            onClick={(e) => { e.preventDefault(); analytics.portadaCamino('trabajar', 'hero', mensaje.clave); irA('trabajos'); }}
            className={ESTILO_BOTON_SECUNDARIO}
            data-testid="cta-trabajar"
          >
            {t('portada.ctaTrabajar', 'Busco trabajo')}
          </a>
        </div>

        <ul className="mt-7 grid grid-cols-3 gap-2 sm:mt-9" aria-label={t('portada.sellos.titulo', 'Lo que tenés en DOAPP')}>
          {sellos.map(({ icono: Icono, texto }) => (
            <li key={texto} className="flex flex-col items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <Icono className="h-6 w-6 text-marca-cielo-texto dark:text-marca-cielo" aria-hidden="true" />
              <span>{texto}</span>
            </li>
          ))}
        </ul>

        <div className="mx-auto mt-8 max-w-xl border-t border-slate-200 pt-6 dark:border-white/10 sm:mt-10">
          <p className="text-lg font-bold text-slate-900 dark:text-white sm:text-xl">
            {t('portada.esloganInicio', 'Lo que se acuerda,')} <span className="text-marca-cielo-texto dark:text-marca-cielo">{t('portada.esloganFin', 'se cumple.')}</span>
          </p>
          <a
            href="#como-funciona"
            onClick={(e) => { e.preventDefault(); analytics.portadaCamino('como_funciona', 'hero', mensaje.clave); irA('como-funciona'); }}
            className="mt-3 inline-block text-sm font-medium text-slate-700 underline decoration-marca-cielo-texto/60 underline-offset-4 hover:text-slate-900 dark:text-slate-300 dark:decoration-marca-cielo/60 dark:hover:text-white"
          >
            {t('portada.comoFuncionaDoapp', 'Cómo funciona DOAPP')}
          </a>
        </div>
      </div>
    </section>
  );
}
