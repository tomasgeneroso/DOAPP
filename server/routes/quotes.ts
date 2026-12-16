import { noEsAnteriorAHoy } from '../../shared/fechas/limites.js';
import { sePuedeVolverAPostular } from '../../shared/jobs/cambioDePresupuesto.js';
import express, { Response } from 'express';
import { Op } from 'sequelize';
import { laHoraDeInicioYaPaso, MOTIVO_DE_POSTULACION_FUERA_DE_HORA } from '../../shared/contratos/inicioYFinDelContrato.js';
import { Quote } from '../models/sql/Quote.model.js';
import { User } from '../models/sql/User.model.js';
import { Job } from '../models/sql/Job.model.js';
import { Contract } from '../models/sql/Contract.model.js';
import { Proposal } from '../models/sql/Proposal.model.js';
import { ChatMessage } from '../models/sql/ChatMessage.model.js';
import { Conversation } from '../models/sql/Conversation.model.js';
import { Notification } from '../models/sql/Notification.model.js';
import { protect } from '../middleware/auth.js';
import { generateQuotePDF } from '../services/pdfGenerator.js';
import { getIO } from '../services/socket.js';
import { calculateCommission } from '../services/commissionService.js';
import { settleQuote } from '../services/quotePayment.js';
import { esContraoferta, motivoDeOfertaNoPermitida, precioDeUnLugar } from '../../shared/jobs/precioDelLugar.js';
import { requireKyc } from '../middleware/auth.js';
import { requirePostWorkRating, requireNotSuspended } from '../middleware/postWorkRating.js';
import { splitFees } from '../../shared/pricing/processingCost.js';
import { motivoDeItemsInvalidos, totalCobrable, escalarAlTotal, totalesDeItems } from '../../shared/cotizaciones/items.js';
import * as socketService from '../services/socket.js';
import type { AuthRequest } from '../types/index.js';
import { fechaDelPedido } from '../../shared/fechas/zonaArgentina.js';

const router = express.Router();
router.use(protect);

/**
 * Corre un middleware (las puertas de identidad, valoración pendiente y suspensión) desde dentro de una ruta.
 * Devuelve true si dejó pasar; si no, el propio middleware ya contestó.
 */
async function pasaPuerta(puerta: (req: any, res: any, next: any) => any, req: AuthRequest, res: Response): Promise<boolean> {
  let siguio = false;
  await puerta(req, res, () => { siguio = true; });
  return siguio && !res.headersSent;
}

// GET /api/quotes – list quotes sent and received by current user
router.get('/', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { type = 'all', status, page = '1', limit = '20' } = req.query;
    const userId = req.user.id || req.user.id;
    const offset = (parseInt(page as string) - 1) * parseInt(limit as string);

    const where: any = {};
    if (type === 'sent') where.senderId = userId;
    else if (type === 'received') where.recipientId = userId;
    else where[Op.or] = [{ senderId: userId }, { recipientId: userId }];

    if (status) where.status = status;

    const { rows: quotes, count: total } = await Quote.findAndCountAll({
      where,
      limit: parseInt(limit as string),
      offset,
      order: [['createdAt', 'DESC']],
      include: [
        { model: User, as: 'sender', attributes: ['id', 'name', 'email', 'avatar'] },
        { model: User, as: 'recipient', attributes: ['id', 'name', 'email', 'avatar'] },
        { model: Job, as: 'job', attributes: ['id', 'title', 'status'] },
      ],
    });

    res.json({
      success: true,
      data: quotes,
      pagination: {
        page: parseInt(page as string),
        limit: parseInt(limit as string),
        total,
        pages: Math.ceil(total / parseInt(limit as string)),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// GET /api/quotes/by-job/:jobId – las cotizaciones ligadas a un trabajo. El cliente del trabajo ve todas; cada trabajador, solo las suyas.
// Es lo que muestra la pantalla del trabajo («un trabajo con cotización»).
router.get('/by-job/:jobId', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const trabajo = await Job.findByPk(req.params.jobId, { attributes: ['id', 'clientId', 'price', 'title'] });
    if (!trabajo) {
      res.status(404).json({ success: false, message: 'Trabajo no encontrado' });
      return;
    }
    const yo = String(req.user.id);
    const esElCliente = String(trabajo.clientId) === yo;
    const where: any = { jobId: trabajo.id, status: { [Op.ne]: 'draft' } };
    if (esElCliente) where.recipientId = yo;
    else where.senderId = yo;
    const cotizaciones = await Quote.findAll({
      where,
      order: [['createdAt', 'DESC']],
      attributes: ['id', 'quoteNumber', 'title', 'total', 'status', 'senderId', 'recipientId', 'counterOfferAmount', 'createdAt'],
      include: [{ model: User, as: 'sender', attributes: ['id', 'name', 'username', 'avatar'] }],
    });
    const aceptada = cotizaciones.find((q) => q.status === 'accepted') || null;
    res.json({
      success: true,
      data: cotizaciones,
      // El precio acordado por cotización (si hay una aceptada): el que va a tener el contrato. El presupuesto publicado no se toca.
      precioAcordado: aceptada ? Number(aceptada.total) : null,
      precioPublicado: Number(trabajo.price),
      esElCliente,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// GET /api/quotes/:id – get quote detail
router.get('/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const quote = await Quote.findByPk(req.params.id, {
      include: [
        { model: User, as: 'sender', attributes: ['id', 'name', 'email', 'avatar'] },
        { model: User, as: 'recipient', attributes: ['id', 'name', 'email', 'avatar'] },
        // La cotización queda sujeta a las condiciones del trabajo al que está ligada: la pantalla las muestra.
        { model: Job, as: 'job', attributes: ['id', 'title', 'status', 'price', 'description', 'location', 'category', 'startDate', 'endDate', 'endDateFlexible', 'clientId'] },
      ],
    });

    if (!quote) {
      res.status(404).json({ success: false, message: 'Cotización no encontrada' });
      return;
    }

    // Only sender or recipient can view
    if (quote.senderId !== req.user.id && quote.recipientId !== req.user.id) {
      res.status(403).json({ success: false, message: 'Sin permiso para ver esta cotización' });
      return;
    }

    res.json({ success: true, data: quote });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/quotes – create and send a quote
router.post('/', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const {
      recipientId,
      jobId,
      proposalId,
      conversationId,
      title,
      items,
      taxRate = 21,
      otherTaxes = [],
      notes,
      paymentTerms,
      validUntil,
      status = 'sent',
      applyMode = false,
    } = req.body;

    if (!recipientId || !title || !items?.length) {
      res.status(400).json({ success: false, message: 'Destinatario, título e ítems son requeridos' });
      return;
    }
    // Por ahora solo se envían cotizaciones ligadas a un trabajo (regla del dueño, 2026-11-12): queda sujeta a sus condiciones y, al aceptarse, fija el precio del contrato.
    if (!jobId) {
      res.status(400).json({ success: false, code: 'COTIZACION_SIN_TRABAJO', message: 'Por ahora las cotizaciones se envían ligadas a un trabajo: elegí el trabajo al que corresponde.' });
      return;
    }
    // Una cotización enviada tiene que poder cobrarse: cantidades y precios mayores que cero (un borrador puede estar a medio completar).
    const motivoItems = status === 'draft' ? null : motivoDeItemsInvalidos(items);
    if (motivoItems) {
      res.status(400).json({ success: false, code: 'COTIZACION_SIN_PRECIO', message: motivoItems });
      return;
    }
    // «Válida hasta» no puede ser un día que ya pasó.
    if (validUntil && !noEsAnteriorAHoy(validUntil)) {
      res.status(400).json({ success: false, code: 'FECHA_ANTERIOR_A_HOY', message: 'La fecha «válida hasta» no puede ser anterior a hoy.' });
      return;
    }

    const recipient = await User.findByPk(recipientId, {
      attributes: ['id', 'name', 'email', 'avatar'],
    });
    if (!recipient) {
      res.status(404).json({ success: false, message: 'Destinatario no encontrado' });
      return;
    }

    const sender = await User.findByPk(req.user.id || req.user.id, {
      attributes: ['id', 'name', 'email', 'avatar'],
    });

    /**
     * Una cotización ligada a un trabajo tiene que ser entre el cliente de ESE trabajo y quien cotiza. Antes el
     * jobId se aceptaba tal cual: cualquiera podía mandar una cotización "de" un trabajo ajeno, y al aceptarla se
     * armaba un contrato sobre el trabajo de otra persona.
     */
    let trabajo: any = null;
    if (jobId) {
      trabajo = await Job.findByPk(jobId);
      if (!trabajo) {
        res.status(404).json({ success: false, message: 'Trabajo no encontrado' });
        return;
      }
      const yo = String(req.user.id);
      const delCliente = String(trabajo.clientId);
      if (String(recipientId) === yo) {
        res.status(400).json({ success: false, message: 'No podés enviarte una cotización a vos mismo.' });
        return;
      }
      // Cotiza quien quiere hacer el trabajo y la recibe el cliente del trabajo (el que la acepta y paga).
      if (yo === delCliente) {
        res.status(400).json({ success: false, message: 'Sos el cliente de este trabajo: las cotizaciones las envían quienes quieren hacerlo.' });
        return;
      }
      if (String(recipientId) !== delCliente) {
        res.status(400).json({ success: false, message: 'La cotización tiene que ir dirigida al cliente del trabajo.' });
        return;
      }
      if (status !== 'draft' && trabajo.status !== 'open') {
        res.status(400).json({ success: false, message: 'Este trabajo ya no está abierto: no se puede enviar una cotización.' });
        return;
      }
      // Igual que una postulación: con la hora de inicio pasada no se puede contratar, así que no se cotiza (informe UX 2026-12-05, hallazgo 17).
      if (status !== 'draft' && laHoraDeInicioYaPaso(trabajo.startDate)) {
        res.status(409).json({ success: false, code: 'HORA_DE_INICIO_PASADA', message: MOTIVO_DE_POSTULACION_FUERA_DE_HORA });
        return;
      }
    }

    // Postularse con una cotización es postularse: pasa por las mismas puertas que una propuesta común (identidad
    // verificada, valoración pendiente, suspensión) y por las mismas reglas del trabajo.
    if (applyMode && jobId) {
      if (!(await pasaPuerta(requireKyc, req, res))) return;
      if (!(await pasaPuerta(requirePostWorkRating, req, res))) return;
      if (!(await pasaPuerta(requireNotSuspended, req, res))) return;
      if (String(trabajo.clientId) !== String(recipientId)) {
        res.status(400).json({ success: false, message: 'Para postularte con una cotización, tiene que ir dirigida al cliente del trabajo.' });
        return;
      }
      if (trabajo.status !== 'open') {
        res.status(400).json({ success: false, message: 'Este trabajo ya no está abierto para propuestas' });
        return;
      }
      const yaPostulo: any = await Proposal.findOne({ where: { jobId, freelancerId: req.user.id } });
      if (yaPostulo && String(yaPostulo.status) !== 'pending' && !sePuedeVolverAPostular(yaPostulo)) {
        res.status(400).json({ success: false, message: 'Ya tenés una propuesta para este trabajo que no está pendiente.' });
        return;
      }
    }

    // Calculate totals
    const itemsWithAmounts = items.map((item: any) => ({
      qty: Number(item.qty),
      description: String(item.description),
      unitPrice: Number(item.unitPrice),
      amount: Number(item.qty) * Number(item.unitPrice),
    }));

    const subtotal = itemsWithAmounts.reduce((s: number, i: any) => s + i.amount, 0);
    const taxAmount = subtotal * (Number(taxRate) / 100);
    const otherTaxesTotal = (otherTaxes as any[]).reduce((s: number, t: any) => s + (subtotal * (t.rate / 100)), 0);
    const total = subtotal + taxAmount + otherTaxesTotal;

    // «Acepta contraofertas»: una cotización por otro total es otra manera de ofrecer otro precio (spec 008, T3). Un borrador no se envía, así que no se frena.
    const motivoOferta = status !== 'draft' && trabajo ? motivoDeOfertaNoPermitida(trabajo, total) : null;
    if (motivoOferta) {
      res.status(400).json({ success: false, code: 'SIN_CONTRAOFERTAS', message: motivoOferta });
      return;
    }

    const quote = await Quote.create({
      senderId: req.user.id || req.user.id,
      recipientId,
      jobId: jobId || null,
      proposalId: proposalId || null,
      conversationId: conversationId || null,
      title,
      items: itemsWithAmounts,
      subtotal,
      taxRate: Number(taxRate),
      taxAmount,
      otherTaxes: otherTaxes || [],
      total,
      notes: notes || null,
      paymentTerms: paymentTerms || null,
      validUntil: validUntil ? fechaDelPedido(validUntil, 'final') : null,
      status,
      senderInfo: {
        name: sender?.name || req.user.name,
        email: sender?.email || req.user.email,
      },
      recipientInfo: {
        name: recipient.name,
        email: recipient.email,
      },
    });

    // If applying to a job via quote, create or update a proposal
    let convId = conversationId;
    if (applyMode && jobId) {
      const [proposal, proposalCreated] = await Proposal.findOrCreate({
        where: { jobId, freelancerId: req.user.id || req.user.id },
        defaults: {
          jobId,
          freelancerId: req.user.id || req.user.id,
          // El modelo exige el cliente dueño del trabajo: sin esto la propuesta no se creaba y el pedido terminaba en 500
          // con la cotización ya guardada.
          clientId: trabajo.clientId,
          coverLetter: String(title).slice(0, 1000),
          proposedPrice: total,
          estimatedDuration: 1,
          isCounterOffer: esContraoferta(trabajo, total),
          originalJobPrice: precioDeUnLugar(trabajo),
          status: 'pending',
        } as any,
      });
      if (!proposalCreated) {
        // La que estaba rechazada, retirada o quitada por un cambio de presupuesto vuelve a quedar esperando respuesta.
        await proposal.update({ proposedPrice: total, ...(String(proposal.status) !== 'pending' ? { status: 'pending', cancellationReason: null, rejectionReason: null, withdrawnReason: null } : {}) } as any);
      }
      await quote.update({ proposalId: proposal.id });

      // Find or create conversation between these two users for this job
      let conv = await Conversation.findOne({
        where: {
          jobId,
          participants: { [Op.contains]: [req.user.id || req.user.id, recipientId] },
        } as any,
      });
      if (!conv) {
        conv = await Conversation.create({
          participants: [req.user.id || req.user.id, recipientId],
          jobId,
        } as any);
      }
      convId = conv.id;
      await quote.update({ conversationId: convId });
    }

    // If linked to conversation, post a system message in chat
    if (convId && status === 'sent') {
      await _postQuoteChatMessage(quote, req.user.id || req.user.id, convId, 'sent');
    }

    // Notify recipient
    await Notification.create({
      recipientId,
      type: 'info',
      category: 'system',
      title: `Nueva cotización de ${req.user.name}`,
      message: `${req.user.name} te envió una cotización: "${title}" por $${total.toLocaleString('es-AR')} ARS`,
      relatedModel: 'Quote',
      relatedId: quote.id,
      actionUrl: `/quotes/${quote.id}`,
      actionText: 'Ver cotización',
      sentVia: ['in_app'],
    });

    // La notificación llega en vivo sola: la engancha el modelo (services/avisosPorCambios.ts).

    await quote.reload({
      include: [
        { model: User, as: 'sender', attributes: ['id', 'name', 'email', 'avatar'] },
        { model: User, as: 'recipient', attributes: ['id', 'name', 'email', 'avatar'] },
      ],
    });

    res.status(201).json({ success: true, message: 'Cotización enviada correctamente', data: quote, conversationId: convId || null });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// PUT /api/quotes/:id – edit a draft or rejected quote
router.put('/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const quote = await Quote.findByPk(req.params.id);
    if (!quote) {
      res.status(404).json({ success: false, message: 'Cotización no encontrada' });
      return;
    }

    if (quote.senderId !== req.user.id) {
      res.status(403).json({ success: false, message: 'Solo el remitente puede editar la cotización' });
      return;
    }

    if (!['draft', 'rejected'].includes(quote.status)) {
      res.status(400).json({ success: false, message: 'Solo se pueden editar cotizaciones en borrador o rechazadas' });
      return;
    }

    if (quote.status === 'rejected' && quote.revisionCount >= 2) {
      res.status(400).json({ success: false, message: 'Se alcanzó el límite de 2 contraoferts por cotización' });
      return;
    }

    const { title, items, taxRate, otherTaxes, notes, paymentTerms, validUntil } = req.body;
    if (validUntil && !noEsAnteriorAHoy(validUntil)) {
      res.status(400).json({ success: false, code: 'FECHA_ANTERIOR_A_HOY', message: 'La fecha «válida hasta» no puede ser anterior a hoy.' });
      return;
    }

    if (items) {
      const motivoItems = motivoDeItemsInvalidos(items);
      if (motivoItems) {
        res.status(400).json({ success: false, code: 'COTIZACION_SIN_PRECIO', message: motivoItems });
        return;
      }
    }

    let subtotal = quote.subtotal;
    let taxAmount = quote.taxAmount;
    let total = quote.total;
    let updatedItems = quote.items;
    const newTaxRate = taxRate !== undefined ? Number(taxRate) : quote.taxRate;
    const newOtherTaxes = otherTaxes !== undefined ? otherTaxes : quote.otherTaxes;

    if (items) {
      updatedItems = items.map((item: any) => ({
        qty: Number(item.qty),
        description: String(item.description),
        unitPrice: Number(item.unitPrice),
        amount: Number(item.qty) * Number(item.unitPrice),
      }));
      subtotal = updatedItems.reduce((s: number, i: any) => s + i.amount, 0);
      taxAmount = subtotal * (newTaxRate / 100);
      const otherTotal = newOtherTaxes.reduce((s: number, t: any) => s + (subtotal * (t.rate / 100)), 0);
      total = subtotal + taxAmount + otherTotal;
    }

    // Editar un borrador o una rechazada la ENVÍA: misma regla que al crear (spec 008, T3).
    if ((quote as any).jobId) {
      const trabajoDeLaCotizacion: any = await Job.findByPk((quote as any).jobId);
      const motivoOferta = motivoDeOfertaNoPermitida(trabajoDeLaCotizacion, total);
      if (motivoOferta) {
        res.status(400).json({ success: false, code: 'SIN_CONTRAOFERTAS', message: motivoOferta });
        return;
      }
    }

    const wasRejected = quote.status === 'rejected';

    await quote.update({
      title: title || quote.title,
      items: updatedItems,
      subtotal,
      taxRate: newTaxRate,
      taxAmount,
      otherTaxes: newOtherTaxes,
      total,
      notes: notes !== undefined ? notes : quote.notes,
      paymentTerms: paymentTerms !== undefined ? paymentTerms : quote.paymentTerms,
      validUntil: validUntil ? fechaDelPedido(validUntil, 'final') : quote.validUntil,
      status: 'sent',
      rejectionReason: null,
      revisionCount: wasRejected ? quote.revisionCount + 1 : quote.revisionCount,
    });

    if (wasRejected && (quote as any).proposalId) {
      await Proposal.update({ status: 'pending' } as any, { where: { id: (quote as any).proposalId, status: 'rejected' } as any });
    }

    // If had a conversationId and was rejected, post updated message
    if (quote.conversationId && wasRejected) {
      await _postQuoteChatMessage(quote, req.user.id || req.user.id, quote.conversationId, 'revised');

      // Notify recipient
      await Notification.create({
        recipientId: quote.recipientId,
        type: 'info',
        category: 'system',
        title: 'Cotización actualizada',
        message: `${req.user.name} envió una cotización revisada: "${quote.title}"`,
        relatedModel: 'Quote',
        relatedId: quote.id,
        actionUrl: `/quotes/${quote.id}`,
        actionText: 'Ver cotización',
        sentVia: ['in_app'],
      });
    }

    await quote.reload({
      include: [
        { model: User, as: 'sender', attributes: ['id', 'name', 'email', 'avatar'] },
        { model: User, as: 'recipient', attributes: ['id', 'name', 'email', 'avatar'] },
      ],
    });

    res.json({ success: true, message: 'Cotización actualizada', data: quote });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/quotes/:id/accept – recipient accepts the quote
//
// Aceptar una cotización NO crea el contrato. Antes, si la cotización estaba ligada a un trabajo, esta ruta armaba el
// contrato, ponía el trabajo "en curso" con el trabajador asignado y daba la propuesta por aprobada, sin cobrar nada:
//  - se saltaba la regla "primero se paga, después se selecciona al trabajador" (el contrato lo crea el cobro
//    confirmado; si se crea acá, un pago abandonado deja al trabajador comprometido con un contrato que nadie pagó) y la
//    cuenta de lo que falta pagar (settleQuote): el contrato salía por el total de la cotización con el trabajo
//    cobrado por otro monto;
//  - no miraba de quién era el trabajo: quien recibía la cotización podía quedarse con el trabajo de otra persona;
//  - no era atómica: si algo fallaba a medias quedaba el contrato y el trabajo movidos y la respuesta decía que no.
// Ahora acepta la cotización, deja la propuesta del trabajador pendiente con el precio acordado y le dice al cliente
// cuánto falta pagar. Contratar se hace por la propuesta, que es el camino que cobra primero.
router.post('/:id/accept', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const quote = await Quote.findByPk(req.params.id, {
      include: [
        { model: User, as: 'sender', attributes: ['id', 'name', 'email'] },
        { model: User, as: 'recipient', attributes: ['id', 'name', 'email'] },
      ],
    });

    if (!quote) {
      res.status(404).json({ success: false, message: 'Cotización no encontrada' });
      return;
    }

    if (quote.recipientId !== req.user.id) {
      res.status(403).json({ success: false, message: 'Solo el destinatario puede aceptar la cotización' });
      return;
    }

    if (quote.status !== 'sent') {
      res.status(400).json({ success: false, message: 'Solo se pueden aceptar cotizaciones pendientes' });
      return;
    }

    // Una cotización de $0 no se puede cobrar (Mercado Pago la rechaza con «unit_price invalid»): se frena acá con un mensaje claro.
    if (!totalCobrable(quote.total)) {
      res.status(400).json({ success: false, code: 'COTIZACION_SIN_PRECIO', message: 'Esta cotización tiene un total de $0 y no se puede aceptar. Pedile a quien te la envió que la corrija con un precio.' });
      return;
    }

    // Una cotización ligada a un trabajo solo la acepta el cliente de ESE trabajo, y con el trabajo todavía abierto.
    let job: any = null;
    let propuestaExistente: any = null;
    if (quote.jobId) {
      job = await Job.findByPk(quote.jobId);
      if (!job) {
        res.status(400).json({ success: false, message: 'El trabajo de esta cotización ya no existe.' });
        return;
      }
      if (String(job.clientId) !== String(req.user.id) || String(quote.senderId) === String(job.clientId)) {
        res.status(403).json({ success: false, message: 'Esta cotización no es para un trabajo tuyo, así que no la podés aceptar.' });
        return;
      }
      if (job.status !== 'open') {
        res.status(400).json({ success: false, message: 'Este trabajo ya no está abierto: la cotización no se puede aceptar.' });
        return;
      }
      propuestaExistente = quote.proposalId ? await Proposal.findByPk(quote.proposalId) : null;
      if (!propuestaExistente || String((propuestaExistente as any).jobId) !== String(job.id)) {
        propuestaExistente = await Proposal.findOne({ where: { jobId: job.id, freelancerId: quote.senderId } });
      }
      if (propuestaExistente && propuestaExistente.status !== 'pending') {
        res.status(400).json({ success: false, message: 'La propuesta de este trabajador para el trabajo ya no está pendiente: no se puede aceptar esta cotización.' });
        return;
      }
    }

    // Atómico: si dos pedidos llegan juntos, solo uno cambia el estado.
    const [filas] = await Quote.update({ status: 'accepted' } as any, { where: { id: quote.id, status: 'sent' } });
    if (filas !== 1) {
      res.status(400).json({ success: false, message: 'Solo se pueden aceptar cotizaciones pendientes' });
      return;
    }
    await quote.reload();

    // Update chat message metadata if linked to conversation
    if (quote.conversationId) {
      await _updateQuoteChatMessageStatus(quote.id, quote.conversationId, 'accepted');
    }

    // Con trabajo: la propuesta (no el contrato), y cuánto falta pagar para contratar.
    let proposalId: string | null = null;
    let liquidacion: Awaited<ReturnType<typeof settleQuote>> | null = null;
    if (job) {
      const total = Number(quote.total);
      let propuesta: any = propuestaExistente;
      if (!propuesta) {
        propuesta = await Proposal.create({
          jobId: job.id,
          freelancerId: quote.senderId,
          clientId: job.clientId,
          coverLetter: String(quote.title).slice(0, 1000),
          proposedPrice: total,
          estimatedDuration: 1,
          isCounterOffer: esContraoferta(job, total),
          originalJobPrice: precioDeUnLugar(job),
          status: 'pending',
        } as any);
      } else {
        await propuesta.update({ proposedPrice: total, isCounterOffer: esContraoferta(job, total) } as any);
      }
      proposalId = String(propuesta.id);
      if (String(quote.proposalId || '') !== proposalId) await quote.update({ proposalId } as any);
      liquidacion = await settleQuote(job, total);
      if (quote.conversationId) await _updateQuoteChatMessageStatus(quote.id, quote.conversationId, 'accepted', { proposalId });
    }

    // Notify sender (quote accepted notification)
    await Notification.create({
      recipientId: quote.senderId,
      type: 'success',
      category: 'system',
      title: 'Cotización aceptada',
      message: `${req.user.name} aceptó tu cotización "${quote.title}"${job ? '. Falta que confirme la contratación.' : ''}`,
      relatedModel: 'Quote',
      relatedId: quote.id,
      actionUrl: `/quotes/${quote.id}`,
      actionText: 'Ver cotización',
      sentVia: ['in_app'],
    });

    // La notificación llega en vivo sola: la engancha el modelo (services/avisosPorCambios.ts).

    res.json({
      success: true,
      message: !job
        ? 'Cotización aceptada'
        : liquidacion?.listoParaContratar
          ? 'Cotización aceptada. Para contratar, confirmá la propuesta.'
          : 'Cotización aceptada. Para contratar hay que abonar la diferencia: seguí desde la propuesta.',
      data: quote,
      // El contrato ya no se crea acá: se mantiene la clave para quien la lea, siempre vacía.
      contractId: null,
      proposalId,
      requierePago: liquidacion ? !liquidacion.listoParaContratar : false,
      liquidacion,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/quotes/:id/counter – el destinatario responde con OTRO total en vez de aceptar o rechazar (contraoferta).
// La cotización queda «rechazada» con el monto propuesto; el emisor puede aceptarlo (/accept-counter) o editarla y reenviarla (PUT /:id).
router.post('/:id/counter', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const quote = await Quote.findByPk(req.params.id);
    if (!quote) {
      res.status(404).json({ success: false, message: 'Cotización no encontrada' });
      return;
    }
    if (String(quote.recipientId) !== String(req.user.id)) {
      res.status(403).json({ success: false, message: 'Solo el destinatario puede contraofertar' });
      return;
    }
    if (quote.status !== 'sent') {
      res.status(400).json({ success: false, message: 'Solo se puede contraofertar una cotización pendiente' });
      return;
    }
    if (quote.revisionCount >= 2) {
      res.status(400).json({ success: false, message: 'Se alcanzó el límite de 2 contraofertas por cotización. Podés aceptarla o rechazarla.' });
      return;
    }
    const monto = Math.round(Number(req.body?.amount) * 100) / 100;
    if (!totalCobrable(monto)) {
      res.status(400).json({ success: false, code: 'COTIZACION_SIN_PRECIO', message: 'El monto de la contraoferta tiene que ser mayor que $0.' });
      return;
    }
    if (monto === Math.round(Number(quote.total) * 100) / 100) {
      res.status(400).json({ success: false, message: 'La contraoferta es igual al total de la cotización: si estás de acuerdo, aceptala.' });
      return;
    }
    const nota = String(req.body?.note ?? '').trim().slice(0, 1000) || null;
    // Atómico: si dos pedidos llegan juntos, solo uno cambia el estado.
    const [filas] = await Quote.update(
      { status: 'rejected', counterOfferAmount: monto, counterOfferNote: nota, rejectionReason: nota ? `Contraoferta: ${nota}` : 'Contraoferta' } as any,
      { where: { id: quote.id, status: 'sent' } },
    );
    if (filas !== 1) {
      res.status(400).json({ success: false, message: 'Solo se puede contraofertar una cotización pendiente' });
      return;
    }
    if ((quote as any).proposalId) {
      await Proposal.update({ status: 'rejected' } as any, { where: { id: (quote as any).proposalId, status: 'pending' } as any });
    }
    if (quote.conversationId) await _updateQuoteChatMessageStatus(quote.id, quote.conversationId, 'rejected', { counterOfferAmount: monto });
    await Notification.create({
      recipientId: quote.senderId,
      type: 'info',
      category: 'system',
      title: 'Contraoferta a tu cotización',
      message: `${req.user.name} propone ${monto.toLocaleString('es-AR')} ARS por "${quote.title}"${nota ? `: ${nota}` : ''}`,
      relatedModel: 'Quote',
      relatedId: quote.id,
      actionUrl: `/quotes/${quote.id}`,
      actionText: 'Ver contraoferta',
      sentVia: ['in_app'],
    });
    await quote.reload();
    res.json({ success: true, message: 'Contraoferta enviada', data: quote });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/quotes/:id/accept-counter – el emisor acepta la contraoferta: la cotización vuelve a «enviada» con el total propuesto y el destinatario la acepta y paga.
router.post('/:id/accept-counter', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const quote = await Quote.findByPk(req.params.id);
    if (!quote) {
      res.status(404).json({ success: false, message: 'Cotización no encontrada' });
      return;
    }
    if (String(quote.senderId) !== String(req.user.id)) {
      res.status(403).json({ success: false, message: 'Solo quien envió la cotización puede aceptar la contraoferta' });
      return;
    }
    const monto = Number((quote as any).counterOfferAmount);
    if (quote.status !== 'rejected' || !totalCobrable(monto)) {
      res.status(400).json({ success: false, message: 'Esta cotización no tiene una contraoferta pendiente' });
      return;
    }
    const nuevosItems = escalarAlTotal(
      ((quote.items as any[]) || []).map((i) => ({ description: String(i.description), qty: Number(i.qty), unitPrice: Number(i.unitPrice) })),
      Number(quote.taxRate),
      (quote.otherTaxes as any[]) || [],
      monto,
    );
    if (!nuevosItems) {
      res.status(400).json({ success: false, message: 'No se pudo aplicar la contraoferta' });
      return;
    }
    const itemsConImporte = nuevosItems.map((i) => ({ ...i, amount: Math.round(i.qty * i.unitPrice * 100) / 100 }));
    const { subtotal, total } = totalesDeItems(nuevosItems, Number(quote.taxRate), (quote.otherTaxes as any[]) || []);
    const [filas] = await Quote.update(
      {
        items: itemsConImporte,
        subtotal,
        taxAmount: Math.round(subtotal * (Number(quote.taxRate) / 100) * 100) / 100,
        total,
        status: 'sent',
        rejectionReason: null,
        counterOfferAmount: null,
        counterOfferNote: null,
        revisionCount: quote.revisionCount + 1,
      } as any,
      { where: { id: quote.id, status: 'rejected' } },
    );
    if (filas !== 1) {
      res.status(400).json({ success: false, message: 'Esta cotización no tiene una contraoferta pendiente' });
      return;
    }
    if ((quote as any).proposalId) {
      await Proposal.update({ status: 'pending', proposedPrice: total } as any, { where: { id: (quote as any).proposalId, status: 'rejected' } as any });
    }
    await quote.reload();
    if (quote.conversationId) {
      await _updateQuoteChatMessageStatus(quote.id, quote.conversationId, 'sent', { quoteTotal: total, counterOfferAmount: null });
      await _postQuoteChatMessage(quote, req.user.id, quote.conversationId, 'revised');
    }
    await Notification.create({
      recipientId: quote.recipientId,
      type: 'success',
      category: 'system',
      title: 'Aceptaron tu contraoferta',
      message: `${req.user.name} aceptó tu contraoferta de ${total.toLocaleString('es-AR')} ARS por "${quote.title}". Falta que aceptes y pagues.`,
      relatedModel: 'Quote',
      relatedId: quote.id,
      actionUrl: `/quotes/${quote.id}`,
      actionText: 'Ver cotización',
      sentVia: ['in_app'],
    });
    res.json({ success: true, message: 'Contraoferta aceptada: la cotización quedó con el nuevo total', data: quote });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/quotes/:id/pay – recipient pays the quote (no-job flow: total + comisión + procesamiento + IVA)
router.post('/:id/pay', protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const quote = await Quote.findByPk(req.params.id, {
      include: [
        { model: User, as: 'sender', attributes: ['id', 'name', 'email'] },
        { model: User, as: 'recipient', attributes: ['id', 'name', 'email'] },
      ],
    });

    if (!quote) {
      res.status(404).json({ success: false, message: 'Cotización no encontrada' });
      return;
    }

    const userId = req.user.id || req.user.id;

    if (quote.recipientId !== userId) {
      res.status(403).json({ success: false, message: 'Solo el destinatario puede pagar la cotización' });
      return;
    }

    if (!['sent', 'pending_payment'].includes(quote.status)) {
      res.status(400).json({ success: false, message: 'Esta cotización no está disponible para pago' });
      return;
    }

    // Si esa persona ya tiene un contrato vigente en el trabajo, se avisa antes de cobrar, pero el cliente puede pagar
    // igual si lo confirma (decisión del dueño, 2026-12-09: «dar una advertencia pero puede pagar de nuevo»). Pagar la
    // cotización no crea otro contrato: es un pago aparte a quien la envió. Sin `confirmarConContratoExistente` responde
    // 409 con `requiereConfirmacion` y no crea ningún pago.
    if (quote.jobId && req.body?.confirmarConContratoExistente !== true) {
      const yaContratado = await Contract.findOne({
        where: { jobId: quote.jobId, doerId: quote.senderId, status: { [Op.notIn]: ['cancelled', 'rejected'] } } as any,
        attributes: ['id'],
      });
      if (yaContratado) {
        res.status(409).json({
          success: false,
          code: 'CONTRATO_YA_EXISTE',
          requiereConfirmacion: true,
          message: 'Esta persona ya tiene un contrato en este trabajo. Si pagás esta cotización, es un pago aparte, además de lo que ya está en el contrato. ¿Querés pagarla igual?',
          contractId: String((yaContratado as any).id),
        });
        return;
      }
    }

    // La misma cuenta que el resto de los cobros (calculateCommission + splitFees).
    // Acá estaba escrita a mano: 8% con piso de $1.000, sin IVA ni costo de
    // procesamiento y sin respetar la beta, así que cobraba una tasa que no es la
    // vigente (10%, piso EUR 2 en pesos con la cotización de respaldo) y un total que no
    // coincidía con el de los demás flujos.
    if (!totalCobrable(quote.total)) {
      res.status(400).json({ success: false, code: 'COTIZACION_SIN_PRECIO', message: 'Esta cotización tiene un total de $0 y no se puede pagar. Pedile a quien te la envió que la corrija con un precio.' });
      return;
    }
    const baseAmount = Number(quote.total);
    const c = await calculateCommission(userId, baseAmount);
    const split = splitFees(baseAmount, c.commission, c.vat);
    const commission = c.commission;
    const totalWithCommission = split.clientPays;

    // El registro va primero: su id viaja en la metadata de la preferencia y es
    // lo que le permite al webhook encontrarlo.
    const { Payment } = await import('../models/sql/Payment.model.js');
    const payment = await Payment.create({
      payerId: userId,
      recipientId: quote.senderId,
      quoteId: quote.id,
      amount: totalWithCommission,
      currency: 'ARS',
      status: 'pending',
      paymentType: 'quote_payment',
      description: `Cotización: ${quote.title}`,
      platformFee: commission,
      platformFeePercentage: c.rate,
      isEscrow: false,
    } as any);

    const mercadoPagoService = (await import('../services/mercadopago.js')).default;
    const { config } = await import('../config/env.js');
    const orden = await mercadoPagoService.createPayment({
      amount: totalWithCommission,
      currency: 'ARS',
      description: `Cotización ${quote.quoteNumber}: ${quote.title}`,
      provider: 'mercadopago',
      metadata: {
        payment_id: payment.id,
        type: 'quote_payment',
        quote_id: quote.id,
      },
      successUrl: `${config.clientUrl}/quotes/${quote.id}?pago=ok`,
      cancelUrl: `${config.clientUrl}/quotes/${quote.id}?pago=cancelado`,
    });

    (payment as any).mercadoPagoPreferenceId = orden.providerPaymentId || orden.paymentId;
    await payment.save();

    // Mark quote as pending_payment
    await quote.update({ status: 'pending_payment' } as any);
    if (quote.conversationId) {
      await _updateQuoteChatMessageStatus(quote.id, quote.conversationId, 'pending_payment');
    }

    res.json({
      success: true,
      paymentUrl: orden.checkoutUrl,
      paymentId: payment.id,
      preferenceId: orden.providerPaymentId,
      totalWithCommission,
      commission,
      commissionRate: c.rate,
      vat: c.vat,
      processingCharge: split.processingCharge,
      processingVat: split.processingVat,
      baseAmount,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/quotes/:id/reject – recipient rejects the quote
router.post('/:id/reject', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { reason } = req.body;

    const quote = await Quote.findByPk(req.params.id, {
      include: [
        { model: User, as: 'sender', attributes: ['id', 'name', 'email'] },
        { model: User, as: 'recipient', attributes: ['id', 'name', 'email'] },
      ],
    });

    if (!quote) {
      res.status(404).json({ success: false, message: 'Cotización no encontrada' });
      return;
    }

    if (quote.recipientId !== req.user.id) {
      res.status(403).json({ success: false, message: 'Solo el destinatario puede rechazar la cotización' });
      return;
    }

    if (quote.status !== 'sent') {
      res.status(400).json({ success: false, message: 'Solo se pueden rechazar cotizaciones pendientes' });
      return;
    }

    await quote.update({ status: 'rejected', rejectionReason: reason || null });
    // Si la cotización era la postulación del trabajador, esa postulación queda rechazada: ya no figura como «postulado» y puede volver a postularse.
    if ((quote as any).proposalId) {
      await Proposal.update({ status: 'rejected' } as any, { where: { id: (quote as any).proposalId, status: 'pending' } as any });
    }

    // Update chat message metadata
    if (quote.conversationId) {
      await _updateQuoteChatMessageStatus(quote.id, quote.conversationId, 'rejected');
    }

    // Notify sender
    await Notification.create({
      recipientId: quote.senderId,
      type: 'warning',
      category: 'system',
      title: 'Cotización rechazada',
      message: reason
        ? `${req.user.name} rechazó tu cotización "${quote.title}": ${reason}`
        : `${req.user.name} rechazó tu cotización "${quote.title}"`,
      relatedModel: 'Quote',
      relatedId: quote.id,
      actionUrl: `/quotes/${quote.id}`,
      actionText: 'Ver cotización',
      sentVia: ['in_app'],
    });

    // La notificación llega en vivo sola: la engancha el modelo (services/avisosPorCambios.ts).

    res.json({ success: true, message: 'Cotización rechazada', data: quote });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// GET /api/quotes/:id/pdf – download PDF
router.get('/:id/pdf', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const quote = await Quote.findByPk(req.params.id, {
      include: [
        { model: User, as: 'sender', attributes: ['id', 'name', 'email', 'avatar'] },
        { model: User, as: 'recipient', attributes: ['id', 'name', 'email', 'avatar'] },
        { model: Job, as: 'job', attributes: ['id', 'title'] },
      ],
    });

    if (!quote) {
      res.status(404).json({ success: false, message: 'Cotización no encontrada' });
      return;
    }

    if (quote.senderId !== req.user.id && quote.recipientId !== req.user.id) {
      res.status(403).json({ success: false, message: 'Sin permiso' });
      return;
    }

    const pdfPath = await generateQuotePDF(quote);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${quote.quoteNumber}.pdf"`);
    res.sendFile(pdfPath);
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Helper: post a quote card as system message in chat
async function _postQuoteChatMessage(
  quote: Quote,
  senderId: string,
  conversationId: string,
  action: 'sent' | 'revised',
): Promise<void> {
  try {
    const verb = action === 'revised' ? 'revisó' : 'envió';
    const msgText = `${verb === 'envió' ? 'Nueva' : 'Cotización revisada'}||${quote.quoteNumber}: ${quote.title}||Total: $${Number(quote.total).toLocaleString('es-AR')} ARS`;

    const chatMsg = await ChatMessage.create({
      conversationId,
      senderId,
      message: msgText,
      type: 'system',
      metadata: {
        action: 'quote',
        quoteId: quote.id,
        quoteNumber: quote.quoteNumber,
        quoteTitle: quote.title,
        quoteTotal: Number(quote.total),
        quoteStatus: quote.status,
        quoteAction: action,
        jobId: quote.jobId || null,
      },
    });

    // Update conversation last message (individualHooks: false skips BeforeValidate on participants)
    await Conversation.update(
      { lastMessage: `Cotización: ${quote.title}`, lastMessageAt: new Date() },
      { where: { id: conversationId }, individualHooks: false },
    );

    // Broadcast via socket (include sender so client cards don't crash)
    const io = getIO();
    if (io) {
      const senderUser = await User.findByPk(senderId, { attributes: ['id', 'name', 'avatar'] });
      io.to(`conversation:${conversationId}`).emit('message:new', {
        ...chatMsg.toJSON(),
        sender: senderUser ? { id: senderUser.id, name: senderUser.name, avatar: senderUser.avatar } : null,
      });
    }
  } catch (err) {
    console.error('Error posting quote chat message:', err);
  }
}

// Helper: update metadata on existing quote chat messages for this quote
async function _updateQuoteChatMessageStatus(
  quoteId: string,
  conversationId: string,
  newStatus: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  try {
    const messages = await ChatMessage.findAll({
      where: { conversationId },
    });
    // Las dos partes se enteran aunque no tengan el chat abierto en esta conversación (cada una está en su sala personal).
    const cotizacion = await Quote.findByPk(quoteId, { attributes: ['senderId', 'recipientId'] });
    const salas = [`conversation:${conversationId}`];
    if (cotizacion) salas.push(`user:${cotizacion.senderId}`, `user:${cotizacion.recipientId}`);

    for (const msg of messages) {
      if (msg.metadata?.quoteId === quoteId) {
        const updatedMetadata = { ...msg.metadata, quoteStatus: newStatus, ...extra };
        await msg.update({ metadata: updatedMetadata });

        const io = getIO();
        if (io) {
          // `id` es lo que compara la pantalla del chat (antes solo viajaba `messageId` y el cambio nunca se aplicaba: la tarjeta quedaba «Pendiente» hasta recargar).
          io.to(salas).emit('message:updated', {
            id: msg.id,
            messageId: msg.id,
            conversationId,
            metadata: updatedMetadata,
          });
        }
      }
    }
  } catch (err) {
    console.error('Error updating quote chat message status:', err);
  }
}

export default router;
