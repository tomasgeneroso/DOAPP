import { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { post } from '../services/api';
import { useTheme } from '../context/ThemeContext';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';

/** Debajo de cada reseña del perfil: la persona reseñada puede responder, y quien no la escribió puede denunciarla (igual que en la web). */
export default function AccionesDeResena({
  resena, soyLaPersonaResenada, miId, onRespondida,
}: {
  resena: { id: string; reviewerId?: string; reviewer?: { id?: string } | null; response?: string | null };
  soyLaPersonaResenada: boolean;
  miId?: string;
  onRespondida: (respuesta: string) => void;
}) {
  const { colors: tema } = useTheme();
  const [abierto, setAbierto] = useState<'responder' | 'denunciar' | null>(null);
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const laEscribiYo = !!miId && String(resena.reviewer?.id ?? resena.reviewerId) === String(miId);
  if (!miId || laEscribiYo) return null;

  const abrir = (cual: 'responder' | 'denunciar') => {
    setAbierto(abierto === cual ? null : cual);
    setTexto(cual === 'responder' ? resena.response || '' : '');
    setAviso(null);
  };
  const minimo = abierto === 'denunciar' ? 10 : 1;
  const enviar = async () => {
    if (ocupado || texto.trim().length < minimo) return;
    setOcupado(true);
    const responde = abierto === 'responder';
    // El cliente de la API nunca lanza: devuelve success en false con el mensaje.
    const r: any = await post(`/reviews/${resena.id}/${responde ? 'respond' : 'flag'}`, responde ? { response: texto.trim() } : { reason: texto.trim() });
    setOcupado(false);
    if (!r.success) {
      setAviso({ ok: false, texto: r.message || 'No se pudo enviar. Probá de nuevo.' });
      return;
    }
    setAbierto(null);
    if (responde) onRespondida(r.data?.response ?? texto.trim());
    setAviso({ ok: true, texto: responde ? 'Tu respuesta quedó publicada.' : r.message });
  };

  return (
    <View style={styles.caja}>
      <View style={styles.botones}>
        {soyLaPersonaResenada && (
          <TouchableOpacity accessibilityRole="button" onPress={() => abrir('responder')}>
            <Text style={[styles.enlace, { color: colors.primary[600] }]}>{resena.response ? 'Cambiar mi respuesta' : 'Responder'}</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity accessibilityRole="button" onPress={() => abrir('denunciar')}>
          <Text style={[styles.enlace, { color: tema.text.muted }]}>Denunciar</Text>
        </TouchableOpacity>
      </View>
      {abierto && (
        <View style={{ gap: spacing.xs }}>
          <Text style={[styles.ayuda, { color: tema.text.secondary }]}>{abierto === 'responder' ? 'Tu respuesta se ve en tu perfil, debajo de la reseña.' : 'Contá qué está mal (10 caracteres o más). Lo lee el equipo de DOAPP.'}</Text>
          <TextInput value={texto} onChangeText={setTexto} multiline maxLength={500} style={[styles.campo, { borderColor: tema.border, color: tema.text.primary }]} />
          <TouchableOpacity accessibilityRole="button" disabled={ocupado || texto.trim().length < minimo} onPress={() => void enviar()} style={[styles.enviar, { opacity: ocupado || texto.trim().length < minimo ? 0.5 : 1 }]}>
            <Text style={styles.enviarTexto}>{ocupado ? 'Enviando…' : abierto === 'responder' ? 'Publicar respuesta' : 'Enviar denuncia'}</Text>
          </TouchableOpacity>
        </View>
      )}
      {aviso && <Text style={[styles.ayuda, { color: aviso.ok ? colors.success[600] : colors.danger[600] }]}>{aviso.texto}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { marginTop: spacing.sm, gap: spacing.xs },
  botones: { flexDirection: 'row', gap: spacing.lg },
  enlace: { fontSize: fontSize.sm, fontWeight: fontWeight.medium, paddingVertical: 4 },
  ayuda: { fontSize: fontSize.xs, lineHeight: 17 },
  campo: { borderWidth: 1, borderRadius: borderRadius.md, padding: spacing.sm, minHeight: 70, textAlignVertical: 'top', fontSize: fontSize.sm },
  enviar: { backgroundColor: colors.primary[600], borderRadius: borderRadius.md, height: 44, justifyContent: 'center', alignItems: 'center' },
  enviarTexto: { color: '#fff', fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
});
