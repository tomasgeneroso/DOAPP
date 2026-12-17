import express, { Response } from 'express';
import { protect, AuthRequest } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/permissions.js';
import { csvDeLaEncuesta, resultadosDeLaEncuesta } from '../../services/resultadosDeEncuesta.js';
import { VERSION_DE_LA_ENCUESTA } from '../../../shared/encuesta/preguntas.js';

/**
 * Resultados de la encuesta de mercado para el panel (pedido del dueño, 2026-12-05): solo el dueño y marketing, igual que los índices de producto.
 * Solo totales; lo que la gente escribió viaja únicamente con `?textos=1` y nada de esto lleva correos (están en otra tabla y no se leen acá).
 */
const router = express.Router();

router.use(protect);
router.use(requireRole('owner', 'marketing'));

// Una versión es un texto corto como «3.0»: cualquier otra cosa se ignora y se lee la vigente.
const versionPedida = (valor: unknown): string => (typeof valor === 'string' && /^[0-9A-Za-z.\-_]{1,10}$/.test(valor) ? valor : VERSION_DE_LA_ENCUESTA);

router.get('/', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data: await resultadosDeLaEncuesta({ version: versionPedida(req.query.version), conTextos: req.query.textos === '1' }) });
  } catch (error: any) {
    console.error('Resultados de la encuesta:', error?.message);
    res.status(500).json({ success: false, message: 'No pudimos leer los resultados de la encuesta. Probá de nuevo en un rato.' });
  }
});

router.get('/csv', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const version = versionPedida(req.query.version);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="encuesta-${version}.csv"`);
    res.send(`\uFEFF${await csvDeLaEncuesta(version)}`);
  } catch (error: any) {
    console.error('CSV de la encuesta:', error?.message);
    res.status(500).json({ success: false, message: 'No pudimos armar la planilla de la encuesta. Probá de nuevo en un rato.' });
  }
});

export default router;
