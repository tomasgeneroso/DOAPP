import { useState, useEffect } from "react";
import InfoIcono from "../components/ui/InfoIcono";
import { getImageUrl } from '@/utils/imageUrl';
import { Helmet } from "react-helmet-async";
import { useTranslation } from "react-i18next";
import { useAuth } from "../hooks/useAuth";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import InsuranceUpload from "../components/InsuranceUpload";
import MatriculaArchivos from "../components/MatriculaArchivos";
import { PROFESIONES_REGULADAS } from "../../shared/perfil/profesionesReguladas";
import AttentionDot from "../components/AttentionDot";
import CredibilityBadge from "../components/CredibilityBadge";
import KycButton from "../components/KycButton";
import { diditEncendido } from "../utils/kycCallback";
import DniUploader from "../components/DniUploader";
import PhoneVerification from "../components/PhoneVerification";
import AddressAutocomplete from "../components/ui/AddressAutocomplete";
import SeccionSegura from "../components/ui/SeccionSegura";
import CambiarContrasena from "../components/CambiarContrasena";
import CuentasVinculadas from "../components/CuentasVinculadas";
import CerrarSesiones from "../components/CerrarSesiones";
import EmailVerification from "../components/EmailVerification";
import MembershipStatus from "../components/MembershipStatus";
import CanjearCodigoDeFamilia from "../components/CanjearCodigoDeFamilia";
import ProfilePromotion from "../components/profile/ProfilePromotion";
import { usePendingTasks } from "../hooks/usePendingTasks";
import {
  User,
  MapPin,
  CreditCard,
  Save,
  AlertCircle,
  CheckCircle2,
  Tag,
  Bell,
  FileText,
  MessageCircle,
  HelpCircle,
  PlayCircle,
  Briefcase,
  Crown,
  Megaphone,
  Upload,
  ShieldCheck,
  Lock,
  X,
} from "lucide-react";
import { JOB_CATEGORIES } from "../../shared/constants/categories";
import { FormField } from "../components/ui/FormField";
import { useOnboarding } from "../hooks/useOnboarding";
import { cuilCoincideConDni, cuilValido, dniValido, explicarCuilInvalido, formatearCuil } from "../../shared/identidad/documentos";
import { COMMISSION_RATES, MEMBERSHIP_PRICES_EUR } from "../../shared/constants/membershipPricing";
import { POLITICAS } from "../../shared/constants/policies";
import { MINIMUM_COMMISSION_EUR } from "../../shared/pricing/minimums";
import Transicion from "../components/ui/Transicion";
import Pestanas from "../components/ui/Pestanas";
import { useEditorDeFotos } from "../hooks/useEditorDeFotos";
import AvatarConInicial from "../components/ui/AvatarConInicial";
import SelectorDeBanco from "../components/ui/SelectorDeBanco";
import ZonaDeTrabajo, { type Zona } from "../components/perfil/ZonaDeTrabajo";
import SelectorDeRubros from "../components/perfil/SelectorDeRubros";
import { ubicarDireccion } from "../../shared/geo/ubicar";

type TabType = "basic" | "membership" | "promotion" | "verification" | "security" | "profession" | "address" | "banking" | "notifications" | "help";

const PESTANAS_VALIDAS: TabType[] = ["basic", "membership", "promotion", "verification", "security", "profession", "address", "banking", "notifications", "help"];

const NOMBRE_DE_LA_PESTANA: Record<TabType, string> = {
  basic: "Información Básica",
  membership: "Membresía",
  promotion: "Promocionar perfil",
  verification: "Verificación",
  security: "Seguridad",
  profession: "Profesión y matrícula",
  address: "Domicilio y zona de trabajo",
  banking: "Banca",
  notifications: "Notificaciones y Posts",
  help: "Ayuda",
};

/** En qué pestaña está el dato que el servidor rechazó (por el código de error o, si no lo trae, por lo que dice el mensaje). */
function pestanaDelError(codigo?: string | null, mensaje?: string | null): TabType | null {
  if (codigo && /^DNI_/.test(codigo)) return "basic";
  if (codigo && /^CUIL_/.test(codigo)) return "banking";
  const m = String(mensaje || "").toLowerCase();
  if (/cuil|cuit|fiscal/.test(m)) return "banking";
  if (/dni|documento/.test(m)) return "basic";
  if (/cbu|alias|bancari|titular/.test(m)) return "banking";
  if (/dirección|direccion|calle|postal|ciudad|provincia/.test(m)) return "address";
  if (/matr[ií]cula|profesi[oó]n/.test(m)) return "profession";
  if (/tel[eé]fono|nombre/.test(m)) return "basic";
  return null;
}

const API_URL = import.meta.env.VITE_API_URL || '/api';

// ── Profesiones reguladas que requieren matrícula ─────────────────────────
const REGULATED_PROFESSIONS: readonly string[] = PROFESIONES_REGULADAS;
const PROFESSION_OPTIONS = [
  { value: '', label: 'Sin especificar' },
  { value: 'gasista', label: 'Gasista matriculado' },
  { value: 'electricista', label: 'Electricista matriculado' },
  { value: 'plomero', label: 'Plomero' },
  { value: 'maestro_mayor_obras', label: 'Maestro Mayor de Obras' },
  { value: 'instalador_aire', label: 'Instalador de Aire Acondicionado / Termomecánica' },
  { value: 'pintor', label: 'Pintor' },
  { value: 'carpintero', label: 'Carpintero' },
  { value: 'jardinero', label: 'Jardinero' },
  { value: 'limpieza', label: 'Limpieza' },
  { value: 'mecanico', label: 'Mecánico' },
  { value: 'otro', label: 'Otro' },
];

function ProfessionTab({
  profession, setProfession,
  licenseNumber, setLicenseNumber,
  licenseCategory, setLicenseCategory,
  licenseCertNumber, setLicenseCertNumber,
  licenseDocumentUrl, setLicenseDocumentUrl,
  licenseDocumentBackUrl, setLicenseDocumentBackUrl,
  licenseVerified,
  licenseVerificationStatus,
  licenseRejectedReason,
  token,
}: {
  profession: string; setProfession: (v: string) => void;
  licenseNumber: string; setLicenseNumber: (v: string) => void;
  licenseCategory: string; setLicenseCategory: (v: string) => void;
  licenseCertNumber: string; setLicenseCertNumber: (v: string) => void;
  licenseDocumentUrl: string; setLicenseDocumentUrl: (v: string) => void;
  licenseDocumentBackUrl: string; setLicenseDocumentBackUrl: (v: string) => void;
  licenseVerified: boolean;
  licenseVerificationStatus?: string;
  licenseRejectedReason?: string;
  token: string;
}) {
  const { t } = useTranslation();
  const isRegulated = REGULATED_PROFESSIONS.includes(profession);

  const profLabel = t(`professions.${profession || 'unspecified'}`, PROFESSION_OPTIONS.find(p => p.value === profession)?.label || '');

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-semibold text-gray-900 dark:text-white flex items-center gap-2">
        <Briefcase className="w-5 h-5 text-sky-500" />
        {t('settings.professionTitle', 'Profesión y matrícula')}
      </h2>

      {/* Selector de profesión */}
      <div>
        <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
          {t('settings.professionLabel', 'Profesión')}
        </label>
        <select
          value={profession}
          onChange={e => setProfession(e.target.value)}
          className="w-full px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
        >
          {PROFESSION_OPTIONS.map(opt => (
            <option key={opt.value} value={opt.value}>{t(`professions.${opt.value || 'unspecified'}`, opt.label)}</option>
          ))}
        </select>
        {isRegulated && (
          <p className="mt-2 text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1">
            <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
            Esta profesión requiere matrícula, categoría, número de certificado y foto/PDF del documento.
          </p>
        )}
      </div>

      {/* Campos de matrícula — solo para profesiones reguladas */}
      {isRegulated && (
        <div className="space-y-4 bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-700 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-1">
            {licenseVerificationStatus === 'approved' || licenseVerified ? (
              // "Declarada", not "verificada por DOAPP": the admin check is a
              // records check against no authoritative registry, so claiming to
              // have verified it would be telling the user something untrue.
              <span className="flex items-center gap-1.5 text-green-600 dark:text-green-400 text-sm font-semibold">
                <ShieldCheck className="w-4 h-4" /> Matrícula declarada
              </span>
            ) : licenseVerificationStatus === 'rejected' ? (
              <div className="w-full">
                <span className="flex items-center gap-1.5 text-red-600 dark:text-red-400 text-sm font-semibold">
                  <AlertCircle className="w-4 h-4" /> Matrícula rechazada
                </span>
                {licenseRejectedReason && (
                  <p className="mt-1 text-xs text-red-500 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded p-2">
                    Motivo: {licenseRejectedReason}
                  </p>
                )}
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Actualizá tus documentos y guardá los cambios para volver a solicitar revisión.
                </p>
              </div>
            ) : (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Tu matrícula quedará registrada en tu perfil como declarada. Por el momento DOAPP no verifica matrículas contra los registros oficiales.
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
                Número de matrícula <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={licenseNumber}
                onChange={e => setLicenseNumber(e.target.value)}
                placeholder={t('settings.licenseNumberPlaceholder')}
                required={isRegulated}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
                Categoría <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={licenseCategory}
                onChange={e => setLicenseCategory(e.target.value)}
                placeholder={t('settings.licenseCategoryPlaceholder')}
                required={isRegulated}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
                N° de certificado <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={licenseCertNumber}
                onChange={e => setLicenseCertNumber(e.target.value)}
                placeholder={t('settings.licenseCertPlaceholder')}
                required={isRegulated}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 text-sm"
              />
            </div>
          </div>

          {/* Archivos de la matrícula: hasta 2 (foto o PDF), encriptados */}
          <MatriculaArchivos
            token={token}
            frente={licenseDocumentUrl}
            dorso={licenseDocumentBackUrl}
            setFrente={setLicenseDocumentUrl}
            setDorso={setLicenseDocumentBackUrl}
          />
        </div>
      )}

      {/* Preview para profesiones no reguladas */}
      {!isRegulated && (
        <div className="bg-sky-50 dark:bg-sky-900/10 border border-sky-200 dark:border-sky-700 rounded-xl p-4 space-y-4">
          <p className="text-sm text-sky-700 dark:text-sky-300">
            {profession ? (
              <>Tu profesión <strong>{profLabel}</strong> no requiere matrícula. Se mostrará en tu perfil público. </>
            ) : null}
            Si querés, podés sumar hasta 2 fotos o PDF de tu matrícula, título o certificados.
          </p>
          {/* El número también se pide acá: la tarea «Datos de matrícula» de Inicio se completa con número + documento, y sin este campo quien cargaba el documento
              en una profesión sin matrícula obligatoria se quedaba con el aviso y nada donde escribir el número. */}
          <div>
            <label htmlFor="numeroDeMatricula" className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
              Número de matrícula o título
            </label>
            <input
              id="numeroDeMatricula"
              type="text"
              value={licenseNumber}
              onChange={e => setLicenseNumber(e.target.value)}
              placeholder={t('settings.licenseNumberPlaceholder')}
              className="w-full sm:max-w-sm px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 text-sm"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Si cargás un documento, anotá acá su número y guardá los cambios.</p>
          </div>
          <MatriculaArchivos
            token={token}
            frente={licenseDocumentUrl}
            dorso={licenseDocumentBackUrl}
            setFrente={setLicenseDocumentUrl}
            setDorso={setLicenseDocumentBackUrl}
            opcional
          />
        </div>
      )}
    </div>
  );
}

export default function UserSettings() {
  const { user, token, refreshUser } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { startOnboarding } = useOnboarding();
  const { countFor, pending } = usePendingTasks();
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<TabType>("basic");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Errores del último guardado, por pestaña: se marcan en el menú y se muestran arriba de la pestaña que tiene el dato.
  const [erroresPorPestana, setErroresPorPestana] = useState<Partial<Record<TabType, string>>>({});

  // Avatar upload
  const [avatarUploading, setAvatarUploading] = useState(false);
  // El aviso de la foto va JUNTO a la foto: el cartel de arriba de la página quedaba fuera de la vista y el error pasaba desapercibido.
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);

  // Handle tab from URL query parameter
  useEffect(() => {
    const tabParam = searchParams.get("tab");
    if (window.location.hash === "#promocion") {
      // /settings#promocion (el aviso de publicidad) abre la pestaña de promoción
      setActiveTab("promotion");
    } else if (tabParam === "legal") {
      // Información Legal ya no existe: el DNI está en Información Básica
      setActiveTab("basic");
    } else if (tabParam === "basic" && window.location.hash === "#verificacion") {
      // Enlaces viejos (y avisos guardados): la verificación ya no está en Información Básica.
      setActiveTab("verification");
    } else if (tabParam && (PESTANAS_VALIDAS as string[]).includes(tabParam)) {
      setActiveTab(tabParam as TabType);
    }
  }, [searchParams]);

  // El aviso «Configuración actualizada correctamente» se desvanece solo (el de error dura más: hay que poder leerlo).
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), message.type === "success" ? 4000 : 9000);
    return () => clearTimeout(timer);
  }, [message]);

  // End of the attention trail: /settings?tab=verification#verificacion scrolls the
  // user straight to the section that resolves the pending task.
  useEffect(() => {
    if (activeTab !== "verification" || window.location.hash !== "#verificacion") return;
    const timer = setTimeout(() => {
      document.getElementById("verificacion")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
    return () => clearTimeout(timer);
  }, [activeTab]);

  // Basic info
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");

  // Address
  const [street, setStreet] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [postalCode, setPostalCode] = useState("");
  // Código postal que sugiere la ubicación de la dirección elegida (OpenStreetMap): se completa solo si el campo está vacío; si ya hay otro, se ofrece.
  const [cpSugerido, setCpSugerido] = useState<string | null>(null);
  const [country, setCountry] = useState("Argentina");

  // Banking
  const [accountHolder, setAccountHolder] = useState("");
  const [bankType, setBankType] = useState<"mercadopago" | "otro">("mercadopago");
  const [bankName, setBankName] = useState("");
  const [accountType, setAccountType] = useState<"savings" | "checking">("savings");
  const [cbu, setCbu] = useState("");
  const [cbuMasked, setCbuMasked] = useState(""); // Original masked CBU from server
  const [alias, setAlias] = useState("");

  // Legal
  const [dni, setDni] = useState("");
  const [taxStatus, setTaxStatus] = useState<"freelancer" | "autonomo" | "monotributo" | "responsable_inscripto">("freelancer");
  const [taxId, setTaxId] = useState("");

  // Interests
  // Rubros y zona de trabajo (pedido del dueño, 2026-11-12)
  const [workCategories, setWorkCategories] = useState<string[]>([]);
  const [workAny, setWorkAny] = useState(false);
  const [workRadiusKm, setWorkRadiusKm] = useState<number | null>(null);
  const [workZones, setWorkZones] = useState<Zona[]>([]);

  // Profesión y matrícula
  const [profession, setProfession] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [licenseCategory, setLicenseCategory] = useState("");
  const [licenseCertNumber, setLicenseCertNumber] = useState("");
  const [licenseDocumentUrl, setLicenseDocumentUrl] = useState("");
  const [licenseDocumentBackUrl, setLicenseDocumentBackUrl] = useState("");
  const [licenseVerified, setLicenseVerified] = useState(false);
  const [licenseVerificationStatus, setLicenseVerificationStatus] = useState<string>('pending');
  const [licenseRejectedReason, setLicenseRejectedReason] = useState("");

  // Notifications
  // «Notificaciones y Posts» tiene dos pestañas (pedido del dueño, 2026-11-24).
  const [subpestanaDeAvisos, setSubpestanaDeAvisos] = useState<"notificaciones" | "posts">("notificaciones");
  const [notifPrefs, setNotifPrefs] = useState<{ email: boolean; push: boolean; sms: boolean; newMessage: boolean; jobUpdate: boolean; contractUpdate: boolean; paymentUpdate: boolean; marketing: boolean; canBeTagged?: boolean }>({
    email: true,
    push: true,
    sms: false,
    newMessage: true,
    jobUpdate: true,
    contractUpdate: true,
    paymentUpdate: true,
    marketing: false,
    canBeTagged: true,
  });

  useEffect(() => {
    if (user) {
      setName(user.name || "");
      setPhone(user.phone || "");
      setStreet(user.address?.street || "");
      setCity(user.address?.city || "");
      setState(user.address?.state || "");
      setPostalCode(user.address?.postalCode || "");
      setCountry(user.address?.country || "Argentina");
      setAccountHolder(user.bankingInfo?.accountHolder || "");
      setBankType(user.bankingInfo?.bankType || "mercadopago");
      setBankName(user.bankingInfo?.bankName || "");
      setAccountType(user.bankingInfo?.accountType || "savings");
      // CBU comes masked from server, store it separately
      setCbuMasked(user.bankingInfo?.cbu || "");
      setCbu(""); // Start with empty, user needs to re-enter to change
      setAlias(user.bankingInfo?.alias || "");
      setDni(user.dni || "");
      setTaxStatus(user.legalInfo?.taxStatus || "freelancer");
      setTaxId(user.legalInfo?.taxId || "");
      setWorkCategories(user.workCategories || []);
      setWorkAny(!!user.workAnyCategory);
      setWorkRadiusKm(user.workRadiusKm ?? null);
      setWorkZones(user.workZones || []);
      setProfession(user.profession || "");
      setLicenseNumber(user.licenseNumber || "");
      setLicenseCategory(user.licenseCategory || "");
      setLicenseCertNumber(user.licenseCertNumber || "");
      setLicenseDocumentUrl(user.licenseDocumentUrl || "");
      setLicenseDocumentBackUrl((user as any).licenseDocumentBackUrl || "");
      setLicenseVerified(user.licenseVerified || false);
      setLicenseVerificationStatus((user as any).licenseVerificationStatus || 'pending');
      setLicenseRejectedReason((user as any).licenseRejectedReason || "");
      if (user.notificationPreferences) {
        setNotifPrefs(user.notificationPreferences);
      }
    }
  }, [user]);

  // Mensaje de error del CUIL mientras se escribe (la misma regla que aplica el servidor al guardar).
  const cuilConError = (() => {
    const limpio = taxId.trim();
    if (!limpio) return null;
    if (!cuilValido(limpio)) return explicarCuilInvalido(limpio) || t('settings.legal.cuilInvalido', 'El CUIL/CUIT no es válido: revisá los números (11 dígitos).');
    if (!cuilCoincideConDni(limpio, dni)) return t('settings.legal.cuilNoCoincide', 'El CUIL no coincide con tu DNI: lleva adentro el número de DNI.');
    return null;
  })();

  // Quien ya verificó con Didit y todavía no tiene el CUIL: al abrir la pestaña se le pide al servidor que lo complete con lo que Didit leyó.
  useEffect(() => {
    if (activeTab !== "banking" || !user?.dniVerified || user?.legalInfo?.taxId) return;
    let cancelado = false;
    (async () => {
      try {
        const r = await fetch("/api/auth/kyc/status", { credentials: "include", headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (r.ok && !cancelado) await refreshUser();
      } catch {
        /* sin red: queda el campo para completar a mano */
      }
    })();
    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, user?.dniVerified]);

  const { editarUna: editarFoto, editor: editorDeFotos } = useEditorDeFotos();

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const elegido = e.target.files?.[0];
    e.target.value = '';
    if (!elegido) return;
    // Rotar, centrar y recortar antes de subirla (cancelar = no cambia la foto)
    const file = await editarFoto(elegido, { aspect: 1, cropShape: 'round', titulo: 'Editar foto de perfil' });
    if (!file) return;
    setAvatarError(null);
    setAvatarPreview(URL.createObjectURL(file));
    setAvatarUploading(true);
    try {
      const formData = new FormData();
      formData.append('avatar', file);
      const res = await fetch(`${API_URL}/auth/upload-avatar`, {
        method: 'POST',
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      const data = await res.json();
      if (data.success && data.avatar) {
        await refreshUser();
        // Se comprueba que la foto guardada de verdad se pueda mostrar: así, si el servidor no la entrega, se dice acá y no al actualizar la página.
        const seMuestra = await new Promise<boolean>((resolve) => {
          const prueba = new Image();
          prueba.onload = () => resolve(true);
          prueba.onerror = () => resolve(false);
          prueba.src = `${getImageUrl(data.avatar)}${String(data.avatar).includes('?') ? '&' : '?'}v=${Date.now()}`;
        });
        if (seMuestra) {
          setMessage({ type: 'success', text: 'Foto de perfil actualizada' });
        } else {
          setAvatarError('La foto se subió, pero el servidor no pudo mostrarla todavía. Probá actualizar la página; si sigue sin verse, escribinos desde Ayuda y lo resolvemos.');
        }
      } else {
        throw new Error(data.message || 'No se pudo subir la imagen');
      }
    } catch (err: any) {
      const texto = err.message || 'No se pudo subir la imagen';
      setAvatarError(texto);
      setMessage({ type: 'error', text: texto });
      setAvatarPreview(null);
    } finally {
      setAvatarUploading(false);
    }
  };

  /** Muestra el error, lo marca en el menú y lleva a la pestaña que tiene el dato (si se sabe cuál es). */
  const marcarError = (tab: TabType | null, texto: string) => {
    if (tab) {
      setErroresPorPestana({ [tab]: texto });
      setActiveTab(tab);
    }
    setMessage({ type: "error", text: tab ? `${texto} (en «${NOMBRE_DE_LA_PESTANA[tab]}»)` : texto });
  };

  const handleSave = async () => {
    setMessage(null);
    setErroresPorPestana({});

    // Lo que ya se puede saber acá no hace falta mandarlo: se avisa en la pestaña donde está el dato.
    if (cuilConError) {
      marcarError("banking", cuilConError);
      return;
    }
    if (dni && !user?.dniVerified && !dniValido(dni)) {
      marcarError("basic", "El DNI debe tener entre 7 y 9 dígitos, solo números.");
      return;
    }

    setLoading(true);

    // Punto base de la zona de trabajo: el CENTRO de la ciudad y provincia del domicilio (la calle y el número no se mandan a ningún buscador). Sirve para filtrar el muro por radio.
    let puntoBase: { lat: number; lon: number } | null | undefined;
    if ((city.trim() || state.trim()) && (city !== (user?.address?.city || "") || state !== (user?.address?.state || "") || user?.workLatitude == null)) {
      try {
        const control = new AbortController();
        const corte = setTimeout(() => control.abort(), 6000);
        puntoBase = await ubicarDireccion({ lugar: [city.trim(), state.trim()].filter(Boolean).join(", ") }, { signal: control.signal });
        clearTimeout(corte);
      } catch {
        puntoBase = undefined; // sin respuesta del buscador: se guarda todo lo demás y el punto queda como estaba
      }
    }

    try {
      const response = await fetch("/api/auth/settings", {
        method: "PUT",
        credentials: 'include',
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          name,
          phone,
          address: { street, city, state, postalCode, country },
          bankingInfo: {
            accountHolder,
            bankType,
            bankName,
            accountType,
            // Only send CBU if user entered a new one (22 digits)
            ...(cbu && cbu.length === 22 ? { cbu } : {}),
            alias,
          },
          // El DNI viaja aparte (es la clave de la cuenta; el servidor valida que no se repita). Verificado con Didit no se manda.
          ...(dni && !user?.dniVerified ? { dni } : {}),
          legalInfo: { taxStatus, taxId },
          workCategories,
          workAnyCategory: workAny,
          workRadiusKm,
          workZones,
          ...(puntoBase ? { workLatitude: puntoBase.lat, workLongitude: puntoBase.lon } : {}),
          notificationPreferences: notifPrefs,
          profession: profession || null,
          licenseNumber: licenseNumber || null,
          licenseCategory: licenseCategory || null,
          licenseCertNumber: licenseCertNumber || null,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        const texto = data.message || "Error al actualizar configuración";
        marcarError(pestanaDelError(data.code, texto), texto);
        return;
      }

      setMessage({ type: "success", text: "Configuración actualizada correctamente" });
      await refreshUser();
    } catch (error: any) {
      setMessage({ type: "error", text: error.message || "Error al actualizar" });
    } finally {
      setLoading(false);
    }
  };


  // A tab lights up when any unfinished task declares it as its owner, so
  // adding a task to the registry lights the whole trail with no extra wiring.
  const dotFor = (tabId: string) => {
    const count = countFor(tabId as any);
    if (!count) return null;
    const priority = pending.find((task) => task.section === tabId)?.priority ?? null;
    return <AttentionDot priority={priority} count={count} />;
  };

  const verificationTasks = pending.filter((task) => task.section === "verification");
  /** Lo que falta en la pestaña abierta (la de verificación ya lo muestra por su cuenta). */
  const pendientesDeLaPestana = activeTab === "verification" ? [] : pending.filter((task) => task.section === activeTab);
  const falta = (id: string) => pending.some((task) => task.id === id);

  const tabs = [
    { id: "basic", label: t('settings.tabs.basic'), icon: User },
    { id: "verification", label: "Verificación", icon: ShieldCheck },
    { id: "security", label: "Seguridad", icon: Lock },
    { id: "profession", label: "Profesión y matrícula", icon: Briefcase },
    { id: "address", label: "Domicilio y zona", icon: MapPin },
    { id: "banking", label: t('settings.tabs.banking'), icon: CreditCard },
    { id: "notifications", label: t('settings.tabs.notifications'), icon: Bell },
    // Membresía y Promocionar perfil van al final, antes de la ayuda (pedido del dueño, 2026-11-23).
    { id: "membership", label: "Membresía", icon: Crown },
    { id: "promotion", label: "Promocionar perfil", icon: Megaphone },
    { id: "help", label: t('settings.tabs.help'), icon: HelpCircle },
  ];

  return (
    <>
      <Helmet>
        <title>{t('settings.pageTitle')} - DoApp</title>
      </Helmet>
      <div className="container mx-auto max-w-6xl py-8 px-4">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-8">
          {t('settings.pageTitle')}
          <InfoIcono ayuda="Configuración" className="ml-2" />
        </h1>

        <Transicion mostrar={!!message}>
          {message && (
            <div
              role={message.type === "error" ? "alert" : "status"}
              className={`mb-6 p-4 rounded-xl flex items-center gap-2 ${
                message.type === "success"
                  ? "bg-green-50 dark:bg-green-900/20 text-green-800 dark:text-green-300"
                  : "bg-red-50 dark:bg-red-900/20 text-red-800 dark:text-red-300"
              }`}
            >
              {message.type === "success" ? (
                <CheckCircle2 className="h-5 w-5" />
              ) : (
                <AlertCircle className="h-5 w-5" />
              )}
              <span>{message.text}</span>
            </div>
          )}
        </Transicion>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Tabs sidebar */}
          <div className="lg:col-span-1">
            <nav className="space-y-1">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    data-guia={`pestana-${tab.id}`}
                    onClick={() => setActiveTab(tab.id as TabType)}
                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-left transition-colors ${
                      activeTab === tab.id
                        ? "bg-sky-50 dark:bg-sky-900/20 text-sky-600 dark:text-sky-400 font-medium"
                        : "text-gray-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <Icon className="h-5 w-5" />
                    <span className="flex-1">{tab.label}</span>
                    {erroresPorPestana[tab.id as TabType] ? (
                      <span title={erroresPorPestana[tab.id as TabType]} className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-xs font-bold text-white" aria-label="Tiene un error">!</span>
                    ) : (
                      dotFor(tab.id)
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Content */}
          <div className="lg:col-span-3">
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-6">
              <Transicion mostrar={!!erroresPorPestana[activeTab]}>
                {erroresPorPestana[activeTab] && (
                  <div role="alert" className="mb-6 flex items-start gap-2 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-3 text-sm text-red-700 dark:text-red-300">
                    <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                    <span><strong>No se guardó:</strong> {erroresPorPestana[activeTab]}</span>
                  </div>
                )}
              </Transicion>
              {pendientesDeLaPestana.length > 0 && (
                <div role="note" className="mb-6 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-100">
                  <p className="font-semibold">Te falta completar en esta pestaña:</p>
                  <ul className="mt-2 space-y-1">
                    {pendientesDeLaPestana.map((task) => (
                      <li key={task.id}>
                        <strong>{task.label}</strong>: {task.desc}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {activeTab === "basic" && (
                <div className="space-y-6">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {t('settings.tabs.basic')}
                  </h2>

                  {/* Avatar upload */}
                  <div className="flex items-center gap-5">
                    <div className="relative">
                      <AvatarConInicial
                        src={avatarPreview || (user?.avatar ? getImageUrl(user.avatar) : null)}
                        nombre={user?.name}
                        className="w-20 h-20 rounded-full border-2 border-slate-200 dark:border-slate-600 text-2xl"
                      />
                      {avatarUploading && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/40 rounded-full">
                          <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                        Foto de perfil
                      </label>
                      <label data-guia="perfil-foto" className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-sky-600 dark:text-sky-400 border border-sky-300 dark:border-sky-700 rounded-lg hover:bg-sky-50 dark:hover:bg-sky-900/20 transition-colors">
                        <Upload className="h-4 w-4" />
                        {avatarUploading ? 'Subiendo...' : 'Cambiar foto'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          disabled={avatarUploading}
                          onChange={handleAvatarChange}
                        />
                      </label>
                      <p className="text-xs text-slate-400 mt-1">{t('settings.avatarHint5mb')}</p>
                      {avatarError && (
                        <p role="alert" data-testid="error-de-la-foto" className="mt-2 max-w-sm rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">
                          {avatarError}
                        </p>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                      {t('settings.basic.email')}
                    </label>
                    <input
                      type="email"
                      value={user?.email || ""}
                      disabled
                      className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 cursor-not-allowed"
                    />
                    <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                      {t('settings.basic.emailHint')}
                    </p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                      {t('settings.basic.fullName')}
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                      {t('settings.legal.dni', 'DNI')}
                    </label>
                    <input
                      id="settings-dni"
                      aria-invalid={falta("dni_number") || undefined}
                      type="text"
                      inputMode="numeric"
                      value={dni}
                      readOnly={!!user?.dniVerified}
                      onChange={(e) => setDni(e.target.value.replace(/[^\d.\s]/g, ""))}
                      placeholder="12345678"
                      maxLength={11}
                      className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 read-only:bg-slate-100 dark:read-only:bg-slate-800 read-only:cursor-not-allowed"
                    />
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {user?.dniVerified
                        ? t('settings.legal.dniVerified', 'Verificado con Didit: no se puede cambiar. Si hay un error, escribinos desde el Centro de ayuda.')
                        : diditEncendido(user)
                          ? t('settings.legal.dniHelp', 'Es la clave de tu cuenta: no se puede repetir. Si verificás tu identidad con Didit, se completa solo con el de tu documento.')
                          : t('settings.legal.dniHelpSinDidit', 'Es la clave de tu cuenta: no se puede repetir.')}
                    </p>
                  </div>
                  <FormField
                    id="settings-phone"
                    label={t('settings.basic.phone')}
                    help={t(
                      'auth.phoneHelp',
                      'Con característica y sin el 15. Por ejemplo: +54 11 1234-5678. Lo verificamos con un código por WhatsApp.'
                    )}
                    privado
                    note={t(
                      'auth.phonePrivacy',
                      'Solo lo usamos para avisarte de tus contratos y para que podamos contactarte si hay un problema con un trabajo. No aparece en tu perfil, no se lo damos a otros usuarios y no lo usamos para publicidad.'
                    )}
                  >
                    {(field) => (
                      <input
                        {...field}
                        type="tel"
                        autoComplete="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+54 9 11 1234-5678"
                        className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                      />
                    )}
                  </FormField>
                  <p className="text-sm text-gray-600 dark:text-slate-400" data-testid="la-biografia-esta-en-el-perfil">
                    Tu biografía se escribe y se muestra desde tu{" "}
                    <Link to={user?.id ? `/profile/${user.id}` : "/profile"} className="font-medium text-sky-600 underline hover:text-sky-700 dark:text-sky-400">perfil</Link>.
                  </p>
                </div>
              )}

              {activeTab === "membership" && (
                <div className="space-y-6">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Mi membresía</h2>
                  <SeccionSegura nombre="Mi membresía"><MembershipStatus /></SeccionSegura>
                  <SeccionSegura nombre="Código de familia"><CanjearCodigoDeFamilia /></SeccionSegura>
                </div>
              )}

              {activeTab === "promotion" && (
                <div id="promocion" className="space-y-6 scroll-mt-24">
                  <SeccionSegura nombre="Promoción del perfil"><ProfilePromotion /></SeccionSegura>
                </div>
              )}

              {activeTab === "verification" && (
                <div className="space-y-6">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Verificación</h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    Verificar tu perfil le da confianza a quien te contrata y te habilita a publicar, postularte y cobrar.
                  </p>
                  {/* Verification — destination of the attention trail.
                      Everything here already existed elsewhere (KycButton on the
                      profile, the uploader inside signup); this is the first place
                      a registered user can actually reach it. */}
                  <div
                    id="verificacion"
                    className="scroll-mt-24 pt-6 border-t border-slate-200 dark:border-slate-700 space-y-4"
                  >
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                        Verificar mi perfil
                      </h3>
                      <CredibilityBadge credibility={(user as any)?.credibility} variant="compact" />
                    </div>

                    {verificationTasks.length > 0 && (
                      <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-900/10 p-3">
                        <p className="text-sm font-medium text-amber-800 dark:text-amber-300 mb-1.5">
                          Te falta completar:
                        </p>
                        <ul className="space-y-1">
                          {verificationTasks.map((task) => (
                            <li key={task.id} className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-300/90">
                              <AttentionDot priority={task.priority} className="mt-1.5" />
                              <span>
                                <strong className="font-medium">{t(task.labelKey, task.label)}</strong>
                                {task.status === "in_review" && " — en revisión"}
                                {task.status === "rejected" && " — rechazado, volvé a intentar"}
                                <span className="block text-xs opacity-80">{t(task.descKey, task.desc)}</span>
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <SeccionSegura nombre="Credibilidad"><CredibilityBadge credibility={(user as any)?.credibility} variant="full" /></SeccionSegura>

                    <div className="space-y-2">
                      <h4 className="text-sm font-medium text-gray-700 dark:text-slate-300">
                        {diditEncendido(user) || (user as any)?.dniVerified ? 'Verificación automática' : 'Identidad'}
                      </h4>
                      {/* Con la verificación de Didit apagada (regla del dueño, 2026-11-11) solo se pide el número de DNI: no hay botón de Didit ni carga de documentos. */}
                      {!diditEncendido(user) && !(user as any)?.dniVerified && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Por ahora no hace falta verificar tu identidad con documento y selfie: alcanza con tu número de DNI, que cargás en Información básica.
                        </p>
                      )}
                      {(diditEncendido(user) || !!(user as any)?.dniVerified) && (
                        <KycButton verified={(user as any)?.dniVerified} kycStatus={(user as any)?.kycStatus} />
                      )}

                      {/* Manual upload is a fallback, not a parallel path, so it
                          sits directly under the automatic flow it replaces —
                          and only once that flow has actually failed.
                          The copy branches because the two ways of failing are
                          not the same: claiming "after N attempts" to someone
                          who never got to attempt anything (Didit unconfigured)
                          is telling them something untrue. The server applies
                          the same rule on /auth/dni-photos either way. */}
                      {(user as any)?.capabilities?.manualKyc && !(user as any)?.dniVerified && (
                        <div className="space-y-2 pt-3 pl-3 border-l-2 border-slate-200 dark:border-slate-700">
                          <h5 className="text-sm font-medium text-gray-700 dark:text-slate-300">
                            Documentación
                          </h5>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {((user as any)?.kycAttempts ?? 0) > 0
                              ? `La verificación automática no pudo completarse después de ${(user as any)?.kycAttempts} ${(user as any)?.kycAttempts === 1 ? 'intento' : 'intentos'}. Subí tu documento y lo revisamos a mano.`
                              : 'La verificación automática no está disponible en este momento. Subí tu documento y lo revisamos a mano.'}
                          </p>
                          <DniUploader />
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <h4 className="text-sm font-medium text-gray-700 dark:text-slate-300">
                        Correo electrónico
                      </h4>
                      <EmailVerification
                        email={(user as any)?.email}
                        verified={(user as any)?.isVerified}
                      />
                    </div>

                    {/* Con la versión real: en la beta el servidor no ofrece la verificación del teléfono */}
                    {(user as any)?.capabilities?.phoneVerification && (
                      <div className="space-y-2">
                        <h4 className="text-sm font-medium text-gray-700 dark:text-slate-300">
                          Teléfono
                        </h4>
                        <PhoneVerification
                          phone={(user as any)?.phone}
                          verified={(user as any)?.phoneVerified}
                          onVerified={() => refreshUser?.()}
                        />
                      </div>
                    )}
                  </div>

                </div>
              )}

              {activeTab === "security" && (
                <div className="space-y-8">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Seguridad</h2>
                  <CambiarContrasena />
                  <div className="border-t border-slate-200 dark:border-slate-700 pt-6">
                    <CuentasVinculadas />
                  </div>
                  <div className="border-t border-slate-200 dark:border-slate-700 pt-6">
                    <CerrarSesiones />
                  </div>
                </div>
              )}

              {activeTab === "profession" && (
                <ProfessionTab
                  profession={profession} setProfession={setProfession}
                  licenseNumber={licenseNumber} setLicenseNumber={setLicenseNumber}
                  licenseCategory={licenseCategory} setLicenseCategory={setLicenseCategory}
                  licenseCertNumber={licenseCertNumber} setLicenseCertNumber={setLicenseCertNumber}
                  licenseDocumentUrl={licenseDocumentUrl} setLicenseDocumentUrl={setLicenseDocumentUrl}
                  licenseDocumentBackUrl={licenseDocumentBackUrl} setLicenseDocumentBackUrl={setLicenseDocumentBackUrl}
                  licenseVerified={licenseVerified}
                  licenseVerificationStatus={licenseVerificationStatus}
                  licenseRejectedReason={licenseRejectedReason}
                  token={token || ''}
                />
              )}
              {activeTab === "profession" && profession && (
                <InsuranceUpload
                  token={token || ''}
                  initial={{
                    url: (user as any)?.insuranceDocumentUrl,
                    status: (user as any)?.insuranceVerificationStatus,
                    verified: (user as any)?.insuranceVerified,
                    rejectedReason: (user as any)?.insuranceRejectedReason,
                  }}
                />
              )}

              {activeTab === "address" && (
                <div className="space-y-6">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {t('settings.tabs.address')}
                  </h2>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                      {t('settings.address.street')}
                    </label>
                    <AddressAutocomplete
                      value={street}
                      onChange={setStreet}
                      onSelect={(s) => {
                        // Elegir una sugerencia completa la calle, la ciudad y la provincia (el código postal no lo da la API)
                        setStreet(s.calle);
                        if (s.ciudad) setCity(s.ciudad);
                        if (s.provincia) setState(s.provincia);
                        setCpSugerido(null);
                      }}
                      onCodigoPostal={(cp) => {
                        setCpSugerido(cp);
                        setPostalCode((actual) => actual || cp);
                      }}
                      placeholder={t('settings.address.streetPlaceholder')}
                      className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                    />
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Escribí la calle: te mostramos las que existen y los números que tienen. Al elegir una dirección completa, se completan la ciudad, la provincia y el código postal.</p>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                        {t('settings.address.city')}
                      </label>
                      <input
                        type="text"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder={t('settings.address.cityPlaceholder')}
                        className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                        {t('settings.address.state')}
                      </label>
                      <input
                        type="text"
                        value={state}
                        onChange={(e) => setState(e.target.value)}
                        placeholder={t('settings.address.statePlaceholder')}
                        className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                        {t('settings.address.postalCode')}
                      </label>
                      <input
                        type="text"
                        value={postalCode}
                        onChange={(e) => setPostalCode(e.target.value)}
                        placeholder={t('settings.address.postalCodePlaceholder')}
                        className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                      />
                      {cpSugerido && postalCode !== cpSugerido && (
                        <button type="button" onClick={() => setPostalCode(cpSugerido)} className="mt-1 text-xs text-sky-700 dark:text-sky-400 underline">
                          Sugerido por la ubicación: {cpSugerido} · usar
                        </button>
                      )}
                      {cpSugerido && postalCode === cpSugerido && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Sugerido según la ubicación de la dirección: revisalo.</p>}
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                        {t('settings.address.country')}
                      </label>
                      <input
                        type="text"
                        value={country}
                        onChange={(e) => setCountry(e.target.value)}
                        className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  </div>
                  <ZonaDeTrabajo ciudad={city} provincia={state} radioKm={workRadiusKm} onRadio={setWorkRadiusKm} zonas={workZones} onZonas={setWorkZones} centroInicial={user?.workLatitude != null && user?.workLongitude != null ? { lat: Number(user.workLatitude), lng: Number(user.workLongitude) } : null} />
                  {(user?.role === "doer" || user?.role === "both") && (
                    <section className="space-y-3 border-t border-slate-200 pt-6 dark:border-slate-700">
                      <h3 className="text-base font-semibold text-gray-900 dark:text-white">Rubros</h3>
                      <SelectorDeRubros rubros={workCategories} cualquier={workAny} onRubros={setWorkCategories} onCualquier={setWorkAny} />
                    </section>
                  )}
                </div>
              )}

              {activeTab === "banking" && (
                <div className="space-y-6">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {t('settings.tabs.banking')}
                  </h2>
                  <div className="p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg">
                    <p className="text-sm text-amber-800 dark:text-amber-300 flex items-center gap-2">
                      <AlertCircle className="h-4 w-4" />
                      {t('settings.banking.confidentialNote')}
                    </p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                      {t('settings.banking.accountHolder')}
                    </label>
                    <input
                      type="text"
                      value={accountHolder}
                      onChange={(e) => setAccountHolder(e.target.value)}
                      placeholder={t('settings.banking.accountHolderPlaceholder')}
                      className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                      {t('settings.banking.bankType')}
                    </label>
                    <select
                      value={bankType}
                      onChange={(e) => setBankType(e.target.value as "mercadopago" | "otro")}
                      className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                    >
                      <option value="mercadopago">Mercado Pago</option>
                      <option value="otro">{t('settings.banking.otherBank')}</option>
                    </select>
                  </div>

                  {/* Payment timing notes based on bank type */}
                  {bankType === "mercadopago" ? (
                    <div className="p-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg">
                      <p className="text-sm text-green-800 dark:text-green-300 flex items-start gap-2">
                        <CheckCircle2 className="h-4 w-4 mt-0.5 flex-shrink-0" />
                        <span>
                          <strong>{t('settings.banking.fastPayments')}:</strong> {t('settings.banking.mercadopagoNote')}
                        </span>
                      </p>
                    </div>
                  ) : (
                    <div className="p-4 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg">
                      <p className="text-sm text-blue-800 dark:text-blue-300 flex items-start gap-2">
                        <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                        <span>
                          <strong>{t('settings.banking.bankTransfer')}:</strong> {t('settings.banking.bankTransferNote')}
                        </span>
                      </p>
                    </div>
                  )}

                  {bankType === "otro" && (
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                        {t('settings.banking.bankName')}
                      </label>
                      <SelectorDeBanco
                        value={bankName}
                        onChange={setBankName}
                        cbu={cbu}
                        className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                      {t('settings.banking.accountType')}
                    </label>
                    <select
                      value={accountType}
                      onChange={(e) => setAccountType(e.target.value as "savings" | "checking")}
                      className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                    >
                      <option value="savings">{t('settings.banking.savings')}</option>
                      <option value="checking">{t('settings.banking.checking')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                      {t('settings.banking.cbu')}
                    </label>
                    {cbuMasked && !cbu && (
                      <p className="text-xs text-green-600 dark:text-green-400 mb-1 flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3" />
                        {t('settings.banking.cbuSaved')}: {cbuMasked}
                      </p>
                    )}
                    <input
                      type="text"
                      value={cbu}
                      onChange={(e) => {
                        // Only allow numbers
                        const value = e.target.value.replace(/\D/g, '');
                        setCbu(value);
                      }}
                      placeholder={cbuMasked ? t('settings.banking.cbuChangePlaceholder') : t('settings.banking.cbuPlaceholder')}
                      maxLength={22}
                      className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                    />
                    {cbu && cbu.length !== 22 && (
                      <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                        {t('settings.banking.cbuError')} ({cbu.length}/22)
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                      {t('settings.banking.alias')}
                    </label>
                    <input
                      type="text"
                      value={alias}
                      onChange={(e) => setAlias(e.target.value)}
                      placeholder={t('settings.banking.aliasPlaceholder')}
                      className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                    />
                  </div>

                  {/* Datos fiscales: el estado fiscal y el CUIL/CUIT van con la banca (es lo que se factura y se cobra) */}
                  <div className="pt-6 border-t border-slate-200 dark:border-slate-700 space-y-6">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Datos fiscales</h3>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                      {t('settings.legal.taxStatus')}
                    </label>
                    <select
                      value={taxStatus}
                      onChange={(e) => setTaxStatus(e.target.value as typeof taxStatus)}
                      className="w-full px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                    >
                      <option value="freelancer">{t('settings.legal.freelancer')}</option>
                      <option value="autonomo">{t('settings.legal.autonomo')}</option>
                      <option value="monotributo">{t('settings.legal.monotributo')}</option>
                      <option value="responsable_inscripto">{t('settings.legal.responsableInscripto')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                      {t('settings.legal.cuil', 'CUIL / CUIT')}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={taxId}
                      onChange={(e) => setTaxId(e.target.value.replace(/[^\d\-\s]/g, ""))}
                      onBlur={() => setTaxId((v) => formatearCuil(v))}
                      placeholder="XX-XXXXXXXX-X"
                      maxLength={13}
                      className={`w-full px-4 py-2 rounded-lg border bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 ${cuilConError ? "border-red-400" : "border-slate-200 dark:border-slate-700"}`}
                    />
                    {cuilConError ? (
                      <p className="mt-1 text-xs text-red-600 dark:text-red-400">{cuilConError}</p>
                    ) : (
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {diditEncendido(user)
                          ? t('settings.legal.cuilHelp', 'Son 11 dígitos y lleva adentro tu DNI. Si verificás con Didit, se completa solo.')
                          : t('settings.legal.cuilHelpSinDidit', 'Son 11 dígitos y lleva adentro tu DNI.')}
                      </p>
                    )}
                  </div>
                  </div>
                </div>
              )}

              {activeTab === "notifications" && (
                <div className="space-y-6">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {t('settings.notifications.title')}
                  </h2>
                  <Pestanas
                    ariaLabel="Preferencias de notificaciones y posts"
                    testid="pestanas-de-notificaciones-y-posts"
                    valor={subpestanaDeAvisos}
                    onCambiar={setSubpestanaDeAvisos}
                    opciones={[
                      { id: "notificaciones" as const, texto: "Notificaciones", icono: <Bell className="h-4 w-4" /> },
                      { id: "posts" as const, texto: "Posts", icono: <FileText className="h-4 w-4" /> },
                    ]}
                  />
                  {subpestanaDeAvisos === "notificaciones" && (
                  <div className="space-y-4" data-testid="preferencias-de-notificaciones">
                    <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white">{t('settings.notifications.email')}</p>
                        <p className="text-sm text-gray-600 dark:text-slate-400">
                          {t('settings.notifications.emailDesc')}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={notifPrefs.email}
                        onChange={(e) => setNotifPrefs({ ...notifPrefs, email: e.target.checked })}
                        className="h-5 w-5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                      />
                    </div>
                    <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white">{t('settings.notifications.push')}</p>
                        <p className="text-sm text-gray-600 dark:text-slate-400">
                          {t('settings.notifications.pushDesc')}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={notifPrefs.push}
                        onChange={(e) => setNotifPrefs({ ...notifPrefs, push: e.target.checked })}
                        className="h-5 w-5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                      />
                    </div>
                    <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white">{t('settings.notifications.sms')}</p>
                        <p className="text-sm text-gray-600 dark:text-slate-400">
                          {t('settings.notifications.smsDesc')}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={notifPrefs.sms}
                        onChange={(e) => setNotifPrefs({ ...notifPrefs, sms: e.target.checked })}
                        className="h-5 w-5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                      />
                    </div>
                    <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white">{t('settings.notifications.newMessages')}</p>
                        <p className="text-sm text-gray-600 dark:text-slate-400">
                          {t('settings.notifications.newMessagesDesc')}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={notifPrefs.newMessage}
                        onChange={(e) => setNotifPrefs({ ...notifPrefs, newMessage: e.target.checked })}
                        className="h-5 w-5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                      />
                    </div>
                    <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white">{t('settings.notifications.jobUpdates')}</p>
                        <p className="text-sm text-gray-600 dark:text-slate-400">
                          {t('settings.notifications.jobUpdatesDesc')}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={notifPrefs.jobUpdate}
                        onChange={(e) => setNotifPrefs({ ...notifPrefs, jobUpdate: e.target.checked })}
                        className="h-5 w-5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                      />
                    </div>
                    <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white">{t('settings.notifications.contractUpdates')}</p>
                        <p className="text-sm text-gray-600 dark:text-slate-400">
                          {t('settings.notifications.contractUpdatesDesc')}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={notifPrefs.contractUpdate}
                        onChange={(e) => setNotifPrefs({ ...notifPrefs, contractUpdate: e.target.checked })}
                        className="h-5 w-5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                      />
                    </div>
                    <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white">{t('settings.notifications.paymentUpdates')}</p>
                        <p className="text-sm text-gray-600 dark:text-slate-400">
                          {t('settings.notifications.paymentUpdatesDesc')}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={notifPrefs.paymentUpdate}
                        onChange={(e) => setNotifPrefs({ ...notifPrefs, paymentUpdate: e.target.checked })}
                        className="h-5 w-5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                      />
                    </div>
                    <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white">{t('settings.notifications.marketing')}</p>
                        <p className="text-sm text-gray-600 dark:text-slate-400">
                          {t('settings.notifications.marketingDesc')}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={notifPrefs.marketing}
                        onChange={(e) => setNotifPrefs({ ...notifPrefs, marketing: e.target.checked })}
                        className="h-5 w-5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                      />
                    </div>
                  </div>
                  )}
                  {subpestanaDeAvisos === "posts" && (
                  <div className="space-y-4" data-testid="preferencias-de-posts">
                    <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg" data-testid="permitir-etiquetas">
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white">{t('settings.notifications.canBeTagged', 'Que me etiqueten en publicaciones de trabajos')}</p>
                        <p className="text-sm text-gray-600 dark:text-slate-400">
                          {t('settings.notifications.canBeTaggedDesc', 'Cuando alguien comparte un trabajo terminado en el que participaste, puede etiquetarte. Te llega un aviso y apareces en la publicación. Si lo apagás, nadie puede etiquetarte.')}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={notifPrefs.canBeTagged !== false}
                        onChange={(e) => setNotifPrefs({ ...notifPrefs, canBeTagged: e.target.checked })}
                        className="h-5 w-5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                        data-testid="permitir-etiquetas-casilla"
                      />
                    </div>
                  </div>
                  )}
                </div>
              )}

              {activeTab === "help" && (
                <div className="space-y-6">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {t('settings.help.title')}
                  </h2>
                  <div className="space-y-4">
                    {/* Tutorial restart */}
                    <div className="p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="font-medium text-gray-900 dark:text-white flex items-center gap-2">
                            <PlayCircle className="h-5 w-5 text-sky-500" />
                            {t('settings.help.tutorial')}
                          </p>
                          <p className="text-sm text-gray-600 dark:text-slate-400 mt-1">
                            {t('settings.help.tutorialDesc')}
                          </p>
                        </div>
                        <button
                          onClick={() => {
                            startOnboarding();
                            navigate('/');
                          }}
                          className="flex-shrink-0 px-4 py-2 bg-sky-500 hover:bg-sky-600 text-white text-sm font-medium rounded-lg transition-colors"
                        >
                          {t('settings.help.seeTutorial')}
                        </button>
                      </div>
                    </div>

                    {/* Support ticket */}
                    <div className="p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="font-medium text-gray-900 dark:text-white flex items-center gap-2">
                            <MessageCircle className="h-5 w-5 text-green-500" />
                            {t('settings.help.contactSupport')}
                          </p>
                          <p className="text-sm text-gray-600 dark:text-slate-400 mt-1">
                            {t('settings.help.contactSupportDesc')}
                          </p>
                        </div>
                        <button
                          onClick={() => navigate('/tickets/new')}
                          className="flex-shrink-0 px-4 py-2 bg-green-500 hover:bg-green-600 text-white text-sm font-medium rounded-lg transition-colors"
                        >
                          {t('settings.help.createTicket')}
                        </button>
                      </div>
                    </div>

                    {/* Help center link */}
                    <div className="p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="font-medium text-gray-900 dark:text-white flex items-center gap-2">
                            <HelpCircle className="h-5 w-5 text-amber-500" />
                            {t('settings.help.helpCenter')}
                          </p>
                          <p className="text-sm text-gray-600 dark:text-slate-400 mt-1">
                            {t('settings.help.helpCenterDesc')}
                          </p>
                        </div>
                        <button
                          onClick={() => navigate('/help')}
                          className="flex-shrink-0 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white text-sm font-medium rounded-lg transition-colors"
                        >
                          {t('settings.help.seeHelp')}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* FAQ */}
                  <div className="mt-8">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                      {t('settings.help.faqTitle')}
                    </h3>
                    <div className="space-y-3">
                      {[
                        {
                          q: t('settings.faq.howItWorks'),
                          a: t('settings.faq.howItWorksAnswer'),
                        },
                        {
                          q: t('settings.faq.moneyProtection'),
                          a: t('settings.faq.moneyProtectionAnswer'),
                        },
                        {
                          q: t('settings.faq.commissions'),
                          a: t('settings.faq.commissionsAnswer', {
                            comision: COMMISSION_RATES.free,
                            comisionPro: COMMISSION_RATES.pro,
                            piso: MINIMUM_COMMISSION_EUR,
                            precio: MEMBERSHIP_PRICES_EUR.pro,
                            usuarios: POLITICAS.PRIMEROS_USUARIOS_CON_CONTRATOS_LIBRES,
                            cantidad: POLITICAS.CONTRATOS_LIBRES_DE_LANZAMIENTO,
                            meses: POLITICAS.MESES_DE_PRO_DE_LANZAMIENTO,
                          }),
                        },
                        {
                          q: t('settings.faq.howToPublish'),
                          a: t('settings.faq.howToPublishAnswer'),
                        },
                        {
                          q: t('settings.faq.howToApply'),
                          a: t('settings.faq.howToApplyAnswer'),
                        },
                        {
                          q: t('settings.faq.howToGetPaid'),
                          a: t('settings.faq.howToGetPaidAnswer'),
                        },
                        {
                          q: t('settings.faq.problemWithJob'),
                          a: t('settings.faq.problemWithJobAnswer'),
                        },
                        {
                          q: t('settings.faq.confirmationSystem'),
                          a: t('settings.faq.confirmationSystemAnswer'),
                        },
                      ].map((faq, i) => (
                        <details
                          key={i}
                          className="group bg-slate-50 dark:bg-slate-700/50 rounded-lg overflow-hidden"
                        >
                          <summary className="flex items-center justify-between cursor-pointer p-4 text-sm font-medium text-gray-900 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors">
                            {faq.q}
                            <svg className="h-4 w-4 text-gray-500 group-open:rotate-180 transition-transform flex-shrink-0 ml-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                            </svg>
                          </summary>
                          <div className="px-4 pb-4">
                            <p className="text-sm text-gray-600 dark:text-slate-400 leading-relaxed">
                              {faq.a}
                            </p>
                          </div>
                        </details>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Save button - only show for tabs that need saving */}
              {activeTab !== "help" && activeTab !== "verification" && activeTab !== "security" && activeTab !== "membership" && activeTab !== "promotion" && (
                <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-700">
                  <button
                    onClick={handleSave}
                    disabled={loading}
                    className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-sky-500 to-sky-600 text-white font-semibold shadow-lg shadow-sky-500/30 hover:from-sky-600 hover:to-sky-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  >
                    <Save className="h-5 w-5" />
                    {loading ? t('common.saving') : t('common.save')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      {editorDeFotos}
    </>
  );
}
