import { View, Text, TouchableOpacity, TextInput, StyleSheet } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import type { FiltrosDePostulaciones as Filtros, TipoDePostulacion } from '../../shared/jobs/filtrosDePostulaciones';
import { hayFiltros, nombreDeProfesion } from '../../shared/jobs/filtrosDePostulaciones';

/**
 * Spec 008, T15: los mismos filtros que la web para la lista de postulantes de quien publicó (solo en la pantalla). Postulados: puntaje y
 * profesión; ofertas (otro monto o cotización): además, rango de precio.
 */
const TIPOS: { valor: TipoDePostulacion; rotulo: string }[] = [
  { valor: 'todas', rotulo: 'Todas' },
  { valor: 'postulados', rotulo: 'Al precio publicado' },
  { valor: 'ofertas', rotulo: 'Ofertas' },
];
const PUNTAJES: { valor: number | null; rotulo: string }[] = [
  { valor: null, rotulo: 'Cualquiera' },
  { valor: 3, rotulo: '3+' },
  { valor: 4, rotulo: '4+' },
  { valor: 4.5, rotulo: '4,5+' },
];

export default function FiltrosDePostulaciones({
  filtros,
  alCambiar,
  profesiones,
  mostrando,
  total,
}: {
  filtros: Filtros;
  alCambiar: (f: Filtros) => void;
  profesiones: string[];
  mostrando: number;
  total: number;
}) {
  const { colors: c } = useTheme();
  const poner = (cambio: Partial<Filtros>) => alCambiar({ ...filtros, ...cambio });
  const numeroO = (v: string): number | null => (v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const Chip = ({ activo, rotulo, alTocar, testID }: { activo: boolean; rotulo: string; alTocar: () => void; testID?: string }) => (
    <TouchableOpacity
      onPress={alTocar}
      accessibilityRole="button"
      accessibilityState={{ selected: activo }}
      testID={testID}
      style={[estilos.chip, { borderColor: activo ? c.primary[600] : c.border, backgroundColor: activo ? c.primary[50] : c.card }]}
    >
      <Text style={{ color: activo ? c.primary[700] : c.text.secondary, fontSize: 12 }}>{rotulo}</Text>
    </TouchableOpacity>
  );
  return (
    <View style={[estilos.caja, { borderColor: c.border }]} testID="filtros-de-postulaciones">
      <Text style={[estilos.titulo, { color: c.text.secondary }]}>Mostrar</Text>
      <View style={estilos.fila}>
        {TIPOS.map((t) => (
          <Chip key={t.valor} activo={(filtros.tipo ?? 'todas') === t.valor} rotulo={t.rotulo} alTocar={() => poner({ tipo: t.valor })} testID={`filtro-tipo-${t.valor}`} />
        ))}
      </View>
      <Text style={[estilos.titulo, { color: c.text.secondary }]}>Puntaje mínimo</Text>
      <View style={estilos.fila}>
        {PUNTAJES.map((p) => (
          <Chip key={String(p.valor)} activo={(filtros.puntajeMinimo ?? null) === p.valor} rotulo={p.rotulo} alTocar={() => poner({ puntajeMinimo: p.valor })} />
        ))}
      </View>
      {/* Siempre a la vista, como en la web: escondido parecía que faltaba (QA de staging, 2026-12-21). */}
      <Text style={[estilos.titulo, { color: c.text.secondary }]}>Profesión</Text>
      {profesiones.length === 0 ? (
        <Text style={{ color: c.text.muted }} testID="filtro-profesion-vacio">Nadie indicó su profesión en el perfil</Text>
      ) : (
        <View style={estilos.fila}>
          <Chip activo={!filtros.profesion} rotulo="Todas" alTocar={() => poner({ profesion: null })} />
          {profesiones.map((p) => (
            <Chip key={p} activo={filtros.profesion === p} rotulo={nombreDeProfesion(p)} alTocar={() => poner({ profesion: p })} />
          ))}
        </View>
      )}
      {filtros.tipo !== 'postulados' && (
        <View style={estilos.fila}>
          <TextInput
            placeholder="Precio desde"
            keyboardType="numeric"
            value={filtros.precioMinimo != null ? String(filtros.precioMinimo) : ''}
            onChangeText={(v) => poner({ precioMinimo: numeroO(v) })}
            style={[estilos.precio, { borderColor: c.border, color: c.text.primary }]}
            placeholderTextColor={c.text.muted}
            testID="filtro-precio-desde"
          />
          <TextInput
            placeholder="Precio hasta"
            keyboardType="numeric"
            value={filtros.precioMaximo != null ? String(filtros.precioMaximo) : ''}
            onChangeText={(v) => poner({ precioMaximo: numeroO(v) })}
            style={[estilos.precio, { borderColor: c.border, color: c.text.primary }]}
            placeholderTextColor={c.text.muted}
            testID="filtro-precio-hasta"
          />
        </View>
      )}
      {hayFiltros(filtros) && (
        <View style={[estilos.fila, { justifyContent: 'space-between', alignItems: 'center' }]}>
          <Text style={{ color: c.text.muted, fontSize: 12 }} testID="filtros-mostrando">Mostrando {mostrando} de {total}</Text>
          <TouchableOpacity onPress={() => alCambiar({})} accessibilityRole="button" testID="limpiar-filtros">
            <Text style={{ color: c.primary[600], fontSize: 12, fontWeight: '600' }}>Limpiar filtros</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  caja: { borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 12, gap: 6 },
  titulo: { fontSize: 12, fontWeight: '600' },
  fila: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  precio: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6, minWidth: 110, fontSize: 13 },
});
