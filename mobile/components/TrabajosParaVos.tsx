import { useCallback } from 'react';
import { View, Text, TouchableOpacity, FlatList, ActivityIndicator, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Calendar, LocateFixed, MapPin, Sparkles, Star } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';
import { pedirTrabajosSugeridos } from '../services/sugerencias';
import { useCarruselInfinito } from '../hooks/useCarruselInfinito';
import { useMiUbicacion } from '../hooks/useMiUbicacion';
import { BotonDeInfo, TextoDeInfo, useInfoAyuda } from './InfoAyuda';
import { textoDeUbicacion } from '../../shared/busqueda/enLaPantalla';
import ImagenDelTrabajo from './ImagenDelTrabajo';
import {
  AVISO_DEL_ORIGEN_DEL_PUNTO,
  AYUDA_DE_TRABAJOS_SUGERIDOS,
  TITULO_DE_TRABAJOS_SUGERIDOS,
  etiquetasDeUnTrabajoSugerido,
  type OrigenDelPunto,
  type TrabajoSugerido,
} from '../../shared/sugerencias/sugerencias';
import { precioParaMostrar } from '../../shared/jobs/modalidadDePrecio';

/**
 * «Trabajos para vos» en la app (pedido del dueño, 2026-12-10): para quien ofrece servicios, un carrusel infinito con trabajos que van con sus intereses (rubros) y están cerca.
 * Espejo del de la web (`client/components/home/TrabajosParaVos.tsx`). Si la persona agrega su ubicación, se ordena por cercanía a ella (va redondeada a ~1 km y no se guarda);
 * si no, el servidor usa la dirección de su perfil y se lo decimos. Que quien publicó tenga cuenta PRO no cuenta ni se marca (2026-12-11); el orden lo decide el servidor.
 * La explicación va en la «i» del título (`InfoAyuda`).
 */
export default function TrabajosParaVos() {
  const router = useRouter();
  const { colors: themeColors } = useTheme();
  const { punto, estado, pedir, quitar } = useMiUbicacion();
  const info = useInfoAyuda();
  const claveDeLaUbicacion = punto ? `${punto.lat},${punto.lng}` : 'sin-punto';

  const pedirPagina = useCallback((pagina: number) => pedirTrabajosSugeridos(pagina, punto), [punto]);
  const { items, hayMas, cargando, error, extra: origen, cargarMas, reintentar } = useCarruselInfinito<TrabajoSugerido, OrigenDelPunto>(claveDeLaUbicacion, pedirPagina);

  const hayAlgo = items.length > 0;
  const primeraCarga = cargando && !hayAlgo && !error;
  const sinNada = !cargando && !hayAlgo && !error;
  // Sin trabajos que sugerir y con desde dónde medir, no se dibuja un cartel de más; sin desde dónde medir, se explica cómo conseguir sugerencias.
  if (sinNada && origen !== 'ninguno' && estado !== 'buscando') return null;

  // Lo de siempre vive en la «i» del título (pedido del dueño, 2026-12-11). A la vista queda solo lo que responde a lo que la persona acaba de tocar o pide algo: si la ubicación
  // no se pudo ver, se dice por qué Y desde dónde se mide en su lugar (la dirección del perfil); y si no hay desde dónde medir, cómo conseguirlo.
  const fallo = textoDeUbicacion(estado, 'app');
  const aviso = fallo ? [fallo, origen ? AVISO_DEL_ORIGEN_DEL_PUNTO[origen] : null].filter(Boolean).join(' ') : origen === 'ninguno' ? AVISO_DEL_ORIGEN_DEL_PUNTO.ninguno : null;

  const renderTrabajo = ({ item: job }: { item: TrabajoSugerido }) => {
    const etiquetas = etiquetasDeUnTrabajoSugerido(job.sugerencia);
    const calificacion = Number(job.client?.rating) || 0;
    const donde = [job.neighborhood, job.location].filter(Boolean).join(', ');
    return (
      <TouchableOpacity
        onPress={() => router.push(`/job/${job.id}` as any)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Ver el trabajo ${job.title}`}
        testID="trabajo-sugerido"
        style={[styles.tarjeta, { backgroundColor: themeColors.background, borderColor: themeColors.border }]}
      >
        <ImagenDelTrabajo trabajo={job} style={styles.imagen} />
        <View style={styles.cabecera}>
          {job.sugerencia?.invitado ? (
            <View style={[styles.insignia, { backgroundColor: colors.success[100] }]} testID="trabajo-te-invitaron">
              <Text style={[styles.insigniaTexto, { color: colors.success[800] }]}>Te invitaron</Text>
            </View>
          ) : null}
          <Text style={[styles.precio, { color: themeColors.text.primary }]}>{precioParaMostrar(job as any)}</Text>
        </View>
        <Text style={[styles.titulo, { color: themeColors.text.primary }]} numberOfLines={2}>{job.title}</Text>
        {etiquetas.length > 0 && (
          <View style={styles.etiquetas} testID="coincidencias-del-trabajo">
            {etiquetas.map((e) => (
              <View key={e} style={[styles.etiqueta, { backgroundColor: colors.success[100] }]}>
                <Text style={[styles.etiquetaTexto, { color: colors.success[800] }]}>{e}</Text>
              </View>
            ))}
          </View>
        )}
        {job.summary ? <Text style={[styles.resumen, { color: themeColors.text.secondary }]} numberOfLines={2}>{job.summary}</Text> : null}
        <View style={styles.pie}>
          {donde ? (
            <View style={styles.fila}>
              <MapPin size={12} color={themeColors.text.muted} strokeWidth={2} />
              <Text style={[styles.dato, { color: themeColors.text.muted }]} numberOfLines={1}>{donde}</Text>
            </View>
          ) : null}
          <View style={styles.fila}>
            <Calendar size={12} color={themeColors.text.muted} strokeWidth={2} />
            <Text style={[styles.dato, { color: themeColors.text.muted }]}>{new Date(job.startDate).toLocaleDateString('es-AR')}</Text>
            {calificacion > 0 && (
              <View style={styles.puntaje}>
                <Star size={12} color={colors.warning[500]} fill={colors.warning[500]} strokeWidth={2} />
                <Text style={[styles.dato, { color: themeColors.text.secondary }]}>{calificacion.toFixed(1)}</Text>
              </View>
            )}
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.contenedor, { backgroundColor: themeColors.card, borderColor: themeColors.border }]} testID="trabajos-para-vos">
      <View style={styles.encabezado}>
        <View style={styles.tituloFila}>
          <Sparkles size={18} color={themeColors.primary[600]} strokeWidth={2} />
          <Text style={[styles.tituloSeccion, { color: themeColors.text.primary }]}>{TITULO_DE_TRABAJOS_SUGERIDOS}</Text>
          <BotonDeInfo titulo={TITULO_DE_TRABAJOS_SUGERIDOS} abierto={info.abierto} alTocar={info.alternar} testID="info-trabajos-para-vos" />
        </View>
        {punto ? (
          <TouchableOpacity onPress={quitar} accessibilityRole="button" testID="quitar-ubicacion-sugeridos" style={[styles.botonUbicacion, { borderColor: themeColors.border }]}>
            <Text style={[styles.botonUbicacionTexto, { color: themeColors.text.secondary }]}>Quitar mi ubicación</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => void pedir()}
            disabled={estado === 'buscando'}
            accessibilityRole="button"
            accessibilityState={{ busy: estado === 'buscando' }}
            testID="usar-mi-ubicacion-sugeridos"
            style={[styles.botonUbicacion, { borderColor: themeColors.primary[600] }, estado === 'buscando' && { opacity: 0.6 }]}
          >
            <LocateFixed size={13} color={themeColors.primary[600]} strokeWidth={2} />
            <Text style={[styles.botonUbicacionTexto, { color: themeColors.primary[600] }]}>{estado === 'buscando' ? 'Buscando…' : 'Usar mi ubicación'}</Text>
          </TouchableOpacity>
        )}
      </View>
      <TextoDeInfo abierto={info.abierto} texto={AYUDA_DE_TRABAJOS_SUGERIDOS} testID="info-trabajos-para-vos-texto" />
      {aviso ? <Text style={[styles.origen, { color: themeColors.text.muted }]} testID="origen-de-la-ubicacion">{aviso}</Text> : null}

      {error ? (
        <View style={[styles.avisoDeError, { backgroundColor: colors.danger[50], borderColor: colors.danger[200] }]} accessibilityRole="alert" testID="trabajos-para-vos-error">
          <Text style={{ color: colors.danger[700], fontSize: fontSize.sm }}>{error}</Text>
          <TouchableOpacity onPress={reintentar} accessibilityRole="button" accessibilityLabel="Reintentar" testID="trabajos-para-vos-reintentar">
            <Text style={{ color: colors.danger[700], fontWeight: fontWeight.semibold, fontSize: fontSize.sm }}>Reintentar</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {primeraCarga && <ActivityIndicator style={styles.cargando} color={colors.primary[600]} accessibilityLabel="Cargando trabajos sugeridos" />}

      {sinNada && (
        <Text style={[styles.vacio, { color: themeColors.text.secondary, backgroundColor: themeColors.slate[50] }]} testID="trabajos-para-vos-vacio">
          Todavía no tenemos trabajos para sugerirte. Elegí tus rubros en tu perfil o tocá «Usar mi ubicación» y te mostramos los que están cerca.
        </Text>
      )}

      {hayAlgo && (
        <FlatList
          horizontal
          data={items}
          keyExtractor={(j) => j.id}
          renderItem={renderTrabajo}
          onEndReached={cargarMas}
          onEndReachedThreshold={0.6}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.lista}
          ListFooterComponent={hayMas && cargando ? <ActivityIndicator style={styles.cargandoMas} color={colors.primary[600]} /> : undefined}
          testID="carrusel-de-trabajos"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  contenedor: { borderWidth: 1, borderRadius: borderRadius.xl, padding: spacing.md, marginBottom: spacing.md },
  encabezado: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' },
  tituloFila: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  tituloSeccion: { fontSize: fontSize.lg, fontWeight: fontWeight.semibold, flexShrink: 1 },
  botonUbicacion: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: borderRadius.lg, paddingHorizontal: spacing.md, minHeight: 44, justifyContent: 'center' },
  botonUbicacionTexto: { fontSize: fontSize.xs, fontWeight: fontWeight.semibold },
  origen: { fontSize: fontSize.xs, marginTop: spacing.xs, marginBottom: spacing.sm },
  avisoDeError: { borderWidth: 1, borderRadius: borderRadius.lg, padding: spacing.sm, marginVertical: spacing.sm, gap: spacing.xs },
  cargando: { paddingVertical: spacing.lg },
  cargandoMas: { alignSelf: 'center', marginHorizontal: spacing.md },
  vacio: { fontSize: fontSize.sm, padding: spacing.md, borderRadius: borderRadius.lg, marginTop: spacing.sm },
  lista: { gap: spacing.sm, paddingTop: spacing.sm, paddingBottom: spacing.xs },
  tarjeta: { width: 260, borderWidth: 1, borderRadius: borderRadius.xl, padding: spacing.md, gap: spacing.sm, overflow: 'hidden' },
  imagen: { height: 110, marginTop: -spacing.md, marginHorizontal: -spacing.md },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  insignia: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: borderRadius.sm },
  insigniaTexto: { fontSize: 10, fontWeight: fontWeight.bold },
  precio: { marginLeft: 'auto', fontSize: fontSize.base, fontWeight: fontWeight.bold },
  titulo: { fontSize: fontSize.base, fontWeight: fontWeight.bold },
  etiquetas: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  etiqueta: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: borderRadius.full },
  etiquetaTexto: { fontSize: 11, fontWeight: fontWeight.medium },
  resumen: { fontSize: fontSize.sm },
  pie: { gap: 4, marginTop: 'auto' },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dato: { fontSize: fontSize.xs, flexShrink: 1 },
  puntaje: { flexDirection: 'row', alignItems: 'center', gap: 3, marginLeft: 'auto' },
});
