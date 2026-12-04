import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Image, ActivityIndicator, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Briefcase, FileText } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';
import {
  cuentaDePublicaciones,
  cuentaDeTrabajos,
  textoSinEtiquetas,
  tituloDelEtiquetado,
  traerEtiquetado,
  trabajosDeLasPublicaciones,
  type PublicacionEtiquetada,
} from '../services/etiquetado';
import { estadoDelTrabajo } from '../services/trabajoDeLaPublicacion';

const fecha = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('es-AR', { year: 'numeric', month: 'short', day: 'numeric' });
};

/**
 * «Etiquetado» en el perfil, en la app (pedido del dueño, 2026-12-02: es PÚBLICO, lo ve cualquiera en cualquier perfil). Las publicaciones donde etiquetaron a la persona y los trabajos
 * de esas publicaciones. Quien apagó «que me etiqueten» llega con la lista vacía. Si la carga falla se dice (no se confunde con «todavía no hay nada») y se puede reintentar.
 */
export default function EtiquetadoEnElPerfil({ userId, nombre, esPropio }: { userId: string; nombre?: string; esPropio: boolean }) {
  const router = useRouter();
  const { colors: themeColors } = useTheme();
  const [publicaciones, setPublicaciones] = useState<PublicacionEtiquetada[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    let vivo = true;
    setPublicaciones(null);
    setFallo(false);
    void traerEtiquetado(userId).then((lista) => {
      if (!vivo) return;
      if (lista === null) setFallo(true);
      else setPublicaciones(lista);
    });
    return () => {
      vivo = false;
    };
  }, [userId, intento]);

  const trabajos = trabajosDeLasPublicaciones(publicaciones ?? []);

  return (
    <View testID="etiquetado-en-el-perfil">
      <View style={[styles.tarjeta, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
        <Text style={[styles.titulo, { color: themeColors.text.primary }]}>{tituloDelEtiquetado(esPropio, nombre)}</Text>
        {publicaciones !== null && <Text style={[styles.cuenta, { color: themeColors.text.muted }]}>{cuentaDePublicaciones(publicaciones.length)}</Text>}

        {publicaciones === null && !fallo ? (
          <ActivityIndicator style={styles.cargando} color={colors.primary[600]} accessibilityLabel="Cargando" />
        ) : fallo ? (
          <View style={styles.vacio}>
            <Text style={[styles.textoVacio, { color: themeColors.text.secondary }]} accessibilityRole="alert">
              No pudimos cargar las etiquetas. Probá de nuevo en un momento.
            </Text>
            <TouchableOpacity onPress={() => setIntento((n) => n + 1)} accessibilityRole="button" accessibilityLabel="Reintentar">
              <Text style={{ color: colors.primary[600], fontWeight: fontWeight.medium }}>Reintentar</Text>
            </TouchableOpacity>
          </View>
        ) : publicaciones && publicaciones.length === 0 ? (
          <View style={styles.vacio} testID="etiquetado-vacio">
            <FileText size={40} color={themeColors.text.muted} />
            <Text style={[styles.textoVacio, { color: themeColors.text.secondary }]}>{textoSinEtiquetas(esPropio, nombre)}</Text>
          </View>
        ) : (
          (publicaciones ?? []).map((p) => (
            <TouchableOpacity
              key={p.id}
              style={[styles.fila, { borderColor: themeColors.border }]}
              onPress={() => router.push(`/blog/${p.id}` as any)}
              accessibilityRole="button"
              accessibilityLabel={`Abrir la publicación ${p.title || 'sin título'}`}
              testID="publicacion-etiquetada"
            >
              {!!p.image && <Image source={{ uri: p.image }} style={[styles.foto, { backgroundColor: themeColors.border }]} />}
              <View style={styles.filaTexto}>
                <Text style={[styles.filaTitulo, { color: themeColors.text.primary }]} numberOfLines={2}>{p.title || 'Publicación sin título'}</Text>
                {!!p.description && <Text style={[styles.filaDescripcion, { color: themeColors.text.secondary }]} numberOfLines={2}>{p.description}</Text>}
                <Text style={[styles.filaPie, { color: themeColors.text.muted }]}>{p.autor ? `De ${p.autor.name} · ` : ''}{fecha(p.createdAt)}</Text>
              </View>
            </TouchableOpacity>
          ))
        )}
      </View>

      {trabajos.length > 0 && (
        <View style={[styles.tarjeta, { backgroundColor: themeColors.card, borderColor: themeColors.border }]} testID="trabajos-etiquetado">
          <Text style={[styles.titulo, { color: themeColors.text.primary }]}>Trabajos de esas publicaciones</Text>
          <Text style={[styles.cuenta, { color: themeColors.text.muted }]}>{cuentaDeTrabajos(trabajos.length)}</Text>
          {trabajos.map((t) => (
            <TouchableOpacity
              key={t.id}
              style={[styles.fila, styles.filaTrabajo, { borderColor: themeColors.border }]}
              onPress={() => router.push(`/job/${t.id}` as any)}
              accessibilityRole="button"
              accessibilityLabel={`Abrir el trabajo ${t.title}`}
            >
              <Briefcase size={18} color={themeColors.text.muted} />
              <View style={styles.filaTexto}>
                <Text style={[styles.filaTitulo, { color: themeColors.text.primary }]} numberOfLines={2}>{t.title}</Text>
                <Text style={[styles.filaPie, { color: themeColors.text.muted }]}>En la publicación «{t.enLaPublicacion || 'sin título'}»</Text>
              </View>
              <Text style={[styles.estado, { color: themeColors.text.secondary, backgroundColor: themeColors.border }]}>{estadoDelTrabajo(t.status)}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tarjeta: { marginHorizontal: spacing.lg, marginTop: spacing.md, padding: spacing.lg, borderRadius: borderRadius.lg, borderWidth: 1, gap: spacing.sm },
  titulo: { fontSize: fontSize.base, fontWeight: fontWeight.semibold },
  cuenta: { fontSize: fontSize.xs },
  cargando: { paddingVertical: spacing.xl },
  vacio: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.lg },
  textoVacio: { fontSize: fontSize.sm, textAlign: 'center' },
  fila: { flexDirection: 'row', gap: spacing.md, padding: spacing.md, borderRadius: borderRadius.md, borderWidth: 1, alignItems: 'center' },
  filaTrabajo: { alignItems: 'center' },
  foto: { width: 56, height: 56, borderRadius: borderRadius.md },
  filaTexto: { flex: 1, gap: 2 },
  filaTitulo: { fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  filaDescripcion: { fontSize: fontSize.xs },
  filaPie: { fontSize: fontSize.xs },
  estado: { fontSize: fontSize.xs, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: borderRadius.full, overflow: 'hidden' },
});
