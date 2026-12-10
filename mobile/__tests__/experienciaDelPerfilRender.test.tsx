// @ts-nocheck -- react-test-renderer no trae tipos en este proyecto; la prueba solo mira lo que se ve y a qué responde cada botón
import React from 'react';
import { Alert, Linking } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { ThemeProvider } from '../context/ThemeContext';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined), removeItem: jest.fn(async () => undefined) }));
const mockVolver = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: mockVolver, canGoBack: () => true, replace: jest.fn() }) }));
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'yo-1', name: 'Ana Pérez' } }) }));
jest.mock('../services/api', () => ({
  __esModule: true,
  API_URL: 'https://doapp.test/api',
  getToken: jest.fn(async () => null),
  get: jest.fn(),
  put: jest.fn(),
  del: jest.fn(),
}));
import { get, put, del } from '../services/api';
import ExperienciaEnElPerfil from '../components/ExperienciaEnElPerfil';
import ExperienciaScreen from '../app/experiencia';

const mockGet = get as jest.Mock;
const mockPut = put as jest.Mock;
const mockDel = del as jest.Mock;

jest.setTimeout(30000);

const PUESTO = { id: 'p1', puesto: 'Desarrolladora backend', lugar: 'Acme', desde: '2021-03', hasta: null, actual: true, descripcion: 'Node y Postgres' };
const PASADO = { id: 'p2', puesto: 'Soporte técnico', lugar: '', desde: '2018-02', hasta: '2020-12', actual: false, descripcion: '' };

async function dibujar(elemento, esperar: string) {
  let arbol!: renderer.ReactTestRenderer;
  await act(async () => {
    arbol = renderer.create(<ThemeProvider>{elemento}</ThemeProvider>);
  });
  for (let i = 0; i < 500 && !texto(arbol).includes(esperar); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  }
  return arbol;
}
const plano = (nodo): string => {
  if (nodo === null || nodo === undefined) return '';
  if (typeof nodo === 'string') return nodo;
  if (Array.isArray(nodo)) return nodo.map(plano).join(' ');
  const hijos = Array.isArray(nodo.children) ? nodo.children : [];
  return hijos.map(plano).join(nodo.type === 'Text' ? '' : ' ');
};
// Lo que se lee en pantalla más las etiquetas de accesibilidad (sin recorrer props con referencias circulares, como los contextos).
const etiquetas = (nodo): string => {
  if (!nodo || typeof nodo === 'string') return '';
  if (Array.isArray(nodo)) return nodo.map(etiquetas).join(' ');
  const propias = typeof nodo.props?.accessibilityLabel === 'string' ? nodo.props.accessibilityLabel : '';
  return [propias, ...(Array.isArray(nodo.children) ? nodo.children.map(etiquetas) : [])].join(' ');
};
const texto = (arbol) => plano(arbol.toJSON()) + ' ' + etiquetas(arbol.toJSON());
const porId = (arbol, id: string) => arbol.root.findAll((n) => n.props.testID === id && typeof n.type === 'string' || (n.props.testID === id && n.props.onPress))[0];
const apretar = async (nodo) => {
  await act(async () => {
    await nodo.props.onPress();
  });
};

describe('experiencia en el perfil de otra persona (celular)', () => {
  beforeEach(() => {
    mockGet.mockReset();
    jest.restoreAllMocks();
  });

  it('sin la sección (el servidor no manda nada) no dibuja nada', async () => {
    const arbol = await dibujar(<ExperienciaEnElPerfil userId="u-1" />, 'zzz-no-aparece');
    expect(arbol.toJSON()).toBeNull();
  });

  it('encendida pero vacía y sin currículum, tampoco', async () => {
    const arbol = await dibujar(<ExperienciaEnElPerfil userId="u-1" experiencia={[]} tieneCurriculum={false} />, 'zzz-no-aparece');
    expect(arbol.toJSON()).toBeNull();
  });

  it('muestra los puestos con su período y, si hay currículum, el botón para descargarlo', async () => {
    const arbol = await dibujar(<ExperienciaEnElPerfil userId="u-1" experiencia={[PUESTO, PASADO]} tieneCurriculum />, 'Experiencia');
    const t = texto(arbol);
    expect(t).toContain('Desarrolladora backend');
    expect(t).toContain('Acme');
    expect(t).toContain('marzo 2021 – actualidad');
    expect(t).toContain('febrero 2018 – diciembre 2020');
    expect(t).toContain('Node y Postgres');
    expect(t).toContain('Descargar currículum');
  });

  it('sin currículum no hay botón de descarga', async () => {
    const arbol = await dibujar(<ExperienciaEnElPerfil userId="u-1" experiencia={[PUESTO]} tieneCurriculum={false} />, 'Experiencia');
    expect(texto(arbol)).not.toContain('Descargar currículum');
  });

  it('el botón pide el enlace firmado de ESA persona y lo abre con el navegador del teléfono', async () => {
    mockGet.mockResolvedValue({ success: true, url: '/api/archivo?ruta=cv%2Fcv-a.pdf&firma=abc&vence=123' });
    const abrir = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    abrir.mockClear(); // en la app de pruebas openURL ya es un mock y arrastra las llamadas de la prueba anterior
    const arbol = await dibujar(<ExperienciaEnElPerfil userId="u-9" experiencia={[PUESTO]} tieneCurriculum />, 'Descargar currículum');
    await apretar(porId(arbol, 'descargar-curriculum'));
    expect(mockGet).toHaveBeenCalledWith('/users/u-9/curriculum/enlace');
    expect(abrir).toHaveBeenCalledWith('https://doapp.test/api/archivo?ruta=cv%2Fcv-a.pdf&firma=abc&vence=123');
  });

  it('si la persona ya no tiene currículum, se lo dice (no abre nada)', async () => {
    mockGet.mockResolvedValue({ success: false, status: 404, code: 'SIN_CURRICULUM' });
    const abrir = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    abrir.mockClear(); // en la app de pruebas openURL ya es un mock y arrastra las llamadas de la prueba anterior
    const aviso = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const arbol = await dibujar(<ExperienciaEnElPerfil userId="u-9" experiencia={[PUESTO]} tieneCurriculum />, 'Descargar currículum');
    await apretar(porId(arbol, 'descargar-curriculum'));
    expect(abrir).not.toHaveBeenCalled();
    expect(aviso).toHaveBeenCalledWith('Currículum', 'Esta persona no tiene un currículum para descargar.');
  });
});

describe('«Experiencia y currículum» (pantalla propia)', () => {
  const propia = (sobre = {}) => ({ success: true, data: { mostrar: false, experiencia: [], curriculum: null, ...sobre } });

  beforeEach(() => {
    mockGet.mockReset();
    mockPut.mockReset();
    mockDel.mockReset();
    jest.restoreAllMocks();
  });

  it('si no se pudo cargar lo dice y no muestra una lista vacía como si fuera la tuya', async () => {
    mockGet.mockResolvedValue({ success: false, message: 'Error de conexión' });
    const arbol = await dibujar(<ExperienciaScreen />, 'No pudimos cargar tu experiencia');
    const t = texto(arbol);
    expect(t).toContain('No pudimos cargar tu experiencia');
    expect(t).not.toContain('Todavía no cargaste');
  });

  it('nace apagada: explica qué pasa y deja encenderla', async () => {
    mockGet.mockResolvedValue(propia());
    mockPut.mockResolvedValue(propia({ mostrar: true }));
    const arbol = await dibujar(<ExperienciaScreen />, 'Todavía no cargaste');
    const t = texto(arbol);
    expect(t).toContain('Apagado: tu perfil no muestra nada de esto');
    expect(t).toContain('Todavía no subiste un currículum');
    expect(t).toContain('doapparg.com');
    const interruptor = arbol.root.findAll((n) => n.props.accessibilityLabel === 'Mostrar experiencia y currículum en mi perfil' && typeof n.props.onValueChange === 'function')[0];
    await act(async () => {
      await interruptor.props.onValueChange(true);
    });
    expect(mockPut).toHaveBeenCalledWith('/users/me/experiencia', { mostrar: true });
    expect(texto(arbol)).toContain('Tu perfil muestra tu experiencia');
  });

  it('un puesto mal cargado no se manda: dice qué corregir', async () => {
    mockGet.mockResolvedValue(propia());
    const arbol = await dibujar(<ExperienciaScreen />, 'Agregar');
    await apretar(porId(arbol, 'editar-experiencia'));
    const campos = arbol.root.findAll((n) => typeof n.props.onChangeText === 'function' && typeof n.type === 'string');
    // «Qué hacías» (0), «Dónde» (1), «Desde» (2): se carga un puesto sin fecha de inicio.
    await act(async () => campos[0].props.onChangeText('Electricista'));
    await apretar(porId(arbol, 'guardar-experiencia'));
    expect(mockPut).not.toHaveBeenCalled();
    expect(texto(arbol)).toMatch(/fecha de inicio/);
  });

  it('guarda el puesto con el mes en AAAA-MM y muestra lo que devolvió el servidor', async () => {
    mockGet.mockResolvedValue(propia());
    mockPut.mockResolvedValue(propia({ experiencia: [{ ...PUESTO, puesto: 'Electricista', lugar: '', descripcion: '' }] }));
    const arbol = await dibujar(<ExperienciaScreen />, 'Agregar');
    await apretar(porId(arbol, 'editar-experiencia'));
    const campos = () => arbol.root.findAll((n) => typeof n.props.onChangeText === 'function' && typeof n.type === 'string');
    await act(async () => campos()[0].props.onChangeText('Electricista'));
    await act(async () => campos()[2].props.onChangeText('03/2021'));
    const actual = arbol.root.findAll((n) => typeof n.props.onValueChange === 'function' && /trabajo acá actualmente/.test(n.props.accessibilityLabel || ''))[0];
    await act(async () => actual.props.onValueChange(true));
    await apretar(porId(arbol, 'guardar-experiencia'));
    expect(mockPut).toHaveBeenCalledTimes(1);
    const [ruta, cuerpo] = mockPut.mock.calls[0];
    expect(ruta).toBe('/users/me/experiencia');
    expect(cuerpo.experiencia).toEqual([expect.objectContaining({ puesto: 'Electricista', desde: '2021-03', hasta: null, actual: true })]);
    expect(texto(arbol)).toContain('Electricista');
    expect(porId(arbol, 'editor-de-experiencia')).toBeUndefined();
  });

  it('con currículum subido: dice cuándo, deja descargarlo y quitarlo (con confirmación)', async () => {
    mockGet.mockResolvedValue(propia({ mostrar: true, curriculum: { subidoEl: '2026-12-08T15:00:00.000Z' } }));
    mockDel.mockResolvedValue({ success: true });
    let confirmar;
    jest.spyOn(Alert, 'alert').mockImplementation((titulo, mensaje, botones) => {
      confirmar = botones?.find((b) => b.text === 'Quitar');
    });
    const arbol = await dibujar(<ExperienciaScreen />, 'Subido el');
    expect(texto(arbol)).toContain('Descargar mi currículum');
    await apretar(porId(arbol, 'quitar-curriculum'));
    // Antes de confirmar no se borra nada.
    expect(mockDel).not.toHaveBeenCalled();
    await act(async () => {
      await confirmar.onPress();
    });
    expect(mockDel).toHaveBeenCalledWith('/users/me/curriculum');
    expect(texto(arbol)).toContain('Todavía no subiste un currículum');
  });
});
