import { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { cuandoSePuedeEditar, TITULO_CUANDO_SE_PUEDE_EDITAR } from '../../shared/jobs/cuandoSePuedeEditar';
import { useTheme } from '../context/ThemeContext';

/**
 * En el resumen previo al pago: cuándo se puede editar el contrato —el precio y todo lo demás— y cuándo no (pedido del dueño, 2026-12-05). Va plegado; el aviso de «tu trabajo
 * empieza pronto» se ve siempre. El texto sale de las reglas que hace cumplir el servidor (`shared/jobs/cuandoSePuedeEditar.ts`).
 */
export default function ReglasDelPresupuesto({ startDate }: { startDate?: string | null }) {
  const { colors } = useTheme();
  const { resumen, atencion, grupos } = cuandoSePuedeEditar({ startDate });
  const [abierto, setAbierto] = useState(false);
  return (
    <View testID="reglas-del-presupuesto" style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityState={{ expanded: abierto }}
        accessibilityLabel={`${TITULO_CUANDO_SE_PUEDE_EDITAR}. ${abierto ? 'Tocá para cerrar' : 'Tocá para ver'}`}
        onPress={() => setAbierto((v) => !v)}
        style={styles.cabecera}
      >
        <Text accessibilityRole="header" style={[styles.titulo, { color: colors.text.primary }]}>{TITULO_CUANDO_SE_PUEDE_EDITAR}</Text>
        <Text style={[styles.flecha, { color: colors.text.secondary }]}>{abierto ? '▲' : '▼'}</Text>
      </TouchableOpacity>
      <Text style={[styles.resumen, { color: colors.text.secondary }]}>{resumen}</Text>
      {atencion ? <Text style={styles.atencion}>{atencion}</Text> : null}
      {abierto &&
        grupos.map((g) => (
          <View key={g.clave} testID={`reglas-de-${g.clave}`} style={styles.grupo}>
            <Text style={[styles.tituloDelGrupo, { color: colors.text.primary }]}>{g.titulo}</Text>
            {g.reglas.map((r) => (
              <View key={r.cuando} style={[styles.regla, { borderTopColor: colors.border }]}>
                <Text style={[styles.cuando, { color: colors.text.primary }]}>{r.cuando}</Text>
                <Text style={[styles.que, { color: colors.text.secondary }]}>{r.que}</Text>
              </View>
            ))}
          </View>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, padding: 16, borderWidth: 1, marginBottom: 12 },
  cabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  titulo: { fontSize: 15, fontWeight: '700', flex: 1 },
  flecha: { fontSize: 12 },
  resumen: { fontSize: 13, lineHeight: 18, marginTop: 6 },
  atencion: { fontSize: 13, fontWeight: '600', color: '#78350f', backgroundColor: '#fef3c7', borderRadius: 10, padding: 10, marginTop: 8 },
  grupo: { marginTop: 12 },
  tituloDelGrupo: { fontSize: 14, fontWeight: '700', marginBottom: 2 },
  regla: { borderTopWidth: 1, paddingVertical: 8 },
  cuando: { fontSize: 13, fontWeight: '700' },
  que: { fontSize: 13, marginTop: 2, lineHeight: 18 },
});
