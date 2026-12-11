import { useState } from 'react';
import { Image, View, type ImageSourcePropType, type StyleProp, type ViewStyle } from 'react-native';
import { getImageUrl } from '../services/api';
import { primeraFotoDelTrabajo, rubroDeLaIlustracion, type RubroConIlustracion } from '../../shared/jobs/imagenDelTrabajo';

/**
 * La imagen de un trabajo en la app: la primera foto que subió quien publicó o, si no subió ninguna, la ilustración de su rubro
 * (shared/jobs/imagenDelTrabajo.ts; la web usa las mismas en SVG). Si la foto no carga, cae a la ilustración.
 *
 * Las ilustraciones van dentro de la app (PNG, porque <Image> no muestra SVG): se ven sin conexión y no suman pedidos a la API.
 * Se generan con `node scripts/ilustraciones/generar.mjs`.
 */
const ILUSTRACIONES: Record<RubroConIlustracion, ImageSourcePropType> = {
  plomeria: require('../assets/trabajos/plomeria.png'),
  construccion: require('../assets/trabajos/construccion.png'),
  limpieza: require('../assets/trabajos/limpieza.png'),
  electricidad: require('../assets/trabajos/electricidad.png'),
  pintura: require('../assets/trabajos/pintura.png'),
  carpinteria: require('../assets/trabajos/carpinteria.png'),
  jardineria: require('../assets/trabajos/jardineria.png'),
  armado_muebles: require('../assets/trabajos/armado_muebles.png'),
  mudanzas: require('../assets/trabajos/mudanzas.png'),
  tecnologia: require('../assets/trabajos/tecnologia.png'),
  reparaciones: require('../assets/trabajos/reparaciones.png'),
  climatizacion: require('../assets/trabajos/climatizacion.png'),
  seguridad: require('../assets/trabajos/seguridad.png'),
  decoracion: require('../assets/trabajos/decoracion.png'),
  mascotas: require('../assets/trabajos/mascotas.png'),
  automotriz: require('../assets/trabajos/automotriz.png'),
  otros: require('../assets/trabajos/otros.png'),
};

type Props = {
  trabajo: { images?: unknown; category?: unknown; title?: string } | null | undefined;
  /** El alto (y el ancho, si no ocupa toda la fila) lo fija quien la usa. */
  style?: StyleProp<ViewStyle>;
};

export default function ImagenDelTrabajo({ trabajo, style }: Props) {
  const foto = primeraFotoDelTrabajo(trabajo);
  const [fallo, setFallo] = useState(false);
  const usaFoto = !!foto && !fallo;
  const fuente: ImageSourcePropType = usaFoto
    ? { uri: getImageUrl(foto) || foto }
    : ILUSTRACIONES[rubroDeLaIlustracion(trabajo?.category)];

  return (
    <View style={[{ overflow: 'hidden', backgroundColor: '#0B1423' }, style]} testID={usaFoto ? 'foto-del-trabajo' : 'ilustracion-del-trabajo'}>
      <Image
        source={fuente}
        resizeMode="cover"
        onError={() => setFallo(true)}
        style={{ width: '100%', height: '100%' }}
        accessible={usaFoto}
        accessibilityLabel={usaFoto ? `Foto de «${trabajo?.title ?? 'el trabajo'}»` : undefined}
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}
