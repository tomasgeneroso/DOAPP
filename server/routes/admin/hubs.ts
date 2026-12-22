import { Router, Response } from 'express';
import { protect, authorize, AuthRequest } from '../../middleware/auth.js';
import { pendientesDelAdmin } from '../../services/pendientesDeAdmin.js';

const router = Router();

/**
 * GET /api/admin/hubs/pendientes
 * Lo que el administrador tiene que hacer, de lo más urgente a lo menos y por tipo (retiros, publicaciones, disputas…). Cada rol ve solo lo suyo.
 *
 * Va ANTES de la protección general de abajo y con su propia autorización: esa deja afuera a `super_admin`, y abrirle de paso las rutas
 * financieras de este archivo no es el objetivo. La lista que cada rol recibe ya sale filtrada por el servicio.
 */
router.get('/pendientes', protect, authorize('owner', 'super_admin', 'admin', 'support'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const resultado = await pendientesDelAdmin(String(req.user.adminRole));
    res.json({ success: true, ...resultado });
  } catch (error: any) {
    console.error('[admin/hubs/pendientes]', error);
    res.status(500).json({ success: false, message: 'No se pudieron leer los pendientes.' });
  }
});

/**
 * POST /api/admin/hubs/identidad-a-revisar/unir
 * Une dos cuentas de la MISMA persona (doble ciudadanía o cuenta duplicada): `secundariaId` queda unificada con `principalId` (ver `services/unionDeCuentas.ts`).
 * Solo owner, super_admin y admin (soporte puede revisar casos, no unir). Va ANTES de la protección general de abajo por lo mismo que `/pendientes`:
 * esa deja afuera a `super_admin`. Si no se pueden unir (hay saldo, contratos o trabajos sin resolver) responde 409 con los motivos, uno por línea.
 */
router.post('/identidad-a-revisar/unir', protect, authorize('owner', 'super_admin', 'admin'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { unirCuentas, ErrorDeUnion } = await import('../../services/unionDeCuentas.js');
    try {
      const resultado = await unirCuentas({
        secundariaId: String(req.body?.secundariaId ?? ''),
        principalId: String(req.body?.principalId ?? ''),
        adminId: String(req.user.id),
        nota: req.body?.nota,
        confirmarMismaPersona: req.body?.confirmarMismaPersona === true,
      });
      res.json({ success: true, ...resultado });
    } catch (e: any) {
      if (e instanceof ErrorDeUnion) { res.status(e.estado).json({ success: false, message: e.message, motivos: e.motivos }); return; }
      throw e;
    }
  } catch (error: any) {
    console.error('[admin/hubs/identidad-a-revisar/unir]', error);
    res.status(500).json({ success: false, message: 'No se pudieron unir las cuentas.' });
  }
});

// super_admin también: el menú le muestra estas pantallas (Auditoría de saldos, Contracargos, Pendientes…) y antes entraba y le daba 403.
router.use(protect, authorize('admin', 'super_admin', 'owner', 'support'));

/**
 * HUB STRUCTURE (sin perder funciones, agrupando por contexto):
 *
 * 1. MODERATION HUB (/admin/hubs/moderation)
 *    - Disputes (open, in_review, awaiting_info)
 *    - Tickets (open, pending)
 *    - User Reports (banned, flagged content)
 *    - Quick actions: Ban user, Close ticket, Resolve dispute
 *
 * 2. FINANCIAL HUB (/admin/hubs/financial)
 *    - Payments (pending → verified → held_escrow → confirmed)
 *    - Withdrawals (pending → approved → processing → completed)
 *    - Balance (daily, transactions, summary)
 *    - Company Balance (revenue breakdown)
 *
 * 3. GROWTH HUB (/admin/hubs/growth)
 *    - Analytics (overview, users, contracts, tickets)
 *    - Marketing (campaigns, ads, referrals)
 *    - Search trends (top jobs, skills)
 *    - Blog/Content moderation
 *
 * 4. SETTINGS (unchanged routes, grouped)
 *    - Users management
 *    - Roles & Permissions
 *    - Security
 *    - Modules
 */

/**
 * GET /api/admin/hubs/moderation/overview
 * Dashboard rápido: disputas/tickets urgentes
 */
router.get('/moderation/overview', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { Dispute } = await import('../../models/sql/Dispute.model.js');
    const { Ticket } = await import('../../models/sql/Ticket.model.js');

    const [disputes, tickets] = await Promise.all([
      Dispute.findAll({ where: { status: ['open', 'in_review', 'awaiting_info'] }, limit: 10 }),
      Ticket.findAll({ where: { status: ['open', 'pending'] }, limit: 10 }),
    ]);

    res.json({
      success: true,
      moderation: {
        disputeCount: disputes.length,
        ticketCount: tickets.length,
        disputes: disputes.map((d: any) => ({
          id: d.id,
          status: d.status,
          createdAt: d.createdAt,
          category: d.category,
        })),
        tickets: tickets.map((t: any) => ({
          id: t.id,
          status: t.status,
          createdAt: t.createdAt,
          category: t.category,
        })),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/admin/hubs/financial/overview
 * Dashboard rápido: pagos, retiros, balance
 */
router.get('/financial/overview', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { Payment, RESOLVED_PAYMENT_STATUSES } = await import('../../models/sql/Payment.model.js');
    const { WithdrawalRequest } = await import('../../models/sql/WithdrawalRequest.model.js');
    const { Op, literal } = await import('sequelize');
    const { SQL_ES_UN_INTENTO_ANIDADO, SQL_SIN_SENAL_DE_DINERO } = await import('../../../shared/pagos/intentosDePago.js');
    let Dispute: any = null;
    try { Dispute = (await import('../../models/sql/Dispute.model.js')).Dispute; } catch { /* optional */ }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const { Contract } = await import('../../models/sql/Contract.model.js');

    const [
      paymentsToVerify,
      withdrawalsToProcess,
      workerPayoutsPending,
      openDisputes,
      totalRevenue,
      todayRevenue,
      escrowHeld,
      pendingWithdrawalsAmount,
      // Contracargos abiertos y retenciones por fraude. Van primero en la
      // respuesta porque son lo único de este panel que tiene reloj: un
      // contracargo vence, y vencido no se puede hacer nada.
      contracargosAbiertos,
      montoEnContracargo,
      retencionesPorFraude,
    ] = await Promise.all([
      // Same rule as the Pendiente Verificacion tab, or the badge and the
      // list it points at report different numbers.
      // Tampoco los intentos anidados bajo otro pago (se tocó «Pagar» varias veces): la lista no los muestra sueltos y acá contaban como pendientes.
      Payment.count({ where: { status: { [Op.notIn]: RESOLVED_PAYMENT_STATUSES }, [Op.and]: [literal(`NOT ${SQL_ES_UN_INTENTO_ANIDADO}`), literal(`NOT ${SQL_SIN_SENAL_DE_DINERO}`)] } as any }),
      WithdrawalRequest.count({ where: { status: { [Op.in]: ['pending', 'approved', 'processing'] } } }),
      // Con un pago propio «confirmado para pagar» más los contratos que respalda el pago de la publicación (services/pagosAlTrabajador.ts): el mismo número que la lista.
      (async () => (await Payment.count({ where: { status: 'confirmed_for_payout' } })) + (await (await import('../../services/pagosAlTrabajador.js')).respaldadosPorLaPublicacion()).length)(),
      Dispute ? Dispute.count({ where: { status: { [Op.in]: ['open', 'in_review', 'awaiting_info'] } } }) : Promise.resolve(0),
      Payment.sum('amount', { where: { status: 'completed' } }),
      Payment.sum('amount', { where: { status: 'completed', createdAt: { [Op.gte]: startOfToday } } }),
      Payment.sum('amount', { where: { status: 'held_escrow' } }),
      WithdrawalRequest.sum('amount', { where: { status: { [Op.in]: ['pending', 'approved', 'processing'] } } }),
      Payment.count({ where: { status: 'disputed' } }),
      Payment.sum('amount', { where: { status: 'disputed' } }),
      Contract.count({
        where: { fraudHoldAt: { [Op.ne]: null }, fraudHoldClearedAt: { [Op.is]: null } } as any,
      }),
    ]);

    res.json({
      success: true,
      /**
       * Lo urgente va aparte del resto, no mezclado entre los contadores.
       *
       * Un pago por verificar espera; un contracargo, no. MercadoPago da una
       * fecha límite para presentar el descargo y vencida no hay nada que
       * hacer: se pierde el dinero aunque el trabajo se haya hecho y aunque la
       * evidencia esté completa.
       *
       * Por eso sale como bloque propio y con `hayUrgente`, para que la
       * interfaz pueda mostrarlo arriba de todo en vez de dejarlo como un
       * número más entre ocho.
       */
      urgente: {
        hayUrgente: contracargosAbiertos > 0 || retencionesPorFraude > 0,
        contracargosAbiertos,
        montoEnContracargoARS: montoEnContracargo || 0,
        retencionesPorFraude,
      },
      financial: {
        contracargosAbiertos,
        retencionesPorFraude,
        // Bandeja de pendientes (counts)
        paymentsToVerify,
        withdrawalsToProcess,
        workerPayoutsPending,
        openDisputes,
        // KPIs (amounts)
        totalRevenueARS: totalRevenue || 0,
        todayRevenue: todayRevenue || 0,
        escrowHeldARS: escrowHeld || 0,
        pendingWithdrawalsARS: pendingWithdrawalsAmount || 0,
        // Back-compat
        pendingPayments: paymentsToVerify,
        pendingWithdrawals: withdrawalsToProcess,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/admin/hubs/financial/mercadopago
 * Lo que Mercado Pago todavía tiene que liquidarle a DOAPP: la suma de lo que acredita (neto, ya descontada su tarifa) de los pagos cobrados
 * cuya fecha de liberación no llegó, por día. Es lo que el panel de Mercado Pago llama «a liquidar»: hasta ahora este dashboard no lo mostraba
 * porque el pago no guardaba ni el neto ni la fecha.
 */
router.get('/financial/mercadopago', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { sequelize } = await import('../../config/database.js');
    const { QueryTypes } = await import('sequelize');
    const base = `FROM payments
        WHERE mercadopago_payment_id IS NOT NULL
          AND money_release_date > now()
          AND status NOT IN ('pending', 'processing', 'failed', 'cancelled', 'refunded')`;
    const [total] = (await sequelize.query(
      `SELECT COALESCE(SUM(net_received_amount), 0)::float AS monto, COUNT(*)::int AS pagos,
              COUNT(*) FILTER (WHERE net_received_amount IS NULL)::int AS sin_neto, MIN(money_release_date) AS proxima ${base}`,
      { type: QueryTypes.SELECT },
    )) as Array<{ monto: number; pagos: number; sin_neto: number; proxima: Date | null }>;
    const porDia = (await sequelize.query(
      `SELECT to_char(money_release_date AT TIME ZONE 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD') AS dia,
              COALESCE(SUM(net_received_amount), 0)::float AS monto, COUNT(*)::int AS pagos ${base}
        GROUP BY 1 ORDER BY 1 LIMIT 12`,
      { type: QueryTypes.SELECT },
    )) as Array<{ dia: string; monto: number; pagos: number }>;
    res.json({
      success: true,
      mercadopago: {
        porLiquidarARS: Math.round((total?.monto || 0) * 100) / 100,
        pagosPorLiquidar: total?.pagos || 0,
        pagosSinNeto: total?.sin_neto || 0,
        proximaLiberacion: total?.proxima ?? null,
        porDia: porDia.map((d) => ({ dia: d.dia, montoARS: Math.round(d.monto * 100) / 100, pagos: d.pagos })),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/admin/hubs/growth/overview
 * Dashboard rápido: usuarios, contratos, tendencias
 */
/**
 * GET /api/admin/hubs/chargebacks
 * Los contracargos y retenciones abiertos, ordenados por urgencia.
 *
 * Es el único panel de la plataforma donde el orden lo decide un vencimiento y
 * no una fecha de creación. Un contracargo que vence mañana va arriba de uno
 * que entró antes pero vence la semana que viene: lo que importa no es hace
 * cuánto llegó, es cuánto queda.
 */
/**
 * GET /admin/hubs/usuarios-marcados
 * Usuarios con proporción alta de disputas, contracargos o cancelaciones sobre
 * sus contratos. No bloquea nada: es la lista que una persona mira antes de
 * resolver la próxima disputa o devolución de ese usuario.
 */
router.get('/usuarios-marcados', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { usuariosMarcados, UMBRALES } = await import('../../services/abuseDetector.js');
    const ventana = Math.min(Math.max(Number(req.query.dias) || 90, 30), 365);
    const perfiles = await usuariosMarcados(ventana);
    res.json({ success: true, data: perfiles, umbrales: UMBRALES, ventanaDias: ventana });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /admin/hubs/identidad-a-revisar
 * Cuentas que verificaron con Didit un DNI que ya usa OTRA cuenta (no se cambió nada: falla cerrada). Es la lista de trabajo del
 * evento KYC_DNI_EN_USO. `?revisados=1` suma las ya revisadas.
 */
router.get('/identidad-a-revisar', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { listarConflictosDeDni } = await import('../../services/identidadAReviser.js');
    const data = await listarConflictosDeDni({ incluirRevisados: req.query.revisados === '1' });
    res.json({ success: true, data, pendientes: data.filter((c: any) => c.estado === 'pendiente').length });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/** POST /admin/hubs/identidad-a-revisar/:userId/revisar — da por revisado el choque; la nota (10+ caracteres) queda en el registro. */
router.post('/identidad-a-revisar/:userId/revisar', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { marcarConflictoRevisado, ErrorDeRevision } = await import('../../services/identidadAReviser.js');
    try {
      // `tipo` y `otraCuentaId` distinguen un DNI repetido de una posible cuenta duplicada (misma persona con otro documento).
      await marcarConflictoRevisado(String(req.params.userId), String(req.user.id), req.body?.nota, {
        tipo: req.body?.tipo === 'misma_persona' ? 'misma_persona' : 'dni_repetido',
        otraCuentaId: typeof req.body?.otraCuentaId === 'string' ? req.body.otraCuentaId : undefined,
      });
    } catch (e: any) {
      if (e instanceof ErrorDeRevision) { res.status(e.estado).json({ success: false, message: e.message }); return; }
      throw e;
    }
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/** GET /admin/hubs/usuarios-marcados/:userId — el perfil de uno, marcado o no. */
router.get('/usuarios-marcados/:userId', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { perfilDeAbuso, UMBRALES } = await import('../../services/abuseDetector.js');
    const ventana = Math.min(Math.max(Number(req.query.dias) || 90, 30), 365);
    const perfil = await perfilDeAbuso(String(req.params.userId), ventana);
    if (!perfil) { res.status(404).json({ success: false, message: 'Usuario no encontrado' }); return; }
    res.json({ success: true, data: perfil, umbrales: UMBRALES });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /admin/hubs/historial/:userId — el expediente de un usuario: contratos,
 * disputas (y a favor de quién terminaron), cancelaciones, contracargos, plata
 * movida, y la serie por mes para ver el patrón de un vistazo.
 */
router.get('/historial/:userId', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { historialDeUsuario } = await import('../../services/historialUsuario.js');
    const meses = Math.min(Math.max(Number(req.query.meses) || 12, 3), 24);
    const historial = await historialDeUsuario(String(req.params.userId), meses);
    if (!historial) { res.status(404).json({ success: false, message: 'Usuario no encontrado' }); return; }
    res.json({ success: true, data: historial });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /admin/hubs/auditoria-saldos — los invariantes del dinero, con cada
 * lugar donde no cierran. No arregla nada: lista para que una persona mire.
 */
router.get('/auditoria-saldos', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { auditarSaldos } = await import('../../services/auditoriaSaldos.js');
    const r = await auditarSaldos();
    res.json({ success: true, data: r });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * Devoluciones duplicadas (invariante 9): una publicación que devolvió su plata al saldo más de una vez por el mismo pago. Antes se corregían
 * solo con `server/scripts/corregirDobleDevolucion.ts`; el dueño pidió poder hacerlo desde el panel (2026-12-21), solo owner y admin.
 *
 * GET: la lista, como vista previa (no toca nada).
 * POST /corregir { jobId, pagoId }: corrige ESA publicación: deja la primera devolución y descuenta el excedente con un asiento de ajuste,
 * una sola vez aunque se pida dos veces a la vez; queda en la auditoría con quién lo hizo.
 */
const soloOwnerYAdmin = authorize('owner', 'admin');

router.get('/devoluciones-duplicadas', soloOwnerYAdmin, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { corregirDobleDevolucion } = await import('../../services/correccionDeDevoluciones.js');
    res.json({ success: true, data: await corregirDobleDevolucion(false, () => {}) });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/devoluciones-duplicadas/corregir', soloOwnerYAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const jobId = String(req.body?.jobId || '');
    const pagoId = req.body?.pagoId ? String(req.body.pagoId) : null;
    if (!jobId) { res.status(400).json({ success: false, message: 'Falta la publicación' }); return; }
    const { corregirDobleDevolucion } = await import('../../services/correccionDeDevoluciones.js');
    const [r] = await corregirDobleDevolucion(true, () => {}, { jobId, pagoId, actorId: String(req.user!.id) });
    if (!r) { res.status(404).json({ success: false, message: 'Esa publicación no tiene una devolución duplicada de ese pago' }); return; }
    if (r.estado === 'ya_corregida') { res.status(409).json({ success: false, estado: r.estado, message: 'Ya estaba corregida: no se descontó otra vez', data: r }); return; }
    if (r.estado === 'no_se_pudo') {
      res.status(409).json({ success: false, estado: r.estado, message: `No se pudo descontar: ${r.motivo}. Hay que resolverlo a mano.`, data: r });
      return;
    }
    const { logAudit } = await import('../../utils/auditLog.js');
    await logAudit({
      req, action: 'balance.correccion_doble_devolucion', category: 'payment', severity: 'high',
      description: `Corrigió la devolución duplicada de "${r.titulo}": descontó $${r.excedente.toLocaleString('es-AR')} del saldo de ${r.email}`,
      targetModel: 'Job', targetId: r.jobId, targetIdentifier: r.titulo || undefined,
      metadata: { pagoId: r.pagoId, excedente: r.excedente, userId: r.userId, devoluciones: r.devoluciones },
    });
    res.json({ success: true, estado: r.estado, data: r });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/chargebacks', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { Payment } = await import('../../models/sql/Payment.model.js');
    const { Contract } = await import('../../models/sql/Contract.model.js');
    const { AuditLog } = await import('../../models/sql/AuditLog.model.js');
    const { leerMetadata } = await import('../../utils/auditLog.js');
    const { Op } = await import('sequelize');

    const pagos = await Payment.findAll({
      where: { status: 'disputed' },
      order: [['updatedAt', 'DESC']],
      limit: 200,
    });

    // La fecha límite la guardó el webhook en el asiento del contracargo: es
    // el único lugar donde vive, porque MercadoPago la da por caso y no por pago.
    const asientos = await AuditLog.findAll({
      where: { action: { [Op.in]: ['CHARGEBACK_RECEIVED', 'FRAUD_ALERT_RECEIVED'] } } as any,
      order: [['createdAt', 'DESC']],
      limit: 500,
    });

    const infoPorPago = new Map<string, any>();
    for (const a of asientos as any[]) {
      const m = leerMetadata(a) || {};
      const idPago = m.paymentId ? String(m.paymentId) : null;
      // Se queda con el más reciente de cada pago: los asientos vienen
      // ordenados, así que el primero que aparece es el que vale.
      if (idPago && !infoPorPago.has(idPago)) {
        infoPorPago.set(idPago, {
          fechaLimite: m.fechaLimite || null,
          idExterno: m.idExterno || null,
          tipo: m.tipo || null,
          recibidoEl: a.createdAt,
        });
      }
    }

    const ahora = Date.now();

    /**
     * Cuantos contracargos generó cada cliente, contando los ya cerrados.
     *
     * Un contracargo aislado no dice nada: puede ser un cargo que no reconoció,
     * una tarjeta robada de verdad, un familiar que compró con su tarjeta.
     * Banear a alguien por uno solo sería castigar a víctimas de fraude.
     *
     * Dos o más ya es un patrón, y ahí hay que mirar a la persona y no sólo el
     * caso. El "amigo del contracargo" existe: contrata, recibe el servicio y
     * después desconoce el cargo. Cada vuelta le sale gratis y a la plataforma
     * le cuesta el importe completo más la pasarela.
     *
     * Se cuenta desde el registro de auditoría y no desde los pagos en disputa,
     * porque el pago vuelve a 'completed' cuando se gana el caso: los cerrados
     * desaparecerían justo cuando son la mitad de la historia.
     */
    const asientosContracargo = await AuditLog.findAll({
      where: { action: 'CHARGEBACK_RECEIVED' } as any,
      limit: 2000,
    });

    const historial = new Map<string, number>();
    for (const a of asientosContracargo as any[]) {
      const m = leerMetadata(a) || {};
      const idUsuario = m.userId ? String(m.userId) : null;
      if (idUsuario) historial.set(idUsuario, (historial.get(idUsuario) || 0) + 1);
    }

    const filas = pagos.map((p: any) => {
      const info = infoPorPago.get(String(p.id)) || {};
      const limite = info.fechaLimite ? new Date(info.fechaLimite) : null;
      const horasRestantes = limite
        ? Math.round((limite.getTime() - ahora) / 3_600_000)
        : null;

      return {
        paymentId: p.id,
        contractId: p.contractId,
        monto: Number(p.amount) || 0,
        moneda: p.currency || 'ARS',
        idPagoMercadoPago: p.mercadopagoPaymentId,
        idContracargo: info.idExterno || null,
        tipo: info.tipo || 'contracargo',
        recibidoEl: info.recibidoEl || p.updatedAt,
        fechaLimite: info.fechaLimite || null,
        horasRestantes,
        // Sin fecha conocida se trata como urgente: no saber cuánto queda es
        // peor que saber que queda poco.
        vencido: horasRestantes !== null && horasRestantes <= 0,
        urgente: horasRestantes === null || horasRestantes <= 48,
        evidencia: p.contractId ? `/api/contracts/${p.contractId}/evidence?format=pdf` : null,
        // Quién lo generó y cuántos lleva. Uno solo no dice nada; dos o más es
        // un patrón que hay que mirar antes de que siga.
        clienteId: p.payerId || null,
        contracargosDelCliente: p.payerId ? historial.get(String(p.payerId)) || 1 : 1,
        reincidente: p.payerId ? (historial.get(String(p.payerId)) || 1) >= 2 : false,
      };
    });

    // Primero lo que vence antes. Lo que no tiene fecha va al frente porque
    // hay que averiguarla antes de que sea tarde.
    filas.sort((a, b) => {
      if (a.horasRestantes === null) return -1;
      if (b.horasRestantes === null) return 1;
      return a.horasRestantes - b.horasRestantes;
    });

    const retenciones = await Contract.findAll({
      where: { fraudHoldAt: { [Op.ne]: null }, fraudHoldClearedAt: { [Op.is]: null } } as any,
      order: [['fraudHoldAt', 'ASC']],
      limit: 100,
    });

    res.json({
      success: true,
      contracargos: filas,
      retencionesPorFraude: retenciones.map((c: any) => ({
        contractId: c.id,
        monto: Number(c.price) || 0,
        retenidoEl: c.fraudHoldAt,
        motivo: c.fraudHoldReason,
      })),
      resumen: {
        total: filas.length,
        urgentes: filas.filter((f) => f.urgente && !f.vencido).length,
        vencidos: filas.filter((f) => f.vencido).length,
        montoTotal: filas.reduce((t, f) => t + f.monto, 0),
        reincidentes: filas.filter((f) => f.reincidente).length,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/admin/hubs/chargebacks/:paymentId/submit
 * Arma el expediente y lo presenta ante MercadoPago.
 *
 * Todo lo mecánico está automatizado: armar el PDF, encontrar el caso, subir el
 * archivo, dejar el asiento. Lo único que no se automatiza es la decisión de
 * presentarlo, y eso es deliberado.
 *
 * Presentar un descargo es una afirmación ante un banco de que el servicio se
 * prestó. Si el expediente está flojo o el cliente tiene razón, mandarlo igual
 * no sólo pierde el caso: deja registrado que sostuviste algo que no podías
 * sostener. Un humano tiene que mirarlo antes, y por eso se pide que confirme
 * el número de mensajes revisados; sin ese dato es un clic reflejo.
 */
router.post('/chargebacks/:paymentId/submit', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { idContracargo, mensajes, revisado } = req.body as {
      idContracargo?: string;
      mensajes?: string[];
      revisado?: boolean;
    };

    if (revisado !== true) {
      res.status(400).json({
        success: false,
        message:
          'Revisá el expediente antes de presentarlo y mandá `revisado: true`. ' +
          'Un descargo es una afirmación ante un banco de que el servicio se prestó.',
      });
      return;
    }

    if (!idContracargo) {
      res.status(400).json({
        success: false,
        message: 'Falta el id del contracargo en MercadoPago.',
      });
      return;
    }

    const { Payment } = await import('../../models/sql/Payment.model.js');
    const { buildContractEvidence, evidenceToPdf } = await import(
      '../../services/contractEvidence.js'
    );
    const { logMoneyEvent } = await import('../../utils/auditLog.js');

    const pago = await Payment.findByPk(req.params.paymentId);
    if (!pago) {
      res.status(404).json({ success: false, message: 'Pago no encontrado' });
      return;
    }
    if (!pago.contractId) {
      res.status(400).json({
        success: false,
        message: 'Este pago no tiene contrato asociado, así que no hay expediente que presentar.',
      });
      return;
    }

    const evidencia = await buildContractEvidence(String(pago.contractId));
    if (!evidencia) {
      res.status(404).json({ success: false, message: 'No se pudo armar el expediente' });
      return;
    }

    const pdf = await evidenceToPdf(evidencia, { mensajesAdicionales: mensajes || [] });

    // El límite es de MercadoPago, no nuestro. Enterarse acá es mucho mejor que
    // que lo rechacen después de haber dado el caso por presentado.
    const LIMITE = 10 * 1024 * 1024;
    if (pdf.length > LIMITE) {
      res.status(400).json({
        success: false,
        message:
          `El expediente pesa ${(pdf.length / 1048576).toFixed(1)} MB y MercadoPago acepta hasta 10 MB. ` +
          'Reducí los mensajes adicionales que pediste.',
      });
      return;
    }

    const formulario = new FormData();
    formulario.append(
      'files[]',
      new Blob([new Uint8Array(pdf)], { type: 'application/pdf' }),
      `expediente-${String(pago.contractId).slice(0, 8)}.pdf`,
    );

    const r = await fetch(
      `https://api.mercadopago.com/v1/chargebacks/${idContracargo}/documentation`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.MERCADOPAGO_ACCESS_TOKEN}` },
        body: formulario,
      },
    );

    const respuesta = await r.text();

    // El resultado se asienta salga bien o mal. Un envío fallido que no queda
    // registrado es peor que no haberlo intentado: alguien va a creer que el
    // descargo está presentado y va a dejar correr el plazo.
    await logMoneyEvent({
      action: r.ok ? 'CHARGEBACK_DEFENSE_SUBMITTED' : 'CHARGEBACK_DEFENSE_FAILED',
      actor: `admin:${req.user.id}`,
      severity: 'critical',
      description: r.ok
        ? `Se presentó el descargo del contracargo ${idContracargo} ante MercadoPago.`
        : `Falló la presentación del descargo ${idContracargo}: ${respuesta.slice(0, 300)}`,
      contractId: String(pago.contractId),
      paymentId: String(pago.id),
      monto: Number(pago.amount),
      metadata: {
        idContracargo,
        bytesPdf: pdf.length,
        mensajesAdicionales: mensajes || [],
        estadoHttp: r.status,
        respuesta: respuesta.slice(0, 2000),
        adminId: req.user.id,
      },
    });

    if (!r.ok) {
      res.status(502).json({
        success: false,
        message: `MercadoPago rechazó la presentación (${r.status}). Quedó registrado el intento.`,
        detalle: respuesta.slice(0, 500),
      });
      return;
    }

    res.json({
      success: true,
      message: 'Descargo presentado. Quedó asentado con fecha y contenido.',
      bytesPdf: pdf.length,
    });
  } catch (error: any) {
    console.error('Error presentando el descargo:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/growth/overview', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { User } = await import('../../models/sql/User.model.js');
    const { Contract } = await import('../../models/sql/Contract.model.js');
    const { Job } = await import('../../models/sql/Job.model.js');

    const [userCount, contractCount, jobCount] = await Promise.all([
      User.count(),
      Contract.count({ where: { status: 'completed' } }),
      Job.count({ where: { status: 'open' } }),
    ]);

    res.json({
      success: true,
      growth: {
        totalUsers: userCount,
        completedContracts: contractCount,
        openJobs: jobCount,
        thisMonthSignups: 0, // TODO: calculate
        conversionRate: contractCount > 0 ? ((contractCount / jobCount) * 100).toFixed(1) : 0,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/admin/hubs/structure
 * Devuelve la estructura de rutas para renderizar sidebar dinámicamente
 */
router.get('/structure', (_req: AuthRequest, res: Response): void => {
  const structure = {
    hubs: [
      {
        id: 'moderation',
        label: '🚨 Moderation Hub',
        icon: 'AlertTriangle',
        sections: [
          { path: '/admin/disputes', label: 'Disputes', icon: 'AlertCircle' },
          { path: '/admin/tickets', label: 'Tickets', icon: 'MessageSquare' },
          // Original routes, just grouped
        ],
      },
      {
        id: 'financial',
        label: '💰 Financial Hub',
        icon: 'DollarSign',
        sections: [
          { path: '/admin/payments', label: 'Payments', icon: 'CreditCard' },
          { path: '/admin/withdrawals', label: 'Withdrawals', icon: 'Send' },
          { path: '/admin/company-balance', label: 'Company Balance', icon: 'TrendingUp' },
          { path: '/admin/financial-transactions', label: 'Transactions', icon: 'Activity' },
        ],
      },
      {
        id: 'growth',
        label: '📈 Growth Hub',
        icon: 'TrendingUp',
        sections: [
          { path: '/admin/analytics', label: 'Analytics', icon: 'BarChart3' },
          { path: '/admin/marketing', label: 'Marketing', icon: 'Zap' },
          { path: '/admin/blogs', label: 'Content', icon: 'FileText' },
        ],
      },
    ],
    settings: [
      { path: '/admin/users', label: 'Users', icon: 'Users' },
      { path: '/admin/roles', label: 'Roles & Permissions', icon: 'Shield' },
      { path: '/admin/security', label: 'Security', icon: 'Lock' },
      { path: '/admin/modules', label: 'Modules', icon: 'Sliders' },
    ],
  };

  res.json({ success: true, structure });
});

export default router;
