import { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { TrendingUp } from 'lucide-react-native';
import Pantalla from '../components/Pantalla';
import ComoTeVa from '../components/ComoTeVa';
import { useTheme } from '../context/ThemeContext';
import { spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';
import { NOTA_PARA_CONTRATAR, detalleDelDia, estadoDelDia, pesos, porcentaje, traerMisPromociones, type MisPromociones } from '../services/promocionDePerfil';

const fecha = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('es-AR');
};

/**
 * «Promoción de mi perfil», en la app (pedido del dueño, 2026-12-02): los días de promoción de quien la contrató y «Cómo te va» (vistas, clics, rebote, tiempo y mensajes, sin saber quién es
 * cada persona). Es de lectura: contratar días se hace desde la web (Configuración → Promoción).
 */
export default function PromocionScreen() {
  const { colors: themeColors } = useTheme();
  const [datos, setDatos] = useState<MisPromociones | null>(null);
  const [cargando, setCargando] = useState(true);
  const [fallo, setFallo] = useState(false);
  const [refrescando, setRefrescando] = useState(false);

  const cargar = useCallback(async () => {
    const r = await traerMisPromociones();
    if (r === null) setFallo(true);
    else {
      setFallo(false);
      setDatos(r);
    }
  }, []);

  useEffect(() => {
    void cargar().finally(() => setCargando(false));
  }, [cargar]);

  const refrescar = async () => {
    setRefrescando(true);
    try {
      await cargar();
    } finally {
      setRefrescando(false);
    }
  };

  return (
    <Pantalla
      titulo="Promoción de mi perfil"
      cargando={cargando}
      onRefrescar={refrescar}
      refrescando={refrescando}
      error={fallo ? 'No pudimos cargar tus promociones. Arrastrá hacia abajo para probar de nuevo.' : undefined}
    >
      {datos && datos.dias.length === 0 && (
        <View style={[styles.vacio, { backgroundColor: themeColors.card, borderColor: themeColors.border }]} testID="promocion-vacia">
          <TrendingUp size={36} color={themeColors.text.muted} />
          <Text style={[styles.vacioTitulo, { color: themeColors.text.primary }]}>Todavía no promocionaste tu perfil</Text>
          <Text style={[styles.vacioTexto, { color: themeColors.text.secondary }]}>Cuando lo hagas, acá vas a ver cómo te va: cuántas veces se mostró tu tarjeta, cuántas la tocaron y cuántas personas te escribieron.</Text>
        </View>
      )}

      {datos?.resumen && datos.resumen.diasContados > 0 && <ComoTeVa resumen={datos.resumen} />}

      {datos && datos.dias.length > 0 && (
        <View style={styles.lista}>
          <View style={styles.listaTitulo}>
            <TrendingUp size={14} color={themeColors.text.muted} />
            <Text style={[styles.listaTituloTexto, { color: themeColors.text.muted }]}>Tus promociones</Text>
          </View>
          {datos.dias.map((d) => {
            const detalle = detalleDelDia(d);
            return (
              <View key={d.id} style={[styles.dia, { backgroundColor: themeColors.card, borderColor: themeColors.border }]} testID="dia-de-promocion">
                <View style={styles.diaIzquierda}>
                  <Text style={[styles.diaFecha, { color: themeColors.text.primary }]}>
                    {fecha(d.startDate)} — {fecha(d.endDate)}
                  </Text>
                  <Text style={[styles.diaPago, { color: themeColors.text.muted }]}>
                    {estadoDelDia(d)} · {pesos(d.totalPrice)}
                  </Text>
                </View>
                <View style={styles.diaDerecha}>
                  <Text style={[styles.diaNumero, { color: themeColors.text.muted }]}>{d.impressions} vistas</Text>
                  <Text style={[styles.diaNumero, { color: themeColors.text.muted }]}>
                    {d.clicks} clics{d.ctr !== null ? ` (${porcentaje(d.ctr)})` : ''}
                  </Text>
                </View>
                {!!detalle && <Text style={[styles.diaDetalle, { color: themeColors.text.muted }]} testID="detalle-del-dia">{detalle}</Text>}
              </View>
            );
          })}
        </View>
      )}

      {datos && <Text style={[styles.nota, { color: themeColors.text.muted }]}>{NOTA_PARA_CONTRATAR}</Text>}
    </Pantalla>
  );
}

const styles = StyleSheet.create({
  vacio: { alignItems: 'center', gap: spacing.sm, padding: spacing.xl, borderRadius: borderRadius.lg, borderWidth: 1, marginBottom: spacing.lg },
  vacioTitulo: { fontSize: fontSize.base, fontWeight: fontWeight.semibold, textAlign: 'center' },
  vacioTexto: { fontSize: fontSize.sm, textAlign: 'center' },
  lista: { gap: spacing.sm, marginBottom: spacing.lg },
  listaTitulo: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  listaTituloTexto: { fontSize: fontSize.xs, fontWeight: fontWeight.medium },
  dia: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm, padding: spacing.md, borderRadius: borderRadius.md, borderWidth: 1 },
  diaIzquierda: { gap: 2 },
  diaFecha: { fontSize: fontSize.sm },
  diaPago: { fontSize: fontSize.xs },
  diaDerecha: { alignItems: 'flex-end', gap: 2 },
  diaNumero: { fontSize: fontSize.xs },
  diaDetalle: { width: '100%', fontSize: fontSize.xs, textAlign: 'right' },
  nota: { fontSize: fontSize.xs, textAlign: 'center' },
});
