import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FileText, ShieldCheck, Activity, LifeBuoy, CheckCircle2, Star, type LucideIcon } from 'lucide-react';
import { POLITICAS } from '../../../../shared/constants/policies';

/**
 * «Tu tranquilidad es parte del acuerdo»: cómo protege DOAPP a las dos partes, en lenguaje simple y con los plazos reales (salen de POLITICAS,
 * los mismos que aplican el servidor y los Términos). Empieza por las dudas de cada lado y responde con lo que el producto hace.
 *
 * Cierra con lo que DOAPP NO promete: protege el pago y deja registro, no garantiza la calidad ni que el trabajo se termine. Sin esa línea,
 * «Lo que se acuerda, se cumple» se lee como una garantía (informe de marketing 2026-12-09, sección 13).
 */

interface Mecanismo { icono: LucideIcon; titulo: string; texto: string }

export default function TranquilidadDelAcuerdo() {
  const { t } = useTranslation();
  const horasReclamo = POLITICAS.RECLAMO_DIRECTO_HORAS;
  const horasConfirmar = POLITICAS.AUTO_CONFIRMACION_HORAS;

  const dudas = [
    {
      quien: t('portada.tranquilidad.siContratas', 'Si contratás'),
      pares: [
        { duda: t('portada.tranquilidad.c1', '¿Y si me cambian el precio acordado?'), respuesta: t('portada.tranquilidad.c1r', 'El precio queda en el contrato. Un cambio se pide desde ahí y vale solo si lo aceptan los dos.') },
        { duda: t('portada.tranquilidad.c2', '¿Y si el trabajo queda sin terminar?'), respuesta: t('portada.tranquilidad.c2r', 'No confirmás y abrís un reclamo: el pago no se libera mientras se resuelve.') },
        { duda: t('portada.tranquilidad.c3', '¿Cómo sé en quién confiar?'), respuesta: t('portada.tranquilidad.c3r', 'Mirás el perfil, los trabajos anteriores y las calificaciones de otras personas que contrataron.') },
      ],
    },
    {
      quien: t('portada.tranquilidad.siTrabajas', 'Si trabajás'),
      pares: [
        { duda: t('portada.tranquilidad.t1', '¿Y si termino y no me pagan?'), respuesta: t('portada.tranquilidad.t1r', 'Quien contrata paga antes de que empieces: el dinero ya está guardado en DOAPP.') },
        { duda: t('portada.tranquilidad.t2', '¿Y si me cambian las condiciones?'), respuesta: t('portada.tranquilidad.t2r', 'Lo acordado queda por escrito. Nada cambia sin que vos lo aceptes.') },
        { duda: t('portada.tranquilidad.t3', '¿Cómo consigo clientes?'), respuesta: t('portada.tranquilidad.t3r', 'Mirás los trabajos publicados y te postulás con tu precio, o armás tu perfil para que te encuentren.') },
      ],
    },
  ];

  const mecanismos: Mecanismo[] = [
    { icono: FileText, titulo: t('portada.tranquilidad.m1', 'Lo acordado, por escrito'), texto: t('portada.tranquilidad.m1t', 'Precio, fecha, lugar y tareas quedan en el contrato antes de empezar. Un cambio se pide y lo aceptan los dos.') },
    { icono: ShieldCheck, titulo: t('portada.tranquilidad.m2', 'Pago protegido'), texto: t('portada.tranquilidad.m2t', 'Quien contrata paga al publicar. DOAPP guarda ese dinero y lo libera recién cuando se confirma el trabajo.') },
    { icono: Activity, titulo: t('portada.tranquilidad.m3', 'Seguimiento en un solo lugar'), texto: t('portada.tranquilidad.m3t', 'El contrato muestra en qué etapa está el trabajo, y el chat y los avisos quedan con él.') },
    { icono: CheckCircle2, titulo: t('portada.tranquilidad.m4', 'Confirmación con plazo'), texto: t('portada.tranquilidad.m4t', 'Al terminar, quien contrató tiene {{horas}} horas para confirmar o reclamar. Si no hace ninguna de las dos, el trabajo se da por terminado: nadie queda esperando.', { horas: horasConfirmar }) },
    { icono: LifeBuoy, titulo: t('portada.tranquilidad.m5', 'Un camino si algo sale mal'), texto: t('portada.tranquilidad.m5t', 'Desde el contrato abrís un reclamo y el dinero queda congelado. Tienen {{horas}} horas para arreglarlo entre ustedes; si no, interviene el equipo de DOAPP.', { horas: horasReclamo }) },
    { icono: Star, titulo: t('portada.tranquilidad.m6', 'Reputación que se gana'), texto: t('portada.tranquilidad.m6t', 'Después de cada trabajo las dos partes se califican. La reputación sale de trabajos hechos en DOAPP.') },
  ];

  return (
    <section id="tranquilidad" aria-labelledby="titulo-tranquilidad" className="scroll-mt-20 px-4 py-14 sm:py-20">
      <div className="mx-auto max-w-6xl">
        <h2 id="titulo-tranquilidad" className="text-center text-2xl font-extrabold text-white sm:text-4xl">
          {t('portada.tranquilidad.titulo', 'Tu tranquilidad es parte del acuerdo.')}
        </h2>

        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {dudas.map(({ quien, pares }) => (
            <div key={quien} className="rounded-2xl border border-white/10 bg-marca-superficie p-5 sm:p-6">
              <h3 className="text-sm font-bold uppercase tracking-wide text-marca-cielo">{quien}</h3>
              <dl className="mt-3 space-y-3">
                {pares.map(({ duda, respuesta }) => (
                  <div key={duda}>
                    <dt className="font-semibold text-white">{duda}</dt>
                    <dd className="mt-0.5 text-sm text-slate-300">{respuesta}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>

        <ul className="mt-10 grid gap-x-6 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
          {mecanismos.map(({ icono: Icono, titulo, texto }) => (
            <li key={titulo} className="flex gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-marca-cielo/10">
                <Icono className="h-5 w-5 text-marca-cielo" aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-semibold text-white">{titulo}</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-300">{texto}</p>
              </div>
            </li>
          ))}
        </ul>

        <p className="mx-auto mt-10 max-w-3xl rounded-xl border border-white/10 px-4 py-3 text-center text-sm text-slate-300" data-testid="lo-que-doapp-no-promete">
          {t(
            'portada.tranquilidad.limite',
            'DOAPP no garantiza la calidad de un trabajo ni que se termine: protege el pago, deja registro de lo acordado y te da un camino para resolver un problema.',
          )}{' '}
          <Link to="/legal/terminos-y-condiciones" className="font-semibold text-marca-cielo underline underline-offset-2">
            {t('portada.tranquilidad.verTerminos', 'Ver los términos')}
          </Link>
        </p>
      </div>
    </section>
  );
}
