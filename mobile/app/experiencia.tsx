import { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, Switch, TouchableOpacity, ActivityIndicator, Alert, StyleSheet } from 'react-native';
import { Pencil, Plus, Trash2 } from 'lucide-react-native';
import Pantalla from '../components/Pantalla';
import { ListaDePuestos, BotonDescargarCurriculum } from '../components/ExperienciaEnElPerfil';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';
import { AVISO_DEL_CURRICULUM, LARGOS_MAXIMOS, MAXIMO_DE_PUESTOS, mesDeHoy, type PuestoDeExperiencia } from '../../shared/perfil/experiencia';
import {
  NOTA_PARA_SUBIR_EL_PDF,
  erroresAntesDeGuardar,
  guardarMiExperiencia,
  puestoNuevo,
  puestosParaGuardar,
  quitarMiCurriculum,
  traerMiExperiencia,
  type ExperienciaPropia,
} from '../services/experienciaDelPerfil';

const fecha = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('es-AR');
};

/**
 * «Experiencia y currículum» (menú del perfil). Es lo mismo que el engranaje del perfil en la web (pedido del dueño, 2026-12-08): la sección es OPCIONAL y nace apagada; encendida, el
 * perfil público muestra los puestos y deja descargar el currículum a quien tenga cuenta en DOAPP. Regla única: `shared/perfil/experiencia.ts`. El PDF se sube y se cambia desde la web.
 */
export default function ExperienciaScreen() {
  const { colors: themeColors } = useTheme();
  const { user } = useAuth() as any;
  const [datos, setDatos] = useState<ExperienciaPropia | null>(null);
  const [cargando, setCargando] = useState(true);
  const [fallo, setFallo] = useState(false);
  const [refrescando, setRefrescando] = useState(false);
  const [cambiandoElInterruptor, setCambiandoElInterruptor] = useState(false);
  const [editando, setEditando] = useState(false);
  const [quitando, setQuitando] = useState(false);

  const cargar = useCallback(async () => {
    const r = await traerMiExperiencia();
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

  const cambiarElInterruptor = async (encendido: boolean) => {
    if (!datos || cambiandoElInterruptor) return;
    setCambiandoElInterruptor(true);
    try {
      const r = await guardarMiExperiencia({ mostrar: encendido });
      if (r.ok) setDatos(r.datos);
      else Alert.alert('No se pudo guardar', r.mensaje);
    } finally {
      setCambiandoElInterruptor(false);
    }
  };

  const quitarElCurriculum = () => {
    Alert.alert('Quitar el currículum', 'Se borra el PDF de DOAPP y nadie lo va a poder descargar. ¿Lo quitás?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Quitar',
        style: 'destructive',
        onPress: async () => {
          setQuitando(true);
          try {
            const r = await quitarMiCurriculum();
            if (r.ok) setDatos((d) => (d ? { ...d, curriculum: null } : d));
            else Alert.alert('No se pudo quitar', r.mensaje);
          } finally {
            setQuitando(false);
          }
        },
      },
    ]);
  };

  return (
    <Pantalla
      titulo="Experiencia y currículum"
      cargando={cargando}
      onRefrescar={refrescar}
      refrescando={refrescando}
      error={fallo ? 'No pudimos cargar tu experiencia. Arrastrá hacia abajo para probar de nuevo.' : undefined}
    >
      {datos && (
        <>
          <View style={[styles.tarjeta, { backgroundColor: themeColors.card, borderColor: themeColors.border }]} testID="interruptor-de-experiencia">
            <View style={styles.filaInterruptor}>
              <View style={styles.textoInterruptor}>
                <Text style={[styles.titulo, { color: themeColors.text.primary }]}>Mostrar en mi perfil</Text>
                <Text style={[styles.detalle, { color: themeColors.text.secondary }]}>
                  {datos.mostrar
                    ? 'Tu perfil muestra tu experiencia y deja descargar tu currículum a quien tenga cuenta en DOAPP.'
                    : 'Apagado: tu perfil no muestra nada de esto. Lo que cargues queda guardado.'}
                </Text>
              </View>
              <Switch
                value={datos.mostrar}
                onValueChange={cambiarElInterruptor}
                disabled={cambiandoElInterruptor}
                accessibilityLabel="Mostrar experiencia y currículum en mi perfil"
                trackColor={{ true: colors.primary[600] }}
              />
            </View>
          </View>

          <View style={[styles.tarjeta, { backgroundColor: themeColors.card, borderColor: themeColors.border }]} testID="experiencia-propia">
            <View style={styles.encabezado}>
              <Text style={[styles.titulo, { color: themeColors.text.primary }]}>Experiencia</Text>
              {!editando && (
                <TouchableOpacity onPress={() => setEditando(true)} style={styles.accion} accessibilityRole="button" testID="editar-experiencia">
                  <Pencil size={14} color={themeColors.primary[600]} />
                  <Text style={[styles.accionTexto, { color: themeColors.primary[600] }]}>{datos.experiencia.length > 0 ? 'Editar' : 'Agregar'}</Text>
                </TouchableOpacity>
              )}
            </View>
            {editando ? (
              <EditorDePuestos
                inicial={datos.experiencia}
                alGuardar={(nuevos) => {
                  setDatos(nuevos);
                  setEditando(false);
                }}
                alCancelar={() => setEditando(false)}
              />
            ) : datos.experiencia.length > 0 ? (
              <ListaDePuestos puestos={datos.experiencia} />
            ) : (
              <Text style={[styles.detalle, { color: themeColors.text.secondary }]}>Todavía no cargaste ningún puesto. Sumá en qué trabajaste y desde cuándo.</Text>
            )}
          </View>

          <View style={[styles.tarjeta, { backgroundColor: themeColors.card, borderColor: themeColors.border }]} testID="curriculum-propio">
            <Text style={[styles.titulo, { color: themeColors.text.primary }]}>Currículum (PDF)</Text>
            {datos.curriculum ? (
              <Text style={[styles.detalle, { color: themeColors.text.secondary }]} testID="curriculum-subido">
                Subido{fecha(datos.curriculum.subidoEl) ? ` el ${fecha(datos.curriculum.subidoEl)}` : ''}.
              </Text>
            ) : (
              <Text style={[styles.detalle, { color: themeColors.text.secondary }]}>Todavía no subiste un currículum.</Text>
            )}
            <Text style={[styles.nota, { color: themeColors.text.muted }]}>{AVISO_DEL_CURRICULUM}</Text>
            <Text style={[styles.nota, { color: themeColors.text.muted }]} testID="nota-para-subir-el-pdf">{NOTA_PARA_SUBIR_EL_PDF}</Text>
            {datos.curriculum && !!user?.id && (
              <View style={styles.botones}>
                <BotonDescargarCurriculum userId={String(user.id)} etiqueta="Descargar mi currículum" />
                <TouchableOpacity onPress={quitarElCurriculum} disabled={quitando} style={styles.accion} accessibilityRole="button" testID="quitar-curriculum">
                  {quitando ? <ActivityIndicator size="small" color={colors.danger[600]} /> : <Trash2 size={14} color={colors.danger[600]} />}
                  <Text style={[styles.accionTexto, { color: colors.danger[600] }]}>Quitar mi currículum</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </>
      )}
    </Pantalla>
  );
}

function EditorDePuestos({ inicial, alGuardar, alCancelar }: { inicial: PuestoDeExperiencia[]; alGuardar: (nuevos: ExperienciaPropia) => void; alCancelar: () => void }) {
  const { colors: themeColors } = useTheme();
  const [puestos, setPuestos] = useState<PuestoDeExperiencia[]>(() => (inicial.length > 0 ? inicial.map((p) => ({ ...p, hasta: p.hasta ?? '' })) : [puestoNuevo(0)]));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hoy = mesDeHoy();

  const cambiar = (i: number, cambio: Partial<PuestoDeExperiencia>) => setPuestos((lista) => lista.map((p, j) => (j === i ? { ...p, ...cambio } : p)));

  const guardar = async () => {
    if (guardando) return;
    const errores = erroresAntesDeGuardar(puestos, hoy);
    if (errores.length > 0) {
      setError(errores.join(' '));
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      const r = await guardarMiExperiencia({ experiencia: puestosParaGuardar(puestos) });
      if (r.ok) alGuardar(r.datos);
      else setError(r.mensaje);
    } finally {
      setGuardando(false);
    }
  };

  const campo = [styles.campo, { color: themeColors.text.primary, borderColor: themeColors.border, backgroundColor: themeColors.background }];
  const placeholder = themeColors.text.muted;

  return (
    <View style={styles.editor} testID="editor-de-experiencia">
      {puestos.map((p, i) => (
        <View key={p.id} style={[styles.puesto, { borderColor: themeColors.border }]} testID="puesto-en-edicion">
          <Text style={[styles.leyenda, { color: themeColors.text.muted }]}>Puesto {i + 1}</Text>
          <Text style={[styles.etiqueta, { color: themeColors.text.secondary }]}>Qué hacías</Text>
          <TextInput style={campo} value={p.puesto} maxLength={LARGOS_MAXIMOS.puesto} placeholder="Desarrollador backend" placeholderTextColor={placeholder} onChangeText={(v) => cambiar(i, { puesto: v })} />
          <Text style={[styles.etiqueta, { color: themeColors.text.secondary }]}>Dónde (opcional)</Text>
          <TextInput style={campo} value={p.lugar} maxLength={LARGOS_MAXIMOS.lugar} placeholder="Empresa, estudio o por cuenta propia" placeholderTextColor={placeholder} onChangeText={(v) => cambiar(i, { lugar: v })} />
          <View style={styles.fila}>
            <View style={styles.mitad}>
              <Text style={[styles.etiqueta, { color: themeColors.text.secondary }]}>Desde (mes y año)</Text>
              <TextInput style={campo} value={p.desde} maxLength={7} placeholder="03/2021" placeholderTextColor={placeholder} keyboardType="numbers-and-punctuation" autoCorrect={false} onChangeText={(v) => cambiar(i, { desde: v })} />
            </View>
            <View style={styles.mitad}>
              <Text style={[styles.etiqueta, { color: themeColors.text.secondary }]}>Hasta (mes y año)</Text>
              <TextInput
                style={[...campo, p.actual ? { opacity: 0.5 } : null]}
                value={p.actual ? '' : p.hasta ?? ''}
                maxLength={7}
                editable={!p.actual}
                placeholder="08/2023"
                placeholderTextColor={placeholder}
                keyboardType="numbers-and-punctuation"
                autoCorrect={false}
                onChangeText={(v) => cambiar(i, { hasta: v })}
              />
            </View>
          </View>
          <View style={styles.filaInterruptor}>
            <Text style={[styles.etiqueta, styles.textoInterruptor, { color: themeColors.text.secondary }]}>Trabajo acá actualmente</Text>
            <Switch value={p.actual} onValueChange={(v) => cambiar(i, { actual: v, ...(v ? { hasta: '' } : {}) })} trackColor={{ true: colors.primary[600] }} accessibilityLabel={`Puesto ${i + 1}: trabajo acá actualmente`} />
          </View>
          <Text style={[styles.etiqueta, { color: themeColors.text.secondary }]}>Qué lograste o con qué trabajabas (opcional)</Text>
          <TextInput
            style={[...campo, styles.multilinea]}
            value={p.descripcion}
            maxLength={LARGOS_MAXIMOS.descripcion}
            multiline
            placeholder="Tecnologías, tareas, proyectos"
            placeholderTextColor={placeholder}
            onChangeText={(v) => cambiar(i, { descripcion: v })}
          />
          <TouchableOpacity onPress={() => setPuestos((lista) => lista.filter((_, j) => j !== i))} style={styles.accion} accessibilityRole="button">
            <Trash2 size={14} color={colors.danger[600]} />
            <Text style={[styles.accionTexto, { color: colors.danger[600] }]}>Sacar este puesto</Text>
          </TouchableOpacity>
        </View>
      ))}

      {puestos.length < MAXIMO_DE_PUESTOS && (
        <TouchableOpacity onPress={() => setPuestos((lista) => [...lista, puestoNuevo(lista.length)])} style={[styles.agregar, { borderColor: themeColors.border }]} accessibilityRole="button" testID="agregar-puesto">
          <Plus size={16} color={themeColors.text.secondary} />
          <Text style={[styles.accionTexto, { color: themeColors.text.secondary }]}>Agregar un puesto</Text>
        </TouchableOpacity>
      )}

      {!!error && (
        <Text style={[styles.error, { color: colors.danger[600] }]} accessibilityRole="alert" testID="error-de-experiencia">
          {error}
        </Text>
      )}

      <View style={styles.botones}>
        <TouchableOpacity onPress={guardar} disabled={guardando} style={[styles.guardar, { backgroundColor: colors.primary[600], opacity: guardando ? 0.7 : 1 }]} accessibilityRole="button" testID="guardar-experiencia">
          {guardando && <ActivityIndicator size="small" color="#fff" />}
          <Text style={styles.guardarTexto}>Guardar experiencia</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={alCancelar} style={styles.accion} accessibilityRole="button">
          <Text style={[styles.accionTexto, { color: themeColors.text.secondary }]}>Volver sin cambios</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tarjeta: { padding: spacing.lg, borderRadius: borderRadius.lg, borderWidth: 1, marginBottom: spacing.lg, gap: spacing.sm },
  encabezado: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  titulo: { fontSize: fontSize.base, fontWeight: fontWeight.semibold },
  detalle: { fontSize: fontSize.sm },
  nota: { fontSize: fontSize.xs },
  filaInterruptor: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  textoInterruptor: { flex: 1 },
  accion: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.xs },
  accionTexto: { fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  botones: { gap: spacing.sm, marginTop: spacing.xs },
  editor: { gap: spacing.md },
  puesto: { borderWidth: 1, borderRadius: borderRadius.md, padding: spacing.md, gap: spacing.xs },
  leyenda: { fontSize: fontSize.xs, fontWeight: fontWeight.semibold },
  etiqueta: { fontSize: fontSize.xs, fontWeight: fontWeight.medium, marginTop: spacing.xs },
  campo: { borderWidth: 1, borderRadius: borderRadius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: fontSize.sm },
  multilinea: { minHeight: 80, textAlignVertical: 'top' },
  fila: { flexDirection: 'row', gap: spacing.md },
  mitad: { flex: 1 },
  agregar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, borderWidth: 1, borderStyle: 'dashed', borderRadius: borderRadius.md, paddingVertical: spacing.md },
  error: { fontSize: fontSize.sm },
  guardar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.md, borderRadius: borderRadius.md },
  guardarTexto: { color: '#fff', fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
});
