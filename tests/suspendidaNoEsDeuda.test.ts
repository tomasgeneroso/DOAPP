import { describe, it, expect } from '@jest/globals';
import { estadoFinal } from '../shared/admin/resumenDePublicacion';
import { situacionParaLaPersona } from '../shared/jobs/situacionParaLaPersona';
import { puedeModerarPublicaciones } from '../shared/admin/rolesDeModeracion';

/** H-09 (informe del 12/12): una publicación cancelada sola por falta de fecha de fin no es una deuda. H-07: quién modera. */
describe('suspendida por falta de fecha de fin (H-09)', () => {
  const trabajo = (over: Record<string, unknown>) => ({ id: 'j', status: 'suspended', pricingMode: 'quote', price: 0, publicationPaid: false, ...over }) as any;

  it('a cotizar o pagada: «Suspendida», nunca «Esperando pago»', () => {
    expect(estadoFinal(trabajo({}), [], []).clave).toBe('suspendida');
    expect(estadoFinal(trabajo({ pricingMode: 'fixed', price: 15000, publicationPaid: true }), [], []).clave).toBe('suspendida');
  });

  it('quien publicó lee qué hacer, sin «Falta pagar la publicación»', () => {
    const s = situacionParaLaPersona({ estadoFinal: { clave: 'suspendida', rotulo: 'Suspendida' }, pago: { clave: 'a_cotizar' } } as any, 'cliente');
    expect(s.etiqueta).toBe('Pausada: falta la fecha de fin');
    expect(`${s.etiqueta} ${s.explicacion}`).not.toMatch(/pagar/i);
  });
});

describe('quién modera publicaciones (H-07)', () => {
  it('admin, super_admin y owner sí; soporte, marketing, dpo y un usuario común no', () => {
    for (const r of ['admin', 'super_admin', 'owner']) expect(puedeModerarPublicaciones(r)).toBe(true);
    for (const r of ['support', 'marketing', 'dpo', null, undefined, '']) expect(puedeModerarPublicaciones(r as any)).toBe(false);
  });
});

describe('Mis trabajos: la pausada por falta de fecha de fin cuenta en Pausados (H-10, decisión del dueño 2026-12-13)', () => {
  it('suspended cae en «paused» y la suma de los grupos sigue dando el total', async () => {
    const { grupoDeMiTrabajo, contarMisTrabajos } = await import('../shared/jobs/gruposDeMisTrabajos');
    expect(grupoDeMiTrabajo({ status: 'suspended', publicationPaid: false })).toBe('paused');
    expect(grupoDeMiTrabajo({ status: 'suspended', publicationPaid: true })).toBe('paused');
    const c = contarMisTrabajos([{ status: 'suspended' }, { status: 'paused' }, { status: 'cancelled' }, { status: 'open', publicationPaid: true }]);
    expect(c.paused).toBe(2);
    expect(c.cancelled).toBe(1);
    const { total, ...grupos } = c;
    expect(Object.values(grupos).reduce((a, b) => a + b, 0)).toBe(total);
  });
});
