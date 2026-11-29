import express, { Response } from 'express';
import { avisarEnDoapp } from '../../services/avisarPorTodosLados.js';
import { body, param, validationResult } from 'express-validator';
import { ContactMessage } from '../../models/sql/ContactMessage.model.js';
import { User } from '../../models/sql/User.model.js';
import { protect, authorize } from '../../middleware/auth.js';
import type { AuthRequest } from '../../middleware/auth.js';
import sanitizer from '../../utils/sanitizer.js';
import { Op } from 'sequelize';
import emailService from '../../services/email.js';
import { escaparHtml } from '../../utils/escaparHtml.js';
import { logAudit } from '../../utils/auditLog.js';

const router = express.Router();

// All admin routes require authentication and admin/support role
router.use(protect);
router.use(authorize('owner', 'super_admin', 'admin', 'support'));

// Las relaciones, con los nombres que tiene el modelo (con otros nombres la lista y el detalle daban error).
const PERSONAS_DEL_MENSAJE = [
  { model: User, as: 'userObject', attributes: ['id', 'name'] },
  { model: User, as: 'assignee', attributes: ['id', 'name'] },
  { model: User, as: 'responder', attributes: ['id', 'name'] },
];
const COLUMNAS_PARA_ORDENAR = ['createdAt', 'status', 'subject', 'respondedAt'];

/**
 * GET /api/admin/contact
 * Get all contact messages with filters
 */
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const {
      status,
      subject,
      page = 1,
      limit = 20,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = req.query;

    const where: any = {};

    if (status) where.status = status;
    if (subject) where.subject = subject;

    const offset = (parseInt(page as string) - 1) * parseInt(limit as string);
    const columna = COLUMNAS_PARA_ORDENAR.includes(String(sortBy)) ? String(sortBy) : 'createdAt';
    const order: any = [[columna, sortOrder === 'desc' ? 'DESC' : 'ASC']];

    const [messages, total] = await Promise.all([
      ContactMessage.findAll({
        where,
        order,
        offset,
        limit: parseInt(limit as string),
        include: PERSONAS_DEL_MENSAJE,
      }),
      ContactMessage.count({ where }),
    ]);

    res.json({
      success: true,
      data: {
        messages,
        pagination: {
          total,
          page: parseInt(page as string),
          limit: parseInt(limit as string),
          pages: Math.ceil(total / parseInt(limit as string)),
        },
      },
    });
  } catch (error) {
    console.error('Error fetching contact messages:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

/**
 * GET /api/admin/contact/pending
 * Get pending contact messages
 */
router.get('/pending', async (req: AuthRequest, res: Response) => {
  try {
    const messages = await ContactMessage.findAll({
      where: {
        status: 'pending',
      },
      order: [['createdAt', 'DESC']],
      include: PERSONAS_DEL_MENSAJE,
    });

    res.json({
      success: true,
      data: messages,
    });
  } catch (error) {
    console.error('Error fetching pending messages:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

/**
 * GET /api/admin/contact/:id
 * Get contact message details
 */
router.get(
  '/:id',
  [param('id').isUUID()],
  async (req: AuthRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const message = await ContactMessage.findByPk(req.params.id, {
        include: PERSONAS_DEL_MENSAJE,
      });

      if (!message) {
        return res
          .status(404)
          .json({ success: false, message: 'Message not found' });
      }

      res.json({
        success: true,
        data: message,
      });
    } catch (error) {
      console.error('Error fetching message:', error);
      res.status(500).json({ success: false, message: 'Server error' });
    }
  }
);

/**
 * PUT /api/admin/contact/:id/assign
 * Assign message to admin/support user
 */
router.put(
  '/:id/assign',
  [param('id').isUUID()],
  async (req: AuthRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const message = await ContactMessage.findByPk(req.params.id);

      if (!message) {
        return res
          .status(404)
          .json({ success: false, message: 'Message not found' });
      }

      // Assign to current user
      await message.update({
        assignedTo: req.user!.id,
        status: 'in_progress',
      });

      res.json({
        success: true,
        data: message,
        message: 'Message assigned successfully',
      });
    } catch (error) {
      console.error('Error assigning message:', error);
      res.status(500).json({ success: false, message: 'Server error' });
    }
  }
);

/**
 * PUT /api/admin/contact/:id/status
 * Update message status
 */
router.put(
  '/:id/status',
  [
    param('id').isUUID(),
    body('status').isIn(['pending', 'in_progress', 'resolved', 'closed']),
  ],
  async (req: AuthRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const message = await ContactMessage.findByPk(req.params.id);

      if (!message) {
        return res
          .status(404)
          .json({ success: false, message: 'Message not found' });
      }

      await message.update({
        status: req.body.status,
      });

      res.json({
        success: true,
        data: message,
        message: 'Status updated successfully',
      });
    } catch (error) {
      console.error('Error updating status:', error);
      res.status(500).json({ success: false, message: 'Server error' });
    }
  }
);

/**
 * POST /api/admin/contact/:id/respond
 * Respond to contact message
 */
router.post(
  '/:id/respond',
  [param('id').isUUID(), body('response').trim().notEmpty().isLength({ max: 2000 })],
  async (req: AuthRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const message = await ContactMessage.findByPk(req.params.id);

      if (!message) {
        return res
          .status(404)
          .json({ success: false, message: 'Message not found' });
      }

      await message.update({
        response: sanitizer.sanitizeInput(req.body.response),
        respondedBy: req.user!.id,
        respondedAt: new Date(),
        status: 'resolved',
      });

      // La respuesta le llega a quien escribió, desde la casilla de soporte (antes solo quedaba guardada).
      const salio = await emailService.sendEmail({
        to: message.email,
        subject: 'Respuesta de DOAPP a tu mensaje',
        html: `<p>Hola ${escaparHtml(message.name)}:</p><p style="white-space:pre-wrap">${escaparHtml(req.body.response)}</p><p>Si querés seguir la conversación, respondé este correo.</p>`,
        conRespuesta: true,
      });
      if (!salio) console.warn('La respuesta de contacto quedó guardada pero el correo no salió.');
      void logAudit({ req, action: 'contact.respond', category: 'system', severity: 'low', description: `Respondió el mensaje de contacto ${message.id}`, targetModel: 'ContactMessage', targetId: String(message.id) });
      // Si quien escribió tiene cuenta, la respuesta también le aparece en DOAPP.
      await avisarEnDoapp({ email: message.email, titulo: 'Respondimos tu mensaje', mensaje: String(req.body.response), ruta: '/help', categoria: 'system' });

      res.json({
        success: true,
        data: message,
        correoEnviado: !!salio,
        message: salio ? 'La respuesta se envió por correo.' : 'La respuesta quedó guardada, pero el correo no salió. Escribile desde la casilla de soporte.',
      });
    } catch (error) {
      console.error('Error responding to message:', error);
      res.status(500).json({ success: false, message: 'Server error' });
    }
  }
);

/**
 * GET /api/admin/contact/stats/overview
 * Get contact message statistics
 */
router.get('/stats/overview', async (req: AuthRequest, res: Response) => {
  try {
    const [
      totalMessages,
      pendingMessages,
      inProgressMessages,
      resolvedMessages,
      subjectStats,
    ] = await Promise.all([
      ContactMessage.count(),
      ContactMessage.count({ where: { status: 'pending' } }),
      ContactMessage.count({ where: { status: 'in_progress' } }),
      ContactMessage.count({ where: { status: 'resolved' } }),
      ContactMessage.findAll({
        attributes: [
          'subject',
          [ContactMessage.sequelize!.fn('COUNT', ContactMessage.sequelize!.col('id')), 'count'],
        ],
        group: ['subject'],
        raw: true,
      }),
    ]);

    const stats = {
      overview: {
        total: totalMessages,
        pending: pendingMessages,
        inProgress: inProgressMessages,
        resolved: resolvedMessages,
      },
      bySubject: subjectStats.reduce((acc: any, item: any) => {
        acc[item.subject] = parseInt(item.count);
        return acc;
      }, {}),
    };

    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    console.error('Error fetching stats:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

/**
 * DELETE /api/admin/contact/:id
 * Delete contact message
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

      const message = await ContactMessage.findByPk(req.params.id);

      if (!message) {
        return res
          .status(404)
          .json({ success: false, message: 'Message not found' });
      }

      // Lo borrado queda anotado (qué era y en qué estaba), sin los datos de quien escribió.
      const borrado = { tema: message.subject, estado: message.status, recibidoEl: (message as any).createdAt, respondido: !!message.respondedAt };
      await message.destroy();
      void logAudit({ req, action: 'contact.delete', category: 'system', severity: 'medium', description: `Eliminó un mensaje de contacto (${borrado.tema}, ${borrado.estado})`, targetModel: 'ContactMessage', targetId: String(req.params.id), metadata: borrado });

      // Invalidate cache

      res.json({
        success: true,
        message: 'Message deleted successfully',
      });
    } catch (error) {
      console.error('Error deleting message:', error);
      res.status(500).json({ success: false, message: 'Server error' });
    }
  }
);

export default router;
