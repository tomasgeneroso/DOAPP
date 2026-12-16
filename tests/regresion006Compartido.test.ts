import { describe, it, expect } from '@jest/globals';
import { rotuloDeEstadoDePublicacion, sePuedeReanudarDesdeModeracion } from '../shared/jobs/rotuloDeEstadoDePublicacion.js';
import { precioParaMostrar } from '../shared/jobs/modalidadDePrecio.js';
import { codigoDelTrabajo, normalizarIdDeBusqueda } from '../shared/chat/avisosDelContrato.js';
import { CATEGORIAS, PRIORIDADES, ESTADOS, rotuloTicket } from '../shared/tickets/rotulos.js';
import { esCategoriaDeTicket, CATEGORIAS_DE_TICKET } from '../shared/tickets/reportes.js';
import { codigoPostalMasCompleto, codigosPostalesEquivalentes } from '../shared/geo/coherenciaDeDireccion.js';
describe('Regresión 006', () => {
  it('H11/H12: L2755 no muestra estado interno ni precio ficticio', () => {
    const job = { id: 'bc75f572-9222-43aa-9f22-8e4e3e5d5449', status: 'suspended', price: 15000 };
    expect(rotuloDeEstadoDePublicacion(job)).toBe('Pausada: falta la fecha de fin');
    expect(rotuloDeEstadoDePublicacion(job,'en')).toBe('Paused: missing end date');
    // Spec 008: ya no hay «a cotizar»; el precio es siempre el precio base.
    expect(precioParaMostrar(job)).toBe('$15.000');
    expect(rotuloDeEstadoDePublicacion({status:'paused'})).toBe('Pausado');
    expect(rotuloDeEstadoDePublicacion({status:'paused', pausedByAdmin:true})).toBe('Pausada por el equipo');
  });
  it('H13: conserva regla de servidor y excluye pausas de cliente', () => {
    expect(sePuedeReanudarDesdeModeracion({status:'paused'})).toBe(false);
    expect(sePuedeReanudarDesdeModeracion({status:'suspended'})).toBe(false);
    expect(sePuedeReanudarDesdeModeracion({status:'paused',pausedByAdmin:true})).toBe(true);
    expect(sePuedeReanudarDesdeModeracion({status:'suspended',previousStatus:'open'})).toBe(true);
    expect(sePuedeReanudarDesdeModeracion({status:'open',pausedByAdmin:true})).toBe(false);
  });
  it('H16: código de chat de ocho hexadecimales', () => {
    const codigo = codigoDelTrabajo('bc75f572-9222-43aa-9f22-8e4e3e5d5449');
    expect(codigo).toBe('BC75F572');
    for (const ingreso of [codigo, codigo.toLowerCase(), '#'+codigo, '#'+codigo.toLowerCase()]) expect(normalizarIdDeBusqueda(ingreso)).toBe('bc75f572');
  });
  it('H18: categorías válidas y textos bilingües', () => {
    expect(Object.keys(CATEGORIAS)).toEqual([...CATEGORIAS_DE_TICKET]);
    expect(esCategoriaDeTicket('technical')).toBe(false);
    expect(rotuloTicket(CATEGORIAS,'payment')).toBe('Pago');
    expect(rotuloTicket(PRIORIDADES,'low','en')).toBe('Low');
    expect(rotuloTicket(ESTADOS,'in_progress')).toBe('En curso');
    expect(rotuloTicket(ESTADOS,'waiting_response')).toBe('Esperando respuesta');
  });
  it('H05: CPA completo prevalece sobre sus cuatro dígitos, no sobre CPA distinto', () => {
    for (const [a,b] of [['3400','W3400AID'], ['W3400AID','3400']]) {
      expect(codigosPostalesEquivalentes(a,b)).toBe(true);
      expect(codigoPostalMasCompleto(a,b)).toBe('W3400AID');
    }
    expect(codigosPostalesEquivalentes('W3400AID','W3400AAA')).toBe(false);
    expect(codigosPostalesEquivalentes('J5402DBP','3400')).toBe(false);
  });
});
