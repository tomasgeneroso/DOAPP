import { View, Text, StyleSheet } from 'react-native';
import { reglasDelPresupuestoAntesDePagar } from '../../shared/jobs/cambioDePresupuesto';
import { useTheme } from '../context/ThemeContext';

/** En el resumen previo al pago: cuándo se va a poder cambiar el presupuesto y cuándo no. El texto sale de la regla que hace cumplir el servidor. */
export default function ReglasDelPresupuesto({ startDate }: { startDate?: string | null }) {
  const { colors } = useTheme();
  const { reglas, atencion } = reglasDelPresupuestoAntesDePagar({ startDate });
  return (
    <View testID="reglas-del-presupuesto" style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text accessibilityRole="header" style={[styles.titulo, { color: colors.text.primary }]}>¿Cuándo vas a poder cambiar el presupuesto?</Text>
      {atencion ? <Text style={styles.atencion}>{atencion}</Text> : null}
      {reglas.map((r) => (
        <View key={r.cuando} style={[styles.regla, { borderTopColor: colors.border }]}>
          <Text style={[styles.cuando, { color: colors.text.primary }]}>{r.cuando}</Text>
          <Text style={[styles.que, { color: colors.text.secondary }]}>{r.que}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, padding: 16, borderWidth: 1, marginBottom: 12 },
  titulo: { fontSize: 15, fontWeight: '700', marginBottom: 8 },
  atencion: { fontSize: 13, fontWeight: '600', color: '#78350f', backgroundColor: '#fef3c7', borderRadius: 10, padding: 10, marginBottom: 8 },
  regla: { borderTopWidth: 1, paddingVertical: 8 },
  cuando: { fontSize: 13, fontWeight: '700' },
  que: { fontSize: 13, marginTop: 2, lineHeight: 18 },
});
