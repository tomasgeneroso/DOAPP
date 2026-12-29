import { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FileText, Check, LogOut } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { post } from '../services/api';
import { cambioVigente } from '../../shared/legal/cambiosDePoliticas';
import { VERSION_DE_LOS_TERMINOS } from '../../shared/legal/version';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';

const FECHA = new Date(`${VERSION_DE_LOS_TERMINOS}T12:00:00`).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Spec 009, T28b (R5): la pantalla que bloquea hasta aceptar la versión vigente de los Términos, la misma que la web (`/aceptar-terminos`): qué cambió,
 * el texto completo, la casilla, «Aceptar y seguir» y «Cerrar sesión».
 */
export default function AceptarTerminos() {
  const router = useRouter();
  const { colors: tema } = useTheme();
  const { refreshUser, logout } = useAuth();
  const [acepto, setAcepto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cambio = cambioVigente();

  const aceptar = async () => {
    setEnviando(true);
    setError(null);
    const r: any = await post('/auth/aceptar-terminos', { version: VERSION_DE_LOS_TERMINOS });
    if (!r?.success) {
      setError(r?.message || 'No pudimos guardar tu aceptación. Probá de nuevo en un momento.');
      setEnviando(false);
      return;
    }
    await refreshUser();
    setEnviando(false);
    router.replace('/(tabs)' as any);
  };

  return (
    <SafeAreaView style={[styles.pantalla, { backgroundColor: tema.background }]} testID="aceptar-terminos">
      <ScrollView contentContainerStyle={styles.contenido}>
        <View style={styles.titulo}>
          <FileText size={24} color={colors.primary[600]} />
          <Text style={[styles.h1, { color: tema.text.primary }]}>Actualizamos los Términos y Condiciones</Text>
        </View>
        <Text style={[styles.texto, { color: tema.text.secondary }]}>
          Para seguir usando DOAPP, leé qué cambió y aceptá la versión vigente desde el {FECHA}.
        </Text>

        <Text style={[styles.h2, { color: tema.text.primary }]}>{cambio.titulo}</Text>
        {cambio.puntos.map((p) => (
          <Text key={p} style={[styles.punto, { color: tema.text.primary }]}>{`•  ${p}`}</Text>
        ))}
        <TouchableOpacity onPress={() => router.push('/legal/terms' as any)} accessibilityRole="link">
          <Text style={styles.enlace}>Leer los Términos y Condiciones completos</Text>
        </TouchableOpacity>

        <Pressable
          onPress={() => setAcepto((v) => !v)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: acepto }}
          style={styles.casilla}
          testID="acepto-terminos"
        >
          <View style={[styles.caja, { borderColor: tema.border }, acepto && styles.cajaMarcada]}>
            {acepto && <Check size={14} color="#fff" />}
          </View>
          <Text style={[styles.texto, { color: tema.text.primary, flex: 1 }]}>Leí y acepto los Términos y Condiciones vigentes desde el {FECHA}.</Text>
        </Pressable>

        {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}

        <TouchableOpacity
          style={[styles.boton, (!acepto || enviando) && { opacity: 0.5 }]}
          onPress={() => void aceptar()}
          disabled={!acepto || enviando}
          accessibilityRole="button"
          testID="aceptar-y-seguir"
        >
          {enviando ? <ActivityIndicator color="#fff" /> : <Text style={styles.botonTexto}>Aceptar y seguir</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={[styles.botonSecundario, { borderColor: tema.border }]} onPress={() => void logout()} accessibilityRole="button">
          <LogOut size={16} color={tema.text.primary} />
          <Text style={[styles.botonSecundarioTexto, { color: tema.text.primary }]}>Cerrar sesión</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  pantalla: { flex: 1 },
  contenido: { padding: spacing.lg, gap: spacing.sm },
  titulo: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  h1: { flex: 1, fontSize: fontSize.xl, fontWeight: fontWeight.bold },
  h2: { marginTop: spacing.md, fontSize: fontSize.base, fontWeight: fontWeight.semibold },
  texto: { fontSize: fontSize.sm, lineHeight: 20 },
  punto: { fontSize: fontSize.sm, lineHeight: 20 },
  enlace: { marginTop: spacing.sm, color: colors.primary[600], textDecorationLine: 'underline', fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  casilla: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginTop: spacing.md },
  caja: { width: 20, height: 20, borderWidth: 1.5, borderRadius: 4, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  cajaMarcada: { backgroundColor: colors.primary[600], borderColor: colors.primary[600] },
  error: { color: colors.danger[600], fontSize: fontSize.sm },
  boton: { marginTop: spacing.md, backgroundColor: colors.primary[600], borderRadius: borderRadius.md, paddingVertical: 12, alignItems: 'center' },
  botonTexto: { color: '#fff', fontWeight: fontWeight.semibold, fontSize: fontSize.base },
  botonSecundario: { flexDirection: 'row', gap: 6, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderRadius: borderRadius.md, paddingVertical: 10 },
  botonSecundarioTexto: { fontWeight: fontWeight.medium, fontSize: fontSize.sm },
});
