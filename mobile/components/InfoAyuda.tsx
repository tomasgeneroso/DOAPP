import { useCallback, useState } from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Info } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { borderRadius, fontSize, spacing } from '../constants/theme';

/**
 * El botoncito «i» de la app (pedido del dueño, 2026-12-11: «poner en i al lado de Trabajos para vos»). En la web es un globo que sale al pasar el mouse
 * (`client/components/ui/InfoIcono.tsx`); en el teléfono no hay «pasar por encima»: se toca la «i» y el texto se despliega debajo del título; se toca de nuevo y se pliega.
 *
 * Se usa en dos piezas porque la «i» va en la fila del título y el texto va debajo de ella:
 *   const info = useInfoAyuda();
 *   <BotonDeInfo titulo="Trabajos para vos" abierto={info.abierto} alTocar={info.alternar} />   // junto al título
 *   <TextoDeInfo abierto={info.abierto} texto={AYUDA} />                                         // debajo de la fila
 * Accesible: el botón tiene nombre («Más información: …»), dice si está desplegado (`expanded`) y su área táctil llega a 44 puntos.
 */
export function useInfoAyuda() {
  const [abierto, setAbierto] = useState(false);
  const alternar = useCallback(() => setAbierto((v) => !v), []);
  return { abierto, alternar };
}

export function BotonDeInfo({ titulo, abierto, alTocar, testID = 'info-ayuda' }: { titulo: string; abierto: boolean; alTocar: () => void; testID?: string }) {
  const { colors: themeColors } = useTheme();
  return (
    <TouchableOpacity
      onPress={alTocar}
      accessibilityRole="button"
      accessibilityLabel={`Más información: ${titulo}`}
      accessibilityState={{ expanded: abierto }}
      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      testID={testID}
      style={styles.boton}
    >
      <Info size={16} color={abierto ? themeColors.primary[600] : themeColors.text.muted} strokeWidth={2} />
    </TouchableOpacity>
  );
}

export function TextoDeInfo({ abierto, texto, testID = 'info-ayuda-texto' }: { abierto: boolean; texto: string; testID?: string }) {
  const { colors: themeColors } = useTheme();
  if (!abierto) return null;
  return (
    <View style={[styles.caja, { backgroundColor: themeColors.slate[50], borderColor: themeColors.border }]} testID={testID}>
      <Text style={[styles.texto, { color: themeColors.text.secondary }]}>{texto}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  boton: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  caja: { borderWidth: 1, borderRadius: borderRadius.lg, padding: spacing.sm, marginTop: spacing.xs },
  texto: { fontSize: fontSize.xs, lineHeight: 16 },
});
