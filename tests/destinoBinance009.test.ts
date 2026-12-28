import { describe, it, expect } from '@jest/globals';
import { validarDestinoBinance, REDES_DE_BINANCE, enmascararDireccion } from '../shared/pagos/destinoDeRetiro';

/** Spec 009, T22: la red y la dirección de un retiro a Binance. */
const TRON = 'TJCnKsPa7y5okkXvQAidZBzqx3QyQ6sxMW';
const EVM = '0x' + 'a'.repeat(40);
const SOLANA = '7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV';

describe('destino Binance', () => {
  it('acepta una dirección válida en cada red, sin espacios y con la red en cualquier caja', () => {
    expect(validarDestinoBinance({ red: 'trx', direccion: `  ${TRON} ` })).toEqual({ ok: true, destino: { red: 'TRX', direccion: TRON } });
    for (const red of ['BSC', 'ETH', 'ARBITRUM', 'MATIC']) expect(validarDestinoBinance({ red, direccion: EVM })).toEqual({ ok: true, destino: { red, direccion: EVM } });
    expect(validarDestinoBinance({ red: 'SOL', direccion: SOLANA }).ok).toBe(true);
  });

  it('rechaza una dirección de otra red: es plata perdida', () => {
    const r = validarDestinoBinance({ red: 'TRX', direccion: EVM });
    expect(r).toEqual({ ok: false, message: expect.stringMatching(/no es de la red Tron \(TRC20\)/) });
    expect(validarDestinoBinance({ red: 'BSC', direccion: TRON }).ok).toBe(false);
    expect(validarDestinoBinance({ red: 'ETH', direccion: '0x123' }).ok).toBe(false);
    expect(validarDestinoBinance({ red: 'SOL', direccion: '0OIl' + 'a'.repeat(40) }).ok).toBe(false); // base58 no tiene 0, O, I ni l
  });

  it('rechaza una red que no está en la lista, o datos que faltan o no son texto', () => {
    expect(validarDestinoBinance({ red: 'BTC', direccion: TRON })).toEqual({ ok: false, message: expect.stringMatching(/Elegí una de estas redes/) });
    for (const e of [null, undefined, 'TRX', [], {}, { red: 'TRX' }, { red: 'TRX', direccion: 123 }]) expect(validarDestinoBinance(e).ok).toBe(false);
  });

  it('las redes son una lista cerrada y conocida', () => {
    expect(REDES_DE_BINANCE.map((r) => r.red)).toEqual(['TRX', 'BSC', 'ETH', 'SOL', 'ARBITRUM', 'MATIC']);
  });

  it('la dirección se muestra corta', () => {
    expect(enmascararDireccion(TRON)).toBe('TJCnKs…sxMW');
  });
});
