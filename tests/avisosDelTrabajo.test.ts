import { describe, it, expect } from '@jest/globals';
import { avisos, textoDelAviso } from '../shared/chat/avisosDelTrabajo.js';
import { esTarjetaDePostulacion } from '../shared/chat/tarjetas.js';

const nombres = { de: 'Ana', para: 'Bruno' };

describe('avisos de cada acción del trabajo en el chat', () => {
  it('arma el texto en tres partes con los nombres y el título', () => {
    const { mensaje, resumen } = textoDelAviso(avisos.invitacion(), 'Pintar living', nombres);
    const partes = mensaje.split('||');
    expect(partes).toHaveLength(3);
    expect(partes[1]).toBe('Pintar living');
    expect(mensaje).not.toMatch(/\{de\}|\{para\}/);
    expect(resumen).toBe(partes[0]);
  });

  it('todos los avisos dejan un detalle y ningún marcador sin reemplazar', () => {
    const todos = [
      avisos.invitacion(), avisos.elegido(1000, 'c1'), avisos.noElegido(), avisos.postulacionRetirada(),
      avisos.etiqueta('Mi obra', 'p1'), avisos.contratoAceptado(true, 'c1'), avisos.contratoAceptado(false, 'c1'),
      avisos.inicioConfirmado('c1'), avisos.finConfirmado(true, 'c1'), avisos.finConfirmado(false, 'c1'),
      avisos.finRechazado('Falta pintar', 'c1'), avisos.reclamo(48, 'c1'), avisos.pedidoDeCancelacion('Viaje', 'c1'),
      avisos.noPuedeHacerlo('Enfermo', 'c1'), avisos.canceladoPorqueNoPuede('c1'),
      avisos.pedidoDeMasTiempo(3, 'Lluvia', 'c1'), avisos.masTiempoAprobado('c1'), avisos.masTiempoRechazado('c1'),
      avisos.resena(5, 'c1'),
      avisos.acuerdoPropuesto('Devolver una parte al cliente ($5.000)', 'Faltó una mano', 'd1'),
      avisos.acuerdoRechazado('Rehacer el trabajo', null, 'd1'), avisos.acuerdoAceptado('Rehacer el trabajo', true, 'd1'),
      avisos.acuerdoAceptado('Devolver todo el precio al cliente', false, 'd1'), avisos.reclamoRetirado('d1'),
      avisos.pidioUnAdministrador('d1'), avisos.intervieneUnAdministrador('plazo_vencido', 72, 'd1'),
      avisos.intervieneUnAdministrador('intervencion_admin', 72, 'd1'), avisos.reclamoPorVencer(24, 'd1'),
      avisos.reclamoResuelto('Se devuelve la mitad.', 'd1'), avisos.reclamoResuelto(null, 'd1'),
    ];
    for (const aviso of todos) {
      const partes = textoDelAviso(aviso, 'Trabajo', nombres).mensaje.split('||');
      expect(partes).toHaveLength(3);
      expect(partes.every((p) => p.trim().length > 0)).toBe(true);
      expect(partes.join(' ')).not.toMatch(/\{de\}|\{para\}|undefined/);
    }
  });

  it('el reclamo dice cuántas horas tienen las partes', () => {
    expect(textoDelAviso(avisos.reclamo(48, 'c1'), 'T', nombres).mensaje).toContain('48 horas');
  });

  it('un aviso nunca se muestra como tarjeta de postulación, aunque traiga proposalId', () => {
    expect(esTarjetaDePostulacion('x', { action: 'aviso_elegido', proposalId: 'p1' } as any)).toBe(false);
    expect(esTarjetaDePostulacion('x', { proposalId: 'p1' } as any)).toBe(true);
  });

  it('los pasos del reclamo enlazan a la disputa y dicen qué se propuso', () => {
    const aviso = avisos.acuerdoPropuesto('Devolver una parte al cliente ($5.000)', 'Faltó una mano', 'd1');
    expect(aviso.datos).toEqual({ disputeId: 'd1' });
    const { mensaje } = textoDelAviso(aviso, 'T', nombres);
    expect(mensaje).toContain('$5.000');
    expect(mensaje).toContain('Faltó una mano');
    expect(mensaje).toContain('Si Bruno la acepta');
    expect(textoDelAviso(avisos.reclamoResuelto('Se devuelve la mitad.', 'd1'), 'T', nombres).mensaje).toContain('Se devuelve la mitad.');
  });
});
