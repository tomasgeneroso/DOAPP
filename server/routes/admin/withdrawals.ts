import express, { Response } from "express";
import { avisarEnDoapp } from '../../services/avisarPorTodosLados.js';
import { protect, AuthRequest } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/permissions.js";
import { WithdrawalRequest } from "../../models/sql/WithdrawalRequest.model.js";
import { User } from "../../models/sql/User.model.js";
import { BalanceTransaction } from "../../models/sql/BalanceTransaction.model.js";
import emailService from "../../services/email.js";
import fcmService from "../../services/fcm.js";
import { Op, cast, col, where as sqlWhere } from 'sequelize';

/** ILIKE against a column that is not text: uuid, numeric, jsonb. */
const asText = (column: string, matcher: any) => sqlWhere(cast(col(column), 'text'), matcher);
import { generateWithdrawalReceipt } from "../../services/invoiceService.js";
import { logAudit } from "../../utils/auditLog.js";
import { respuestaDeErrorDeDinero, ErrorDeDinero } from "../../services/controlesDeDinero.js";
import { retiroEsperaAlDueno, ENFRIAMIENTO_CBU_HORAS } from "../../services/paymentSafeguards.js";
import { decryptCBU } from "../../utils/encryption.js";
import { TOPE_DIARIO_RETIRO_USUARIO_ARS } from "../../../shared/constants/topesDeDinero.js";

const router = express.Router();

/**
 * Un retiro que supera el tope diario del usuario espera al DUEÑO: ningún otro rol de administración lo aprueba, lo procesa ni lo completa.
 * Cuando el dueño actúa sobre él, queda anotado quién y cuándo (`metadata.aprobadoPorDueno`) y recién ahí sigue el circuito normal.
 * Devuelve true si frenó el pedido (y ya contestó).
 */
async function frenarSiEsperaAlDueno(withdrawal: any, req: AuthRequest, res: Response): Promise<boolean> {
  if (!retiroEsperaAlDueno(withdrawal.metadata)) return false;
  const rol = String((req.user as any).adminRole || req.user.role || '');
  if (rol !== 'owner') {
    const r = respuestaDeErrorDeDinero(
      new ErrorDeDinero(
        'RETIRO-REQUIERE-DUENO',
        `retiro ${withdrawal.id} por $${Number(withdrawal.amount).toLocaleString('es-AR')}: el usuario ya pidió $${Number(withdrawal.metadata?.retiradoHoy || 0).toLocaleString('es-AR')} hoy y el tope diario es $${TOPE_DIARIO_RETIRO_USUARIO_ARS.toLocaleString('es-AR')}`,
      ),
      true,
    )!;
    res.status(403).json(r.body);
    return true;
  }
  await withdrawal.update({ metadata: { ...(withdrawal.metadata || {}), aprobadoPorDueno: { by: String(req.user.id), at: new Date().toISOString() } } });
  return false;
}

/**
 * Un retiro a una cuenta que NO es la del perfil espera el enfriamiento (ENFRIAMIENTO_CBU_HORAS desde el pedido): nadie lo aprueba, lo procesa ni lo
 * completa antes. Rechazarlo sí se puede en cualquier momento. Devuelve true si frenó el pedido (y ya contestó).
 */
function frenarSiEsperaElEnfriamiento(withdrawal: any, res: Response): boolean {
  const hasta = withdrawal.metadata?.noSeProcesaAntesDe ? new Date(withdrawal.metadata.noSeProcesaAntesDe) : null;
  if (!hasta || Number.isNaN(hasta.getTime()) || hasta.getTime() <= Date.now()) return false;
  res.status(403).json({
    success: false,
    code: 'WITHDRAWAL_NEW_DESTINATION_COOLDOWN',
    message:
      `Este retiro va a una cuenta que no es la del perfil del usuario: por seguridad no se puede aprobar ni transferir antes del ${hasta.toLocaleString('es-AR')} ` +
      `(pasadas ${ENFRIAMIENTO_CBU_HORAS} horas desde el pedido). Si el usuario no fue quien lo pidió, rechazalo.`,
    enfriamiento: { hasta: hasta.toISOString() },
  });
  return true;
}

/**
 * Pasa el retiro de un estado a otro DE UNA SOLA VEZ: el cambio solo se aplica si sigue en alguno de los estados de partida. Antes se miraba el
 * estado y después se guardaba el nuevo: dos administradores (o un doble toque) aprobaban o rechazaban el mismo retiro dos veces, con dos avisos al
 * usuario, y uno pisaba al otro. Devuelve false si otro pedido se adelantó.
 */
async function reclamarEstado(id: string, desde: string[], cambios: Record<string, unknown>): Promise<boolean> {
  const [n] = await WithdrawalRequest.update(cambios as any, { where: { id, status: { [Op.in]: desde } } as any });
  return n > 0;
}

/**
 * Nadie del equipo aprueba, procesa, completa ni rechaza su propio retiro (spec 009, C6: como en el resto del panel). Devuelve true si frenó el
 * pedido (y ya contestó).
 */
function frenarSiEsPropio(withdrawal: any, req: AuthRequest, res: Response): boolean {
  const duenoDelRetiro = String(withdrawal.userId ?? (typeof withdrawal.user === 'object' ? withdrawal.user?.id : withdrawal.user) ?? '');
  if (!duenoDelRetiro || duenoDelRetiro !== String(req.user.id)) return false;
  res.status(403).json({ success: false, code: 'RETIRO_PROPIO', message: 'Es tu propio retiro: lo tiene que aprobar y transferir otra persona del equipo.' });
  return true;
}

type PasoDelRetiro = 'aprobado' | 'procesado' | 'completado' | 'rechazado';

/**
 * Deja en el retiro la marca de quién hizo el paso, con qué rol y cuándo (`metadata.marcas.<paso>`), sin pisar las de los pasos anteriores:
 * `processedBy` es una sola columna y cada paso la sobrescribía, así que de un retiro completado no se sabía quién lo había aprobado. Se escribe
 * en la base de una vez (sin leer y volver a guardar el resto del metadata).
 */
async function anotarMarca(id: string, paso: PasoDelRetiro, req: AuthRequest): Promise<void> {
  const marca = { por: String(req.user.id), rol: String((req.user as any).adminRole || req.user.role || ''), el: new Date().toISOString() };
  const { sequelize } = await import('../../config/database.js');
  await (sequelize as any).query(
    `UPDATE withdrawal_requests
        SET metadata = COALESCE(metadata, '{}'::jsonb)
                       || jsonb_build_object('marcas', COALESCE(metadata->'marcas', '{}'::jsonb) || jsonb_build_object(CAST(:paso AS text), CAST(:marca AS jsonb)))
      WHERE id = :id`,
    { replacements: { id, paso, marca: JSON.stringify(marca) } },
  );
}

const YA_PROCESADO = {
  success: false,
  code: 'WITHDRAWAL_ALREADY_PROCESSED',
  message: 'Este retiro ya no está en ese estado: otra persona lo procesó o el usuario lo canceló. Actualizá la lista.',
};

/**
 * Get all withdrawal requests (admin)
 * GET /api/admin/withdrawals
 */
router.get("/", protect, requireRole('admin', 'super_admin', 'owner', 'support'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { limit = 50, offset = 0, status, search } = req.query;

    const where: any = {};
    if (status && typeof status === 'string') {
      where.status = status;
    }

    // The search has to run in SQL, not in the browser. The list is paginated
    // (50 rows), so filtering only the page that arrived meant a retiro that
    // matched but sat outside that page simply did not exist as far as the
    // admin was concerned -- and the narrower the status filter, the more
    // often that happened.
    const q = typeof search === 'string' ? search.trim() : '';
    if (q) {
      const like = { [Op.iLike]: `%${q}%` };
      const or: any[] = [
        asText('WithdrawalRequest.banking_info', like),
        asText('WithdrawalRequest.amount', like),
        { '$user.name$': like },
        { '$user.email$': like },
      ];

      // Ids are UUIDs, so a CAST is the only way to match a fragment of one.
      // The term is reduced to hex and dashes; nothing else reaches the query.
      const uuidish = q.toLowerCase().replace(/[^0-9a-f-]/g, '');
      if (uuidish.length >= 4 && uuidish.length === q.length) {
        const idLike = { [Op.iLike]: `%${uuidish}%` };
        or.push(asText('WithdrawalRequest.id', idLike));
        or.push(asText('WithdrawalRequest.user_id', idLike));
      }

      where[Op.or] = or;
    }

    const { rows: withdrawals, count: totalCount } = await WithdrawalRequest.findAndCountAll({
      where,
      limit: Number(limit),
      offset: Number(offset),
      order: [['createdAt', 'DESC']],
      include: [
        { model: User, as: 'user', attributes: ['id', 'name', 'email', 'avatar', 'balanceArs'] },
        { model: User, as: 'processor', attributes: ['id', 'name', 'email'] }
      ]
    });

    // Statistics
    const allWithdrawals = await WithdrawalRequest.findAll({
      attributes: ['status', 'amount']
    });

    const stats = allWithdrawals.reduce((acc: any[], w) => {
      const existing = acc.find(s => s.clave === w.status);
      if (existing) {
        existing.count += 1;
        existing.totalAmount += w.amount;
      } else {
        acc.push({ clave: w.status, count: 1, totalAmount: w.amount });
      }
      return acc;
    }, []);

    // Administración transfiere a mano: necesita el CBU/CVU a la vista (en la base está cifrado).
    const conDestinoAbierto = withdrawals.map((w: any) => {
      const plano = w.toJSON();
      const bi = { ...(plano.bankingInfo || {}) };
      if (typeof bi.cbu === 'string' && bi.cbu && !/^\d{22}$/.test(bi.cbu)) {
        try {
          bi.cbu = decryptCBU(bi.cbu);
        } catch {
          bi.cbu = undefined;
        }
      }
      return { ...plano, bankingInfo: bi };
    });

    // En los que todavía no salieron: de qué trabajo o contrato viene cada peso y cómo está AHORA.
    const { respaldoConEstado } = await import('../../services/creditosParaRetirar.js');
    const conRespaldo = await Promise.all(
      conDestinoAbierto.map(async (w: any) => ({
        ...w,
        deDondeSale: ['pending', 'approved', 'processing'].includes(String(w.status)) && Array.isArray(w.metadata?.respaldo) ? await respaldoConEstado(w.metadata.respaldo) : null,
      })),
    );

    res.status(200).json({
      success: true,
      withdrawals: conRespaldo,
      pagination: {
        total: totalCount,
        limit: Number(limit),
        offset: Number(offset),
        hasMore: Number(offset) + Number(limit) < totalCount
      },
      stats
    });
  } catch (error: any) {
    console.error("Error fetching withdrawals (admin):", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error al obtener retiros"
    });
  }
});

/**
 * Approve withdrawal request
 * POST /api/admin/withdrawals/:id/approve
 */
router.post("/:id/approve", protect, requireRole('admin', 'super_admin', 'owner', 'support'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { adminNotes } = req.body;
    const adminId = req.user.id;

    const withdrawal = await WithdrawalRequest.findByPk(id, {
      include: [{ model: User, as: 'user' }]
    });

    if (!withdrawal) {
      res.status(404).json({ success: false, message: "Solicitud no encontrada" });
      return;
    }

    if (frenarSiEsPropio(withdrawal, req, res)) return;

    if (withdrawal.status !== 'pending') {
      res.status(409).json({ ...YA_PROCESADO, message: `Solo se aprueban solicitudes pendientes: este retiro ya está "${withdrawal.status}". Actualizá la lista.` });
      return;
    }

    if (frenarSiEsperaElEnfriamiento(withdrawal, res)) return;
    if (await frenarSiEsperaAlDueno(withdrawal, req, res)) return;
    if (await frenarSiElRespaldoEspera(withdrawal, res)) return;

    if (!(await reclamarEstado(String(withdrawal.id), ['pending'], { status: 'approved', processedAt: new Date(), processedBy: adminId, ...(adminNotes && { adminNotes }) }))) {
      res.status(409).json(YA_PROCESADO);
      return;
    }
    await anotarMarca(String(withdrawal.id), 'aprobado', req);
    await withdrawal.reload();

    void logAudit({
      req, action: 'withdrawal.approve', category: 'payment', severity: 'high',
      description: `Aprobó el retiro ${withdrawal.id} por $${Number(withdrawal.amount).toLocaleString('es-AR')}`,
      targetModel: 'WithdrawalRequest', targetId: withdrawal.id, metadata: { amount: Number(withdrawal.amount) || null, marca: (withdrawal as any).metadata?.marcas?.aprobado ?? null },
    });

    // Send email notification
    const user = withdrawal.user as any;
    await emailService.sendWithdrawalApproved(user.email, user.name, withdrawal.amount);
    await avisarEnDoapp({ email: user.email, titulo: 'Tu retiro fue aprobado', mensaje: `Aprobamos tu retiro de $${Number(withdrawal.amount).toLocaleString('es-AR')}. Falta la transferencia: te avisamos cuando salga.`, ruta: '/balance', tipo: 'success', categoria: 'payment', relatedModel: 'WithdrawalRequest', relatedId: String(withdrawal.id) });

    // Send push notification
    const userId = typeof user === 'object' && 'id' in user ? user.id : user;
    await fcmService.sendToUser({ userId: userId.toString(),
      title: 'Retiro Aprobado',
      body: `Tu retiro de $${withdrawal.amount.toLocaleString("es-AR")} ha sido aprobado y será procesado pronto.`,
      data: { type: 'withdrawal_approved', withdrawalId: withdrawal.id.toString() }
    });

    res.status(200).json({
      success: true,
      message: "Retiro aprobado. Procede con la transferencia bancaria.",
      withdrawal
    });
  } catch (error: any) {
    console.error("Error approving withdrawal:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error al aprobar retiro"
    });
  }
});

/**
 * De dónde sale cada peso de este retiro, con el estado de AHORA: si algún trabajo no terminó, hay un reclamo o la pasarela no liberó, no sale.
 * Un retiro pedido antes de guardar el respaldo se mide con el saldo retirable de hoy.
 */
async function frenarSiElRespaldoEspera(withdrawal: any, res: Response): Promise<boolean> {
  const userId = String(typeof withdrawal.user === 'object' && withdrawal.user ? withdrawal.user.id : withdrawal.userId ?? withdrawal.user);
  const respaldo = withdrawal.metadata?.respaldo;
  const { respaldoConEstado } = await import('../../services/creditosParaRetirar.js');
  let detalle = '';
  // Spec 009, T25c (R13): un reclamo o un reporte de otra persona en su contra, sin resolver —aunque se haya abierto después del pedido—, frena la aprobación.
  const frenado = await (await import('../../services/conductaDelUsuario.js')).frenoPorConducta(userId);
  if (frenado) {
    detalle = `Quien pidió el retiro tiene ${frenado.disputas} reclamo(s) y ${frenado.reportes} reporte(s) en su contra sin resolver: no puede retirar hasta que se resuelvan.`;
  } else if (Array.isArray(respaldo)) {
    const frenados = (await respaldoConEstado(respaldo)).filter((c) => c.espera);
    detalle = frenados.map((c) => `${c.trabajoTitulo || c.descripcion} ($${c.monto}): ${c.espera!.texto}`).join(' | ');
  } else {
    const { saldoRetirable } = await import('../../services/liberacionDeSaldo.js');
    const user: any = await User.findByPk(userId, { attributes: ['id', 'balanceArs'] });
    const retirable = await saldoRetirable(userId, Number(user?.balanceArs) || 0);
    const necesario = Number(withdrawal.metadata?.saldoDebitado) || Number(withdrawal.amount) || 0;
    if (retirable.disponible + 0.01 < necesario) detalle = `El retiro pide $${necesario} y hoy se pueden retirar $${retirable.disponible}: el resto espera a su trabajo, contrato o a la pasarela.`;
  }
  if (!detalle) return false;
  const { respuestaDeErrorDeDinero: responder, ErrorDeDinero: Err } = await import('../../services/controlesDeDinero.js');
  const r = responder(new Err('RETIRO-CON-RESPALDO-EN-ESPERA', detalle), true)!;
  res.status(r.status).json(r.body);
  return true;
}

/**
 * Mark withdrawal as processing
 * POST /api/admin/withdrawals/:id/processing
 */
router.post("/:id/processing", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const adminId = req.user.id;

    const withdrawal = await WithdrawalRequest.findByPk(id, {
      include: [{ model: User, as: 'user' }]
    });

    if (!withdrawal) {
      res.status(404).json({ success: false, message: "Solicitud no encontrada" });
      return;
    }

    if (frenarSiEsPropio(withdrawal, req, res)) return;

    if (withdrawal.status !== 'approved') {
      res.status(409).json({ ...YA_PROCESADO, message: `Solo se procesan retiros aprobados: este retiro está "${withdrawal.status}". Actualizá la lista.` });
      return;
    }

    if (frenarSiEsperaElEnfriamiento(withdrawal, res)) return;
    if (await frenarSiEsperaAlDueno(withdrawal, req, res)) return;

    // «En proceso» es el momento de transferir desde el banco, y esa transferencia se hace fuera de la app: si no entra en el tope diario hay
    // que saberlo AHORA y no al querer anotarla con la plata ya enviada. No suma todavía: suma al completar.
    const { verificarTopeDiario } = await import('../../services/paymentSafeguards.js');
    const alcanza = await verificarTopeDiario(String(adminId), String((req.user as any).adminRole || req.user.role || ''), Number(withdrawal.amount) || 0);
    if (!alcanza.permitido) {
      res.status(403).json({ success: false, message: `Todavía no transfieras. ${alcanza.motivo}`, topeDiario: alcanza.detalle });
      return;
    }

    if (!(await reclamarEstado(String(withdrawal.id), ['approved'], { status: 'processing', processedBy: adminId }))) {
      res.status(409).json(YA_PROCESADO);
      return;
    }
    await anotarMarca(String(withdrawal.id), 'procesado', req);
    await withdrawal.reload();

    void logAudit({
      req, action: 'withdrawal.processing', category: 'payment', severity: 'medium',
      description: `Marcó el retiro ${withdrawal.id} como en proceso`,
      targetModel: 'WithdrawalRequest', targetId: withdrawal.id,
    });

    res.status(200).json({
      success: true,
      message: "Retiro marcado como en proceso",
      withdrawal
    });
  } catch (error: any) {
    console.error("Error updating withdrawal status:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error al actualizar estado"
    });
  }
});

/**
 * Complete withdrawal (mark as transferred)
 * POST /api/admin/withdrawals/:id/complete
 */
router.post("/:id/complete", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { proofOfTransfer, adminNotes } = req.body;
    const adminId = req.user.id;

    // El comprobante es un archivo subido por el administrador (`/uploads/payment-proofs/…`, carpeta privada) o el número de operación en texto. Un archivo que no sea
    // de esa carpeta, o con `..`, no es un comprobante: no se deja apuntar a cualquier archivo del servidor.
    if (typeof proofOfTransfer === 'string' && proofOfTransfer.startsWith('/uploads/')) {
      if (!proofOfTransfer.startsWith('/uploads/payment-proofs/') || proofOfTransfer.includes('..') || proofOfTransfer.length > 300) {
        res.status(400).json({ success: false, message: 'El comprobante no es un archivo subido desde Pagos. Subí el comprobante de nuevo.' });
        return;
      }
    }

    const withdrawal = await WithdrawalRequest.findByPk(id, {
      include: [{ model: User, as: 'user' }]
    });

    if (!withdrawal) {
      res.status(404).json({ success: false, message: "Solicitud no encontrada" });
      return;
    }

    if (frenarSiEsPropio(withdrawal, req, res)) return;

    if (!['approved', 'processing'].includes(withdrawal.status)) {
      res.status(409).json({ ...YA_PROCESADO, message: `Solo se completan retiros aprobados o en proceso: este retiro está "${withdrawal.status}". Actualizá la lista.` });
      return;
    }

    if (frenarSiEsperaElEnfriamiento(withdrawal, res)) return;
    if (await frenarSiEsperaAlDueno(withdrawal, req, res)) return;

    if (await frenarSiElRespaldoEspera(withdrawal, res)) return;

    /**
     * Controles antes de que salga la plata.
     *
     * Van acá y no en el frontend porque acá es donde el dinero efectivamente
     * se va: un control que sólo vive en la pantalla lo saltea cualquiera que
     * llame a la API.
     */
    const {
      reservarEgreso,
      asegurarEgresoAnotado,
      liberarEgreso,
      requiereDobleConfirmacion,
      MONTO_DOBLE_CONFIRMACION_ARS,
    } = await import('../../services/paymentSafeguards.js');

    const monto = Number(withdrawal.amount) || 0;
    const rol = String((req.user as any).adminRole || req.user.role || '');

    // Los montos grandes piden contraseña y 2FA otra vez. La sesión abierta
    // prueba que alguien entró alguna vez; no prueba quién está tecleando ahora.
    if (requiereDobleConfirmacion(monto) && !(req as any).passwordVerified) {
      res.status(403).json({
        success: false,
        requiereVerificacion: true,
        message:
          `Los egresos de $${MONTO_DOBLE_CONFIRMACION_ARS.toLocaleString('es-AR')} o más piden ` +
          'confirmar tu contraseña y tu código de 2FA antes de ejecutarse.',
        monto,
      });
      return;
    }

    const userId = typeof withdrawal.user === 'object' ? withdrawal.user.id : withdrawal.user;
    const user = await User.findByPk(userId);
    if (!user) {
      res.status(404).json({ success: false, message: "Usuario no encontrado" });
      return;
    }

    /**
     * Se debita el SALDO COMPROMETIDO, no el monto transferido.
     *
     * Son dos números distintos cuando el saldo venía de una devolución: el
     * retiro transfiere `amount` (neto) pero el saldo que sale de la cuenta es
     * `metadata.saldoDebitado` (bruto), porque la diferencia es la parte de la
     * comisión que se retiene al sacar la plata de la plataforma (T&C 9.1).
     *
     * Debitando solo lo transferido, esa retención le quedaba al usuario como
     * saldo: se le cobraba y se la devolvíamos en el mismo movimiento. Los
     * retiros viejos sin esa metadata debitan el monto, que es lo que valía
     * cuando se crearon.
     */
    const saldoADebitar = Number((withdrawal as any).metadata?.saldoDebitado) || Number(withdrawal.amount) || 0;
    const balanceBefore = parseFloat(user.balanceArs as any) || 0;

    // Si este retiro ya se descontó (un pedido anterior descontó y no llegó a cerrarlo), no se vuelve a pedir saldo ni se descuenta otra vez.
    const yaDescontado = await BalanceTransaction.findOne({ where: { userId: user.id, type: 'withdrawal', metadata: { withdrawalId: String(withdrawal.id) } } as any, attributes: ['id'] });
    if (!yaDescontado && balanceBefore - saldoADebitar < 0) {
      res.status(400).json({
        success: false,
        message: "Balance insuficiente para completar el retiro"
      });
      return;
    }

    /**
     * debitarSaldo bloquea la fila y escribe el asiento en la MISMA
     * transacción. Acá se hacía a mano: leer el saldo, restarle, guardar, y
     * recién después crear el asiento. Dos problemas que ya pasaron: dos
     * retiros concurrentes leían el mismo saldo y el segundo pisaba al primero,
     * y el asiento se creaba con `user:` en vez de `userId:` —un campo que el
     * modelo no tiene— así que Sequelize lo descartaba y el asiento quedaba
     * huérfano o fallaba, con el saldo ya descontado.
     */
    // El tope diario: el cupo se aparta ANTES de tocar el saldo, así dos retiros completados a la vez no pasan los dos.
    const egreso = { adminId: String(adminId), monto, tipo: 'pago' as const, origen: 'retiro' as const, referencia: String(withdrawal.id) };
    const tope = await reservarEgreso(egreso);
    if (!tope.permitido) {
      res.status(403).json({ success: false, message: tope.motivo, topeDiario: tope.detalle });
      return;
    }
    // Si el retiro no quedó completado, el cupo vuelve. Si quedó completado por mí (el mismo botón apretado dos veces), no.
    const devolverElCupo = async () => {
      const final: any = await WithdrawalRequest.findByPk(withdrawal.id, { attributes: ['id', 'status', 'processedBy'] });
      if (!(final?.status === 'completed' && String(final.processedBy) === String(adminId))) await liberarEgreso(tope.egresoId);
    };

    const { debitarSaldo } = await import('../../services/quotePayment.js');
    await debitarSaldo(
      String(user.id),
      saldoADebitar,
      `Retiro a cuenta bancaria (${withdrawal.bankingInfo?.bankName || 'CBU'})`,
      {
        tipo: 'withdrawal',
        unicoPorMetadata: { campo: 'withdrawalId', valor: String(withdrawal.id) },
        metadata: {
          withdrawalId: withdrawal.id,
          transferido: Number(withdrawal.amount) || 0,
          neto: Number(withdrawal.amount) || 0,
          // Spec 009: lo que se descuenta va por separado. Un retiro anterior sin la comisión anotada guarda toda la diferencia como retención.
          ...(() => {
            const meta: any = (withdrawal as any).metadata || {};
            const comision = Number(meta.comisionTransferencia) || 0;
            const diferencia = Math.round((saldoADebitar - (Number(withdrawal.amount) || 0)) * 100) / 100;
            return {
              retencion: meta.retencion !== undefined ? Number(meta.retencion) || 0 : diferencia,
              comisionTransferencia: comision,
              medioDelRetiro: meta.medioDelRetiro ?? null,
            };
          })(),
          bankingInfo: withdrawal.bankingInfo,
          proofOfTransfer,
        },
      },
    ).catch(async (e) => {
      await devolverElCupo();
      throw e;
    });

    await user.reload();
    const newBalance = parseFloat(user.balanceArs as any) || 0;
    const transaction = await BalanceTransaction.findOne({
      where: { userId: user.id, type: 'withdrawal' },
      order: [['createdAt', 'DESC']],
    });

    // Update withdrawal
    if (!(await reclamarEstado(String(withdrawal.id), ['approved', 'processing'], {
      status: 'completed',
      completedAt: new Date(),
      processedBy: adminId,
      ...(transaction ? { transactionId: transaction.id } : {}),
      ...(proofOfTransfer && { proofOfTransfer }),
      ...(adminNotes && { adminNotes }),
    }))) {
      await devolverElCupo();
      res.status(409).json(YA_PROCESADO);
      return;
    }
    await asegurarEgresoAnotado(egreso);
    await anotarMarca(String(withdrawal.id), 'completado', req);
    await withdrawal.reload();

    // Además del audit log de admin, queda el asiento de dinero con las
    // cuentas: es el que sirve cuando hay que reconstruir a dónde fue la plata.
    const { logMoneyEvent } = await import('../../utils/auditLog.js');
    void logMoneyEvent({
      action: 'WITHDRAWAL_COMPLETED',
      actor: `admin:${adminId}`,
      severity: 'critical',
      description: `Se transfirió $${monto.toLocaleString('es-AR')} a la cuenta del usuario.`,
      userId: String(user.id),
      monto,
      cuentas: {
        banco: withdrawal.bankingInfo?.bankName,
        titular: withdrawal.bankingInfo?.accountHolder,
        cbuUlt4: withdrawal.bankingInfo?.cbu ? String(withdrawal.bankingInfo.cbu).slice(-4) : null,
        alias: withdrawal.bankingInfo?.alias,
      },
      metadata: {
        withdrawalId: withdrawal.id,
        transactionId: transaction?.id ?? null,
        saldoAntes: balanceBefore,
        saldoDebitado: saldoADebitar,
        saldoDespues: newBalance,
        comprobante: proofOfTransfer || null,
        topeDiario: tope.detalle,
        rol,
      },
    });

    void logAudit({
      req, action: 'withdrawal.complete', category: 'payment', severity: 'high',
      description: `Completó el retiro ${withdrawal.id} por $${Number(withdrawal.amount).toLocaleString('es-AR')} (saldo del usuario: $${newBalance.toLocaleString('es-AR')})`,
      targetModel: 'WithdrawalRequest', targetId: withdrawal.id,
      metadata: { amount: Number(withdrawal.amount) || null, newBalance, saldoDebitado: saldoADebitar, transactionId: transaction?.id ?? null },
    });

    // Send email notification
    const userObj = withdrawal.user as any;
    await emailService.sendWithdrawalCompleted(userObj.email, userObj.name, withdrawal.amount, newBalance);
    await avisarEnDoapp({ email: userObj.email, titulo: 'Transferimos tu retiro', mensaje: `Transferimos $${Number(withdrawal.amount).toLocaleString('es-AR')} a tu cuenta. Tu saldo quedó en $${Number(newBalance).toLocaleString('es-AR')}.`, ruta: '/balance', tipo: 'success', categoria: 'payment', relatedModel: 'WithdrawalRequest', relatedId: String(withdrawal.id) });

    // Send push notification
    await fcmService.sendToUser({ userId: userId.toString(),
      title: 'Retiro Completado',
      body: `Tu retiro de $${withdrawal.amount.toLocaleString("es-AR")} ha sido transferido exitosamente.`,
      data: { type: 'withdrawal_completed', withdrawalId: withdrawal.id.toString() }
    });

    // Generate withdrawal receipt (async, don't block)
    generateWithdrawalReceipt(withdrawal.id).catch(err =>
      console.error('[Invoice] Failed to generate withdrawal receipt:', err.message)
    );

    res.status(200).json({
      success: true,
      message: "Retiro completado y balance actualizado",
      withdrawal,
      transaction,
      newBalance
    });
  } catch (error: any) {
    console.error("Error completing withdrawal:", error);
    // Un problema de dinero con código (por ejemplo, el saldo no cierra con el libro): el admin ve los números exactos y la guía.
    const deDinero = respuestaDeErrorDeDinero(error, true);
    if (deDinero) {
      res.status(deDinero.status).json(deDinero.body);
      return;
    }
    res.status(500).json({
      success: false,
      message: error.message || "Error al completar retiro"
    });
  }
});

/**
 * Reject withdrawal request
 * POST /api/admin/withdrawals/:id/reject
 */
router.post("/:id/reject", protect, requireRole('admin', 'super_admin', 'owner', 'support'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { rejectionReason } = req.body;
    const adminId = req.user.id;

    if (!rejectionReason) {
      res.status(400).json({
        success: false,
        message: "Debes proporcionar una razón de rechazo"
      });
      return;
    }

    const withdrawal = await WithdrawalRequest.findByPk(id, {
      include: [{ model: User, as: 'user' }]
    });

    if (!withdrawal) {
      res.status(404).json({ success: false, message: "Solicitud no encontrada" });
      return;
    }

    if (frenarSiEsPropio(withdrawal, req, res)) return;

    if (!['pending', 'approved'].includes(withdrawal.status)) {
      res.status(409).json({ ...YA_PROCESADO, message: `No se rechazan retiros en proceso, completados ni ya rechazados: este retiro está "${withdrawal.status}". Actualizá la lista.` });
      return;
    }

    if (!(await reclamarEstado(String(withdrawal.id), ['pending', 'approved'], { status: 'rejected', rejectionReason, processedAt: new Date(), processedBy: adminId }))) {
      res.status(409).json(YA_PROCESADO);
      return;
    }
    await anotarMarca(String(withdrawal.id), 'rechazado', req);
    await withdrawal.reload();

    void logAudit({
      req, action: 'withdrawal.reject', category: 'payment', severity: 'high',
      description: `Rechazó el retiro ${withdrawal.id}. Motivo: ${rejectionReason}`,
      targetModel: 'WithdrawalRequest', targetId: withdrawal.id, metadata: { rejectionReason },
    });

    // Send email notification
    const user = withdrawal.user as any;
    await emailService.sendWithdrawalRejected(user.email, user.name, withdrawal.amount, rejectionReason);
    await avisarEnDoapp({ email: user.email, titulo: 'Tu retiro fue rechazado', mensaje: `Rechazamos tu retiro de $${Number(withdrawal.amount).toLocaleString('es-AR')}. Motivo: ${rejectionReason}. Tu saldo no se descontó.`, ruta: '/balance', tipo: 'warning', categoria: 'payment', relatedModel: 'WithdrawalRequest', relatedId: String(withdrawal.id) });

    // Send push notification
    const userId = typeof user === 'object' && 'id' in user ? user.id : user;
    await fcmService.sendToUser({ userId: userId.toString(),
      title: 'Retiro Rechazado',
      body: `Tu solicitud de retiro ha sido rechazada. Revisa el motivo en tu perfil.`,
      data: { type: 'withdrawal_rejected', withdrawalId: withdrawal.id.toString() }
    });

    res.status(200).json({
      success: true,
      message: "Retiro rechazado",
      withdrawal
    });
  } catch (error: any) {
    console.error("Error rejecting withdrawal:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error al rechazar retiro"
    });
  }
});

/**
 * Get withdrawal statistics
 * GET /api/admin/withdrawals/stats
 */
router.get("/stats", protect, requireRole('admin', 'super_admin', 'owner', 'support'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { days = 30 } = req.query;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - Number(days));

    const withdrawalsData = await WithdrawalRequest.findAll({
      where: { createdAt: { [Op.gte]: startDate } },
      attributes: ['status', 'amount']
    });

    const stats = withdrawalsData.reduce((acc: any[], w) => {
      const existing = acc.find(s => s.clave === w.status);
      if (existing) {
        existing.count += 1;
        existing.totalAmount += w.amount;
        existing.amounts.push(w.amount);
      } else {
        acc.push({
          clave: w.status,
          count: 1,
          totalAmount: w.amount,
          amounts: [w.amount]
        });
      }
      return acc;
    }, []).map(s => ({
      ...s,
      avgAmount: s.totalAmount / s.count,
      amounts: undefined
    }));

    const totalRequests = withdrawalsData.length;
    const totalAmount = stats.reduce((sum, s) => sum + s.totalAmount, 0);

    res.status(200).json({
      success: true,
      stats,
      summary: {
        totalRequests,
        totalAmount,
        period: `${days} días`
      }
    });
  } catch (error: any) {
    console.error("Error fetching withdrawal stats:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error al obtener estadísticas"
    });
  }
});

export default router;
