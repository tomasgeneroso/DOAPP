import express, { Request, Response } from 'express';
import { body, param, query, validationResult } from 'express-validator';
import { Advertisement } from '../../models/sql/Advertisement.model.js';
import advertisementService, { olvidarAvisosEnCache } from '../../services/advertisementService.js';
import { aprobarAviso, conSuEstado, rechazarAviso } from '../../services/publicidadPagada.js';
import { panelDelEquipo } from '../../services/rendimientoDePromociones.js';
import { FORMATOS_DE_AVISO, ROTULO_DEL_ESTADO, accionesDelEquipo, esPromocionDePerfil, rotuloDelAviso, type EstadoDelAviso } from '../../../shared/publicidad/avisos.js';
import { Op } from 'sequelize';
import { protect, authorize } from '../../middleware/auth.js';
import type { AuthRequest } from '../../middleware/auth.js';
import sanitizer from '../../utils/sanitizer.js';
import { logAudit } from '../../utils/auditLog.js';

const router = express.Router();

// All admin routes require authentication and admin role
router.use(protect);
router.use(authorize('owner', 'super_admin', 'admin', 'marketing'));
const COLUMNAS_PARA_ORDENAR = ['createdAt', 'priority', 'status', 'startDate', 'endDate'];

/** Cada aviso con su situación de ahora y lo que el equipo puede hacer con él (regla en `shared/publicidad/avisos.ts`). */
async function paraElEquipo(avisos: Advertisement[]) {
  return (await conSuEstado(avisos)).map(({ aviso, estado, estadoDelPago }) => ({
    ...aviso.toJSON(),
    estado,
    rotulo: rotuloDelAviso(aviso as any, estado as EstadoDelAviso),
    estadoDelPago,
    acciones: accionesDelEquipo(aviso as any, estado),
  }));
}

/**
 * GET /api/admin/advertisements
 * Get all advertisements with filters
 */
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const {
      status,
      adType,
      paymentStatus,
      isApproved,
      page = 1,
      limit = 20,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = req.query;

    const query: any = {};

    if (status) query.status = status;
    if (adType) query.adType = adType;
    if (paymentStatus) query.paymentStatus = paymentStatus;
    if (isApproved !== undefined) query.isApproved = isApproved === 'true';

    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);
    const sort: any = {};
    sort[sortBy as string] = sortOrder === 'desc' ? -1 : 1;

    const where: any = {};
    if (status) where.status = status;
    if (adType) where.adType = adType;
    if (paymentStatus) where.paymentStatus = paymentStatus;
    if (isApproved !== undefined) where.isApproved = isApproved === 'true';

    const columna = COLUMNAS_PARA_ORDENAR.includes(String(sortBy)) ? String(sortBy) : 'createdAt';
    const order: any = [[columna, sortOrder === 'desc' ? 'DESC' : 'ASC']];

    const [advertisements, total] = await Promise.all([
      Advertisement.findAll({
        where,
        order,
        offset: skip,
        limit: parseInt(limit as string),
        include: [
          { association: 'advertiser', attributes: ['name', 'email'] },
          { association: 'approver', attributes: ['id', 'name'] },
        ],
      }),
      Advertisement.count({ where }),
    ]);

    res.json({
      success: true,
      data: {
        advertisements: await paraElEquipo(advertisements),
        pagination: {
          total,
          page: parseInt(page as string),
          limit: parseInt(limit as string),
          pages: Math.ceil(total / parseInt(limit as string)),
        },
      },
    });
  } catch (error) {
    console.error('Error fetching advertisements:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

/**
 * GET /api/admin/advertisements/pending
 * Get pending advertisements for approval
 */
/**
 * @route   GET /api/admin/advertisements/perfiles/rendimiento?dias=30
 * @desc    Rendimiento de las promociones de perfil para el equipo (pedido del dueño, 2026-12-02): vistas, clics, rebote, tiempo, mensajes y costo, en total, por día y por
 *          persona, y qué dicen los números sobre el producto. Qué mide cada número: shared/promocion/rendimiento.ts.
 */
router.get('/perfiles/rendimiento', async (req: AuthRequest, res: Response) => {
  try {
    res.json({ success: true, data: await panelDelEquipo(Number(req.query.dias) || 30) });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/pending', async (req: AuthRequest, res: Response) => {
  try {
    const advertisements = await Advertisement.findAll({
      where: {
        status: 'pending',
        isApproved: false,
      },
      order: [['createdAt', 'DESC']],
      include: [{ association: 'advertiser', attributes: ['name', 'email'] }],
    });

    res.json({
      success: true,
      data: (await paraElEquipo(advertisements)).filter((a) => a.estado === 'en_revision'),
    });
  } catch (error) {
    console.error('Error fetching pending advertisements:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

/**
 * POST /api/admin/advertisements/:id/approve
 * Aprobar el contenido. Sin pago todavía, quien anuncia recibe el aviso para pagarlo; con el pago ya adentro, se publica.
 */
router.post(
  '/:id/approve',
  [param('id').isUUID()],
  async (req: AuthRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const advertisement = await Advertisement.findByPk(req.params.id);

      if (!advertisement) {
        return res.status(404).json({ success: false, message: 'No encontramos ese aviso' });
      }

      if (esPromocionDePerfil(advertisement as any)) {
        return res.status(409).json({
          success: false,
          code: 'ACCION_NO_DISPONIBLE',
          message: 'Una promoción de perfil no se aprueba: se activa sola cuando la persona la paga. Mientras tanto queda «Reservado, falta pagar» y no se muestra.',
        });
      }
      const estado = await aprobarAviso(advertisement, req.user!.id);
      if (!estado) {
        return res.status(409).json({ success: false, code: 'ACCION_NO_DISPONIBLE', message: 'Ese aviso ya no está esperando revisión. Actualizá la página.' });
      }
      olvidarAvisosEnCache();

      void logAudit({
        req, action: 'advertisement.approve', category: 'system', severity: 'low',
        description: `Aprobó la publicidad ${advertisement.id} (queda: ${ROTULO_DEL_ESTADO[estado]})`,
        targetModel: 'Advertisement', targetId: advertisement.id, targetIdentifier: (advertisement as any).title,
      });

      res.json({
        success: true,
        data: (await paraElEquipo([advertisement]))[0],
        message: estado === 'esperando_pago' ? 'Aprobado. Le avisamos a quien anuncia para que lo pague.' : 'Aprobado y publicado.',
      });
    } catch (error) {
      console.error('Error approving advertisement:', error);
      res.status(500).json({ success: false, message: 'No se pudo aprobar. Probá de nuevo.' });
    }
  }
);

/**
 * POST /api/admin/advertisements/:id/reject
 * Rechazar (antes de pagar) o sacar de la web (ya pagado). La plata no se mueve acá: se decide desde «Pagos».
 */
router.post(
  '/:id/reject',
  [param('id').isUUID(), body('reason').trim().notEmpty()],
  async (req: AuthRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, message: 'Escribí el motivo', errors: errors.array() });
      }

      const advertisement = await Advertisement.findByPk(req.params.id);

      if (!advertisement) {
        return res.status(404).json({ success: false, message: 'No encontramos ese aviso' });
      }

      const motivo = String(sanitizer.sanitizeInput(req.body.reason)).slice(0, 500);
      const pagado = (advertisement as any).paymentStatus === 'paid';
      if (!(await rechazarAviso(advertisement, req.user!.id, motivo))) {
        return res.status(409).json({ success: false, code: 'ACCION_NO_DISPONIBLE', message: 'Ese aviso ya está cerrado. Actualizá la página.' });
      }
      olvidarAvisosEnCache();

      void logAudit({
        req, action: 'advertisement.reject', category: 'system', severity: pagado ? 'high' : 'low',
        description: `${pagado ? 'Sacó de la web la publicidad pagada' : 'Rechazó la publicidad'} ${advertisement.id}: ${motivo}`,
        targetModel: 'Advertisement', targetId: advertisement.id, targetIdentifier: (advertisement as any).title,
        metadata: { reason: motivo, pagado, pagoId: (advertisement as any).paymentId || null },
      });

      res.json({
        success: true,
        data: (await paraElEquipo([advertisement]))[0],
        message: pagado ? 'Aviso sacado de la web. El pago sigue cobrado: decidí desde «Pagos» si se devuelve.' : 'Aviso rechazado',
      });
    } catch (error) {
      console.error('Error rejecting advertisement:', error);
      res.status(500).json({ success: false, message: 'No se pudo rechazar. Probá de nuevo.' });
    }
  }
);

/**
 * PUT /api/admin/advertisements/:id/priority
 * Update advertisement priority
 */
router.put(
  '/:id/priority',
  [param('id').isUUID(), body('priority').isInt({ min: 0, max: 10 })],
  async (req: AuthRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const advertisement = await Advertisement.findByPk(req.params.id);

      if (!advertisement) {
        return res
          .status(404)
          .json({ success: false, message: 'Advertisement not found' });
      }

      advertisement.priority = req.body.priority;
      await advertisement.save();

      // Invalidate cache

      res.json({
        success: true,
        data: advertisement,
        message: 'Priority updated successfully',
      });
    } catch (error) {
      console.error('Error updating priority:', error);
      res.status(500).json({ success: false, message: 'Server error' });
    }
  }
);

/**
 * DELETE /api/admin/advertisements/:id
 * Delete advertisement (admin can delete any)
 */
router.delete(
  '/:id',
  [param('id').isUUID()],
  async (req: AuthRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const advertisement = await Advertisement.findByPk(req.params.id);

      if (!advertisement) {
        return res
          .status(404)
          .json({ success: false, message: 'Advertisement not found' });
      }

      // Un aviso pagado no se borra: es la constancia de lo que se cobró.
      const [{ estado }] = await conSuEstado([advertisement]);
      if (!accionesDelEquipo(advertisement as any, estado).eliminar) {
        return res.status(409).json({
          success: false,
          code: 'ACCION_NO_DISPONIBLE',
          message: (advertisement as any).paymentStatus === 'paid'
            ? 'Este aviso tiene un pago: se conserva como constancia. Para sacarlo de la web usá «Sacar de la web».'
            : 'En esta situación el aviso no se puede eliminar.',
        });
      }

      const adTitle = (advertisement as any).title;
      await advertisement.destroy();
      olvidarAvisosEnCache();

      void logAudit({
        req, action: 'advertisement.delete', category: 'system', severity: 'medium',
        description: `Eliminó la publicidad ${req.params.id}`,
        targetModel: 'Advertisement', targetId: req.params.id, targetIdentifier: adTitle,
      });

      // Invalidate cache

      res.json({
        success: true,
        message: 'Advertisement deleted successfully',
      });
    } catch (error) {
      console.error('Error deleting advertisement:', error);
      res.status(500).json({ success: false, message: 'Server error' });
    }
  }
);

/**
 * GET /api/admin/advertisements/stats/platform
 * Get platform-wide advertisement statistics
 */
router.get('/stats/platform', async (req: AuthRequest, res: Response) => {
  try {
    const [totalAds, activeAds, pendingAds, ingresos, vistas, clics] = await Promise.all([
      Advertisement.count(),
      Advertisement.count({ where: { status: 'active' } }),
      // Para revisar: solo los avisos (la promoción de perfil no se revisa; se activa al pagarse). Misma regla que «Aprobar» en la lista.
      Advertisement.count({ where: { status: 'pending', isApproved: false, adType: { [Op.in]: [...FORMATOS_DE_AVISO] } } as any }),
      Advertisement.sum('totalPrice', { where: { paymentStatus: 'paid' } as any }),
      Advertisement.sum('impressions', { where: { id: { [Op.ne]: null } } as any }),
      Advertisement.sum('clicks', { where: { id: { [Op.ne]: null } } as any }),
    ]);
    const totalImpressions = Number(vistas) || 0;
    const totalClicks = Number(clics) || 0;

    const stats = {
      overview: {
        totalAds,
        activeAds,
        pendingApproval: pendingAds,
      },
      revenue: {
        total: Number(ingresos) || 0,
      },
      performance: {
        totalImpressions,
        totalClicks,
        averageCTR:
          totalImpressions > 0
            ? (totalClicks / totalImpressions) * 100
            : 0,
      },
    };

    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    console.error('Error fetching platform stats:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

/**
 * POST /api/admin/advertisements/expire
 * Manually trigger expiration of ads
 */
router.post('/expire', async (req: AuthRequest, res: Response) => {
  try {
    const expiredCount = await advertisementService.expireAds();

    res.json({
      success: true,
      message: `${expiredCount} advertisements expired`,
      data: { expiredCount },
    });
  } catch (error) {
    console.error('Error expiring ads:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

/**
 * GET /api/admin/advertisements/:id/full
 * Get full advertisement details with all data
 */
router.get(
  '/:id/full',
  [param('id').isUUID()],
  async (req: AuthRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const advertisement = await Advertisement.findByPk(req.params.id, {
        include: [
          { association: 'advertiser', attributes: ['name', 'email', 'trustScore'] },
          { association: 'approver', attributes: ['id', 'name'] },
          { association: 'payment' },
        ],
      });

      if (!advertisement) {
        return res
          .status(404)
          .json({ success: false, message: 'Advertisement not found' });
      }

      const performanceReport = await advertisementService.getPerformanceReport(
        req.params.id
      );

      res.json({
        success: true,
        data: {
          advertisement,
          performance: performanceReport,
        },
      });
    } catch (error) {
      console.error('Error fetching advertisement details:', error);
      res.status(500).json({ success: false, message: 'Server error' });
    }
  }
);

export default router;
