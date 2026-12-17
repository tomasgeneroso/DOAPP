import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import { aceptaCotizacion } from '../shared/jobs/precioDelLugar.js';

/**
 * Decisión del dueño (2026-12-17): «Enviar cotización» no se muestra si el trabajo no acepta contraofertas, en ningún lugar donde la
 * cotización va atada a un trabajo; y «Reportar» en la lista de contratos de la web lleva al reclamo, no al contrato.
 */
const leer = (ruta: string) => readFileSync(join(process.cwd(), ruta), 'utf8');

describe('cotizar solo si el trabajo acepta contraofertas', () => {
  it('la regla: con «no» no se cotiza; con «sí», sin dato o sin trabajo, sí', () => {
    expect(aceptaCotizacion({ allowCounterOffers: false })).toBe(false);
    expect(aceptaCotizacion({ allowCounterOffers: true })).toBe(true);
    expect(aceptaCotizacion({})).toBe(true);
    expect(aceptaCotizacion(null)).toBe(true);
  });

  it.each([
    ['client/pages/JobDetail.tsx', '{aceptaCotizacion(job as any) && ('],
    ['client/pages/JobApplicationSummary.tsx', '{aceptaCotizacion(job as any) && ('],
    ['client/pages/MessagesScreen.tsx', '{aceptaCotizacion((activeConversation as any)?.job) && ('],
    ['client/pages/QuoteForm.tsx', 'setSinCotizacion(!aceptaCotizacion(d.job))'],
    ['client/pages/QuoteForm.tsx', '.filter((j: any) => aceptaCotizacion(j))'],
    ['mobile/app/chat/[id].tsx', '&& aceptaCotizacion((conversation as any)?.job) ?'],
    ['mobile/app/quotes/new.tsx', 'if (job && !aceptaCotizacion(job)) setSinCotizacion(true);'],
  ])('%s mira la regla', (archivo, trozo) => {
    expect(leer(archivo)).toContain(trozo);
  });

  it('el chat manda si el trabajo acepta (sin eso, el botón del chat no tiene con qué decidir)', () => {
    expect(leer('server/routes/chat.ts').match(/attributes: \['title', 'allowCounterOffers'\]/g)?.length).toBe(2);
  });
});

describe('«Reportar» en la lista de contratos', () => {
  it('frena el clic antes de ir al reclamo: está dentro del enlace de la tarjeta', () => {
    const s = leer('client/pages/ContractsScreen.tsx');
    const i = s.indexOf('navigate(`/disputes/new?contractId=${contract.id}`)');
    expect(i).toBeGreaterThan(0);
    const antes = s.slice(i - 400, i);
    expect(antes).toContain('e.preventDefault();');
    expect(antes).toContain('e.stopPropagation();');
  });
});
