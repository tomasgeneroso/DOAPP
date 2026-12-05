import { Link, useLocation } from "react-router-dom";
import { Mail, MapPin, Phone, Facebook, Instagram, Linkedin, Globe } from "lucide-react";
import IconoX from "../ui/IconoX";
import { REDES_SOCIALES } from "../../../shared/constants/redesSociales";
import { telefonoDeContacto } from "../../../shared/constants/contacto";
import { useTranslation } from "react-i18next";
import { features } from "../../../shared/featureFlags";
import { useAuth } from "../../hooks/useAuth";
import { guardarEleccionDeCookies } from "../../utils/consentimientoDeCookies";
import DescargarApk from "../DescargarApk";
import MediosDePago from "../MediosDePago";

// Sale del `.env` del servidor al compilar la web; sin la variable, el pie no muestra teléfono.
const TELEFONO = telefonoDeContacto(import.meta.env.VITE_CONTACT_PHONE);

export default function Footer() {
  const currentYear = new Date().getFullYear();
  const { t, i18n } = useTranslation();
  const currentLanguage = i18n.language;
  const { user } = useAuth();
  const location = useLocation();
  const isVisitorHome = !user && location.pathname === '/';

  const handleLanguageChange = (lang: string) => {
    i18n.changeLanguage(lang);
  };

  return (
    <footer className={`border-t mt-auto ${isVisitorHome ? 'bg-[#070d1a] border-slate-800/60' : 'bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-slate-200/80 dark:border-slate-800/60'}`}>
      <div className={`container mx-auto px-4 py-14${isVisitorHome ? ' dark' : ''}`}>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
          {/* Sobre DOAPP */}
          <div>
            <div className="flex items-center gap-2 mb-4">
              <img src="/logo.svg?v=7" alt="DOAPP" className="h-10 w-10" />
            </div>
            <p className="text-slate-500 dark:text-slate-400 text-sm mb-4">
              {t('footer.description')}
            </p>
            <div className="flex gap-3">
              {/* Solo las cuentas oficiales de DOAPP (shared/constants/redesSociales.ts): antes los íconos llevaban a la portada de cada red, no a la cuenta. */}
              <a
                href={REDES_SOCIALES.facebook.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`DoApp en Facebook: ${REDES_SOCIALES.facebook.usuario}`}
                title={`Facebook · ${REDES_SOCIALES.facebook.usuario}`}
                className="text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 transition-colors duration-200"
              >
                <Facebook className="h-5 w-5" />
              </a>
              <a
                href={REDES_SOCIALES.instagram.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`DoApp en Instagram: ${REDES_SOCIALES.instagram.usuario}`}
                title={`Instagram · ${REDES_SOCIALES.instagram.usuario}`}
                className="text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 transition-colors duration-200"
              >
                <Instagram className="h-5 w-5" />
              </a>
              <a
                href={REDES_SOCIALES.x.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`DoApp en X: ${REDES_SOCIALES.x.usuario}`}
                title={`X · ${REDES_SOCIALES.x.usuario}`}
                className="text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 transition-colors duration-200"
              >
                <IconoX className="h-5 w-5" />
              </a>
              <a
                href={REDES_SOCIALES.linkedin.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`DoApp en LinkedIn: ${REDES_SOCIALES.linkedin.usuario}`}
                title={`LinkedIn · ${REDES_SOCIALES.linkedin.usuario}`}
                className="text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 transition-colors duration-200"
              >
                <Linkedin className="h-5 w-5" />
              </a>
            </div>
            <DescargarApk variante="pie" />
            <MediosDePago className="mt-4 !items-start" />
          </div>

          {/* Enlaces Rápidos */}
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4 uppercase tracking-widest">
              {t('footer.quickLinks')}
            </h3>
            <ul className="space-y-2">
              <li>
                <Link
                  to="/"
                  className="text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 transition text-sm"
                >
                  {t('footer.searchJobs')}
                </Link>
              </li>
              <li>
                <Link
                  to="/contracts/create"
                  className="text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 transition text-sm"
                >
                  {t('footer.publishJob')}
                </Link>
              </li>
              {features.blog && (
              <li>
                <Link
                  to="/blog"
                  className="text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 transition text-sm"
                >
                  Blog
                </Link>
              </li>
              )}
              <li>
                <Link
                  to="/help"
                  className="text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 transition text-sm"
                >
                  {t('footer.helpCenter')}
                </Link>
              </li>
              <li>
                <Link
                  to="/contact"
                  className="text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 transition text-sm"
                >
                  {t('footer.contact')}
                </Link>
              </li>
              {features.advertisements && (
              <li>
                <Link
                  to="/publicidad"
                  className="text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 transition text-sm"
                >
                  {t('footer.advertise', 'Publicitá en DOAPP')}
                </Link>
              </li>
              )}
              {/* Encuesta de mercado (pública, con regalo) e invitación de amigos (pedido del dueño, 2026-12-05: enlaces visibles). La invitación pide cuenta: sin sesión lleva al ingreso y vuelve. */}
              <li>
                <Link
                  to="/encuesta"
                  data-testid="pie-encuesta"
                  className="text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 transition text-sm"
                >
                  {t('footer.survey', 'Encuesta de DOAPP')}
                </Link>
              </li>
              <li>
                <Link
                  to="/referrals"
                  data-testid="pie-invitar"
                  className="text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 transition text-sm"
                >
                  {t('dashboard.inviteAndEarn', 'Invita y Gana')}
                </Link>
              </li>
              {features.sitemap && (
              <li>
                <Link
                  to="/sitemap"
                  className="text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 transition text-sm"
                >
                  {t('footer.sitemap')}
                </Link>
              </li>
              )}
            </ul>
          </div>

          {/* Legal */}
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4 uppercase tracking-widest">
              {t('footer.legal')}
            </h3>
            <ul className="space-y-2">
              <li>
                <Link
                  to="/legal/terminos-y-condiciones"
                  className="text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 transition text-sm"
                >
                  {t('footer.terms')}
                </Link>
              </li>
              <li>
                <Link
                  to="/legal/privacidad"
                  className="text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 transition text-sm"
                >
                  {t('footer.privacy')}
                </Link>
              </li>
              <li>
                <Link
                  to="/legal/cookies"
                  className="text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 transition text-sm"
                >
                  {t('footer.cookies')}
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => guardarEleccionDeCookies(null)}
                  className="text-left text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 transition text-sm"
                >
                  {t('footer.cookiePreferences', 'Preferencias de cookies')}
                </button>
              </li>
              <li>
                <Link
                  to="/legal/disputas"
                  className="text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 transition text-sm"
                >
                  {t('footer.disputes')}
                </Link>
              </li>
            </ul>
          </div>

          {/* Contacto */}
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4 uppercase tracking-widest">
              {t('footer.contactInfo')}
            </h3>
            <ul className="space-y-3">
              <li className="flex items-start gap-2 text-slate-500 dark:text-slate-400 text-sm">
                <MapPin className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <span>{t('footer.location')}</span>
              </li>
              <li className="flex items-start gap-2 text-slate-500 dark:text-slate-400 text-sm">
                <Mail className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <a href="mailto:support@doapparg.com" className="hover:text-sky-600 dark:hover:text-sky-400 transition">
                  support@doapparg.com
                </a>
              </li>
              {TELEFONO && (
                <li className="flex items-start gap-2 text-slate-500 dark:text-slate-400 text-sm">
                  <Phone className="h-4 w-4 mt-0.5 flex-shrink-0" />
                  <a data-testid="telefono-de-contacto" href={TELEFONO.enlace} className="hover:text-sky-600 dark:hover:text-sky-400 transition">
                    {TELEFONO.texto}
                  </a>
                </li>
              )}
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="mt-10 pt-8 border-t border-slate-200/80 dark:border-slate-800/60">
          <div className="flex flex-col md:flex-row justify-between items-center gap-4">
            <p className="text-slate-500 dark:text-slate-400 text-sm text-center md:text-left">
              © {currentYear} DOAPP. {t('footer.allRightsReserved')}
            </p>

            <div className="flex flex-col sm:flex-row items-center gap-4">
              {/* Language Selector */}
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-gray-600 dark:text-gray-400" />
                <div className="flex gap-2">
                  <button
                    onClick={() => handleLanguageChange("es")}
                    className={`px-3 py-1 text-sm rounded-md transition-colors ${
                      currentLanguage === "es"
                        ? "bg-sky-600 text-white font-medium"
                        : "text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400"
                    }`}
                  >
                    ES
                  </button>
                  <button
                    onClick={() => handleLanguageChange("en")}
                    className={`px-3 py-1 text-sm rounded-md transition-colors ${
                      currentLanguage === "en"
                        ? "bg-sky-600 text-white font-medium"
                        : "text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400"
                    }`}
                  >
                    EN
                  </button>
                </div>
              </div>

              {/* Other Links */}
              <div className="flex gap-6 text-sm">
                <Link
                  to="/sitemap"
                  className="text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 transition-colors duration-200"
                >
                  {t('footer.sitemap')}
                </Link>
                <Link
                  to="/accessibility"
                  className="text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 transition-colors duration-200"
                >
                  {t('footer.accessibility')}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
