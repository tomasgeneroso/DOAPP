import { useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Alert, StyleSheet } from 'react-native';
import { Briefcase, Download } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';
import { textoDelPeriodo, type PuestoDeExperiencia } from '../../shared/perfil/experiencia';
import { descargarCurriculum } from '../services/experienciaDelPerfil';

/**
 * La experiencia laboral y el currículum de una persona en su perfil, en la app (pedido del dueño, 2026-12-08; la web ya lo tenía). El servidor manda `experiencia` y `tieneCurriculum`
 * SOLO si la persona encendió la sección: sin `experiencia` (apagada) no se dibuja nada, y encendida pero vacía y sin currículum tampoco. Descargar pide un enlace firmado y lo abre
 * con el navegador del teléfono. Los períodos salen de `shared/perfil/experiencia.ts` (misma regla que la web).
 */
export function ListaDePuestos({ puestos }: { puestos: PuestoDeExperiencia[] }) {
  const { colors: themeColors } = useTheme();
  return (
    <View style={styles.lista} testID="lista-de-experiencia">
      {puestos.map((p) => (
        <View key={p.id} style={[styles.puesto, { borderLeftColor: themeColors.primary[600] }]} testID="puesto-de-experiencia">
          <Text style={[styles.puestoTitulo, { color: themeColors.text.primary }]}>{p.puesto}</Text>
          {!!p.lugar && <Text style={[styles.puestoLugar, { color: themeColors.text.secondary }]}>{p.lugar}</Text>}
          <Text style={[styles.puestoPeriodo, { color: themeColors.text.muted }]}>{textoDelPeriodo(p)}</Text>
          {!!p.descripcion && <Text style={[styles.puestoDescripcion, { color: themeColors.text.secondary }]}>{p.descripcion}</Text>}
        </View>
      ))}
    </View>
  );
}

export function BotonDescargarCurriculum({ userId, etiqueta = 'Descargar currículum' }: { userId: string; etiqueta?: string }) {
  const [bajando, setBajando] = useState(false);

  const bajar = async () => {
    if (bajando) return;
    setBajando(true);
    try {
      const motivo = await descargarCurriculum(userId);
      if (motivo) Alert.alert('Currículum', motivo);
    } finally {
      setBajando(false);
    }
  };

  return (
    <TouchableOpacity
      onPress={bajar}
      disabled={bajando}
      style={[styles.descargar, { backgroundColor: colors.primary[600], opacity: bajando ? 0.7 : 1 }]}
      accessibilityRole="button"
      accessibilityLabel={etiqueta}
      testID="descargar-curriculum"
    >
      {bajando ? <ActivityIndicator size="small" color="#fff" /> : <Download size={16} color="#fff" />}
      <Text style={styles.descargarTexto}>{etiqueta}</Text>
    </TouchableOpacity>
  );
}

export default function ExperienciaEnElPerfil({
  userId,
  experiencia,
  tieneCurriculum,
}: {
  userId: string;
  /** Undefined = la persona no muestra la sección (el servidor no manda nada). */
  experiencia?: PuestoDeExperiencia[];
  tieneCurriculum?: boolean;
}) {
  const { colors: themeColors } = useTheme();
  if (!Array.isArray(experiencia)) return null;
  if (experiencia.length === 0 && !tieneCurriculum) return null;

  return (
    <View style={[styles.tarjeta, { backgroundColor: themeColors.card, borderColor: themeColors.border }]} accessibilityLabel="Experiencia" testID="experiencia-del-perfil">
      <View style={styles.titulo}>
        <Briefcase size={18} color={themeColors.primary[600]} />
        <Text style={[styles.tituloTexto, { color: themeColors.text.primary }]}>Experiencia</Text>
      </View>
      {experiencia.length > 0 && <ListaDePuestos puestos={experiencia} />}
      {tieneCurriculum && <BotonDescargarCurriculum userId={userId} />}
    </View>
  );
}

const styles = StyleSheet.create({
  tarjeta: { marginHorizontal: spacing.lg, marginTop: spacing.md, padding: spacing.lg, borderRadius: borderRadius.lg, borderWidth: 1, gap: spacing.md },
  titulo: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  tituloTexto: { fontSize: fontSize.base, fontWeight: fontWeight.semibold },
  lista: { gap: spacing.md },
  puesto: { borderLeftWidth: 2, paddingLeft: spacing.md, gap: 2 },
  puestoTitulo: { fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  puestoLugar: { fontSize: fontSize.sm },
  puestoPeriodo: { fontSize: fontSize.xs },
  puestoDescripcion: { fontSize: fontSize.sm, marginTop: spacing.xs },
  descargar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, borderRadius: borderRadius.md },
  descargarTexto: { color: '#fff', fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
});
