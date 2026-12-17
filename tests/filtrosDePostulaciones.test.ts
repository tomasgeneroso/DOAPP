import { describe, it, expect } from '@jest/globals';

/** Spec 008, T15 (criterio 18): quien publicó filtra postulados y ofertas en la pantalla, sin cambiar el servidor. */
const TRABAJO = { price: 10_000, maxWorkers: 1 };
const ana = { id: 'a', proposedPrice: 10_000, freelancer: { name: 'Ana', rating: 4.8, profession: 'electricista' } };
const beto = { id: 'b', proposedPrice: 8_000, freelancer: { name: 'Beto', rating: 3.9, profession: 'plomero' } };
const caro = { id: 'c', proposedPrice: 10_000, quote: { total: 12_500 }, freelancer: { name: 'Caro', rating: 4.2, profession: 'electricista' } };
const dani = { id: 'd', proposedPrice: 10_000, freelancer: { name: 'Dani', rating: null, profession: null } };
const TODAS = [ana, beto, caro, dani];

describe('filtrarPostulaciones', () => {
  it('sin filtros, todas', async () => {
    const { filtrarPostulaciones } = await import('../shared/jobs/filtrosDePostulaciones.js');
    expect(filtrarPostulaciones(TODAS, TRABAJO, {}).map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('postulados (al precio publicado) y ofertas (otro monto o cotización)', async () => {
    const { filtrarPostulaciones, montoQuePide, esOferta } = await import('../shared/jobs/filtrosDePostulaciones.js');
    expect(filtrarPostulaciones(TODAS, TRABAJO, { tipo: 'postulados' }).map((p) => p.id)).toEqual(['a', 'd']);
    expect(filtrarPostulaciones(TODAS, TRABAJO, { tipo: 'ofertas' }).map((p) => p.id)).toEqual(['b', 'c']);
    expect([esOferta(caro, TRABAJO), montoQuePide(caro, TRABAJO), montoQuePide(beto, TRABAJO)]).toEqual([true, 12_500, 8_000]);
  });

  it('puntaje mínimo: quien no tiene puntaje no pasa', async () => {
    const { filtrarPostulaciones } = await import('../shared/jobs/filtrosDePostulaciones.js');
    expect(filtrarPostulaciones(TODAS, TRABAJO, { puntajeMinimo: 4 }).map((p) => p.id)).toEqual(['a', 'c']);
  });

  it('profesión', async () => {
    const { filtrarPostulaciones, profesionesDe } = await import('../shared/jobs/filtrosDePostulaciones.js');
    expect(filtrarPostulaciones(TODAS, TRABAJO, { profesion: 'electricista' }).map((p) => p.id)).toEqual(['a', 'c']);
    expect(profesionesDe(TODAS)).toEqual(['electricista', 'plomero']);
  });

  it('rango de precio sobre lo que pide cada uno (la cotización, si cotizó)', async () => {
    const { filtrarPostulaciones } = await import('../shared/jobs/filtrosDePostulaciones.js');
    expect(filtrarPostulaciones(TODAS, TRABAJO, { tipo: 'ofertas', precioMinimo: 9_000 }).map((p) => p.id)).toEqual(['c']);
    expect(filtrarPostulaciones(TODAS, TRABAJO, { tipo: 'ofertas', precioMaximo: 9_000 }).map((p) => p.id)).toEqual(['b']);
  });

  it('en un equipo, pedir la parte no es oferta', async () => {
    const { filtrarPostulaciones } = await import('../shared/jobs/filtrosDePostulaciones.js');
    const parte = { id: 'p', proposedPrice: 5_000, freelancer: { rating: 5 } };
    expect(filtrarPostulaciones([parte], { price: 10_000, maxWorkers: 2 }, { tipo: 'postulados' }).map((p) => p.id)).toEqual(['p']);
  });
});
