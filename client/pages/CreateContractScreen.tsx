import { crearGuardiaDelCodigoPostal } from "../../shared/geo/guardiaDelCodigoPostal";
import { useState, useEffect, useRef, lazy, Suspense, useId, isValidElement, cloneElement, type ReactElement } from "react";
import { LUGARES_A_COTIZAR, MENSAJE_A_COTIZAR_UN_TRABAJADOR } from '../../shared/jobs/modalidadDePrecio';
import { codigoPostalDeLaProvincia, direccionDeOtraZona } from "../../shared/geo/provinciaDelCodigoPostal";
import { motivoDelFinFlexibleFueraDePlazo, textoDelPlazoDelFin } from "../../shared/jobs/fechaDeFinFlexible";
import { borrarBorrador, guardarBorrador, haceCuanto, leerBorrador } from "../utils/borradorDeTrabajo";
import { senalarCampo, sinEnviarConEnter } from "../utils/senalarCampo";
import ComoFuncionaElPago from "@/components/pagos/ComoFuncionaElPago";
const LocationPinMap = lazy(() => import('../components/LocationPinMap'));
import { Helmet } from "react-helmet-async";
import { useTranslation, Trans } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import {
  Calendar,
  Clock,
  DollarSign,
  FileText,
  ImageIcon,
  MapPin,
  Tag,
  X,
  AlertTriangle,
  Info,
  Users,
  CheckCircle,
  ListTodo,
  Home,
  Hash,
  CreditCard,
  Settings,
  ArrowRight,
  ChevronDown,
} from "lucide-react";
import { JOB_CATEGORIES, JOB_TAGS, canJobsOverlap, getCategoryById } from "../../shared/constants/categories";
// La comisión mínima se muestra desde la constante, no escrita a mano.
import { POLITICAS } from "../../shared/constants/policies";
import RangoDeFechas from "@/components/ui/RangoDeFechas";
import TareasDelTrabajo from "@/components/jobs/TareasDelTrabajo";
import EstimadoDelPago from "@/components/jobs/EstimadoDelPago";
import { leerTareasDeCreacion, type TareaDeCreacion } from "../../shared/jobs/tareasDeCreacion";
import { textoDelFormularioSiEmpiezaConMenos } from "../../shared/jobs/plazasSinCubrir";
import LocationAutocomplete from "@/components/ui/LocationAutocomplete";
import CalleYNumero from "@/components/ui/CalleYNumero";
import MontoEnPesos from "@/components/ui/MontoEnPesos";
import { detallesDeUbicacion, sanearCalle, sanearNumeroDePuerta, validarCalleYNumero, type LugarSugerido } from "../../shared/geo/lugares";
import FileUploadWithPreview from "@/components/ui/FileUploadWithPreview";
import NeighborhoodAutocomplete from "@/components/ui/NeighborhoodAutocomplete";
import { useCoherenciaDeDireccion } from "@/hooks/useCoherenciaDeDireccion";
import Ocasiones from "../components/momentos/Ocasiones";
import OfertaDelRubro from "../components/momentos/OfertaDelRubro";
import { avisarMomentoParaNotificaciones } from "../utils/momentoDeAvisos";
import { OCASIONES, type TrabajoDeOcasion } from "../../shared/momentos/momentos";
import InfoIcono from '../components/ui/InfoIcono';
import DireccionDeDestino from '../components/jobs/DireccionDeDestino';
import type { Destino } from '../../shared/jobs/destinoYPies';
import { diaArgentino } from '../../shared/fechas/zonaArgentina';

interface FormFieldProps {
  label: string;
  icon: React.ElementType;
  description?: string;
  children: React.ReactNode;
}

function FormField({
  label,
  icon: Icon,
  description,
  children,
}: FormFieldProps) {
  // La etiqueta se asocia al control (htmlFor + id) y la descripción queda como ayuda (aria-describedby):
  // antes el lector anunciaba el ejemplo del placeholder como nombre del campo (informe UX 2026-12-05, hallazgo 8).
  const base = useId();
  const hijo = isValidElement(children) ? (children as ReactElement<Record<string, unknown>>) : null;
  const esControl = !!hijo && typeof hijo.type === 'string' && ['input', 'select', 'textarea'].includes(hijo.type);
  const idDelControl = esControl ? ((hijo!.props.id as string | undefined) ?? `${base}-control`) : undefined;
  const idDeAyuda = description ? `${base}-ayuda` : undefined;
  const contenido = esControl
    ? cloneElement(hijo!, {
        id: idDelControl,
        'aria-describedby': [hijo!.props['aria-describedby'], idDeAyuda].filter(Boolean).join(' ') || undefined,
      })
    : children;
  return (
    <div>
      <label htmlFor={idDelControl} className="block text-sm font-medium leading-6 text-gray-900 dark:text-slate-200 mb-2">
        <span className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          {label}
        </span>
      </label>
      {contenido}
      {description && (
        <p id={idDeAyuda} className="mt-2 text-xs text-gray-500 dark:text-slate-400">{description}</p>
      )}
    </div>
  );
}

export default function CreateContractScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, refreshUser, token } = useAuth();
  // Borrador guardado en este navegador (ver utils/borradorDeTrabajo.ts): se lee una vez y siembra los valores iniciales.
  const [borrador] = useState(() => (user?.id ? leerBorrador(String(user.id)) : null));
  const fechaDelBorrador = (iso: string | null | undefined) => {
    const d = iso ? new Date(iso) : null;
    return d && Number.isFinite(d.getTime()) && d.getTime() > Date.now() ? d : null; // una fecha que ya pasó no se retoma
  };
  const formRef = useRef<HTMLFormElement>(null);
  const [cambiosDelFormulario, setCambiosDelFormulario] = useState(0);
  const [guardadoEl, setGuardadoEl] = useState<string | null>(null);
  const sinGuardar = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [avisoDeBorrador, setAvisoDeBorrador] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState(borrador?.category ?? "");
  const [selectedTags, setSelectedTags] = useState<string[]>(borrador?.tags ?? []);
  const [customTag, setCustomTag] = useState("");
  const [location, setLocation] = useState(borrador?.location ?? "");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [pies, setPies] = useState<string[]>([]);
  const [destino, setDestino] = useState<Destino | null>(borrador?.destino ?? null);
  const [maxWorkers, setMaxWorkers] = useState(borrador?.maxWorkers ?? 1);
  // Con varios trabajadores: ¿puede empezar igual con menos de los pedidos (1 de 2)? Por defecto sí.
  const [partialStartAllowed, setPartialStartAllowed] = useState(true);
  const [requirements, setRequirements] = useState(borrador?.requirements?.length ? borrador.requirements : ['', '', '']);
  // Tareas (pasos para terminar, cada una con su día) con «entrega por tareas». Distintas de los requisitos de finalización.
  const [tareas, setTareas] = useState<TareaDeCreacion[]>(
    borrador?.tareas?.length ? (borrador.tareas as TareaDeCreacion[]) : [{ title: '', dueDate: null }, { title: '', dueDate: null }],
  );
  const [vacancyTaskAssignments, setVacancyTaskAssignments] = useState<Array<{ slot: number; taskName: string }>>(borrador?.vacancyTaskAssignments ?? []);
  const [endDateFlexible, setEndDateFlexible] = useState(borrador?.endDateFlexible ?? false);
  const [allowCounterOffers, setAllowCounterOffers] = useState(borrador?.allowCounterOffers ?? true);
  const [singleDelivery, setSingleDelivery] = useState(borrador?.singleDelivery ?? true);
  const [neighborhood, setNeighborhood] = useState(borrador?.neighborhood ?? "");
  const [postalCode, setPostalCode] = useState(borrador?.postalCode ?? "");
  const [addressStreet, setAddressStreet] = useState(borrador?.addressStreet ?? "");
  const [addressNumber, setAddressNumber] = useState(borrador?.addressNumber ?? "");
  const [addressDetails, setAddressDetails] = useState(borrador?.addressDetails ?? "");
  // Provincia y localidad de la «Ubicación» elegida: acotan las calles que se ofrecen.
  const [contextoGeo, setContextoGeo] = useState<{ provincia?: string; ciudad?: string } | null>(null);
  const [budget, setBudget] = useState(borrador?.budget ?? "");
  const [latitude, setLatitude] = useState<number | null>(borrador?.latitude ?? null);
  const [longitude, setLongitude] = useState<number | null>(borrador?.longitude ?? null);
  const [isQuotable, setIsQuotable] = useState(borrador?.isQuotable ?? false); // "A cotizar" option
  // D-QA-04: a cotizar es para un solo trabajador (shared/jobs/modalidadDePrecio.ts).
  useEffect(() => {
    if (isQuotable && maxWorkers > LUGARES_A_COTIZAR) setMaxWorkers(LUGARES_A_COTIZAR);
  }, [isQuotable, maxWorkers]);

  /**
   * Pago al terminar. Dos estados: si la opcion existe y si el cliente la
   * eligio. Lo primero lo decide el servidor -el modulo arranca apagado- y se
   * consulta en tiempo de ejecucion, no en el build: encenderlo desde el panel
   * tiene que verse sin esperar un deploy.
   */
  const [pagoAlTerminarDisponible, setPagoAlTerminarDisponible] = useState(false);
  const [sinProteccion, setSinProteccion] = useState(borrador?.sinProteccion ?? false);

  useEffect(() => {
    let vivo = true;
    fetch('/api/payment-orders/estado-del-modulo')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (vivo && j?.data) setPagoAlTerminarDisponible(Boolean(j.data.activo));
      })
      .catch(() => {
        /* sin respuesta, la opcion no aparece: el modo seguro es el normal */
      });
    return () => {
      vivo = false;
    };
  }, []);


  // Banking prompt modal state
  const [showBankingModal, setShowBankingModal] = useState(false);
  const [pendingFormData, setPendingFormData] = useState<FormData | null>(null);

  // Date overlap validation state
  const [startDate, setStartDate] = useState<Date | null>(() => fechaDelBorrador(borrador?.startDate));
  const [endDate, setEndDate] = useState<Date | null>(() => fechaDelBorrador(borrador?.endDate));
  const [overlapWarning, setOverlapWarning] = useState<{ message: string; jobTitle: string; conflictStartDate?: Date; conflictEndDate?: Date } | null>(null);
  const [userJobs, setUserJobs] = useState<any[]>([]);

  // Autoguardado del borrador en este navegador, unos instantes después del último cambio.
  const [textoDelFormulario] = useState(() => ({ title: borrador?.title ?? "", summary: borrador?.summary ?? "", description: borrador?.description ?? "" }));
  useEffect(() => {
    if (!user?.id || sinGuardar.current) return;
    const timer = window.setTimeout(() => {
      if (sinGuardar.current || !user?.id) return;
      const f = formRef.current ? new FormData(formRef.current) : null;
      const texto = (n: string, porDefecto: string) => (f ? String(f.get(n) ?? "") : porDefecto);
      const guardado = guardarBorrador(String(user.id), {
        title: texto("title", textoDelFormulario.title),
        summary: texto("summary", textoDelFormulario.summary),
        description: texto("description", textoDelFormulario.description),
        category: selectedCategory,
        tags: selectedTags,
        location,
        neighborhood,
        postalCode,
        addressStreet,
        addressNumber,
        addressDetails,
        budget,
        isQuotable,
        allowCounterOffers,
        singleDelivery,
        maxWorkers,
        requirements,
        tareas: tareas as Array<{ title: string; dueDate: unknown }>,
        vacancyTaskAssignments,
        endDateFlexible,
        startDate: startDate ? startDate.toISOString() : null,
        endDate: endDate ? endDate.toISOString() : null,
        latitude,
        longitude,
        sinProteccion,
        destino,
      });
      setGuardadoEl(guardado ? new Date().toISOString() : null);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [
    user?.id, cambiosDelFormulario, selectedCategory, selectedTags, location, neighborhood, postalCode, addressStreet, addressNumber, addressDetails, budget,
    isQuotable, allowCounterOffers, singleDelivery, maxWorkers, requirements, tareas, vacancyTaskAssignments, endDateFlexible, startDate, endDate,
    latitude, longitude, sinProteccion, textoDelFormulario, destino,
  ]);

  // Check if user has banking info configured
  const hasBankingInfo = !!(
    user?.bankingInfo?.cbu ||
    user?.bankingInfo?.alias
  );

  // Check if user opted out of banking prompts
  const dontAskBankingInfo = user?.dontAskBankingInfo || false;

  // Fetch user's jobs for overlap validation
  useEffect(() => {
    const fetchUserJobs = async () => {
      if (!token || !user) return;
      try {
        const response = await fetch(`/api/jobs/my-jobs`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await response.json();
        if (data.success) {
          const activeJobs = (data.jobs || []).filter((job: any) =>
            ['open', 'in_progress', 'pending_payment', 'pending_approval'].includes(job.status)
          );
          setUserJobs(activeJobs);
        }
      } catch (err) {
        console.error('Error fetching user jobs:', err);
      }
    };
    fetchUserJobs();
  }, [token, user]);

  // Check for date overlaps when dates or category change
  useEffect(() => {
    if (!startDate || !selectedCategory || userJobs.length === 0) {
      setOverlapWarning(null);
      return;
    }

    const newStart = startDate;
    const newEnd = endDateFlexible ? null : endDate;

    for (const existingJob of userJobs) {
      const existingStart = new Date(existingJob.startDate);
      const existingEnd = existingJob.endDateFlexible ? null : (existingJob.endDate ? new Date(existingJob.endDate) : null);

      let datesOverlap = false;

      if (endDateFlexible || existingJob.endDateFlexible) {
        datesOverlap = diaArgentino(newStart) === diaArgentino(existingStart);
      } else if (newEnd && existingEnd) {
        datesOverlap = newStart <= existingEnd && newEnd >= existingStart;
      }

      if (datesOverlap) {
        if (!canJobsOverlap(selectedCategory, existingJob.category)) {
          const existingCategoryInfo = getCategoryById(existingJob.category);
          const newCategoryInfo = getCategoryById(selectedCategory);

          setOverlapWarning({
            message: t('jobs.overlapMessage', '{{newCat}} jobs cannot overlap with {{existingCat}} jobs. Overlap is only allowed between in-person and remote (technology) jobs.', {
              newCat: newCategoryInfo?.label || selectedCategory,
              existingCat: existingCategoryInfo?.label || existingJob.category,
            }),
            jobTitle: existingJob.title,
            conflictStartDate: new Date(existingJob.startDate),
            conflictEndDate: existingJob.endDate ? new Date(existingJob.endDate) : undefined
          });
          return;
        }
      }
    }

    setOverlapWarning(null);
  }, [startDate, endDate, endDateFlexible, selectedCategory, userJobs]);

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
    // Lo que no vino en la sugerencia se pide por su ubicación (una consulta por elección).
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

  /** La persona colocó el pin a mano: se completan el barrio, el código postal y la localidad del punto elegido. */
  const alMoverElPin = async (lat: number, lon: number) => {
    const mio = ++turnoDeLaDireccion.current;
    const marcaDelCodigo = guardiaDelCodigoPostal.marca();
    const d = await detallesDeUbicacion(lat, lon);
    if (!d || mio !== turnoDeLaDireccion.current) return;
    if (d.barrio) setNeighborhood(d.barrio);
    if (d.codigoPostal && guardiaDelCodigoPostal.puedeCompletar(marcaDelCodigo)) setPostalCode(d.codigoPostal);
    if (d.ciudad || d.provincia) {
      setContextoGeo({ provincia: d.provincia || undefined, ciudad: d.ciudad || undefined });
      const nueva = [d.ciudad, d.provincia].filter((x, i, a) => x && a.indexOf(x) === i).join(", ");
      if (nueva && !(d.ciudad && location.toLowerCase().includes(d.ciudad.toLowerCase()))) setLocation(nueva);
    }
  };

  const handleAddTag = (tag: string) => {
    if (tag && !selectedTags.includes(tag) && selectedTags.length < 10) {
      setSelectedTags([...selectedTags, tag]);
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

  // Build FormData from form
  const buildFormData = (formDataFromForm: FormData): FormData => {
    const submitData = new FormData();

    submitData.append("title", formDataFromForm.get("title") as string);
    submitData.append("summary", formDataFromForm.get("summary") as string);
    submitData.append("description", formDataFromForm.get("description") as string);
    // El backend necesita saber el modo, no deducirlo de un precio vacío: de eso
    // depende si se cobra al publicar o al aceptar la cotización.
    submitData.append("pricingMode", isQuotable ? "quote" : "fixed");
    // Solo si la opcion estaba disponible: mandar el modo sin que el modulo
    // este encendido no rompe nada -el servidor lo ignora- pero tampoco tiene
    // sentido, y ensucia el log de advertencias del servidor.
    if (pagoAlTerminarDisponible && sinProteccion) {
      submitData.append('paymentMode', 'on_completion');
    }
    submitData.append("price", isQuotable ? "0" : ((formDataFromForm.get("budget") as string) || "0"));
    submitData.append("category", selectedCategory);
    submitData.append("tags", JSON.stringify(selectedTags));
    submitData.append("allowCounterOffers", String(isQuotable ? true : allowCounterOffers));
    submitData.append("location", formDataFromForm.get("location") as string);
    if (neighborhood) submitData.append("neighborhood", neighborhood);
    if (postalCode) submitData.append("postalCode", postalCode);
    // Calle sin el número adentro y número solo con dígitos (el servidor lo vuelve a revisar).
    const direccionLimpia = sanearCalle(addressStreet);
    submitData.append("addressStreet", direccionLimpia.numero && !addressNumber ? direccionLimpia.calle : addressStreet.trim());
    submitData.append("addressNumber", sanearNumeroDePuerta(addressNumber) || (direccionLimpia.numero && !addressNumber ? direccionLimpia.numero : ""));
    submitData.append("addressDetails", addressDetails);
    if (latitude !== null && longitude !== null) {
      submitData.append("latitude", latitude.toString());
      submitData.append("longitude", longitude.toString());
    }
    submitData.append("startDate", formDataFromForm.get("startDate") as string);
    submitData.append("endDateFlexible", endDateFlexible.toString());
    if (!endDateFlexible) {
      submitData.append("endDate", formDataFromForm.get("endDate") as string);
    }
    submitData.append("remoteOk", formDataFromForm.get("remoteOk") === "on" ? "true" : "false");
    submitData.append("maxWorkers", maxWorkers.toString());
    submitData.append("partialStartAllowed", String(maxWorkers > 1 ? partialStartAllowed : true));
    submitData.append("singleDelivery", singleDelivery.toString());
    const filledReqs = requirements.filter(r => r.trim());
    submitData.append("completionRequirements", JSON.stringify(filledReqs));
    if (!singleDelivery) {
      const leidas = leerTareasDeCreacion(tareas, { inicio: startDate, fin: endDateFlexible ? null : endDate });
      if (leidas.ok) submitData.append("tasks", JSON.stringify(leidas.tareas));
    }
    submitData.append("vacancyTaskAssignments", JSON.stringify(
      vacancyTaskAssignments.filter(v => v.taskName.trim())
    ));

    selectedFiles.forEach((file) => {
      submitData.append("images", file);
    });
    submitData.append("imageCaptions", JSON.stringify(pies));
    if (destino) submitData.append("destination", JSON.stringify(destino));

    return submitData;
  };

  // Actually submit the job
  const submitJob = async (formData: FormData) => {
    try {
      const response = await fetch("/api/jobs", {
        method: "POST",
        credentials: 'include',
        body: formData,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Error al crear el trabajo");
      }

      await refreshUser();

      // Publicado: el borrador ya no hace falta (y no se vuelve a guardar al salir de la pantalla).
      sinGuardar.current = true;
      if (user?.id) borrarBorrador(String(user.id));

      if (data.requiresPayment) {
        // Ya quedó guardado como borrador. Antes del pago se deja en el historial su pantalla de edición: «atrás» vuelve a lo cargado y no a un formulario vacío
        // (y no se publica dos veces).
        navigate(`/jobs/${data.job.id}/edit`, { replace: true });
        navigate(`/jobs/${data.job.id}/payment`);
      } else if (data.requiresEmail || data.requiresKyc) {
        // Guardado como borrador, falta un paso de la cuenta: se lo lleva adonde lo puede ver.
        setAvisoDeBorrador(data.message);
      } else {
        avisarMomentoParaNotificaciones();
        navigate("/");
      }
    } catch (err: any) {
      setError(
        err.message || t('contracts.errorPublishing', 'Could not publish the job. Please try again.')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle "Don't ask again" for banking prompt
  const handleDontAskAgain = async () => {
    try {
      await fetch("/api/auth/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: 'include',
        body: JSON.stringify({ dontAskBankingInfo: true }),
      });
      await refreshUser();
    } catch (err) {
      console.error("Error saving preference:", err);
    }
    setShowBankingModal(false);
    if (pendingFormData) {
      submitJob(pendingFormData);
    }
  };

  // Continue without adding banking info
  const handleContinueWithoutBanking = () => {
    setShowBankingModal(false);
    if (pendingFormData) {
      submitJob(pendingFormData);
    }
  };

  // Go to settings to add banking info
  const handleGoToSettings = () => {
    setShowBankingModal(false);
    navigate("/settings?tab=banking");
  };

  /** Elegir un trabajo de una ocasión pone el rubro y el título. Un título escrito por la persona no se pisa. */
  const completarDesdeOcasion = (t: TrabajoDeOcasion) => {
    setSelectedCategory(t.categoria);
    const campo = formRef.current?.querySelector<HTMLInputElement>('[name="title"]');
    const sugeridos = OCASIONES.flatMap((o) => o.trabajos.map((x) => x.titulo));
    if (campo && (!campo.value.trim() || sugeridos.includes(campo.value))) {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(campo, t.titulo);
      campo.dispatchEvent(new Event('input', { bubbles: true }));
    }
    setCambiosDelFormulario((n) => n + 1);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Solo el botón de publicar crea la publicación.
    const quienEnvia = (event.nativeEvent as unknown as { submitter?: HTMLElement | null }).submitter;
    if (quienEnvia && !quienEnvia.hasAttribute("data-publicar")) return;
    setIsSubmitting(true);
    setError(null);

    const problemaDeDireccion = validarCalleYNumero(sanearCalle(addressStreet).numero && !addressNumber ? sanearCalle(addressStreet).calle : addressStreet, addressNumber);
    if (problemaDeDireccion) {
      setError(problemaDeDireccion);
      setIsSubmitting(false);
      // Sin esto el aviso queda al pie del formulario, lejos del campo que lo causó
      senalarCampo('direccion', { enfocar: false });
      return;
    }

    // Las fechas se piden ANTES de mandar nada: el servidor las rechazaba con «Fecha de inicio inválida» y la persona no sabía qué faltaba.
    const sinFecha = !startDate ? 'Elegí cuándo empieza el trabajo.' : !endDateFlexible && !endDate ? 'Elegí cuándo termina el trabajo, o marcá «Todavía no lo sé».'
      : endDateFlexible ? motivoDelFinFlexibleFueraDePlazo({ startDate: new Date(startDate), endDate: null, endDateFlexible: true }) : null;
    if (sinFecha) {
      setError(sinFecha);
      setIsSubmitting(false);
      senalarCampo(!startDate ? 'startDate' : 'endDate');
      return;
    }

    if (!singleDelivery) {
      const leidas = leerTareasDeCreacion(tareas, { inicio: startDate, fin: endDateFlexible ? null : endDate });
      if (leidas.ok === false) {
        setError(leidas.mensaje);
        setIsSubmitting(false);
        senalarCampo('tareas', { enfocar: false });
        return;
      }
    }

    const formDataFromForm = new FormData(event.currentTarget);
    const submitData = buildFormData(formDataFromForm);

    // Los datos bancarios son para COBRAR como profesional: quien publica (cliente) no los necesita, y el aviso
    // aparecía en medio de «Publicar trabajo» con un texto dirigido a quien cobra (informe UX 2026-12-05, sexta pasada).
    // Se pide donde corresponde: al postularse o al retirar saldo. Queda apagado acá.
    const pedirDatosBancariosAlPublicar = false;
    if (pedirDatosBancariosAlPublicar && !hasBankingInfo && !dontAskBankingInfo) {
      setPendingFormData(submitData);
      setShowBankingModal(true);
      setIsSubmitting(false);
      return;
    }

    // Otherwise proceed with submission
    await submitJob(submitData);
  };

  return (
    <>
      <Helmet>
        <title>{t('contracts.createPageTitle', 'Create New Contract - DoApp')}</title>
        <meta
          name="description"
          content={t('contracts.createMetaDescription', 'Post a new job or service on DoApp.')}
        />
      </Helmet>
      {/* Compacto en móvil: a 320 × 720 el primer campo empezaba en y=817 (informe UX 2026-12-05, hallazgo 4). */}
      <div className="container mx-auto max-w-4xl py-4 sm:py-8 px-4">
        <div className="mb-3 sm:mb-6">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white"
          >
            &larr; {t('common.backToHome', 'Back to home')}
          </Link>
        </div>

        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-4xl">
              {t('contracts.publishNewJob', 'Publicar un trabajo')} <InfoIcono ayuda="Publicar un trabajo" className="ml-1" />
            </h1>
            <p className="mt-1 sm:mt-2 text-sm sm:text-lg leading-6 sm:leading-8 text-gray-600 dark:text-slate-400">
              {t('contracts.publishDescription', 'Describe el servicio que necesitás para que los profesionales puedan aplicar.')}
            </p>
          </div>
          {/* Publicaciones sin comisión disponibles. En la beta también se muestran (regla del dueño, 2026-11-11), con un texto que explica que ahora no se cobra. */}
          <div
            title={(user as any)?.platform?.isBeta ? 'Ahora, en la beta, no se cobra comisión. Esto es lo que tenés para cuando termine.' : undefined}
            className={`flex-shrink-0 rounded-xl px-2 py-1.5 sm:px-4 sm:py-3 text-center border-2 ${
            (user?.freeContractsRemaining ?? 0) > 0
              ? 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-700'
              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
          }`}>
            <p className={`text-xl sm:text-2xl font-extrabold leading-none ${
              (user?.freeContractsRemaining ?? 0) > 0 ? 'text-green-600 dark:text-green-400' : 'text-slate-400'
            }`}>{user?.freeContractsRemaining ?? 0}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-tight"><Trans i18nKey="contracts.freePostingsLabel" components={{ br: <br /> }} defaults="publicaciones<br/>sin comisión" /></p>
          </div>
        </div>

        {borrador && (
          <div role="status" className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-900/20 dark:text-sky-100 animate-fadeIn">
            <span>
              Retomaste tu <strong>borrador sin publicar</strong>, guardado {haceCuanto(borrador.guardadoEl)}. Las fotos no se guardan: hay que volver a elegirlas.
            </span>
            <button
              type="button"
              onClick={() => {
                sinGuardar.current = true;
                if (user?.id) borrarBorrador(String(user.id));
                window.location.reload();
              }}
              className="font-semibold underline underline-offset-2 hover:no-underline"
            >
              Descartar borrador
            </button>
          </div>
        )}

        {/* onChange y NO onInput: con onInput el formulario se redibujaba en el «input» del selector, antes de su «change», y React le devolvía la categoría vieja (no dejaba elegir). */}
        <div className="mt-4 sm:mt-8">
          <Ocasiones onElegir={completarDesdeOcasion} />
        </div>
        <form ref={formRef} onSubmit={handleSubmit} onKeyDown={sinEnviarConEnter} onChange={() => setCambiosDelFormulario((n) => n + 1)} className="mt-4 sm:mt-10 space-y-8">
          <div className="space-y-6 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800/50 p-4 sm:p-6 shadow-sm">
            <FormField
              label={t('jobs.titleLabel', 'Job title')}
              icon={FileText}
              description={t('jobs.titleDescription', 'Be clear and specific.')}
            >
              <input
                name="title"
                defaultValue={borrador?.title ?? ""}
                type="text"
                required
                placeholder={t('jobs.titlePlaceholder', 'E.g.: Kitchen pipe repair')}
                className="block w-full rounded-md border-0 py-1.5 px-3 text-gray-900 dark:text-white dark:bg-slate-700 shadow-sm ring-1 ring-inset ring-gray-300 dark:ring-slate-600 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-600 sm:text-sm sm:leading-6"
              />
            </FormField>

            <FormField
              label={t('jobs.summaryLabel', 'Brief summary')}
              icon={FileText}
              description={t('jobs.summaryDescription', 'A short summary of the job (max 200 characters)')}
            >
              <input
                name="summary"
                defaultValue={borrador?.summary ?? ""}
                type="text"
                required
                maxLength={200}
                placeholder={t('jobs.summaryPlaceholder', 'E.g.: I need to fix a water leak in the kitchen')}
                className="block w-full rounded-md border-0 py-1.5 px-3 text-gray-900 dark:text-white dark:bg-slate-700 shadow-sm ring-1 ring-inset ring-gray-300 dark:ring-slate-600 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-600 sm:text-sm sm:leading-6"
              />
            </FormField>

            <FormField
              label={t('jobs.descriptionLabel', 'Detailed description')}
              icon={FileText}
              description={t('jobs.descriptionDescription', 'Include all important details of the required service.')}
            >
              <textarea
                name="description"
                defaultValue={borrador?.description ?? ""}
                rows={5}
                required
                placeholder={t('jobs.descriptionPlaceholder', 'Describe the problem, what you expect to be done, if special materials are needed, etc.')}
                className="block w-full rounded-md border-0 py-1.5 px-3 text-gray-900 dark:text-white dark:bg-slate-700 shadow-sm ring-1 ring-inset ring-gray-300 dark:ring-slate-600 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-600 sm:text-sm sm:leading-6"
              />
            </FormField>

            <FormField
              label={t('jobs.categoryLabel', 'Category')}
              icon={Tag}
              description={t('jobs.categoryDescription', 'Select the category that best describes your job')}
            >
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                required
                className="block w-full rounded-md border-0 py-2 text-gray-900 dark:text-white dark:bg-slate-700 shadow-sm ring-1 ring-inset ring-gray-300 dark:ring-slate-600 focus:ring-2 focus:ring-inset focus:ring-sky-600 sm:text-sm sm:leading-6"
              >
                <option value="">{t('jobs.selectCategory', 'Select category...')}</option>
                {JOB_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.icon} {t(cat.labelKey, cat.label)}
                  </option>
                ))}
              </select>
              <OfertaDelRubro rubro={selectedCategory} />
            </FormField>

            <FormField
              label={t('jobs.tagsLabel', 'Tags')}
              icon={Tag}
              description={t('jobs.tagsDescription', 'Add tags to help your job be found (max 10)')}
            >
              <div className="space-y-3">
                <p className="flex items-center gap-1 text-sm text-slate-600 dark:text-slate-400">Cómo funcionan las etiquetas <InfoIcono ayuda="Etiquetas" /></p>
                {/* Selected tags */}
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

                {/* Quick tags */}
                <div className="flex flex-wrap gap-2">
                  {JOB_TAGS.slice(0, 20).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleAddTag(tag)}
                      disabled={selectedTags.includes(tag) || selectedTags.length >= 10}
                      className="px-3 py-1 rounded-full border border-gray-300 dark:border-slate-600 text-sm hover:bg-sky-50 dark:hover:bg-sky-900/20 disabled:opacity-50 disabled:cursor-not-allowed text-gray-700 dark:text-slate-300"
                    >
                      {tag}
                    </button>
                  ))}
                </div>

                {/* Custom tag input */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customTag}
                    onChange={(e) => setCustomTag(e.target.value)}
                    onKeyPress={(e) => e.key === "Enter" && (e.preventDefault(), handleAddCustomTag())}
                    placeholder={t('jobs.customTagPlaceholder', 'Or add a custom tag')}
                    disabled={selectedTags.length >= 10}
                    className="block flex-1 rounded-md border-0 py-1.5 px-3 text-gray-900 dark:text-white dark:bg-slate-700 shadow-sm ring-1 ring-inset ring-gray-300 dark:ring-slate-600 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-600 sm:text-sm sm:leading-6 disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomTag}
                    disabled={!customTag.trim() || selectedTags.length >= 10}
                    className="px-4 py-2 bg-sky-500 text-white rounded-md hover:bg-sky-600 disabled:opacity-50 disabled:cursor-not-allowed text-sm"
                  >
                    {t('common.add', 'Add')}
                  </button>
                </div>
              </div>
            </FormField>

            <div className="grid grid-cols-1 gap-x-6 gap-y-8 sm:grid-cols-6">
              <div className="sm:col-span-3">
                <FormField label={t('jobs.budgetLabel', 'Budget (ARS)')} icon={DollarSign}>
                  <div className="space-y-3">
                    {!isQuotable && (
                      <MontoEnPesos
                        name="budget"
                        value={budget}
                        onChange={setBudget}
                        required={!isQuotable}
                        placeholder="15.000"
                        className="block w-full rounded-md border-0 py-1.5 px-3 text-gray-900 dark:text-white dark:bg-slate-700 shadow-sm ring-1 ring-inset ring-gray-300 dark:ring-slate-600 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-600 sm:text-sm sm:leading-6"
                      />
                    )}
                    {isQuotable && (
                      <input
                        type="hidden"
                        name="budget"
                        value=""
                      />
                    )}
                    {!isQuotable && (
                        // El estimado completo (precio, comisión, procesamiento, IVA y total) con la misma cuenta que el cobro: antes solo decía «Comisión mínima $3.600»,
                        // que durante la beta no se cobra, y el total de Mercado Pago sorprendía.
                        <EstimadoDelPago precio={Number(budget) || 0} />
                    )}
                    <label
                      className={`flex items-center gap-2 text-sm ${
                        sinProteccion ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isQuotable}
                        onChange={(e) => setIsQuotable(e.target.checked)}
                        disabled={sinProteccion}
                        className="rounded border-gray-300 text-sky-600 shadow-sm focus:ring-sky-500 disabled:opacity-60 dark:bg-slate-700 dark:border-slate-600"
                      />
                      <span className="text-gray-700 dark:text-gray-300">
                        {t('jobs.quotable', 'A cotizar (el postulante propone el precio)')}
                      </span>
                    </label>
                    {sinProteccion && (
                      /*
                        Pagar al terminar obliga a cotizar, y conviene decir por
                        qué en vez de dejar una casilla trabada sin explicación.
                        Sin plata retenida, lo único que respalda el acuerdo es
                        el acuerdo: si al final las partes no coinciden en qué
                        se había pactado, no hay fondos que repartir. Entonces
                        el pacto tiene que estar escrito y detallado.
                      */
                      <p className="text-xs text-amber-700 dark:text-amber-400">
                        Los trabajos que se pagan al terminar van siempre a cotizar: el precio
                        tiene que quedar acordado y detallado antes de empezar, porque no hay
                        dinero retenido que respalde el acuerdo.
                      </p>
                    )}
                    {/* La diferencia entre los dos modos no es sólo cuándo se
                        paga: publicar con precio pago compra permanencia en el
                        muro. Conviene decirlo acá y no en los términos. */}
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {isQuotable ? (
                        <>
                          No pagás nada ahora: el precio se define cuando aceptás una cotización.
                          Las publicaciones a cotizar{' '}
                          <span className="font-medium">se pausan a los 10 días hábiles</span> si no
                          aceptás ninguna, y las podés reanudar cuando quieras sin perder las
                          cotizaciones recibidas.{' '}
                          <a
                            href="/legal/terminos-y-condiciones#s6p6"
                            target="_blank"
                            rel="noreferrer"
                            className="text-sky-600 dark:text-sky-400 underline"
                          >
                            Ver condiciones
                          </a>
                          .
                        </>
                      ) : (
                        <>
                          Al abonar la publicación,{' '}
                          <span className="font-medium">tu trabajo no se pausa por inactividad</span>{' '}
                          y queda publicado hasta que vos lo canceles. Si un trabajador cotiza por
                          menos, la diferencia te queda como saldo a favor.
                        </>
                      )}
                    </p>
                    {!isQuotable && (
                      <label className="flex items-start gap-2 text-sm cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allowCounterOffers}
                          onChange={(e) => setAllowCounterOffers(e.target.checked)}
                          className="mt-0.5 rounded border-gray-300 text-sky-600 shadow-sm focus:ring-sky-500 dark:bg-slate-700 dark:border-slate-600"
                        />
                        <span>
                          <span className="block text-gray-800 dark:text-slate-200 font-medium">{t('jobs.allowCounterOffers', 'Acepta contraofertas')}</span>
                          <span className="block text-xs text-gray-500 dark:text-slate-400">
                            {t('jobs.allowCounterOffersHint', 'Los trabajadores pueden ofrecerte otro precio, solo con el monto o con una cotización detallada. Si lo desactivás, solo pueden postularse al precio que fijaste.')}
                          </span>
                        </span>
                      </label>
                    )}

                    {/*
                      Pago al terminar. La opción existe sólo si el módulo está
                      encendido, y se pregunta al servidor: el formulario no
                      puede decidirlo por su cuenta, y el servidor vuelve a
                      validarlo igual cuando llega la publicación.
                    */}
                    {pagoAlTerminarDisponible && (
                      <ComoFuncionaElPago className="pt-1" />
                    )}
                    {pagoAlTerminarDisponible && (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-700/60 dark:bg-amber-900/20">
                        <label className="flex items-start gap-2 text-sm cursor-pointer">
                          <input
                            type="checkbox"
                            checked={sinProteccion}
                            onChange={(e) => {
                              setSinProteccion(e.target.checked);
                              // El servidor lo fuerza igual; esto es para que
                              // la pantalla no muestre un estado que no existe.
                              if (e.target.checked) setIsQuotable(true);
                            }}
                            className="mt-0.5 rounded border-amber-400 text-amber-600 shadow-sm focus:ring-amber-500 dark:bg-slate-700"
                          />
                          <span>
                            <span className="block font-medium text-amber-900 dark:text-amber-200">
                              Pagar al terminar, sin protección de pago
                            </span>
                            <span className="block text-xs text-amber-800 dark:text-amber-300/90">
                              No retenemos el dinero: pagás cuando el trabajo esté hecho, por una
                              orden que genera la app. Si se paga por fuera de esa orden, DOAPP no
                              puede intervenir en un reclamo.{' '}
                              <a
                                href="/legal/terminos-y-condiciones#s19Title"
                                target="_blank"
                                rel="noreferrer"
                                className="underline"
                              >
                                Ver condiciones
                              </a>
                              .
                            </span>
                          </span>
                        </label>
                      </div>
                    )}
                  </div>
                </FormField>
              </div>
              <div className="sm:col-span-3">
                <FormField label={t('jobs.locationLabel', 'Location')} icon={MapPin}>
                  <LocationAutocomplete
                    value={location}
                    onChange={(val, coords) => {
                      setLocation(val);
                      if (coords) { setLatitude(coords.lat); setLongitude(coords.lng); }
                    }}
                    onPlaceSelect={completarDesdeLugar}
                    placeholder={t('jobs.locationPlaceholder')}
                    required
                    name="location"
                  />
                </FormField>
              </div>
            </div>

            {/* Address details: calles que existen, número solo con dígitos y los demás campos se completan al elegir una dirección */}
            <div data-campo="direccion">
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
            </div>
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

            <DireccionDeDestino destino={destino} onChange={setDestino} />

            {/* Mapa de ubicación */}
            <Suspense fallback={
              <div className="rounded-xl border border-slate-200 dark:border-slate-600 h-[310px] flex items-center justify-center bg-slate-50 dark:bg-slate-800">
                <div className="text-slate-400 text-sm flex items-center gap-2">
                  <MapPin className="w-4 h-4" />
                  Cargando mapa...
                </div>
              </div>
            }>
              <LocationPinMap
                calle={addressStreet}
                numero={addressNumber}
                lugar={location}
                provincia={contextoDeCalles.provincia}
                ciudad={contextoDeCalles.ciudad}
                lat={latitude}
                lng={longitude}
                onCoordinatesChange={(lat, lng) => { setLatitude(lat); setLongitude(lng); void coherencia.alUbicarPorElTexto(lat, lng); }}
                onPinMovedByUser={alMoverElPin}
                destino={destino ? { calle: destino.street, numero: destino.number, lugar: destino.location, lat: destino.latitude, lng: destino.longitude } : null}
              />
            </Suspense>

            <FormField
              label={t('jobs.datesLabel', 'Fechas del trabajo')}
              icon={Calendar}
              description={endDateFlexible ? 'Tocá el día de inicio; la hora se elige debajo del calendario. La fecha de fin la cargás después, cuando la arregles con el trabajador (horario de Argentina).' : t('jobs.datesDescription', 'Tocá el primer día y después el último; las horas se eligen debajo del calendario.')}
            >
              <RangoDeFechas
                inicio={startDate}
                fin={endDate}
                onChange={(i, f) => { setStartDate(i); setEndDate(f); }}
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
                  onChange={(e) => { setEndDateFlexible(e.target.checked); if (e.target.checked) setEndDate(null); }}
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
            </FormField>

            {/* Overlap Warning */}
            {overlapWarning && (
              <div className="p-4 rounded-xl bg-red-50 dark:bg-red-900/20 border-2 border-red-300 dark:border-red-700 animate-fadeIn">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="h-6 w-6 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-semibold text-red-800 dark:text-red-200">
                      {t('jobs.scheduleConflict', 'Schedule conflict with "{{jobTitle}}"', { jobTitle: overlapWarning.jobTitle })}
                    </p>
                    <p className="text-sm text-red-700 dark:text-red-300 mt-1">
                      {overlapWarning.message}
                    </p>
                    {overlapWarning.conflictStartDate && (
                      <div className="mt-3 p-3 bg-red-100 dark:bg-red-900/40 rounded border border-red-200 dark:border-red-700">
                        <p className="text-xs font-medium text-red-800 dark:text-red-200 mb-1">
                          {t('jobs.conflictingTaskSchedule', 'Conflicting task schedule:')}
                        </p>
                        <p className="text-sm text-red-700 dark:text-red-300">
                          <strong>{t('common.start', 'Start')}:</strong> {overlapWarning.conflictStartDate.toLocaleString('es-AR')}
                        </p>
                        {overlapWarning.conflictEndDate && (
                          <p className="text-sm text-red-700 dark:text-red-300">
                            <strong>{t('common.end', 'End')}:</strong> {overlapWarning.conflictEndDate.toLocaleString('es-AR')}
                          </p>
                        )}
                      </div>
                    )}
                    <div className="flex gap-3 mt-4">
                      <button
                        type="button"
                        onClick={() => {
                          setStartDate(null);
                          setEndDate(null);
                          setOverlapWarning(null);
                          document.querySelector('input[name="startDate"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }}
                        className="flex-1 px-3 py-2 text-sm font-medium text-red-700 dark:text-red-200 bg-red-100 dark:bg-red-900/40 hover:bg-red-200 dark:hover:bg-red-900/60 rounded-lg transition-colors"
                      >
                        {t('jobs.changeDateTime', 'Cambiar fecha y hora')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setOverlapWarning(null)}
                        className="flex-1 px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-200 bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 rounded-lg transition-colors"
                      >
                        {t('common.cancel', 'Cancelar')}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Single Delivery Option */}
            <FormField
              label={t('contracts.deliveryType', 'Delivery type')}
              icon={ListTodo}
              description={t('contracts.deliveryTypeDescription', 'Define how the job tasks will be delivered')}
            >
              <div className="space-y-3">
                <label className="flex items-start gap-3 p-4 rounded-lg border border-gray-300 dark:border-slate-600 hover:border-sky-500 dark:hover:border-sky-500 cursor-pointer transition-colors">
                  <input
                    type="radio"
                    name="deliveryType"
                    checked={singleDelivery}
                    onChange={() => setSingleDelivery(true)}
                    className="mt-1 w-4 h-4 text-sky-600 focus:ring-sky-500 dark:bg-slate-700"
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <CheckCircle className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                      <span className="font-medium text-gray-900 dark:text-white">{t('contracts.singleDelivery', 'Single delivery')}</span>
                    </div>
                    <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">
                      {t('contracts.singleDeliveryDesc', 'All work is delivered at the end, on the estimated completion date.')}
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-4 rounded-lg border border-gray-300 dark:border-slate-600 hover:border-sky-500 dark:hover:border-sky-500 cursor-pointer transition-colors">
                  <input
                    type="radio"
                    name="deliveryType"
                    checked={!singleDelivery}
                    onChange={() => setSingleDelivery(false)}
                    className="mt-1 w-4 h-4 text-sky-600 focus:ring-sky-500 dark:bg-slate-700"
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <ListTodo className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                      <span className="font-medium text-gray-900 dark:text-white">{t('contracts.taskDelivery', 'Per-task delivery')}</span>
                    </div>
                    <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">
                      {t('contracts.taskDeliveryDesc', 'Each task can have its own estimated delivery date as a guide. The final date remains the important one.')}
                    </p>
                  </div>
                </label>

                {!singleDelivery && (
                  <div data-campo="tareas">
                    <TareasDelTrabajo
                      tareas={tareas}
                      onChange={setTareas}
                      inicio={startDate}
                      fin={endDateFlexible ? null : endDate}
                      finFlexible={endDateFlexible}
                      alElegirFechas={() => senalarCampo('startDate')}
                    />
                  </div>
                )}
              </div>
            </FormField>

            <FormField
              label={t('contracts.workersCount', 'Number of workers')}
              icon={Users}
              description={t('contracts.workersCountDescription', 'How many people do you need for this job? (1-5)')}
            >
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMaxWorkers(Math.max(1, maxWorkers - 1))}
                    disabled={maxWorkers <= 1}
                    className="w-10 h-10 rounded-lg border border-gray-300 dark:border-slate-600 flex items-center justify-center text-gray-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    -
                  </button>
                  <span className="w-12 text-center text-xl font-semibold text-gray-900 dark:text-white">
                    {maxWorkers}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMaxWorkers(Math.min(isQuotable ? LUGARES_A_COTIZAR : 5, maxWorkers + 1))}
                    disabled={maxWorkers >= (isQuotable ? LUGARES_A_COTIZAR : 5)}
                    data-testid="sumar-trabajador"
                    className="w-10 h-10 rounded-lg border border-gray-300 dark:border-slate-600 flex items-center justify-center text-gray-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    +
                  </button>
                </div>
                <span className="text-sm text-gray-500 dark:text-slate-400">
                  {maxWorkers === 1 ? t('contracts.oneWorker', '1 worker') : t('contracts.nWorkers', '{{count}} workers', { count: maxWorkers })}
                </span>
              </div>
              {isQuotable && (
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-300" data-testid="a-cotizar-un-trabajador">{MENSAJE_A_COTIZAR_UN_TRABAJADOR}</p>
              )}
              {maxWorkers > 1 && (
                <div className="mt-3 p-3 rounded-lg bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800">
                  <p className="text-sm text-sky-700 dark:text-sky-300">
                    <Users className="inline h-4 w-4 mr-1" />
                    {t('contracts.groupChatInfo', 'A group chat will be created with all selected workers')}
                  </p>
                </div>
              )}
              {maxWorkers > 1 && (
                <fieldset className="mt-3 rounded-lg border border-slate-200 dark:border-slate-700 p-3">
                  <legend className="px-1 text-sm font-medium text-gray-700 dark:text-slate-300">¿La cantidad de trabajadores es imprescindible?</legend>
                  <label className="flex items-start gap-2 py-1 text-sm text-gray-700 dark:text-slate-300">
                    <input type="radio" name="partialStartAllowed" checked={!partialStartAllowed} onChange={() => setPartialStartAllowed(false)} className="mt-0.5" />
                    <span><strong>Sí</strong>: necesito los {maxWorkers} trabajadores sí o sí para iniciar el trabajo.</span>
                  </label>
                  <label className="flex items-start gap-2 py-1 text-sm text-gray-700 dark:text-slate-300">
                    <input type="radio" name="partialStartAllowed" checked={partialStartAllowed} onChange={() => setPartialStartAllowed(true)} className="mt-0.5" />
                    <span><strong>No</strong>: puede empezar igual con menos de lo requerido (por ejemplo 1 de {maxWorkers}).</span>
                  </label>
                  {partialStartAllowed && (
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300" data-testid="aviso-empezar-con-menos">{textoDelFormularioSiEmpiezaConMenos(maxWorkers, isQuotable)}</p>
                  )}
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Los trabajadores lo ven antes de postularse.</p>
                </fieldset>
              )}

              {/* Asignación vacante → tarea (solo si hay tareas y hay tareas definidas) */}
              {!singleDelivery && maxWorkers >= 1 && tareas.filter(x => x.title.trim()).length > 0 && (
                <div className="mt-4 border border-purple-200 dark:border-purple-800 rounded-xl p-4 bg-purple-50 dark:bg-purple-900/20">
                  <p className="text-sm font-semibold text-purple-800 dark:text-purple-300 mb-3 flex items-center gap-2">
                    <ListTodo className="h-4 w-4" />
                    Asignar tarea por vacante
                  </p>
                  <div className="space-y-2">
                    {Array.from({ length: maxWorkers }, (_, i) => i + 1).map(slot => {
                      const current = vacancyTaskAssignments.find(v => v.slot === slot);
                      return (
                        <div key={slot} className="flex items-center gap-3">
                          <span className="w-24 shrink-0 text-sm font-medium text-purple-700 dark:text-purple-300">
                            Vacante {slot}
                          </span>
                          <select
                            value={current?.taskName || ''}
                            onChange={e => {
                              const val = e.target.value;
                              setVacancyTaskAssignments(prev => {
                                const filtered = prev.filter(v => v.slot !== slot);
                                return val ? [...filtered, { slot, taskName: val }] : filtered;
                              });
                            }}
                            className="flex-1 rounded-lg border border-purple-300 dark:border-purple-700 bg-white dark:bg-slate-700 text-sm text-slate-900 dark:text-white px-3 py-1.5 focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                          >
                            <option value="">{t('jobs.noTaskAssigned', 'Sin tarea asignada')}</option>
                            {tareas.filter(x => x.title.trim()).map((tarea, idx) => (
                              <option key={idx} value={tarea.title.trim()}>{tarea.title.trim()}</option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-2 text-xs text-purple-600 dark:text-purple-400">
                    {t('contracts.autoAssignTaskHint', 'Al seleccionar al trabajador, se le asignará automáticamente la tarea correspondiente a su vacante.')}
                  </p>
                </div>
              )}
            </FormField>

            {/* Completion Requirements */}
            <FormField
              label={t('contracts.completionRequirementsLabel', 'Completion requirements')}
              icon={ListTodo}
              description={t('contracts.completionRequirementsDesc', 'Lo que se va a tomar como determinante para dar el trabajo por terminado (por ejemplo, «sin telarañas en los rincones»). Sirven de respaldo si hay un reclamo. No son las tareas: las tareas son solo los pasos para guiarse.')}
            >
              <div className="space-y-2">
                {requirements.map((req, idx) => (
                  <div key={idx} className="flex gap-2 items-start">
                    <span className="mt-2.5 text-sm font-semibold text-slate-500 dark:text-slate-400 w-5 shrink-0">{idx + 1}.</span>
                    <input
                      type="text"
                      value={req}
                      onChange={(e) => {
                        const updated = [...requirements];
                        updated[idx] = e.target.value;
                        setRequirements(updated);
                      }}
                      placeholder={
                        idx === 0
                          ? t('contracts.requirementPlaceholder0', 'E.g.: No cobwebs in wall corners')
                          : idx === 1
                          ? t('contracts.requirementPlaceholder1', 'E.g.: All floors swept and mopped')
                          : t('contracts.requirementPlaceholder2', 'E.g.: Bathrooms disinfected and clean')
                      }
                      className="flex-1 rounded-md border-0 py-1.5 px-3 text-gray-900 dark:text-white dark:bg-slate-700 shadow-sm ring-1 ring-inset ring-gray-300 dark:ring-slate-600 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-600 sm:text-sm"
                    />
                    {requirements.length > 3 && (
                      <button type="button" onClick={() => setRequirements(requirements.filter((_, i) => i !== idx))} className="mt-1.5 p-1.5 text-red-500 hover:text-red-700">
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
                {requirements.length < 8 && (
                  <button
                    type="button"
                    onClick={() => setRequirements([...requirements, ''])}
                    className="mt-1 flex items-center gap-1.5 text-sm text-sky-600 hover:text-sky-700 dark:text-sky-400"
                  >
                    <span className="text-lg leading-none">+</span> {t('contracts.addRequirement', 'Add requirement')}
                  </button>
                )}
              </div>
            </FormField>

            <FormField
              label={t('jobs.photosLabel', 'Photos (optional)')}
              icon={ImageIcon}
            >
              <FileUploadWithPreview
                label=""
                description={t('common.imageUploadHint', 'PNG, JPG, GIF up to 10MB')}
                name="images"
                maxSizeMB={10}
                maxFiles={5}
                accept="image/*"
                onChange={setSelectedFiles}
                onPies={setPies}
              />
            </FormField>
          </div>

          {/* Consejos antes de publicar: desplegable (cerrado por defecto) */}
          <details className="group rounded-xl border border-sky-300 dark:border-sky-500/50 bg-sky-50 dark:bg-sky-900/20 p-5 open:shadow-sm">
            <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
              <AlertTriangle className="h-6 w-6 text-sky-500 dark:text-sky-400 shrink-0" />
              <h3 className="flex-1 font-semibold text-gray-700 dark:text-gray-300">
                {t('contracts.importantConditions', 'Consejos y condiciones antes de publicar')}
              </h3>
              <ChevronDown className="h-5 w-5 text-sky-600 dark:text-sky-400 transition-transform duration-300 group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="flex items-start gap-3 mt-4 animate-fadeIn">
              <div className="space-y-3">
                <ul className="text-sm text-gray-600 dark:text-gray-400 space-y-2">
                  <li className="flex items-start gap-2">
                    <Info className="h-4 w-4 shrink-0 mt-0.5 text-sky-500 dark:text-sky-400" />
                    <span>
                      <strong className="text-gray-700 dark:text-gray-300">{t('contracts.workerSelectionLabel', 'Worker selection:')}</strong> {t('contracts.workerSelectionDesc', 'Once you receive applications, you must select a worker before 24 hours prior to the job start.')}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Info className="h-4 w-4 shrink-0 mt-0.5 text-sky-500 dark:text-sky-400" />
                    <span>
                      <strong className="text-gray-700 dark:text-gray-300">{t('contracts.autoSelectionLabel', 'Auto-selection:')}</strong> {t('contracts.autoSelectionDesc', 'If you do not select a worker in time, the first applicant will be automatically assigned.')}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Info className="h-4 w-4 shrink-0 mt-0.5 text-sky-500 dark:text-sky-400" />
                    <span>
                      <strong className="text-gray-700 dark:text-gray-300">{t('contracts.cancellationLabel', 'Cancellation:')}</strong> {t('contracts.cancellationDesc', 'If you cancel the job after publishing, you will lose the publication commission paid.')}
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </details>

          {error && <p className="text-sm text-red-600 dark:text-red-400 animate-fadeIn">{error}</p>}
          {avisoDeBorrador && (
            <p role="status" className="animate-fadeIn rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-100">
              {avisoDeBorrador} <Link to="/my-jobs" className="font-semibold underline">Verlo en Mis trabajos</Link>
            </p>
          )}

          {guardadoEl && (
            <p className="text-xs text-slate-500 dark:text-slate-400" aria-live="polite">
              Borrador guardado en este navegador a las {new Date(guardadoEl).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}. Podés salir y seguir después.
            </p>
          )}

          {/* El registro se guarda al tocar «Publicar», pero no se ve hasta pagar: se anticipa (informe UX 2026-12-05, sexta pasada). */}
          <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-right">
            {t('contracts.publishNeedsPayment', 'Al continuar guardamos el trabajo y te llevamos al pago: se publica y lo ven los profesionales cuando el pago se acredita.')}
          </p>

          <div className="flex items-center justify-end gap-x-6">
            <Link
              to="/"
              className="text-sm font-semibold leading-6 text-gray-900 dark:text-slate-300 hover:text-gray-700 dark:hover:text-white"
            >
              {t('common.cancel', 'Cancel')}
            </Link>
            <button
              type="submit"
              data-publicar
              disabled={isSubmitting || !!overlapWarning}
              className="rounded-xl bg-gradient-to-r from-sky-500 to-sky-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-sky-500/30 hover:from-sky-600 hover:to-sky-700 hover:shadow-sky-500/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200"
            >
              {isSubmitting ? t('contracts.publishing', 'Publishing...') : overlapWarning ? t('jobs.resolveConflict', 'Resolve the schedule conflict') : t('contracts.publishJob', 'Publish job')}
            </button>
          </div>
        </form>
      </div>

      {/* Banking Info Modal */}
      {showBankingModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl max-w-md w-full overflow-hidden">
            {/* Header */}
            <div className="bg-sky-50 dark:bg-sky-900/30 p-6 border-b border-sky-100 dark:border-sky-800">
              <div className="flex items-center gap-3">
                <div className="h-12 w-12 rounded-full bg-sky-100 dark:bg-sky-800 flex items-center justify-center">
                  <CreditCard className="h-6 w-6 text-sky-600 dark:text-sky-400" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                    {t('contracts.bankingNotConfigured', 'Banking details not configured')}
                  </h3>
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    {t('contracts.bankingNotConfiguredDesc', 'To receive payments for your jobs')}
                  </p>
                </div>
              </div>
            </div>

            {/* Content */}
            <div className="p-6 space-y-4">
              <p className="text-gray-600 dark:text-gray-300">
                {t('contracts.bankingExplanation', 'You do not have your banking details configured. When you complete jobs as a professional, you will need these details to receive your payments.')}
              </p>

              <div className="p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg">
                <p className="text-sm text-amber-800 dark:text-amber-300 flex items-start gap-2">
                  <Info className="h-4 w-4 mt-0.5 flex-shrink-0" />
                  <span>
                    <strong>{t('common.tip', 'Tip')}:</strong> {t('contracts.bankingTip', 'El trabajador cobra cuando pasan los {{dias}} días de reclamo desde que termina el trabajo y Mercado Pago libera tu pago. La fecha exacta se ve en el contrato.', { dias: POLITICAS.DIAS_PARA_DISPUTAR })}
                  </span>
                </p>
              </div>

              <p className="text-sm text-gray-500 dark:text-gray-400">
                {t('contracts.addBankingNow', 'Would you like to add your banking details now?')}
              </p>
            </div>

            {/* Actions */}
            <div className="p-6 bg-gray-50 dark:bg-slate-900/50 border-t border-gray-200 dark:border-slate-700 space-y-3">
              <button
                onClick={handleGoToSettings}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-sky-600 hover:bg-sky-700 text-white rounded-xl font-medium transition-colors"
              >
                <Settings className="h-4 w-4" />
                {t('contracts.addBankingDetails', 'Add banking details')}
                <ArrowRight className="h-4 w-4" />
              </button>

              <div className="flex gap-3">
                <button
                  onClick={handleContinueWithoutBanking}
                  className="flex-1 px-4 py-2 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700 rounded-lg font-medium transition-colors"
                >
                  {t('contracts.continueWithout', 'Continue without adding')}
                </button>
                <button
                  onClick={handleDontAskAgain}
                  className="flex-1 px-4 py-2 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-700 rounded-lg text-sm transition-colors"
                >
                  {t('contracts.dontAskAgain', "Don't ask again")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
