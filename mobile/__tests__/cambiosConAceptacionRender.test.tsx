// @ts-nocheck -- react-test-renderer no trae tipos en este proyecto; la prueba solo mira lo que se ve y a qué responde cada botón
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { PedidoPendiente, HistorialDeCambios } from '../components/CambiosConAceptacion';
import { ThemeProvider } from '../context/ThemeContext';
import { ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR } from '../../shared/jobs/revisarAntesDeAceptar';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined), removeItem: jest.fn(async () => undefined) }));

const pedido = {
  id: 'c1',
  estado: 'pending',
  quien: { id: 'dueno', nombre: 'Marta' },
  el: '2026-12-03T15:00:00.000Z',
  deben: [{ id: 'ana', nombre: 'Ana' }, { id: 'luis', nombre: 'Luis' }],
  respuestas: [{ id: 'luis', nombre: 'Luis', acepta: true, el: '2026-12-03T16:00:00.000Z' }],
  motivo: null,
};

async function dibujar(yoId: string | null, extra: Record<string, unknown> = {}) {
  const respondidos: Array<[boolean, string | undefined]> = [];
  let retirados = 0;
  let arbol!: renderer.ReactTestRenderer;
  await act(async () => {
    arbol = renderer.create(
      <ThemeProvider>
        <PedidoPendiente
          pedido={{ ...pedido, ...extra }}
          frase="Marta (quien contrató) pidió cambiar el trabajo: descripción"
          lineas={['Descripción: «A» → «B»']}
          leyenda="hasta que todas las personas elegidas lo acepten, el trabajo queda como está."
          yoId={yoId}
          ocupado={false}
          onResponder={(acepta, motivo) => respondidos.push([acepta, motivo])}
          onRetirar={() => {
            retirados += 1;
          }}
        />
      </ThemeProvider>,
    );
  });
  // El proveedor del tema carga su preferencia de forma asíncrona.
  for (let i = 0; i < 500 && !JSON.stringify(arbol.toJSON() ?? '').includes('Marta'); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  }
  return { arbol, respondidos, retirados: () => retirados };
}

const botones = (arbol) => arbol.root.findAll((n) => n.props.accessibilityRole === 'button' && typeof n.props.onPress === 'function');
const conEtiqueta = (arbol, etiqueta: string) => botones(arbol).find((b) => b.props.accessibilityLabel === etiqueta);

describe('PedidoPendiente (celular)', () => {
  it('a quien le toca responder le muestra la advertencia y los dos botones, y avisa lo que toca', async () => {
    const { arbol, respondidos } = await dibujar('ana');
    const texto = JSON.stringify(arbol.toJSON());
    expect(texto).toContain(ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR);
    expect(texto).toContain('Descripción: «A» → «B»');
    expect(texto).toContain('Aceptó Luis');
    expect(texto).toContain('Falta Ana');

    act(() => conEtiqueta(arbol, 'Aceptar el cambio')!.props.onPress());
    expect(respondidos).toEqual([[true, undefined]]);
    // Quien le toca no ve «Retirar»: eso es de quien pidió.
    expect(conEtiqueta(arbol, 'Retirar el pedido')).toBeUndefined();
  }, 20000);

  it('rechazar pide un motivo opcional y recién al confirmar avisa', async () => {
    const { arbol, respondidos } = await dibujar('ana');
    act(() => conEtiqueta(arbol, 'Rechazar el cambio')!.props.onPress());
    const campo = arbol.root.findAll((n) => n.props.accessibilityLabel === 'Motivo del rechazo (opcional)' && typeof n.props.onChangeText === 'function')[0];
    act(() => campo.props.onChangeText('  No me sirve  '));
    expect(respondidos).toEqual([]);
    act(() => conEtiqueta(arbol, 'Confirmar el rechazo')!.props.onPress());
    expect(respondidos).toEqual([[false, 'No me sirve']]);
  }, 20000);

  it('quien pidió ve «Retirar el pedido» y no los botones de responder ni la advertencia', async () => {
    const { arbol, retirados } = await dibujar('dueno');
    const texto = JSON.stringify(arbol.toJSON());
    expect(texto).not.toContain(ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR);
    expect(conEtiqueta(arbol, 'Aceptar el cambio')).toBeUndefined();
    act(() => conEtiqueta(arbol, 'Retirar el pedido')!.props.onPress());
    expect(retirados()).toBe(1);
  }, 20000);

  it('quien ya respondió o no es parte no ve botones', async () => {
    for (const quien of ['luis', 'otra-persona', null]) {
      const { arbol } = await dibujar(quien);
      expect(botones(arbol)).toHaveLength(0);
      expect(JSON.stringify(arbol.toJSON())).not.toContain(ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR);
    }
  }, 30000);
});

describe('HistorialDeCambios (celular)', () => {
  it('sin pedidos no se dibuja; con pedidos queda plegado y se abre al tocar', async () => {
    let vacio!: renderer.ReactTestRenderer;
    await act(async () => {
      vacio = renderer.create(
        <ThemeProvider>
          <HistorialDeCambios titulo="Historial" entradas={[]} />
        </ThemeProvider>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(JSON.stringify(vacio.toJSON() ?? '')).not.toContain('Historial');

    let arbol!: renderer.ReactTestRenderer;
    await act(async () => {
      arbol = renderer.create(
        <ThemeProvider>
          <HistorialDeCambios titulo="Historial" entradas={[{ ...pedido, estado: 'expired', frase: 'Marta pidió cambiar el trabajo', lineas: ['Descripción: «A» → «B»'] }]} />
        </ThemeProvider>,
      );
    });
    for (let i = 0; i < 500 && !JSON.stringify(arbol.toJSON() ?? '').includes('Historial'); i++) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
    }
    expect(JSON.stringify(arbol.toJSON())).not.toContain('Venció al terminar el contrato');
    act(() => conEtiqueta(arbol, 'Historial')!.props.onPress());
    const abierto = JSON.stringify(arbol.toJSON());
    expect(abierto).toContain('Marta pidió cambiar el trabajo');
    expect(abierto).toContain('Venció al terminar el contrato');
  }, 20000);
});
