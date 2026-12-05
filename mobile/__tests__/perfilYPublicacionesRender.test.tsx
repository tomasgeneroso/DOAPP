// @ts-nocheck -- react-test-renderer no trae tipos en este proyecto; la prueba solo mira lo que se ve y a qué responde cada botón
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { ThemeProvider } from '../context/ThemeContext';
import { rendimientoDe } from '../../shared/promocion/rendimiento';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined), removeItem: jest.fn(async () => undefined) }));
const mockEmpujar = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockEmpujar, back: jest.fn(), canGoBack: () => true, replace: jest.fn() }) }));
jest.mock('../services/api', () => ({
  __esModule: true,
  get: jest.fn(),
  getImageUrl: (p?: string | null) => (p ? (/^https?:/.test(p) ? p : `https://doapp.test${p.startsWith('/') ? '' : '/'}${p}`) : undefined),
}));
import { get } from '../services/api';
import HorarioDisponible from '../components/HorarioDisponible';
import TrabajoDeLaPublicacion from '../components/TrabajoDeLaPublicacion';
import EtiquetadoEnElPerfil from '../components/EtiquetadoEnElPerfil';
import ComoTeVa from '../components/ComoTeVa';

const mockGet = get as jest.Mock;

// El primer dibujo de cada componente carga sus módulos (iconos, Modal, imágenes) y en frío puede pasar de los 5 s por defecto.
jest.setTimeout(30000);

async function dibujar(elemento, esperar: string) {
  let arbol!: renderer.ReactTestRenderer;
  await act(async () => {
    arbol = renderer.create(<ThemeProvider>{elemento}</ThemeProvider>);
  });
  // El proveedor del tema y la carga de datos son asíncronos.
  for (let i = 0; i < 500 && !JSON.stringify(arbol.toJSON() ?? '').includes(esperar); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  }
  return arbol;
}
/** Lo que se LEE en pantalla: el texto de cada <Text> pegado (React parte «{n} días» en pedazos), y un espacio entre bloques distintos. */
const plano = (nodo): string => {
  if (nodo === null || nodo === undefined) return '';
  if (typeof nodo === 'string') return nodo;
  if (Array.isArray(nodo)) return nodo.map(plano).join(' ');
  const hijos = Array.isArray(nodo.children) ? nodo.children : [];
  return hijos.map(plano).join(nodo.type === 'Text' ? '' : ' ');
};
const texto = (arbol) => plano(arbol.toJSON()) + ' ' + JSON.stringify(arbol.toJSON(), (k, v) => (k === 'style' ? undefined : v));
const boton = (arbol, etiqueta: string) => arbol.root.findAll((n) => n.props.accessibilityLabel === etiqueta && typeof n.props.onPress === 'function')[0];

describe('HorarioDisponible (celular)', () => {
  it('muestra los días de lunes a domingo, en hora de Argentina, y descarta lo inválido', async () => {
    const arbol = await dibujar(
      <HorarioDisponible
        nombre="Ana Pérez"
        tramos={[
          { day: 0, start: '10:00', end: '12:00' },
          { day: 1, start: '15:00', end: '18:00' },
          { day: 1, start: '09:00', end: '13:00' },
          { day: 2, start: '18:00', end: '09:00' },
          { day: 9, start: '10:00', end: '11:00' },
        ]}
      />,
      'Horario disponible',
    );
    const t = texto(arbol);
    expect(t).toContain('hora de Argentina');
    expect(t.indexOf('Lunes')).toBeLessThan(t.indexOf('Domingo'));
    // Los tramos de un día salen de menor a mayor.
    expect(t.indexOf('09:00 a 13:00')).toBeLessThan(t.indexOf('15:00 a 18:00'));
    expect(t).not.toContain('Martes');
    expect(t).toContain('Escribile a Ana');
  });

  it('sin tramos válidos no dibuja nada', async () => {
    let arbol!: renderer.ReactTestRenderer;
    await act(async () => {
      arbol = renderer.create(<ThemeProvider><HorarioDisponible tramos={[{ day: 4, start: '10:00', end: '10:00' }]} /></ThemeProvider>);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(texto(arbol)).not.toContain('Horario disponible');
  });
});

describe('TrabajoDeLaPublicacion (celular)', () => {
  const trabajo = {
    id: 'j1',
    title: 'Arreglar la canilla',
    status: 'completed',
    rolDelAutor: 'trabajador',
    fotosDelPedido: [{ url: 'https://doapp.test/a.jpg', caption: 'La pérdida' }],
  };

  beforeEach(() => mockEmpujar.mockReset());

  it('dice quién hizo el trabajo, muestra las fotos del pedido aparte y abre el trabajo', async () => {
    const arbol = await dibujar(<TrabajoDeLaPublicacion trabajo={trabajo} />, 'Trabajo realizado');
    const t = texto(arbol);
    expect(t).toContain('Arreglar la canilla');
    expect(t).toContain('Terminado');
    expect(t).toContain('Fotos del pedido');
    expect(t).toContain('lo que había que arreglar');
    expect(t).toContain('La pérdida');
    await act(async () => {
      boton(arbol, 'Ver el trabajo Arreglar la canilla').props.onPress();
    });
    expect(mockEmpujar).toHaveBeenCalledWith('/job/j1');
  });

  it('una publicación de quien contrató dice «Trabajo contratado» y sin fotos no muestra el bloque del pedido', async () => {
    const arbol = await dibujar(<TrabajoDeLaPublicacion trabajo={{ ...trabajo, rolDelAutor: 'cliente', fotosDelPedido: [] }} />, 'Trabajo contratado');
    expect(texto(arbol)).not.toContain('Fotos del pedido');
  });

  it('tocar una foto la abre grande y se puede cerrar', async () => {
    const arbol = await dibujar(<TrabajoDeLaPublicacion trabajo={trabajo} />, 'Fotos del pedido');
    expect(boton(arbol, 'Cerrar la foto')).toBeUndefined();
    await act(async () => {
      boton(arbol, 'La pérdida').props.onPress();
    });
    expect(boton(arbol, 'Cerrar la foto')).toBeDefined();
    await act(async () => {
      boton(arbol, 'Cerrar la foto').props.onPress();
    });
    expect(boton(arbol, 'Cerrar la foto')).toBeUndefined();
  });
});

describe('EtiquetadoEnElPerfil (celular)', () => {
  beforeEach(() => {
    mockGet.mockReset();
    mockEmpujar.mockReset();
  });

  it('lista las publicaciones y los trabajos, y cada una lleva a su pantalla', async () => {
    mockGet.mockResolvedValue({
      success: true,
      posts: [
        { id: 'p1', title: 'Pintura del living', description: 'Quedó impecable', image: '/a.jpg', createdAt: '2026-12-01T10:00:00.000Z', author: { id: 'u2', name: 'Bruno' }, trabajo: { id: 'j1', title: 'Pintar el living', status: 'completed' } },
      ],
    });
    const arbol = await dibujar(<EtiquetadoEnElPerfil userId="u1" nombre="Ana" esPropio={false} />, 'Pintura del living');
    const t = texto(arbol);
    expect(t).toContain('Publicaciones donde aparece Ana');
    expect(t).toContain('1 publicación');
    expect(t).toContain('De Bruno');
    expect(t).toContain('Trabajos de esas publicaciones');
    expect(t).toContain('Pintar el living');
    await act(async () => {
      boton(arbol, 'Abrir la publicación Pintura del living').props.onPress();
    });
    expect(mockEmpujar).toHaveBeenLastCalledWith('/blog/p1');
    await act(async () => {
      boton(arbol, 'Abrir el trabajo Pintar el living').props.onPress();
    });
    expect(mockEmpujar).toHaveBeenLastCalledWith('/job/j1');
  });

  it('sin etiquetas dice que todavía no hay nada (distinto de una falla)', async () => {
    mockGet.mockResolvedValue({ success: true, posts: [] });
    const arbol = await dibujar(<EtiquetadoEnElPerfil userId="u1" nombre="Ana" esPropio />, 'Todavía no te etiquetaron');
    const t = texto(arbol);
    expect(t).toContain('Publicaciones en las que te etiquetaron');
    expect(t).not.toContain('No pudimos cargar');
  });

  it('una falla de carga se dice y se puede reintentar', async () => {
    mockGet.mockResolvedValueOnce({ success: false, message: 'Error de conexión' });
    const arbol = await dibujar(<EtiquetadoEnElPerfil userId="u1" nombre="Ana" esPropio={false} />, 'No pudimos cargar las etiquetas');
    expect(texto(arbol)).not.toContain('Todavía no hay publicaciones');
    mockGet.mockResolvedValueOnce({ success: true, posts: [] });
    await act(async () => {
      boton(arbol, 'Reintentar').props.onPress();
    });
    for (let i = 0; i < 100 && !texto(arbol).includes('Todavía no hay publicaciones'); i++) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
    }
    expect(texto(arbol)).toContain('Todavía no hay publicaciones donde aparezca Ana');
    expect(mockGet).toHaveBeenCalledTimes(2);
  });
});

describe('ComoTeVa (celular)', () => {
  it('muestra los ocho números, lo que dicen y la nota de que no se sabe quién es cada persona', async () => {
    const total = rendimientoDe({ impressions: 200, clicks: 20, visits: 10, bounces: 3, visitSeconds: 300, contacts: 2, totalPrice: 1000 });
    const arbol = await dibujar(<ComoTeVa resumen={{ total, referencia: null, lectura: [{ tono: 'atencion', texto: 'Se van enseguida: probá con una foto mejor.' }], diasContados: 3 }} />, 'Cómo te va');
    const t = texto(arbol);
    expect(t).toContain('3 días ya empezados');
    for (const titulo of ['Veces que se mostró', 'Veces que la tocaron', 'Entraron a tu perfil', 'Tiempo que se quedan', 'Se van enseguida', 'Te escribieron', 'Costo por clic', 'Costo por mensaje']) expect(t).toContain(titulo);
    expect(t).toContain('Se van enseguida: probá con una foto mejor.');
    expect(t).toContain('sin saber quién es cada persona');
  });

  it('un día solo dice «1 día» y un número sin datos dice qué falta en vez de 0', async () => {
    const arbol = await dibujar(<ComoTeVa resumen={{ total: rendimientoDe({}), referencia: null, lectura: [], diasContados: 1 }} />, 'Cómo te va');
    const t = texto(arbol);
    expect(t).toContain('1 día ya empezado');
    expect(t).not.toContain('1 día ya empezados');
    expect(t).toContain('Todavía nadie tocó la tarjeta.');
    // Ni un «0 s» ni un «0%» inventados: sin datos se dice qué falta.
    expect(t).not.toMatch(/(^|[^\d])0 s\b/);
    expect(t).not.toMatch(/(^|[^\d])0%/);
  });
});
