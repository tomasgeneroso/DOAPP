import { minimoHoy } from "../../shared/fechas/limites";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import Pestanas from "../components/ui/Pestanas";
import { Link } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";
import {
  Sparkles, TrendingUp, Wallet, Users, Receipt, Info, AlertTriangle, ArrowUpRight,
  ArrowDownRight, Crown, Loader2, Landmark, Save, CalendarClock, BarChart3,
  Star, Award, ShieldCheck, BadgeCheck, Download, Target,
} from "lucide-react";
import { AvisoDeHerramienta, BienvenidaAlCentro, GuiaDeLaPestana } from "../components/profesional/GuiaDelCentro";
import { diaArgentino } from '../../shared/fechas/zonaArgentina';

interface Analytics {
  year: number;
  currency: string;
  facturacionTotal: number;
  facturacionAnual: number;
  facturacionAnualPrevia: number;
  comisionesTotal: number;
  totalTrabajos: number;
  totalTrabajosAnual: number;
  ticketPromedio: number;
  ticketPromedioCliente: number;
  clientesUnicos: number;
  clientesRecurrentes: number;
  tasaRecompra: number;
  pipelineActivo: number;
  proyeccionAnual: number;
  facturacionMesActual: number;
  monthlyGoal: number | null;
  annualLimit: number | null;
  fiscalCondition: string | null;
  monotributoCategory: string | null;
  evolucionMensual: { month: string; label: string; total: number; count: number }[];
  desgloseTrimestral: { quarter: string; total: number; count: number }[];
  topClientes: { clientId: string; name: string; total: number; count: number }[];
  alertas: { type: string; severity: "info" | "warning" | "danger"; message: string }[];
  facturas: { id: string; fecha: string; cliente: string; trabajo: string; monto: number; comision: number; currency: string }[];
  reputacion: {
    overall: number; reviewsCount: number; completados: number; tasaFinalizacion: number; disputas: number;
    ratings: { calidad: number; puntualidad: number; profesionalidad: number; precioJusto: number; comoPersona: number };
    insignias: string[];
  };
  profesional: {
    profession: string | null; licenseNumber: string | null; licenseCategory: string | null;
    licenseVerified: boolean; licenseVerificationStatus: string | null; licenseExpiresAt: string | null;
  };
  crecimiento: {
    profileViews: number; profileViewsUnique: number;
    propuestasEnviadas: number; propuestasAprobadas: number; propuestasPendientes: number; propuestasRechazadas: number;
    contratosCompletados: number; winRate: number; conversion: number;
    recomendaciones: { type: string; message: string }[];
  };
}

const ars = (n: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(n || 0);

/** Educational info popover — plain-language help for non-savvy users */
function InfoTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        className="text-slate-400 hover:text-sky-500 transition-colors"
        aria-label="Más información"
      >
        <Info className="h-4 w-4" />
      </button>
      {open && (
        <span className="absolute z-20 left-1/2 -translate-x-1/2 bottom-full mb-2 w-60 rounded-lg bg-slate-900 text-white text-xs leading-relaxed p-3 shadow-xl">
          {text}
        </span>
      )}
    </span>
  );
}

function KpiCard({ icon, label, value, help, trend }: {
  icon: React.ReactNode; label: string; value: string; help: string;
  trend?: { dir: "up" | "down"; text: string };
}) {
  return (
    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 text-sm font-medium">
          {icon}
          {label}
        </div>
        <InfoTip text={help} />
      </div>
      <p className="text-2xl font-bold text-slate-900 dark:text-white">{value}</p>
      {trend && (
        <p className={`mt-1 inline-flex items-center gap-1 text-xs font-medium ${
          trend.dir === "up" ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"
        }`}>
          {trend.dir === "up" ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
          {trend.text}
        </p>
      )}
    </div>
  );
}

/** Editable monthly billing goal with progress vs the current month's billing */
function GoalCard({ data, onSaved }: { data: Analytics; onSaved: (g: number | null) => void }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(!data.monthlyGoal);
  const [goal, setGoal] = useState(data.monthlyGoal ? String(data.monthlyGoal) : "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/membership/fiscal", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` },
        body: JSON.stringify({ monthlyBillingGoal: goal ? Number(goal) : null }),
      });
      const json = await res.json();
      if (json.success) { onSaved(json.data.monthlyBillingGoal); setEditing(false); }
    } finally { setSaving(false); }
  };

  const pct = data.monthlyGoal ? Math.round((data.facturacionMesActual / data.monthlyGoal) * 100) : 0;

  return (
    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 mb-6 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <Target className="h-5 w-5 text-sky-500" />
          {t("finance.monthlyGoal", "Meta del mes")}
          <InfoTip text={t("finance.monthlyGoalHelp", "Ponete una meta de cuánto querés facturar este mes y seguí tu avance. Te ayuda a mantener el ritmo y motivarte.")} />
        </h3>
        {data.monthlyGoal && !editing && (
          <button onClick={() => setEditing(true)} className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline">
            {t("common.edit", "Editar")}
          </button>
        )}
      </div>
      {editing ? (
        <div className="flex items-center gap-2">
          <input
            type="number" inputMode="numeric" value={goal} onChange={(e) => setGoal(e.target.value)}
            placeholder={t("finance.goalPlaceholder", "Ej: 500000")}
            className="flex-1 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-white focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-200 dark:focus:ring-sky-800"
          />
          <button onClick={save} disabled={saving} className="inline-flex items-center gap-2 px-4 h-11 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold disabled:opacity-50">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {t("common.save", "Guardar")}
          </button>
        </div>
      ) : (
        <>
          <div className="flex justify-between items-end text-sm mb-1.5">
            <span className="text-lg font-bold text-slate-900 dark:text-white">{ars(data.facturacionMesActual)}</span>
            <span className="text-slate-500 dark:text-slate-400">{pct}% {t("finance.ofGoal", "de la meta")} ({ars(data.monthlyGoal!)})</span>
          </div>
          <div className="h-3 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden">
            <div className={`h-full rounded-full transition-all ${pct >= 100 ? "bg-emerald-500" : "bg-sky-500"}`} style={{ width: `${Math.min(100, pct)}%` }} />
          </div>
        </>
      )}
    </div>
  );
}

function ObligacionInfo({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4">
      <h4 className="font-semibold text-slate-900 dark:text-white text-sm mb-1">{title}</h4>
      <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{children}</p>
    </div>
  );
}

/** "Impuestos y Obligaciones" tab — fiscal config + plain-language obligations guide */
function TaxTab({ data, onSaved }: { data: Analytics; onSaved: (d: Partial<Analytics>) => void }) {
  const { t } = useTranslation();
  const [condition, setCondition] = useState(data.fiscalCondition || "");
  const [category, setCategory] = useState(data.monotributoCategory || "");
  const [limit, setLimit] = useState(data.annualLimit ? String(data.annualLimit) : "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const save = async () => {
    setSaving(true); setSaved(false);
    try {
      const res = await fetch("/api/membership/fiscal", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` },
        body: JSON.stringify({
          fiscalCondition: condition || null,
          monotributoCategory: category || null,
          monotributoAnnualLimit: limit ? Number(limit) : null,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setSaved(true);
        onSaved({ fiscalCondition: json.data.fiscalCondition, monotributoCategory: json.data.monotributoCategory, annualLimit: json.data.monotributoAnnualLimit });
        setTimeout(() => setSaved(false), 2500);
      }
    } finally { setSaving(false); }
  };

  const limitPct = data.annualLimit ? Math.round((data.facturacionAnual / data.annualLimit) * 100) : null;
  const inputCls = "block w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-white focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-200 dark:focus:ring-sky-800";

  return (
    <div className="space-y-6">
      {/* Fiscal config */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
        <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 mb-1">
          <Landmark className="h-5 w-5 text-indigo-500" />
          {t("finance.yourFiscalSituation", "Tu situación fiscal")}
        </h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">
          {t("finance.fiscalIntro", "Contanos cómo facturás para mostrarte tu tope y avisarte antes de que te pases. Lo podés cambiar cuando quieras.")}
        </p>
        <div className="grid sm:grid-cols-3 gap-4">
          <label className="text-sm">
            <span className="block text-slate-600 dark:text-slate-400 mb-1.5">{t("finance.fiscalCondition", "Condición fiscal")}</span>
            <select value={condition} onChange={(e) => setCondition(e.target.value)} className={inputCls}>
              <option value="">{t("finance.unspecified", "Sin especificar")}</option>
              <option value="monotributo">Monotributo</option>
              <option value="responsable_inscripto">{t("finance.responsableInscripto", "Responsable Inscripto")}</option>
              <option value="particular">{t("finance.particular", "Particular")}</option>
            </select>
          </label>
          {condition === "monotributo" && (
            <>
              <label className="text-sm">
                <span className="block text-slate-600 dark:text-slate-400 mb-1.5">{t("finance.category", "Categoría")}</span>
                <input value={category} onChange={(e) => setCategory(e.target.value.toUpperCase().slice(0, 2))} placeholder="A, B, C..." className={inputCls} />
              </label>
              <label className="text-sm">
                <span className="block text-slate-600 dark:text-slate-400 mb-1.5">{t("finance.annualCap", "Tope anual (ARS)")}</span>
                <input type="number" inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder={t("finance.annualCapPlaceholder", "Ej: 6450000")} className={inputCls} />
              </label>
            </>
          )}
        </div>
        <div className="flex items-center gap-3 mt-4">
          <button onClick={save} disabled={saving} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold disabled:opacity-50">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {saved ? t("finance.saved", "Guardado ✓") : t("common.save", "Guardar")}
          </button>
        </div>
        <p className="text-xs text-slate-400 dark:text-slate-500 mt-3 flex items-start gap-2">
          <Info className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
          {t("finance.capHelp", "Tu tope anual lo encontrás en AFIP, en tu categoría de monotributo. Si no lo sabés, preguntale a tu contador.")}
        </p>
      </div>

      {/* Cap progress */}
      {limitPct !== null && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-semibold text-slate-900 dark:text-white">{t("finance.monotributoLimit", "Tope anual de monotributo")}</h3>
            <span className="text-sm font-bold text-slate-700 dark:text-slate-300">{limitPct}%</span>
          </div>
          <div className="h-3 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden">
            <div className={`h-full rounded-full transition-all ${limitPct >= 100 ? "bg-red-500" : limitPct >= 80 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${Math.min(100, limitPct)}%` }} />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">{ars(data.facturacionAnual)} {t("finance.of", "de")} {ars(data.annualLimit!)}</p>
        </div>
      )}

      {/* Obligations guide (educational) */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
        <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 mb-1">
          <CalendarClock className="h-5 w-5 text-indigo-500" />
          {t("finance.obligationsTitle", "Tus obligaciones, en simple")}
        </h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">{t("finance.obligationsIntro", "Una guía rápida para que no te tome por sorpresa.")}</p>
        <div className="grid sm:grid-cols-2 gap-3">
          <ObligacionInfo title={t("finance.obWhatIsTitle", "¿Qué es el monotributo?")}>
            {t("finance.obWhatIs", "Es un régimen simplificado para pagar tus impuestos como trabajador independiente. Pagás una cuota fija por mes según tu categoría, y con eso cubrís impuestos y aportes.")}
          </ObligacionInfo>
          <ObligacionInfo title={t("finance.obRecatTitle", "Recategorización (cada 6 meses)")}>
            {t("finance.obRecat", "En enero y julio, AFIP mira lo que facturaste en los últimos 12 meses. Si facturaste más, te toca una categoría más alta (cuota más cara). Por eso te mostramos cuánto llevás del tope.")}
          </ObligacionInfo>
          <ObligacionInfo title={t("finance.obIibbTitle", "Ingresos Brutos (IIBB)")}>
            {t("finance.obIibb", "Es un impuesto provincial. Según tu provincia, quizás tengas que inscribirte y declararlo aparte del monotributo.")}
          </ObligacionInfo>
          <ObligacionInfo title={t("finance.obDueTitle", "Vencimientos")}>
            {t("finance.obDue", "La cuota de monotributo vence todos los meses (en general alrededor del día 20). Pagarla a tiempo te evita recargos y mantener tu categoría al día.")}
          </ObligacionInfo>
        </div>
      </div>
    </div>
  );
}

function StarRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-slate-600 dark:text-slate-400">{label}</span>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((s) => (
          <Star key={s} className={`h-3.5 w-3.5 ${s <= Math.round(value) ? "text-amber-400 fill-amber-400" : "text-slate-300 dark:text-slate-600"}`} />
        ))}
        <span className="ml-1 font-semibold text-slate-700 dark:text-slate-300 w-7 text-right">{value > 0 ? value.toFixed(1) : "—"}</span>
      </div>
    </div>
  );
}

/** "Reputación" tab — ratings, completion/dispute rates and badges */
function ReputationTab({ data }: { data: Analytics }) {
  const { t } = useTranslation();
  const rep = data.reputacion;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm text-center">
          <div className="flex items-center justify-center gap-1 mb-1">
            <Star className="h-6 w-6 text-amber-400 fill-amber-400" />
            <span className="text-2xl font-bold text-slate-900 dark:text-white">{rep.overall > 0 ? rep.overall.toFixed(1) : "—"}</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">{rep.reviewsCount} {t("finance.reviews", "reseñas")}</p>
        </div>
        <KpiCard
          icon={<BadgeCheck className="h-4 w-4" />}
          label={t("finance.completionRate", "Tasa de finalización")}
          value={`${Math.round(rep.tasaFinalizacion * 100)}%`}
          help={t("finance.completionHelp", "De los trabajos que arrancaste, cuántos terminaste bien. Cuanto más alta, más confianza generás.")}
        />
        <KpiCard
          icon={<ShieldCheck className="h-4 w-4" />}
          label={t("finance.disputes", "Disputas")}
          value={String(rep.disputas)}
          help={t("finance.disputesHelp", "Cantidad de trabajos que terminaron en disputa. Mantenerlo en cero es la mejor carta de presentación.")}
        />
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
        <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
          {t("finance.howRated", "Cómo te califican tus clientes")}
          <InfoTip text={t("finance.howRatedHelp", "El promedio de las puntuaciones que te dejaron tus clientes en cada aspecto. Te ayuda a ver en qué sos fuerte y qué podés mejorar.")} />
        </h3>
        <div className="space-y-3">
          <StarRow label={t("finance.rCalidad", "Calidad del trabajo")} value={rep.ratings.calidad} />
          <StarRow label={t("finance.rPuntualidad", "Puntualidad")} value={rep.ratings.puntualidad} />
          <StarRow label={t("finance.rProfesionalidad", "Profesionalidad")} value={rep.ratings.profesionalidad} />
          <StarRow label={t("finance.rPrecio", "Precio justo")} value={rep.ratings.precioJusto} />
          <StarRow label={t("finance.rPersona", "Trato")} value={rep.ratings.comoPersona} />
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
        <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
          <Award className="h-5 w-5 text-amber-500" />
          {t("finance.badges", "Tus insignias")}
        </h3>
        {rep.insignias.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {rep.insignias.map((b) => (
              <span key={b} className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 px-3 py-1 text-sm font-semibold">
                <Award className="h-3.5 w-3.5" /> {b}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-500 dark:text-slate-400">{t("finance.noBadges", "Completá más trabajos para ganar insignias que generen confianza en tus clientes.")}</p>
        )}
      </div>
    </div>
  );
}

/** "Profesionalización" tab — license/matrícula + renewal reminder */
function ProfessionalTab({ data, onSaved }: { data: Analytics; onSaved: (d: Partial<Analytics["profesional"]>) => void }) {
  const { t } = useTranslation();
  const prof = data.profesional;
  const [profession, setProfession] = useState(prof.profession || "");
  const [licenseNumber, setLicenseNumber] = useState(prof.licenseNumber || "");
  const [licenseExpiresAt, setLicenseExpiresAt] = useState(prof.licenseExpiresAt ? diaArgentino(prof.licenseExpiresAt) : "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const save = async () => {
    setSaving(true); setSaved(false);
    try {
      const res = await fetch("/api/membership/fiscal", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` },
        body: JSON.stringify({ profession: profession || null, licenseNumber: licenseNumber || null, licenseExpiresAt: licenseExpiresAt || null }),
      });
      const json = await res.json();
      if (json.success) {
        setSaved(true);
        onSaved({ profession: json.data.profession, licenseNumber: json.data.licenseNumber, licenseExpiresAt: json.data.licenseExpiresAt });
        setTimeout(() => setSaved(false), 2500);
      }
    } finally { setSaving(false); }
  };

  const expDays = prof.licenseExpiresAt ? Math.ceil((new Date(prof.licenseExpiresAt).getTime() - Date.now()) / 86400000) : null;
  const inputCls = "block w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-white focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-200 dark:focus:ring-sky-800";

  return (
    <div className="space-y-6">
      {/* Verification status */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm flex items-center gap-3">
        {prof.licenseVerified
          ? <BadgeCheck className="h-8 w-8 text-emerald-500" />
          : <ShieldCheck className="h-8 w-8 text-slate-400" />}
        <div>
          <p className="font-semibold text-slate-900 dark:text-white">
            {prof.licenseVerified
              ? t("finance.licenseDeclared", "Matrícula declarada")
              : prof.licenseVerificationStatus === "pending"
                ? t("finance.licensePending", "Matrícula en revisión")
                : t("finance.licenseNotDeclared", "Matrícula sin declarar")}
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {t("finance.licenseTrust", "Tu matrícula figura en tu perfil como declarada por vos. DOAPP todavía no la verifica contra los registros oficiales.")}
          </p>
        </div>
      </div>

      {/* License form */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
        <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
          <BadgeCheck className="h-5 w-5 text-indigo-500" />
          {t("finance.yourLicense", "Tu matrícula profesional")}
        </h3>
        <div className="grid sm:grid-cols-3 gap-4">
          <label className="text-sm">
            <span className="block text-slate-600 dark:text-slate-400 mb-1.5">{t("finance.profession", "Profesión")}</span>
            <input value={profession} onChange={(e) => setProfession(e.target.value)} placeholder={t("finance.professionPlaceholder", "Ej: Electricista")} className={inputCls} />
          </label>
          <label className="text-sm">
            <span className="block text-slate-600 dark:text-slate-400 mb-1.5">{t("finance.licenseNumber", "N° de matrícula")}</span>
            <input value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} className={inputCls} />
          </label>
          <label className="text-sm">
            <span className="block text-slate-600 dark:text-slate-400 mb-1.5">{t("finance.licenseExpiry", "Vence el")}</span>
            <input type="date" min={minimoHoy()} value={licenseExpiresAt} onChange={(e) => setLicenseExpiresAt(e.target.value)} className={inputCls} />
          </label>
        </div>
        {expDays !== null && (
          <div className={`mt-4 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${
            expDays < 0 ? "bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300"
            : expDays <= 60 ? "bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300"
            : "bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300"}`}>
            <CalendarClock className="h-4 w-4" />
            {expDays < 0
              ? t("finance.licenseExpired", "Tu matrícula venció. Renovala para seguir habilitado.")
              : expDays <= 60
                ? t("finance.licenseExpiringSoon", "Vence en {{days}} días. Acordate de renovarla.", { days: expDays })
                : t("finance.licenseOk", "Vigente · vence en {{days}} días.", { days: expDays })}
          </div>
        )}
        <div className="mt-4">
          <button onClick={save} disabled={saving} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold disabled:opacity-50">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {saved ? t("finance.saved", "Guardado ✓") : t("common.save", "Guardar")}
          </button>
        </div>
      </div>

      <ObligacionInfo title={t("finance.whyProfTitle", "¿Por qué cargar tu matrícula?")}>
        {t("finance.whyProf", "Cargar y verificar tu matrícula te muestra como profesional habilitado, te diferencia de la competencia y te ayuda a conseguir mejores trabajos. Además, te avisamos antes de que venza para que no te quedes inhabilitado.")}
      </ObligacionInfo>
    </div>
  );
}

/** "Crecimiento" tab — proposal funnel, win rate and actionable tips */
function GrowthTab({ data }: { data: Analytics }) {
  const { t } = useTranslation();
  const g = data.crecimiento;
  const funnel = [
    { label: t("finance.profileViews", "Visitas al perfil"), value: g.profileViews, color: "bg-purple-500" },
    { label: t("finance.proposalsSent", "Propuestas enviadas"), value: g.propuestasEnviadas, color: "bg-sky-500" },
    { label: t("finance.proposalsApproved", "Aprobadas"), value: g.propuestasAprobadas, color: "bg-indigo-500" },
    { label: t("finance.contractsDone", "Trabajos completados"), value: g.contratosCompletados, color: "bg-emerald-500" },
  ];
  const max = Math.max(1, ...funnel.map((f) => f.value));
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          icon={<Users className="h-4 w-4" />}
          label={t("finance.profileViews", "Visitas al perfil")}
          value={`${g.profileViews}`}
          help={t("finance.profileViewsHelp", "Cuántas veces vieron tu perfil otras personas (y cuántas distintas). Es el comienzo del embudo: más visitas = más chances de que te contraten.")}
        />
        <KpiCard
          icon={<TrendingUp className="h-4 w-4" />}
          label={t("finance.winRate", "Tasa de éxito")}
          value={`${Math.round(g.winRate * 100)}%`}
          help={t("finance.winRateHelp", "De cada propuesta que enviás, cuántas te aceptan. Si es baja, revisá tu precio y personalizá más tus propuestas.")}
        />
        <KpiCard
          icon={<TrendingUp className="h-4 w-4" />}
          label={t("finance.conversion", "Conversión a trabajo")}
          value={`${Math.round(g.conversion * 100)}%`}
          help={t("finance.conversionHelp", "De las propuestas aceptadas, cuántas terminaron en un trabajo completado.")}
        />
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
        <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
          {t("finance.funnel", "Tu embudo")}
          <InfoTip text={t("finance.funnelHelp", "El recorrido de tus oportunidades: cuántas propuestas enviaste, cuántas te aceptaron y cuántas terminaron en trabajo. Te ayuda a ver dónde se te escapan oportunidades.")} />
        </h3>
        <div className="space-y-3">
          {funnel.map((f) => (
            <div key={f.label}>
              <div className="flex justify-between text-sm mb-1">
                <span className="text-slate-600 dark:text-slate-400">{f.label}</span>
                <span className="font-semibold text-slate-900 dark:text-white">{f.value}</span>
              </div>
              <div className="h-3 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden">
                <div className={`h-full ${f.color} rounded-full transition-all`} style={{ width: `${(f.value / max) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
        <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
          <TrendingUp className="h-5 w-5 text-purple-500" />
          {t("finance.tips", "Recomendaciones para crecer")}
        </h3>
        {g.recomendaciones.length > 0 ? (
          <ul className="space-y-2.5">
            {g.recomendaciones.map((r, i) => (
              <li key={i} className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
                <span className="text-purple-500 mt-0.5">→</span>
                <span>{r.message}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500 dark:text-slate-400">{t("finance.noTips", "Enviá tu primera propuesta para empezar a recibir recomendaciones personalizadas.")}</p>
        )}
      </div>
    </div>
  );
}

export default function FinancePanel() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [tab, setTab] = useState<"finanzas" | "impuestos" | "reputacion" | "profesional" | "crecimiento">("finanzas");

  // El Centro Profesional es parte de la membresía PRO (el único plan pago). Antes solo miraba «super_pro», un nivel que ya no se vende: en la beta todos aparecen
  // como super_pro, pero después un miembro PRO no habría podido abrirlo. El servidor decide de verdad (services/centroProfesional.ts); esto solo evita un pedido inútil.
  const isSuperPro = user?.membershipTier === "super_pro" || user?.membershipTier === "pro";

  useEffect(() => {
    if (!isSuperPro) { setLoading(false); setForbidden(true); return; }
    (async () => {
      try {
        const res = await fetch("/api/membership/analytics", {
          headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
        });
        if (res.status === 403) { setForbidden(true); return; }
        const json = await res.json();
        if (json.success) setData(json.data);
      } catch {
        /* noop */
      } finally {
        setLoading(false);
      }
    })();
  }, [isSuperPro]);

  const exportFile = async (format: "csv" | "pdf") => {
    if (!data) return;
    try {
      const res = await fetch(`/api/membership/analytics/export.${format}?year=${data.year}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      });
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `doapp-${format === "csv" ? "facturacion" : "resumen"}-${data.year}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      /* noop */
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center min-h-[60vh]">
        <Loader2 className="h-10 w-10 animate-spin text-purple-500" />
      </div>
    );
  }

  // Upsell for users without PRO
  if (forbidden || !data) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center">
        <div className="inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-pink-500 via-purple-500 to-indigo-500 mb-5">
          <Crown className="h-8 w-8 text-white" />
        </div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white mb-2">
          {t("finance.exclusiveTitle", "Centro Profesional — parte de la membresía PRO")}
        </h1>
        <p className="text-slate-600 dark:text-slate-400 mb-6">
          {t("finance.exclusiveDesc", "Llevá tu actividad como un profesional: facturación, impuestos, clientes y proyecciones, explicados en simple.")}
        </p>
        <Link to="/settings?tab=membership" className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold hover:from-purple-500 hover:to-indigo-500 transition-all">
          <Sparkles className="h-5 w-5" />
          {t("finance.upgrade", "Ver la membresía PRO")}
        </Link>
      </div>
    );
  }

  const diffYoY = data.facturacionAnualPrevia > 0
    ? Math.round(((data.facturacionAnual - data.facturacionAnualPrevia) / data.facturacionAnualPrevia) * 100)
    : null;
  const limitPct = data.annualLimit ? Math.round((data.facturacionAnual / data.annualLimit) * 100) : null;

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      {/* Header */}
      <div className="rounded-2xl p-6 mb-6 text-white bg-gradient-to-r from-pink-600 via-purple-600 to-indigo-600">
        <div className="flex items-center gap-2 mb-1">
          <Sparkles className="h-6 w-6 text-yellow-300" />
          <h1 className="text-2xl font-bold">{t("finance.title", "Centro Profesional · Finanzas")}</h1>
          <span className="text-xs bg-yellow-400 text-purple-900 px-2 py-0.5 rounded-full font-bold">PRO</span>
        </div>
        <p className="text-white/80 text-sm">
          {t("finance.subtitle", "Tu actividad del año {{year}} en números, explicada en simple.", { year: data.year })}
        </p>
      </div>

      {/* Qué es el Centro Profesional y los primeros pasos (se cierra y se recuerda) */}
      {/* Siempre a la vista: DOAPP es una herramienta y no responde por documentos falsos o vencidos (pedido del dueño, 2026-11-19). */}
      <AvisoDeHerramienta />

      <BienvenidaAlCentro
        usuarioId={user?.id}
        alIr={(p, ancla) => {
          // «Ir ahí»: cambia a la pestaña y BAJA hasta ella (antes cambiaba el estado sin mostrar nada si la persona ya estaba ahí o la pestaña quedaba fuera de pantalla).
          setTab(p);
          window.setTimeout(() => {
            const destino = (ancla && document.getElementById(ancla)) || document.getElementById('secciones-del-centro');
            destino?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 80);
        }}
      />

      {/* Tabs */}
      <div id="secciones-del-centro" className="scroll-mt-4" />
      <Pestanas
        className="mb-6"
        ariaLabel="Secciones del Centro Profesional"
        valor={tab}
        onCambiar={setTab}
        opciones={[
          { id: "finanzas" as const, texto: t("finance.tabFinances", "Finanzas"), icono: <BarChart3 className="h-4 w-4" /> },
          { id: "impuestos" as const, texto: t("finance.tabTaxes", "Impuestos y Obligaciones"), icono: <Landmark className="h-4 w-4" /> },
          { id: "reputacion" as const, texto: t("finance.tabReputation", "Reputación"), icono: <Star className="h-4 w-4" /> },
          { id: "crecimiento" as const, texto: t("finance.tabGrowth", "Crecimiento"), icono: <TrendingUp className="h-4 w-4" /> },
          { id: "profesional" as const, texto: t("finance.tabProfessional", "Profesionalización"), icono: <BadgeCheck className="h-4 w-4" /> },
        ]}
      />

      <GuiaDeLaPestana pestana={tab} usuarioId={user?.id} />

      {tab === "finanzas" && (
        <>
      {/* Alerts */}
      {data.alertas.length > 0 && (
        <div className="space-y-2 mb-6">
          {data.alertas.map((a, i) => (
            <div key={i} className={`flex items-start gap-3 rounded-xl border p-3 text-sm ${
              a.severity === "danger" ? "bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300"
              : a.severity === "warning" ? "bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300"
              : "bg-sky-50 dark:bg-sky-900/20 border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300"}`}>
              <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
              <span>{a.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <KpiCard
          icon={<Wallet className="h-4 w-4" />}
          label={t("finance.billedThisYear", "Facturado este año")}
          value={ars(data.facturacionAnual)}
          help={t("finance.billedHelp", "Cuánto facturaste este año completando trabajos. Te sirve para saber cuánto ganaste y si te acercás al tope de tu categoría de monotributo.")}
          trend={diffYoY !== null ? { dir: diffYoY >= 0 ? "up" : "down", text: `${diffYoY >= 0 ? "+" : ""}${diffYoY}% vs ${data.year - 1}` } : undefined}
        />
        <KpiCard
          icon={<TrendingUp className="h-4 w-4" />}
          label={t("finance.projection", "Proyección de cierre")}
          value={ars(data.proyeccionAnual)}
          help={t("finance.projectionHelp", "Estimación de cuánto vas a facturar al cierre del año si seguís al ritmo actual.")}
        />
        <KpiCard
          icon={<Receipt className="h-4 w-4" />}
          label={t("finance.avgTicket", "Ticket promedio")}
          value={ars(data.ticketPromedio)}
          help={t("finance.avgTicketHelp", "Lo que cobrás en promedio por trabajo. Para ganar más podés subir el precio o tomar más trabajos.")}
        />
        <KpiCard
          icon={<Wallet className="h-4 w-4" />}
          label={t("finance.pipeline", "En curso (a cobrar)")}
          value={ars(data.pipelineActivo)}
          help={t("finance.pipelineHelp", "Plata de trabajos que ya tenés en marcha pero todavía no cobraste.")}
        />
      </div>

      {/* Meta del mes */}
      <GoalCard data={data} onSaved={(g) => setData((p) => (p ? { ...p, monthlyGoal: g } : p))} />

      {/* Monotributo limit progress */}
      {limitPct !== null && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 mb-6 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              {t("finance.monotributoLimit", "Tope anual de monotributo")}
              <InfoTip text={t("finance.monotributoHelp", "El monotributo tiene un límite de facturación por año según tu categoría. Si lo superás, tenés que recategorizarte. Esto es orientativo: confirmá tu categoría con tu contador.")} />
            </h3>
            <span className="text-sm font-bold text-slate-700 dark:text-slate-300">{limitPct}%</span>
          </div>
          <div className="h-3 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden">
            <div className={`h-full rounded-full transition-all ${limitPct >= 100 ? "bg-red-500" : limitPct >= 80 ? "bg-amber-500" : "bg-emerald-500"}`}
              style={{ width: `${Math.min(100, limitPct)}%` }} />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            {ars(data.facturacionAnual)} {t("finance.of", "de")} {ars(data.annualLimit!)}
          </p>
        </div>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        {/* Monthly evolution */}
        <div className="lg:col-span-2 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
          <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
            {t("finance.monthlyEvolution", "Evolución mensual")}
            <InfoTip text={t("finance.monthlyHelp", "Cuánto facturaste cada mes en el último año. Te ayuda a ver tus mejores y peores meses (estacionalidad).")} />
          </h3>
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={data.evolucionMensual}>
              <defs>
                <linearGradient id="fillRev" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#a855f7" stopOpacity={0.4} />
                  <stop offset="100%" stopColor="#a855f7" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" strokeOpacity={0.4} />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#94a3b8" />
              <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" tickFormatter={(v) => `$${(v / 1000).toFixed(0)}k`} />
              <Tooltip formatter={(v: any) => ars(Number(v))} labelClassName="text-slate-900" />
              <Area type="monotone" dataKey="total" stroke="#a855f7" strokeWidth={2} fill="url(#fillRev)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Quarterly */}
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
          <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
            {t("finance.quarterly", "Por trimestre")}
            <InfoTip text={t("finance.quarterlyHelp", "Cuánto facturaste en cada trimestre del año. Útil para organizar tus declaraciones.")} />
          </h3>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={data.desgloseTrimestral}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" strokeOpacity={0.4} />
              <XAxis dataKey="quarter" tick={{ fontSize: 11 }} stroke="#94a3b8" />
              <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" tickFormatter={(v) => `$${(v / 1000).toFixed(0)}k`} />
              <Tooltip formatter={(v: any) => ars(Number(v))} />
              <Bar dataKey="total" fill="#6366f1" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Clients + invoices */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Top clients */}
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
          <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 mb-1">
            <Users className="h-4 w-4 text-slate-400" />
            {t("finance.topClients", "Top clientes")}
            <InfoTip text={t("finance.topClientsHelp", "Tus clientes que más te facturaron este año. Si uno solo concentra mucho, conviene diversificar para no depender de él.")} />
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            {t("finance.recurrence", "Recompra")}: <span className="font-semibold">{Math.round(data.tasaRecompra * 100)}%</span> · {data.clientesUnicos} {t("finance.clients", "clientes")}
          </p>
          <div className="space-y-3">
            {data.topClientes.length === 0 && (
              <p className="text-sm text-slate-400">{t("finance.noClients", "Todavía no tenés clientes este año.")}</p>
            )}
            {data.topClientes.map((c) => {
              const pct = data.facturacionAnual > 0 ? Math.round((c.total / data.facturacionAnual) * 100) : 0;
              return (
                <div key={c.clientId}>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300 truncate">{c.name}</span>
                    <span className="text-slate-500 dark:text-slate-400">{ars(c.total)}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden">
                    <div className="h-full bg-purple-500 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Invoices table */}
        <div id="descarga-del-resumen" className="scroll-mt-4 lg:col-span-2 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Receipt className="h-4 w-4 text-slate-400" />
              {t("finance.invoices", "Detalle de trabajos facturados")}
            </h3>
            <div className="flex items-center gap-2" title={t("finance.exportHelp", "Descargá tus facturas del año para tu contador.")}>
              <span className="text-xs text-slate-400 hidden sm:inline">{t("finance.exportFor", "Para el contador:")}</span>
              <button
                onClick={() => exportFile("csv")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
              <button
                onClick={() => exportFile("pdf")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
              >
                <Download className="h-3.5 w-3.5" /> PDF
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-400 border-b border-slate-100 dark:border-slate-700">
                  <th className="py-2 font-medium">{t("finance.date", "Fecha")}</th>
                  <th className="py-2 font-medium">{t("finance.client", "Cliente")}</th>
                  <th className="py-2 font-medium hidden sm:table-cell">{t("finance.job", "Trabajo")}</th>
                  <th className="py-2 font-medium text-right">{t("finance.amount", "Monto")}</th>
                </tr>
              </thead>
              <tbody>
                {data.facturas.slice(0, 12).map((f) => (
                  <tr key={f.id} className="border-b border-slate-50 dark:border-slate-700/50">
                    <td className="py-2 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {new Date(f.fecha).toLocaleDateString("es-AR", { day: "2-digit", month: "short" })}
                    </td>
                    <td className="py-2 text-slate-700 dark:text-slate-300 truncate max-w-[120px]">{f.cliente}</td>
                    <td className="py-2 text-slate-500 dark:text-slate-400 truncate max-w-[160px] hidden sm:table-cell">{f.trabajo}</td>
                    <td className="py-2 text-right font-medium text-slate-900 dark:text-white whitespace-nowrap">{ars(f.monto)}</td>
                  </tr>
                ))}
                {data.facturas.length === 0 && (
                  <tr><td colSpan={4} className="py-6 text-center text-slate-400">{t("finance.noInvoices", "Todavía no tenés trabajos facturados.")}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

        </>
      )}

      {tab === "impuestos" && (
        <TaxTab data={data} onSaved={(d) => setData((p) => (p ? { ...p, ...d } : p))} />
      )}

      {tab === "reputacion" && <ReputationTab data={data} />}

      {tab === "crecimiento" && <GrowthTab data={data} />}

      {tab === "profesional" && (
        <ProfessionalTab data={data} onSaved={(d) => setData((p) => (p ? { ...p, profesional: { ...p.profesional, ...d } } : p))} />
      )}

      {/* Disclaimer */}
      <p className="text-xs text-slate-400 dark:text-slate-500 mt-6 flex items-start gap-2">
        <Info className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
        {t("finance.disclaimer", "Esta información es orientativa y no constituye asesoramiento contable ni fiscal. Ante cualquier duda sobre tus obligaciones (monotributo, recategorización, IIBB), consultá con tu contador.")}
      </p>
    </div>
  );
}
