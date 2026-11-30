import express, { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { buscarEnElTercero, ubicarEnElTercero } from '../services/buscadorDeRespaldo.js';

/**
 * El tercer buscador de direcciones para la web y la app (solo lo llaman cuando Photon está caído). Es pública porque las direcciones se buscan también antes de
 * completar el registro; lleva tope por dirección de internet y la clave del proveedor no sale del servidor. Responde con la forma de Photon.
 */
const router = express.Router();
const tope = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Demasiados pedidos.' } });

const numero = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);

// POST y no GET: lo que se busca es un dato personal y no puede quedar escrito en la dirección del pedido.
router.post('/', tope, async (req: Request, res: Response): Promise<void> => {
  const q = typeof req.body?.q === 'string' ? req.body.q.replace(/\s+/g, ' ').trim() : '';
  if (q.length < 3 || q.length > 200) {
    res.status(400).json({ success: false, message: 'Escribí entre 3 y 200 letras' });
    return;
  }
  res.json(await buscarEnElTercero(q));
});

router.post('/inverso', tope, async (req: Request, res: Response): Promise<void> => {
  const lat = numero(req.body?.lat);
  const lon = numero(req.body?.lon);
  if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    res.status(400).json({ success: false, message: 'Ubicación inválida' });
    return;
  }
  res.json(await ubicarEnElTercero(lat, lon));
});

export default router;
