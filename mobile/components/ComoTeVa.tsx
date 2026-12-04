import { View, Text, StyleSheet } from 'react-native';
import { TrendingUp } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';
import type { Lectura } from '../../shared/promocion/rendimiento';
import { NOTA_DE_MEDICION, datosDelResumen, type ResumenDePromocion } from '../services/promocionDePerfil';

/** El tono de cada frase de la lectura: verde (va bien), ámbar (atención) o neutro. Translúcido para que se lea igual en claro y en oscuro. */
const FONDO_DE_LA_LECTURA: Record<Lectura['tono'], { fondo: string; borde: string }> = {
  bien: { fondo: 'rgba(16,185,129,0.14)', borde: 'rgba(16,185,129,0.45)' },
  atencion: { fondo: 'rgba(245,158,11,0.16)', borde: 'rgba(245,158,11,0.5)' },
  neutro: { fondo: 'rgba(148,163,184,0.14)', borde: 'rgba(148,163,184,0.45)' },
};

/**
 * «Cómo te va»: los números de todos los días de promoción ya empezados y qué dicen, con qué probar para mejorar (pedido del dueño, 2026-12-02; la web lo muestra igual en Configuración →
 * Promoción). Lo calcula el servidor con `shared/promocion/rendimiento.ts`: acá solo se dibuja. Un número que no se pudo calcular dice qué falta, nunca un cero inventado.
 */
export default function ComoTeVa({ resumen }: { resumen: ResumenDePromocion }) {
  const { colors: themeColors } = useTheme();
  const datos = datosDelResumen(resumen);
  return (
    <View style={[styles.tarjeta, { backgroundColor: themeColors.card, borderColor: themeColors.border }]} testID="rendimiento-de-mis-promociones">
      <View style={styles.cabecera}>
        <TrendingUp size={18} color={themeColors.primary[600]} />
        <Text style={[styles.titulo, { color: themeColors.text.primary }]}>Cómo te va</Text>
        <Text style={[styles.dias, { color: themeColors.text.muted }]}>
          · {resumen.diasContados} {resumen.diasContados === 1 ? 'día ya empezado' : 'días ya empezados'}
        </Text>
      </View>
      <View style={styles.grilla}>
        {datos.map((d) => (
          <View key={d.clave} style={[styles.dato, { backgroundColor: themeColors.background }]} testID={`dato-${d.clave}`}>
            <Text style={[styles.datoTitulo, { color: themeColors.text.muted }]}>{d.titulo}</Text>
            <Text style={[styles.datoValor, { color: themeColors.text.primary }]}>{d.valor}</Text>
            {!!d.detalle && <Text style={[styles.datoDetalle, { color: themeColors.text.muted }]}>{d.detalle}</Text>}
          </View>
        ))}
      </View>
      {resumen.lectura.length > 0 && (
        <View style={styles.lectura} testID="lectura-de-mis-promociones" accessibilityLabel="Qué dicen los números">
          {resumen.lectura.map((l, i) => (
            <View key={i} style={[styles.frase, { backgroundColor: FONDO_DE_LA_LECTURA[l.tono].fondo, borderColor: FONDO_DE_LA_LECTURA[l.tono].borde }]}>
              <Text style={[styles.fraseTexto, { color: themeColors.text.primary }]}>{l.texto}</Text>
            </View>
          ))}
        </View>
      )}
      <Text style={[styles.nota, { color: themeColors.text.muted }]}>{NOTA_DE_MEDICION}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tarjeta: { padding: spacing.lg, borderRadius: borderRadius.lg, borderWidth: 1, gap: spacing.md, marginBottom: spacing.lg },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' },
  titulo: { fontSize: fontSize.base, fontWeight: fontWeight.semibold },
  dias: { fontSize: fontSize.xs },
  grilla: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  dato: { flexGrow: 1, flexBasis: '47%', padding: spacing.md, borderRadius: borderRadius.md, gap: 2 },
  datoTitulo: { fontSize: fontSize.xs },
  datoValor: { fontSize: fontSize.lg, fontWeight: fontWeight.semibold },
  datoDetalle: { fontSize: fontSize.xs },
  lectura: { gap: spacing.xs },
  frase: { padding: spacing.md, borderRadius: borderRadius.md, borderWidth: 1 },
  fraseTexto: { fontSize: fontSize.xs, lineHeight: 18 },
  nota: { fontSize: fontSize.xs },
});
