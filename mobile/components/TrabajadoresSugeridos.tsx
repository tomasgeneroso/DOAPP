import { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, FlatList, Image, ActivityIndicator, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { MapPin, Star, UserPlus } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';
import { getImageUrl } from '../services/api';
import { invitarAPostularse, pedirTrabajadoresSugeridos } from '../services/sugerencias';
import { useCarruselInfinito } from '../hooks/useCarruselInfinito';
import { BotonDeInfo, TextoDeInfo, useInfoAyuda } from './InfoAyuda';
import { mostrarRating } from '../../shared/rating/display';
import {
  AYUDA_DE_TRABAJADORES_SUGERIDOS,
  TITULO_DE_TRABAJADORES_SUGERIDOS,
  etiquetasDeUnTrabajadorSugerido,
  type AparteDeTrabajadores,
  type TrabajadorSugerido,
} from '../../shared/sugerencias/sugerencias';

/**
 * Personas que podrían hacer el trabajo, para invitarlas a postularse (pedido del dueño, 2026-12-10), en la app. Solo lo ve quien publicó. Espejo del carrusel de la web
 * (`client/components/jobs/TrabajadoresSugeridos.tsx`): el orden y las etiquetas salen del servidor y de `shared/sugerencias/sugerencias.ts`; acá solo se dibuja y se pide la
 * página que sigue al llegar al final. Invitar no elige ni obliga a nadie: la persona recibe un aviso y decide si se postula.
 */
export default function TrabajadoresSugeridos({ jobId }: { jobId: string }) {
  const router = useRouter();
  const { colors: themeColors } = useTheme();
  const [invitando, setInvitando] = useState<string | null>(null);
  const [avisos, setAvisos] = useState<Record<string, string>>({});
  const [invitados, setInvitados] = useState<Set<string>>(new Set());
  const info = useInfoAyuda();

  const pedirPagina = useCallback((pagina: number) => pedirTrabajadoresSugeridos(jobId, pagina), [jobId]);
  const { items, hayMas, cargando, error, extra, cargarMas, reintentar } = useCarruselInfinito<TrabajadorSugerido, AparteDeTrabajadores>(jobId, pedirPagina);

  const invitar = async (p: TrabajadorSugerido) => {
    if (invitando) return;
    setInvitando(p.id);
    setAvisos((a) => ({ ...a, [p.id]: '' }));
    const r = await invitarAPostularse(jobId, p.id);
    if (r.ok) setInvitados((a) => new Set(a).add(p.id));
    else setAvisos((a) => ({ ...a, [p.id]: r.mensaje }));
    setInvitando(null);
  };

  // Si el trabajo no admite invitar (sin lugar, hora de inicio pasada…) el resto de la pantalla ya lo dice: no se dibuja un cartel de más.
  if (extra?.puedeInvitar === false) return null;

  const hayAlgo = items.length > 0;
  const primeraCarga = cargando && !hayAlgo && !error;

  const renderPersona = ({ item: p }: { item: TrabajadorSugerido }) => {
    const r = mostrarRating(p.rating, p.reviewsCount);
    const lugar = [p.city, p.state].filter(Boolean).join(', ');
    const rubros = p.workAnyCategory ? ['Cualquier rubro'] : p.rubros.map((x) => x.label);
    const etiquetas = etiquetasDeUnTrabajadorSugerido(p);
    const yaInvitado = p.invitado || invitados.has(p.id);
    const aviso = avisos[p.id];
    const avatar = p.avatar ? getImageUrl(p.avatar) : undefined;
    return (
      <View style={[styles.tarjeta, { backgroundColor: themeColors.background, borderColor: themeColors.border }]} testID="sugerido">
        <View style={styles.cabecera}>
          {avatar ? (
            <Image source={{ uri: avatar }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarVacio, { backgroundColor: themeColors.primary[100] }]}>
              <Text style={[styles.avatarInicial, { color: themeColors.primary[600] }]}>{p.name?.charAt(0)?.toUpperCase() || '?'}</Text>
            </View>
          )}
          <View style={styles.cabeceraTexto}>
            <View style={styles.nombreFila}>
              <Text style={[styles.nombre, { color: themeColors.text.primary }]} numberOfLines={1}>{p.name}</Text>
              {p.pro && (
                <View style={[styles.insignia, { backgroundColor: colors.warning[100] }]}>
                  <Text style={[styles.insigniaTexto, { color: colors.warning[700] }]}>PRO</Text>
                </View>
              )}
            </View>
            <View style={styles.puntaje}>
              <Star size={13} color={colors.warning[500]} fill={r.tieneCalificacion ? colors.warning[500] : 'transparent'} strokeWidth={2} />
              <Text style={[styles.puntajeTexto, { color: themeColors.text.secondary }]}>{r.texto}{r.tieneCalificacion ? ` (${p.reviewsCount})` : ''}</Text>
            </View>
          </View>
        </View>
        {p.profession ? <Text style={[styles.profesion, { color: themeColors.text.secondary }]} numberOfLines={1}>{p.profession}</Text> : null}
        {etiquetas.length > 0 && (
          <View style={styles.etiquetas} testID="coincidencias-del-sugerido">
            {etiquetas.map((e) => (
              <View key={e} style={[styles.etiqueta, { backgroundColor: colors.success[100] }]}>
                <Text style={[styles.etiquetaTexto, { color: colors.success[800] }]}>{e}</Text>
              </View>
            ))}
          </View>
        )}
        {rubros.length > 0 && <Text style={[styles.rubros, { color: themeColors.primary[600] }]} numberOfLines={1}>{rubros.slice(0, 2).join(' · ')}{rubros.length > 2 ? ` +${rubros.length - 2}` : ''}</Text>}
        {lugar ? (
          <View style={styles.lugarFila}>
            <MapPin size={12} color={themeColors.text.muted} strokeWidth={2} />
            <Text style={[styles.lugar, { color: themeColors.text.muted }]} numberOfLines={1}>{lugar}</Text>
          </View>
        ) : null}
        {p.completedJobs > 0 && <Text style={[styles.lugar, { color: themeColors.text.muted }]}>{p.completedJobs} trabajo{p.completedJobs === 1 ? '' : 's'} completado{p.completedJobs === 1 ? '' : 's'}</Text>}
        <View style={styles.acciones}>
          {yaInvitado ? (
            <View style={[styles.invitado, { backgroundColor: colors.success[100] }]} testID="sugerido-invitado">
              <Text style={[styles.invitadoTexto, { color: colors.success[800] }]}>Invitado</Text>
            </View>
          ) : (
            <TouchableOpacity
              onPress={() => void invitar(p)}
              disabled={invitando === p.id}
              accessibilityRole="button"
              accessibilityLabel={`Invitar a ${p.name} a postularse`}
              testID="invitar-a-postularse"
              style={[styles.botonInvitar, { backgroundColor: colors.primary[600] }, invitando === p.id && { opacity: 0.6 }]}
            >
              {invitando === p.id ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.botonInvitarTexto}>Invitar a postularse</Text>}
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={() => router.push(`/user/${p.id}` as any)} accessibilityRole="link" accessibilityLabel={`Ver el perfil de ${p.name}`} testID="ver-perfil-sugerido">
            <Text style={[styles.verPerfil, { color: themeColors.primary[600] }]}>Ver perfil</Text>
          </TouchableOpacity>
          {aviso ? <Text style={[styles.error, { color: colors.danger[600] }]} accessibilityRole="alert" testID="sugerido-aviso">{aviso}</Text> : null}
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.contenedor, { backgroundColor: themeColors.card, borderColor: themeColors.border }]} testID="trabajadores-sugeridos">
      <View style={styles.titulo}>
        <UserPlus size={18} color={themeColors.primary[600]} strokeWidth={2} />
        <Text style={[styles.tituloTexto, { color: themeColors.text.primary }]}>{TITULO_DE_TRABAJADORES_SUGERIDOS}</Text>
        <BotonDeInfo titulo={TITULO_DE_TRABAJADORES_SUGERIDOS} abierto={info.abierto} alTocar={info.alternar} testID="info-trabajadores-sugeridos" />
      </View>
      <TextoDeInfo abierto={info.abierto} texto={AYUDA_DE_TRABAJADORES_SUGERIDOS} testID="info-trabajadores-sugeridos-texto" />

      {extra?.sinUbicacion && hayAlgo ? (
        <Text style={[styles.aviso, { backgroundColor: colors.warning[50], borderColor: colors.warning[200], color: colors.warning[800] }]} testID="sugeridos-sin-ubicacion">
          Este trabajo no tiene una dirección en el mapa, así que no pudimos ordenar por cercanía: te mostramos primero a quienes hacen el rubro.
        </Text>
      ) : null}

      {error ? (
        <View style={[styles.aviso, { backgroundColor: colors.danger[50], borderColor: colors.danger[200] }]} accessibilityRole="alert" testID="sugeridos-error">
          <Text style={{ color: colors.danger[700], fontSize: fontSize.sm }}>{error}</Text>
          <TouchableOpacity onPress={reintentar} accessibilityRole="button" accessibilityLabel="Reintentar" testID="sugeridos-reintentar">
            <Text style={{ color: colors.danger[700], fontWeight: fontWeight.semibold, fontSize: fontSize.sm }}>Reintentar</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {primeraCarga && <ActivityIndicator style={styles.cargando} color={colors.primary[600]} accessibilityLabel="Cargando personas sugeridas" />}

      {!primeraCarga && !hayAlgo && !error && (
        <Text style={[styles.vacio, { color: themeColors.text.secondary, backgroundColor: themeColors.slate[50] }]} testID="sugeridos-vacio">
          Todavía no encontramos personas que hagan este rubro. Cuando se sume alguien, aparece acá; mientras tanto, tu publicación sigue abierta a postulaciones.
        </Text>
      )}

      {hayAlgo && (
        <FlatList
          horizontal
          data={items}
          keyExtractor={(p) => p.id}
          renderItem={renderPersona}
          onEndReached={cargarMas}
          onEndReachedThreshold={0.6}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.lista}
          ListFooterComponent={hayMas && cargando ? <ActivityIndicator style={styles.pie} color={colors.primary[600]} /> : undefined}
          testID="carrusel-de-sugeridos"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  contenedor: { borderWidth: 1, borderRadius: borderRadius.xl, padding: spacing.md, marginVertical: spacing.sm },
  titulo: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  tituloTexto: { fontSize: fontSize.lg, fontWeight: fontWeight.semibold, flexShrink: 1 },
  aviso: { borderWidth: 1, borderRadius: borderRadius.lg, padding: spacing.sm, marginBottom: spacing.sm, fontSize: fontSize.xs, gap: spacing.xs },
  cargando: { paddingVertical: spacing.lg },
  vacio: { fontSize: fontSize.sm, padding: spacing.md, borderRadius: borderRadius.lg },
  lista: { gap: spacing.sm, paddingBottom: spacing.xs },
  pie: { alignSelf: 'center', marginHorizontal: spacing.md },
  tarjeta: { width: 250, borderWidth: 1, borderRadius: borderRadius.xl, padding: spacing.md, gap: spacing.sm },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  avatar: { width: 46, height: 46, borderRadius: 23 },
  avatarVacio: { justifyContent: 'center', alignItems: 'center' },
  avatarInicial: { fontSize: fontSize.lg, fontWeight: fontWeight.bold },
  cabeceraTexto: { flex: 1, minWidth: 0 },
  nombreFila: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  nombre: { fontSize: fontSize.base, fontWeight: fontWeight.semibold, flexShrink: 1 },
  insignia: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: borderRadius.sm },
  insigniaTexto: { fontSize: 10, fontWeight: fontWeight.bold },
  puntaje: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  puntajeTexto: { fontSize: fontSize.sm },
  profesion: { fontSize: fontSize.sm },
  etiquetas: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  etiqueta: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: borderRadius.full },
  etiquetaTexto: { fontSize: 11, fontWeight: fontWeight.medium },
  rubros: { fontSize: fontSize.xs, fontWeight: fontWeight.medium },
  lugarFila: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  lugar: { fontSize: fontSize.xs, flexShrink: 1 },
  acciones: { gap: spacing.sm, marginTop: spacing.xs },
  botonInvitar: { minHeight: 44, borderRadius: borderRadius.lg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md },
  botonInvitarTexto: { color: '#fff', fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  invitado: { minHeight: 44, borderRadius: borderRadius.lg, alignItems: 'center', justifyContent: 'center' },
  invitadoTexto: { fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  verPerfil: { textAlign: 'center', fontSize: fontSize.xs, fontWeight: fontWeight.semibold, textDecorationLine: 'underline', paddingVertical: spacing.xs },
  error: { fontSize: fontSize.xs },
});
