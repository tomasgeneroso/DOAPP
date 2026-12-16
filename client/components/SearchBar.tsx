import { useState, useRef, useEffect } from "react";
import Pestanas from './ui/Pestanas';
import { useTranslation } from "react-i18next";
import { Search, MapPin, Tag, X, SlidersHorizontal, Briefcase, Users, Loader2, LocateFixed } from "lucide-react";
import { useMiUbicacion } from "../hooks/useMiUbicacion";
import { useAuth } from "../hooks/useAuth";
import { diaArgentino } from "../../shared/fechas/zonaArgentina";
import { AYUDA_DEL_ORDEN_DE_PERFILES, avisoDeCercaniaDeTrabajos, puntoQueSeUsa, textoDeUbicacion } from "../../shared/busqueda/enLaPantalla";
import { JOB_CATEGORIES } from "../../shared/constants/categories";
import { ROTULO_ACEPTA_CONTRAOFERTAS } from "../../shared/jobs/precioDelLugar";
import { searchLocations } from "../../shared/constants/locations";
import { useMapboxGeocoding, hasMapboxToken } from "../hooks/useMapboxGeocoding";
import analytics from "../utils/analytics";
import { useLocation, useNavigate } from "react-router-dom";
import { busquedaDeLaDireccion } from "../utils/buscarPerfiles";
import { etiquetaBuscada, rutaDeEtiqueta } from "../../shared/etiquetas";

interface SearchBarProps {
  onSearch: (filters: SearchFilters) => void;
  onSearchChange?: (filters: SearchFilters) => void;
}

export interface SearchFilters {
  query: string;
  location: string;
  category: string;
  tags: string[];
  minBudget?: number;
  maxBudget?: number;
  /** Spec 008: solo las publicaciones que aceptan contraofertas (con otro monto o con una cotización). */
  aceptaContraofertas?: boolean;
  sortBy?: 'date' | 'budget-asc' | 'budget-desc' | 'proximity';
  searchType?: 'jobs' | 'users';
  // Solo para la búsqueda de perfiles (pedido del dueño, 2026-11-12: los filtros van en la barra).
  userRole?: 'all' | 'worker' | 'client';
  userRubro?: string;
  userMinRating?: number;
  /** Dónde está quien busca (aproximado, ~1 km): ordena los perfiles y los trabajos «más cercanos». No se guarda. */
  cerca?: { lat: number; lng: number };
  /** Cuánto quiere gastar, en pesos: ordena los perfiles (primero los que suelen cobrar dentro de eso). */
  presupuestoDePerfil?: number;
  /** El día que lo necesita (`AAAA-MM-DD`): ordena los perfiles (primero quienes atienden ese día). */
  disponibleEl?: string;
  /** La persona tocó «Buscar» o Enter (y no es la búsqueda en vivo mientras escribe): solo entonces se guarda el texto buscado (Política de privacidad 1.8). */
  confirmada?: boolean;
}

type PerfilBuscado = NonNullable<SearchFilters['userRole']>;

export default function SearchBar({ onSearch, onSearchChange }: SearchBarProps) {
  const irA = useNavigate();
  const { t } = useTranslation();
  // La dirección puede abrir el buscador ya en «Perfiles» y con un rubro (`/?buscar=perfiles&rubro=limpieza`): la portada lo usa en lugar de una página aparte.
  const { search: direccion } = useLocation();
  const pedidaPorLaDireccion = busquedaDeLaDireccion(direccion);
  const [query, setQuery] = useState("");
  const [location, setLocation] = useState("");
  const [category, setCategory] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [minBudget, setMinBudget] = useState<string>("");
  const [maxBudget, setMaxBudget] = useState<string>("");
  const [aceptaContraofertas, setAceptaContraofertas] = useState(false);
  const [sortBy, setSortBy] = useState<SearchFilters['sortBy']>('date');
  const [searchType, setSearchType] = useState<'jobs' | 'users'>(pedidaPorLaDireccion.perfiles ? 'users' : 'jobs');
  const [userRole, setUserRole] = useState<PerfilBuscado>('all');
  const [userRubro, setUserRubro] = useState(pedidaPorLaDireccion.rubro);
  const [userMinRating, setUserMinRating] = useState("");
  const [userLocation, setUserLocation] = useState("");
  // Para ordenar por cercanía, presupuesto y disponibilidad (solo ordenan, no filtran): ver `shared/busqueda/ajuste.ts`.
  const miUbicacion = useMiUbicacion();
  // Si el aparato no da la ubicación, se mide desde la dirección del perfil (pedido del dueño, 2026-12-10) y se dice.
  const { user: miCuenta } = useAuth();
  const { punto: medirDesde, delPerfil: midePorElPerfil } = puntoQueSeUsa(miUbicacion.punto, miUbicacion.estado, miCuenta);
  const [presupuestoDePerfil, setPresupuestoDePerfil] = useState("");
  const [disponibleEl, setDisponibleEl] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [locationSuggestions, setLocationSuggestions] = useState<ReturnType<typeof searchLocations>>([]);
  const [showLocationSuggestions, setShowLocationSuggestions] = useState(false);
  const [showQueryLocationSuggestions, setShowQueryLocationSuggestions] = useState(false);
  const [queryLocationSuggestions, setQueryLocationSuggestions] = useState<ReturnType<typeof searchLocations>>([]);
  const useMapbox = hasMapboxToken();
  const locationMapbox = useMapboxGeocoding();
  const queryMapbox = useMapboxGeocoding();
  const locationInputRef = useRef<HTMLInputElement>(null);
  const queryInputRef = useRef<HTMLInputElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);
  const querySuggestionsRef = useRef<HTMLDivElement>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Los filtros de la búsqueda que se mandó sin esperar al tocar una pestaña, para no repetirla con la espera. */
  const busquedaYaEnviada = useRef<string | null>(null);

  // Si la dirección cambia estando ya en el inicio (otro rubro de la portada), el buscador la sigue.
  useEffect(() => {
    const pedida = busquedaDeLaDireccion(direccion);
    if (!pedida.perfiles) return;
    setSearchType('users');
    setUserRubro(pedida.rubro);
  }, [direccion]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        suggestionsRef.current &&
        !suggestionsRef.current.contains(event.target as Node) &&
        locationInputRef.current &&
        !locationInputRef.current.contains(event.target as Node)
      ) {
        setShowLocationSuggestions(false);
      }

      if (
        querySuggestionsRef.current &&
        !querySuggestionsRef.current.contains(event.target as Node) &&
        queryInputRef.current &&
        !queryInputRef.current.contains(event.target as Node)
      ) {
        setShowQueryLocationSuggestions(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  // Lo que se manda a la pantalla: en perfiles, la ubicación es la de los filtros de perfiles (no se mezcla con la de trabajos).
  const armarFiltros = (): SearchFilters => ({
    query,
    location: searchType === 'users' ? userLocation : location,
    category,
    tags,
    minBudget: minBudget ? parseFloat(minBudget) : undefined,
    maxBudget: maxBudget ? parseFloat(maxBudget) : undefined,
    aceptaContraofertas: aceptaContraofertas || undefined,
    sortBy,
    searchType,
    userRole,
    userRubro: userRubro || undefined,
    userMinRating: userMinRating ? parseFloat(userMinRating) : undefined,
    cerca: medirDesde ?? undefined,
    presupuestoDePerfil: presupuestoDePerfil && Number(presupuestoDePerfil) > 0 ? Number(presupuestoDePerfil) : undefined,
    disponibleEl: disponibleEl || undefined,
  });

  // Trigger real-time search with debounce
  const triggerRealTimeSearch = () => {
    if (!onSearchChange) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      const filtros = armarFiltros();
      // Al cambiar de pestaña la búsqueda ya salió sin esperar (onCambiar); el cambio de tipo vuelve a disparar este efecto y
      // pedía lo mismo otra vez ~500 ms después (regresión 006, observación C). Si los filtros son los que ya se pidieron, no se repite.
      const yaPedida = busquedaYaEnviada.current;
      busquedaYaEnviada.current = null;
      if (yaPedida !== null && yaPedida === JSON.stringify(filtros)) return;
      onSearchChange(filtros);
    }, 500); // 500ms debounce
  };

  const handleQueryChange = (value: string) => {
    setQuery(value);

    if (searchType === 'users') {
      setShowQueryLocationSuggestions(false);
      queryMapbox.clear();
      return;
    }

    if (value.length >= 2) {
      const parts = value.split(',');
      const lastPart = parts[parts.length - 1].trim();
      const words = value.trim().split(/\s+/);
      const lastWord = words[words.length - 1];
      const searchTerm = lastPart.length > lastWord.length ? lastPart : lastWord;

      if (searchTerm.length >= 2) {
        if (useMapbox) {
          queryMapbox.search(searchTerm);
          setShowQueryLocationSuggestions(true);
        } else {
          const staticSugs = searchLocations(searchTerm, 8);
          if (staticSugs.length > 0) {
            setQueryLocationSuggestions(staticSugs);
            setShowQueryLocationSuggestions(true);
          } else {
            setShowQueryLocationSuggestions(false);
          }
        }
      } else {
        setShowQueryLocationSuggestions(false);
        queryMapbox.clear();
      }
    } else {
      setShowQueryLocationSuggestions(false);
      queryMapbox.clear();
    }
  };

  const handleSelectQueryLocation = (locationValue: string) => {
    const locationLabel = useMapbox
      ? queryMapbox.features.find((f) => f.place_name === locationValue)?.place_name ?? locationValue
      : queryLocationSuggestions.find((s) => s.value === locationValue)?.label ?? locationValue;

    const currentQuery = query.trim();
    let newQuery = currentQuery;

    if (currentQuery.includes(',')) {
      const parts = currentQuery.split(',');
      parts[parts.length - 1] = '';
      newQuery = parts.join(',').trim();
      newQuery = newQuery ? `${newQuery}, ${locationLabel}` : locationLabel;
    } else {
      const words = currentQuery.split(/\s+/);
      if (words.length > 1) {
        words[words.length - 1] = '';
        newQuery = `${words.join(' ').trim()} en ${locationLabel}`;
      } else {
        newQuery = locationLabel;
      }
    }

    setQuery(newQuery);
    setLocation(locationValue);
    setShowQueryLocationSuggestions(false);
    queryMapbox.clear();
  };

  const handleLocationChange = (value: string) => {
    setLocation(value);
    if (value.length >= 2) {
      if (useMapbox) {
        locationMapbox.search(value);
        setShowLocationSuggestions(true);
      } else {
        const suggestions = searchLocations(value);
        setLocationSuggestions(suggestions);
        setShowLocationSuggestions(suggestions.length > 0);
      }
    } else {
      locationMapbox.clear();
      setLocationSuggestions([]);
      setShowLocationSuggestions(false);
    }
  };

  const handleCategoryChange = (value: string) => {
    setCategory(value);
    if (value) analytics.filterApply('category', value, 'search_bar');
  };

  // Trigger search whenever filters change
  useEffect(() => {
    triggerRealTimeSearch();
  }, [query, location, category, tags, minBudget, maxBudget, aceptaContraofertas, sortBy, searchType, userRole, userRubro, userMinRating, userLocation, medirDesde?.lat, medirDesde?.lng, presupuestoDePerfil, disponibleEl]);

  const handleSelectLocation = (locationValue: string) => {
    setLocation(locationValue);
    setShowLocationSuggestions(false);
    locationMapbox.clear();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setShowLocationSuggestions(false);
    // «#plomería» lleva a todo lo que usa esa etiqueta (trabajos, publicaciones y artículos) y a las relacionadas.
    const etiqueta = etiquetaBuscada(query);
    if (etiqueta) {
      irA(rutaDeEtiqueta(etiqueta));
      return;
    }
    analytics.jobSearch(query, { category, location });
    if (location) analytics.filterApply('location', location, 'search_bar');
    if (category) analytics.filterApply('category', category, 'search_bar');
    // Solo la búsqueda que la persona confirma guarda su texto; la que se hace sola mientras escribe («elec», «elect»…) no.
    onSearch({ ...armarFiltros(), confirmada: true });
  };

  const handleClear = () => {
    setQuery("");
    setLocation("");
    setCategory("");
    setTags([]);
    setMinBudget("");
    setMaxBudget("");
    setAceptaContraofertas(false);
    setSortBy('date');
    setSearchType('jobs');
    setUserRole('all');
    setUserRubro("");
    setUserMinRating("");
    setUserLocation("");
    setPresupuestoDePerfil("");
    setDisponibleEl("");
    miUbicacion.quitar();
    setLocationSuggestions([]);
    setShowLocationSuggestions(false);
    setQueryLocationSuggestions([]);
    setShowQueryLocationSuggestions(false);
    onSearch({
      query: "",
      location: "",
      category: "",
      tags: [],
      minBudget: undefined,
      maxBudget: undefined,
      sortBy: 'date',
      searchType: 'jobs',
      userRole: 'all',
    });
  };

  const toggleTag = (tag: string) => {
    if (tags.includes(tag)) {
      setTags(tags.filter((t) => t !== tag));
    } else {
      setTags([...tags, tag]);
    }
  };

  const hasActiveFilters = location || category || tags.length > 0 || minBudget || maxBudget || aceptaContraofertas || sortBy !== 'date';
  const hayFiltrosDePerfiles = userRole !== 'all' || !!userRubro || !!userMinRating || !!userLocation.trim() || !!medirDesde || !!presupuestoDePerfil || !!disponibleEl;
  const limpiarFiltrosDePerfiles = () => {
    setUserRole('all');
    setUserRubro("");
    setUserMinRating("");
    setUserLocation("");
    setPresupuestoDePerfil("");
    setDisponibleEl("");
    miUbicacion.quitar();
  };
  const avisoDeUbicacion = midePorElPerfil
    ? `${textoDeUbicacion(miUbicacion.estado) ?? ''} Ordenamos por cercanía a la dirección de tu perfil (aproximada).`.trim()
    : textoDeUbicacion(miUbicacion.estado);
  const campoDePerfil = "w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-sky-500 focus:border-transparent";

  return (
    <div className="w-full">
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Search Type Toggle */}
        <div className="flex items-center gap-2 mb-1.5">
          <span className="text-xs text-slate-600 dark:text-slate-400 font-medium">{t('home.searchLabel')}</span>
          <Pestanas
            tamano="compacto"
            className="w-fit"
            ariaLabel="Qué buscar"
            valor={searchType}
            onCambiar={(id) => {
              setSearchType(id);
              analytics.filterApply('search_type', id, 'search_bar');
              // La pestaña, el título y el estado de la lista cambian juntos: antes el panel seguía diciendo «Trabajos
              // Disponibles» hasta tocar «Buscar» (informe UX 2026-12-05, hallazgo 6). Se avisa sin esperar el debounce.
              if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
              const filtros = { ...armarFiltros(), searchType: id, location: id === 'users' ? userLocation : location };
              busquedaYaEnviada.current = JSON.stringify(filtros);
              onSearch(filtros);
            }}
            opciones={[
              { id: 'jobs' as const, texto: t('home.jobsTab'), icono: <Briefcase className="h-3.5 w-3.5" />, titulo: t('search.jobsTooltip', 'Search available jobs by category, location or description') },
              { id: 'users' as const, texto: t('home.profilesTab'), icono: <Users className="h-3.5 w-3.5 shrink-0" />, titulo: t('search.usersTooltip', 'Search professionals by username or skills') },
            ]}
          />
        </div>

        {/* Main Search Bar */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              ref={queryInputRef}
              type="text"
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
              onFocus={() => {
                if (queryLocationSuggestions.length > 0) setShowQueryLocationSuggestions(true);
              }}
              placeholder={searchType === 'users' ? t('home.searchUsers') : t('home.searchByTitle')}
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-sky-500 focus:border-transparent"
            />
            {showQueryLocationSuggestions && (useMapbox ? queryMapbox.features.length > 0 : queryLocationSuggestions.length > 0) && (
              <div
                ref={querySuggestionsRef}
                className="absolute z-20 top-full left-0 right-0 mt-1 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-lg overflow-hidden"
              >
                {useMapbox
                  ? queryMapbox.features.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => handleSelectQueryLocation(f.place_name)}
                        className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-left text-slate-700 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-700 transition-colors"
                      >
                        <MapPin className="h-4 w-4 text-slate-400 flex-shrink-0" />
                        {f.place_name}
                      </button>
                    ))
                  : queryLocationSuggestions.map((s) => (
                      <button
                        key={s.value}
                        type="button"
                        onClick={() => handleSelectQueryLocation(s.value)}
                        className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-left text-slate-700 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-700 transition-colors"
                      >
                        <MapPin className="h-4 w-4 text-slate-400 flex-shrink-0" />
                        {s.label}
                      </button>
                    ))
                }
              </div>
            )}
          </div>

          {/* Only show filters button for jobs search */}
          {searchType === 'jobs' && (
            <button
              type="button"
              onClick={() => setShowFilters(!showFilters)}
              className={`flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg border transition-colors ${
                showFilters || hasActiveFilters
                  ? "border-sky-500 bg-sky-50 dark:bg-sky-900/20 text-sky-600 dark:text-sky-400"
                  : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700"
              }`}
              title={t('search.filtersTooltip', 'Filter by location, category, budget and more options')}
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span className="hidden sm:inline text-xs font-medium">{t('jobs.filters')}</span>
              {hasActiveFilters && (
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-sky-500 text-xs text-white">
                  {(location ? 1 : 0) + (category ? 1 : 0) + tags.length + (minBudget ? 1 : 0) + (maxBudget ? 1 : 0) + (aceptaContraofertas ? 1 : 0) + (sortBy !== 'date' ? 1 : 0)}
                </span>
              )}
            </button>
          )}

          <button
            type="submit"
            className="px-4 py-2 text-sm rounded-lg bg-sky-500 text-white font-medium hover:bg-sky-600 transition-colors"
          >
            {t('common.search')}
          </button>
        </div>

        {/* Filtros de perfiles: dentro de la barra, siempre a la vista (perfil, rubro, puntuación y ubicación) */}
        {searchType === 'users' && (
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" data-testid="filtros-de-perfiles">
            <label>
              <span className="sr-only">Perfil</span>
              <select value={userRole} onChange={(e) => setUserRole(e.target.value as PerfilBuscado)} className={campoDePerfil}>
                <option value="all">Todos los perfiles</option>
                <option value="worker">Trabajadores</option>
                <option value="client">Clientes</option>
              </select>
            </label>
            <label>
              <span className="sr-only">Rubro</span>
              <select value={userRubro} onChange={(e) => setUserRubro(e.target.value)} className={campoDePerfil}>
                <option value="">Todos los rubros</option>
                {JOB_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>{cat.icon} {t(cat.labelKey, cat.label)}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="sr-only">Puntuación</span>
              <select value={userMinRating} onChange={(e) => setUserMinRating(e.target.value)} className={campoDePerfil}>
                <option value="">Cualquier puntuación</option>
                <option value="3">3 estrellas o más</option>
                <option value="4">4 estrellas o más</option>
                <option value="4.5">4,5 estrellas o más</option>
              </select>
            </label>
            <label className="relative">
              <span className="sr-only">Ubicación</span>
              <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="text"
                value={userLocation}
                onChange={(e) => setUserLocation(e.target.value)}
                placeholder="Ciudad, provincia o zona"
                maxLength={80}
                className={`${campoDePerfil} pl-9`}
              />
            </label>
            {/* Solo ordenan (no filtran): primero lo que se escribió, y después cercanía, presupuesto y disponibilidad. */}
            <div className="col-span-2 grid grid-cols-1 gap-2 sm:grid-cols-3 lg:col-span-4" data-testid="orden-de-perfiles">
              <button
                type="button"
                onClick={miUbicacion.punto ? miUbicacion.quitar : miUbicacion.pedir}
                disabled={miUbicacion.estado === 'buscando'}
                aria-pressed={!!miUbicacion.punto}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm transition-colors ${
                  miUbicacion.punto
                    ? "border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-900/20 dark:text-sky-300"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                }`}
              >
                {miUbicacion.estado === 'buscando' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LocateFixed className="h-4 w-4" aria-hidden="true" />}
                {miUbicacion.punto ? 'Cerca de mí (quitar)' : miUbicacion.estado === 'buscando' ? 'Buscando tu ubicación…' : 'Cerca de mí'}
              </button>
              <label>
                <span className="sr-only">Mi presupuesto en pesos</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1000"
                  value={presupuestoDePerfil}
                  onChange={(e) => setPresupuestoDePerfil(e.target.value)}
                  placeholder="Mi presupuesto ($)"
                  className={campoDePerfil}
                />
              </label>
              <label>
                <span className="sr-only">Lo necesito el día</span>
                <input
                  type="date"
                  min={diaArgentino()}
                  value={disponibleEl}
                  onChange={(e) => setDisponibleEl(e.target.value)}
                  title="Lo necesito el día"
                  className={campoDePerfil}
                />
              </label>
              <p className="col-span-full text-xs text-slate-500 dark:text-slate-400">
                {avisoDeUbicacion ?? AYUDA_DEL_ORDEN_DE_PERFILES}
              </p>
            </div>
            {hayFiltrosDePerfiles && (
              <button type="button" onClick={limpiarFiltrosDePerfiles} className="col-span-2 text-left text-sm text-sky-600 dark:text-sky-400 hover:underline lg:col-span-4">
                Limpiar filtros
              </button>
            )}
          </div>
        )}

        {/* Advanced Filters - Only for jobs */}
        {showFilters && searchType === 'jobs' && (
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 space-y-3">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {t('home.advancedFilters')}
              </h3>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="text-sm text-sky-600 dark:text-sky-400 hover:underline"
                >
                  {t('jobs.clearFilters', 'Clear filters')}
                </button>
              )}
            </div>

            {/* Location */}
            <div className="relative">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                <MapPin className="inline h-3.5 w-3.5 mr-1" />
                {t('jobs.location', 'Location')}
              </label>
              <div className="relative">
                <input
                  ref={locationInputRef}
                  type="text"
                  value={location}
                  onChange={(e) => handleLocationChange(e.target.value)}
                  onFocus={() => {
                    if (useMapbox ? locationMapbox.features.length > 0 : locationSuggestions.length > 0) {
                      setShowLocationSuggestions(true);
                    }
                  }}
                  placeholder={t('search.locationPlaceholder', 'Ej: Palermo, CABA o dirección')}
                  className="w-full px-3 py-1.5 pr-8 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-sky-500 focus:border-transparent"
                  autoComplete="off"
                />
                {locationMapbox.loading && (
                  <Loader2 className="absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-slate-400" />
                )}
              </div>

              {/* Autocomplete suggestions */}
              {showLocationSuggestions && (useMapbox ? locationMapbox.features.length > 0 : locationSuggestions.length > 0) && (
                <div
                  ref={suggestionsRef}
                  className="absolute z-10 w-full mt-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg max-h-60 overflow-y-auto"
                >
                  {useMapbox
                    ? locationMapbox.features.map((feature) => (
                        <button
                          key={feature.id}
                          type="button"
                          onClick={() => handleSelectLocation(feature.place_name)}
                          className="w-full px-4 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-2 text-sm transition-colors"
                        >
                          <MapPin className="h-4 w-4 text-sky-500 flex-shrink-0" />
                          <span className="text-slate-900 dark:text-white truncate">{feature.place_name}</span>
                        </button>
                      ))
                    : locationSuggestions.map((suggestion, index) => (
                        <button
                          key={index}
                          type="button"
                          onClick={() => handleSelectLocation(suggestion.value)}
                          className="w-full px-4 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-2 text-sm transition-colors"
                        >
                          <MapPin className="h-4 w-4 text-sky-500 flex-shrink-0" />
                          <div className="flex-1">
                            <div className="text-slate-900 dark:text-white font-medium">{suggestion.label}</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">{suggestion.zone} • {suggestion.city}</div>
                          </div>
                        </button>
                      ))
                  }
                </div>
              )}
            </div>

            {/* Category */}
            <div data-onboarding="categories">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                <Tag className="inline h-3.5 w-3.5 mr-1" />
                {t('jobs.category', 'Category')}
              </label>
              <select
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value)}
                className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 focus:border-transparent"
              >
                <option value="">{t('search.allCategories', 'All categories')}</option>
                {JOB_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.icon} {t(cat.labelKey, cat.label)}
                  </option>
                ))}
              </select>
            </div>

            {/* Tags */}
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t('search.popularTags', 'Popular tags')}
              </label>
              {tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-900/30 text-sky-800 dark:text-sky-300 text-xs"
                    >
                      {tag}
                      <button
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className="hover:text-sky-600 dark:hover:text-sky-400"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-1.5">
                {["urgente", "plomeria", "electricidad", "limpieza", "pintura", "construccion", "reparacion", "mantenimiento"].map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`px-2.5 py-0.5 rounded-full text-xs transition-colors ${
                      tags.includes(tag)
                        ? "bg-sky-500 text-white"
                        : "border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700"
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>

            {/* Budget Range */}
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t('search.budgetRange', 'Budget range')}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="minBudget" className="block text-xs text-slate-600 dark:text-slate-400 mb-0.5">
                    {t('common.minimum', 'Minimum')}
                  </label>
                  <input
                    id="minBudget"
                    type="number"
                    value={minBudget}
                    onChange={(e) => setMinBudget(e.target.value)}
                    placeholder="$ 0"
                    min="0"
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-sky-500 focus:border-transparent"
                  />
                </div>
                <div>
                  <label htmlFor="maxBudget" className="block text-xs text-slate-600 dark:text-slate-400 mb-0.5">
                    {t('common.maximum', 'Maximum')}
                  </label>
                  <input
                    id="maxBudget"
                    type="number"
                    value={maxBudget}
                    onChange={(e) => setMaxBudget(e.target.value)}
                    placeholder={t('search.noLimit', '$ No limit')}
                    min="0"
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-sky-500 focus:border-transparent"
                  />
                </div>
              </div>
            </div>

            {/* Spec 008, T5: «acepta contraofertas». Sin tildar, todas. */}
            <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={aceptaContraofertas}
                onChange={(e) => setAceptaContraofertas(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              {ROTULO_ACEPTA_CONTRAOFERTAS}
            </label>

            {/* Sort By */}
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t('jobs.sortBy')}
              </label>
              <select
                value={sortBy}
                onChange={(e) => {
                  const v = e.target.value as SearchFilters['sortBy'];
                  setSortBy(v);
                  analytics.filterApply('sort_by', v || 'date', 'search_bar');
                  // «Proximity» necesita saber desde dónde medir: se pide la ubicación (el navegador pregunta) y, mientras no llega, la lista sigue por fecha.
                  if (v === 'proximity' && !miUbicacion.punto && miUbicacion.estado !== 'buscando') miUbicacion.pedir();
                }}
                className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 focus:border-transparent"
              >
                <option value="date">{t('search.sortByDate', 'Publication date')}</option>
                <option value="budget-asc">{t('search.sortBudgetAsc', 'Budget (low to high)')}</option>
                <option value="budget-desc">{t('search.sortBudgetDesc', 'Budget (high to low)')}</option>
                <option value="proximity">{t('search.sortProximity', 'Proximity')}</option>
              </select>
              {sortBy === 'proximity' && (
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400" data-testid="aviso-de-cercania">
                  {avisoDeCercaniaDeTrabajos(miUbicacion.estado, !!medirDesde, 'navegador', midePorElPerfil)}
                </p>
              )}
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
