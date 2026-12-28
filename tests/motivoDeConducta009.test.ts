import { describe, it, expect } from '@jest/globals';
import { motivoDeConductaDe, sinEtiquetasDeConducta, conMotivoDeConducta, ETIQUETAS_QUE_FRENAN } from '../shared/tickets/motivoDeConducta';

/** Spec 009, T25d (R14): el motivo que confirma el equipo y que hace que un reporte frene el saldo. */
describe('motivo de conducta de un reporte', () => {
  it('frenan solo estafa, mal trabajo y problema con el contrato', () => {
    expect(ETIQUETAS_QUE_FRENAN).toEqual(['conducta:estafa', 'conducta:mal_trabajo', 'conducta:problema_de_contrato']);
    expect(motivoDeConductaDe(['sugerencia', 'conducta:mal_trabajo'])).toBe('mal_trabajo');
    expect(motivoDeConductaDe(['conducta:me_cae_mal'])).toBeNull();
    expect(motivoDeConductaDe(null)).toBeNull();
  });

  it('lo que manda quien crea el ticket pierde toda etiqueta de conducta, en cualquier forma', () => {
    expect(sinEtiquetasDeConducta(['sugerencia', 'conducta:estafa', 'Conducta:mal_trabajo'])).toEqual(['sugerencia']);
    expect(sinEtiquetasDeConducta('["sugerencia","conducta:estafa"]')).toEqual(['sugerencia']);
    expect(sinEtiquetasDeConducta('conducta:estafa')).toEqual([]);
    expect(sinEtiquetasDeConducta('sugerencia')).toEqual(['sugerencia']);
    expect(sinEtiquetasDeConducta(undefined)).toEqual([]);
  });

  it('cambiar el motivo deja uno solo, y null lo saca', () => {
    expect(conMotivoDeConducta(['otra', 'conducta:estafa'], 'mal_trabajo')).toEqual(['otra', 'conducta:mal_trabajo']);
    expect(conMotivoDeConducta(['otra', 'conducta:estafa'], null)).toEqual(['otra']);
  });
});
