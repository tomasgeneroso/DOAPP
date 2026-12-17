// @ts-nocheck -- react-test-renderer no trae tipos en este proyecto; la prueba solo mira que el componente se dibuje y responda
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { readFileSync } from 'fs';
import { join } from 'path';
import FiltrosDePostulaciones from '../components/FiltrosDePostulaciones';
import { ThemeProvider } from '../context/ThemeContext';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined), removeItem: jest.fn(async () => undefined) }));

/** Spec 008, T15: los filtros de postulantes en el celular (la regla es la compartida con la web). */
describe('FiltrosDePostulaciones (celular)', () => {
  it('ofrece tipo, puntaje, profesión y precio; avisa al tocar y dice cuántos muestra', async () => {
    const cambios: any[] = [];
    let arbol!: renderer.ReactTestRenderer;
    await act(async () => {
      arbol = renderer.create(
        <ThemeProvider>
          <FiltrosDePostulaciones filtros={{ tipo: 'ofertas' }} alCambiar={(f) => cambios.push(f)} profesiones={['electricista', 'plomero']} mostrando={2} total={4} />
        </ThemeProvider>,
      );
    });
    for (let i = 0; i < 500 && arbol.root.findAll((n) => n.props.testID === 'filtros-de-postulaciones').length === 0; i++) {
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    }
    const textos = JSON.stringify(arbol.toJSON());
    for (const t of ['Ofertas', 'Puntaje mínimo', 'electricista', 'plomero', 'Mostrando ', 'Limpiar filtros']) expect(textos).toContain(t);
    expect(arbol.root.findAll((n) => n.props.testID === 'filtro-precio-desde').length).toBeGreaterThan(0);
    const postulados = arbol.root.findAll((n) => n.props.testID === 'filtro-tipo-postulados' && n.props.onPress)[0];
    act(() => postulados.props.onPress());
    expect(cambios.at(-1)).toEqual({ tipo: 'postulados' });
  }, 20000);

  it('la lista de postulantes de la ficha usa los filtros y muestra el nombre de quien se postuló', () => {
    const f = readFileSync(join(__dirname, '..', 'app', 'job', '[id].tsx'), 'utf8');
    expect(f).toContain('<FiltrosDePostulaciones');
    expect(f).toContain('filtrarPostulaciones(proposals as any[], job, filtrosPost)');
    expect(f).toContain('(proposal as any).freelancer ?? proposal.doer');
  });
});
