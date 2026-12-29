import { retiroEnElPanel, confirmacionDelRetiro, cuerpoDelRetiro, problemaDelFormulario, resumenDelRetiro, type DatosDelRetiro } from '../utils/retiroDelSaldo';

const vacio: DatosDelRetiro = { accountHolder: '', bankName: '', cbu: '', alias: '', red: '', direccion: '', guardarEnPerfil: true };

describe('spec 009 T28c · el retiro del saldo en la app', () => {
  it('a la cuenta del perfil no manda cuenta: el servidor usa la guardada', () => {
    expect(problemaDelFormulario('perfil', vacio)).toBeNull();
    expect(cuerpoDelRetiro(1000, 'perfil', vacio, false)).toEqual({ amount: 1000, aceptaCostoPasarela: false });
  });

  it('a una cuenta nueva pide titular, banco y un CBU de 22 dígitos o un alias, y la manda como bankingInfo', () => {
    expect(problemaDelFormulario('otra', vacio)).toMatch(/titular/);
    expect(problemaDelFormulario('otra', { ...vacio, accountHolder: 'Ana', bankName: 'Galicia', cbu: '123' })).toMatch(/22 dígitos/);
    expect(problemaDelFormulario('otra', { ...vacio, accountHolder: 'Ana', bankName: 'Galicia' })).toMatch(/CBU|alias/);
    const d = { ...vacio, accountHolder: 'Ana', bankName: 'Galicia', cbu: '0'.repeat(22) };
    expect(problemaDelFormulario('otra', d)).toBeNull();
    expect(cuerpoDelRetiro(1000, 'otra', d, true)).toMatchObject({
      amount: 1000,
      aceptaCostoPasarela: true,
      guardarEnPerfil: true,
      bankingInfo: { accountHolder: 'Ana', bankName: 'Galicia', cbu: '0'.repeat(22) },
    });
  });

  it('a Binance valida la dirección de la red y la manda como destinoBinance', () => {
    expect(problemaDelFormulario('binance', { ...vacio, red: 'TRX', direccion: '0xabc' })).toMatch(/Tron/);
    const d = { ...vacio, red: 'BSC', direccion: ` 0x${'a'.repeat(40)} ` };
    expect(problemaDelFormulario('binance', d)).toBeNull();
    expect(cuerpoDelRetiro(1000, 'binance', d, false)).toEqual({ amount: 1000, aceptaCostoPasarela: false, destinoBinance: { red: 'BSC', direccion: `0x${'a'.repeat(40)}` } });
  });

  it('el resumen descuenta la comisión del monto: banco 1,2 %, Mercado Pago gratis, Binance la de la red', () => {
    expect(resumenDelRetiro(10000, 'otra', 'Galicia', undefined)).toMatchObject({ monto: 10000, comision: 120, neto: 9880 });
    expect(resumenDelRetiro(10000, 'perfil', 'Mercado Pago', undefined)).toMatchObject({ comision: 0, neto: 10000 });
    const red = { red: 'TRX', nombre: 'Tron (TRC20)', comisionUsdt: 1, comisionArs: 1500, habilitada: true, cotizacion: 1500 };
    expect(resumenDelRetiro(15000, 'binance', undefined, red)).toMatchObject({ comision: 1500, neto: 13500, usdt: 9 });
    expect(resumenDelRetiro(1000, 'binance', undefined, red)).toMatchObject({ noAlcanza: true });
    expect(resumenDelRetiro(0, 'perfil', 'Galicia', undefined)).toBeNull();
  });

  it('el 409 requiereConfirmacion muestra lo que se descuenta y lo que llega, en pesos o en USDT', () => {
    const banco = confirmacionDelRetiro({ message: 'Comisión del 1,2 %.', detalle: { saldoTotal: 10000, retencion: 0, comisionTransferencia: 120, recibirias: 9880 } });
    expect(banco.titulo).toBe('Tu retiro tiene un costo');
    expect(banco.mensaje).toContain('Se descuenta: $120');
    expect(banco.mensaje).toContain('Recibís: $9.880');
    expect(banco.boton).toBe('Retirar $9.880');
    const binance = confirmacionDelRetiro({ message: 'x', detalle: { saldoTotal: 15000, recibirias: 13500, binance: { comisionUsdt: 1, netoUsdt: 9 } } });
    expect(binance.mensaje).toContain('Recibís: 9 USDT');
    expect(binance.boton).toBe('Retirar 9 USDT');
    expect(confirmacionDelRetiro({ message: 'Saldo de una publicación.' }).boton).toBe('Retirar igual');
  });
});

describe('spec 009 T28d · el retiro en el panel de la app', () => {
  it('muestra el destino de bankingInfo (antes leía un `cbu` que el servidor no manda), la comisión y lo que se transfiere', () => {
    const banco = retiroEnElPanel({ amount: 9880, bankingInfo: { accountHolder: 'Ana', bankName: 'Galicia', cbu: '0'.repeat(22) }, metadata: { comisionTransferencia: 120, destinoNuevo: true } });
    expect(banco.destino).toBe(`Galicia — ${'0'.repeat(22)}`);
    expect(banco.titular).toBe('Ana');
    expect(banco.descuentos).toEqual(['Comisión de transferencia: $120']);
    expect(banco.transferir).toBe('$9.880');
    expect(banco.cuentaNueva).toBe(true);
    const usdt = retiroEnElPanel({ amount: 13500, bankingInfo: { binance: { red: 'TRX', direccion: 'Tabc' } }, metadata: { binance: { nombreDeLaRed: 'Tron (TRC20)', netoUsdt: 9 } } });
    expect(usdt.destino).toBe('USDT · Tron (TRC20) · Tabc');
    expect(usdt.transferir).toBe('$13.500 = 9 USDT');
    expect(retiroEnElPanel({ amount: 1 }).destino).toBe('Sin destino');
  });
});
