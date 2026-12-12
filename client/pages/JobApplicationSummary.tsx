import { useEffect, useState } from "react";
import { getImageUrl } from "../utils/imageUrl";
import AvatarConInicial from "@/components/ui/AvatarConInicial";
import WorkerNetAmount from "@/components/jobs/WorkerNetAmount";
import { useTranslation, Trans } from 'react-i18next';
import { useParams, useNavigate, Link, useLocation } from "react-router-dom";
import { avisarMomentoParaNotificaciones } from "../utils/momentoDeAvisos";
import { Helmet } from "react-helmet-async";
import { useAuth } from "../hooks/useAuth";
import {
  ArrowLeft,
  Calendar,
  Clock,
  MapPin,
  Star,
  User,
  DollarSign,
  Loader2,
  CheckCircle,
  MessageCircle,
  AlertCircle,
  ClipboardList,
} from "lucide-react";
import type { Job } from "@/types";
import { getClientInfo } from "@/lib/utils";
import AvisoSinProteccion from "@/components/pagos/AvisoSinProteccion";
import Transicion from "../components/ui/Transicion";
import { lugaresDelTrabajo, precioDeUnLugar } from "../../shared/jobs/precioDelLugar";
import { esACotizar, COMO_SE_COTIZA } from "../../shared/jobs/modalidadDePrecio";
import { textoParaQuienSePostula } from "../../shared/jobs/plazasSinCubrir";
import { AVISO_DE_FOTOS_AL_CONTRATAR } from "../../shared/momentos/momentos";
import { AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA } from "../../shared/contratos/inicioYFinDelContrato";
import { AVISO_DEL_COBRO_PARA_QUIEN_TRABAJA } from "../../shared/pagos/cobroEnEspera";
import { useMiPostulacion, YaTePostulaste } from "../components/OfertasYaHechas";

export default function JobApplicationSummary() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const { user, token } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [job, setJob] = useState<Job | null>(null);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchJob = async () => {
      try {
        const response = await fetch(`/api/jobs/${id}`);
        const data = await response.json();
        if (data.success) {
          setJob(data.job);
        } else {
          setError(data.message || "No se pudo cargar el trabajo");
        }
      } catch (err) {
        setError("Error al cargar el trabajo");
        console.error("Error fetching job:", err);
      } finally {
        setLoading(false);
      }
    };

    if (id) {
      fetchJob();
    }
  }, [id]);

  // Redirect if not logged in
  useEffect(() => {
    if (!loading && !user) {
      navigate("/login", { state: { from: `/jobs/${id}/apply` } });
    }
  }, [loading, user, navigate, id]);

  const miPostulacion = useMiPostulacion(id, localStorage.getItem("token"));

  /** Con uno o varios lugares es lo mismo: queda una postulación pendiente y quien publicó elige (ahí se crea el contrato). */
  const variosLugares = Number((job as any)?.maxWorkers) > 1;
  const lugares = lugaresDelTrabajo(job as any);
  const precioPorLugar = precioDeUnLugar(job as any);
  const yaElegidos = Array.isArray((job as any)?.selectedWorkers) ? (job as any).selectedWorkers.length : 0;
  const puedeEmpezarConMenos = (job as any)?.partialStartAllowed !== false;

  const handlePostularse = async () => {
    if (!user || !job) return;
    setAccepting(true);
    setError(null);
    try {
      const inicio = job.startDate ? new Date(job.startDate).getTime() : NaN;
      const fin = (job as any).endDate ? new Date((job as any).endDate).getTime() : NaN;
      const dias = Number.isFinite(inicio) && Number.isFinite(fin) ? Math.max(1, Math.ceil((fin - inicio) / 86_400_000)) : 1;
      const lugares = Math.max(1, Number((job as any).maxWorkers) || 1);
      const response = await fetch("/api/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          job: job.id,
          coverLetter: variosLugares ? "Me postulo para este trabajo con el precio publicado para mi lugar." : "Me postulo para este trabajo con el precio publicado.",
          proposedPrice: Math.round((Number(job.price) / lugares) * 100) / 100,
          estimatedDuration: dias,
        }),
      });
      const data = await response.json();
      if (data.success) {
        avisarMomentoParaNotificaciones();
        navigate("/my-jobs?tab=applied");
      } else {
        setError(data.message || "No se pudo enviar la postulación");
      }
    } catch (err: any) {
      setError(err.message || "Error al procesar la solicitud");
    } finally {
      setAccepting(false);
    }
  };

  const handleNegotiate = async () => {
    if (!user || !job) return;

    setAccepting(true);
    setError(null);

    try {
      // Create conversation for negotiation
      const response = await fetch(`/api/proposals/start-negotiation`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          jobId: job.id,
        }),
      });

      const data = await response.json();

      if (data.success) {
        // Open chat directly — no modal, price offer initiated inside chat
        navigate(`/messages/${data.conversationId}`);
      } else {
        setError(data.message || "No se pudo iniciar la negociación");
      }
    } catch (err: any) {
      setError(err.message || "Error al procesar la solicitud");
    } finally {
      setAccepting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="h-12 w-12 animate-spin text-sky-500" />
      </div>
    );
  }

  if (error || !job) {
    return (
      <div className="container mx-auto px-4 py-12">
        <div className="max-w-2xl mx-auto">
          <div className="rounded-2xl border border-red-200 bg-red-50 dark:bg-red-900/20 p-8 text-center">
            <AlertCircle className="h-12 w-12 text-red-600 dark:text-red-400 mx-auto mb-4" />
            <p className="text-red-600 dark:text-red-400 mb-4 text-lg font-medium">
              {error || "Trabajo no encontrado"}
            </p>
            <Link
              to="/"
              className="inline-flex items-center gap-2 text-sky-600 hover:text-sky-700 font-medium"
            >
              <ArrowLeft className="h-4 w-4" />
              Volver al inicio
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const clientInfo = getClientInfo(job.client);
  const isOwnJob = user && clientInfo && clientInfo.id === user.id;

  if (isOwnJob) {
    return (
      <div className="container mx-auto px-4 py-12">
        <div className="max-w-2xl mx-auto">
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
            <AlertCircle className="h-12 w-12 text-amber-600 mx-auto mb-4" />
            <p className="text-amber-900 mb-4 text-lg">
              No puedes aplicar a tu propio trabajo
            </p>
            <Link
              to={`/jobs/${job.id}`}
              className="inline-flex items-center gap-2 text-sky-600 hover:text-sky-700 font-medium"
            >
              <ArrowLeft className="h-4 w-4" />
              Volver al trabajo
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Verificar que el trabajo esté abierto para aplicaciones
  if (job.status !== 'open') {
    return (
      <div className="container mx-auto px-4 py-12">
        <div className="max-w-2xl mx-auto">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 dark:bg-slate-800 dark:border-slate-700 p-8 text-center">
            <AlertCircle className="h-12 w-12 text-slate-500 dark:text-slate-400 mx-auto mb-4" />
            <p className="text-slate-700 dark:text-slate-300 mb-4 text-lg">
              {job.status === 'pending_approval' && t('jobApply.statusPendingApproval')}
              {job.status === 'in_progress' && t('jobApply.statusInProgress')}
              {job.status === 'completed' && t('jobApply.statusCompleted')}
              {job.status === 'cancelled' && t('jobApply.statusCancelled')}
              {job.status === 'paused' && t('jobApply.statusPaused')}
              {!['pending_approval', 'in_progress', 'completed', 'cancelled', 'paused'].includes(job.status) && t('jobApply.statusUnavailable')}
            </p>
            <Link
              to={`/jobs/${job.id}`}
              className="inline-flex items-center gap-2 text-sky-600 hover:text-sky-700 font-medium"
            >
              <ArrowLeft className="h-4 w-4" />
              Volver al trabajo
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // A cotizar no hay precio publicado: postularse acá mandaba una postulación por $0 (QA-006-04). Se cotiza con importe y detalle.
  if (esACotizar(job as any)) {
    const clienteId = typeof (job as any).client === "object" ? (job as any).client?.id : (job as any).clientId ?? (job as any).postedBy;
    return (
      <div className="container mx-auto px-4 py-12">
        <div className="max-w-2xl mx-auto rounded-2xl border border-sky-200 bg-sky-50 dark:bg-slate-800 dark:border-slate-700 p-8" data-testid="postular-a-cotizar">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white mb-2">{job.title}</h1>
          <p className="text-slate-700 dark:text-slate-300 mb-6">{COMO_SE_COTIZA}</p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => navigate(`/quotes/new?recipientId=${clienteId}&jobId=${job.id}`)}
              className="rounded-xl bg-sky-600 px-6 py-3 font-semibold text-white hover:bg-sky-700"
            >
              Enviar cotización
            </button>
            <Link to={`/jobs/${job.id}`} className="rounded-xl border border-slate-300 px-6 py-3 text-center font-medium text-slate-700 dark:text-slate-200">
              Volver al trabajo
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <Helmet>
        <title>Aplicar a {job.title} - DoApp</title>
        <meta name="description" content={`Resumen de aplicación para ${job.title}`} />
      </Helmet>
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900 py-8">
        <div className="container mx-auto px-4">
          {/* Back Button - Only visible on mobile */}
          <div className="mb-6 md:hidden">
            <Link
              to={`/jobs/${job.id}`}
              className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              Volver al trabajo
            </Link>
          </div>

          <div className="max-w-4xl mx-auto">
            {/* Header */}
            <div className="text-center mb-8">
              <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-sky-100 dark:bg-sky-900/30 mb-4">
                <CheckCircle className="h-8 w-8 text-sky-600 dark:text-sky-400" />
              </div>
              <h1 className="text-3xl font-bold text-slate-900 dark:text-white mb-2">
                Resumen de Aplicación
              </h1>
              <p className="text-slate-600 dark:text-slate-400">
                Revisa los detalles antes de confirmar tu aplicación
              </p>
            </div>

            {/* Job Summary Card */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-8 shadow-lg mb-6">
              {/* Title and Price */}
              <div className="flex items-start justify-between mb-6">
                <div className="flex-1">
                  <h2 className="text-2xl font-bold text-slate-900 dark:text-white mb-2">
                    {job.title}
                  </h2>
                  <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                    <MapPin className="h-4 w-4" />
                    <span>{job.location}</span>
                  </div>
                </div>
                <div className="rounded-2xl bg-gradient-to-r from-sky-500 to-sky-600 px-6 py-3 text-center" data-testid="pago-del-trabajo">
                  <div className="text-sm text-sky-100">{variosLugares ? "Pago para vos (un lugar)" : t('jobApply.payment')}</div>
                  <div className="text-2xl font-bold text-white">
                    ${(variosLugares ? precioPorLugar : Number(job.price)).toLocaleString("es-AR")}
                  </div>
                  {variosLugares && (
                    <div className="mt-0.5 text-xs text-sky-100" data-testid="total-dividido">
                      Total del trabajo ${Number(job.price).toLocaleString("es-AR")}, dividido entre {lugares} trabajadores
                    </div>
                  )}
                </div>
              </div>

              {/* Lo que va a cobrar de verdad. El precio de arriba es lo que
                  ofrece el cliente; sin esto el trabajador cotiza sobre un
                  número que no recibe y reclama cuando le llega menos. */}
              {/* En un trabajo de varios lugares se calcula sobre el precio de UN lugar (el total se reparte); con un solo lugar, sobre el trabajo entero. */}
              {variosLugares ? <WorkerNetAmount price={precioPorLugar} className="mb-6" /> : <WorkerNetAmount jobId={job.id} className="mb-6" />}

              {/*
                Justo debajo de cuánto va a cobrar, porque es la otra mitad de
                la misma pregunta: cuánto, y qué pasa si no pagan. Esta es la
                última pantalla antes de comprometer tiempo, así que acá el
                aviso va completo y no compacto.
              */}
              {job.paymentMode === "on_completion" && (
                <AvisoSinProteccion momento="postulacion" rol="trabajador" className="mb-6" />
              )}

              {/* Dates Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 p-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-100 dark:bg-sky-900/30 text-sky-600">
                    <Calendar className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Inicio
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
                      {new Date(job.startDate).toLocaleDateString("es-AR", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {new Date(job.startDate).toLocaleTimeString("es-AR", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 p-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-100 dark:bg-sky-900/30 text-sky-600">
                    <Clock className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Fin estimado
                    </p>
                    {job.endDate ? (
                      <>
                        <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
                          {new Date(job.endDate).toLocaleDateString("es-AR", {
                            day: "numeric",
                            month: "long",
                            year: "numeric",
                          })}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {new Date(job.endDate).toLocaleTimeString("es-AR", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      </>
                    ) : (
                      <p className="mt-0.5 text-sm font-semibold text-amber-600 dark:text-amber-400">
                        Por definir
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Description */}
              <div className="mb-6">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-3">
                  Descripción
                </h3>
                <p className="text-slate-600 dark:text-slate-400 whitespace-pre-line leading-relaxed">
                  {job.description}
                </p>
              </div>

              {/* Client Info */}
              {clientInfo && (
                <div className="border-t border-slate-200 dark:border-slate-700 pt-6">
                  <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-4">
                    Cliente
                  </h3>
                  <div className="flex items-center gap-3">
                    <AvatarConInicial src={clientInfo.avatar ? getImageUrl(clientInfo.avatar) : null} nombre={clientInfo.name} className="h-12 w-12 rounded-full" />
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {clientInfo.name}
                      </p>
                      <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                        <div className="flex items-center gap-1">
                          <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                          <span>{(Number(clientInfo.rating) || 0).toFixed(1)}</span>
                        </div>
                        <span>•</span>
                        <span>{clientInfo.completedJobs || 0} trabajos completados</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Tips for workers */}
            <div className="rounded-xl border border-sky-200 dark:border-sky-700 bg-sky-50 dark:bg-sky-900/20 p-4 mb-6">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-base">💡</span>
                <span className="text-sm font-semibold text-sky-800 dark:text-sky-200">{t('jobApply.tipsTitle')}</span>
              </div>
              <ul className="space-y-1.5 text-xs text-sky-700 dark:text-sky-300">
                <li className="flex items-start gap-1.5"><span className="text-sky-500 mt-0.5">⭐</span> <span><Trans i18nKey="jobApply.tipExcellent" components={{ b: <strong /> }} /></span></li>
                <li className="flex items-start gap-1.5"><span className="text-sky-500 mt-0.5">📝</span> <span><Trans i18nKey="jobApply.tipBlog" components={{ b: <strong /> }} /></span></li>
                <li className="flex items-start gap-1.5"><span className="text-sky-500 mt-0.5">🔑</span> <span><Trans i18nKey="jobApply.tipCode" components={{ b: <strong /> }} /></span></li>
                <li className="flex items-start gap-1.5"><span className="text-sky-500 mt-0.5">💬</span> <span><Trans i18nKey="jobApply.tipCommunicate" components={{ b: <strong /> }} /></span></li>
                <li className="flex items-start gap-1.5"><span className="text-sky-500 mt-0.5">📸</span> {t('jobApply.tipPhotos')}</li>
                <li className="flex items-start gap-1.5"><span className="text-sky-500 mt-0.5">🤝</span> <span><Trans i18nKey="jobApply.tipCounterOffer" components={{ b: <strong /> }} /></span></li>
              </ul>
            </div>

            {/* Error Message */}
            <Transicion mostrar={!!error}>
            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-900/20 p-4 mb-6">
                <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
              </div>
            )}
            </Transicion>

            {variosLugares && (
              <div role="note" className="mb-4 space-y-1.5 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-900/20 dark:text-sky-100" data-testid="aviso-varios-lugares">
                <p>
                  Este trabajo busca <strong>{lugares} trabajadores</strong> ({yaElegidos} de {lugares} ya elegidos): tu postulación queda como propuesta y el cliente elige a quiénes contrata.
                </p>
                <p>
                  El total de <strong>${Number(job.price).toLocaleString("es-AR")}</strong> se divide entre los trabajadores: si te eligen, cobrás <strong>${precioPorLugar.toLocaleString("es-AR")}</strong> (si al elegirte el cliente reparte distinto, lo ves en tu contrato).
                </p>
                <p>
                  {puedeEmpezarConMenos
                    ? `Puede empezar con menos de ${lugares} trabajadores si el cliente lo confirma, así que tu trabajo podría empezar antes de que se complete el equipo. ${textoParaQuienSePostula(lugares, esACotizar(job as any))}`
                    : `Necesita los ${lugares} trabajadores para empezar: no arranca hasta cubrir todos los lugares, aunque a vos te hayan elegido.`}
                </p>
              </div>
            )}

            <p className="mb-3 text-center text-xs text-slate-500 dark:text-slate-400" data-testid="aviso-de-fotos">{AVISO_DE_FOTOS_AL_CONTRATAR}</p>
            <p className="mb-3 text-center text-xs text-slate-500 dark:text-slate-400" data-testid="aviso-del-inicio">{AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA}</p>
            <p className="mb-3 text-center text-xs text-slate-500 dark:text-slate-400" data-testid="aviso-del-cobro">{AVISO_DEL_COBRO_PARA_QUIEN_TRABAJA}</p>

            {/* Antes de ofrecer postularse se mira si ya lo hizo */}
            {miPostulacion && <YaTePostulaste postulacionId={miPostulacion} />}

            {/* Action Buttons */}
            <div className={`grid grid-cols-1 md:grid-cols-3 gap-4 ${miPostulacion || miPostulacion === undefined ? "hidden" : ""}`}>
              {/* Apply without quote */}
              <button
                onClick={handlePostularse}
                disabled={accepting}
                className="flex flex-col items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-sky-600 px-6 py-5 font-semibold text-white shadow-lg shadow-sky-500/30 transition-all hover:from-sky-600 hover:to-sky-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {accepting ? (
                  <Loader2 className="h-6 w-6 animate-spin" />
                ) : (
                  <CheckCircle className="h-6 w-6" />
                )}
                <span className="text-base">{variosLugares ? "Postularme" : t('jobApply.applyNow')}</span>
                <span className="text-xs text-sky-100 font-normal">{variosLugares ? "Con el precio publicado, sin cotización" : t('jobApply.noQuote')}</span>
              </button>

              {/* Apply with quote */}
              <button
                onClick={() => {
                  const clientId = typeof job?.client === 'object'
                    ? job?.client?.id || job?.client?.id
                    : job?.postedBy;
                  navigate(`/quotes/new?recipientId=${clientId}&jobId=${job?.id || id}&apply=true`);
                }}
                disabled={accepting}
                className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-emerald-500 bg-white dark:bg-slate-800 px-6 py-5 font-semibold text-emerald-600 dark:text-emerald-400 transition-all hover:bg-emerald-50 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <ClipboardList className="h-6 w-6" />
                <span className="text-base">{t('jobApply.applyWithQuote')}</span>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-normal">{t('jobApply.proposePrice')}</span>
              </button>

              {/* Negotiate / Chat */}
              <button
                onClick={handleNegotiate}
                disabled={accepting}
                className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-6 py-5 font-semibold text-slate-600 dark:text-slate-300 transition-all hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {accepting ? (
                  <Loader2 className="h-6 w-6 animate-spin" />
                ) : (
                  <MessageCircle className="h-6 w-6" />
                )}
                <span className="text-base">{t('jobApply.chatFirst')}</span>
                <span className="text-xs text-slate-400 font-normal">{t('jobApply.negotiateFirst')}</span>
              </button>
            </div>

            {/* Cómo funciona cada opción */}
            <div className="mt-6 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-4 text-left">
              <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide mb-3">{t('jobApply.howItWorks')}</p>
              <div className="space-y-3">
                <div className="flex gap-3">
                  <span className="text-sky-500 font-bold text-sm shrink-0">1.</span>
                  <div>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{t('jobApply.applyDirectlyTitle')}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t('jobApply.applyDirectlyDesc')}</p>
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="text-emerald-500 font-bold text-sm shrink-0">2.</span>
                  <div>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{t('jobApply.applyQuoteTitle')}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400"><Trans i18nKey="jobApply.applyQuoteDesc" components={{ b: <strong className="text-emerald-600 dark:text-emerald-400" /> }} /></p>
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="text-slate-400 font-bold text-sm shrink-0">3.</span>
                  <div>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{t('jobApply.chatFirstTitle')}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t('jobApply.chatFirstDesc')}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
