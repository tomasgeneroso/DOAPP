import { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, Modal, StyleSheet, ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { ListChecks, Pencil, Trash2, Plus, CheckCircle, Circle } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useEventoEnVivo } from '../hooks/useSocket';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';
import { fraseDelCambio, lineasDelCambio } from '../../shared/jobs/cambiosDeTareas';
import { diaArgentino } from '../../shared/fechas/zonaArgentina';
import {
  agregarTarea,
  armarCambioDeTarea,
  cambiarEstadoDeTarea,
  editarTareaDirecto,
  leerListaDeTareas,
  pedidoPendienteDeLaTarea,
  pedirCambioDeTarea,
  quitarTareaDirecto,
  responderCambioDeTarea,
  retirarCambioDeTarea,
  siguienteEstadoDeTarea,
  type ListaDeTareas,
  type ResultadoDeCambio,
  type TareaDelTrabajo,
} from '../services/cambiosConAceptacion';
import { HistorialDeCambios, PedidoPendiente } from './CambiosConAceptacion';

/**
 * Las tareas del trabajo en la app (pedido del dueño, 2026-12-03/04: «debo poder hacerlo desde la app mobile»): la lista, el avance de quien trabaja y el cambio de una tarea.
 * Sin personas elegidas se cambia o se quita directo; con personas elegidas se PIDE y la otra parte acepta o rechaza (el servidor decide cuál de los dos casos es: `modoDeCambio`).
 * No se dibuja nada si la persona no es parte del trabajo o si no hay tareas ni se pueden agregar.
 */
type Edicion = { modo: 'editar' | 'quitar'; tarea: TareaDelTrabajo } | { modo: 'agregar' } | null;

const ROTULO_DEL_ESTADO: Record<TareaDelTrabajo['status'], string> = { pending: 'Pendiente', in_progress: 'En curso', completed: 'Hecha' };

export default function ListaDeTareasDelTrabajo({ jobId, version, onChanged }: { jobId: string; version?: string; onChanged?: () => void }) {
  const { colors: themeColors } = useTheme();
  const { user } = useAuth();
  const yoId = user?.id ? String(user.id) : null;
  const [lista, setLista] = useState<ListaDeTareas | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState<{ texto: string; error: boolean } | null>(null);
  const [edicion, setEdicion] = useState<Edicion>(null);
  const [titulo, setTitulo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [dia, setDia] = useState('');
  const [motivo, setMotivo] = useState('');

  const leer = useCallback(async () => {
    const nueva = await leerListaDeTareas(jobId);
    // Una lectura que no llega no borra lo que ya se ve: la red de errores avisa y se vuelve a leer con el próximo aviso en vivo.
    if (nueva) setLista(nueva);
  }, [jobId]);

  useEffect(() => {
    void leer();
  }, [leer, version]);
  useEventoEnVivo(['job:updated', 'socket:reconectado'], () => void leer());

  const hacer = async (accion: () => Promise<ResultadoDeCambio<ListaDeTareas>>): Promise<boolean> => {
    if (ocupado) return false;
    setOcupado(true);
    setMensaje(null);
    try {
      const r = await accion();
      setMensaje({ texto: r.mensaje, error: !r.ok });
      if (r.ok) {
        if (r.lista) setLista(r.lista);
        else await leer();
        onChanged?.();
      } else {
        await leer();
      }
      return r.ok;
    } finally {
      setOcupado(false);
    }
  };

  if (!lista) return null;
  const esParte = lista.soyDueno || lista.soyTrabajador;
  if (!esParte) return null;
  if (lista.tareas.length === 0 && lista.cambios.length === 0 && !lista.puedeAgregar) return null;

  const conAceptacion = lista.modoDeCambio === 'con_aceptacion';
  const cerrado = lista.modoDeCambio === 'cerrado';
  // Sin personas elegidas solo quien contrató edita; con personas elegidas cualquiera de las dos partes puede pedir el cambio.
  const puedePedirCambios = !cerrado && (conAceptacion || lista.soyDueno);

  const abrir = (e: NonNullable<Edicion>) => {
    setEdicion(e);
    setMotivo('');
    if (e.modo === 'editar') {
      setTitulo(e.tarea.title);
      setDescripcion(e.tarea.description ?? '');
      setDia(e.tarea.dueDate ? diaArgentino(e.tarea.dueDate) : '');
    } else {
      setTitulo('');
      setDescripcion('');
      setDia('');
    }
    setMensaje(null);
  };

  const confirmar = async () => {
    if (!edicion) return;
    if (edicion.modo === 'agregar') {
      if (!titulo.trim()) return setMensaje({ texto: 'La tarea necesita un título.', error: true });
      if (await hacer(() => agregarTarea(jobId, { title: titulo.trim(), description: descripcion.trim() || undefined }))) setEdicion(null);
      return;
    }
    const { tarea } = edicion;
    if (edicion.modo === 'quitar') {
      const ok = await hacer(() => (conAceptacion ? pedirCambioDeTarea(jobId, tarea.id, { tipo: 'quitar', motivo }) : quitarTareaDirecto(jobId, tarea.id)));
      if (ok) setEdicion(null);
      return;
    }
    const armado = armarCambioDeTarea(tarea, { titulo, descripcion, dia });
    if (!armado.ok) return setMensaje({ texto: armado.error, error: true });
    const ok = await hacer(() => (conAceptacion ? pedirCambioDeTarea(jobId, tarea.id, { tipo: 'editar', cambios: armado.cambios, motivo }) : editarTareaDirecto(jobId, tarea.id, armado.cambios)));
    if (ok) setEdicion(null);
  };

  const quitar = (tarea: TareaDelTrabajo) => {
    // Con personas elegidas se pide con un motivo (formulario); sin ellas se confirma y se quita en el momento.
    if (conAceptacion) return abrir({ modo: 'quitar', tarea });
    Alert.alert('Quitar la tarea', `Se va a quitar «${tarea.title}» de la lista.`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Quitar', style: 'destructive', onPress: () => void hacer(() => quitarTareaDirecto(jobId, tarea.id)) },
    ]);
  };

  const hechas = lista.tareas.filter((t) => t.status === 'completed').length;
  const entradas = lista.cambios.map((c) => ({ ...c, frase: fraseDelCambio(c), lineas: lineasDelCambio(c) }));
  const input = [styles.input, { borderColor: themeColors.border, color: themeColors.text.primary, backgroundColor: themeColors.card }];

  return (
    <View style={[styles.tarjeta, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
      <View style={styles.cabecera}>
        <ListChecks size={18} color={colors.primary[600]} />
        <Text style={[styles.titulo, { color: themeColors.text.primary }]}>Tareas del trabajo</Text>
        {lista.tareas.length > 0 && (
          <Text style={{ color: themeColors.text.muted, fontSize: fontSize.sm }}>
            {hechas} de {lista.tareas.length}
          </Text>
        )}
      </View>

      {conAceptacion && <Text style={[styles.nota, { color: themeColors.text.muted }]}>Cambiar o quitar una tarea se pide y la otra parte lo acepta. Hasta entonces la tarea queda como está.</Text>}
      {cerrado && !!lista.motivoSinCambios && <Text style={[styles.nota, { color: themeColors.text.muted }]}>{lista.motivoSinCambios}</Text>}
      {!lista.puedeAgregar && lista.soyDueno && !cerrado && !!lista.motivoParaNoAgregar && lista.tareas.length > 0 && (
        <Text style={[styles.nota, { color: themeColors.text.muted }]}>{lista.motivoParaNoAgregar}</Text>
      )}

      {!lista.puedeMarcar && lista.soyTrabajador && !cerrado && !!lista.motivoParaNoMarcar && lista.tareas.length > 0 && (
        <Text style={[styles.nota, { color: themeColors.text.muted }]}>{lista.motivoParaNoMarcar}</Text>
      )}

      {mensaje && <Text style={{ color: mensaje.error ? colors.danger[700] : colors.success[700], fontSize: fontSize.sm, marginTop: spacing.xs }}>{mensaje.texto}</Text>}

      {lista.tareas.map((t) => {
        const pedido = pedidoPendienteDeLaTarea(lista.cambios, t.id);
        const paso = siguienteEstadoDeTarea(t.status);
        const Icono = t.status === 'completed' ? CheckCircle : Circle;
        return (
          <View key={t.id} style={[styles.fila, { borderTopColor: themeColors.border }]}>
            <View style={styles.filaCabecera}>
              <Icono size={18} color={t.status === 'completed' ? colors.success[600] : themeColors.text.muted} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.tareaTitulo, { color: themeColors.text.primary }, t.status === 'completed' && { textDecorationLine: 'line-through' }]}>{t.title}</Text>
                {!!t.description && <Text style={{ color: themeColors.text.secondary, fontSize: fontSize.sm }}>{t.description}</Text>}
                <Text style={{ color: themeColors.text.muted, fontSize: fontSize.xs }}>
                  {ROTULO_DEL_ESTADO[t.status]}
                  {t.dueDate ? ` · para el ${diaArgentino(t.dueDate)}` : ''}
                </Text>
              </View>
            </View>

            <View style={styles.acciones}>
              {lista.soyTrabajador && !cerrado && lista.puedeMarcar && t.isUnlocked !== false && (
                <TouchableOpacity style={[styles.chico, { borderColor: themeColors.border }]} disabled={ocupado} onPress={() => void hacer(() => cambiarEstadoDeTarea(jobId, t.id, paso.a))} accessibilityRole="button">
                  <Text style={styles.chicoTexto}>{paso.texto}</Text>
                </TouchableOpacity>
              )}
              {puedePedirCambios && !pedido && (
                <>
                  <TouchableOpacity style={[styles.chico, { borderColor: themeColors.border }]} disabled={ocupado} onPress={() => abrir({ modo: 'editar', tarea: t })} accessibilityRole="button" accessibilityLabel={`Cambiar la tarea ${t.title}`}>
                    <Pencil size={14} color={colors.slate[700]} />
                    <Text style={styles.chicoTexto}>{conAceptacion ? 'Pedir cambio' : 'Cambiar'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.chico, { borderColor: themeColors.border }]} disabled={ocupado} onPress={() => quitar(t)} accessibilityRole="button" accessibilityLabel={`Quitar la tarea ${t.title}`}>
                    <Trash2 size={14} color={colors.danger[700]} />
                    <Text style={[styles.chicoTexto, { color: colors.danger[700] }]}>{conAceptacion ? 'Pedir quitar' : 'Quitar'}</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>

            {pedido && (
              <PedidoPendiente
                pedido={pedido}
                frase={fraseDelCambio(pedido)}
                lineas={lineasDelCambio(pedido)}
                leyenda="hasta que lo respondan, la tarea queda como está."
                yoId={yoId}
                ocupado={ocupado}
                onResponder={(acepta, m) => void hacer(() => responderCambioDeTarea(jobId, pedido.id, acepta, m))}
                onRetirar={() => void hacer(() => retirarCambioDeTarea(jobId, pedido.id))}
              />
            )}
          </View>
        );
      })}

      {lista.puedeAgregar && lista.soyDueno && (
        <TouchableOpacity style={[styles.agregar, { borderColor: themeColors.border }]} disabled={ocupado} onPress={() => abrir({ modo: 'agregar' })} accessibilityRole="button">
          <Plus size={16} color={colors.primary[600]} />
          <Text style={{ color: colors.primary[600], fontSize: fontSize.sm, fontWeight: fontWeight.medium }}>Agregar una tarea</Text>
        </TouchableOpacity>
      )}

      <HistorialDeCambios titulo="Historial de cambios de tareas" entradas={entradas} />

      <Modal visible={!!edicion} transparent animationType="slide" onRequestClose={() => setEdicion(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.fondo}>
          <View style={[styles.hoja, { backgroundColor: themeColors.background }]}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.sm }}>
              <Text style={[styles.titulo, { color: themeColors.text.primary }]}>
                {edicion?.modo === 'agregar' ? 'Agregar una tarea' : edicion?.modo === 'quitar' ? (conAceptacion ? 'Pedir que se quite la tarea' : 'Quitar la tarea') : conAceptacion ? 'Pedir un cambio en la tarea' : 'Cambiar la tarea'}
              </Text>
              {edicion?.modo === 'quitar' ? (
                <Text style={{ color: themeColors.text.secondary, fontSize: fontSize.sm }}>«{edicion.tarea.title}»</Text>
              ) : (
                <>
                  <Text style={[styles.etiqueta, { color: themeColors.text.primary }]}>Título</Text>
                  <TextInput value={titulo} onChangeText={setTitulo} maxLength={200} style={input} placeholder="Qué hay que hacer" placeholderTextColor={themeColors.text.muted} accessibilityLabel="Título de la tarea" />
                  <Text style={[styles.etiqueta, { color: themeColors.text.primary }]}>Descripción (opcional)</Text>
                  <TextInput value={descripcion} onChangeText={setDescripcion} maxLength={2000} multiline style={[...input, { height: 90, textAlignVertical: 'top', paddingTop: spacing.sm }]} placeholder="Detalles" placeholderTextColor={themeColors.text.muted} accessibilityLabel="Descripción de la tarea" />
                  {edicion?.modo === 'editar' && (
                    <>
                      <Text style={[styles.etiqueta, { color: themeColors.text.primary }]}>Día de entrega (AAAA-MM-DD, opcional)</Text>
                      <TextInput value={dia} onChangeText={setDia} maxLength={10} keyboardType="numbers-and-punctuation" style={input} placeholder="2026-12-15" placeholderTextColor={themeColors.text.muted} accessibilityLabel="Día de entrega de la tarea" />
                    </>
                  )}
                </>
              )}
              {conAceptacion && edicion?.modo !== 'agregar' && (
                <>
                  <Text style={[styles.etiqueta, { color: themeColors.text.primary }]}>Motivo (opcional)</Text>
                  <TextInput value={motivo} onChangeText={setMotivo} maxLength={500} style={input} placeholder="Para que la otra parte lo entienda" placeholderTextColor={themeColors.text.muted} accessibilityLabel="Motivo del cambio" />
                  <Text style={{ color: themeColors.text.muted, fontSize: fontSize.xs }}>La otra parte lo acepta o lo rechaza. Hasta entonces la tarea queda como está.</Text>
                </>
              )}
              {mensaje?.error && <Text style={{ color: colors.danger[700], fontSize: fontSize.sm }}>{mensaje.texto}</Text>}
              <View style={styles.botonera}>
                <TouchableOpacity style={[styles.botonBorde, { borderColor: themeColors.border }]} disabled={ocupado} onPress={() => setEdicion(null)} accessibilityRole="button">
                  <Text style={{ color: themeColors.text.primary, fontSize: fontSize.sm, fontWeight: fontWeight.medium }}>Cancelar</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.botonPrimario, ocupado && { opacity: 0.6 }]} disabled={ocupado} onPress={() => void confirmar()} accessibilityRole="button">
                  {ocupado ? <ActivityIndicator color="#fff" /> : <Text style={styles.botonPrimarioTexto}>{edicion?.modo === 'agregar' ? 'Agregar' : conAceptacion ? 'Enviar el pedido' : edicion?.modo === 'quitar' ? 'Quitar' : 'Guardar'}</Text>}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  tarjeta: { borderWidth: 1, borderRadius: borderRadius.lg, padding: spacing.md, marginBottom: spacing.lg, gap: spacing.xs },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  titulo: { flex: 1, fontSize: fontSize.base, fontWeight: fontWeight.semibold },
  nota: { fontSize: fontSize.xs, lineHeight: 17 },
  fila: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.sm, gap: spacing.xs },
  filaCabecera: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  tareaTitulo: { fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  acciones: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chico: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: borderRadius.md, paddingHorizontal: spacing.sm, minHeight: 36, justifyContent: 'center' },
  chicoTexto: { fontSize: fontSize.xs, fontWeight: fontWeight.medium, color: colors.slate[700] },
  agregar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, borderWidth: 1, borderStyle: 'dashed', borderRadius: borderRadius.md, minHeight: 44, marginTop: spacing.xs },
  fondo: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  hoja: { borderTopLeftRadius: borderRadius.xl, borderTopRightRadius: borderRadius.xl, padding: spacing.lg, maxHeight: '90%' },
  etiqueta: { fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  input: { borderWidth: 1, borderRadius: borderRadius.md, paddingHorizontal: spacing.md, height: 44, fontSize: fontSize.sm },
  botonera: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.sm },
  botonBorde: { borderWidth: 1, borderRadius: borderRadius.md, paddingHorizontal: spacing.lg, height: 44, justifyContent: 'center', alignItems: 'center' },
  botonPrimario: { backgroundColor: colors.primary[600], borderRadius: borderRadius.md, paddingHorizontal: spacing.lg, height: 44, justifyContent: 'center', alignItems: 'center', minWidth: 110 },
  botonPrimarioTexto: { color: '#fff', fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
});
