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
import { X, MapPin, Briefcase, Users, Star } from 'lucide-react-native';
import { Job } from '../../types';
import { getJobs, getCategories } from '../../services/jobs';
import { buscarPerfiles, type PerfilEncontrado as UserResult, type ResultadoDePerfiles } from '../../services/busqueda';
import { diasParaElegir, etiquetasDelAjuste, textoDelOrden } from '../../../shared/busqueda/enLaPantalla';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';

type SearchTab = 'jobs' | 'users';

/** Lo que dice la pantalla sobre el orden de los perfiles (la app todavía no tiene «Cerca de mí»: ese permiso lo decide el dueño). */
const AYUDA_DEL_ORDEN = 'Primero va lo que escribiste; después, si lo indicás, quien tiene un precio habitual que entra en tu presupuesto y atiende ese día.';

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
  const dias = useMemo(() => diasParaElegir(), []);
  // Cada búsqueda lleva su número: si una respuesta llega tarde (escribiendo rápido) no pisa a la última.
  const numeroDePedido = useRef(0);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  const categories = getCategories();

  const searchJobs = useCallback(async (query: string, category?: string, confirmada = false) => {
    setLoading(true);
    const pedido = ++numeroDePedido.current;
    try {
      const filters: any = { status: 'open', limit: 20 };
      if (query.trim()) filters.query = query;
      if (category) filters.category = category;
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

  const searchUsers = useCallback(async (query: string, rubro?: string, lugar?: string, puntaje?: number | null, dineroEscrito = '', dia: string | null = null, confirmada = false) => {
    setLoading(true);
    const pedido = ++numeroDePedido.current;
    // `buscarPerfiles` no lanza: ante una falla devuelve «sin resultados» y la red de errores de la app la muestra.
    const r = await buscarPerfiles({ texto: query, rubro, lugar, puntaje, presupuesto: dineroEscrito, cuando: dia, confirmada });
    if (pedido !== numeroDePedido.current) return;
    setUsers(r.perfiles);
    setCorregida(r.corregida);
    setOrden(r.orden);
    setLoading(false);
  }, []);

  useEffect(() => {
    searchJobs('', undefined);
  }, []);

  useEffect(() => {
    temporizador.current = setTimeout(() => {
      if (activeTab === 'jobs') {
        searchJobs(searchQuery, selectedCategory || undefined);
      } else {
        searchUsers(searchQuery, selectedCategory || undefined, ubicacion, minRating, presupuesto, cuando);
      }
    }, 500);
    return () => { if (temporizador.current) clearTimeout(temporizador.current); };
  }, [searchQuery, selectedCategory, ubicacion, minRating, presupuesto, cuando, activeTab, searchJobs, searchUsers]);

  /** La persona tocó «buscar» en el teclado: se busca ya (sin esperar el medio segundo) y, solo ahora, el servidor guarda el texto buscado. */
  const confirmarBusqueda = () => {
    if (!searchQuery.trim()) return;
    if (temporizador.current) clearTimeout(temporizador.current);
    if (activeTab === 'jobs') searchJobs(searchQuery, selectedCategory || undefined, true);
    else searchUsers(searchQuery, selectedCategory || undefined, ubicacion, minRating, presupuesto, cuando, true);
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
    if (tab === 'users') {
      searchUsers('');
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
      <View style={styles.jobHeader}>
        <View style={[styles.categoryBadge, { backgroundColor: themeColors.primary[50] }]}>
          <Text style={[styles.categoryBadgeText, { color: themeColors.primary[600] }]}>{item.category}</Text>
        </View>
        <Text style={[styles.jobPrice, { color: themeColors.primary[600] }]}>{formatPrice(item.budget || item.price)}</Text>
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
          {/* Solo ordenan, no filtran: primero a quien su precio habitual le entra y a quien atiende ese día. */}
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
          <Text style={{ color: themeColors.text.muted, fontSize: fontSize.xs }}>{AYUDA_DEL_ORDEN}</Text>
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
  resultsContent: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  // Job card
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
