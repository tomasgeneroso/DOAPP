import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, jest } from '@jest/globals';
import request from 'supertest';
import express, { Express } from 'express';
import jwt from 'jsonwebtoken';

/**
 * Spec 009, T22 (R4): retiro a Binance. La comisión de la red se pide a Binance (simulado acá) al cotizar y al pedir el retiro, se pasa a pesos
 * con la cotización de Binance del momento y se muestran las dos. Si Binance no contesta, se rechaza con «No pudimos consultar la comisión de
 * Binance; probá en unos minutos»: nunca se inventa una comisión. La dirección se valida por red.
 */
jest.mock('../../server/services/email.js', () => ({ __esModule: true, default: new Proxy({}, { get: () => async () => true }) }));
jest.mock('../../server/services/fcm.js', () => ({ __esModule: true, default: { sendToUser: async () => undefined } }));

import { User } from '../../server/models/sql/User.model.js';
import { WithdrawalRequest } from '../../server/models/sql/WithdrawalRequest.model.js';
import { BalanceTransaction } from '../../server/models/sql/BalanceTransaction.model.js';
import { conSistema } from '../../server/db/contextoRls.js';
import { crearUsuario } from '../helpers/fixtures.js';

const CBU = '0000003100012345678901';
const TRON = 'TJCnKsPa7y5okkXvQAidZBzqx3QyQ6sxMW';
const EVM = '0x' + 'b'.repeat(40);
const NO_RESPONDE = 'No pudimos consultar la comisión de Binance; probá en unos minutos.';

/** Lo que contesta Binance: 1 USDT = $1.200; la red TRX cobra 1 USDT; ETH está suspendida; SOL pide al menos 50 USDT. */
const redesDeBinance = () => [
  { network: 'TRX', withdrawFee: '1', withdrawMin: '2', withdrawEnable: true, addressRegex: '^T[1-9A-HJ-NP-Za-km-z]{33}$' },
  { network: 'BSC', withdrawFee: '0.29', withdrawMin: '0.58', withdrawEnable: true, addressRegex: '^(0x)[0-9A-Fa-f]{40}$' },
  { network: 'ETH', withdrawFee: '4.5', withdrawMin: '9', withdrawEnable: false, addressRegex: '^(0x)[0-9A-Fa-f]{40}$' },
  { network: 'SOL', withdrawFee: '1', withdrawMin: '50', withdrawEnable: true, addressRegex: '' },
  { network: 'ARBITRUM', withdrawFee: '0.8', withdrawMin: '1.6', withdrawEnable: true, addressRegex: '^(0x)[0-9A-Fa-f]{40}$' },
  // MATIC no viene: Binance no lo informa, queda deshabilitada.
];

describe('retiro a Binance con la comisión consultada en el momento (009 T22)', () => {
  let app: Express;
  const creados: string[] = [];
  let binance: 'bien' | 'cae' | 'error' = 'bien';
  let pedidos: Array<{ url: string; headers: any }> = [];
  const fetchOriginal = global.fetch;
  const con = (u: any) => ({ Authorization: `Bearer ${jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET || 'test-secret')}` });

  const persona = async (saldo: number): Promise<any> => {
    const u: any = await crearUsuario({ role: 'doer', dniVerified: true, name: 'Persona de Binance', bankingInfo: { accountHolder: 'Persona de Prueba', bankName: 'Mercado Pago', cbu: CBU }, bankingInfoUpdatedAt: new Date(Date.now() - 48 * 3_600_000) });
    creados.push(u.id);
    const { acreditarSaldo } = await import('../../server/services/quotePayment.js');
    await conSistema(() => acreditarSaldo(String(u.id), saldo, 'devolución de prueba', { tipo: 'refund' }));
    return u;
  };
  const retirar = (u: any, cuerpo: Record<string, unknown>) => request(app).post('/api/balance/withdraw').set(con(u)).send(cuerpo);
  const pedidoDe = (u: any): Promise<any> => conSistema(() => WithdrawalRequest.findOne({ where: { userId: u.id } as any }));

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/balance', (await import('../../server/routes/balance.js')).default);
  });

  beforeEach(() => {
    binance = 'bien';
    pedidos = [];
    process.env.BINANCE_API_KEY = 'clave-de-prueba';
    process.env.BINANCE_API_SECRET = 'secreto-de-prueba';
    process.env.BINANCE_API_URL = 'https://binance.simulado';
    global.fetch = (async (url: any, init?: any) => {
      const u = String(url);
      if (!u.startsWith('https://binance.simulado')) return fetchOriginal(url, init);
      pedidos.push({ url: u, headers: init?.headers || {} });
      if (binance === 'cae') throw new Error('ECONNRESET');
      if (binance === 'error') return new Response('{"code":-1003}', { status: 418 });
      if (u.includes('/api/v3/ticker/price')) return new Response(JSON.stringify({ symbol: 'USDTARS', price: '1200.00' }), { status: 200 });
      if (u.includes('/sapi/v1/capital/config/getall')) {
        return new Response(JSON.stringify([{ coin: 'BTC', networkList: [] }, { coin: 'USDT', networkList: redesDeBinance() }]), { status: 200 });
      }
      return new Response('no', { status: 404 });
    }) as typeof fetch;
  });

  afterEach(() => {
    global.fetch = fetchOriginal;
    delete process.env.BINANCE_API_URL;
    delete process.env.BINANCE_API_KEY;
    delete process.env.BINANCE_API_SECRET;
  });

  afterAll(async () => {
    try {
      await conSistema(async () => {
        await WithdrawalRequest.destroy({ where: { userId: creados } as any });
        await BalanceTransaction.destroy({ where: { userId: creados } as any });
      });
    } catch {
      /* el próximo DROP SCHEMA lo limpia */
    }
  });

  it('cotiza: cada red con su comisión en USDT y en pesos, a la cotización de Binance; la consulta va firmada con la clave del entorno', async () => {
    const u = await persona(1);
    const r = await request(app).get('/api/balance/withdraw/binance').set(con(u));
    expect(r.status).toBe(200);
    expect(r.body.cotizacion).toBe(1200);
    const por = Object.fromEntries(r.body.redes.map((x: any) => [x.red, x]));
    expect(por.TRX).toMatchObject({ comisionUsdt: 1, comisionArs: 1200, minimoUsdt: 2, habilitada: true, nombre: 'Tron (TRC20)', moneda: 'USDT' });
    expect(por.BSC).toMatchObject({ comisionUsdt: 0.29, comisionArs: 348, habilitada: true });
    expect([por.ETH.habilitada, por.MATIC.habilitada]).toEqual([false, false]);
    const firmado = pedidos.find((p) => p.url.includes('capital/config/getall'))!;
    expect(firmado.headers['X-MBX-APIKEY']).toBe('clave-de-prueba');
    expect(firmado.url).toMatch(/timestamp=\d+.*&signature=[0-9a-f]{64}$/);
    expect(JSON.stringify(r.body)).not.toContain('secreto-de-prueba');
  });

  it('pide el retiro: muestra comisión, cotización y neto en USDT; confirmado, guarda todo y no toca la cuenta del perfil', async () => {
    const u = await persona(12_000);
    const destinoBinance = { red: 'TRX', direccion: TRON };
    const aviso = await retirar(u, { destinoBinance });
    expect(aviso.status).toBe(409);
    expect(aviso.body.detalle).toMatchObject({ medioDelRetiro: 'binance', comisionTransferencia: 1200, recibirias: 10_800, binance: { comisionUsdt: 1, cotizacion: 1200, netoUsdt: 9, red: 'TRX' } });
    expect(aviso.body.message).toMatch(/Binance cobra 1 USDT por mandar por la red Tron \(TRC20\): \$1\.200 a \$1\.200 por USDT.*Recibirías 9 USDT \(\$10\.800\)/);

    const r = await retirar(u, { destinoBinance, aceptaCostoPasarela: true, guardarEnPerfil: true });
    expect([r.status, r.body.message]).toEqual([201, expect.anything()]);
    const w = await pedidoDe(u);
    expect([Number(w.amount), Number(w.metadata.saldoDebitado), Number(w.metadata.comisionTransferencia), w.metadata.medioDelRetiro]).toEqual([10_800, 12_000, 1200, 'binance']);
    expect(w.bankingInfo).toMatchObject({ bankName: 'Binance', binance: { red: 'TRX', direccion: TRON, moneda: 'USDT' } });
    expect(w.bankingInfo.cbu).toBeFalsy();
    expect(w.metadata.binance).toMatchObject({ red: 'TRX', comisionUsdt: 1, cotizacion: 1200, netoUsdt: 9, moneda: 'USDT', consultadoEl: expect.any(String) });
    // Una dirección nueva espera el enfriamiento, como cualquier cuenta que no es la del perfil; y el perfil sigue con su cuenta.
    expect(w.metadata.destinoNuevo).toBe(true);
    expect(new Date(w.metadata.noSeProcesaAntesDe).getTime()).toBeGreaterThan(Date.now());
    const perfil: any = await conSistema(() => User.findByPk(u.id));
    expect(perfil.bankingInfo.bankName).toBe('Mercado Pago');
  });

  it('si Binance no contesta (caído, error o sin clave), no hay retiro y lo dice; nunca se inventa una comisión', async () => {
    const u = await persona(12_000);
    for (const caso of ['cae', 'error', 'sin clave'] as const) {
      if (caso === 'sin clave') {
        binance = 'bien';
        delete process.env.BINANCE_API_KEY;
      } else binance = caso;
      const r = await retirar(u, { destinoBinance: { red: 'TRX', direccion: TRON }, aceptaCostoPasarela: true });
      expect([caso, r.status, r.body.code, r.body.message]).toEqual([caso, 503, 'BINANCE_COMISION_NO_DISPONIBLE', NO_RESPONDE]);
      const c = await request(app).get('/api/balance/withdraw/binance').set(con(u));
      expect([caso, c.status, c.body.message]).toEqual([caso, 503, NO_RESPONDE]);
    }
    expect(await pedidoDe(u)).toBeNull();
  });

  it('la dirección se valida por red (la nuestra y la de Binance), y una red suspendida no se usa', async () => {
    const u = await persona(12_000);
    const mal = await retirar(u, { destinoBinance: { red: 'TRX', direccion: EVM }, aceptaCostoPasarela: true });
    expect([mal.status, mal.body.code, mal.body.message]).toEqual([400, 'DESTINO_BINANCE_INVALIDO', expect.stringMatching(/no es de la red Tron/)]);
    expect(pedidos).toHaveLength(0); // con la dirección mal ni se consulta a Binance

    const otraRed = await retirar(u, { destinoBinance: { red: 'BTC', direccion: TRON }, aceptaCostoPasarela: true });
    expect([otraRed.status, otraRed.body.code]).toEqual([400, 'DESTINO_BINANCE_INVALIDO']);

    const suspendida = await retirar(u, { destinoBinance: { red: 'ETH', direccion: EVM }, aceptaCostoPasarela: true });
    expect([suspendida.status, suspendida.body.code]).toEqual([400, 'BINANCE_RED_SUSPENDIDA']);
    const noInformada = await retirar(u, { destinoBinance: { red: 'MATIC', direccion: EVM }, aceptaCostoPasarela: true });
    expect([noInformada.status, noInformada.body.code]).toEqual([400, 'BINANCE_RED_SUSPENDIDA']);
    expect(await pedidoDe(u)).toBeNull();
  });

  it('respeta el mínimo de Binance por red, y si la comisión se come todo no hay retiro', async () => {
    const u = await persona(12_000);
    const poco = await retirar(u, { destinoBinance: { red: 'SOL', direccion: '7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV' }, aceptaCostoPasarela: true });
    expect([poco.status, poco.body.code, poco.body.message]).toEqual([400, 'BINANCE_MENOS_DEL_MINIMO', expect.stringMatching(/no deja mandar menos de 50 USDT/)]);

    const chico = await persona(1_000); // la red cobra $1.200
    const r = await retirar(chico, { destinoBinance: { red: 'TRX', direccion: TRON }, aceptaCostoPasarela: true });
    expect([r.status, r.body.code]).toEqual([400, 'RETIRO_NO_CUBRE_LA_COMISION']);
    expect(await pedidoDe(u)).toBeNull();
    expect(await pedidoDe(chico)).toBeNull();
  });
});
