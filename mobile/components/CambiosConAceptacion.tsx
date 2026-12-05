import { useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, StyleSheet, ActivityIndicator } from 'react-native';
import { AlertCircle, ChevronDown, ChevronUp, History } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';
import { ROTULO_DEL_ESTADO_DEL_CAMBIO, avanceDelPedido, type EstadoDelCambio, type PersonaDelCambio, type RespuestaAlCambio } from '../../shared/jobs/cambiosDeTareas';
import { ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR } from '../../shared/jobs/revisarAntesDeAceptar';
import { leTocaResponder, puedeRetirar } from '../services/cambiosConAceptacion';

/**
 * Las dos piezas que comparten los pedidos de cambio de las tareas y del trabajo (pedido del dueño, 2026-12-03/04): el pedido que espera respuesta, con sus botones y la advertencia
 * de revisar antes de aceptar, y la cronología en un desplegable. La regla (a quién le toca, cuándo vence) la decide el servidor y vive en `shared/`: esto solo la muestra.
 */

/** Lo mínimo que hace falta de un pedido, sea de una tarea o del trabajo. */
export interface PedidoParaMostrar {
  id: string;
  estado: EstadoDelCambio;
  quien: PersonaDelCambio;
  el: string;
  deben: PersonaDelCambio[];
  respuestas: RespuestaAlCambio[];
  resueltoEl?: string | null;
}

/** «3 de dic, 14:05» en hora argentina. */
export function cuando(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' });
}

const COLOR_DEL_ESTADO: Record<EstadoDelCambio, { fondo: string; texto: string }> = {
  pending: { fondo: colors.warning[100], texto: colors.warning[800] },
  applied: { fondo: colors.success[100], texto: colors.success[800] },
  rejected: { fondo: colors.danger[100], texto: colors.danger[800] },
  cancelled: { fondo: colors.slate[100], texto: colors.slate[700] },
  direct: { fondo: colors.slate[100], texto: colors.slate[700] },
  expired: { fondo: colors.slate[200], texto: colors.slate[700] },
};

interface PropsDelPedido {
  pedido: PedidoParaMostrar & { motivo?: string | null };
  frase: string;
  lineas: string[];
  leyenda: string;
  /** Si hay que advertir «revisá el trabajo completo antes de aceptar» (a quien le toca responder). */
  yoId?: string | null;
  ocupado: boolean;
  onResponder: (acepta: boolean, motivo?: string) => void;
  onRetirar: () => void;
}

/** El pedido que espera respuesta: qué cambia, cómo va y los botones que le tocan a cada persona. */
export function PedidoPendiente({ pedido, frase, lineas, leyenda, yoId, ocupado, onResponder, onRetirar }: PropsDelPedido) {
  const { colors: themeColors } = useTheme();
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const leToca = leTocaResponder(pedido, yoId);
  const retira = puedeRetirar(pedido, yoId);

  return (
    <View style={[styles.caja, { borderColor: colors.warning[400], backgroundColor: colors.warning[50] }]} accessibilityLabel="Pedido de cambio">
      <View style={styles.titulo}>
        <AlertCircle size={18} color={colors.warning[600]} />
        <Text style={[styles.tituloTexto, { color: colors.slate[800] }]}>{frase}</Text>
      </View>
      {lineas.map((l) => (
        <Text key={l} style={[styles.parrafo, { color: colors.slate[800] }]}>
          {l}
        </Text>
      ))}
      {!!pedido.motivo && <Text style={[styles.parrafo, { color: colors.slate[800] }]}>Motivo: {pedido.motivo}</Text>}
      <Text style={[styles.chico, { color: colors.slate[700] }]}>
        {avanceDelPedido(pedido)} · {leyenda}
      </Text>

      {leToca && (
        <View style={{ gap: spacing.sm, marginTop: spacing.xs }}>
          <Text style={[styles.advertencia, { color: colors.slate[800] }]}>{ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR}</Text>
          <View style={styles.botonera}>
            {ocupado && <ActivityIndicator color={colors.primary[600]} />}
            <TouchableOpacity style={styles.botonPrimario} disabled={ocupado} onPress={() => onResponder(true)} accessibilityRole="button" accessibilityLabel="Aceptar el cambio">
              <Text style={styles.botonPrimarioTexto}>Aceptar</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.botonBorde, { borderColor: themeColors.border }]} disabled={ocupado} onPress={() => setRechazando((v) => !v)} accessibilityRole="button" accessibilityLabel="Rechazar el cambio">
              <Text style={{ color: colors.danger[700], fontSize: fontSize.sm, fontWeight: fontWeight.medium }}>Rechazar</Text>
            </TouchableOpacity>
          </View>
          {rechazando && (
            <View style={{ gap: spacing.xs }}>
              <TextInput
                value={motivo}
                onChangeText={setMotivo}
                placeholder="Motivo (opcional)"
                placeholderTextColor={colors.slate[400]}
                maxLength={500}
                style={[styles.input, { borderColor: themeColors.border, color: colors.slate[900], backgroundColor: '#fff' }]}
                accessibilityLabel="Motivo del rechazo (opcional)"
              />
              <TouchableOpacity style={styles.botonRechazo} disabled={ocupado} onPress={() => onResponder(false, motivo.trim() || undefined)} accessibilityRole="button" accessibilityLabel="Confirmar el rechazo">
                <Text style={styles.botonPrimarioTexto}>Confirmar el rechazo</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}

      {retira && (
        <View style={styles.botonera}>
          <TouchableOpacity style={[styles.botonBorde, { borderColor: themeColors.border }]} disabled={ocupado} onPress={onRetirar} accessibilityRole="button" accessibilityLabel="Retirar el pedido">
            <Text style={{ color: colors.slate[800], fontSize: fontSize.sm, fontWeight: fontWeight.medium }}>Retirar el pedido</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

interface EntradaDelHistorial extends PedidoParaMostrar {
  /** La frase de una línea y el detalle ya armados con las funciones de `shared/` (cada tipo de pedido tiene las suyas). */
  frase: string;
  lineas: string[];
}

/** La cronología de pedidos, de lo más viejo a lo más nuevo, en un desplegable. Sin pedidos no se dibuja. */
export function HistorialDeCambios({ titulo, entradas }: { titulo: string; entradas: EntradaDelHistorial[] }) {
  const { colors: themeColors } = useTheme();
  const [abierto, setAbierto] = useState(false);
  const [abierta, setAbierta] = useState<string | null>(null);
  if (entradas.length === 0) return null;
  const Flecha = abierto ? ChevronUp : ChevronDown;

  return (
    <View style={[styles.historial, { borderColor: themeColors.border }]}>
      <TouchableOpacity style={styles.historialCabecera} onPress={() => setAbierto((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: abierto }} accessibilityLabel={titulo}>
        <History size={16} color={themeColors.text.muted} />
        <Text style={[styles.historialTitulo, { color: themeColors.text.primary }]}>
          {titulo} ({entradas.length})
        </Text>
        <Flecha size={16} color={themeColors.text.muted} />
      </TouchableOpacity>
      {abierto &&
        entradas.map((c) => {
          const detalle = c.lineas.length > 0 || c.respuestas.length > 0 || c.estado === 'pending';
          const desplegada = abierta === c.id && detalle;
          const color = COLOR_DEL_ESTADO[c.estado];
          return (
            <View key={c.id} style={[styles.entrada, { borderTopColor: themeColors.border }]}>
              <TouchableOpacity disabled={!detalle} onPress={() => setAbierta(desplegada ? null : c.id)} accessibilityRole="button" accessibilityState={{ expanded: desplegada }}>
                <Text style={{ color: themeColors.text.muted, fontSize: fontSize.xs }}>{cuando(c.el)}</Text>
                <Text style={{ color: themeColors.text.primary, fontSize: fontSize.sm }}>{c.frase}</Text>
                <View style={[styles.etiqueta, { backgroundColor: color.fondo }]}>
                  <Text style={{ color: color.texto, fontSize: fontSize.xs, fontWeight: fontWeight.medium }}>{ROTULO_DEL_ESTADO_DEL_CAMBIO[c.estado]}</Text>
                </View>
              </TouchableOpacity>
              {desplegada && (
                <View style={{ gap: 2, marginTop: spacing.xs }}>
                  {c.lineas.map((l) => (
                    <Text key={l} style={{ color: themeColors.text.secondary, fontSize: fontSize.sm }}>
                      {l}
                    </Text>
                  ))}
                  {c.respuestas.map((r) => (
                    <Text key={r.id} style={{ color: themeColors.text.secondary, fontSize: fontSize.sm }}>
                      {r.nombre} {r.acepta ? 'aceptó' : 'rechazó'} el {cuando(r.el)}
                      {r.motivo ? `: «${r.motivo}»` : ''}
                    </Text>
                  ))}
                  {c.estado === 'pending' && <Text style={{ color: themeColors.text.secondary, fontSize: fontSize.sm }}>{avanceDelPedido(c)}</Text>}
                </View>
              )}
            </View>
          );
        })}
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { borderWidth: 1, borderRadius: borderRadius.lg, padding: spacing.md, marginTop: spacing.sm, gap: spacing.xs },
  titulo: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  tituloTexto: { fontSize: fontSize.sm, fontWeight: fontWeight.semibold, flex: 1 },
  parrafo: { fontSize: fontSize.sm, lineHeight: 19 },
  chico: { fontSize: fontSize.xs, lineHeight: 17 },
  advertencia: { fontSize: fontSize.xs, fontWeight: fontWeight.medium, lineHeight: 17, backgroundColor: 'rgba(255,255,255,0.7)', borderRadius: borderRadius.md, padding: spacing.sm },
  botonera: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
  botonPrimario: { backgroundColor: colors.success[600], borderRadius: borderRadius.md, paddingHorizontal: spacing.lg, height: 44, justifyContent: 'center', alignItems: 'center' },
  botonRechazo: { backgroundColor: colors.danger[600], borderRadius: borderRadius.md, paddingHorizontal: spacing.lg, height: 44, justifyContent: 'center', alignItems: 'center' },
  botonPrimarioTexto: { color: '#fff', fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  botonBorde: { borderWidth: 1, borderRadius: borderRadius.md, paddingHorizontal: spacing.lg, height: 44, justifyContent: 'center', alignItems: 'center', backgroundColor: '#fff' },
  input: { borderWidth: 1, borderRadius: borderRadius.md, paddingHorizontal: spacing.md, height: 44, fontSize: fontSize.sm },
  historial: { borderWidth: 1, borderRadius: borderRadius.lg, marginTop: spacing.sm, overflow: 'hidden' },
  historialCabecera: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, minHeight: 44 },
  historialTitulo: { flex: 1, fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  entrada: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: 2 },
  etiqueta: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: spacing.sm, paddingVertical: 2, marginTop: 4 },
});
