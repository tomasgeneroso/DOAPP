import { View, Text, StyleSheet } from 'react-native';
import { Clock } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';
import { horarioPorDia } from '../../shared/perfil/horarioDisponible';

/**
 * El horario disponible de una persona en su perfil, si lo hizo público (pedido del dueño, 2026-12-02). Usa la misma regla que la web (`shared/perfil/horarioDisponible.ts`):
 * solo tramos válidos, de lunes a domingo y en hora de Argentina. El servidor manda el horario solo cuando es público; sin tramos no se dibuja nada.
 */
export default function HorarioDisponible({ tramos, nombre }: { tramos?: unknown; nombre?: string }) {
  const { colors: themeColors } = useTheme();
  const dias = horarioPorDia(tramos);
  if (dias.length === 0) return null;
  return (
    <View style={[styles.tarjeta, { backgroundColor: themeColors.card, borderColor: themeColors.border }]} accessibilityLabel="Horario disponible" testID="horario-disponible">
      <View style={styles.titulo}>
        <Clock size={18} color={themeColors.primary[600]} />
        <Text style={[styles.tituloTexto, { color: themeColors.text.primary }]}>Horario disponible</Text>
        <Text style={[styles.zona, { color: themeColors.text.muted }]}>· hora de Argentina</Text>
      </View>
      {dias.map((d) => (
        <View key={d.dia} style={styles.fila} testID={`horario-${d.nombre.toLowerCase()}`}>
          <Text style={[styles.dia, { color: themeColors.text.primary }]}>{d.nombre}</Text>
          <Text style={[styles.tramos, { color: themeColors.text.secondary }]}>{d.tramos.map((t) => `${t.desde} a ${t.hasta}`).join(' · ')}</Text>
        </View>
      ))}
      <Text style={[styles.pie, { color: themeColors.text.muted }]}>
        ¿Necesitás otro horario? Escribile a {nombre?.split(' ')[0] || 'esta persona'}: muchas veces se puede arreglar.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tarjeta: { marginHorizontal: spacing.lg, marginTop: spacing.md, marginBottom: spacing.xl, padding: spacing.lg, borderRadius: borderRadius.lg, borderWidth: 1, gap: spacing.xs },
  titulo: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.xs },
  tituloTexto: { fontSize: fontSize.base, fontWeight: fontWeight.semibold },
  zona: { fontSize: fontSize.xs },
  fila: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  dia: { width: 92, fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  tramos: { flex: 1, fontSize: fontSize.sm },
  pie: { marginTop: spacing.sm, fontSize: fontSize.xs },
});
