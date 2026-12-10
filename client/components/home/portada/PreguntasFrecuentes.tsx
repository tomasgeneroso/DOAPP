import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import { POLITICAS } from '../../../../shared/constants/policies';
import { COMMISSION_RATES } from '../../../../shared/constants/membershipPricing';
import { MINIMUM_COMMISSION_EUR } from '../../../../shared/pricing/minimums';
import { usePlatformPhase, formatBetaEnd } from '../../../hooks/usePlatformPhase';
import { analytics } from '../../../utils/analytics';

/**
 * Las objeciones de quien todavía no usó DOAPP, respondidas con lo que el producto hace (Términos 4.6, 7.3, 7.6, 10.10 y 10.11; plazos y
 * comisiones desde las constantes, nunca escritos a mano). Si una respuesta deja de ser cierta, se cambia la constante o el texto, no se adorna.
 *
 * `<details>`: se abre con teclado y lector de pantalla sin código propio, y la pregunta abierta queda visible para buscarla con el navegador.
 * Queda afuera «¿qué pasa si no se cumple el plazo?»: la regla exacta del retraso no está escrita en un solo lugar y no se promete lo que no
 * se pudo comprobar (marketing/UX_UI_MARKETING_BACKLOG.md, MKT-18).
 */
export default function PreguntasFrecuentes() {
  const { t } = useTranslation();
  const { phase } = usePlatformPhase();
  const horas = POLITICAS.AUTO_CONFIRMACION_HORAS;
  const reclamo = POLITICAS.RECLAMO_DIRECTO_HORAS;

  const costo =
    t('portada.preguntas.costoR', 'Crear la cuenta es gratis. Quien contrata paga el precio del trabajo, la comisión de DOAPP ({{comision}}%, o {{comisionPro}}% con PRO, con un piso de EUR {{piso}}), el costo de procesamiento del pago y el IVA, y ve el total antes de pagar. Quien trabaja recibe el precio completo.', {
      comision: COMMISSION_RATES.free,
      comisionPro: COMMISSION_RATES.pro,
      piso: MINIMUM_COMMISSION_EUR,
    }) +
    (phase?.isBeta
      ? ' ' + t('portada.preguntas.costoBeta', 'Durante la beta (hasta el {{fin}}) la comisión es 0: se pagan el precio, el procesamiento y el IVA.', { fin: formatBetaEnd(phase.betaEndsAt) })
      : '');

  const preguntas: Array<{ id: string; q: string; a: React.ReactNode }> = [
    {
      id: 'sin_terminar',
      q: t('portada.preguntas.sinTerminar', '¿Qué pasa si no terminan mi trabajo?'),
      a: t('portada.preguntas.sinTerminarR', 'Cuando quien trabajó marca que terminó, tenés {{horas}} horas para confirmar o reclamar. Si no está terminado, abrís un reclamo desde el contrato: el pago queda congelado y tienen {{reclamo}} horas para arreglarlo (terminarlo, devolver una parte o rehacerlo). Si no se ponen de acuerdo, interviene el equipo de DOAPP. DOAPP no puede obligar a nadie a terminar un trabajo, pero el pago no se libera mientras el reclamo esté abierto.', { horas, reclamo }),
    },
    {
      id: 'no_me_pagan',
      q: t('portada.preguntas.noMePagan', '¿Qué pasa si quien me contrató no quiere pagarme?'),
      a: t('portada.preguntas.noMePaganR', 'El pago se hace antes de que empieces: quien contrata paga al publicar y DOAPP lo guarda. Cuando terminás, si no confirma ni reclama en {{horas}} horas, el trabajo se da por terminado solo. Si reclama, se resuelve por el reclamo y, si hace falta, con el equipo de DOAPP. Después pedís el cobro desde tu saldo.', { horas }),
    },
    {
      id: 'dinero',
      q: t('portada.preguntas.dinero', '¿Cómo se protege mi dinero?'),
      a: t('portada.preguntas.dineroR', 'Pagás por Mercado Pago o por transferencia. El dinero queda en DOAPP, no en manos de quien trabaja, hasta que se confirma el trabajo, y si hay un reclamo queda congelado hasta que se resuelve. Si cancelás, podés recibir tu dinero de vuelta: cuánto depende de cuándo cancelás y está en los términos.'),
    },
    { id: 'costo', q: t('portada.preguntas.costo', '¿Cuánto cuesta usar DOAPP?'), a: costo },
    {
      id: 'profesional',
      q: t('portada.preguntas.profesional', '¿Necesito ser profesional?'),
      a: t('portada.preguntas.profesionalR', 'No. Podés ofrecer changas, oficios o servicios profesionales. Lo que cuenta es lo que mostrás en tu perfil y lo que dicen quienes ya trabajaron con vos.'),
    },
    {
      id: 'matricula',
      q: t('portada.preguntas.matricula', '¿Puedo ofrecer servicios sin matrícula?'),
      a: t('portada.preguntas.matriculaR', 'Para la mayoría de los trabajos no hace falta. Si tu actividad la exige por ley (por ejemplo, las instalaciones de gas), tenés que tenerla vigente. Podés cargarla en tu perfil. DOAPP no la verifica ante el colegio o el organismo: quien te contrata puede ver el archivo una vez que tienen un contrato y verificarla por su cuenta.'),
    },
    {
      id: 'inconveniente',
      q: t('portada.preguntas.inconveniente', '¿Cómo se resuelve un inconveniente?'),
      a: (
        <>
          {t('portada.preguntas.inconvenienteR', 'Primero entre ustedes: el reclamo da {{reclamo}} horas para arreglarlo, con el dinero congelado. Si no hay acuerdo, pasa a ser una disputa y la resuelve el equipo de DOAPP con lo que presenten las dos partes. Para algo que no es de un contrato, escribinos desde el', { reclamo })}{' '}
          <Link to="/help" className="font-semibold text-marca-cielo-texto underline underline-offset-2 dark:text-marca-cielo">{t('portada.preguntas.centroDeAyuda', 'Centro de ayuda')}</Link>.
        </>
      ),
    },
    {
      id: 'misma_cuenta',
      q: t('portada.preguntas.mismaCuenta', '¿Puedo contratar y trabajar con la misma cuenta?'),
      a: t('portada.preguntas.mismaCuentaR', 'Sí. Con la misma cuenta publicás lo que necesitás y te postulás a trabajos de otras personas.'),
    },
    {
      id: 'sin_cuenta',
      q: t('portada.preguntas.sinCuenta', '¿Necesito una cuenta para mirar?'),
      a: t('portada.preguntas.sinCuentaR', 'No. Los trabajos publicados y los perfiles se ven sin cuenta. La pedimos para publicar, postularte o escribirle a alguien.'),
    },
  ];

  return (
    <section id="preguntas" aria-labelledby="titulo-preguntas" className="scroll-mt-20 px-4 py-14 sm:py-20">
      <div className="mx-auto max-w-3xl">
        <h2 id="titulo-preguntas" className="text-center text-2xl font-extrabold text-slate-900 dark:text-white sm:text-4xl">
          {t('portada.preguntas.titulo', 'Preguntas frecuentes')}
        </h2>
        <div className="mt-8 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white shadow-sm dark:divide-white/10 dark:border-white/10 dark:bg-marca-superficie dark:shadow-none">
          {preguntas.map(({ id, q, a }) => (
            <details
              key={id}
              className="group px-4 sm:px-6"
              onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) analytics.portadaPregunta(id); }}
            >
              <summary className="flex min-h-[3.5rem] cursor-pointer list-none items-center justify-between gap-3 py-4 font-semibold text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-marca-cielo-texto dark:text-white dark:focus-visible:ring-marca-cielo [&::-webkit-details-marker]:hidden">
                <span>{q}</span>
                <ChevronDown className="h-5 w-5 shrink-0 text-marca-cielo-texto transition-transform group-open:rotate-180 dark:text-marca-cielo" aria-hidden="true" />
              </summary>
              <div className="pb-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">{a}</div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
