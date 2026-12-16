// @ts-nocheck -- react-test-renderer no trae tipos en este proyecto; la prueba solo mira lo que se ve y a qué responde cada control
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { ThemeProvider } from '../context/ThemeContext';
import { diasParaElegir } from '../../shared/busqueda/enLaPantalla';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined), removeItem: jest.fn(async () => undefined) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true, replace: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => {
  const R = require('react');
  const { View } = require('react-native');
  return { SafeAreaView: (p) => R.createElement(View, p), SafeAreaProvider: (p) => R.createElement(View, p), useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
// La pantalla lee el perfil de quien busca (si el teléfono no da la ubicación, mide desde la dirección del perfil).
let mockCuenta: any = null;
jest.mock('../context/AuthContext', () => ({ __esModule: true, useAuth: () => ({ user: mockCuenta }) }));
jest.mock('../services/api', () => ({ __esModule: true, get: jest.fn(), getImageUrl: () => undefined }));
jest.mock('../services/jobs', () => ({ ...jest.requireActual('../services/jobs'), getJobs: jest.fn() }));
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  Accuracy: { Low: 2 },
}));
import * as Location from 'expo-location';
import { get } from '../services/api';
import { getJobs } from '../services/jobs';
import Pestanas from '../components/ui/Pestanas';
import SearchScreen from '../app/(tabs)/search';

const mockGet = get as jest.Mock;
const mockGetJobs = getJobs as jest.Mock;
const mockPermiso = Location.requestForegroundPermissionsAsync as jest.Mock;
const mockUltimaPosicion = Location.getLastKnownPositionAsync as jest.Mock;
jest.setTimeout(60000);

const pausa = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
/** Lo que se LEE en pantalla: el texto de cada <Text> pegado (React parte «{n} días» en pedazos), y un espacio entre bloques distintos. */
const plano = (nodo): string => {
  if (nodo === null || nodo === undefined) return '';
  if (typeof nodo === 'string') return nodo;
  if (Array.isArray(nodo)) return nodo.map(plano).join(' ');
  const hijos = Array.isArray(nodo.children) ? nodo.children : [];
  return hijos.map(plano).join(nodo.type === 'Text' ? '' : ' ');
};
const leido = (arbol): string => plano(arbol.toJSON());
async function esperar(arbol, texto: string) {
  for (let i = 0; i < 500 && !leido(arbol).includes(texto); i++) await pausa(20);
  expect(leido(arbol)).toContain(texto);
}
const campo = (arbol, placeholder: string) => arbol.root.findAll((n) => n.props.placeholder === placeholder && typeof n.props.onChangeText === 'function')[0];
const ultimaConsulta = () => String(mockGet.mock.calls[mockGet.mock.calls.length - 1]?.[0] ?? '');
const ultimosFiltros = () => mockGetJobs.mock.calls[mockGetJobs.mock.calls.length - 1]?.[0] ?? {};
/** El botón con ese `testID` (el elemento que responde al toque, no el nodo de abajo). */
const boton = (arbol, id: string) => arbol.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];

const ANA = { id: 'u1', name: 'Ana Pérez', city: 'Rosario', rating: 4.8, reviewsCount: 3, ajuste: { enZona: false, dentroDelPresupuesto: true, disponibleEseDia: true } };
const RESPUESTA = {
  success: true,
  users: [ANA, { id: 'u2', name: 'Beto Gómez' }],
  busqueda: { corregida: 'electricista' },
  orden: { cercania: false, presupuesto: true, disponibilidad: true },
};

async function dibujar() {
  let arbol;
  await act(async () => {
    arbol = renderer.create(<ThemeProvider><SearchScreen /></ThemeProvider>);
  });
  await esperar(arbol, 'Buscar:');
  return arbol;
}

describe('pantalla de búsqueda de la app: orden, aviso y texto buscado', () => {
  beforeEach(() => {
    mockCuenta = null;
    mockGet.mockReset();
    mockGetJobs.mockReset();
    mockGet.mockResolvedValue(RESPUESTA);
    mockGetJobs.mockResolvedValue({ success: true, jobs: [] });
    mockPermiso.mockReset();
    mockUltimaPosicion.mockReset();
    // Por omisión el teléfono da permiso y tiene una posición reciente (Buenos Aires, con decimales de sobra).
    mockPermiso.mockResolvedValue({ status: 'granted' });
    mockUltimaPosicion.mockResolvedValue({ coords: { latitude: -34.603722, longitude: -58.381592 } });
  });

  it('trabajos: escribir busca pero NO guarda; el botón «buscar» del teclado guarda el texto', async () => {
    const arbol = await dibujar();
    const entrada = campo(arbol, 'Buscar trabajos...');
    await act(async () => entrada.props.onChangeText('plomeria'));
    await pausa(700);
    expect(ultimosFiltros()).toMatchObject({ query: 'plomeria' });
    expect(ultimosFiltros().guardar).toBeUndefined();

    await act(async () => campo(arbol, 'Buscar trabajos...').props.onSubmitEditing());
    await pausa(50);
    expect(ultimosFiltros()).toMatchObject({ query: 'plomeria', guardar: '1' });

    // Confirmar sin texto no busca ni guarda nada.
    await act(async () => campo(arbol, 'Buscar trabajos...').props.onChangeText(''));
    const antes = mockGetJobs.mock.calls.length;
    await act(async () => campo(arbol, 'Buscar trabajos...').props.onSubmitEditing());
    expect(mockGetJobs.mock.calls.length).toBe(antes);
    // Y el listado sin texto que sigue (a los 500 ms) tampoco guarda.
    await pausa(700);
    expect(mockGetJobs.mock.calls.length).toBeGreaterThan(antes);
    expect(ultimosFiltros().guardar).toBeUndefined();
  });

  it('perfiles: muestra el aviso de corrección, cómo está ordenado y qué coincide con lo pedido', async () => {
    const arbol = await dibujar();
    await act(async () => arbol.root.findByType(Pestanas).props.onCambiar('users'));
    await esperar(arbol, 'Ana Pérez');
    const t = leido(arbol);
    expect(t).toContain('Mostramos resultados para «electricista».');
    expect(t).toContain('Ordenados por lo que escribiste, tu presupuesto y el día que lo necesitás.');
    // Lo que coincide va en la tarjeta de quien coincide; el otro perfil no lleva etiquetas.
    expect(t).toContain('Su precio habitual entra en tu presupuesto');
    expect(t).toContain('Atiende ese día');
    expect(t).not.toContain('Trabaja en tu zona');
    expect(arbol.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'coincidencias-del-perfil')).toHaveLength(1);
    // «Cerca de mí» está, pero el teléfono no pregunta nada hasta que la persona lo toca, y mientras tanto no se manda ninguna ubicación.
    expect(t).toContain('Cerca de mí');
    expect(t).toContain('Tu ubicación solo ordena la lista y no se guarda.');
    expect(mockPermiso).not.toHaveBeenCalled();
    expect(ultimaConsulta()).not.toMatch(/lat=|lng=/);
    expect(campo(arbol, 'Mi presupuesto ($)')).toBeDefined();
  });

  it('perfiles: el presupuesto y el día se mandan al servidor; solo lo confirmado se guarda', async () => {
    const arbol = await dibujar();
    await act(async () => arbol.root.findByType(Pestanas).props.onCambiar('users'));
    await esperar(arbol, 'Ana Pérez');

    await act(async () => campo(arbol, 'Buscar usuarios por nombre...').props.onChangeText('electricsta'));
    await pausa(700);
    expect(ultimaConsulta()).toContain('q=electricsta');
    expect(ultimaConsulta()).not.toContain('guardar');

    await act(async () => campo(arbol, 'Mi presupuesto ($)').props.onChangeText('30.000'));
    await pausa(700);
    expect(ultimaConsulta()).toContain('presupuesto=30000');
    expect(ultimaConsulta()).not.toContain('guardar');

    const manana = diasParaElegir()[1];
    // El chip «Mañana»: se busca su texto y se sube hasta el elemento que responde al toque.
    let chip = arbol.root.findAll((n) => n.type === 'Text' && [].concat(n.props.children).join('') === 'Mañana')[0];
    while (chip && typeof chip.props.onPress !== 'function') chip = chip.parent;
    expect(chip).toBeDefined();
    await act(async () => chip.props.onPress());
    await pausa(700);
    expect(ultimaConsulta()).toContain(`cuando=${manana.valor}`);
    expect(ultimaConsulta()).toContain('presupuesto=30000');

    // «Buscar» en el teclado: ahora sí se guarda, con los mismos criterios.
    await act(async () => campo(arbol, 'Buscar usuarios por nombre...').props.onSubmitEditing());
    await pausa(50);
    expect(ultimaConsulta()).toContain('q=electricsta');
    expect(ultimaConsulta()).toContain('guardar=1');
    expect(ultimaConsulta()).toContain('presupuesto=30000');
    expect(ultimaConsulta()).not.toMatch(/lat=|lng=/);
  });

  it('el presupuesto solo acepta lo que se puede escribir como monto', async () => {
    const arbol = await dibujar();
    await act(async () => arbol.root.findByType(Pestanas).props.onCambiar('users'));
    await esperar(arbol, 'Ana Pérez');
    await act(async () => campo(arbol, 'Mi presupuesto ($)').props.onChangeText('12a-3'));
    expect(campo(arbol, 'Mi presupuesto ($)').props.value).toBe('123');
  });

  it('al cambiar de pestaña se limpian el presupuesto, el día y los avisos de la búsqueda anterior', async () => {
    const arbol = await dibujar();
    await act(async () => arbol.root.findByType(Pestanas).props.onCambiar('users'));
    await esperar(arbol, 'Mostramos resultados para');
    await act(async () => arbol.root.findByType(Pestanas).props.onCambiar('jobs'));
    await pausa(50);
    expect(leido(arbol)).not.toContain('Mostramos resultados para');
    await act(async () => arbol.root.findByType(Pestanas).props.onCambiar('users'));
    await pausa(50);
    expect(campo(arbol, 'Mi presupuesto ($)').props.value).toBe('');
  });

  it('perfiles: «Cerca de mí» pregunta al tocar, manda el punto redondeado, se guarda con la búsqueda confirmada y al volver a tocar se quita', async () => {
    const arbol = await dibujar();
    await act(async () => arbol.root.findByType(Pestanas).props.onCambiar('users'));
    await esperar(arbol, 'Ana Pérez');
    expect(mockPermiso).not.toHaveBeenCalled();

    await act(async () => boton(arbol, 'cerca-de-mi').props.onPress());
    await esperar(arbol, 'Cerca de mí (quitar)');
    await pausa(700);
    expect(mockPermiso).toHaveBeenCalledTimes(1);
    // Con ~1 km de margen: nunca el lugar exacto (-34.603722, -58.381592).
    expect(ultimaConsulta()).toContain('lat=-34.6&lng=-58.38');
    expect(ultimaConsulta()).not.toContain('34.603722');
    expect(ultimaConsulta()).not.toContain('guardar');

    // Confirmar la búsqueda: se guarda el TEXTO; la ubicación sigue siendo solo para ordenar.
    await act(async () => campo(arbol, 'Buscar usuarios por nombre...').props.onChangeText('electricista'));
    await act(async () => campo(arbol, 'Buscar usuarios por nombre...').props.onSubmitEditing());
    await pausa(50);
    expect(ultimaConsulta()).toContain('q=electricista');
    expect(ultimaConsulta()).toContain('guardar=1');
    expect(ultimaConsulta()).toContain('lat=-34.6&lng=-58.38');

    await act(async () => boton(arbol, 'cerca-de-mi').props.onPress());
    await pausa(700);
    expect(leido(arbol)).not.toContain('(quitar)');
    expect(ultimaConsulta()).not.toMatch(/lat=|lng=/);
    expect(mockPermiso).toHaveBeenCalledTimes(1);
  });

  it('perfiles: si el permiso se niega lo dice con palabras de la app y no manda ninguna ubicación', async () => {
    mockPermiso.mockResolvedValue({ status: 'denied' });
    const arbol = await dibujar();
    await act(async () => arbol.root.findByType(Pestanas).props.onCambiar('users'));
    await esperar(arbol, 'Ana Pérez');
    await act(async () => boton(arbol, 'cerca-de-mi').props.onPress());
    await esperar(arbol, 'revisá el permiso de ubicación de DOAPP en los ajustes del teléfono');
    await pausa(700);
    expect(leido(arbol)).not.toContain('(quitar)');
    expect(ultimaConsulta()).not.toMatch(/lat=|lng=/);
    expect(mockUltimaPosicion).not.toHaveBeenCalled();
  });

  it('trabajos: «Acepta contraofertas» tildado pide solo esas; destildado, todas (spec 008, T5)', async () => {
    const arbol = await dibujar();
    await pausa(700);
    expect(leido(arbol)).toContain('Acepta contraofertas');
    expect(ultimosFiltros().acceptsCounterOffers).toBeUndefined();
    await act(async () => boton(arbol, 'filtro-acepta-contraofertas').props.onPress());
    await pausa(700);
    expect(ultimosFiltros()).toMatchObject({ status: 'open', acceptsCounterOffers: '1' });
    await act(async () => boton(arbol, 'filtro-acepta-contraofertas').props.onPress());
    await pausa(700);
    expect(ultimosFiltros().acceptsCounterOffers).toBeUndefined();
  });

  it('trabajos: «Más cercanos» pide la ubicación y ordena desde ese punto; «Más recientes» la suelta', async () => {
    const arbol = await dibujar();
    await pausa(700);
    expect(leido(arbol)).toContain('Más recientes');
    expect(leido(arbol)).toContain('Más cercanos');
    // Hasta que no se pide, la lista va por fecha y el teléfono no pregunta nada.
    expect(ultimosFiltros().sortBy).toBeUndefined();
    expect(mockPermiso).not.toHaveBeenCalled();

    await act(async () => boton(arbol, 'orden-de-trabajos-cercanos').props.onPress());
    await esperar(arbol, 'Ordenados por cercanía a tu ubicación aproximada (no se guarda)');
    await pausa(700);
    expect(mockPermiso).toHaveBeenCalledTimes(1);
    expect(ultimosFiltros()).toMatchObject({ sortBy: 'proximity', nearLat: -34.6, nearLng: -58.38 });

    // Confirmar una búsqueda de trabajos mantiene el orden y guarda solo el texto.
    await act(async () => campo(arbol, 'Buscar trabajos...').props.onChangeText('plomeria'));
    await act(async () => campo(arbol, 'Buscar trabajos...').props.onSubmitEditing());
    await pausa(50);
    expect(ultimosFiltros()).toMatchObject({ query: 'plomeria', guardar: '1', sortBy: 'proximity', nearLat: -34.6, nearLng: -58.38 });

    await act(async () => boton(arbol, 'orden-de-trabajos-recientes').props.onPress());
    await pausa(700);
    expect(ultimosFiltros().sortBy).toBeUndefined();
    expect(ultimosFiltros().nearLat).toBeUndefined();
    expect(ultimosFiltros().nearLng).toBeUndefined();
    expect(leido(arbol)).not.toContain('Ordenados por cercanía');
  });

  it('trabajos: mientras la ubicación no llega la lista sigue por fecha y lo dice', async () => {
    let darPermiso;
    mockPermiso.mockReturnValue(new Promise((r) => { darPermiso = r; }));
    const arbol = await dibujar();
    await pausa(700);
    await act(async () => boton(arbol, 'orden-de-trabajos-cercanos').props.onPress());
    await esperar(arbol, 'Buscando tu ubicación…');
    await pausa(700);
    expect(ultimosFiltros().sortBy).toBeUndefined();

    await act(async () => darPermiso({ status: 'granted' }));
    await esperar(arbol, 'Ordenados por cercanía');
    await pausa(700);
    expect(ultimosFiltros()).toMatchObject({ sortBy: 'proximity', nearLat: -34.6, nearLng: -58.38 });
  });

  it('trabajos: si se niega el permiso, el aviso lo explica y la lista queda por fecha', async () => {
    mockPermiso.mockResolvedValue({ status: 'denied' });
    const arbol = await dibujar();
    await pausa(700);
    await act(async () => boton(arbol, 'orden-de-trabajos-cercanos').props.onPress());
    await esperar(arbol, 'revisá el permiso de ubicación de DOAPP');
    await pausa(700);
    expect(ultimosFiltros().sortBy).toBeUndefined();
    expect(ultimosFiltros().nearLat).toBeUndefined();
  });

  it('trabajos: si se niega el permiso y el perfil tiene su dirección en el mapa, ordena desde ahí y lo dice', async () => {
    mockPermiso.mockResolvedValue({ status: 'denied' });
    mockCuenta = { id: 'yo', workLatitude: -27.4712, workLongitude: -58.8306 };
    const arbol = await dibujar();
    await pausa(700);
    await act(async () => boton(arbol, 'orden-de-trabajos-cercanos').props.onPress());
    await esperar(arbol, 'dirección de tu perfil');
    await pausa(700);
    // Se manda el punto del perfil redondeado a ~1 km (la dirección exacta nunca sale), igual que uno del teléfono.
    expect(ultimosFiltros()).toMatchObject({ sortBy: 'proximity', nearLat: -27.47, nearLng: -58.83 });
  });

  it('al cambiar de pestaña la ubicación se suelta: no viaja a una búsqueda que no la pidió', async () => {
    const arbol = await dibujar();
    await pausa(700);
    await act(async () => boton(arbol, 'orden-de-trabajos-cercanos').props.onPress());
    await esperar(arbol, 'Ordenados por cercanía');

    await act(async () => arbol.root.findByType(Pestanas).props.onCambiar('users'));
    await esperar(arbol, 'Ana Pérez');
    await pausa(700);
    expect(leido(arbol)).not.toContain('(quitar)');
    expect(ultimaConsulta()).not.toMatch(/lat=|lng=/);

    await act(async () => arbol.root.findByType(Pestanas).props.onCambiar('jobs'));
    await pausa(700);
    expect(leido(arbol)).not.toContain('Ordenados por cercanía');
    expect(ultimosFiltros().sortBy).toBeUndefined();
    expect(ultimosFiltros().nearLat).toBeUndefined();
  });
});
