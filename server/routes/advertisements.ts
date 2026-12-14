/**
 * Los avisos de quien anuncia: cargar, ver los propios, pagar, pausar y eliminar; y lo que se muestra al público. Qué se puede en cada situación sale de
 * `shared/publicidad/avisos.ts`. La promoción del perfil tiene sus rutas en `profilePromotion.ts`: acá solo se ven y se tocan los avisos de anunciantes.
 */
import express, { Request, Response } from 'express';
import { body, param, validationResult } from 'express-validator';
import { Op } from 'sequelize';
import { Advertisement } from '../models/sql/Advertisement.model.js';
import { Payment } from '../models/sql/Payment.model.js';
import advertisementService, { olvidarAvisosEnCache } from '../services/advertisementService.js';
import { avisarAvisoParaRevisar, conSuEstado } from '../services/publicidadPagada.js';
import { protect, requireEmailConfirmado } from '../middleware/auth.js';
import type { AuthRequest } from '../middleware/auth.js';
import sanitizer from '../utils/sanitizer.js';
import { logEvento } from '../utils/auditLog.js';
import { desglosePromocion } from '../../shared/pricing/promocionDePerfil.js';
import {
  AVISOS_SIN_PAGAR_MAXIMOS, EXPLICACION_PARA_QUIEN_ANUNCIA, FORMATOS_DE_AVISO, MESES_MAXIMOS, ROTULO_DEL_ESTADO, UNIDADES_DE_DURACION,
  DIAS_DE_LA_UNIDAD, accionesDeQuienAnuncia, etiquetaDeLaDuracion, maximoDeLaUnidad, mesesDelAviso, planDeDuracion, precioDeLaDuracion,
  type EstadoDelAviso, type FormatoDeAviso, type PlanDeDuracion, type UnidadDeDuracion,
} from '../../shared/publicidad/avisos.js';
import { fechaDelPedido } from '../../shared/fechas/zonaArgentina.js';

const router = express.Router();
const FORMATOS: string[] = [...FORMATOS_DE_AVISO];
const ROLES_QUE_VEN_AVISOS = ['owner', 'super_admin', 'admin', 'marketing'];
const diaEnArgentina = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });

/** Solo https (nunca javascript:, data: ni http sin cifrar) y sin datos de acceso dentro de la dirección. */
const direccionSegura = (campo: string) =>
  body(campo).trim().isURL({ protocols: ['https'], require_protocol: true, allow_underscores: true, disallow_auth: true }).withMessage('La dirección tiene que empezar con https://');
const titulo = () => body('title').trim().isLength({ min: 1, max: 100 }).withMessage('El título va de 1 a 100 letras');
const descripcion = () => body('description').trim().isLength({ min: 1, max: 500 }).withMessage('El texto va de 1 a 500 letras');

const createAdValidation = [
  titulo(),
  descripcion(),
  direccionSegura('imageUrl'),
  direccionSegura('targetUrl'),
  body('adType').isIn(FORMATOS).withMessage('Elegí un formato'),
  body('startDate').isISO8601().withMessage('Elegí desde cuándo').customSanitizer((v) => fechaDelPedido(v)),
  body('endDate').isISO8601().withMessage('Elegí por cuánto tiempo').customSanitizer((v) => fechaDelPedido(v, 'final')),
  body('placement').optional().isIn(['jobs_list', 'search_results', 'dashboard', 'all']),
];

const updateAdValidation = [
  titulo().optional(),
  descripcion().optional(),
  direccionSegura('imageUrl').optional(),
  direccionSegura('targetUrl').optional(),
];

const erroresDe = (req: Request, res: Response): boolean => {
  const errores = validationResult(req);
  if (errores.isEmpty()) return false;
  res.status(400).json({ success: false, message: errores.array().map((e: any) => e.msg).join('. '), errors: errores.array() });
  return true;
};

const falla = (res: Response, donde: string, error: unknown) => {
  console.error(`${donde}:`, error);
  res.status(500).json({ success: false, message: 'No se pudo completar. Probá de nuevo en unos minutos.' });
};

function duracionDeUnAviso(a: { startDate: Date | string; endDate: Date | string }) {
  const plan = planDeDuracion(a.startDate, a.endDate);
  return { unidad: plan.unidad, cantidad: plan.cantidad, dias: plan.dias, etiqueta: etiquetaDeLaDuracion(plan) };
}

/** Lo que ve quien anuncia de cada aviso suyo, con la situación de ahora y los botones que corresponden. */
function paraQuienAnuncia(a: any, estado: EstadoDelAviso) {
  return {
    id: a.id,
    title: a.title,
    description: a.description,
    imageUrl: a.imageUrl,
    targetUrl: a.targetUrl,
    adType: a.adType,
    startDate: a.startDate,
    endDate: a.endDate,
    meses: mesesDelAviso(a.startDate, a.endDate),
    // Cuánto dura lo comprado, dicho como se compró: «3 días», «2 semanas», «1 mes».
    duracion: duracionDeUnAviso(a),
    totalPrice: Number(a.totalPrice) || 0,
    impressions: Number(a.impressions) || 0,
    clicks: Number(a.clicks) || 0,
    ctr: Number(a.ctr) || 0,
    pagado: a.paymentStatus === 'paid',
    rejectionReason: a.rejectionReason || null,
    estado,
    rotulo: ROTULO_DEL_ESTADO[estado],
    explicacion: EXPLICACION_PARA_QUIEN_ANUNCIA[estado],
    acciones: accionesDeQuienAnuncia(a, estado),
  };
}

/** El aviso de quien pide, con su situación; null si no es suyo (o no es de un anunciante). */
async function miAviso(req: AuthRequest) {
  const aviso = await Advertisement.findOne({ where: { id: req.params.id, advertiserId: req.user!.id, adType: { [Op.in]: FORMATOS } } as any });
  if (!aviso) return null;
  const [{ estado }] = await conSuEstado([aviso]);
  return { aviso: aviso as any, estado, acciones: accionesDeQuienAnuncia(aviso as any, estado) };
}

const noEncontrado = (res: Response) => res.status(404).json({ success: false, message: 'No encontramos ese aviso' });
const noSePuede = (res: Response, estado: EstadoDelAviso) =>
  res.status(409).json({ success: false, code: 'ACCION_NO_DISPONIBLE', message: `El aviso está «${ROTULO_DEL_ESTADO[estado]}». ${EXPLICACION_PARA_QUIEN_ANUNCIA[estado]}` });

async function precioDe(adType: FormatoDeAviso, duracion: number | Pick<PlanDeDuracion, 'unidad' | 'cantidad'>) {
  const neto = await advertisementService.calculatePrice(adType, duracion, 0);
  return { neto, desglose: desglosePromocion(neto) };
}

/** El precio de lista de un formato, por mes, por semana y por día (el mes es lo más barato por día: `shared/publicidad/avisos.ts`). */
const preciosDeUnFormato = (precioDelMes: number) => ({
  pricePerMonth: precioDelMes,
  pricePerWeek: precioDeLaDuracion(precioDelMes, 'semana', 1),
  pricePerDay: precioDeLaDuracion(precioDelMes, 'dia', 1),
});

/**
 * GET /api/advertisements/pricing — los precios en pesos de hoy (por mes, por semana y por día) y, con formato y duración, lo que se va a pagar (con IVA y costo de procesamiento).
 * La duración se pide como `unidad` (dia | semana | mes) y `cantidad`; `durationMonths` sigue valiendo (= meses).
 */
router.get('/pricing', async (req: Request, res: Response) => {
  try {
    const adType = String(req.query.adType || '');
    const pidioDuracion = req.query.durationMonths !== undefined || req.query.unidad !== undefined || req.query.cantidad !== undefined;
    if (adType || pidioDuracion) {
      const unidad = (req.query.unidad !== undefined ? String(req.query.unidad) : 'mes') as UnidadDeDuracion;
      const cantidad = Number(req.query.cantidad ?? req.query.durationMonths);
      if (!FORMATOS.includes(adType) || !UNIDADES_DE_DURACION.includes(unidad) || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > maximoDeLaUnidad(unidad)) {
        res.status(400).json({
          success: false,
          message: `Elegí un formato y una duración: de 1 a ${maximoDeLaUnidad('dia')} días, de 1 a ${maximoDeLaUnidad('semana')} semanas o de 1 a ${MESES_MAXIMOS} meses`,
        });
        return;
      }
      const { neto, desglose } = await precioDe(adType as FormatoDeAviso, { unidad, cantidad });
      res.json({
        success: true,
        data: {
          adType, unidad, cantidad, dias: cantidad * DIAS_DE_LA_UNIDAD[unidad], etiqueta: etiquetaDeLaDuracion({ unidad, cantidad }),
          durationMonths: unidad === 'mes' ? cantidad : undefined, totalPrice: neto, desglose, currency: 'ARS',
        },
      });
      return;
    }
    const precios = await advertisementService.getPricingInfo();
    res.json({
      success: true,
      data: {
        basePricing: { model1: preciosDeUnFormato(precios.model1), model2: preciosDeUnFormato(precios.model2), model3: preciosDeUnFormato(precios.model3) },
        currency: precios.currency,
        usdRate: precios.usdRate,
      },
    });
  } catch (error) {
    falla(res, 'Error getting pricing', error);
  }
});

/** POST /api/advertisements — carga un aviso. Queda en revisión; se paga recién cuando el equipo lo aprueba. */
router.post('/', protect, requireEmailConfirmado, createAdValidation, async (req: AuthRequest, res: Response) => {
  try {
    if (erroresDe(req, res)) return;
    const inicio = req.body.startDate as Date;
    const fin = req.body.endDate as Date;
    if (diaEnArgentina(inicio) < diaEnArgentina(new Date())) {
      res.status(400).json({ success: false, message: 'La fecha de inicio es de hoy en adelante' });
      return;
    }
    if (fin.getTime() <= inicio.getTime() || mesesDelAviso(inicio, fin) > MESES_MAXIMOS) {
      res.status(400).json({ success: false, message: `El aviso dura de 1 día a ${MESES_MAXIMOS} meses` });
      return;
    }
    const sinPagar = await Advertisement.count({ where: { advertiserId: req.user!.id, adType: { [Op.in]: FORMATOS }, paymentStatus: 'pending', status: 'pending' } as any });
    if (sinPagar >= AVISOS_SIN_PAGAR_MAXIMOS) {
      res.status(409).json({ success: false, code: 'DEMASIADOS_AVISOS_SIN_PAGAR', message: `Tenés ${sinPagar} avisos sin pagar. Pagá o eliminá alguno antes de cargar otro.` });
      return;
    }
    // Lo comprado se lee del largo: 1 a 4 días, 7/14/21 días (semanas) o meses de 30 días (`planDeDuracion`).
    const plan = planDeDuracion(inicio, fin);
    const { neto } = await precioDe(req.body.adType, plan);
    const aviso = await Advertisement.create({
      advertiserId: req.user!.id,
      title: sanitizer.sanitizeInput(req.body.title),
      description: sanitizer.sanitizeInput(req.body.description),
      imageUrl: req.body.imageUrl,
      targetUrl: req.body.targetUrl,
      adType: req.body.adType,
      startDate: inicio,
      endDate: fin,
      placement: req.body.placement || 'all',
      // La prioridad la maneja el equipo desde el panel.
      priority: 0,
      // El precio de referencia de hoy; lo que se cobra se calcula al pagar con el dólar de ese día.
      totalPrice: neto,
      pricePerDay: Math.round(neto / plan.dias),
      status: 'pending',
      paymentStatus: 'pending',
    } as any);
    await avisarAvisoParaRevisar(aviso);
    res.status(201).json({ success: true, data: paraQuienAnuncia(aviso, 'en_revision'), message: 'Tu aviso quedó en revisión. Te avisamos cuando lo aprueben; recién ahí se paga.' });
  } catch (error) {
    falla(res, 'Error creating advertisement', error);
  }
});

/** GET /api/advertisements — mis avisos. */
router.get('/', protect, async (req: AuthRequest, res: Response) => {
  try {
    const pagina = Math.max(1, parseInt(String(req.query.page || '1')) || 1);
    const limite = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '50')) || 50));
    const where: any = { advertiserId: req.user!.id, adType: { [Op.in]: FORMATOS } };
    const { rows, count } = await Advertisement.findAndCountAll({ where, order: [['createdAt', 'DESC']], offset: (pagina - 1) * limite, limit: limite });
    const avisos = (await conSuEstado(rows)).map((x) => paraQuienAnuncia(x.aviso, x.estado));
    res.json({ success: true, data: { advertisements: avisos, pagination: { total: count, page: pagina, limit: limite, pages: Math.ceil(count / limite) } } });
  } catch (error) {
    falla(res, 'Error fetching advertisements', error);
  }
});

/** GET /api/advertisements/active — lo que se muestra al público (sin ningún dato de quien anuncia). */
router.get('/active', async (req: Request, res: Response) => {
  try {
    const ads = await advertisementService.getActiveAds(String(req.query.placement || 'jobs_list'));
    res.json({ success: true, data: ads });
  } catch (error) {
    falla(res, 'Error fetching active ads', error);
  }
});

/** GET /api/advertisements/stats/overview — mis totales. */
router.get('/stats/overview', protect, async (req: AuthRequest, res: Response) => {
  try {
    res.json({ success: true, data: await advertisementService.getAdvertiserStats(req.user!.id) });
  } catch (error) {
    falla(res, 'Error fetching stats', error);
  }
});

/** GET /api/advertisements/:id — solo quien anuncia o el equipo de publicidad. */
router.get('/:id', protect, [param('id').isUUID()], async (req: AuthRequest, res: Response) => {
  try {
    if (erroresDe(req, res)) return;
    const aviso: any = await Advertisement.findByPk(req.params.id);
    const esDelEquipo = ROLES_QUE_VEN_AVISOS.includes(String((req.user as any)?.adminRole));
    if (!aviso || (String(aviso.advertiserId) !== String(req.user!.id) && !esDelEquipo)) {
      noEncontrado(res);
      return;
    }
    const [{ estado }] = await conSuEstado([aviso]);
    res.json({ success: true, data: paraQuienAnuncia(aviso, estado) });
  } catch (error) {
    falla(res, 'Error fetching advertisement', error);
  }
});

/** PUT /api/advertisements/:id — solo mientras está en revisión (lo aprobado no se cambia). */
router.put('/:id', protect, [param('id').isUUID(), ...updateAdValidation], async (req: AuthRequest, res: Response) => {
  try {
    if (erroresDe(req, res)) return;
    const mio = await miAviso(req);
    if (!mio) return void noEncontrado(res);
    if (!mio.acciones.editar) return void noSePuede(res, mio.estado);
    const cambios: Record<string, unknown> = {};
    for (const campo of ['title', 'description'] as const) if (req.body[campo] !== undefined) cambios[campo] = sanitizer.sanitizeInput(req.body[campo]);
    for (const campo of ['imageUrl', 'targetUrl'] as const) if (req.body[campo] !== undefined) cambios[campo] = req.body[campo];
    // Condicionado a que siga sin aprobar: si el equipo lo aprobó en el medio, no se cambia lo que aprobó.
    const [n] = await Advertisement.update(cambios as any, { where: { id: mio.aviso.id, isApproved: false, paymentStatus: 'pending', status: 'pending' } as any });
    if (!n) return void res.status(409).json({ success: false, code: 'ACCION_NO_DISPONIBLE', message: 'El aviso cambió mientras lo editabas. Actualizá la página.' });
    await mio.aviso.reload();
    res.json({ success: true, data: paraQuienAnuncia(mio.aviso, mio.estado), message: 'Cambios guardados' });
  } catch (error) {
    falla(res, 'Error updating advertisement', error);
  }
});

/** POST /api/advertisements/:id/pay — paga un aviso aprobado con Mercado Pago. Se publica cuando el pago se confirma (`POST /api/payments/capture-order`). */
router.post('/:id/pay', protect, requireEmailConfirmado, [param('id').isUUID()], async (req: AuthRequest, res: Response) => {
  try {
    if (erroresDe(req, res)) return;
    const mio = await miAviso(req);
    if (!mio) return void noEncontrado(res);
    if (!mio.acciones.pagar) return void noSePuede(res, mio.estado);
    const plan = planDeDuracion(mio.aviso.startDate, mio.aviso.endDate);
    const meses = mesesDelAviso(mio.aviso.startDate, mio.aviso.endDate);
    // El monto lo calcula el servidor con el dólar de hoy: precio + IVA + costo de procesamiento con su IVA (T&C 7.16).
    const { neto, desglose } = await precioDe(mio.aviso.adType, plan);
    const concepto = `Publicidad en DOAPP: ${etiquetaDeLaDuracion(plan)}`;
    const mercadopagoService = (await import('../services/mercadopago.js')).default;
    const orden = await mercadopagoService.createPayment({
      amount: desglose.total,
      currency: 'ARS',
      description: concepto,
      provider: 'mercadopago',
      metadata: { userId: String(req.user!.id), paymentType: 'advertisement' },
      customerEmail: (req.user as any).email,
      successUrl: `${process.env.CLIENT_URL}/payment/success?type=advertisement`,
      cancelUrl: `${process.env.CLIENT_URL}/publicidad?pago=cancelado`,
    });
    const pago: any = await Payment.create({
      payerId: req.user!.id,
      recipientId: null,
      contractId: null,
      amount: desglose.total,
      currency: 'ARS',
      status: 'pending',
      paymentType: 'advertisement',
      paymentMethod: 'mercadopago',
      mercadopagoPreferenceId: orden.paymentId,
      description: `${concepto} («${mio.aviso.title}»)`.slice(0, 200),
      platformFee: 0,
      platformFeePercentage: 0,
      isEscrow: false,
      metadata: { advertisementIds: [String(mio.aviso.id)], meses, duracion: { unidad: plan.unidad, cantidad: plan.cantidad, dias: plan.dias }, neto: desglose.neto, iva: desglose.iva, procesamiento: desglose.procesamiento, ivaProcesamiento: desglose.ivaProcesamiento },
    } as any);
    await Advertisement.update({ paymentId: String(pago.id) } as any, { where: { id: mio.aviso.id, paymentStatus: 'pending' } as any });
    res.status(201).json({ success: true, message: 'Te llevamos a Mercado Pago para completar el pago.', data: { paymentUrl: orden.checkoutUrl, preferenceId: orden.paymentId, paymentId: pago.id, totalArs: desglose.total, neto, desglose, meses, duracion: duracionDeUnAviso(mio.aviso) } });
  } catch (error) {
    falla(res, 'Error paying advertisement', error);
  }
});

router.post('/:id/pause', protect, [param('id').isUUID()], async (req: AuthRequest, res: Response) => {
  try {
    if (erroresDe(req, res)) return;
    const mio = await miAviso(req);
    if (!mio) return void noEncontrado(res);
    if (!mio.acciones.pausar) return void noSePuede(res, mio.estado);
    await Advertisement.update({ status: 'paused' } as any, { where: { id: mio.aviso.id, status: 'active' } as any });
    olvidarAvisosEnCache();
    res.json({ success: true, message: 'Aviso en pausa' });
  } catch (error) {
    falla(res, 'Error pausing advertisement', error);
  }
});

router.post('/:id/resume', protect, [param('id').isUUID()], async (req: AuthRequest, res: Response) => {
  try {
    if (erroresDe(req, res)) return;
    const mio = await miAviso(req);
    if (!mio) return void noEncontrado(res);
    if (!mio.acciones.reanudar) return void noSePuede(res, mio.estado);
    await Advertisement.update({ status: 'active' } as any, { where: { id: mio.aviso.id, status: 'paused' } as any });
    olvidarAvisosEnCache();
    res.json({ success: true, message: 'Aviso publicado de nuevo' });
  } catch (error) {
    falla(res, 'Error resuming advertisement', error);
  }
});

router.post('/:id/impression', [param('id').isUUID()], async (req: Request, res: Response) => {
  try {
    if (erroresDe(req, res)) return;
    await advertisementService.recordImpression(req.params.id);
    res.json({ success: true });
  } catch (error) {
    falla(res, 'Error recording impression', error);
  }
});

router.post('/:id/click', [param('id').isUUID()], async (req: Request, res: Response) => {
  try {
    if (erroresDe(req, res)) return;
    await advertisementService.recordClick(req.params.id);
    res.json({ success: true });
  } catch (error) {
    falla(res, 'Error recording click', error);
  }
});

router.get('/:id/performance', protect, [param('id').isUUID()], async (req: AuthRequest, res: Response) => {
  try {
    if (erroresDe(req, res)) return;
    const mio = await miAviso(req);
    if (!mio) return void noEncontrado(res);
    res.json({ success: true, data: await advertisementService.getPerformanceReport(req.params.id) });
  } catch (error) {
    falla(res, 'Error fetching performance report', error);
  }
});

/** DELETE /api/advertisements/:id — solo lo que no se pagó. */
router.delete('/:id', protect, [param('id').isUUID()], async (req: AuthRequest, res: Response) => {
  try {
    if (erroresDe(req, res)) return;
    const mio = await miAviso(req);
    if (!mio) return void noEncontrado(res);
    if (!mio.acciones.eliminar) return void noSePuede(res, mio.estado);
    const borrados = await Advertisement.destroy({ where: { id: mio.aviso.id, paymentStatus: 'pending' } as any });
    if (!borrados) return void res.status(409).json({ success: false, code: 'ACCION_NO_DISPONIBLE', message: 'El aviso cambió. Actualizá la página.' });
    await logEvento({
      action: 'advertisement.deleted_by_advertiser', actor: `user:${req.user!.id}`, performedBy: String(req.user!.id), category: 'system', severity: 'low',
      description: `Quien anuncia eliminó su aviso sin pagar «${mio.aviso.title}».`, targetModel: 'Advertisement', targetId: String(mio.aviso.id),
      metadata: { pagoIniciado: mio.aviso.paymentId || null },
    });
    res.json({ success: true, message: 'Aviso eliminado' });
  } catch (error) {
    falla(res, 'Error deleting advertisement', error);
  }
});

export default router;
