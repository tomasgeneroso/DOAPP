import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Helmet } from "react-helmet-async";
import { ArrowLeft, Accessibility, Mail, LifeBuoy } from "lucide-react";

/**
 * Declaración de accesibilidad.
 *
 * El pie enlazaba a /accessibility y la ruta no existía (informe UX 2026-12-05,
 * hallazgo 5). La página no promete una conformidad que no se midió: dice qué se
 * busca, qué se sabe que todavía falla y cómo avisar de una barrera.
 */
export default function AccessibilityPage() {
  const { t } = useTranslation();
  const p = "text-slate-600 dark:text-slate-300 mb-4";
  const h2 = "text-2xl font-semibold text-slate-900 dark:text-white mb-4";

  return (
    <>
      <Helmet>
        <title>{t("accessibilityPage.metaTitle", "Accesibilidad - DOAPP")}</title>
        <meta
          name="description"
          content={t(
            "accessibilityPage.metaDescription",
            "Cómo trabaja DOAPP la accesibilidad, qué barreras conocemos y cómo avisarnos de una.",
          )}
        />
      </Helmet>
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900">
        <div className="container mx-auto px-4 py-8 max-w-4xl">
          <div className="mb-8">
            <Link
              to="/"
              className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {t("accessibilityPage.back", "Volver al inicio")}
            </Link>
          </div>

          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-lg p-6 sm:p-8 md:p-12">
            <div className="flex items-center gap-3 mb-6">
              <Accessibility className="h-8 w-8 text-sky-600 flex-shrink-0" aria-hidden="true" />
              <h1 className="text-3xl md:text-4xl font-bold text-slate-900 dark:text-white">
                {t("accessibilityPage.title", "Accesibilidad")}
              </h1>
            </div>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-8">
              {t("accessibilityPage.lastUpdated", "Última actualización: 8 de diciembre de 2026")}
            </p>

            <section className="mb-8">
              <h2 className={h2}>{t("accessibilityPage.s1Title", "Nuestro objetivo")}</h2>
              <p className={p}>
                {t(
                  "accessibilityPage.s1p1",
                  "Queremos que cualquier persona pueda publicar un trabajo, postularse, conversar y cobrar en DOAPP, también si usa teclado, lector de pantalla, ampliación o un teléfono de pantalla chica. Tomamos como referencia las Pautas de Accesibilidad para el Contenido Web (WCAG) 2.2, nivel AA.",
                )}
              </p>
              <p className={p}>
                {t(
                  "accessibilityPage.s1p2",
                  "DOAPP está en beta. Todavía no hicimos una auditoría formal de conformidad, así que no declaramos cumplir esas pautas: revisamos la plataforma por partes y corregimos lo que encontramos.",
                )}
              </p>
            </section>

            <section className="mb-8">
              <h2 className={h2}>{t("accessibilityPage.s2Title", "Lo que estamos corrigiendo")}</h2>
              <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                <li>{t("accessibilityPage.s2li1", "Controles que en algunos formularios y en el chat no anuncian su nombre al lector de pantalla.")}</li>
                <li>{t("accessibilityPage.s2li2", "Pantallas que en anchos de 320 px recortan contenido o se desplazan hacia el costado.")}</li>
                <li>{t("accessibilityPage.s2li3", "Tarjetas que se abren con un toque pero no se pueden alcanzar con el teclado.")}</li>
              </ul>
            </section>

            <section className="mb-8">
              <h2 className={h2}>{t("accessibilityPage.s3Title", "Avisanos de una barrera")}</h2>
              <p className={p}>
                {t(
                  "accessibilityPage.s3p1",
                  "Si algo no te deja usar DOAPP, contanos en qué pantalla estabas, qué querías hacer y con qué dispositivo o tecnología de apoyo. Respondemos por el mismo canal y, si hace falta, te ayudamos a completar la tarea mientras lo corregimos.",
                )}
              </p>
              <div className="flex flex-col sm:flex-row gap-3">
                <Link
                  to="/contact"
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 py-3 text-sm font-semibold text-white hover:bg-sky-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  {t("accessibilityPage.contact", "Escribir a DOAPP")}
                </Link>
                <Link
                  to="/help"
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-3 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                >
                  <LifeBuoy className="h-4 w-4" aria-hidden="true" />
                  {t("accessibilityPage.help", "Ir al Centro de Ayuda")}
                </Link>
              </div>
            </section>
          </div>
        </div>
      </div>
    </>
  );
}
