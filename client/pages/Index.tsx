import { useAuth } from "../hooks/useAuth";
import ImagenDelTrabajo from "@/components/jobs/ImagenDelTrabajo";
import MisPublicacionesSinPublicar from "../components/jobs/MisPublicacionesSinPublicar";
import { Helmet } from "react-helmet-async";
import { Link, useLocation } from "react-router-dom";
import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { desplazarAElemento } from "../utils/desplazamientoSuave";
import { analytics } from "../utils/analytics";
import { MapPin, Calendar, Clock, Star, Briefcase, CheckCircle, Plus } from "lucide-react";
import { JOB_CATEGORIES } from "../../shared/constants/categories";
import { estadoDePublicacion } from "../../shared/jobs/estadoDePublicacion";
import type { Job } from "@/types";
import { POLITICAS } from "../../shared/constants/policies";
import { textoDelOrden } from "../../shared/busqueda/enLaPantalla";
import SearchBar, { SearchFilters } from "../components/SearchBar";
import { useAdvertisements } from "../hooks/useAdvertisements";
import Advertisement from "../components/Advertisement";
import AdPlaceholder from "../components/AdPlaceholder";
import { useSocket } from "../hooks/useSocket";
import { getImageUrl } from "../utils/imageUrl";
import WorkInProgress from "../components/jobs/WorkInProgress";
import TrabajosDeEjemplo from "../components/home/TrabajosDeEjemplo";
import HeroDeLaPortada, { ESTILO_BOTON_PRINCIPAL, ESTILO_BOTON_SECUNDARIO, irA } from "../components/home/portada/HeroDeLaPortada";
import QueNecesitasResolver from "../components/home/portada/QueNecesitasResolver";
import PreguntasFrecuentes from "../components/home/portada/PreguntasFrecuentes";
import { elegirMensaje } from "../components/home/portada/mensajesDeLaPortada";
import { fetchWithAuth } from "../utils/fetchWithAuth";

import PerfilesDestacados from "../components/home/PerfilesDestacados";
import TrabajosParaVos from "../components/home/TrabajosParaVos";
import ParaMi, { parametrosParaMi, tieneAlgoParaMi } from "../components/home/ParaMi";
import TarjetaDePerfil, { type Tarjeta } from "../components/profile/TarjetaDePerfil";
import { precioParaMostrar } from '../../shared/jobs/modalidadDePrecio';

const handleSpotlightMove = (e: React.MouseEvent<HTMLElement>) => {
  const el = e.currentTarget as HTMLElement;
  const rect = el.getBoundingClientRect();
  el.style.setProperty('--mouse-x', `${e.clientX - rect.left}px`);
  el.style.setProperty('--mouse-y', `${e.clientY - rect.top}px`);
  el.style.setProperty('--spotlight-opacity', '1');
};

const handleSpotlightLeave = (e: React.MouseEvent<HTMLElement>) => {
  (e.currentTarget as HTMLElement).style.setProperty('--spotlight-opacity', '0');
};

export default function Index() {
  const { user, isLoading } = useAuth();
  const { t } = useTranslation();
  // A first-time visitor has no auth token in storage, so we can decide
  // synchronously (on the first paint) to render the landing hero instead of
  // waiting for the async /auth/me validation. Rendering the full-height hero
  // immediately reserves its space and eliminates the large layout shift (CLS)
  // that happened when the hero mounted after auth resolved.
  const hasStoredToken = typeof window !== 'undefined' && !!localStorage.getItem('token');
  const showVisitor = !user && (!isLoading || !hasStoredToken);
  const location = useLocation();
  // El mensaje del primer pantallazo: el principal, o la variante que pide la dirección (`?mensaje=b`) para una campaña o una prueba.
  const mensaje = useMemo(() => elegirMensaje(location.search, typeof window !== 'undefined' ? window.sessionStorage : null), [location.search]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [users, setUsers] = useState<Tarjeta[]>([]);
  const [busquedaCorregida, setBusquedaCorregida] = useState<string | null>(null);
  // Con qué datos de quien busca se ordenó la lista de perfiles (para decirlo): cercanía, presupuesto y/o día.
  const [ordenDePerfiles, setOrdenDePerfiles] = useState<{ cercania: boolean; presupuesto: boolean; disponibilidad: boolean } | null>(null);
  const pedidoDePerfiles = useRef(0);
  const [myJobs, setMyJobs] = useState<Job[]>([]);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [searchType, setSearchType] = useState<'jobs' | 'users'>('jobs');
  const [howItWorksTab, setHowItWorksTab] = useState<'client' | 'worker'>('client');
  // «Para mí»: solo los trabajos de mis rubros y mi zona (se recuerda en este navegador).
  const [paraMi, setParaMi] = useState<boolean>(() => {
    try { return localStorage.getItem('doapp:muro-para-mi') === '1'; } catch { return false; }
  });
  const ultimosFiltros = useRef<SearchFilters | undefined>(undefined);
  // Las búsquedas que llegan con la barra (con un cierre viejo de `fetchJobs`) leen el valor actual de «Para mí» desde acá.
  const paraMiActual = useRef(paraMi);
  paraMiActual.current = paraMi;
  const { ads, recordImpression, recordClick } = useAdvertisements({
    placement: "jobs_list",
  });
  const { registerJobsRefreshHandler } = useSocket();

  // Handle real-time jobs refresh
  const handleJobsRefresh = useCallback((data?: any) => {
    // Re-fetch jobs without any filters to get latest list
    (async () => {
      try {
        const params = new URLSearchParams({
          status: "open",
          limit: "20",
        });
        const response = await fetch(`/api/jobs?${params.toString()}`);
        const responseData = await response.json();
        if (responseData.success) {
          setJobs(Array.isArray(responseData.jobs) ? responseData.jobs : []);
        }
      } catch (error) {
        console.error("Error refreshing jobs:", error);
      }
    })();
  }, []);

  // Register socket handler for jobs refresh
  useEffect(() => {
    return registerJobsRefreshHandler(handleJobsRefresh);
  }, [registerJobsRefreshHandler, handleJobsRefresh]);

  // Scroll to anchor when page loads with hash
  useEffect(() => {
    if (location.hash) {
      const element = document.getElementById(location.hash.substring(1));
      if (element) {
        setTimeout(() => {
          desplazarAElemento(element);
        }, 100);
      }
    }
  }, [location.hash, location.search, jobsLoading]);

  const fetchMyJobs = async () => {
    if (!user?.id) {
      console.log('❌ No user ID available for fetchMyJobs');
      return;
    }

    try {
      const response = await fetch(`/api/jobs`);
      const data = await response.json();

      if (data.success) {

        // Filter my jobs (all statuses)
        const myJobsList = data.jobs.filter((job: Job) => {
          const clientId = typeof job.client === 'string' ? job.client : job.client?.id;
          const isMyJob = clientId === user.id;

          return isMyJob;
        });

        console.log('📊 My jobs filtered:', myJobsList.length);
        setMyJobs(myJobsList);
      }
    } catch (error) {
      console.error("Error al cargar mis trabajos:", error);
    }
  };

  // Perfiles: nombre, perfil (trabajador/cliente), rubro, puntuación y ubicación. Sin texto también lista (los mejor puntuados primero).
  const fetchUsers = async (filters: SearchFilters) => {
    const mio = ++pedidoDePerfiles.current;
    try {
      setJobsLoading(true);
      const params = new URLSearchParams({ limit: "24", role: filters.userRole ?? "all" });
      if (filters.query.trim()) params.set("q", filters.query.trim());
      if (filters.userRubro) params.set("rubro", filters.userRubro);
      if (filters.userMinRating) params.set("minRating", String(filters.userMinRating));
      if (filters.location.trim()) params.set("location", filters.location.trim());
      // Más datos de quien busca: solo ordenan la lista (cercanía, presupuesto, día). La ubicación va redondeada a ~1 km y no se guarda.
      if (filters.cerca) { params.set("lat", String(filters.cerca.lat)); params.set("lng", String(filters.cerca.lng)); }
      if (filters.presupuestoDePerfil) params.set("presupuesto", String(filters.presupuestoDePerfil));
      if (filters.disponibleEl) params.set("cuando", filters.disponibleEl);
      // El texto solo se guarda si la persona tocó «Buscar» o Enter (Política de privacidad 1.8).
      if (filters.confirmada && filters.query.trim()) params.set("guardar", "1");

      const response = await fetch(`/api/users/directory?${params.toString()}`);
      const data = await response.json();
      // Si llegó otra búsqueda después, esta ya no vale.
      if (mio === pedidoDePerfiles.current && data.success) {
        setUsers(data.users);
        // Si el servidor corrigió un error de tipeo («electricsta» → «electricista») se dice qué se está mostrando.
        setBusquedaCorregida(typeof data.busqueda?.corregida === 'string' ? data.busqueda.corregida : null);
        setOrdenDePerfiles(data.orden && (data.orden.cercania || data.orden.presupuesto || data.orden.disponibilidad) ? data.orden : null);
      }
    } catch (error) {
      console.error("Error al buscar usuarios:", error);
    } finally {
      if (mio === pedidoDePerfiles.current) setJobsLoading(false);
    }
  };

  const fetchJobs = async (filtrosNuevos?: SearchFilters) => {
    // Sin filtros nuevos (por ejemplo al tocar «Para mí») se repiten los últimos.
    if (filtrosNuevos) ultimosFiltros.current = filtrosNuevos;
    const filters = filtrosNuevos ?? ultimosFiltros.current;
    try {
      // Si el tipo de búsqueda es usuarios, buscar usuarios en su lugar
      if (filters?.searchType === 'users') {
        setSearchType('users');
        await fetchUsers(filters);
        return;
      }

      setSearchType('jobs');
      setJobsLoading(true);
      const params = new URLSearchParams({
        status: "open",
        limit: "20",
      });

      if (filters) {
        if (filters.query) params.append("query", filters.query);
        if (filters.location) params.append("location", filters.location);
        if (filters.category) params.append("category", filters.category);
        if (filters.tags.length > 0)
          params.append("tags", filters.tags.join(","));
        if (filters.minBudget)
          params.append("minPrice", filters.minBudget.toString());
        if (filters.maxBudget)
          params.append("maxPrice", filters.maxBudget.toString());
        if (filters.aceptaContraofertas) params.append("acceptsCounterOffers", "1");
        if (filters.sortBy) params.append("sortBy", filters.sortBy);
        // «Más cercanos» mide desde la ubicación aproximada de quien busca.
        if (filters.sortBy === "proximity" && filters.cerca) { params.append("nearLat", String(filters.cerca.lat)); params.append("nearLng", String(filters.cerca.lng)); }
        // El texto solo se guarda si la persona tocó «Buscar» o Enter (Política de privacidad 1.8).
        if (filters.confirmada && filters.query.trim()) params.append("guardar", "1");
      }

      // «Para mí»: lo suma el servidor a la consulta (rubros, zonas y radio de la persona).
      if (user && paraMiActual.current && tieneAlgoParaMi(user as any)) {
        for (const [k, v] of Object.entries(parametrosParaMi(user as any))) params.set(k, v);
      }

      const response = await fetch(`/api/jobs?${params.toString()}`);
      const text = await response.text();
      if (!text) return;
      const data = JSON.parse(text);
      if (data.success) {
        setJobs(Array.isArray(data.jobs) ? data.jobs : []);
      }
    } catch (error) {
      console.error("Error al cargar trabajos:", error);
    } finally {
      setJobsLoading(false);
    }
  };

  useEffect(() => {
    fetchJobs();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Al prender o apagar «Para mí» (o cuando llega el perfil) se vuelve a pedir la lista.
  useEffect(() => {
    try { localStorage.setItem('doapp:muro-para-mi', paraMi ? '1' : '0'); } catch { /* sin almacenamiento */ }
    if (user) void fetchJobs();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paraMi, user?.id]);

  // Track if we've already checked for expired jobs this session
  const expiredJobsChecked = useRef(false);

  // Check for expired jobs when user loads the page (only once per session)
  useEffect(() => {
    const checkExpiredJobs = async () => {
      if (!user || isLoading || expiredJobsChecked.current) return;

      expiredJobsChecked.current = true;
      try {
        const token = localStorage.getItem('token');
        if (!token) return;

        const response = await fetchWithAuth('/api/jobs/check-expired', {
          method: 'POST',
        });
        const data = await response.json();

        if (data.success && data.expiredJobsProcessed > 0) {
          // Refresh my jobs list to show updated statuses
          fetchMyJobs();
        }
      } catch (error) {
        console.error('Error checking expired jobs:', error);
      }
    };

    checkExpiredJobs();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isLoading]);

  // Fetch my jobs only when user is loaded
  useEffect(() => {
    if (user && !isLoading) {
      fetchMyJobs();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isLoading]);

  const handleSearch = (filters: SearchFilters) => {
    fetchJobs(filters);
  };

  // Real-time search
  const handleSearchChange = (filters: SearchFilters) => {
    fetchJobs(filters);
  };

  // Mix jobs and ads together - one ad every 2 rows (6 jobs), never consecutive ads
  const getMixedContent = () => {
    const mixed: Array<{
      type: "job" | "ad" | "ad-placeholder";
      data: any;
      adType?: string;
    }> = [];
    let jobIndex = 0;
    let adIndex = 0;

    const JOBS_PER_ROW = 3; // Grid has 3 columns on desktop
    const ROWS_BETWEEN_ADS = 2; // Show ad every 2 rows
    const JOBS_BETWEEN_ADS = JOBS_PER_ROW * ROWS_BETWEEN_ADS; // 6 jobs minimum between ads

    while (jobIndex < jobs.length) {
      // Add at least 3 jobs before any ad
      const minJobsBeforeAd = 3;
      for (let i = 0; i < minJobsBeforeAd && jobIndex < jobs.length; i++) {
        mixed.push({ type: "job", data: jobs[jobIndex] });
        jobIndex++;
      }

      // Add ad only if we have enough jobs left (at least 3 more jobs to show after)
      const hasEnoughJobsForAd = jobs.length - jobIndex >= 3;

      if (hasEnoughJobsForAd && jobIndex >= JOBS_BETWEEN_ADS * (adIndex + 1)) {
        if (adIndex < ads.length) {
          mixed.push({ type: "ad", data: ads[adIndex] });
          adIndex++;
        } else {
          // Random ad type for placeholder
          const adTypes: Array<'model1' | 'model2' | 'model3'> = ['model1', 'model2', 'model3'];
          const randomAdType = adTypes[Math.floor(Math.random() * adTypes.length)];
          mixed.push({ type: "ad-placeholder", data: null, adType: randomAdType });
        }

        // Add at least 3 more jobs after the ad
        for (let i = 0; i < minJobsBeforeAd && jobIndex < jobs.length; i++) {
          mixed.push({ type: "job", data: jobs[jobIndex] });
          jobIndex++;
        }
      }
    }

    // Add remaining jobs if any
    while (jobIndex < jobs.length) {
      mixed.push({ type: "job", data: jobs[jobIndex] });
      jobIndex++;
    }

    // Los avisos pagados que no entraron en un hueco van al final: con pocos trabajos, un aviso pago igual se tiene que ver.
    while (adIndex < ads.length) {
      mixed.push({ type: "ad", data: ads[adIndex] });
      adIndex++;
    }

    return mixed;
  };

  return (
    <>
      <Helmet>
        <title>DOAPP — Resolvé lo que necesitás. Ganá haciendo lo que sabés.</title>
        <meta
          name="description"
          content="Changas, oficios y servicios en Argentina: publicá lo que necesitás o encontrá trabajo. Acuerdos por escrito y el pago protegido hasta que se confirma el trabajo."
        />
        <meta property="og:url" content="https://doapparg.com/" />
        <meta property="og:image" content="https://doapparg.com/og-image.png" />
        <meta name="twitter:image" content="https://doapparg.com/og-image.png" />
      </Helmet>
      {/* ── PORTADA PARA VISITANTES (modo claro u oscuro, el que elija la persona) ──
          Pedido del dueño, 2026-12-10: los dos primeros bloques de la portada nueva (el primer pantallazo y «¿Qué necesitás resolver hoy?»), el resto como antes
          (fondo con manchas, cómo funciona, ejemplos, pagos y trabajos) y al final la ventaja de lanzamiento y las preguntas. Se SACARON «Tu tranquilidad es parte
          del acuerdo», «¿Por qué no arreglarlo por WhatsApp?» y el cierre «Tu próxima solución…» (quedan en el historial: commit 1dd3a87). Todo lleva sus dos
          modos: nada de acá fuerza el oscuro (la cabecera y el pie tampoco). */}
      <div className={showVisitor ? 'bg-marca-fondo dark:bg-[#070d1a]' : undefined}>
      {showVisitor && (
        <>
          {/* Animated blobs — fixed so they drift while user scrolls */}
          <div className="fixed inset-0 pointer-events-none overflow-hidden opacity-40 dark:opacity-100" style={{ zIndex: 0 }}>
            <div style={{ position:'absolute', width:'55vw', height:'60vh', top:'5%', left:'-8%', background:'radial-gradient(ellipse at center, rgba(21,144,187,0.22) 0%, transparent 65%)', animation:'blobFloat1 9s ease-in-out infinite', willChange:'transform' }} />
            <div style={{ position:'absolute', width:'50vw', height:'55vh', bottom:'8%', right:'-5%', background:'radial-gradient(ellipse at center, rgba(249,115,22,0.18) 0%, transparent 65%)', animation:'blobFloat2 12s ease-in-out infinite', willChange:'transform' }} />
            <div style={{ position:'absolute', width:'45vw', height:'45vh', top:'40%', left:'28%', background:'radial-gradient(ellipse at center, rgba(99,102,241,0.15) 0%, transparent 65%)', animation:'blobFloat3 10s ease-in-out infinite', willChange:'transform' }} />
          </div>

          {/* Los dos primeros bloques van por encima de las manchas (si no, las manchas se pintan sobre el texto). */}
          <div style={{ position:'relative', zIndex:1 }}>
            <HeroDeLaPortada mensaje={mensaje} />

            <div className="w-full border-t border-slate-200 dark:border-white/10" />
            <QueNecesitasResolver mensaje={mensaje.clave} />
          </div>

          {/* ── SECTION DIVIDER ── */}
          <div className="w-full border-t border-slate-200 dark:border-slate-800/60" style={{ position:'relative', zIndex:1 }} />

          {/* ① How it works — unified tabbed section */}
          <div id="como-funciona" className="px-3 sm:px-4 py-16 sm:py-20 max-w-6xl mx-auto scroll-mt-16 outline-none" style={{ position:'relative', zIndex:1 }}>
            {/* Heading */}
            <div className="text-center mb-10">
              <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white leading-tight">
{t('home.howItWorks')}
              </h2>
            </div>

            {/* Tabs */}
            <div className="flex justify-center mb-8">
              <div className="inline-flex rounded-xl bg-white border border-slate-200 dark:bg-slate-900 dark:border-slate-700 p-1 gap-1">
                <button
                  onClick={() => setHowItWorksTab('client')}
                  className={`px-6 py-2.5 rounded-lg text-sm font-semibold transition-all duration-200 ${
                    howItWorksTab === 'client'
                      ? 'bg-sky-500 text-white shadow-lg shadow-sky-500/30'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {t('home.tabNeedService')}
                </button>
                <button
                  onClick={() => setHowItWorksTab('worker')}
                  className={`px-6 py-2.5 rounded-lg text-sm font-semibold transition-all duration-200 ${
                    howItWorksTab === 'worker'
                      ? 'bg-orange-500 text-white shadow-lg shadow-orange-500/30'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {t('home.tabOfferSkills')}
                </button>
              </div>
            </div>

            {/* Steps */}
            <div className="bg-white shadow-sm dark:shadow-none dark:bg-slate-800 rounded-2xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 transition-colors duration-300">
              {(() => {
                const stepColors = [
                  { bg: 'bg-gradient-to-br from-sky-500 to-sky-600', badge: 'bg-sky-600', arrow: 'text-sky-400' },
                  { bg: 'bg-gradient-to-br from-orange-500 to-orange-600', badge: 'bg-orange-600', arrow: 'text-orange-400' },
                  { bg: 'bg-gradient-to-br from-purple-500 to-purple-600', badge: 'bg-purple-600', arrow: 'text-purple-400' },
                  { bg: 'bg-gradient-to-br from-green-500 to-green-600', badge: 'bg-green-600', arrow: 'text-green-400' },
                ];
                const clientSteps = [
                  { icon: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />, title: t('home.step1Client'), desc: t('home.step1ClientDesc') },
                  { icon: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />, title: t('home.step2Client'), desc: t('home.step2ClientDesc') },
                  { icon: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />, title: t('home.step3Client'), desc: t('home.step3ClientDesc') },
                  { icon: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />, title: t('home.step4Client'), desc: t('home.step4ClientDesc') },
                ];
                const workerSteps = [
                  { icon: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />, title: t('home.step1Worker'), desc: t('home.step1WorkerDesc') },
                  { icon: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />, title: t('home.step2Worker'), desc: t('home.step2WorkerDesc') },
                  { icon: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />, title: t('home.step3Worker'), desc: t('home.step3WorkerDesc') },
                  { icon: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />, title: t('home.step4Worker'), desc: t('home.step4WorkerDesc', { dias: POLITICAS.DIAS_LIBERACION_PAGO, horas: POLITICAS.AUTO_CONFIRMACION_HORAS }) },
                ];
                const steps = howItWorksTab === 'client' ? clientSteps : workerSteps;
                return (
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-6 md:gap-4 overflow-visible pt-4">
                    {steps.map(({ icon, title, desc }, i) => (
                      <div key={i} className="group flex flex-col items-center text-center relative overflow-visible hover:-translate-y-1 transition-transform duration-300">
                        <div className={`w-16 h-16 ${stepColors[i].bg} rounded-2xl flex items-center justify-center shadow-lg mb-4 transition-all duration-300 group-hover:scale-110 group-hover:shadow-xl group-hover:-translate-y-1`}>
                          <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">{icon}</svg>
                        </div>
                        <div className={`absolute -top-2 -left-2 w-8 h-8 ${stepColors[i].badge} rounded-full flex items-center justify-center text-white font-bold text-sm shadow-md z-10`} aria-hidden="true">{i + 1}</div>
                        <h3 className="font-semibold text-slate-900 dark:text-white mb-2"><span className="sr-only">{`${i + 1}. `}</span>{title}</h3>
                        <p className="text-sm text-slate-600 dark:text-slate-400">{desc}</p>
                        {i < steps.length - 1 && (
                          <div className={`hidden md:block absolute top-8 -right-4 ${stepColors[i].arrow}`}>
                            <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24"><path d="M13.025 1l-2.847 2.828 6.176 6.176h-16.354v3.992h16.354l-6.176 6.176 2.847 2.828 10.975-11z" /></svg>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })()}

              {/* CTA below steps */}
              {/* El llamado sigue a la pestaña: quien contrata publica, quien trabaja mira los trabajos (antes los dos mandaban a crear la cuenta). */}
              <div className="mt-10 flex justify-center">
                {/* Los botones son los de la marca (un solo estilo principal y uno secundario: marketing/BRAND_GUIDELINES.md); el destino sigue a la pestaña. */}
                {howItWorksTab === 'client' ? (
                  <Link
                    to="/contracts/create"
                    onClick={() => analytics.portadaCamino('publicar', 'como_funciona', mensaje.clave)}
                    className={ESTILO_BOTON_PRINCIPAL}
                  >
                    {t('portada.queNecesitas.publicar', 'Contar lo que necesito')}
                  </Link>
                ) : (
                  <a
                    href="#trabajos"
                    onClick={(e) => { e.preventDefault(); analytics.portadaCamino('trabajar', 'como_funciona', mensaje.clave); irA('trabajos'); }}
                    className={ESTILO_BOTON_SECUNDARIO}
                  >
                    {t('portada.verTrabajos', 'Ver trabajos disponibles')}
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* ── SECTION DIVIDER ── */}
          <div className="w-full border-t border-slate-200 dark:border-slate-800/60" style={{ position:'relative', zIndex:1 }} />

          {/* ④ Showcase — «Así se ve un trabajo en DoApp» */}
          <div className="relative px-3 sm:px-4 py-20 sm:py-28 overflow-hidden" style={{ zIndex:1 }}>
            <div className="relative max-w-6xl mx-auto">
              <div className="text-center mb-10">
                <span className="inline-block px-4 py-1.5 bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-500/20 dark:text-orange-400 dark:border-orange-500/30 text-xs font-bold uppercase tracking-widest rounded-full border mb-4">
                  {t('home.showcaseBadge', 'Así se ve un trabajo en DoApp')}
                </span>
                <p className="mt-3 text-slate-800 dark:text-slate-200 max-w-lg mx-auto text-lg sm:text-xl font-semibold">
                  {t('home.showcaseSubtitle', 'Publicá lo que necesitás, elegí con quién trabajar.')}
                </p>
                {/* Son ejemplos armados para mostrar la pantalla: se dice, para que nadie los tome por trabajos o personas reales. */}
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">{t('portada.ejemplosIlustrativos', 'Ejemplos ilustrativos: no son trabajos ni personas reales.')}</p>
              </div>
              {/*
                Tres ejemplos y no uno: el único que había era de plomería y
                dejaba la impresión de que la app es para arreglos de casa.
                Ahora hay un oficio presencial, un servicio por hora y uno
                remoto, que es lo que alguien mira para decidir si esto le sirve.
              */}
              <TrabajosDeEjemplo />
            </div>
          </div>

          {/* ── SECTION DIVIDER ── */}
          <div className="w-full border-t border-slate-200 dark:border-slate-800/60" style={{ position:'relative', zIndex:1 }} />

          {/* ⑤ Payment methods — Elegí cómo pagar o cobrar */}
          <div className="relative px-3 sm:px-4 py-14 sm:py-16 overflow-hidden" style={{ zIndex:1 }}>
          <div className="relative max-w-4xl mx-auto">
            <div className="text-center mb-10">
              <span className="inline-block px-4 py-1.5 bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-500/20 dark:text-sky-400 dark:border-sky-500/30 text-xs font-bold uppercase tracking-widest rounded-full border mb-4">
                {t('home.paymentsBadge', 'Pagos seguros')}
              </span>
              <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white leading-tight">
{t('home.paymentsTitle', 'Elegí cómo pagar o cobrar')}
              </h2>
              <p className="mt-3 text-slate-600 dark:text-slate-400 max-w-lg mx-auto text-sm sm:text-base">
                {t('home.paymentsSubtitle', 'Tu dinero queda en garantía hasta que ambas partes confirmen el trabajo. Sin sorpresas.')}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              <div className="group bg-white border border-slate-200 shadow-sm dark:shadow-none dark:bg-slate-800 dark:border-slate-700 rounded-2xl p-6 flex flex-col gap-3 hover:border-sky-500/50 hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300 cursor-default">
                {/* Logo de Mercado Pago (sobre pastilla blanca: sus letras son azul oscuro) */}
                <div className="h-10 self-start rounded-xl bg-white ring-1 ring-slate-200 dark:ring-0 px-3 flex items-center transition-all duration-300 group-hover:scale-105">
                  <img src="/MP_RGB_HANDSHAKE_color_horizontal.svg" alt="Mercado Pago" className="h-6 w-auto" loading="lazy" />
                </div>
                <div>
                  <p className="text-slate-900 dark:text-white font-semibold text-sm">Mercado Pago</p>
                  <p className="text-slate-600 dark:text-slate-400 text-xs mt-1">{t('home.mpDesc', 'Tarjeta, débito o saldo MP. Acreditación en 48 hs.')}</p>
                </div>
                <span className="text-xs font-bold text-sky-800 bg-sky-50 border-sky-200 dark:text-sky-400 dark:bg-sky-500/10 dark:border-sky-500/20 border px-2.5 py-1 rounded-full self-start">{t('home.mpBadge', 'Popular')}</span>
              </div>
              <div className="group bg-white border border-slate-200 shadow-sm dark:shadow-none dark:bg-slate-800 dark:border-slate-700 rounded-2xl p-6 flex flex-col gap-3 hover:border-green-500/50 hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300 cursor-default">
                <div className="w-10 h-10 rounded-xl bg-green-500/10 flex items-center justify-center transition-all duration-300 group-hover:scale-110 group-hover:bg-green-500/20">
                  <svg className="w-5 h-5 text-green-600 dark:text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" /></svg>
                </div>
                <div>
                  <p className="text-slate-900 dark:text-white font-semibold text-sm">{t('home.bankTransfer', 'Transferencia bancaria')}</p>
                  <p className="text-slate-600 dark:text-slate-400 text-xs mt-1">{t('home.bankDesc', 'CVU o CBU. Validación manual por el equipo DoApp.')}</p>
                </div>
                <span className="text-xs font-bold text-green-800 bg-green-50 border-green-200 dark:text-green-400 dark:bg-green-500/10 dark:border-green-500/20 border px-2.5 py-1 rounded-full self-start">{t('home.bankBadge', 'Sin comisión bancaria')}</span>
              </div>
              <div className="group bg-white border border-slate-200 shadow-sm dark:shadow-none dark:bg-slate-800 dark:border-slate-700 rounded-2xl p-6 flex flex-col gap-3 hover:border-orange-500/50 hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300 cursor-default">
                {/* Logo de Binance */}
                <div className="h-10 self-start rounded-xl bg-white ring-1 ring-slate-200 dark:ring-0 px-3 flex items-center gap-1.5 transition-all duration-300 group-hover:scale-105">
                  <img src="/binance-mark.png" alt="" aria-hidden="true" className="h-5 w-5" loading="lazy" />
                  <span className="text-sm font-bold tracking-wide text-[#F3BA2F]" aria-label="Binance">BINANCE</span>
                </div>
                <div>
                  <p className="text-slate-900 dark:text-white font-semibold text-sm">Cripto (USDT/BTC)</p>
                  <p className="text-slate-600 dark:text-slate-400 text-xs mt-1">{t('home.cryptoDesc', 'Pagos descentralizados. Próximamente.')}</p>
                </div>
                <span className="text-xs font-bold text-orange-800 bg-orange-50 border-orange-200 dark:text-orange-400 dark:bg-orange-500/10 dark:border-orange-500/20 border px-2.5 py-1 rounded-full self-start">{t('home.comingSoon', 'Próximamente')}</span>
              </div>
            </div>
          </div>
          </div>
        </>
      )}

      {/* Authenticated hero */}
      {user && (
        <div className="px-3 sm:px-4 py-8 sm:py-12 text-center">
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold tracking-tight text-gray-900 dark:text-white px-2">
            {isLoading ? t('common.loading') : t('home.welcomeBack', { name: user.name })}
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-gray-600 dark:text-slate-400 px-2">
            {t('home.welcomeSubtitle')}
          </p>
        </div>
      )}

      {/* Search Bar + Jobs */}
      <div className="w-full px-3 sm:px-4 pb-20 sm:pb-28" style={showVisitor ? { position:'relative', zIndex:1 } : undefined}>
        {/* Search Bar — solo para usuarios no logueados */}
        {!user && (
          <div id="trabajos" className="mt-8 sm:mt-12 max-w-4xl mx-auto px-2 scroll-mt-20 outline-none" data-onboarding="search">
            <SearchBar
              onSearch={handleSearch}
              onSearchChange={handleSearchChange}
            />
          </div>
        )}

        {/* Trabajos disponibles: DEBAJO del buscador (pedido del dueño, 2026-11-13). Solo cuando se buscan trabajos; si se buscan perfiles, salen los perfiles. */}
        {showVisitor && searchType === 'jobs' && (
          <div className="px-3 sm:px-4 pt-10 pb-16 sm:pb-20 max-w-6xl mx-auto" style={{ position:'relative', zIndex:1 }}>
            <div className="flex items-end justify-between mb-8">
              <div>
                <span className="inline-block px-4 py-1.5 bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-500/20 dark:text-sky-400 dark:border-sky-500/30 text-xs font-bold uppercase tracking-widest rounded-full border mb-3">
                  {t('home.rightNow', 'En este momento')}
                </span>
                <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white leading-tight">
{t('home.availableJobs')}
                </h2>
              </div>
              <Link
                to="/sitemap"
                className="hidden sm:inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-marca-accion hover:bg-marca-accion-hover text-marca-noche text-sm font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-marca-cielo-texto dark:focus-visible:ring-marca-cielo"
              >
                {t('home.seeAll', 'Ver todos')}
              </Link>
            </div>
            {jobsLoading ? (
              <div className="flex justify-center py-16">
                <div className="h-12 w-12 animate-spin rounded-full border-4 border-solid border-sky-500 border-t-transparent" />
              </div>
            ) : jobs.length === 0 ? (
              <div className="text-center py-16">
                <Briefcase className="h-16 w-16 text-slate-300 dark:text-slate-700 mx-auto mb-4" />
<p className="text-slate-600 dark:text-slate-400">{t('home.noJobsYet')}</p>
              </div>
            ) : (
              <>
                <div className="grid gap-5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                  {jobs.slice(0, 6).map((job, i) => (
                    <Link
                      key={`visitor-job-${job.id}`}
                      to={`/jobs/${job.id}`}
                      className="group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800/80 p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-sky-400 dark:hover:border-sky-500/60 hover:shadow-xl hover:shadow-sky-100 dark:hover:shadow-sky-900/30"
                    >
                      <ImagenDelTrabajo trabajo={job} prioridad={i < 3} className="-mx-5 -mt-5 mb-4 h-36" />
                      <div className="absolute right-4 top-4 rounded-full bg-sky-500 px-3 py-1 text-sm font-bold text-white shadow-lg shadow-sky-500/30">
                        {precioParaMostrar(job as any)}
                      </div>
                      <h3 className="mb-1 pr-20 text-base font-bold text-slate-900 dark:text-white group-hover:text-sky-700 dark:group-hover:text-sky-400 transition-colors">
                        {job.title}
                      </h3>
                      {job.client && typeof job.client === 'object' && (
                        <div className="mb-2 flex items-center gap-1 text-amber-400">
                          <Star className="h-3.5 w-3.5 fill-current" />
                          <span className="text-xs text-slate-600 dark:text-slate-400">
{(typeof job.client.rating === 'number' ? job.client.rating : parseFloat(job.client.rating as any) || 0).toFixed(1)}
                          </span>
                        </div>
                      )}
                      <p className="mb-4 line-clamp-2 text-sm text-slate-600 dark:text-slate-400">{job.summary}</p>
<div className="mt-auto space-y-1.5 border-t border-slate-200 dark:border-slate-700 pt-3">
<div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                          <MapPin className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
                          <span className="truncate">{[job.neighborhood, job.location, 'Argentina'].filter(Boolean).join(', ')}</span>
                        </div>
                        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
<Calendar className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
                          <span>{new Date(job.startDate).toLocaleDateString('es-AR')}</span>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
                <div className="mt-8 text-center sm:hidden">
                  <Link
                    to="/sitemap"
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-marca-accion hover:bg-marca-accion-hover text-marca-noche text-sm font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-marca-cielo-texto dark:focus-visible:ring-marca-cielo"
                  >
                    {t('home.seeAllJobs', 'Ver todos los trabajos')}
                  </Link>
                </div>
              </>
            )}
          </div>
        )}

        {/* Trabajo en Proceso - Only show for authenticated users */}
        {user && <WorkInProgress />}

        {/* Mis Publicaciones */}
        {user && myJobs.length > 0 && (
          <div className="mt-10 sm:mt-16 px-2">
            <div className="flex items-center justify-between mb-6 sm:mb-8">
              <h2 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white">
                {t('home.myPublications')}
              </h2>
              <Link
                to="/my-jobs"
                className="text-xs sm:text-sm text-sky-600 hover:text-sky-700 font-semibold whitespace-nowrap"
              >
                {t('home.seeAll')} ({myJobs.length})
              </Link>
            </div>
            <div className="grid gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
              {myJobs.slice(0, 3).map((job) => (
                <Link
                  key={`my-job-${job.id}`}
                  to={`/jobs/${job.id}`}
                  className="spotlight-card group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border-2 border-orange-400 dark:border-orange-500 bg-gradient-to-br from-orange-50 to-orange-100 dark:from-orange-900/20 dark:to-orange-800/20 p-6 shadow-md transition-all duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-orange-500/20"
                  style={{ '--spotlight-color': 'rgba(249, 115, 22, 0.6)' } as React.CSSProperties}
                  onMouseMove={handleSpotlightMove}
                  onMouseLeave={handleSpotlightLeave}
                >
                  <ImagenDelTrabajo trabajo={job} className="-mx-6 -mt-6 mb-4 h-32" />

                  {/* Badge de estado */}
                  <div className="absolute top-4 left-4 z-10">
                    <span className="px-3 py-1 text-xs font-bold bg-orange-500 text-white rounded-full">
                      {t('home.yourJob', 'YOUR JOB')}
                    </span>
                  </div>

                  {/* Precio */}
                  <div className="absolute right-4 top-4 rounded-full bg-gradient-to-r from-orange-500 to-orange-600 px-3 py-1 text-sm font-bold text-white shadow-lg">
                    {precioParaMostrar(job as any)}
                  </div>

                  {/* Título */}
                  <h3 className="mb-2 pr-20 text-lg font-bold text-orange-900 dark:text-orange-100 group-hover:text-orange-700">
                    {job.title}
                  </h3>

                  {/* Resumen */}
                  <p className="mb-4 line-clamp-2 text-sm text-orange-800 dark:text-orange-200">
                    {job.summary}
                  </p>

                  {/* Estado */}
                  <div className="mt-auto pt-4 border-t border-orange-200 dark:border-orange-700">
                    <span className={`inline-block px-3 py-1 text-xs font-semibold rounded-full ${
                      job.status === 'open' ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300' :
                      job.status === 'draft' ? 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300' :
                      job.status === 'pending_payment' ? 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300' :
                      'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300'
                    }`}>
                      {job.status === 'open' ? `✓ ${t('jobs.status.open')}` :
                       job.status === 'draft' ? `📝 ${t('jobs.status.draft')}` :
                       job.status === 'pending_payment' ? `⏳ ${t('jobs.status.pending_payment')}` :
                       // Cualquier otro estado (en curso, completado, en revisión, pausado…) en español: antes salía el valor de la base («in_progress»).
                       estadoDePublicacion(job).etiqueta}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Search bar para usuarios logueados — siempre visible, ARRIBA de los resultados (de trabajos y de perfiles) */}
        {user && (
          <div id="trabajos" className="mt-8 px-2 scroll-mt-20 outline-none" data-onboarding="search">
            <SearchBar
              onSearch={handleSearch}
              onSearchChange={handleSearchChange}
            />
          </div>
        )}

        {/* Lista de usuarios (cuando se busca usuarios) */}
        {searchType === 'users' && (
          <div key="users-section" className="mt-10 sm:mt-16 px-2 animate-fadeInUp">
            <div className="flex items-center justify-between mb-6 sm:mb-8">
              <h2 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white">
                {t('home.profilesTab')}
              </h2>
            </div>

            {busquedaCorregida && !jobsLoading && users.length > 0 && (
              <p className="-mt-3 mb-5 text-sm text-gray-600 dark:text-slate-300" data-testid="busqueda-corregida">
                {t('home.searchCorrected', 'Mostramos resultados para «{{texto}}».', { texto: busquedaCorregida })}
              </p>
            )}

            {ordenDePerfiles && !jobsLoading && users.length > 0 && (
              <p className="-mt-3 mb-5 text-sm text-gray-600 dark:text-slate-300" data-testid="orden-de-los-perfiles">
                {textoDelOrden(ordenDePerfiles)}
              </p>
            )}

            {jobsLoading ? (
              <div className="flex justify-center py-12">
                <div className="h-12 w-12 animate-spin rounded-full border-4 border-solid border-sky-500 border-t-transparent"></div>
              </div>
            ) : users.length === 0 ? (
              <div className="text-center py-12">
                <p className="text-gray-500 dark:text-slate-400" data-testid="sin-perfiles">
                  {t('home.noProfilesFound', 'No encontramos perfiles con esos filtros. Probá con menos filtros o con otra zona.')}
                </p>
              </div>
            ) : (
              <ul className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" data-testid="lista-de-perfiles">
                {users.map((u) => <TarjetaDePerfil key={`user-${u.id}`} u={u} />)}
              </ul>
            )}
          </div>
        )}

        {/* Categories sitemap — visitor only, jobs > 3 */}
        {showVisitor && searchType === 'jobs' && jobs.length > 3 && (
          <div className="mt-10 sm:mt-16 px-2">
            <div className="text-center mb-6">
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
{t('home.categoriesSection', 'Explore by category')}
              </h2>
              <p className="mt-2 text-slate-600 dark:text-slate-400 text-sm">
{t('home.exploreByCat', 'Find available jobs in the category you need')}
              </p>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-3">
              {JOB_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => handleSearch({ query: '', location: '', category: cat.id, tags: [], sortBy: 'date', searchType: 'jobs' })}
                  className="flex flex-col items-center gap-2 p-3 sm:p-4 rounded-2xl bg-white border border-slate-200 dark:bg-slate-800/70 dark:border-slate-700 hover:border-sky-400 dark:hover:border-sky-500/60 hover:bg-sky-50 dark:hover:bg-sky-900/20 hover:scale-105 active:scale-95 transition-all duration-200 cursor-pointer group shadow-sm dark:shadow-none"
                >
                  <span className="text-2xl sm:text-3xl">{cat.icon}</span>
                  <span className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 group-hover:text-sky-700 dark:group-hover:text-sky-300 font-medium text-center leading-tight">{t(cat.labelKey, cat.label)}</span>
                </button>
              ))}
            </div>
          </div>
        )}



        {/* Trabajos para vos: carrusel infinito según tus intereses y la cercanía (pedido del dueño, 2026-12-10). Va ARRIBA de «Trabajos Disponibles», no adentro:
            la prueba de QA (2026-12-11) lo encontró debajo del título de la lista general y se leía como parte de ella. */}
        {user && searchType === 'jobs' && (user.role === 'doer' || user.role === 'both') && (
          <div key="trabajos-para-vos" className="px-2">
            <TrabajosParaVos />
          </div>
        )}

        {/* Lista de trabajos disponibles */}
        {user && searchType === 'jobs' && (
          <div key="jobs-section" id="trabajos-disponibles" className="mt-8 sm:mt-10 px-2 animate-fadeInUp" data-onboarding="jobs-list">
            <div className="flex items-center justify-between mb-4 sm:mb-6">
              <h2 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white" data-onboarding="jobs-list-title">
                {t('home.availableJobs')}
              </h2>
            </div>

            {/* Las publicaciones propias que todavía no se ven acá (sin pagar, en revisión…): qué son y qué sigue */}
            <MisPublicacionesSinPublicar />

            {/* Para mí: mis rubros y mi zona (solo quien ofrece servicios y los cargó) */}
            {(user.role === 'doer' || user.role === 'both') && <ParaMi perfil={user as any} activo={paraMi} onCambiar={setParaMi} />}

            {/* Perfiles que pagaron días de promoción (siempre con la marca «Promocionado») */}
            <PerfilesDestacados excluirId={user.id} />

            {jobsLoading ? (
              <div className="flex justify-center py-12">
                <div className="h-12 w-12 animate-spin rounded-full border-4 border-solid border-sky-500 border-t-transparent"></div>
              </div>
            ) : jobs.length === 0 ? (
              <>
              <div className="text-center py-12 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-8">
                <Briefcase className="h-16 w-16 text-slate-300 dark:text-slate-600 mx-auto mb-4" />
                <h3 className="text-xl font-semibold text-slate-900 dark:text-white mb-2">
                  {t('home.beFirstToPublish', 'Be the first to publish!')}
                </h3>
                <p className="text-slate-600 dark:text-slate-400 max-w-md mx-auto mb-6">
                  {t('home.noJobsYetDesc', 'Be the first to offer your services or post what you need.')}
                </p>
                {user ? (
                  <Link
                    to="/contracts/create"
                    className="inline-flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 text-white rounded-xl font-medium transition-all shadow-sm"
                  >
                    <Plus className="w-5 h-5" />
                    {t('home.publishFirstJob', 'Publish first job')}
                  </Link>
                ) : (
                  <Link
                    to="/register"
                    className="inline-flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-sky-500 to-sky-600 hover:from-sky-600 hover:to-sky-700 text-white rounded-xl font-medium transition-all shadow-sm"
                  >
                    {t('home.registerToPublish', 'Sign up to publish')}
                  </Link>
                )}
              </div>
              {ads.length > 0 && (
                <div className="mt-6 grid gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 auto-rows-[minmax(200px,auto)] grid-flow-dense">
                  {ads.map((ad) => <Advertisement key={`ad-${ad.id}`} ad={ad} onImpression={recordImpression} onClick={recordClick} />)}
                </div>
              )}
              </>
            ) : (
              <div className="grid gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 auto-rows-[minmax(200px,auto)] grid-flow-dense">
                {getMixedContent().map((item, index) => {
                  if (item.type === "ad") {
                    return (
                      <Advertisement
                        key={`ad-${item.data.id}`}
                        ad={item.data}
                        onImpression={recordImpression}
                        onClick={recordClick}
                      />
                    );
                  }

                  if (item.type === "ad-placeholder") {
                    return (
                      <AdPlaceholder
                        key={`ad-placeholder-${index}`}
                        adType={item.adType as any}
                      />
                    );
                  }

                  const job = item.data;
                  return (
                    <Link
                      key={`job-${job.id}`}
                      to={`/jobs/${job.id}`}
                      className="spotlight-card group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 p-6 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-sky-400 dark:hover:border-sky-500/60 hover:shadow-xl hover:shadow-sky-100 dark:hover:shadow-sky-900/30"
                      onMouseMove={handleSpotlightMove}
                      onMouseLeave={handleSpotlightLeave}
                    >
                      <ImagenDelTrabajo trabajo={job} prioridad={index < 3} className="-mx-6 -mt-6 mb-4 h-36" />

                      {/* Precio */}
                      <div className="absolute right-4 top-4 rounded-full bg-sky-500 px-3 py-1 text-sm font-bold text-white shadow-lg shadow-sky-500/30">
                        {precioParaMostrar(job as any)}
                      </div>

                      {/* Título */}
                      <h3 className="mb-2 pr-20 text-lg font-bold text-slate-900 dark:text-white group-hover:text-sky-600">
                        {job.title}
                      </h3>

                      {/* Rating del cliente */}
                      {job.client && (
                        <div className="mb-3 flex items-center gap-1 text-amber-500">
                          <Star className="h-4 w-4 fill-current" />
                          <span className="ml-1 text-xs text-slate-600 dark:text-slate-400">
                            {(typeof job.client.rating === 'number' ? job.client.rating : parseFloat(job.client.rating) || 0).toFixed(1)} (
                            {job.client.reviewsCount || 0})
                          </span>
                        </div>
                      )}

                      {/* Resumen */}
                      <p className="mb-4 line-clamp-2 text-sm text-slate-600 dark:text-slate-400">
                        {job.summary}
                      </p>

                      {/* Detalles */}
                      <div className="mt-auto space-y-2 border-t border-slate-100 dark:border-slate-700 pt-4">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <MapPin className="h-4 w-4 text-slate-400" />
                          <span className="truncate">{[job.addressStreet, job.neighborhood, job.postalCode ? `CP ${job.postalCode}` : null, job.location, 'Argentina'].filter(Boolean).join(', ')}</span>
                        </div>
                        <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
                          <div className="flex items-center gap-1">
                            <Calendar className="h-4 w-4 text-slate-400" />
                            <span>
                              {new Date(job.startDate).toLocaleDateString(
                                "es-AR",
                              )}
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            <Clock className="h-4 w-4 text-slate-400" />
                            <span>
                              {new Date(job.startDate).toLocaleTimeString(
                                "es-AR",
                                {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                },
                              )}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Hover Button */}
                      <div className="absolute inset-x-0 bottom-0 translate-y-full bg-gradient-to-r from-sky-500 to-sky-600 py-3 text-center text-sm font-semibold text-white transition-transform group-hover:translate-y-0">
                        {t('common.viewDetails')}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>{/* end Search+Jobs wrapper */}

      {/* Después de mostrar qué es DOAPP y los trabajos: las dudas (pedido del dueño, 2026-12-10: se sacan «Tu tranquilidad…», «¿Por qué no arreglarlo por WhatsApp?» y el cierre, y la oferta de lanzamiento queda SOLO en el aviso «Estás en la beta de DOAPP»). */}
      {showVisitor && (
        <div style={{ position: 'relative', zIndex: 1 }}>
          <div className="w-full border-t border-slate-200 dark:border-white/10" />
          <PreguntasFrecuentes />
        </div>
      )}
      </div>{/* end unified dark/light wrapper */}
    </>
  );
}
