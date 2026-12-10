import express, { Response } from 'express';
import { protect, AuthRequest } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/permissions.js';
import { metricasDeProducto } from '../../services/metricasDeProducto.js';
import { loMasBuscado } from '../../services/loMasBuscado.js';

/** Índices de producto: solo totales, solo para el dueño y marketing. */
const router = express.Router();

router.use(protect);
router.use(requireRole('owner', 'marketing'));

router.get('/', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data: await metricasDeProducto() });
  } catch (error: any) {
    console.error('Métricas de producto:', error?.message);
    res.status(500).json({ success: false, message: 'No pudimos calcular los índices. Probá de nuevo en un rato.' });
  }
});

/**
 * Lo que se escribió en el buscador (texto, tipo, veces y cuántas no encontraron nada). Va en su propia ruta y la pantalla solo la pide con el botón «Mostrar lo buscado»,
 * igual que lo escrito a mano de la encuesta: el texto puede ser un nombre. Sin personas, sin dirección de internet y sin hora: no están en la tabla. Política de privacidad 1.8.
 */
router.get('/busquedas', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data: await loMasBuscado({ dias: req.query.dias, tipo: req.query.tipo, soloSinResultados: req.query.soloSinResultados }) });
  } catch (error: any) {
    console.error('Lo más buscado:', error?.message);
    res.status(500).json({ success: false, message: 'No pudimos leer lo que se buscó. Probá de nuevo en un rato.' });
  }
});

export default router;
