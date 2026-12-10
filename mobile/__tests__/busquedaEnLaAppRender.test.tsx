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
jest.mock('../services/api', () => ({ __esModule: true, get: jest.fn(), getImageUrl: () => undefined }));
jest.mock('../services/jobs', () => ({ ...jest.requireActual('../services/jobs'), getJobs: jest.fn() }));
import { get } from '../services/api';
import { getJobs } from '../services/jobs';
import Pestanas from '../components/ui/Pestanas';
import SearchScreen from '../app/(tabs)/search';

const mockGet = get as jest.Mock;
const mockGetJobs = getJobs as jest.Mock;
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
    mockGet.mockReset();
    mockGetJobs.mockReset();
    mockGet.mockResolvedValue(RESPUESTA);
    mockGetJobs.mockResolvedValue({ success: true, jobs: [] });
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
    // La ubicación todavía no está en la app: ni el botón ni el pedido.
    expect(t).not.toContain('Cerca de mí');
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
});
