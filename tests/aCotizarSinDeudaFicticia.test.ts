import { describe, it, expect } from '@jest/globals';
import { resumenDePublicacion, estadoDelPagoDePublicacion, ESTADOS_FINALES } from '../shared/admin/resumenDePublicacion.js';
import { situacionParaLaPersona, CLAVES_CON_TEXTO_PARA_LA_PERSONA } from '../shared/jobs/situacionParaLaPersona.js';
import { estadoDePublicacion } from '../shared/jobs/estadoDePublicacion.js';
import { armarDetalleDelPagoDeLaPublicacion } from '../shared/pagos/detalleDelPagoDeLaPublicacion.js';
import { precioParaMostrar, esACotizar, repartoDeUnEquipoACotizar } from '../shared/jobs/modalidadDePrecio.js';
import { textoDelFormularioSiEmpiezaConMenos, textoDeLaPublicacionSiEmpiezaConMenos, textoParaQuienSePostula } from '../shared/jobs/plazasSinCubrir.js';

/**
 * Informe QA 006 (2026-12-12), QA-006-01 y QA-006-04: una publicación «a cotizar» (E7345, L2755) decía a la vez «Abierto», «Falta pagar la publicación»,
 * «Esperando pago · $0,00» y, en revisión, «Ya está pagado». A cotizar no se paga al publicar: no hay deuda, ni pago de $0, ni pago acreditado.
 */
const NO_DICE = /falta pagar|esperando pago|ya está pagado|\$0\b|\$0,00/i;

describe('publicación a cotizar: sin deuda ni pago ficticio (QA-006-01)', () => {
  const aCotizar = (status: string) => ({ status, publicationPaid: false, publicationPaymentId: null, pricingMode: 'quote' });

  it.each(['open', 'paused', 'pending_approval'])('«%s» sin pagos no queda «esperando pago»', (status) => {
    const r = resumenDePublicacion(aCotizar(status), [], []);
    expect(r.pago.clave).toBe('a_cotizar');
    expect(r.estadoFinal.clave).not.toBe('esperando_pago');
    for (const rol of ['cliente', 'trabajador'] as const) {
      const s = situacionParaLaPersona(r, rol);
      expect(`${s.etiqueta} ${s.explicacion}`).not.toMatch(NO_DICE);
    }
  });

  it('abierta a cotizar dice «abierta», sin pago pendiente', () => {
    expect(resumenDePublicacion(aCotizar('open'), [], []).estadoFinal.clave).toBe('abierta');
  });

  it('a cotizar sin publicar (falta el registro) no dice que falta pagar', () => {
    const r = resumenDePublicacion(aCotizar('draft'), [], []);
    expect(r.estadoFinal.clave).toBe('sin_publicar');
    expect(situacionParaLaPersona(r, 'cliente').explicacion).toMatch(/no tenés que pagar/);
    expect(ESTADOS_FINALES.map((e) => e.clave)).toContain('sin_publicar');
    expect(CLAVES_CON_TEXTO_PARA_LA_PERSONA).toContain('sin_publicar');
  });

  it('con precio fijo y sin pagar sigue diciendo «sin pagar» (no se rompe la regla de siempre)', () => {
    expect(estadoDelPagoDePublicacion({ status: 'draft', publicationPaid: false, pricingMode: 'fixed' }, []).clave).toBe('sin_pagar');
    expect(resumenDePublicacion({ status: 'draft', publicationPaid: false, pricingMode: 'fixed' }, [], []).estadoFinal.clave).toBe('esperando_pago');
  });

  it('una cotización aceptada (pasa a fijo y pagado) se ve verificada', () => {
    expect(estadoDelPagoDePublicacion({ status: 'open', publicationPaid: true, pricingMode: 'fixed' }, []).clave).toBe('verificado');
  });

  it('un pago real de la publicación manda aunque siga a cotizar (no se esconde un pago)', () => {
    const pagos = [{ id: 'p1', status: 'pending_verification', paymentType: 'job_publication' }];
    expect(estadoDelPagoDePublicacion({ status: 'open', publicationPaid: false, publicationPaymentId: 'p1', pricingMode: 'quote' }, pagos).clave).toBe('en_revision');
  });

  it('«Mis trabajos»: en revisión no dice «Ya está pagado» y abierta no pide pagar', () => {
    for (const status of ['draft', 'pending_approval', 'open']) {
      const e = estadoDePublicacion({ id: 'j', status, pricingMode: 'quote' });
      expect(`${e.etiqueta} ${e.explicacion}`).not.toMatch(NO_DICE);
      expect(e.accion?.ruta ?? '').not.toMatch(/payment/);
    }
    // Precio fijo en revisión: sí está pagado.
    expect(estadoDePublicacion({ id: 'j', status: 'pending_approval', pricingMode: 'fixed' }).explicacion).toMatch(/Ya está pagado/);
  });

  it('«Detalles del pago» no muestra un monto de $0 ni «Pago por aprobar»', () => {
    const d = armarDetalleDelPagoDeLaPublicacion({
      verNombres: false,
      comprobantes: [],
      pagador: null,
      trabajo: { status: 'open', price: 0, publicationPaid: false, pricingMode: 'quote' },
      pago: null,
    } as any);
    expect(d.aCotizarSinPago).toBe(true);
    expect(d.estadoDelPago).not.toMatch(NO_DICE);
    expect(d.historia.some((h) => h.clave === 'pendiente_pago')).toBe(false);
  });
});

describe('precio a cotizar en tarjetas, ficha y equipos (QA-006-04)', () => {
  it('nunca «$0» para un trabajo a cotizar; el precio fijo se muestra como siempre', () => {
    expect(esACotizar({ pricingMode: 'quote' })).toBe(true);
    expect(precioParaMostrar({ pricingMode: 'quote', price: 0 })).toBe('A cotizar · Precio a definir');
    expect(precioParaMostrar({ pricingMode: 'fixed', price: 15000 })).toBe(`$${(15000).toLocaleString('es-AR')}`);
  });

  it('equipo flexible a cotizar: ni «ya lo pagaste al publicar» ni reparto de un presupuesto que no existe', () => {
    for (const t of [textoDelFormularioSiEmpiezaConMenos(2, true), textoDeLaPublicacionSiEmpiezaConMenos(2, true), textoParaQuienSePostula(2, true), repartoDeUnEquipoACotizar(2)]) {
      expect(t).not.toMatch(/ya lo pagaste|100 %|\$0/);
    }
    // A precio fijo el texto aprobado (100 % a quien empieza) sigue igual.
    expect(textoDelFormularioSiEmpiezaConMenos(2)).toMatch(/100 %/);
  });
});
