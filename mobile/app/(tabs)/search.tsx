import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import Pestanas, { MARGEN_DE_PESTANAS } from '../../components/ui/Pestanas';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { X, MapPin, Briefcase, Users, Star, LocateFixed } from 'lucide-react-native';
import { Job } from '../../types';
import { getJobs, getCategories } from '../../services/jobs';
import { buscarPerfiles, ordenDeTrabajosPorCercania, type PedidoDePerfiles, type PerfilEncontrado as UserResult, type ResultadoDePerfiles } from '../../services/busqueda';
import { AYUDA_DEL_ORDEN_DE_PERFILES, avisoDeCercaniaDeTrabajos, diasParaElegir, etiquetasDelAjuste, puntoQueSeUsa, textoDeUbicacion, textoDelOrden, type PuntoAproximado } from '../../../shared/busqueda/enLaPantalla';
import { useMiUbicacion } from '../../hooks/useMiUbicacion';
import { useAuth } from '../../context/AuthContext';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import ImagenDelTrabajo from '../../components/ImagenDelTrabajo';
import { precioParaMostrar, esACotizar } from '../../../shared/jobs/modalidadDePrecio';
import { ROTULO_ACEPTA_CONTRAOFERTAS } from '../../../shared/jobs/precioDelLugar';

type SearchTab = 'jobs' | 'users';
type OrdenDeTrabajos = 'recientes' | 'cercanos';

export default function SearchScreen() {
  const router = useRouter();
  const { colors: themeColors } = useTheme();

  const [activeTab, setActiveTab] = useState<SearchTab>('jobs');
  const [searchQuery, setSearchQuery] = useState('');
  const [jobs, setJobs] = useState<Job[]>([]);
  const [users, setUsers] = useState<UserResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  // Perfiles: por ubicación y puntuación (pedido del dueño, 2026-11-12)
  const [ubicacion, setUbicacion] = useState('');
  const [minRating, setMinRating] = useState<number | null>(null);
  // Perfiles: solo ordenan (presupuesto y día). Decisión del dueño, 2026-12-10: distancia, presupuesto, disponibilidad.
  const [presupuesto, setPresupuesto] = useState('');
  const [cuando, setCuando] = useState<string | null>(null);
  const [corregida, setCorregida] = useState<string | null>(null);
  const [orden, setOrden] = useState<ResultadoDePerfiles['orden']>(null);
  // «Cerca de mí» (perfiles) y «Más cercanos» (trabajos): la ubicación aproximada se pide al tocar, va redondeada a ~1 km y no se guarda.
  const miUbicacion = useMiUbicacion();
  // Si el teléfono no da la ubicación, se mide desde la dirección del perfil (pedido del dueño, 2026-12-10) y se dice.
  const { user: miCuenta } = useAuth();
  const { punto: medirDesde, delPerfil: midePorElPerfil } = puntoQueSeUsa(miUbicacion.punto, miUbicacion.estado, miCuenta);
  const [ordenDeTrabajos, setOrdenDeTrabajos] = useState<OrdenDeTrabajos>('recientes');
  // Spec 008, T5: filtro «acepta contraofertas». Sin tildar, todas. La búsqueda lo lee del ref (se arma una sola vez).
  const [aceptaContraofertas, setAceptaContraofertas] = useState(false);
  const soloConContraofertas = useRef(false);
  soloConContraofertas.current = aceptaContraofertas;
  const dias = useMemo(() => diasParaElegir(), []);
  // Cada búsqueda lleva su número: si una respuesta llega tarde (escribiendo rápido) no pisa a la última.
  const numeroDePedido = useRef(0);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  const categories = getCategories();

  const searchJobs = useCallback(async (query: string, category?: string, confirmada = false, cerca: PuntoAproximado | null = null) => {
    setLoading(true);
    const pedido = ++numeroDePedido.current;
    try {
      const filters: any = { status: 'open', limit: 20, ...ordenDeTrabajosPorCercania(cerca) };
      if (query.trim()) filters.query = query;
      if (category) filters.category = category;
      if (soloConContraofertas.current) filters.acceptsCounterOffers = '1';
      // Solo lo confirmado con el teclado se guarda como texto buscado (Política de privacidad 1.8).
      if (confirmada && query.trim()) filters.guardar = '1';
      const response = await getJobs(filters);
      if (pedido !== numeroDePedido.current) return;
      const jobsList = (response as any).jobs || response.data || [];
      if (response.success) setJobs(jobsList);
    } catch (error) {
      console.error('Error searching jobs:', error);
    } finally {
      if (pedido === numeroDePedido.current) setLoading(false);
    }
  }, []);

  const searchUsers = useCallback(async (pedidoDePerfiles: PedidoDePerfiles) => {
    setLoading(true);
    const pedido = ++numeroDePedido.current;
    // `buscarPerfiles` no lanza: ante una falla devuelve «sin resultados» y la red de errores de la app la muestra.
    const r = await buscarPerfiles(pedidoDePerfiles);
    if (pedido !== numeroDePedido.current) return;
    setUsers(r.perfiles);
    setCorregida(r.corregida);
    setOrden(r.orden);
    setLoading(false);
  }, []);

  useEffect(() => {
    searchJobs('', undefined);
  }, []);

  // Lo que se pide con lo que la persona tiene puesto ahora. «Más cercanos» mide desde la ubicación aproximada; mientras no llega (o si no la dio) la lista sigue por fecha.
  const cercaParaTrabajos = ordenDeTrabajos === 'cercanos' ? medirDesde : null;
  const pedidoDePerfiles = (confirmada = false): PedidoDePerfiles => ({
    texto: searchQuery,
    rubro: selectedCategory || undefined,
    lugar: ubicacion,
    puntaje: minRating,
    presupuesto,
    cuando,
    confirmada,
    cerca: medirDesde,
  });

  useEffect(() => {
    temporizador.current = setTimeout(() => {
      if (activeTab === 'jobs') {
        searchJobs(searchQuery, selectedCategory || undefined, false, cercaParaTrabajos);
      } else {
        searchUsers(pedidoDePerfiles());
      }
    }, 500);
    return () => { if (temporizador.current) clearTimeout(temporizador.current); };
  }, [searchQuery, selectedCategory, ubicacion, minRating, presupuesto, cuando, medirDesde?.lat, medirDesde?.lng, ordenDeTrabajos, aceptaContraofertas, activeTab, searchJobs, searchUsers]);

  /** La persona tocó «buscar» en el teclado: se busca ya (sin esperar el medio segundo) y, solo ahora, el servidor guarda el texto buscado. */
  const confirmarBusqueda = () => {
    if (!searchQuery.trim()) return;
    if (temporizador.current) clearTimeout(temporizador.current);
    if (activeTab === 'jobs') searchJobs(searchQuery, selectedCategory || undefined, true, cercaParaTrabajos);
    else searchUsers(pedidoDePerfiles(true));
  };

  /** «Cerca de mí»: la primera vez el teléfono pregunta si se permite; al volver a tocarlo se quita. */
  const alternarCercaDeMi = () => {
    if (miUbicacion.punto) miUbicacion.quitar();
    else if (miUbicacion.estado !== 'buscando') void miUbicacion.pedir();
  };

  /** «Más cercanos» necesita saber desde dónde medir: se pide la ubicación y, mientras no llega, la lista sigue por fecha. «Más recientes» la suelta. */
  const elegirOrdenDeTrabajos = (nuevo: OrdenDeTrabajos) => {
    setOrdenDeTrabajos(nuevo);
    if (nuevo === 'cercanos') {
      if (!miUbicacion.punto && miUbicacion.estado !== 'buscando') void miUbicacion.pedir();
    } else {
      miUbicacion.quitar();
    }
  };

  const handleTabChange = (tab: SearchTab) => {
    setActiveTab(tab);
    setSelectedCategory(null);
    setSearchQuery('');
    setUbicacion('');
    setMinRating(null);
    setPresupuesto('');
    setCuando(null);
    setCorregida(null);
    setOrden(null);
    setOrdenDeTrabajos('recientes');
    miUbicacion.quitar();
    if (tab === 'users') {
      searchUsers({ texto: '' });
    } else {
      searchJobs('', undefined);
    }
  };

  const handleCategorySelect = (category: string) => {
    const newCategory = selectedCategory === category ? null : category;
    setSelectedCategory(newCategory);
  };

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(price);

  const renderJob = ({ item }: { item: Job }) => (
    <TouchableOpacity
      style={[styles.jobCard, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}
      onPress={() => router.push(`/job/${item.id || item.id}`)}
      activeOpacity={0.7}
    >
      <ImagenDelTrabajo trabajo={item} style={styles.imagenDelTrabajo} />
      <View style={styles.jobHeader}>
        <View style={[styles.categoryBadge, { backgroundColor: themeColors.primary[50] }]}>
          <Text style={[styles.categoryBadgeText, { color: themeColors.primary[600] }]}>{item.category}</Text>
        </View>
        <Text style={[styles.jobPrice, { color: themeColors.primary[600] }]}>{esACotizar(item as any) ? precioParaMostrar(item as any) : formatPrice(item.budget || item.price)}</Text>
      </View>
      <Text style={[styles.jobTitle, { color: themeColors.text.primary }]} numberOfLines={2}>{item.title}</Text>
      <View style={styles.locationRow}>
        <MapPin size={13} color={themeColors.text.muted} strokeWidth={2} />
        <Text style={[styles.locationText, { color: themeColors.text.secondary }]}>{item.neighborhood || item.location}</Text>
      </View>
      <View style={[styles.viewDetailsBtn, { backgroundColor: themeColors.primary[600] }]}>
        <Text style={styles.viewDetailsBtnText}>Ver detalles</Text>
      </View>
    </TouchableOpacity>
  );

  const renderUser = ({ item }: { item: UserResult }) => (
    <TouchableOpacity
      style={[styles.userCard, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}
      onPress={() => router.push(`/user/${item.id}`)}
      activeOpacity={0.7}
    >
      <View style={styles.userAvatarContainer}>
        {item.avatar ? (
          <Image source={{ uri: item.avatar }} style={styles.userAvatar} />
        ) : (
          <View style={[styles.userAvatarFallback, { backgroundColor: themeColors.primary[100] }]}>
            <Text style={[styles.userAvatarFallbackText, { color: themeColors.primary[600] }]}>
              {item.name?.charAt(0)?.toUpperCase() || '?'}
            </Text>
          </View>
        )}
      </View>
      <View style={styles.userInfo}>
        <View style={styles.userNameRow}>
          <Text style={[styles.userName, { color: themeColors.text.primary }]} numberOfLines={1}>{item.name}</Text>
          {item.hasMembership && (
            <View style={[styles.membershipBadge, { backgroundColor: colors.warning[100] }]}>
              <Text style={[styles.membershipBadgeText, { color: colors.warning[700] }]}>PRO</Text>
            </View>
          )}
        </View>
        {(item.rubros?.length || item.workAnyCategory) ? (
          <Text style={[styles.userBio, { color: themeColors.primary[600] }]} numberOfLines={1}>
            {item.workAnyCategory ? 'Cualquier rubro' : item.rubros!.slice(0, 3).map((r) => r.label).join(' · ')}
          </Text>
        ) : item.bio ? (
          <Text style={[styles.userBio, { color: themeColors.text.secondary }]} numberOfLines={2}>{item.bio}</Text>
        ) : null}
        {(item.city || item.state) ? (
          <View style={styles.locationRow}>
            <MapPin size={12} color={themeColors.text.muted} strokeWidth={2} />
            <Text style={[styles.locationText, { color: themeColors.text.muted }]} numberOfLines={1}>
              {[item.city, item.state].filter(Boolean).join(', ')}{item.workRadiusKm ? ` · hasta ${item.workRadiusKm} km` : ''}
            </Text>
          </View>
        ) : null}
        <View style={styles.userStats}>
          {item.rating && item.reviewsCount ? (
            <View style={styles.ratingRow}>
              <Star size={13} color={colors.warning[500]} fill={colors.warning[500]} strokeWidth={2} />
              <Text style={[styles.ratingText, { color: themeColors.text.secondary }]}>{Number(item.rating).toFixed(1)} ({item.reviewsCount})</Text>
            </View>
          ) : (
            <Text style={[styles.jobsText, { color: themeColors.text.muted }]}>Nuevo en DOAPP</Text>
          )}
          {item.completedJobs ? (
            <Text style={[styles.jobsText, { color: themeColors.text.muted }]}>{item.completedJobs} trabajos</Text>
          ) : null}
        </View>
        {etiquetasDelAjuste(item.ajuste).length > 0 && (
          <View style={styles.coincidencias} testID="coincidencias-del-perfil">
            {etiquetasDelAjuste(item.ajuste).map((e) => (
              <View key={e} style={[styles.coincidencia, { backgroundColor: colors.success[100] }]}>
                <Text style={[styles.coincidenciaTexto, { color: colors.success[800] }]}>{e}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: themeColors.background }]} edges={['top']}>
      {/* Search Bar */}
      <View style={[styles.searchBarTop, { backgroundColor: themeColors.card, borderBottomColor: themeColors.border }]}>
        <View style={[styles.searchInputWrap, { backgroundColor: themeColors.slate[50], borderColor: themeColors.border }]}>
          <TextInput
            style={[styles.searchInputTop, { color: themeColors.text.primary }]}
            placeholder={activeTab === 'jobs' ? 'Buscar trabajos...' : 'Buscar usuarios por nombre...'}
            placeholderTextColor={themeColors.text.muted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={confirmarBusqueda}
            returnKeyType="search"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} style={styles.clearButton}>
              <X size={16} color={themeColors.text.muted} strokeWidth={2} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Tabs */}
      <View style={styles.buscarFila}>
        <Text style={[styles.tabsLabel, { color: themeColors.text.secondary }]}>Buscar:</Text>
        <Pestanas
          tamano="compacto"
          estilo={{ flex: 1 }}
          etiqueta="Qué buscar"
          valor={activeTab}
          onCambiar={handleTabChange}
          opciones={[
            { id: 'jobs' as const, texto: 'Trabajos', icono: <Briefcase size={14} color={themeColors.text.secondary} strokeWidth={2} /> },
            { id: 'users' as const, texto: 'Perfiles', icono: <Users size={14} color={themeColors.text.secondary} strokeWidth={2} /> },
          ]}
        />
      </View>

      {/* Perfiles: ubicación y puntuación */}
      {activeTab === 'users' && (
        <View style={[styles.categoriesWrapper, { backgroundColor: themeColors.background, borderBottomColor: themeColors.border, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: spacing.sm }]}>
          <TextInput
            style={[styles.searchInputTop, { color: themeColors.text.primary, backgroundColor: themeColors.slate[50], borderColor: themeColors.border, borderWidth: 1, borderRadius: borderRadius.lg, paddingHorizontal: spacing.md, height: 40 }]}
            placeholder="Ciudad, provincia o zona"
            placeholderTextColor={themeColors.text.muted}
            value={ubicacion}
            onChangeText={setUbicacion}
            returnKeyType="search"
          />
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            {[null, 3, 4, 4.5].map((p) => (
              <TouchableOpacity
                key={String(p)}
                onPress={() => setMinRating(p)}
                style={[styles.categoryChip, { backgroundColor: themeColors.slate[100], borderColor: themeColors.border }, minRating === p && { backgroundColor: colors.primary[500], borderColor: colors.primary[500] }]}
              >
                <Text style={[styles.categoryChipText, { color: minRating === p ? '#fff' : themeColors.text.secondary }]}>{p === null ? 'Cualquier puntuación' : `${String(p).replace('.', ',')}★ o más`}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {/* Solo ordenan, no filtran: primero quien trabaja más cerca, a quien su precio habitual le entra y a quien atiende ese día. */}
          <TouchableOpacity
            onPress={alternarCercaDeMi}
            disabled={miUbicacion.estado === 'buscando'}
            accessibilityRole="button"
            accessibilityState={{ selected: !!miUbicacion.punto, busy: miUbicacion.estado === 'buscando' }}
            testID="cerca-de-mi"
            style={[styles.categoryChip, styles.chipConIcono, { backgroundColor: themeColors.slate[100], borderColor: themeColors.border }, !!miUbicacion.punto && { backgroundColor: colors.primary[500], borderColor: colors.primary[500] }]}
          >
            {miUbicacion.estado === 'buscando'
              ? <ActivityIndicator size="small" color={themeColors.text.secondary} />
              : <LocateFixed size={14} color={miUbicacion.punto ? '#fff' : themeColors.text.secondary} strokeWidth={2} />}
            <Text style={[styles.categoryChipText, { color: miUbicacion.punto ? '#fff' : themeColors.text.secondary }]}>
              {miUbicacion.punto ? 'Cerca de mí (quitar)' : miUbicacion.estado === 'buscando' ? 'Buscando tu ubicación…' : 'Cerca de mí'}
            </Text>
          </TouchableOpacity>
          <TextInput
            style={[styles.searchInputTop, { color: themeColors.text.primary, backgroundColor: themeColors.slate[50], borderColor: themeColors.border, borderWidth: 1, borderRadius: borderRadius.lg, paddingHorizontal: spacing.md, height: 40 }]}
            placeholder="Mi presupuesto ($)"
            placeholderTextColor={themeColors.text.muted}
            value={presupuesto}
            onChangeText={(t) => setPresupuesto(t.replace(/[^\d.,\s$]/g, ''))}
            keyboardType="number-pad"
            accessibilityLabel="Mi presupuesto en pesos"
            testID="presupuesto-de-perfiles"
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }} accessibilityLabel="Lo necesito el día">
            {[{ valor: null as string | null, texto: 'Cualquier día' }, ...dias].map((d) => (
              <TouchableOpacity
                key={String(d.valor)}
                onPress={() => setCuando(d.valor)}
                accessibilityRole="button"
                accessibilityState={{ selected: cuando === d.valor }}
                style={[styles.categoryChip, { backgroundColor: themeColors.slate[100], borderColor: themeColors.border }, cuando === d.valor && { backgroundColor: colors.primary[500], borderColor: colors.primary[500] }]}
              >
                <Text style={[styles.categoryChipText, { color: cuando === d.valor ? '#fff' : themeColors.text.secondary }]}>{d.texto}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          <Text style={{ color: themeColors.text.muted, fontSize: fontSize.xs }} testID="ayuda-del-orden">
            {midePorElPerfil
              ? `${textoDeUbicacion(miUbicacion.estado, 'app') ?? ''} Ordenamos por cercanía a la dirección de tu perfil (aproximada).`.trim()
              : textoDeUbicacion(miUbicacion.estado, 'app') ?? AYUDA_DEL_ORDEN_DE_PERFILES}
          </Text>
        </View>
      )}

      {/* Trabajos: por fecha o por cercanía (mide desde la ubicación aproximada, que no se guarda) */}
      {activeTab === 'jobs' && (
        <View style={[styles.categoriesWrapper, { backgroundColor: themeColors.background, borderBottomColor: themeColors.border, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: spacing.xs }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Text style={[styles.tabsLabel, { color: themeColors.text.secondary }]}>Ordenar:</Text>
            {([['recientes', 'Más recientes'], ['cercanos', 'Más cercanos']] as const).map(([id, texto]) => (
              <TouchableOpacity
                key={id}
                onPress={() => elegirOrdenDeTrabajos(id)}
                accessibilityRole="button"
                accessibilityState={{ selected: ordenDeTrabajos === id }}
                testID={`orden-de-trabajos-${id}`}
                style={[styles.categoryChip, { backgroundColor: themeColors.slate[100], borderColor: themeColors.border }, ordenDeTrabajos === id && { backgroundColor: colors.primary[500], borderColor: colors.primary[500] }]}
              >
                <Text style={[styles.categoryChipText, { color: ordenDeTrabajos === id ? '#fff' : themeColors.text.secondary }]}>{texto}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity
            onPress={() => setAceptaContraofertas((v) => !v)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: aceptaContraofertas }}
            accessibilityLabel={ROTULO_ACEPTA_CONTRAOFERTAS}
            testID="filtro-acepta-contraofertas"
            style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
          >
            <View style={{ width: 18, height: 18, borderRadius: 4, borderWidth: 2, borderColor: aceptaContraofertas ? colors.primary[500] : themeColors.border, backgroundColor: aceptaContraofertas ? colors.primary[500] : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
              {aceptaContraofertas && <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>✓</Text>}
            </View>
            <Text style={[styles.tabsLabel, { color: themeColors.text.secondary }]}>{ROTULO_ACEPTA_CONTRAOFERTAS}</Text>
          </TouchableOpacity>
          {ordenDeTrabajos === 'cercanos' && (
            <Text style={{ color: themeColors.text.muted, fontSize: fontSize.xs }} testID="aviso-de-cercania">
              {avisoDeCercaniaDeTrabajos(miUbicacion.estado, !!medirDesde, 'app', midePorElPerfil)}
            </Text>
          )}
        </View>
      )}

      {/* Rubros (trabajos: categoría; perfiles: rubro del trabajador) */}
      {(

        <View style={[styles.categoriesWrapper, { backgroundColor: themeColors.background, borderBottomColor: themeColors.border }]}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoriesContainer}
          >
            {categories.map((category) => (
              <TouchableOpacity
                key={category.id}
                style={[
                  styles.categoryChip,
                  { backgroundColor: themeColors.slate[100], borderColor: themeColors.border },
                  selectedCategory === category.id && { backgroundColor: colors.primary[500], borderColor: colors.primary[500] },
                ]}
                onPress={() => handleCategorySelect(category.id)}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.categoryChipText,
                    { color: selectedCategory === category.id ? '#fff' : themeColors.text.secondary },
                  ]}
                >
                  {category.icon} {category.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Results */}
      {loading ? (
        <View style={[styles.loadingContainer, { backgroundColor: themeColors.background }]}>
          <ActivityIndicator size="large" color={themeColors.primary[600]} />
        </View>
      ) : activeTab === 'jobs' ? (
        jobs.length > 0 ? (
          <FlatList
            data={jobs}
            renderItem={renderJob}
            keyExtractor={(item) => item.id || item.id || String(Math.random())}
            contentContainerStyle={[styles.resultsContent, { backgroundColor: themeColors.background }]}
            showsVerticalScrollIndicator={false}
          />
        ) : (
          <View style={[styles.emptyContainer, { backgroundColor: themeColors.background }]}>
            <Text style={styles.emptyIcon}>{searchQuery || selectedCategory ? '🔍' : '💡'}</Text>
            <Text style={[styles.emptyTitle, { color: themeColors.text.primary }]}>
              {searchQuery || selectedCategory ? 'No encontramos resultados' : 'Los trabajos nuevos aparecen acá: volvé en un rato'}
            </Text>
            <Text style={[styles.emptyText, { color: themeColors.text.secondary }]}>
              {searchQuery || selectedCategory ? 'Probá con otros términos o categorías' : 'Volvé a intentar más tarde'}
            </Text>
          </View>
        )
      ) : (
        users.length > 0 ? (
          <FlatList
            data={users}
            renderItem={renderUser}
            keyExtractor={(item) => item.id || String(Math.random())}
            contentContainerStyle={[styles.resultsContent, { backgroundColor: themeColors.background }]}
            showsVerticalScrollIndicator={false}
            ListHeaderComponent={
              corregida || textoDelOrden(orden) ? (
                <View style={{ gap: spacing.xs }}>
                  {corregida ? (
                    <Text style={{ color: themeColors.text.secondary, fontSize: fontSize.sm }} testID="busqueda-corregida">
                      Mostramos resultados para «{corregida}».
                    </Text>
                  ) : null}
                  {textoDelOrden(orden) ? (
                    <Text style={{ color: themeColors.text.secondary, fontSize: fontSize.sm }} testID="orden-de-los-perfiles">
                      {textoDelOrden(orden)}
                    </Text>
                  ) : null}
                </View>
              ) : undefined
            }
          />
        ) : (
          <View style={[styles.emptyContainer, { backgroundColor: themeColors.background }]}>
            <Text style={styles.emptyIcon}>👤</Text>
            <Text style={[styles.emptyTitle, { color: themeColors.text.primary }]}>
              {searchQuery || selectedCategory || ubicacion || minRating ? 'No encontramos perfiles' : 'Buscá por nombre, rubro o zona'}
            </Text>
            <Text style={[styles.emptyText, { color: themeColors.text.secondary }]}>
              {searchQuery ? 'Probá con otros términos' : 'Escribí un nombre para buscar profesionales'}
            </Text>
          </View>
        )
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  searchBarTop: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    gap: spacing.sm,
  },
  searchInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 46,
    borderRadius: borderRadius.xl,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    gap: spacing.xs,
  },
  searchInputTop: {
    flex: 1,
    fontSize: fontSize.sm,
    height: '100%',
  },
  clearButton: {
    padding: 4,
  },
  buscarFila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  tabsLabel: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.medium,
  },
  categoriesWrapper: {
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
  },
  categoriesContainer: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  categoryChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    marginRight: spacing.xs,
  },
  categoryChipText: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.medium,
  },
  chipConIcono: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
  },
  resultsContent: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  // Job card
  imagenDelTrabajo: { height: 120, marginTop: -spacing.lg, marginHorizontal: -spacing.lg, marginBottom: spacing.md },
  jobCard: {
    borderRadius: borderRadius.xl,
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    overflow: 'hidden',
  },
  jobHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  categoryBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: borderRadius.sm,
  },
  categoryBadgeText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
  jobPrice: {
    fontSize: fontSize.base,
    fontWeight: fontWeight.bold,
  },
  jobTitle: {
    fontSize: fontSize.base,
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.xs,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: spacing.sm,
  },
  locationText: {
    fontSize: fontSize.sm,
  },
  viewDetailsBtn: {
    borderRadius: borderRadius.lg,
    paddingVertical: spacing.sm,
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  viewDetailsBtnText: {
    color: '#fff',
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
  },
  // User card
  userCard: {
    borderRadius: borderRadius.xl,
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
  },
  userAvatarContainer: {
    position: 'relative',
  },
  userAvatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
  },
  userAvatarFallback: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
  },
  userAvatarFallbackText: {
    fontSize: fontSize.xl,
    fontWeight: fontWeight.bold,
  },
  verifiedBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 18,
    height: 18,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
  },
  verifiedBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: fontWeight.bold,
  },
  userInfo: {
    flex: 1,
  },
  userNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: 2,
  },
  userName: {
    fontSize: fontSize.base,
    fontWeight: fontWeight.semibold,
    flex: 1,
  },
  membershipBadge: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: borderRadius.sm,
  },
  membershipBadgeText: {
    fontSize: 11,
    fontWeight: fontWeight.bold,
  },
  userBio: {
    fontSize: fontSize.xs,
    lineHeight: 18,
    marginBottom: spacing.xs,
  },
  userStats: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  coincidencias: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: spacing.xs,
  },
  coincidencia: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: borderRadius.full,
  },
  coincidenciaTexto: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  ratingText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
  jobsText: {
    fontSize: fontSize.xs,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing['3xl'],
  },
  emptyIcon: { fontSize: 48, marginBottom: spacing.lg },
  emptyTitle: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  emptyText: {
    fontSize: fontSize.sm,
    textAlign: 'center',
  },
});
