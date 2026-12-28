import { describe, it, expect } from '@jest/globals';
import { avisoDeCobroAlTerminar, avisoDeCobroLiquidado, avisoDeCobroCongelado, avisoDeDevolucionAlSaldo } from '../shared/pagos/avisosDelCobro';

/** Spec 009, T24a: cada aviso de plata dice la fecha en hora de Argentina, y nunca «pronto» ni «se transfiere». */
describe('009 T24a · textos de los avisos de plata', () => {
  const ahora = new Date('2026-12-28T15:00:00.000Z');

  it('al terminar, con fecha futura: «se liquida el …» con el día de Argentina (no el de UTC)', () => {
    // 4/1/2027 01:30 UTC es todavía el 3/1 en Argentina.
    const t = avisoDeCobroAlTerminar({ titulo: '  Pintar   la reja ', monto: 4940.5, disponibleDesde: '2027-01-04T01:30:00.000Z', ahora });
    expect(t.titulo).toBe('Cobraste $4.940,5: se liquida el 3/1/2027');
    expect(t.mensaje).toBe(
      'El trabajo «Pintar la reja» terminó y $4.940,5 entraron a tu saldo. Se liquidan el 3/1/2027: desde ese día los podés usar en la app o retirar. Si el cliente abre un reclamo antes, la fecha se frena hasta que se resuelva.',
    );
    expect([t.enlace, t.textoDelEnlace]).toEqual(['/withdrawals', 'Ver mi saldo']);
  });

  it('al terminar, sin fecha o con la fecha ya pasada: ya se puede retirar', () => {
    for (const disponibleDesde of [null, undefined, '2026-12-01T00:00:00.000Z']) {
      const t = avisoDeCobroAlTerminar({ titulo: 'Arreglo', monto: 5000, disponibleDesde, ahora });
      expect(t.titulo).toBe('Cobraste $5.000: ya lo podés retirar');
      expect(t.mensaje).toBe('El trabajo «Arreglo» terminó y $5.000 entraron a tu saldo. Ya los podés usar en la app o retirar.');
    }
  });

  it('liquidado: «Ya podés retirar $X», del cobro o de la devolución', () => {
    expect(avisoDeCobroLiquidado({ titulo: 'Arreglo', monto: 5000 })).toEqual({
      titulo: 'Ya podés retirar $5.000',
      mensaje: 'Se liquidaron $5.000 por el trabajo «Arreglo»: ya los podés usar en la app o retirar.',
      enlace: '/withdrawals',
      textoDelEnlace: 'Retirar',
    });
    expect(avisoDeCobroLiquidado({ titulo: 'Mudanza', monto: 1200, concepto: 'devolucion' }).mensaje).toBe(
      'Se liquidaron $1.200 por la devolución de «Mudanza»: ya los podés usar en la app o retirar.',
    );
    expect(avisoDeCobroLiquidado({ titulo: null, monto: 10 }).mensaje).toContain('«tu trabajo»');
  });

  it('ningún texto promete una transferencia ni un «pronto»', () => {
    const textos = [
      avisoDeCobroAlTerminar({ titulo: 'x', monto: 1, disponibleDesde: '2027-01-04T12:00:00.000Z', ahora }),
      avisoDeCobroAlTerminar({ titulo: 'x', monto: 1, ahora }),
      avisoDeCobroLiquidado({ titulo: 'x', monto: 1 }),
    ];
    for (const t of textos) expect(`${t.titulo} ${t.mensaje}`).not.toMatch(/transfer|pronto|cuenta bancaria/i);
  });

  it('T24c · congelado por un reclamo: con el cobro en el saldo dice qué fecha se frena; sin él, que queda congelado', () => {
    const con = avisoDeCobroCongelado({ titulo: 'Pintar', monto: 4000, seIbaALiquidarEl: '2027-01-04T01:30:00.000Z', contratoId: 'c1' });
    expect(con.titulo).toBe('Tu cobro de $4.000 quedó congelado por un reclamo');
    expect(con.mensaje).toContain('tus $4.000 ya no se liquidan el 3/1/2027. Quedan congelados hasta que se resuelva');
    expect(con.enlace).toBe('/contracts/c1');
    const sin = avisoDeCobroCongelado({ titulo: null, monto: null, contratoId: 'c1' });
    expect(sin.titulo).toBe('Lo que cobrás quedó congelado por un reclamo');
    expect(sin.mensaje).toBe('Se abrió un reclamo por «tu trabajo»: lo que cobrás por este trabajo queda congelado hasta que se resuelva, y no se puede retirar mientras tanto.');
  });

  it('T24c · devolución al saldo: pendiente con la fecha, o ya disponible, con el motivo', () => {
    const pendiente = avisoDeDevolucionAlSaldo({ monto: 10000, disponibleDesde: '2027-01-04T01:30:00.000Z', motivo: ' no  se hizo ', ahora });
    expect(pendiente.titulo).toBe('Te devolvimos $10.000 a tu saldo');
    expect(pendiente.mensaje).toBe('Se acreditaron $10.000 a tu saldo, pendientes de liquidar: los podés usar en la app o retirar desde el 3/1/2027. Motivo: no se hizo');
    expect(avisoDeDevolucionAlSaldo({ monto: 10000, disponibleDesde: null, ahora }).mensaje).toBe('Se acreditaron $10.000 a tu saldo: ya los podés usar en la app o retirar.');
    for (const t of [pendiente, avisoDeCobroCongelado({ monto: 1, contratoId: 'x' })]) expect(`${t.titulo} ${t.mensaje}`).not.toMatch(/transfer|pronto|cuenta bancaria/i);
  });
});
