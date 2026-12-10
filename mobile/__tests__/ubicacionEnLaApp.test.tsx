// @ts-nocheck -- react-test-renderer no trae tipos en este proyecto; la prueba solo mira lo que el hook devuelve
import React from 'react';
import renderer, { act } from 'react-test-renderer';

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  Accuracy: { Low: 2 },
}));
import * as Location from 'expo-location';
import { useMiUbicacion, ESPERA_MAXIMA_DE_LA_UBICACION_MS } from '../hooks/useMiUbicacion';

const permiso = Location.requestForegroundPermissionsAsync as jest.Mock;
const ultimaConocida = Location.getLastKnownPositionAsync as jest.Mock;
const actual = Location.getCurrentPositionAsync as jest.Mock;

const posicion = (lat: number, lng: number) => ({ coords: { latitude: lat, longitude: lng } });

/** Monta el hook y deja a mano lo que devuelve (siempre lo último). */
function montar() {
  const salida: { actual: ReturnType<typeof useMiUbicacion> | null } = { actual: null };
  const Sonda = () => {
    salida.actual = useMiUbicacion();
    return null;
  };
  let arbol;
  act(() => {
    arbol = renderer.create(<Sonda />);
  });
  return { salida, arbol };
}

/** Una promesa que se resuelve cuando se le dice (para probar respuestas que llegan tarde). */
function pendiente<T>() {
  let resolver!: (v: T) => void;
  const promesa = new Promise<T>((r) => { resolver = r; });
  return { promesa, resolver };
}

beforeEach(() => {
  permiso.mockReset();
  ultimaConocida.mockReset();
  actual.mockReset();
});

describe('ubicación aproximada en la app («Cerca de mí» y «Más cercanos»)', () => {
  it('antes de tocar nada no se pide ningún permiso ni posición', () => {
    const { salida } = montar();
    expect(salida.actual.estado).toBe('sin-pedir');
    expect(salida.actual.punto).toBeNull();
    expect(permiso).not.toHaveBeenCalled();
    expect(ultimaConocida).not.toHaveBeenCalled();
    expect(actual).not.toHaveBeenCalled();
  });

  it('con permiso y una posición reciente del teléfono: la usa, redondeada a ~1 km, sin encender el GPS', async () => {
    permiso.mockResolvedValue({ status: 'granted' });
    ultimaConocida.mockResolvedValue(posicion(-34.603722, -58.381592));
    const { salida } = montar();
    await act(async () => { await salida.actual.pedir(); });
    expect(salida.actual.estado).toBe('lista');
    expect(salida.actual.punto).toEqual({ lat: -34.6, lng: -58.38 });
    expect(ultimaConocida).toHaveBeenCalledWith({ maxAge: 600_000 });
    expect(actual).not.toHaveBeenCalled();
  });

  it('sin posición reciente pide una de baja precisión (nunca la exacta)', async () => {
    permiso.mockResolvedValue({ status: 'granted' });
    ultimaConocida.mockResolvedValue(null);
    actual.mockResolvedValue(posicion(-32.9468, -60.6393));
    const { salida } = montar();
    await act(async () => { await salida.actual.pedir(); });
    expect(actual).toHaveBeenCalledWith({ accuracy: Location.Accuracy.Low });
    expect(salida.actual.punto).toEqual({ lat: -32.95, lng: -60.64 });
    expect(salida.actual.estado).toBe('lista');
  });

  it('con el permiso negado: «negada», sin ubicación y sin pedir la posición', async () => {
    permiso.mockResolvedValue({ status: 'denied' });
    const { salida } = montar();
    await act(async () => { await salida.actual.pedir(); });
    expect(salida.actual.estado).toBe('negada');
    expect(salida.actual.punto).toBeNull();
    expect(ultimaConocida).not.toHaveBeenCalled();
    expect(actual).not.toHaveBeenCalled();
  });

  it('si el teléfono falla (ubicación apagada, módulo ausente): «no-disponible», nunca un lugar inventado', async () => {
    permiso.mockResolvedValue({ status: 'granted' });
    ultimaConocida.mockRejectedValue(new Error('Location provider is unavailable'));
    const { salida } = montar();
    await act(async () => { await salida.actual.pedir(); });
    expect(salida.actual.estado).toBe('no-disponible');
    expect(salida.actual.punto).toBeNull();

    permiso.mockRejectedValue(new Error('módulo nativo ausente'));
    await act(async () => { await salida.actual.pedir(); });
    expect(salida.actual.estado).toBe('no-disponible');
  });

  it('sin señal no espera para siempre: a los 10 segundos se rinde', async () => {
    jest.useFakeTimers();
    try {
      permiso.mockResolvedValue({ status: 'granted' });
      ultimaConocida.mockResolvedValue(null);
      actual.mockReturnValue(new Promise(() => {})); // nunca contesta
      const { salida } = montar();
      let pedido;
      await act(async () => { pedido = salida.actual.pedir(); });
      expect(salida.actual.estado).toBe('buscando');
      await act(async () => { jest.advanceTimersByTime(ESPERA_MAXIMA_DE_LA_UBICACION_MS + 1); });
      await act(async () => { await pedido; });
      expect(salida.actual.estado).toBe('no-disponible');
      expect(salida.actual.punto).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('mientras busca dice «buscando»', async () => {
    const espera = pendiente<{ status: string }>();
    permiso.mockReturnValue(espera.promesa);
    const { salida } = montar();
    let pedido;
    await act(async () => { pedido = salida.actual.pedir(); });
    expect(salida.actual.estado).toBe('buscando');
    permiso.mockResolvedValue({ status: 'granted' });
    await act(async () => { espera.resolver({ status: 'denied' }); await pedido; });
    expect(salida.actual.estado).toBe('negada');
  });

  it('quitar suelta la ubicación; una respuesta que llega después de quitarla ya no vale', async () => {
    permiso.mockResolvedValue({ status: 'granted' });
    const tarde = pendiente<any>();
    ultimaConocida.mockReturnValue(tarde.promesa);
    const { salida } = montar();
    let pedido;
    await act(async () => { pedido = salida.actual.pedir(); });
    await act(async () => { salida.actual.quitar(); });
    expect(salida.actual.estado).toBe('sin-pedir');
    await act(async () => { tarde.resolver(posicion(-34.6037, -58.3816)); await pedido; });
    expect(salida.actual.estado).toBe('sin-pedir');
    expect(salida.actual.punto).toBeNull();

    // Y con una ubicación ya puesta, quitar la borra.
    ultimaConocida.mockResolvedValue(posicion(-34.6037, -58.3816));
    await act(async () => { await salida.actual.pedir(); });
    expect(salida.actual.punto).toEqual({ lat: -34.6, lng: -58.38 });
    await act(async () => { salida.actual.quitar(); });
    expect(salida.actual.punto).toBeNull();
    expect(salida.actual.estado).toBe('sin-pedir');
  });

  it('un pedido nuevo gana: la respuesta del anterior no pisa a la última', async () => {
    permiso.mockResolvedValue({ status: 'granted' });
    const primera = pendiente<any>();
    ultimaConocida.mockReturnValueOnce(primera.promesa).mockResolvedValueOnce(posicion(-31.4201, -64.1888));
    const { salida } = montar();
    let pedidoUno;
    await act(async () => { pedidoUno = salida.actual.pedir(); });
    await act(async () => { await salida.actual.pedir(); });
    expect(salida.actual.punto).toEqual({ lat: -31.42, lng: -64.19 });
    await act(async () => { primera.resolver(posicion(-34.6037, -58.3816)); await pedidoUno; });
    expect(salida.actual.punto).toEqual({ lat: -31.42, lng: -64.19 });
  });

  it('si la pantalla se cierra mientras el teléfono contesta, no queda nada por actualizar', async () => {
    permiso.mockResolvedValue({ status: 'granted' });
    const tarde = pendiente<any>();
    ultimaConocida.mockReturnValue(tarde.promesa);
    const errores = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { salida, arbol } = montar();
    let pedido;
    await act(async () => { pedido = salida.actual.pedir(); });
    await act(async () => { arbol.unmount(); });
    await act(async () => { tarde.resolver(posicion(-34.6037, -58.3816)); await pedido; });
    expect(errores).not.toHaveBeenCalled();
    errores.mockRestore();
  });
});
