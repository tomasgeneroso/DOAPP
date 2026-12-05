import express, { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { protect, requireEmailConfirmado } from '../middleware/auth.js';
import { limitadorDeCodigos } from '../middleware/security.js';
import type { AuthRequest } from '../types/index.js';
import { logEvento } from '../utils/auditLog.js';
import { canjearRegalo, emitirRegalo, estadoDelRegalo, guardarRespuestas } from '../services/encuesta.js';
import { normalizarCorreoDeLaEncuesta } from '../../shared/encuesta/preguntas.js';

/**
 * Encuesta de mercado y su regalo (2026-12-05):
 *  - POST /api/encuesta                 (sin sesión) guarda las respuestas y, si dejó su correo, manda el regalo;
 *  - GET  /api/encuesta/regalo/:codigo  (sin sesión) en qué estado está un código (para que la pantalla diga qué hacer);
 *  - POST /api/encuesta/regalo/canjear  (con sesión y correo confirmado) suma la publicación libre de comisión a la cuenta.
 * La lógica y el porqué de cada regla están en `services/encuesta.ts`.
 */
const router = express.Router();

/** Quien contesta no tiene cuenta: el tope por dirección de internet frena a un programa que mande respuestas sin parar (una oficina o una casa entera caben de sobra). */
const limitadorDeRespuestas = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Mandaste muchas respuestas seguidas. Probá de nuevo en un rato.' },
});

/** Menos que esto no es una persona leyendo catorce preguntas. */
const SEGUNDOS_MINIMOS_PARA_CONTESTAR = 20;
const HORAS_MAXIMAS_ABIERTA = 12;

router.post('/', limitadorDeRespuestas, async (req: Request, res: Response): Promise<void> => {
  try {
    const cuerpo = (req.body ?? {}) as Record<string, unknown>;

    // Un campo escondido que una persona no ve y un programa sí: si viene lleno se contesta «bien» sin guardar nada.
    if (typeof cuerpo.sitioWeb === 'string' && cuerpo.sitioWeb.trim() !== '') {
      res.json({ success: true, regalo: 'enviado' });
      return;
    }
    if (cuerpo.acepto !== true) {
      res.status(400).json({ success: false, message: 'Para participar tenés que aceptar que es voluntario y que sos mayor de 18 años.' });
      return;
    }
    const empezoEn = Number(cuerpo.empezoEn);
    const tardo = Date.now() - empezoEn;
    if (!Number.isFinite(empezoEn) || tardo < SEGUNDOS_MINIMOS_PARA_CONTESTAR * 1000 || tardo > HORAS_MAXIMAS_ABIERTA * 3_600_000) {
      const muyRapido = Number.isFinite(empezoEn) && tardo < SEGUNDOS_MINIMOS_PARA_CONTESTAR * 1000;
      res.status(400).json({
        success: false,
        message: muyRapido ? 'Contestaste demasiado rápido. Leé las preguntas con calma y volvé a enviar.' : 'La encuesta estuvo abierta mucho tiempo. Recargá la página y completala de nuevo.',
      });
      return;
    }

    // El correo se revisa ANTES de guardar: si está mal, la persona lo corrige y manda de nuevo sin duplicar sus respuestas.
    const correoEscrito = typeof cuerpo.correo === 'string' ? cuerpo.correo.trim() : '';
    if (correoEscrito !== '' && !normalizarCorreoDeLaEncuesta(correoEscrito)) {
      res.status(400).json({ success: false, message: 'Revisá el correo: no parece una dirección válida. Si preferís no recibir el regalo, dejalo vacío.' });
      return;
    }

    const guardado = await guardarRespuestas(cuerpo.respuestas);
    if (guardado.ok === false) {
      res.status(400).json({ success: false, message: guardado.mensaje });
      return;
    }

    if (correoEscrito === '') {
      res.json({ success: true, regalo: 'sin_correo' });
      return;
    }
    // «repetido» (ese correo ya recibió su regalo) se contesta igual que «enviado»: así no se puede averiguar qué correos participaron.
    const estado = await emitirRegalo(correoEscrito);
    res.json({ success: true, regalo: estado === 'pendiente' ? 'pendiente' : 'enviado' });
  } catch (error: any) {
    console.error('Error guardando la encuesta:', error?.message);
    res.status(500).json({ success: false, message: 'No pudimos guardar tus respuestas. Probá de nuevo en un rato.' });
  }
});

router.get('/regalo/:codigo', limitadorDeCodigos, async (req: Request, res: Response): Promise<void> => {
  try {
    res.json({ success: true, estado: await estadoDelRegalo(req.params.codigo) });
  } catch (error: any) {
    console.error('Error mirando un regalo de la encuesta:', error?.message);
    res.status(500).json({ success: false, message: 'No pudimos revisar el código. Probá de nuevo en un rato.' });
  }
});

router.post('/regalo/canjear', limitadorDeCodigos, protect, requireEmailConfirmado, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const r = await canjearRegalo(String(req.user.id), req.body?.codigo);
    if (r.ok === false) {
      res.status(r.status).json({ success: false, code: r.code, message: r.mensaje });
      return;
    }
    // Quien canjea es una persona común: `logAudit` exige un administrador y descartaría el registro. Solo ids (nunca el código ni el correo).
    await logEvento({
      action: 'SURVEY_GIFT_REDEEMED',
      actor: `user:${req.user.id}`,
      category: 'user',
      severity: 'low',
      description: 'Canjeó el regalo de la encuesta de mercado (una publicación libre de comisión)',
      performedBy: String(req.user.id),
      targetModel: 'User',
      targetId: String(req.user.id),
      metadata: { regaloId: r.regaloId },
    });
    res.json({ success: true, message: '¡Listo! Sumamos una publicación libre de comisión a tu cuenta.' });
  } catch (error: any) {
    console.error('Error canjeando un regalo de la encuesta:', error?.message);
    res.status(500).json({ success: false, message: 'No pudimos canjear el regalo. Probá de nuevo en un rato.' });
  }
});

export default router;
