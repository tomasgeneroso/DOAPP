import { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { pesosDelDesglose, type DesgloseDelCobro } from '../../shared/pagos/desgloseDelCobro';
import { spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';

/**
 * De dónde sale lo que cobra quien trabajó (hallazgo 21 del informe UX, pedido del dueño 2026-12-10). Mismos datos y mismas frases que la web:
 * vienen del servidor y de `shared/pagos/desgloseDelCobro.ts`. Si lo registrado no coincide con lo que corresponde, lo dice con la diferencia.
 */
export function DesgloseDelCobroDetalle({ desglose }: { desglose: DesgloseDelCobro }) {
  return (
    <View testID="desglose-del-cobro" style={styles.caja}>
      {desglose.renglones.map((r) => (
        <View key={r.clave} style={styles.renglon}>
          <Text style={[styles.rotulo, r.clave === 'corresponde' && styles.fuerte]}>{r.rotulo}</Text>
          <Text style={[styles.monto, r.clave === 'corresponde' && styles.fuerte]}>
            {r.monto < 0 ? '−' : ''}
            {pesosDelDesglose(Math.abs(r.monto))}
          </Text>
        </View>
      ))}
      <Text style={styles.nota}>{desglose.sinDescuentos}</Text>
      {desglose.aviso && (
        <Text testID="desglose-aviso" style={styles.aviso}>
          {desglose.aviso}
        </Text>
      )}
    </View>
  );
}

/** El desglose plegado bajo un movimiento del historial. */
export default function DesgloseDelCobroPlegable({ desglose }: { desglose?: DesgloseDelCobro | null }) {
  const [abierto, setAbierto] = useState(false);
  if (!desglose) return null;
  return (
    <View style={{ marginTop: spacing.xs }}>
      <TouchableOpacity onPress={() => setAbierto((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: abierto }} testID="desglose-del-cobro-boton">
        <Text style={[styles.enlace, desglose.aviso ? { color: '#b45309' } : null]}>
          {desglose.aviso ? 'Ver por qué el monto es distinto' : 'Ver cómo se calculó'} {abierto ? '▲' : '▼'}
        </Text>
      </TouchableOpacity>
      {abierto && <DesgloseDelCobroDetalle desglose={desglose} />}
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { marginTop: spacing.xs, borderWidth: 1, borderColor: '#d1d5db', borderRadius: borderRadius.md, padding: spacing.sm, backgroundColor: '#ffffff' },
  renglon: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm, paddingVertical: 3 },
  rotulo: { flex: 1, fontSize: fontSize.xs, color: '#1f2937' },
  monto: { fontSize: fontSize.xs, color: '#1f2937' },
  fuerte: { fontWeight: fontWeight.bold },
  nota: { fontSize: 11, color: '#4b5563', marginTop: 6, lineHeight: 15 },
  aviso: { fontSize: 11, color: '#78350f', backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fcd34d', borderRadius: borderRadius.sm, padding: 6, marginTop: 6, lineHeight: 15 },
  enlace: { fontSize: fontSize.xs, color: '#0369a1', fontWeight: fontWeight.semibold },
});
