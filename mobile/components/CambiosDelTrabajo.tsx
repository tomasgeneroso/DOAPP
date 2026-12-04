import { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { FileEdit } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useEventoEnVivo } from '../hooks/useSocket';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';
import { fraseDelCambioDelTrabajo, lineasDelCambioDelTrabajo } from '../../shared/jobs/cambiosDelTrabajo';
import { leerCambiosDelTrabajo, responderCambioDelTrabajo, retirarCambioDelTrabajo, type CambiosDelTrabajoEnPantalla, type ResultadoDeCambio } from '../services/cambiosConAceptacion';
import { HistorialDeCambios, PedidoPendiente } from './CambiosConAceptacion';

/**
 * Los pedidos de cambio del trabajo (descripción, lugar, fotos, requisitos… cuando ya hay personas elegidas) en la app (pedido del dueño, 2026-12-03/04). La persona elegida ve qué se pide,
 * la advertencia de revisar antes de aceptar y los botones; quien contrató ve cómo va y puede retirarlo. Sin pedidos ni historial no se dibuja nada. `onChanged` avisa a la pantalla
 * que algo se aplicó, para que vuelva a pedir el trabajo.
 */
export default function CambiosDelTrabajo({ jobId, version, onChanged }: { jobId: string; version?: string; onChanged?: () => void }) {
  const { colors: themeColors } = useTheme();
  const { user } = useAuth();
  const yoId = user?.id ? String(user.id) : null;
  const [datos, setDatos] = useState<CambiosDelTrabajoEnPantalla | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState<{ texto: string; error: boolean } | null>(null);

  const leer = useCallback(async () => {
    const r = await leerCambiosDelTrabajo(jobId);
    // Sin acceso (no es parte del trabajo) no se muestra el bloque; una falla de lectura no borra lo que ya se ve.
    if (r.estado === 'ok') setDatos(r.datos);
    else if (r.estado === 'sin_acceso') setDatos(null);
  }, [jobId]);

  useEffect(() => {
    void leer();
  }, [leer, version]);
  useEventoEnVivo(['job:updated', 'socket:reconectado'], () => void leer());

  const hacer = async (accion: () => Promise<ResultadoDeCambio<CambiosDelTrabajoEnPantalla>>) => {
    if (ocupado) return;
    setOcupado(true);
    setMensaje(null);
    try {
      const r = await accion();
      setMensaje({ texto: r.mensaje, error: !r.ok });
      if (r.ok && r.lista) {
        // La respuesta trae la cronología, no quién es el dueño: eso se conserva de la lectura.
        setDatos((antes) => ({ ...r.lista!, soyDueno: r.lista!.soyDueno ?? antes?.soyDueno ?? null }));
        onChanged?.();
      } else {
        await leer();
      }
    } finally {
      setOcupado(false);
    }
  };

  if (!datos) return null;
  const pendiente = datos.cambios.find((c) => c.estado === 'pending');
  if (!pendiente && datos.cambios.length === 0 && !mensaje) return null;
  const entradas = datos.cambios.map((c) => ({ ...c, frase: fraseDelCambioDelTrabajo(c), lineas: lineasDelCambioDelTrabajo(c) }));

  return (
    <View style={[styles.tarjeta, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
      <View style={styles.cabecera}>
        <FileEdit size={18} color={colors.primary[600]} />
        <Text style={[styles.titulo, { color: themeColors.text.primary }]}>Cambios del trabajo</Text>
      </View>
      {mensaje && <Text style={{ color: mensaje.error ? colors.danger[700] : colors.success[700], fontSize: fontSize.sm }}>{mensaje.texto}</Text>}
      {pendiente && (
        <PedidoPendiente
          pedido={pendiente}
          frase={fraseDelCambioDelTrabajo(pendiente)}
          lineas={lineasDelCambioDelTrabajo(pendiente)}
          leyenda="hasta que todas las personas elegidas lo acepten, el trabajo queda como está."
          yoId={yoId}
          ocupado={ocupado}
          onResponder={(acepta, m) => void hacer(() => responderCambioDelTrabajo(jobId, pendiente.id, acepta, m))}
          onRetirar={() => void hacer(() => retirarCambioDelTrabajo(jobId, pendiente.id))}
        />
      )}
      {!pendiente && datos.modoDeCambio === 'cerrado' && datos.cambios.length > 0 && <Text style={{ color: themeColors.text.muted, fontSize: fontSize.xs }}>El trabajo ya no admite cambios.</Text>}
      <HistorialDeCambios titulo="Historial de cambios del trabajo" entradas={entradas} />
    </View>
  );
}

const styles = StyleSheet.create({
  tarjeta: { borderWidth: 1, borderRadius: borderRadius.lg, padding: spacing.md, marginBottom: spacing.lg, gap: spacing.xs },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  titulo: { flex: 1, fontSize: fontSize.base, fontWeight: fontWeight.semibold },
});
