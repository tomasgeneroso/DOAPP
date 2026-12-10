import express, { Response } from 'express';
import { body, param, validationResult } from 'express-validator';
import { protect, requireKyc, type AuthRequest } from '../middleware/auth.js';
import { User } from '../models/sql/User.model.js';
import { Job } from '../models/sql/Job.model.js';
import { sanearPunto } from '../../shared/perfiles/zonaDeTrabajo.js';
import { invitarAPostularse, motivoDeUnTrabajoParaNoInvitar, trabajadoresSugeridos, trabajosSugeridos } from '../services/sugerencias.js';

/**
 * Sugerencias e invitaciones (pedido del dueño, 2026-12-10). Se monta en `/api/jobs` ANTES del router de trabajos: `/sugeridos` no puede caer en `/:id`.
 *
 *   GET  /api/jobs/sugeridos                    trabajos para quien busca (intereses, cercanía, 1 o 2 de cuentas PRO al principio); `lat`/`lng` opcionales (la ubicación que dio o agregó)
 *   GET  /api/jobs/:id/trabajadores-sugeridos   personas que podrían hacer el trabajo, solo para quien lo publicó
 *   POST /api/jobs/:id/invitaciones             invita a una persona a postularse
 *
 * Reglas: `shared/sugerencias/sugerencias.ts`. Nada de esto devuelve distancias, puntos ni zonas de nadie.
 */
const router = express.Router();

const pagina = (valor: unknown): number => Math.min(200, Math.max(1, parseInt(String(valor), 10) || 1));

router.get('/sugeridos', protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const persona = await User.findByPk(req.user.id, { attributes: ['id', 'workCategories', 'workAnyCategory', 'workLatitude', 'workLongitude'] });
    if (!persona) {
      res.status(404).json({ success: false, message: 'Cuenta no encontrada' });
      return;
    }
    const punto = sanearPunto(req.query.lat, req.query.lng);
    const numero = pagina(req.query.pagina);
    const r = await trabajosSugeridos(persona, { punto, pagina: numero });
    res.json({ success: true, ...r, pagina: numero });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || 'Error del servidor' });
  }
});

router.get('/:id/trabajadores-sugeridos', protect, [param('id').isUUID().withMessage('ID de trabajo inválido')], async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!validationResult(req).isEmpty()) {
      res.status(400).json({ success: false, code: 'ID_NO_VALIDO', message: 'ID de trabajo inválido' });
      return;
    }
    const job = await Job.findByPk(String(req.params.id));
    if (!job) {
      res.status(404).json({ success: false, message: 'Trabajo no encontrado' });
      return;
    }
    // Solo quien publicó: las sugerencias salen de su trabajo y llevan a invitar en su nombre.
    if (String(job.clientId) !== String(req.user.id)) {
      res.status(403).json({ success: false, code: 'NO_ES_TU_TRABAJO', message: 'Solo quien publicó el trabajo ve las personas sugeridas.' });
      return;
    }
    const motivo = motivoDeUnTrabajoParaNoInvitar(job);
    const numero = pagina(req.query.pagina);
    if (motivo) {
      res.json({ success: true, puedeInvitar: false, codigo: motivo.codigo, motivo: motivo.motivo, sugeridos: [], hayMas: false, total: 0, sinUbicacion: false, pagina: numero });
      return;
    }
    const r = await trabajadoresSugeridos(job, numero);
    res.json({ success: true, puedeInvitar: true, ...r, pagina: numero });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || 'Error del servidor' });
  }
});

router.post(
  '/:id/invitaciones',
  protect,
  requireKyc,
  [param('id').isUUID().withMessage('ID de trabajo inválido'), body('trabajadorId').isUUID().withMessage('Elegí a quién invitar')],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errores = validationResult(req);
      if (!errores.isEmpty()) {
        res.status(400).json({ success: false, code: 'DATOS_NO_VALIDOS', message: errores.array().map((e: any) => String(e.msg)).join('. ') });
        return;
      }
      const job = await Job.findByPk(String(req.params.id));
      if (!job) {
        res.status(404).json({ success: false, message: 'Trabajo no encontrado' });
        return;
      }
      const resultado = await invitarAPostularse(job, { id: String(req.user.id), name: (req.user as any).name }, String(req.body.trabajadorId));
      if ('code' in resultado) {
        res.status(resultado.status).json({ success: false, code: resultado.code, message: resultado.message });
        return;
      }
      res.status(201).json({ success: true, message: 'Invitación enviada: la persona recibió un aviso y decide si se postula.', invitacionId: resultado.invitacionId });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || 'Error del servidor' });
    }
  },
);

export default router;
