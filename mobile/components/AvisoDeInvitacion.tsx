import { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { MailPlus } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';
import { meInvitaronAEsteTrabajo } from '../services/sugerencias';

/**
 * «Te invitaron a postularte a este trabajo» (pedido del dueño, 2026-12-10), para quien trabaja y todavía no se postuló. Es un aviso: la invitación no obliga a nada ni elige a
 * nadie. Espejo del cartel de la web (`te-invitaron-a-postularte` en `JobDetail.tsx`).
 */
export default function AvisoDeInvitacion({ jobId }: { jobId: string }) {
  const { colors: themeColors } = useTheme();
  const [invitada, setInvitada] = useState(false);

  useEffect(() => {
    let vivo = true;
    setInvitada(false);
    void meInvitaronAEsteTrabajo(jobId).then((si) => {
      if (vivo) setInvitada(si);
    });
    return () => {
      vivo = false;
    };
  }, [jobId]);

  if (!invitada) return null;
  return (
    <View style={[styles.aviso, { backgroundColor: colors.success[50], borderColor: colors.success[200] }]} accessibilityRole="summary" testID="te-invitaron-a-postularte">
      <MailPlus size={18} color={colors.success[700]} strokeWidth={2} />
      <Text style={[styles.texto, { color: themeColors.text.primary }]}>
        <Text style={styles.negrita}>Te invitaron a postularte a este trabajo.</Text> Mirá los detalles y, si te interesa, mandá tu postulación: la invitación no te obliga a nada ni te elige.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  aviso: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, borderWidth: 1, borderRadius: borderRadius.lg, padding: spacing.md, marginBottom: spacing.md },
  texto: { flex: 1, fontSize: fontSize.sm },
  negrita: { fontWeight: fontWeight.semibold },
});
