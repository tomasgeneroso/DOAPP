import { crearGuardiaDelCodigoPostal } from "../../shared/geo/guardiaDelCodigoPostal";
import { useState, useEffect, useRef } from "react";
import { codigoPostalDeLaProvincia, direccionDeOtraZona } from "../../shared/geo/provinciaDelCodigoPostal";
import { motivoDelFinFlexibleFueraDePlazo, textoDelPlazoDelFin } from "../../shared/jobs/fechaDeFinFlexible";
import { Helmet } from "react-helmet-async";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../components/ui/Toast";
import {
  Calendar,
  Clock,
  DollarSign,
  FileText,
  ImageIcon,
  MapPin,
  Tag,
  X,
  Loader2,
  ArrowLeft,
  AlertTriangle,
  HelpCircle,
  MessageSquare,
} from "lucide-react";
import { JOB_CATEGORIES, JOB_TAGS, canJobsOverlap, getCategoryById } from "../../shared/constants/categories";
import CalleYNumero from "@/components/ui/CalleYNumero";
import RangoDeFechas from "@/components/ui/RangoDeFechas";
import MontoEnPesos from "@/components/ui/MontoEnPesos";
import { detallesDeUbicacion, sanearCalle, validarCalleYNumero, type LugarSugerido } from "../../shared/geo/lugares";
import LocationAutocomplete from "@/components/ui/LocationAutocomplete";
import { aCoordenada } from "@/utils/coordenadas";
import { getImageUrl } from "@/utils/imageUrl";
import FileUploadWithPreview from "@/components/ui/FileUploadWithPreview";
import NeighborhoodAutocomplete from "@/components/ui/NeighborhoodAutocomplete";
import { useCoherenciaDeDireccion } from "@/hooks/useCoherenciaDeDireccion";
import Transicion from "../components/ui/Transicion";
import { bloqueoDelPresupuesto } from "../../shared/jobs/cambioDePresupuesto";
import { precioParaMostrar } from "../../shared/jobs/modalidadDePrecio";
import DireccionDeDestino from '../components/jobs/DireccionDeDestino';
import type { Destino } from '../../shared/jobs/destinoYPies';
import { sinEnviarConEnter } from '../utils/senalarCampo';
import { diaArgentino } from '../../shared/fechas/zonaArgentina';

interface FormFieldProps {
  label: string;
  icon: React.ElementType;
  description?: string;
  required?: boolean;
  children: React.ReactNode;
}

function FormField({
  label,
  icon: Icon,
  description,
  required,
  children,
}: FormFieldProps) {
  return (
    <div>
      <label className="block text-sm font-medium leading-6 text-gray-900 dark:text-slate-200 mb-2">
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          {label}
          {required && <span className="text-red-500 font-bold">*</span>}
        </div>
      </label>
      {children}
      {description && (
        <p className="mt-2 text-xs text-gray-500 dark:text-slate-400">{description}</p>
      )}
    </div>
  );
}

export default function EditJobScreen() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, token } = useAuth();
  const { success: toastSuccess } = useToast();
  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form fields
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  // El precio tal como vino, y lo que decide si se puede cambiar: sin tocarlo no se manda (un redondeo no es un cambio de precio).
  const [precioCargado, setPrecioCargado] = useState("");
  const [acordado, setAcordado] = useState<{ publicationPaid: boolean; hayAlguienElegido: boolean; startDate: string | null }>({ publicationPaid: false, hayAlguienElegido: false, startDate: null });
  const [selectedCategory, setSelectedCategory] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [customTag, setCustomTag] = useState("");
  const [location, setLocation] = useState("");
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [neighborhood, setNeighborhood] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [addressStreet, setAddressStreet] = useState("");
  const [addressNumber, setAddressNumber] = useState("");
  const [addressDetails, setAddressDetails] = useState("");
  const [contextoGeo, setContextoGeo] = useState<{ provincia?: string; ciudad?: string } | null>(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [existingImages, setExistingImages] = useState<string[]>([]);
  // Fotos guardadas en el trabajo cuyo archivo ya no está en el servidor: se muestran como «no disponible» y se pueden quitar.
  const [fotosRotas, setFotosRotas] = useState<Set<string>>(new Set());
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [pies, setPies] = useState<string[]>([]);
  const [piesDeLasQueEstaban, setPiesDeLasQueEstaban] = useState<Record<string, string>>({});
  const [destino, setDestino] = useState<Destino | null>(null);
  const [jobStatus, setJobStatus] = useState("");
  const [cancellationReason, setCancellationReason] = useState("");
  const [hasExpiredDates, setHasExpiredDates] = useState(false);
  const [originalEndDate, setOriginalEndDate] = useState("");
  const [endDateFlexible, setEndDateFlexible] = useState(false);
  const [allowCounterOffers, setAllowCounterOffers] = useState(true);
  // A cotizar: no hay precio publicado, así que no se ofrece cerrar a contraofertas (QA-006-04; el servidor lo fuerza igual).
  const [aCotizar, setACotizar] = useState(false);
  const [overlapWarning, setOverlapWarning] = useState<{ message: string; jobTitle: string } | null>(null);
  const [userJobs, setUserJobs] = useState<any[]>([]);

  // Check if user has updated dates to valid future dates
  const datesAreValid = () => {
    if (!hasExpiredDates) return true;
    if (!startDate) return false;

    // If endDateFlexible is true, only startDate is required
    if (endDateFlexible) {
      const now = new Date();
      const newStart = new Date(startDate);
      if (isNaN(newStart.getTime())) return false;
      return newStart > now;
    }

    if (!endDate) return false;

    const now = new Date();
    const newStart = new Date(startDate);
    const newEnd = new Date(endDate);

    // Check if dates are valid Date objects
    if (isNaN(newStart.getTime()) || isNaN(newEnd.getTime())) return false;

    // For rescheduling: only require end date to be in the future
    // Start date can be in the past if user is editing quickly
    // End date must be after start date
    return newEnd > now && newEnd > newStart;
  };

  // Check if dates have been changed from original expired dates
  const datesHaveChanged = () => {
    if (!originalEndDate) return false;
    const originalEnd = new Date(originalEndDate);
    const newEnd = new Date(endDate);
    // Consider changed if end date is different by more than 1 minute
    return Math.abs(newEnd.getTime() - originalEnd.getTime()) > 60000;
  };

  // Fields should be disabled if dates are expired and not yet updated to valid future dates
  // But allow editing if user has changed the dates to valid future dates
  const fieldsDisabled = hasExpiredDates && !datesAreValid();

  // Fetch job data
  useEffect(() => {
    const fetchJob = async () => {
      try {
        const response = await fetch(`/api/jobs/${id}`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        const data = await response.json();

        if (data.success && data.job) {
          const job = data.job;

          // Check if user is the owner
          const clientId = typeof job.client === 'string' ? job.client : (job.client?.id);
          const userId = user?.id;

          if (clientId !== userId) {
            setError(t('jobs.noPermissionToEdit', 'You do not have permission to edit this job'));
            setLoading(false);
            return;
          }

          // Populate form fields
          setTitle(job.title || "");
          setSummary(job.summary || "");
          setDescription(job.description || "");
          setPrice(job.price ? String(Math.round(Number(job.price))) : "");
          setPrecioCargado(job.price ? String(Math.round(Number(job.price))) : "");
          setAcordado({ publicationPaid: !!job.publicationPaid, hayAlguienElegido: (job.selectedWorkers?.length ?? 0) > 0 || Boolean(job.doer), startDate: job.startDate || null });
          setSelectedCategory(job.category || "");
          setSelectedTags(job.tags || []);
          setLocation(job.location || "");
          setLatitude(aCoordenada(job.latitude));
          setLongitude(aCoordenada(job.longitude));
          setNeighborhood(job.neighborhood || "");
          setPostalCode(job.postalCode || "");
          setAddressStreet(job.addressStreet || "");
          setAddressNumber(job.addressNumber || "");
          setAddressDetails(job.addressDetails || "");
          setStartDate(job.startDate ? new Date(job.startDate).toISOString() : "");
          setEndDate(job.endDate ? new Date(job.endDate).toISOString() : "");
          setEndDateFlexible(job.endDateFlexible || false);
          setAllowCounterOffers(job.allowCounterOffers !== false);
          setACotizar(job.pricingMode === 'quote');
          setExistingImages(job.images || []);
          setPiesDeLasQueEstaban(job.imageCaptions || {});
          setDestino(job.destination || null);
          setJobStatus(job.status || "");
          setCancellationReason(job.cancellationReason || "");

          // Check if job has expired dates (only if endDateFlexible is false)
          if (!job.endDateFlexible && job.endDate) {
            const jobEnd = new Date(job.endDate);
            const now = new Date();
            if (jobEnd < now) {
              setHasExpiredDates(true);
              setOriginalEndDate(job.endDate);
            }
          }
        } else {
          setError(data.message || t('jobs.errorLoadingJob', 'Could not load the job'));
        }
      } catch (err) {
        setError(t('jobs.errorLoadingJob', 'Error loading job'));
        console.error("Error fetching job:", err);
      } finally {
        setLoading(false);
      }
    };

    if (id && token) {
      fetchJob();
    }
  }, [id, token, user]);

  // Fetch user's other jobs for overlap validation
  useEffect(() => {
    const fetchUserJobs = async () => {
      if (!token || !user) return;
      try {
        const response = await fetch(`/api/jobs/my-jobs`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await response.json();
        if (data.success) {
          // Filter out the current job and only keep active ones
          const activeJobs = (data.jobs || []).filter((job: any) =>
            job.id !== id &&
            job.id !== id &&
            ['open', 'in_progress', 'pending_payment', 'pending_approval'].includes(job.status)
          );
          setUserJobs(activeJobs);
        }
      } catch (err) {
        console.error('Error fetching user jobs:', err);
      }
    };
    fetchUserJobs();
  }, [token, user, id]);

  // Check for date overlaps when dates or category change
  useEffect(() => {
    if (!startDate || !selectedCategory || userJobs.length === 0) {
      setOverlapWarning(null);
      return;
    }

    const newStart = new Date(startDate);
    const newEnd = endDateFlexible ? null : (endDate ? new Date(endDate) : null);

    for (const existingJob of userJobs) {
      const existingStart = new Date(existingJob.startDate);
      const existingEnd = existingJob.endDateFlexible ? null : (existingJob.endDate ? new Date(existingJob.endDate) : null);

      // Check if dates overlap
      let datesOverlap = false;

      if (endDateFlexible || existingJob.endDateFlexible) {
        // For flexible jobs, check if start dates are on the same day
        datesOverlap = diaArgentino(newStart) === diaArgentino(existingStart);
      } else if (newEnd && existingEnd) {
        // Both have fixed dates - check proper overlap
        datesOverlap = newStart <= existingEnd && newEnd >= existingStart;
      }

      if (datesOverlap) {
        // Check if categories can overlap
        if (!canJobsOverlap(selectedCategory, existingJob.category)) {
          const existingCategoryInfo = getCategoryById(existingJob.category);
          const newCategoryInfo = getCategoryById(selectedCategory);

          setOverlapWarning({
            message: `Los trabajos de ${newCategoryInfo?.label || selectedCategory} no pueden superponerse con trabajos de ${existingCategoryInfo?.label || existingJob.category}. Solo se permite superposición entre trabajos presenciales y remotos (tecnología).`,
            jobTitle: existingJob.title
          });
          return;
        }
      }
    }

    setOverlapWarning(null);
  }, [startDate, endDate, endDateFlexible, selectedCategory, userJobs]);

  const handleAddTag = (tag: string) => {
    if (tag && !selectedTags.includes(tag) && selectedTags.length < 10) {
      setSelectedTags([...selectedTags, tag]);
    }
  };

  /** Provincia y localidad que se usan para acotar las calles: la elegida, o la que se deduce de lo escrito («Ciudad, Provincia»). */
  const contextoDeCalles = (() => {
    if (contextoGeo?.provincia) return contextoGeo;
    const partes = location.split(",").map((p) => p.trim()).filter(Boolean);
    return partes.length >= 2 ? { ciudad: partes[0], provincia: partes[partes.length - 1] } : {};
  })();

  /**
   * Cambiar el barrio o el código postal a mano deja la dirección congruente (pedido del dueño, 2026-11-13): se ubica lo escrito y cambian con ello el mapa, la
   * ciudad y el código postal (o el barrio); si la calle de antes ya no corresponde, se borra y se avisa.
   */
  // QA-006-06: cada elección de dirección es un turno; la respuesta de una elección anterior que llega tarde no pisa la nueva.
  const turnoDeLaDireccion = useRef(0);
  // H05-race (informe QA del 14/12): lo que la persona escribe en el código postal no lo pisa una respuesta del mapa que llega después.
  const guardiaDelCodigoPostal = useRef(crearGuardiaDelCodigoPostal()).current;
  const coherencia = useCoherenciaDeDireccion({
    zona: contextoDeCalles,
    hayCalle: !!addressStreet.trim(),
    codigoPostalActual: postalCode,
    setLocation,
    setNeighborhood,
    setPostalCode,
    setAddressStreet,
    setAddressNumber,
    setLatitude,
    setLongitude,
    setContextoGeo,
  });

  /** Elegir una dirección exacta completa calle, número, barrio y código postal; un barrio o una localidad, lo que tengan. */
  const completarDesdeLugar = async (l: LugarSugerido) => {
    coherencia.limpiarAviso();
    // Otra ciudad o localidad: lo que había (calle, barrio, código postal) era de la anterior y no puede quedar mezclado con la nueva.
    const cambioLaZona = !!l.ciudad && !!contextoDeCalles.ciudad && l.ciudad.trim().toLowerCase() !== contextoDeCalles.ciudad.trim().toLowerCase();
    setContextoGeo({ provincia: l.provincia || undefined, ciudad: l.ciudad || undefined });
    if (l.calle) {
      setAddressStreet(l.calle);
      setAddressNumber(l.numero);
    } else if (cambioLaZona) {
      setAddressStreet("");
      setAddressNumber("");
    }
    if (l.barrio) setNeighborhood(l.barrio);
    else if (cambioLaZona || l.calle) setNeighborhood("");
    if (l.codigoPostal) setPostalCode(l.codigoPostal);
    else if (cambioLaZona || l.calle) setPostalCode("");
    if (!l.barrio || !l.codigoPostal) {
      const mio = ++turnoDeLaDireccion.current;
      const marcaDelCodigo = guardiaDelCodigoPostal.marca();
      const d = await detallesDeUbicacion(l.lat, l.lon);
      if (d && mio === turnoDeLaDireccion.current) {
        if (!l.barrio && d.barrio) setNeighborhood(d.barrio);
        if (!l.codigoPostal && d.codigoPostal && codigoPostalDeLaProvincia(d.codigoPostal, l.provincia) && guardiaDelCodigoPostal.puedeCompletar(marcaDelCodigo)) setPostalCode(d.codigoPostal);
      }
    }
  };

  /** Al elegir una dirección en «Calle»: se completan la zona, el barrio, el código postal y el punto del mapa. */
  const completarDesdeCalle = async (d: { calle: string; numero: string; ciudad: string; provincia: string; lat?: number; lon?: number }) => {
    // QA-006-06: una calle homónima de otra zona no cambia la ubicación escrita, ni el mapa, ni el código postal: se avisa y se pide confirmar.
    if (direccionDeOtraZona(location, d)) {
      coherencia.avisarProblema(`Esa calle está en ${[d.ciudad, d.provincia].filter(Boolean).join(", ")} y no en ${location}. Si es ahí, cambiá primero la ubicación; si no, elegí la calle de ${location}.`);
      return;
    }
    setContextoGeo((prev) => prev ?? { provincia: d.provincia || undefined, ciudad: d.ciudad || undefined });
    if (!location.trim() && (d.ciudad || d.provincia)) setLocation([d.ciudad, d.provincia].filter((x, i, a) => x && a.indexOf(x) === i).join(", "));
    if (d.lat !== undefined && d.lon !== undefined) {
      setLatitude(d.lat);
      setLongitude(d.lon);
      const mio = ++turnoDeLaDireccion.current;
      const marcaDelCodigo = guardiaDelCodigoPostal.marca();
      const det = await detallesDeUbicacion(d.lat, d.lon);
      if (det && mio === turnoDeLaDireccion.current) {
        if (det.barrio) setNeighborhood(det.barrio);
        if (det.codigoPostal && codigoPostalDeLaProvincia(det.codigoPostal, d.provincia) && guardiaDelCodigoPostal.puedeCompletar(marcaDelCodigo)) setPostalCode(det.codigoPostal);
      }
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setSelectedTags(selectedTags.filter((tag) => tag !== tagToRemove));
  };

  const handleAddCustomTag = () => {
    if (customTag.trim()) {
      handleAddTag(customTag.trim().toLowerCase());
      setCustomTag("");
    }
  };

  const handleRemoveExistingImage = (imageUrl: string) => {
    setExistingImages(existingImages.filter(img => img !== imageUrl));
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSubmitting(true);
    setError(null);

    // Dirección: la calle sin el número adentro y el número solo con dígitos.
    let calle = addressStreet.trim();
    let numero = addressNumber.trim();
    const separada = sanearCalle(calle);
    if (separada.numero && !numero) {
      calle = separada.calle;
      numero = separada.numero;
    }
    const problemaDeDireccion = validarCalleYNumero(calle, numero);
    if (problemaDeDireccion) {
      setError(problemaDeDireccion);
      setIsSubmitting(false);
      return;
    }

    const submitData = new FormData();

    submitData.append("title", title);
    submitData.append("summary", summary);
    submitData.append("description", description);
    if (!aCotizar && price !== precioCargado) submitData.append("price", price);
    submitData.append("category", selectedCategory);
    submitData.append("tags", JSON.stringify(selectedTags));
    submitData.append("allowCounterOffers", String(allowCounterOffers));
    submitData.append("location", location);
    if (latitude !== null && longitude !== null) {
      submitData.append("latitude", String(latitude));
      submitData.append("longitude", String(longitude));
    }
    if (neighborhood) submitData.append("neighborhood", neighborhood);
    if (postalCode) submitData.append("postalCode", postalCode);
    submitData.append("addressStreet", calle);
    submitData.append("addressNumber", numero);
    submitData.append("addressDetails", addressDetails.trim());
    submitData.append("startDate", startDate);
    submitData.append("endDateFlexible", endDateFlexible.toString());
    if (!endDateFlexible && endDate) {
      submitData.append("endDate", endDate);
    }
    submitData.append("existingImages", JSON.stringify(existingImages));
    submitData.append("existingCaptions", JSON.stringify(piesDeLasQueEstaban));
    submitData.append("imageCaptions", JSON.stringify(pies));
    submitData.append("destination", destino ? JSON.stringify(destino) : "");

    // Add new files
    selectedFiles.forEach((file) => {
      submitData.append("images", file);
    });

    try {
      const response = await fetch(`/api/jobs/${id}`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        credentials: 'include',
        body: submitData,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Error al actualizar el trabajo");
      }

      // Una publicación que ya se había devuelto al saldo se reprograma pero no sale gratis: hay que pagarla (con el saldo vinculado o por la pasarela).
      if (data.requiresPayment) {
        toastSuccess(
          t('jobs.rescheduledPending', 'Trabajo reprogramado'),
          t('jobs.rescheduledPendingDesc', 'Falta pagar la publicación para volver a publicarla. Podés pagarla con tu saldo a favor.')
        );
        navigate(data.redirectTo || `/jobs/${id}/payment`);
        return;
      }

      // Con personas elegidas el cambio se PIDE: el trabajo queda como estaba hasta que todas lo acepten, y el pedido se ve en la pantalla del trabajo.
      if (data.pedidoDeCambio) {
        toastSuccess('Pedido enviado', data.message || 'El trabajo queda como estaba hasta que todas las personas elegidas lo acepten.');
        navigate(`/jobs/${id}`);
        return;
      }

      // Show success message based on whether it needs approval
      if (data.requiresApproval) {
        toastSuccess(
          t('jobs.sentForApproval', 'Job sent for approval'),
          t('jobs.sentForApprovalDesc', 'Your job has been updated and will be reviewed by our team before publishing.')
        );
      } else {
        toastSuccess(t('jobs.jobUpdated', 'Job updated'), t('jobs.jobUpdatedDesc', 'Changes have been saved successfully.'));
      }

      // Un borrador sin pagar sigue su camino: lo que falta es el pago.
      if (!acordado.publicationPaid && ["draft", "pending_payment"].includes(jobStatus)) {
        navigate(`/jobs/${id}/payment`);
        return;
      }

      // Redirect back to job detail
      navigate(`/jobs/${id}`);
    } catch (err: any) {
      setError(err.message || t('jobs.errorUpdatingJob', 'Could not update the job. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Volver a publicar una publicación cancelada o rechazada es otra cosa: ahí se cargan fechas y precio nuevos.
  const republica = ['cancelled', 'rejected'].includes(jobStatus);
  // Pagada, el precio se cambia SOLO desde el trabajo (ahí se ve lo que va a pasar y, con alguien elegido, tiene que aceptarlo). Una cancelada se vuelve a pagar: se edita libre.
  const precioSeCambiaAparte = acordado.publicationPaid && jobStatus !== 'cancelled';
  const frenoDelPrecio = republica || precioSeCambiaAparte ? null : bloqueoDelPresupuesto({ status: jobStatus, publicationPaid: acordado.publicationPaid, startDate: acordado.startDate, hayAlguienElegido: acordado.hayAlguienElegido });
  const fechasAcordadas = !republica && acordado.hayAlguienElegido;

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="h-12 w-12 animate-spin text-sky-500" />
      </div>
    );
  }

  if (error && !title) {
    return (
      <div className="container mx-auto px-4 py-12">
        <div className="text-center">
          <p className="text-red-600 mb-4">{error}</p>
          <Link
            to="/"
            className="text-sky-600 hover:text-sky-700 font-medium"
          >
            {t('common.backToHome', 'Back to home')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      <Helmet>
        <title>{t('jobs.editPageTitle', 'Edit Job - DoApp')}</title>
        <meta name="description" content={t('jobs.editMetaDescription', 'Edit your job posting on DoApp.')} />
      </Helmet>
      <div className="container mx-auto max-w-4xl py-8 px-4">
        <div className="mb-6">
          <Link
            to={`/jobs/${id}`}
            className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            {t('jobs.backToJob', 'Back to job')}
          </Link>
        </div>

        <h1 className="text-3xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-4xl">
          {t('jobs.editTitle', 'Edit job')}
        </h1>
        <p className="mt-2 text-lg leading-8 text-gray-600 dark:text-slate-400">
          {t('jobs.editSubtitle', 'Modify the details of your posting.')}
        </p>

        {(jobStatus === 'cancelled' || jobStatus === 'rejected') && !hasExpiredDates && (
          cancellationReason?.includes('Ningún trabajador se postuló') ? (
            <div className="mt-4 rounded-xl border border-blue-400 dark:border-blue-600 bg-blue-50 dark:bg-blue-900/20 p-4">
              <p className="text-blue-800 dark:text-blue-200 text-sm font-medium mb-2">
                {t('jobs.reschedulingNoApplicants', 'Rescheduling job with no applicants')}
              </p>
              <p className="text-blue-700 dark:text-blue-300 text-sm">
                {t('jobs.reschedulingNoApplicantsDesc', 'Update the dates and consider adjusting the budget or adding more details to attract workers. When you save, your job will be automatically republished.')}
              </p>
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-amber-500/50 bg-amber-50 dark:bg-amber-900/20 p-4">
              <p className="text-amber-700 dark:text-amber-300 text-sm">
                <strong>{t('common.note', 'Note')}:</strong> {t('jobs.cancelledOrRejectedNote', 'This job was {{status}}. When you save the changes, it will be automatically sent for review and approval before being published.', { status: jobStatus === 'cancelled' ? t('jobs.statusCancelled', 'cancelled') : t('jobs.statusRejected', 'rejected') })}
              </p>
            </div>
          )
        )}

        {!republica && acordado.hayAlguienElegido && (
          <div className="mt-4 rounded-xl border border-amber-500/50 bg-amber-50 p-4 dark:bg-amber-900/20" data-testid="cambios-necesitan-aceptacion">
            <p className="text-sm text-amber-800 dark:text-amber-200">
              Ya hay personas elegidas para este trabajo: los cambios que hagas (descripción, lugar, fotos y demás) no se aplican solos. Se les envían como pedido y, hasta que todas lo acepten, el trabajo queda como está.
            </p>
          </div>
        )}

        {hasExpiredDates && (
          <div className="mt-4 rounded-xl border-2 border-red-500/50 bg-red-50 dark:bg-red-900/20 p-4">
            <p className="text-red-700 dark:text-red-300 text-sm font-medium mb-2">
              {t('jobs.expiredDatesWarning', 'This job has expired dates')}
            </p>
            <p className="text-red-600 dark:text-red-400 text-sm">
              {t('jobs.expiredDatesDesc', 'The scheduled dates for this job have passed. You must first update the start and end dates to valid future dates. Once the dates are correct, you can edit the other fields.')}
            </p>
            {!fieldsDisabled && (
              <p className="text-green-600 dark:text-green-400 text-sm mt-2">
                {t('jobs.datesValidNow', 'The new dates are valid. You can now edit all fields and save the changes.')}
              </p>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} onKeyDown={sinEnviarConEnter} className="mt-10 space-y-8">
          <div className="space-y-6 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800/50 p-6 shadow-sm">
            <FormField
              label={t('jobs.titleLabel', 'Job title')}
              icon={FileText}
              required
              description={t('jobs.titleDescription', 'Be clear and specific.')}
            >
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                disabled={fieldsDisabled}
                placeholder={t('jobs.titlePlaceholder', 'E.g.: Kitchen pipe repair')}
                className="block w-full rounded-md border-0 py-1.5 px-3 text-gray-900 dark:text-white dark:bg-slate-700 shadow-sm ring-1 ring-inset ring-gray-300 dark:ring-slate-600 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-600 sm:text-sm sm:leading-6 disabled:opacity-50 disabled:cursor-not-allowed"
              />
            </FormField>

            <FormField
              label={t('jobs.summaryLabel', 'Brief summary')}
              icon={FileText}
              required
              description={t('jobs.summaryDescription', 'A short summary of the job (max 200 characters)')}
            >
              <input
                type="text"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                required
                disabled={fieldsDisabled}
                maxLength={200}
                placeholder={t('jobs.summaryPlaceholder', 'E.g.: I need to fix a water leak in the kitchen')}
                className="block w-full rounded-md border-0 py-1.5 px-3 text-gray-900 dark:text-white dark:bg-slate-700 shadow-sm ring-1 ring-inset ring-gray-300 dark:ring-slate-600 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-600 sm:text-sm sm:leading-6 disabled:opacity-50 disabled:cursor-not-allowed"
              />
            </FormField>

            <FormField
              label={t('jobs.descriptionLabel', 'Detailed description')}
              icon={FileText}
              required
              description={t('jobs.descriptionDescription', 'Include all important details of the required service.')}
            >
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={5}
                required
                disabled={fieldsDisabled}
                placeholder={t('jobs.descriptionPlaceholder', 'Describe the problem, what you expect to be done, if special materials are needed, etc.')}
                className="block w-full rounded-md border-0 py-1.5 px-3 text-gray-900 dark:text-white dark:bg-slate-700 shadow-sm ring-1 ring-inset ring-gray-300 dark:ring-slate-600 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-600 sm:text-sm sm:leading-6 disabled:opacity-50 disabled:cursor-not-allowed"
              />
            </FormField>

            <FormField
              label={t('jobs.categoryLabel', 'Category')}
              icon={Tag}
              required
              description={t('jobs.categoryDescription', 'Select the category that best describes your job')}
            >
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                required
                disabled={fieldsDisabled}
                className="block w-full rounded-md border-0 py-2 text-gray-900 dark:text-white dark:bg-slate-700 shadow-sm ring-1 ring-inset ring-gray-300 dark:ring-slate-600 focus:ring-2 focus:ring-inset focus:ring-sky-600 sm:text-sm sm:leading-6 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <option value="">{t('jobs.selectCategory', 'Select category...')}</option>
                {JOB_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.icon} {t(cat.labelKey, cat.label)}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField
              label={t('jobs.tagsLabel', 'Tags')}
              icon={Tag}
              description={t('jobs.tagsDescription', 'Add tags to help your job be found (max 10)')}
            >
              <div className="space-y-3">
                {selectedTags.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {selectedTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-sky-100 dark:bg-sky-900/30 text-sky-800 dark:text-sky-300 text-sm"
                      >
                        {tag}
                        <button
                          type="button"
                          onClick={() => handleRemoveTag(tag)}
                          className="hover:text-sky-600 dark:hover:text-sky-400"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {JOB_TAGS.slice(0, 20).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleAddTag(tag)}
                      disabled={fieldsDisabled || selectedTags.includes(tag) || selectedTags.length >= 10}
                      className="px-3 py-1 rounded-full border border-gray-300 dark:border-slate-600 text-sm hover:bg-sky-50 dark:hover:bg-sky-900/20 disabled:opacity-50 disabled:cursor-not-allowed text-gray-700 dark:text-slate-300"
                    >
                      {tag}
                    </button>
                  ))}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customTag}
                    onChange={(e) => setCustomTag(e.target.value)}
                    onKeyPress={(e) => e.key === "Enter" && (e.preventDefault(), handleAddCustomTag())}
                    placeholder={t('jobs.customTagPlaceholder', 'Or add a custom tag')}
                    disabled={fieldsDisabled || selectedTags.length >= 10}
                    className="block flex-1 rounded-md border-0 py-1.5 px-3 text-gray-900 dark:text-white dark:bg-slate-700 shadow-sm ring-1 ring-inset ring-gray-300 dark:ring-slate-600 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-600 sm:text-sm sm:leading-6 disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomTag}
                    disabled={fieldsDisabled || !customTag.trim() || selectedTags.length >= 10}
                    className="px-4 py-2 bg-sky-500 text-white rounded-md hover:bg-sky-600 disabled:opacity-50 disabled:cursor-not-allowed text-sm"
                  >
                    {t('common.add', 'Add')}
                  </button>
                </div>
              </div>
            </FormField>

            <div className="grid grid-cols-1 gap-x-6 gap-y-8 sm:grid-cols-6">
              <div className="sm:col-span-3">
                {/* H-01 (informe del 12/12): a cotizar no tiene presupuesto; pedirlo obligaba a inventar un monto para poder guardar. */}
                {aCotizar ? (
                  <FormField label={t('jobs.budgetLabel', 'Budget (ARS)')} icon={DollarSign}>
                    <p className="text-sm text-slate-700 dark:text-slate-200" data-testid="presupuesto-a-cotizar">
                      {precioParaMostrar({ pricingMode: 'quote' })}. El importe lo define la cotización que aceptes.
                    </p>
                  </FormField>
                ) : (
                <FormField label={t('jobs.budgetLabel', 'Budget (ARS)')} icon={DollarSign} required>
                  <MontoEnPesos
                    value={price}
                    onChange={setPrice}
                    required
                    disabled={fieldsDisabled || precioSeCambiaAparte || !!frenoDelPrecio}
                    placeholder="15.000"
                    className="block w-full rounded-md border-0 py-1.5 px-3 text-gray-900 dark:text-white dark:bg-slate-700 shadow-sm ring-1 ring-inset ring-gray-300 dark:ring-slate-600 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-600 sm:text-sm sm:leading-6 disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </FormField>
                )}
                {!aCotizar && frenoDelPrecio && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300" data-testid="precio-bloqueado">{frenoDelPrecio.mensaje}</p>}
                {!aCotizar && precioSeCambiaAparte && (
                  <p className="mt-2 text-xs text-amber-700 dark:text-amber-300" data-testid="precio-se-cambia-aparte">
                    La publicación está pagada: el precio se cambia con «Cambiar presupuesto», en{' '}
                    <Link to={`/jobs/${id}`} className="font-semibold underline">la página del trabajo</Link>.
                  </p>
                )}
                {/* Counter-offers: defined next to the price */}
                {!aCotizar && <label className="flex items-start gap-2 mt-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowCounterOffers}
                    onChange={(e) => setAllowCounterOffers(e.target.checked)}
                    disabled={fieldsDisabled}
                    className="w-4 h-4 mt-0.5 rounded border-gray-300 dark:border-slate-600 text-sky-600 focus:ring-sky-500 dark:bg-slate-700"
                  />
                  <span>
                    <span className="block text-sm font-medium text-gray-800 dark:text-slate-200">{t('jobs.allowCounterOffers', 'Acepta contraofertas')}</span>
                    <span className="block text-xs text-gray-500 dark:text-slate-400">
                      {t('jobs.allowCounterOffersHint', 'Los trabajadores pueden ofrecerte otro precio, solo con el monto o con una cotización detallada. Si lo desactivás, solo pueden postularse al precio que fijaste.')}
                    </span>
                  </span>
                </label>}
              </div>
              <div className="sm:col-span-2">
                <FormField label={t('jobs.cityLabel', 'City')} icon={MapPin} required>
                  <LocationAutocomplete
                    value={location}
                    onChange={(val, coords) => {
                      setLocation(val);
                      if (coords) {
                        setLatitude(coords.lat);
                        setLongitude(coords.lng);
                      } else {
                        // Free-typed edit no longer matches the picked place → drop stale coords
                        setLatitude(null);
                        setLongitude(null);
                      }
                    }}
                    onPlaceSelect={completarDesdeLugar}
                    placeholder={t('jobs.locationPlaceholder')}
                    required
                    disabled={fieldsDisabled}
                    name="location"
                  />
                </FormField>
              </div>
              <fieldset disabled={fieldsDisabled} className="sm:col-span-6 min-w-0 space-y-6 border-0 p-0 m-0 disabled:opacity-60">
                <CalleYNumero
                  street={addressStreet}
                  number={addressNumber}
                  onStreetChange={setAddressStreet}
                  onNumberChange={setAddressNumber}
                  provincia={contextoDeCalles.provincia}
                  ciudad={contextoDeCalles.ciudad}
                  onAddressResolved={completarDesdeCalle}
                  labels={{
                    street: t('jobs.streetLabel', 'Calle'),
                    number: t('jobs.numberLabel', 'Número de puerta'),
                    streetPlaceholder: t('jobs.streetPlaceholder', 'Ej: Av. Corrientes'),
                    numberPlaceholder: t('jobs.numberPlaceholder', 'Ej: 1234'),
                  }}
                />
                <NeighborhoodAutocomplete
                  locationValue={location}
                  neighborhood={neighborhood}
                  postalCode={postalCode}
                  onNeighborhoodChange={setNeighborhood}
                  onPostalCodeChange={(v: string) => { guardiaDelCodigoPostal.marcarEscrito(); coherencia.alCambiarCodigoPostal(v); }}
              onNeighborhoodCommit={coherencia.completarDesdeBarrio}
              onPostalCodeCommit={coherencia.completarDesdeCodigoPostal}
              aviso={coherencia.aviso}
              ubicando={coherencia.ubicando}
                  disabled={fieldsDisabled}
                />
                <FormField
                  label={t('jobs.addressDetailsLabel', 'Address details (optional)')}
                  icon={MapPin}
                  description={t('jobs.addressDetailsDescription', 'Floor, apartment, cross streets or other references to find the place')}
                >
                  <input
                    type="text"
                    value={addressDetails}
                    onChange={(e) => setAddressDetails(e.target.value)}
                    placeholder={t('jobs.addressDetailsPlaceholder')}
                    className="block w-full rounded-md border-0 py-1.5 px-3 text-gray-900 dark:text-white dark:bg-slate-700 shadow-sm ring-1 ring-inset ring-gray-300 dark:ring-slate-600 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-600 sm:text-sm sm:leading-6"
                  />
                </FormField>
              </fieldset>
            </div>

            <DireccionDeDestino destino={destino} onChange={setDestino} disabled={fieldsDisabled} />

            <div className={`grid grid-cols-1 gap-x-6 gap-y-8 sm:grid-cols-6 ${hasExpiredDates ? 'p-4 rounded-xl border-2 border-amber-500 bg-amber-50 dark:bg-amber-900/20' : ''}`}>
              {hasExpiredDates && (
                <div className="sm:col-span-6 mb-2">
                  <p className="text-amber-700 dark:text-amber-300 text-sm font-medium">
                    {t('jobs.jobExpiredSelectDates', 'This job expired. Select new dates to save it:')}
                  </p>
                  <ul className="text-amber-600 dark:text-amber-400 text-xs mt-1 list-disc list-inside">
                    <li>{t('jobs.endDateMustBeFuture', 'The end date must be in the future')}</li>
                    <li>{t('jobs.endDateMustBeAfterStart', 'The end date must be after the start date')}</li>
                  </ul>
                  {datesAreValid() && (
                    <p className="text-green-600 dark:text-green-400 text-sm mt-2 font-medium">
                      {t('jobs.newDatesValid', 'The new dates are valid')}
                    </p>
                  )}
                </div>
              )}
              <div className="sm:col-span-6">
                <FormField
                  label={t('jobs.datesLabel', 'Fechas del trabajo')}
                  icon={Calendar}
                  required
                  description={endDateFlexible ? 'Tocá el día de inicio; la hora se elige debajo del calendario. La fecha de fin la cargás después, cuando la arregles con el trabajador (horario de Argentina).' : t('jobs.datesDescription', 'Tocá el primer día y después el último; las horas se eligen debajo del calendario.')}
                >
                  {fechasAcordadas && (
                    <p className="mb-2 text-sm text-amber-700 dark:text-amber-300" data-testid="fechas-bloqueadas">Las fechas ya están acordadas en el contrato. Para cambiarlas, pedí el cambio desde el contrato: la otra parte lo tiene que aceptar.</p>
                  )}
                  <fieldset disabled={fechasAcordadas} className="m-0 min-w-0 border-0 p-0 disabled:opacity-60">
                  <RangoDeFechas
                    inicio={startDate ? new Date(startDate) : null}
                    fin={endDate ? new Date(endDate) : null}
                    onChange={(i, f) => { setStartDate(i ? i.toISOString() : ""); setEndDate(f ? f.toISOString() : ""); }}
                    nameInicio="startDate"
                    nameFin="endDate"
                    finOpcional={endDateFlexible}
                    required
                    minDate={new Date()}
                    placeholder={t('jobs.datesPlaceholder', 'Elegí cuándo empieza y cuándo termina')}
                  />
                  <label className="flex items-center gap-2 mt-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={endDateFlexible}
                      onChange={(e) => { setEndDateFlexible(e.target.checked); if (e.target.checked) setEndDate(""); }}
                      className="w-4 h-4 rounded border-gray-300 dark:border-slate-600 text-sky-600 focus:ring-sky-500 dark:bg-slate-700"
                    />
                    <span className="text-sm text-gray-600 dark:text-slate-400">
                      {t('jobs.dontKnowYet', "Todavía no sé cuándo termina")}
                    </span>
                  </label>
                  {endDateFlexible && (
                    <div className="mt-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 animate-fadeIn">
                      <p className="text-sm text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="inline h-4 w-4 mr-1" />
                        {t('jobs.flexibleEndDateWarning', 'You must define the end date before 24 hours prior to the job start, otherwise the job will be suspended.')}
                      </p>
                      {/* QA-006-02: el plazo exacto, en hora de Argentina, y si ya venció se dice acá y no recién al enviar. */}
                      {startDate && (
                        <p data-testid="plazo-del-fin" className="mt-1 text-sm font-medium text-amber-800 dark:text-amber-200">
                          {motivoDelFinFlexibleFueraDePlazo({ startDate: new Date(startDate), endDate: null, endDateFlexible: true }) ?? textoDelPlazoDelFin(new Date(startDate))}
                        </p>
                      )}
                    </div>
                  )}
                  </fieldset>
                </FormField>
              </div>
            </div>

            {/* Overlap Warning */}
            <Transicion mostrar={!!overlapWarning}>
            {overlapWarning && (
              <div className="p-4 rounded-xl bg-red-50 dark:bg-red-900/20 border-2 border-red-300 dark:border-red-700">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="h-6 w-6 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-red-800 dark:text-red-200">
                      {t('jobs.scheduleConflict', 'Schedule conflict with "{{jobTitle}}"', { jobTitle: overlapWarning.jobTitle })}
                    </p>
                    <p className="text-sm text-red-700 dark:text-red-300 mt-1">
                      {overlapWarning.message}
                    </p>
                  </div>
                </div>
              </div>
            )}
            </Transicion>

            {/* Existing Images */}
            {existingImages.length > 0 && (
              <FormField label={t('jobs.existingImages', 'Existing images')} icon={ImageIcon}>
                <div className="flex flex-wrap gap-3">
                  {existingImages.map((img, index) => (
                    <div key={index} className="w-32">
                    <div className="relative group w-24">
                      {fotosRotas.has(img) ? (
                        <div className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-500 p-1 text-center text-[11px] text-slate-400">
                          <ImageIcon className="h-5 w-5" aria-hidden="true" />
                          Foto no disponible
                        </div>
                      ) : (
                        <img
                          src={getImageUrl(img)}
                          alt={`Imagen ${index + 1}`}
                          className="h-24 w-24 object-cover rounded-lg border border-slate-600"
                          onError={() => setFotosRotas((prev) => new Set(prev).add(img))}
                        />
                      )}
                      <button
                        type="button"
                        aria-label={`Quitar la imagen ${index + 1}`}
                        onClick={() => handleRemoveExistingImage(img)}
                        className={`absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 ${fotosRotas.has(img) ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'} transition-opacity`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={piesDeLasQueEstaban[img] ?? ''}
                      maxLength={140}
                      onChange={(e) => setPiesDeLasQueEstaban((p) => ({ ...p, [img]: e.target.value }))}
                      placeholder="Pie de foto"
                      aria-label={`Pie de la foto ${index + 1}`}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-600 dark:bg-slate-700 dark:text-white"
                    />
                    </div>
                  ))}
                </div>
              </FormField>
            )}

            <FormField
              label={t('jobs.addNewPhotos', 'Add new photos (optional)')}
              icon={ImageIcon}
            >
              <FileUploadWithPreview
                label=""
                description={t('common.imageUploadHint', 'PNG, JPG, GIF up to 10MB')}
                name="images"
                maxSizeMB={10}
                maxFiles={5 - existingImages.length}
                accept="image/*"
                onChange={setSelectedFiles}
                onPies={setPies}
              />
            </FormField>
          </div>

          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

          {/* Help Section - Report problems or request modifications */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/30 p-4">
            <div className="flex items-start gap-3">
              <HelpCircle className="h-5 w-5 text-sky-500 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <h3 className="font-medium text-gray-900 dark:text-white text-sm">
                  {t('jobs.needHelp', 'Need help with this job?')}
                </h3>
                <p className="text-sm text-gray-600 dark:text-slate-400 mt-1">
                  {t('jobs.needHelpDesc', 'If you have problems with the contract, need to make modifications you cannot do yourself, or have any issues with the worker, you can open a support ticket.')}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link
                    to={`/tickets/new?jobId=${id}&type=support`}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-sky-700 dark:text-sky-300 bg-sky-100 dark:bg-sky-900/30 hover:bg-sky-200 dark:hover:bg-sky-900/50 rounded-lg transition-colors"
                  >
                    <MessageSquare className="h-4 w-4" />
                    {t('jobs.reportProblem', 'Report problem')}
                  </Link>
                  <Link
                    to="/help"
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-gray-700 dark:text-slate-300 bg-gray-100 dark:bg-slate-700 hover:bg-gray-200 dark:hover:bg-slate-600 rounded-lg transition-colors"
                  >
                    <HelpCircle className="h-4 w-4" />
                    {t('jobs.helpCenter', 'Help center')}
                  </Link>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-x-6">
            <Link
              to={`/jobs/${id}`}
              className="text-sm font-semibold leading-6 text-gray-900 dark:text-slate-300 hover:text-gray-700 dark:hover:text-white"
            >
              {t('common.cancel', 'Cancel')}
            </Link>
            <button
              type="submit"
              disabled={isSubmitting || fieldsDisabled || !!overlapWarning}
              className="rounded-xl bg-gradient-to-r from-sky-500 to-sky-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-sky-500/30 hover:from-sky-600 hover:to-sky-700 hover:shadow-sky-500/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200"
            >
              {isSubmitting ? t('common.saving', 'Saving...') : overlapWarning ? t('jobs.resolveConflict', 'Resolve the schedule conflict') : fieldsDisabled ? t('jobs.updateDatesFirst', 'Update dates first') : t('common.saveChanges', 'Save changes')}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}
