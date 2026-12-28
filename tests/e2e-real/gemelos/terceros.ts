import express from 'express';
import type { Server } from 'node:http';

/**
 * El gemelo de los TERCEROS menores: lo único que el servidor consulta para poder mostrar precios. La cotización del dólar siempre es la misma
 * (así los montos de las pruebas no cambian de un día para otro).
 *
 *   GET /v1/dolares/blue    (dolarapi.com)
 *   GET /v2/latest          (api.bluelytics.com.ar)
 *   GET /api/v3/ticker/price?symbol=USDTARS   y   GET /sapi/v1/capital/config/getall   (api.binance.com, retiros a Binance, spec 009 T22):
 *     1 USDT = $1.200; TRC20 cobra 1 USDT (mínimo 2), BEP20 0,29 USDT, ERC20 suspendida. La consulta de las redes exige la clave y la firma.
 */
export const DOLAR_BLUE_DE_LAS_PRUEBAS = 1200;

export async function levantarGemeloDeTerceros(puerto: number): Promise<{ detener: () => Promise<void> }> {
  const app = express();
  app.get('/v1/dolares/blue', (_req, res) => res.json({ moneda: 'USD', casa: 'blue', nombre: 'Blue', compra: DOLAR_BLUE_DE_LAS_PRUEBAS - 20, venta: DOLAR_BLUE_DE_LAS_PRUEBAS, fechaActualizacion: new Date().toISOString() }));
  app.get('/v2/latest', (_req, res) =>
    res.json({ blue: { value_avg: DOLAR_BLUE_DE_LAS_PRUEBAS - 10, value_sell: DOLAR_BLUE_DE_LAS_PRUEBAS, value_buy: DOLAR_BLUE_DE_LAS_PRUEBAS - 20 }, oficial: { value_sell: DOLAR_BLUE_DE_LAS_PRUEBAS / 1.4 } }),
  );
  app.get('/api/v3/ticker/price', (req, res) => res.json({ symbol: String(req.query.symbol || ''), price: String(DOLAR_BLUE_DE_LAS_PRUEBAS) }));
  app.get('/sapi/v1/capital/config/getall', (req, res) => {
    if (!req.headers['x-mbx-apikey'] || !/^[0-9a-f]{64}$/.test(String(req.query.signature || ''))) return res.status(401).json({ code: -2015, msg: 'Invalid API-key' });
    res.json([
      {
        coin: 'USDT',
        networkList: [
          { network: 'TRX', withdrawFee: '1', withdrawMin: '2', withdrawEnable: true, addressRegex: '^T[1-9A-HJ-NP-Za-km-z]{33}$' },
          { network: 'BSC', withdrawFee: '0.29', withdrawMin: '0.58', withdrawEnable: true, addressRegex: '^(0x)[0-9A-Fa-f]{40}$' },
          { network: 'ETH', withdrawFee: '4.5', withdrawMin: '9', withdrawEnable: false, addressRegex: '^(0x)[0-9A-Fa-f]{40}$' },
        ],
      },
    ]);
  });
  app.use((req, res) => {
    console.warn(`[terceros-gemelo] pedido sin respuesta preparada: ${req.method} ${req.originalUrl} (host original: ${req.headers['x-e2e-host-original'] || '?'})`);
    res.status(404).json({});
  });
  const servidor: Server = await new Promise((ok, mal) => {
    const s = app.listen(puerto, '127.0.0.1', () => ok(s));
    s.once('error', mal);
  });
  return { detener: () => new Promise<void>((ok) => servidor.close(() => ok())) };
}
