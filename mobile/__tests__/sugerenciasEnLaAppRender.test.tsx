// @ts-nocheck -- react-test-renderer no trae tipos en este proyecto; la prueba solo mira lo que se ve y a qué responde cada botón
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { ThemeProvider } from '../context/ThemeContext';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined), removeItem: jest.fn(async () => undefined) }));
const mockEmpujar = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockEmpujar, back: jest.fn(), canGoBack: () => true, replace: jest.fn() }) }));
jest.mock('../services/api', () => ({
  __esModule: true,
  get: jest.fn(),
  post: jest.fn(),
  getImageUrl: (p?: string | null) => (p ? (/^https?:/.test(p) ? p : `https://doapp.test${p.startsWith('/') ? '' : '/'}${p}`) : undefined),
}));
jest.mock('../services/sugerencias', () => ({
  __esModule: true,
  pedirTrabajadoresSugeridos: jest.fn(),
  pedirTrabajosSugeridos: jest.fn(),
  invitarAPostularse: jest.fn(),
  meInvitaronAEsteTrabajo: jest.fn(),
}));
let mockUbicacion = { punto: null, estado: 'sin-pedir', pedir: jest.fn(), quitar: jest.fn() };
jest.mock('../hooks/useMiUbicacion', () => ({ __esModule: true, useMiUbicacion: () => mockUbicacion }));

import { invitarAPostularse, meInvitaronAEsteTrabajo, pedirTrabajadoresSugeridos, pedirTrabajosSugeridos } from '../services/sugerencias';
import TrabajadoresSugeridos from '../components/TrabajadoresSugeridos';
import TrabajosParaVos from '../components/TrabajosParaVos';
import AvisoDeInvitacion from '../components/AvisoDeInvitacion';

const mockPersonas = pedirTrabajadoresSugeridos as jest.Mock;
const mockTrabajos = pedirTrabajosSugeridos as jest.Mock;
const mockInvitar = invitarAPostularse as jest.Mock;
const mockMeInvitaron = meInvitaronAEsteTrabajo as jest.Mock;

jest.setTimeout(30000);

const persona = (id: string, extra = {}) => ({
  id,
  name: `Persona ${id}`,
  username: `p${id}`,
  avatar: null,
  rating: 4.5,
  reviewsCount: 3,
  completedJobs: 5,
  profession: 'Plomero matriculado',
  city: 'Corrientes',
  state: 'Corrientes',
  rubros: [{ id: 'plomeria', label: 'Plomería' }],
  workAnyCategory: false,
  pro: false,
  cercaDelTrabajo: true,
  coincideElRubro: true,
  invitado: false,
  ...extra,
});
const trabajo = (id: string, extra = {}) => ({
  id,
  title: `Trabajo ${id}`,
  summary: 'Resumen',
  price: 20000,
  location: 'Corrientes',
  neighborhood: null,
  startDate: '2027-01-10T15:00:00.000Z',
  client: { rating: 4.2, reviewsCount: 2 },
  sugerencia: { cercaDeVos: true, coincideConTusIntereses: true, invitado: false },
  ...extra,
});

async function dibujar(elemento, esperar?: string) {
  let arbol!: renderer.ReactTestRenderer;
  await act(async () => {
    arbol = renderer.create(<ThemeProvider>{elemento}</ThemeProvider>);
  });
  for (let i = 0; i < 500 && esperar && !JSON.stringify(arbol.toJSON() ?? '').includes(esperar); i++) {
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
const texto = (arbol) => plano(arbol.toJSON());
const porId = (arbol, testID: string) => arbol.root.findAll((n) => n.props.testID === testID && typeof n.type === 'string');
/** Toca el elemento: se sube desde el nodo que se ve hasta el que responde al toque (`onPress`). */
const tocar = async (nodo) => {
  let n = nodo;
  while (n && typeof n.props.onPress !== 'function') n = n.parent;
  expect(n).toBeDefined();
  await act(async () => {
    await n.props.onPress();
  });
};

beforeEach(() => {
  mockPersonas.mockReset();
  mockTrabajos.mockReset();
  mockInvitar.mockReset();
  mockMeInvitaron.mockReset();
  mockEmpujar.mockReset();
  mockUbicacion = { punto: null, estado: 'sin-pedir', pedir: jest.fn(), quitar: jest.fn() };
});

describe('TrabajadoresSugeridos (app, quien publicó)', () => {
  it('muestra las personas con sus etiquetas (cercanía y rubro), la insignia PRO y nunca una distancia', async () => {
    mockPersonas.mockResolvedValue({ ok: true, items: [persona('a', { pro: true }), persona('b', { cercaDelTrabajo: false })], hayMas: false, extra: { puedeInvitar: true, sinUbicacion: false } });
    const arbol = await dibujar(<TrabajadoresSugeridos jobId="job-1" />, 'Persona a');
    const t = texto(arbol);
    expect(t).toContain('Personas que podrían hacer este trabajo');
    expect(t).toContain('Persona a');
    expect(t).toContain('Persona b');
    expect(t).toContain('PRO');
    expect(t).toContain('Cerca del trabajo');
    expect(t).toContain('Hace este rubro');
    expect(t).toContain('Plomero matriculado');
    expect(t).not.toMatch(/\d\s?km/i);
    expect(mockPersonas).toHaveBeenCalledWith('job-1', 1);
    // Acá sí pesa la cuenta PRO (quien publica ELIGE a una persona), y la explicación va en la «i», no suelta bajo el título.
    expect(t).not.toContain('Invitar no obliga');
    await tocar(porId(arbol, 'info-trabajadores-sugeridos')[0]);
    expect(texto(arbol)).toContain('Invitar no obliga');
    expect(texto(arbol)).toContain('las cuentas PRO suben unos puestos');
  });

  it('invitar: llama al servidor con esa persona y pasa a «Invitado» (y ya no se puede invitar de nuevo)', async () => {
    mockPersonas.mockResolvedValue({ ok: true, items: [persona('a')], hayMas: false, extra: { puedeInvitar: true, sinUbicacion: false } });
    mockInvitar.mockResolvedValue({ ok: true });
    const arbol = await dibujar(<TrabajadoresSugeridos jobId="job-1" />, 'Persona a');
    await tocar(porId(arbol, 'invitar-a-postularse')[0]);
    expect(mockInvitar).toHaveBeenCalledWith('job-1', 'a');
    expect(porId(arbol, 'sugerido-invitado')).toHaveLength(1);
    expect(porId(arbol, 'invitar-a-postularse')).toHaveLength(0);
  });

  it('si invitar falla se dice por qué y se puede probar de nuevo', async () => {
    mockPersonas.mockResolvedValue({ ok: true, items: [persona('a')], hayMas: false, extra: { puedeInvitar: true, sinUbicacion: false } });
    mockInvitar.mockResolvedValueOnce({ ok: false, mensaje: 'Llegaste al tope de invitaciones de hoy.' });
    const arbol = await dibujar(<TrabajadoresSugeridos jobId="job-1" />, 'Persona a');
    await tocar(porId(arbol, 'invitar-a-postularse')[0]);
    expect(texto(arbol)).toContain('Llegaste al tope de invitaciones de hoy.');
    expect(porId(arbol, 'invitar-a-postularse')).toHaveLength(1);
    mockInvitar.mockResolvedValueOnce({ ok: true });
    await tocar(porId(arbol, 'invitar-a-postularse')[0]);
    expect(porId(arbol, 'sugerido-invitado')).toHaveLength(1);
  });

  it('quien ya venía invitada del servidor se ve «Invitado» sin botón', async () => {
    mockPersonas.mockResolvedValue({ ok: true, items: [persona('a', { invitado: true })], hayMas: false, extra: { puedeInvitar: true, sinUbicacion: false } });
    const arbol = await dibujar(<TrabajadoresSugeridos jobId="job-1" />, 'Persona a');
    expect(porId(arbol, 'sugerido-invitado')).toHaveLength(1);
    expect(porId(arbol, 'invitar-a-postularse')).toHaveLength(0);
  });

  it('un trabajo que ya no admite invitar no dibuja nada (el resto de la pantalla ya lo dice)', async () => {
    mockPersonas.mockResolvedValue({ ok: true, items: [], hayMas: false, extra: { puedeInvitar: false, sinUbicacion: false } });
    const arbol = await dibujar(<TrabajadoresSugeridos jobId="job-1" />);
    for (let i = 0; i < 10; i++) await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(porId(arbol, 'trabajadores-sugeridos')).toHaveLength(0);
  });

  it('infinito: al llegar al final pide la página que sigue, suma sin repetir y deja de pedir cuando no hay más', async () => {
    mockPersonas
      .mockResolvedValueOnce({ ok: true, items: [persona('a'), persona('b')], hayMas: true, extra: { puedeInvitar: true, sinUbicacion: false } })
      .mockResolvedValueOnce({ ok: true, items: [persona('b'), persona('c')], hayMas: false, extra: { puedeInvitar: true, sinUbicacion: false } });
    const arbol = await dibujar(<TrabajadoresSugeridos jobId="job-1" />, 'Persona b');
    const lista = () => arbol.root.findByProps({ testID: 'carrusel-de-sugeridos' });
    await act(async () => {
      lista().props.onEndReached();
    });
    await dibujar_espera(arbol, 'Persona c');
    expect(mockPersonas).toHaveBeenCalledTimes(2);
    expect(mockPersonas).toHaveBeenLastCalledWith('job-1', 2);
    expect(porId(arbol, 'sugerido')).toHaveLength(3); // «b» no se repite
    // Ya no hay más: llegar de nuevo al final no pide nada.
    await act(async () => {
      lista().props.onEndReached();
    });
    expect(mockPersonas).toHaveBeenCalledTimes(2);
  });

  it('si la carga falla se dice y «Reintentar» vuelve a pedir; el trabajo sin dirección en el mapa lo aclara', async () => {
    mockPersonas.mockResolvedValueOnce({ ok: false, mensaje: 'No pudimos cargar las sugerencias. Probá de nuevo.' });
    const arbol = await dibujar(<TrabajadoresSugeridos jobId="job-1" />, 'No pudimos cargar');
    expect(porId(arbol, 'sugeridos-error')).toHaveLength(1);
    mockPersonas.mockResolvedValueOnce({ ok: true, items: [persona('a')], hayMas: false, extra: { puedeInvitar: true, sinUbicacion: true } });
    await tocar(porId(arbol, 'sugeridos-reintentar')[0]);
    await dibujar_espera(arbol, 'Persona a');
    expect(porId(arbol, 'sugeridos-error')).toHaveLength(0);
    expect(texto(arbol)).toContain('no tiene una dirección en el mapa');
  });

  it('sin personas todavía lo dice (no queda un hueco mudo)', async () => {
    mockPersonas.mockResolvedValue({ ok: true, items: [], hayMas: false, extra: { puedeInvitar: true, sinUbicacion: false } });
    const arbol = await dibujar(<TrabajadoresSugeridos jobId="job-1" />, 'Todavía no encontramos');
    expect(porId(arbol, 'sugeridos-vacio')).toHaveLength(1);
  });
});

async function dibujar_espera(arbol, esperar: string) {
  for (let i = 0; i < 500 && !JSON.stringify(arbol.toJSON() ?? '').includes(esperar); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  }
}

describe('TrabajosParaVos (app, quien busca trabajo)', () => {
  it('muestra los trabajos con «Va con tus intereses» / «Cerca de vos» y «Te invitaron», SIN marca PRO aunque quien publicó la tenga, y lleva al trabajo', async () => {
    // Un servidor viejo o un cliente raro podría mandar `pro`: la pantalla no lo dibuja (al ver una publicación no importa si quien publicó es PRO).
    mockTrabajos.mockResolvedValue({
      ok: true,
      items: [trabajo('j1', { sugerencia: { pro: true, cercaDeVos: true, coincideConTusIntereses: true, invitado: false } }), trabajo('j2', { sugerencia: { cercaDeVos: false, coincideConTusIntereses: true, invitado: true } })],
      hayMas: false,
      extra: 'perfil',
    });
    const arbol = await dibujar(<TrabajosParaVos />, 'Trabajo j1');
    const t = texto(arbol);
    expect(t).toContain('Trabajos para vos');
    expect(t).toContain('Va con tus intereses');
    expect(t).toContain('Cerca de vos');
    expect(t).not.toContain('PRO');
    expect(t).toContain('Te invitaron');
    expect(t).not.toMatch(/\d\s?km/i);
    await tocar(porId(arbol, 'trabajo-sugerido')[0]);
    expect(mockEmpujar).toHaveBeenCalledWith('/job/j1');
  });

  it('la explicación va en una «i» junto al título: cerrada por omisión, se despliega al tocarla y se pliega al volver a tocarla', async () => {
    mockTrabajos.mockResolvedValue({ ok: true, items: [trabajo('j1')], hayMas: false, extra: 'perfil' });
    const arbol = await dibujar(<TrabajosParaVos />, 'Trabajo j1');
    expect(texto(arbol)).not.toContain('Primero lo que va con tus intereses');
    expect(porId(arbol, 'info-trabajos-para-vos-texto')).toHaveLength(0);
    // Sin falla de ubicación y con la dirección del perfil, tampoco queda suelto el aviso de origen: también está en la «i».
    expect(porId(arbol, 'origen-de-la-ubicacion')).toHaveLength(0);
    const boton = porId(arbol, 'info-trabajos-para-vos')[0];
    expect(boton.props.accessibilityLabel).toBe('Más información: Trabajos para vos');
    expect(boton.props.accessibilityState).toEqual({ expanded: false });
    await tocar(boton);
    const abierto = texto(arbol);
    expect(abierto).toContain('Primero lo que va con tus intereses');
    expect(abierto).toContain('dirección de tu perfil');
    expect(abierto).toContain('sea PRO no cambia el orden');
    expect(porId(arbol, 'info-trabajos-para-vos')[0].props.accessibilityState).toEqual({ expanded: true });
    await tocar(porId(arbol, 'info-trabajos-para-vos')[0]);
    expect(porId(arbol, 'info-trabajos-para-vos-texto')).toHaveLength(0);
  });

  it('sin la ubicación del teléfono dice que usa la dirección del perfil; con la ubicación negada dice también por qué', async () => {
    mockTrabajos.mockResolvedValue({ ok: true, items: [trabajo('j1')], hayMas: false, extra: 'perfil' });
    mockUbicacion = { punto: null, estado: 'negada', pedir: jest.fn(), quitar: jest.fn() };
    const arbol = await dibujar(<TrabajosParaVos />, 'Trabajo j1');
    const origen = plano(porId(arbol, 'origen-de-la-ubicacion')[0]);
    expect(origen).toContain('No pudimos ver tu ubicación');
    expect(origen).toContain('dirección de tu perfil');
  });

  it('«Usar mi ubicación» la pide; con ubicación elegida se vuelve a pedir desde ahí y se puede quitar', async () => {
    mockTrabajos.mockResolvedValue({ ok: true, items: [trabajo('j1')], hayMas: false, extra: 'perfil' });
    const arbol = await dibujar(<TrabajosParaVos />, 'Trabajo j1');
    await tocar(porId(arbol, 'usar-mi-ubicacion-sugeridos')[0]);
    expect(mockUbicacion.pedir).toHaveBeenCalledTimes(1);

    mockTrabajos.mockClear();
    mockUbicacion = { punto: { lat: -27.47, lng: -58.83 }, estado: 'lista', pedir: jest.fn(), quitar: jest.fn() };
    mockTrabajos.mockResolvedValue({ ok: true, items: [trabajo('j9')], hayMas: false, extra: 'elegida' });
    await act(async () => {
      arbol.update(<ThemeProvider><TrabajosParaVos /></ThemeProvider>);
    });
    await dibujar_espera(arbol, 'Trabajo j9');
    expect(mockTrabajos).toHaveBeenCalledWith(1, { lat: -27.47, lng: -58.83 });
    // Con una ubicación elegida no hace falta un aviso aparte: lo explica la «i».
    expect(porId(arbol, 'origen-de-la-ubicacion')).toHaveLength(0);
    await tocar(porId(arbol, 'info-trabajos-para-vos')[0]);
    expect(texto(arbol)).toContain('ubicación que elijas');
    await tocar(porId(arbol, 'quitar-ubicacion-sugeridos')[0]);
    expect(mockUbicacion.quitar).toHaveBeenCalledTimes(1);
  });

  it('infinito: pide la página que sigue al llegar al final', async () => {
    mockTrabajos
      .mockResolvedValueOnce({ ok: true, items: [trabajo('j1')], hayMas: true, extra: 'perfil' })
      .mockResolvedValueOnce({ ok: true, items: [trabajo('j2')], hayMas: false, extra: 'perfil' });
    const arbol = await dibujar(<TrabajosParaVos />, 'Trabajo j1');
    await act(async () => {
      arbol.root.findByProps({ testID: 'carrusel-de-trabajos' }).props.onEndReached();
    });
    await dibujar_espera(arbol, 'Trabajo j2');
    expect(mockTrabajos).toHaveBeenLastCalledWith(2, null);
    expect(porId(arbol, 'trabajo-sugerido')).toHaveLength(2);
  });

  it('sin trabajos y sin desde dónde medir explica cómo conseguir sugerencias; sin trabajos pero con dirección no dibuja nada', async () => {
    mockTrabajos.mockResolvedValue({ ok: true, items: [], hayMas: false, extra: 'ninguno' });
    const sinPunto = await dibujar(<TrabajosParaVos />, 'Todavía no tenemos trabajos');
    expect(porId(sinPunto, 'trabajos-para-vos-vacio')).toHaveLength(1);

    mockTrabajos.mockResolvedValue({ ok: true, items: [], hayMas: false, extra: 'perfil' });
    const conDireccion = await dibujar(<TrabajosParaVos />);
    for (let i = 0; i < 10; i++) await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(porId(conDireccion, 'trabajos-para-vos')).toHaveLength(0);
  });

  it('si la carga falla se dice y se puede reintentar', async () => {
    mockTrabajos.mockResolvedValueOnce({ ok: false, mensaje: 'No pudimos cargar las sugerencias. Probá de nuevo.' });
    const arbol = await dibujar(<TrabajosParaVos />, 'No pudimos cargar');
    expect(porId(arbol, 'trabajos-para-vos-error')).toHaveLength(1);
    mockTrabajos.mockResolvedValueOnce({ ok: true, items: [trabajo('j1')], hayMas: false, extra: 'perfil' });
    await tocar(porId(arbol, 'trabajos-para-vos-reintentar')[0]);
    await dibujar_espera(arbol, 'Trabajo j1');
    expect(porId(arbol, 'trabajos-para-vos-error')).toHaveLength(0);
  });
});

describe('AvisoDeInvitacion (app, quien trabaja)', () => {
  it('dice «Te invitaron a postularte» solo si el servidor lo confirma, y aclara que no obliga a nada', async () => {
    mockMeInvitaron.mockResolvedValue(true);
    const si = await dibujar(<AvisoDeInvitacion jobId="job-1" />, 'Te invitaron');
    expect(texto(si)).toContain('no te obliga a nada');
    expect(mockMeInvitaron).toHaveBeenCalledWith('job-1');

    mockMeInvitaron.mockResolvedValue(false);
    const no = await dibujar(<AvisoDeInvitacion jobId="job-2" />);
    for (let i = 0; i < 10; i++) await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(porId(no, 'te-invitaron-a-postularte')).toHaveLength(0);
  });
});
