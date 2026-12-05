import { useState } from 'react';
import { View, Text, TouchableOpacity, Image, ScrollView, Modal, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Briefcase, ChevronRight, ClipboardList, X } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';
import { estadoDelTrabajo, rotuloDelRol, type TrabajoRealizado } from '../services/trabajoDeLaPublicacion';

/**
 * El trabajo de una publicación de un trabajo compartido, en la app (pedido del dueño, 2026-12-02; la web ya lo tenía): se puede abrir («Ver el trabajo») y las fotos del PEDIDO, lo que había
 * que arreglar, se ven aparte de las del trabajo terminado (la galería de la publicación). Tocar una foto la abre grande.
 */
export default function TrabajoDeLaPublicacion({ trabajo }: { trabajo: TrabajoRealizado }) {
  const router = useRouter();
  const { colors: themeColors } = useTheme();
  const [abierta, setAbierta] = useState<{ url: string; texto: string } | null>(null);
  return (
    <View style={styles.contenedor} testID="trabajo-de-la-publicacion">
      <TouchableOpacity
        style={[styles.tarjeta, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}
        onPress={() => router.push(`/job/${trabajo.id}` as any)}
        accessibilityRole="button"
        accessibilityLabel={`Ver el trabajo ${trabajo.title}`}
        testID="ver-el-trabajo-realizado"
      >
        <View style={[styles.icono, { backgroundColor: colors.primary[50] }]}>
          <Briefcase size={18} color={colors.primary[600]} />
        </View>
        <View style={styles.textos}>
          <Text style={[styles.rotulo, { color: themeColors.text.muted }]}>{rotuloDelRol(trabajo.rolDelAutor)}</Text>
          <Text style={[styles.titulo, { color: themeColors.text.primary }]} numberOfLines={2}>{trabajo.title}</Text>
          {!!trabajo.status && <Text style={[styles.estado, { color: themeColors.text.secondary }]}>{estadoDelTrabajo(trabajo.status)}</Text>}
        </View>
        <Text style={[styles.ver, { color: colors.primary[600] }]}>Ver el trabajo</Text>
        <ChevronRight size={16} color={colors.primary[600]} />
      </TouchableOpacity>

      {trabajo.fotosDelPedido.length > 0 && (
        <View style={styles.pedido} testID="fotos-del-pedido">
          <View style={styles.pedidoTitulo}>
            <ClipboardList size={16} color={colors.warning[600]} />
            <Text style={[styles.pedidoTexto, { color: themeColors.text.primary }]}>Fotos del pedido</Text>
            <Text style={[styles.pedidoAclaracion, { color: themeColors.text.muted }]}>· lo que había que arreglar</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.fotos}>
            {trabajo.fotosDelPedido.map((f) => (
              <View key={f.url} style={styles.foto}>
                <TouchableOpacity onPress={() => setAbierta({ url: f.url, texto: f.caption || trabajo.title })} accessibilityRole="imagebutton" accessibilityLabel={f.caption || `Foto del pedido de ${trabajo.title}`}>
                  <Image source={{ uri: f.url }} style={[styles.imagen, { backgroundColor: themeColors.border }]} />
                </TouchableOpacity>
                {!!f.caption && <Text style={[styles.pie, { color: themeColors.text.muted }]} numberOfLines={1}>{f.caption}</Text>}
              </View>
            ))}
          </ScrollView>
        </View>
      )}

      <Modal visible={!!abierta} transparent animationType="fade" onRequestClose={() => setAbierta(null)}>
        <View style={styles.fondo}>
          <TouchableOpacity style={styles.cerrar} onPress={() => setAbierta(null)} accessibilityRole="button" accessibilityLabel="Cerrar la foto">
            <X size={26} color="#fff" />
          </TouchableOpacity>
          {!!abierta && <Image source={{ uri: abierta.url }} style={styles.grande} resizeMode="contain" accessibilityLabel={abierta.texto} />}
          {!!abierta && <Text style={styles.leyenda} numberOfLines={2}>{abierta.texto}</Text>}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  contenedor: { marginBottom: spacing.lg },
  tarjeta: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: borderRadius.lg, borderWidth: 1 },
  icono: { width: 36, height: 36, borderRadius: borderRadius.md, alignItems: 'center', justifyContent: 'center' },
  textos: { flex: 1, gap: 1 },
  rotulo: { fontSize: fontSize.xs },
  titulo: { fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  estado: { fontSize: fontSize.xs },
  ver: { fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  pedido: { marginTop: spacing.md, gap: spacing.sm },
  pedidoTitulo: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  pedidoTexto: { fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  pedidoAclaracion: { fontSize: fontSize.xs },
  fotos: { gap: spacing.sm },
  foto: { width: 128 },
  imagen: { width: 128, height: 96, borderRadius: borderRadius.md },
  pie: { fontSize: fontSize.xs, marginTop: 2 },
  fondo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  cerrar: { position: 'absolute', top: 48, right: spacing.lg, padding: spacing.sm, zIndex: 2 },
  grande: { width: '100%', height: '75%' },
  leyenda: { color: '#fff', marginTop: spacing.md, textAlign: 'center' },
});
