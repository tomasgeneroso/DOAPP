import { Router, Response } from "express";
import { cambioDeMontoDelPago } from '../../../shared/pagos/cambioDeMonto.js';
import { nombreSeguro } from "../../utils/archivoSeguro.js";
import { protect, AuthRequest } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/permissions.js";
import { Payment, RESOLVED_PAYMENT_STATUSES, needsVerification } from "../../models/sql/Payment.model.js";
import { ESTADOS_SIN_PAGO, SQL_ES_UN_INTENTO_ANIDADO, SQL_SIN_SENAL_DE_DINERO, emparejarIntentos } from "../../../shared/pagos/intentosDePago.js";
import { rotuloDelMetodo } from "../../../shared/pagos/detalleDelPagoDeLaPublicacion.js";
import { pagadoConSaldo } from "../../../shared/pagos/saldoDelPago.js";
import { saldosDePagos } from "../../services/saldoDelPago.js";
import { PaymentProof } from "../../models/sql/PaymentProof.model.js";
import { desgloseDelPago, opcionesDeDevolucion } from "../../../shared/pagos/opcionesDeDevolucion.js";
import { BalanceTransaction } from "../../models/sql/BalanceTransaction.model.js";
import { User } from "../../models/sql/User.model.js";
import { Job } from "../../models/sql/Job.model.js";
import { Contract } from "../../models/sql/Contract.model.js";
import { Proposal } from "../../models/sql/Proposal.model.js";
import { Notification } from "../../models/sql/Notification.model.js";
import { Op, literal } from 'sequelize';
import { isValidUUID } from "../../utils/sanitizer.js";
import { logAudit } from "../../utils/auditLog.js";
import cacheService from "../../services/cacheService.js";
import { ESTADOS_DEL_PAGO_QUE_SE_APRUEBAN, MEDIOS_CON_COMPROBANTE_OBLIGATORIO } from "../../../shared/pagos/aprobacionConComprobante.js";
import { bloqueoPorAprobacionPropia, esAprobacionPropiaDelDueno } from "../../services/aprobacionDePagos.js";
import { generateClientPaymentInvoice } from "../../services/invoiceService.js";
import { referenciasRepetidas, describirReferenciaRepetida, type ReferenciaRepetida } from "../../services/comprobanteDuplicado.js";
import { resumenesDeTrabajos } from "../../services/panelDePublicaciones.js";
import { contratosDeUnPago, vincularPagoAlContrato } from "../../services/vinculoDePagos.js";
import {
  bloqueoDelReembolso,
  comoSeDevuelvePorMercadoPago,
  controlesDelEquipoParaReembolsar,
  reembolsarPagoPorTransferencia,
  restanteReembolsable,
  type DestinoDeReembolso,
} from "../../services/reembolsoPorTransferencia.js";
import multer from "multer";
import path from "path";
import fs from "fs";
import { ErrorResponse } from '../../middleware/errorHandler.js';
import { fechaDelPedido } from '../../../shared/fechas/zonaArgentina.js';
import { iniciarContratosQueLlegaronASuHora } from '../../services/cicloDelContrato.js';

const router = Router();

/**
 * ¿La cancelación ya devolvió este pago? (pedido del dueño, 2026-11-21)
 *
 * Una cancelación devuelve sola lo que corresponde (a tiempo: monto − pasarela − IVA; con trabajador: además sin comisión) y retiene a propósito el resto. Si después se podía
 * «Devolver dinero» a mano, se sumaba una segunda devolución sobre la misma plata (el caso de la auditoría «se devolvió más de lo que costó el pago»). Mientras haya un asiento de
 * devolución por cancelación de este pago (acreditado o a favor pendiente de liquidar), no se devuelve más a mano: lo que falta se corrige con `ajustarSaldo`, con rastro.
 */
async function devolucionPorCancelacion(pagoId: string): Promise<{ cantidad: number; monto: number }> {
  const { sequelize } = await import("../../config/database.js");
  const { QueryTypes } = await import("sequelize");
  const { conSistema } = await import("../../db/contextoRls.js");
  const filas = (await conSistema(() =>
    sequelize.query(
      `SELECT COUNT(*)::int AS cantidad, COALESCE(SUM(amount), 0)::float AS monto
         FROM balance_transactions
        WHERE COALESCE(metadata->>'pagoId', metadata->>'pagoOrigenId') = :pagoId
          AND type = 'refund' AND status IN ('completed', 'pending')
          AND metadata->>'origen' = 'cancelacion'`,
      { replacements: { pagoId }, type: QueryTypes.SELECT },
    ),
  )) as Array<{ cantidad: number; monto: number }>;
  return { cantidad: Number(filas[0]?.cantidad) || 0, monto: Number(filas[0]?.monto) || 0 };
}

const MENSAJE_YA_DEVUELTO_POR_CANCELACION = (monto: number) =>
  `La cancelación ya devolvió este pago ($${monto.toLocaleString('es-AR')} al saldo del cliente, el resto se retiene a propósito). No se devuelve más a mano: así no se devuelve dos veces la misma plata. Si falta algo, se corrige con un ajuste de saldo que deje rastro.`;

/**
 * Cómo se pagó, para los rótulos de la lista. Antes todo pago sin id de Mercado Pago figuraba como «Transferencia Bancaria», aunque se hubiera pagado por
 * Mercado Pago y todavía no estuviera confirmado: ahora manda lo que se eligió al pagar (`payments.payment_method`) y, si no está, el id de la pasarela.
 */
function metodoDelPago(payment: { mercadopagoPaymentId?: string | null; paymentMethod?: string | null }): string {
  if (payment.mercadopagoPaymentId || payment.paymentMethod === 'mercadopago') return 'MercadoPago';
  if (!payment.paymentMethod || payment.paymentMethod === 'bank_transfer') return 'Transferencia Bancaria';
  return rotuloDelMetodo(payment.paymentMethod) ?? 'Transferencia Bancaria';
}

// Multer for admin-uploaded client payment proofs
const clientProofStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = 'uploads/payment-proofs';
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    cb(null, nombreSeguro(file, 'admin-proof-'));
  }
});

const clientProofUpload = multer({
  storage: clientProofStorage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'application/pdf'];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new ErrorResponse('Tipo de archivo no permitido. Solo se permiten imágenes y PDFs.', 400));
    }
  }
});

/**
 * Devolver dinero de un pago de MercadoPago, total o parcialmente.
 * POST /api/admin/payments/:paymentId/refund
 *
 * Hasta ahora las devoluciones se hacían desde el panel de MercadoPago, y eso
 * tenía un problema mayor que la incomodidad: la plata se movía sin que
 * quedara asentado de este lado. Después nadie podía reconstruir quién
 * devolvió qué ni por qué.
 *
 * Pasa por executeFinancialAction, que es lo que garantiza que un contrato no
 * pueda cerrarse dos veces -- ni devolver después de haber pagado, ni pagar
 * después de haber devuelto. Esa garantía la sostiene un índice parcial en
 * Postgres, así que aguanta incluso si dos administradores aprietan el botón
 * al mismo tiempo.
 */
router.post("/:paymentId/refund", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    /**
     * `esFinal` cierra el pago aunque quede un resto sin devolver.
     *
     * Es el caso de una cancelación: se devuelve todo menos el costo de
     * pasarela, y ese resto se retiene a propósito. Para MercadoPago es una
     * devolución parcial; para el negocio, el caso está terminado.
     */
    const { monto: montoPedido, motivo, esFinal: esFinalPedido, opcion, comprobanteUrl, referencia } = req.body;
    let monto = montoPedido;
    let esFinal = Boolean(esFinalPedido);
    const adminId = req.user.id;

    if (!motivo || String(motivo).trim().length < 10) {
      res.status(400).json({
        success: false,
        message: "Contá en una frase por qué se devuelve. Es lo que va a explicar este movimiento dentro de seis meses.",
      });
      return;
    }

    const payment = await Payment.findByPk(req.params.paymentId);
    if (!payment) {
      res.status(404).json({ success: false, message: "Pago no encontrado" });
      return;
    }

    if (!payment.mercadopagoPaymentId) {
      res.status(400).json({
        success: false,
        message: "Este pago no tiene un identificador de MercadoPago, así que no se puede devolver por acá.",
      });
      return;
    }

    // 'refunded' significa caso cerrado, no necesariamente saldo cero: una
    // cancelación cierra reteniendo el costo de pasarela. En los dos casos no
    // se devuelve nada más.
    if (payment.status === 'refunded') {
      res.status(400).json({
        success: false,
        message: "Este pago ya está cerrado: no admite más devoluciones.",
      });
      return;
    }

    /**
     * Cuánto queda por devolver, leído bajo bloqueo de fila.
     *
     * Es la defensa contra la doble devolución. El libro mayor ya impide una
     * segunda operación terminal sobre el mismo contrato, pero no ve las
     * devoluciones hechas desde el panel de MercadoPago: ésas ocurren sin pasar
     * por este código. El acumulado sí las ve, porque la conciliación lo
     * actualiza.
     *
     * El bloqueo importa tanto como la cuenta. Leer el acumulado, sumarle y
     * guardarlo sin bloquear es exactamente cómo se devuelve dos veces cuando
     * dos pedidos llegan con milisegundos de diferencia: los dos leen el mismo
     * valor viejo y los dos se creen dentro del límite.
     */
    const porCancelacion = await devolucionPorCancelacion(String(payment.id));
    if (porCancelacion.cantidad > 0) {
      res.status(409).json({ success: false, code: 'YA_DEVUELTO_POR_CANCELACION', message: MENSAJE_YA_DEVUELTO_POR_CANCELACION(porCancelacion.monto), acreditadoPorCancelacion: porCancelacion.monto });
      return;
    }

    const { sequelize } = await import("../../config/database.js");
    // Un pago existe en DOS lugares: lo que ya volvió por Mercado Pago (`refundedAmount`) y lo que el libro ya le acreditó al SALDO del cliente por ese mismo pago
    // (una cancelación, una baja de precio). Si se mirara solo el primero, un pago devuelto al saldo se podía devolver otra vez al medio de pago: dos veces la misma plata.
    const { acreditadoAlSaldoPorElPago } = await import("../../services/controlesDeDinero.js");
    const acreditadoAlSaldo = await acreditadoAlSaldoPorElPago(String(payment.id));
    const disponibleParaDevolver = await sequelize.transaction(async (t) => {
      const bloqueado = await Payment.findByPk(payment.id, {
        lock: t.LOCK.UPDATE,
        transaction: t,
      });
      const totalPago = Number(bloqueado?.amount) || 0;
      const yaDevuelto = Number((bloqueado as any)?.refundedAmount) || 0;
      return Math.round((totalPago - yaDevuelto - acreditadoAlSaldo) * 100) / 100;
    });

    const total = Number(payment.amount) || 0;
    const yaDevuelto = Math.round((total - disponibleParaDevolver) * 100) / 100;
    const devueltoPorMercadoPago = Math.round((Number((payment as any).refundedAmount) || 0) * 100) / 100;

    if (disponibleParaDevolver <= 0) {
      // Se dice de dónde sale cada parte: lo que volvió por Mercado Pago y lo que ya se acreditó al saldo del cliente por este mismo pago. Si juntas pasan de lo cobrado hay una
      // acreditación de más (pedido del dueño, 2026-11-20: «$20.000 de $10.560,99», sin saber qué era qué).
      const demasiado = yaDevuelto > total + 0.01;
      res.status(400).json({
        success: false,
        message:
          `Este pago ya fue devuelto por completo ($${devueltoPorMercadoPago.toLocaleString('es-AR')} por Mercado Pago y $${acreditadoAlSaldo.toLocaleString('es-AR')} al saldo del cliente, ` +
          `de $${total.toLocaleString('es-AR')} cobrados). No queda nada por devolver.` +
          (demasiado ? ' Ojo: lo devuelto o acreditado supera lo cobrado, puede haber una acreditación duplicada: revisá los movimientos antes de seguir.' : ''),
        devueltoPorMercadoPago,
        acreditadoAlSaldo,
        total,
      });
      return;
    }

    // La opción elegida en «Devolver dinero». Las de cancelación se calculan acá, desde las partes del pago, y no con el número que mandó la pantalla; cierran el pago
    // porque lo que no vuelve (procesamiento y, si corresponde, comisión) se retiene a propósito.
    const desglose = desgloseDelPago(payment as any);
    const claveDeOpcion = ['cancelacion_a_tiempo', 'cancelacion_con_trabajador', 'total', 'personalizado'].includes(String(opcion))
      ? String(opcion)
      : monto !== undefined && monto !== null ? 'personalizado' : 'total';
    if (claveDeOpcion === 'cancelacion_a_tiempo' || claveDeOpcion === 'cancelacion_con_trabajador') {
      const op = opcionesDeDevolucion(desglose, disponibleParaDevolver).find((o) => o.clave === claveDeOpcion)!;
      if (!op.disponible) {
        res.status(400).json({ success: false, message: op.motivoNoDisponible || 'Esta opción no se puede usar con este pago.', disponible: disponibleParaDevolver });
        return;
      }
      monto = op.monto;
      esFinal = true;
    }
    const parcial = monto !== undefined && monto !== null;
    const importe = parcial ? Number(monto) : disponibleParaDevolver;

    if (!(importe > 0) || importe > disponibleParaDevolver) {
      res.status(400).json({
        success: false,
        message:
          yaDevuelto > 0
            ? `De este pago ya se devolvieron $${yaDevuelto.toLocaleString('es-AR')}${acreditadoAlSaldo > 0 ? ` (de ellos, $${acreditadoAlSaldo.toLocaleString('es-AR')} al saldo del cliente)` : ''}. ` +
              `Podés devolver hasta $${disponibleParaDevolver.toLocaleString('es-AR')} más.`
            : `El monto a devolver tiene que estar entre $1 y $${total.toLocaleString('es-AR')}.`,
        yaDevuelto,
        disponible: disponibleParaDevolver,
      });
      return;
    }

    // El comprobante va PRIMERO (pedido del dueño, 2026-11-20): no se devuelve plata sin el archivo que la respalda (la captura del reembolso en Mercado Pago, el
    // comprobante del banco). Tiene que ser un archivo que se acaba de subir por /upload-proof: la dirección no puede apuntar a otro lado.
    if (typeof comprobanteUrl !== 'string' || !/^\/uploads\/payment-proofs\/[\w.-]+$/.test(comprobanteUrl)) {
      res.status(400).json({
        success: false,
        code: 'COMPROBANTE_REQUERIDO',
        message: 'Para devolver dinero primero subí el comprobante de la devolución (imagen o PDF).',
      });
      return;
    }

    // A qué queda atada (su contrato, o la publicación y el pago si nunca hubo nadie elegido), o por qué no se puede. La misma regla que ve la ventana.
    const como = await comoSeDevuelvePorMercadoPago(payment);
    if (como.bloqueo) {
      res.status(409).json({ success: false, code: como.bloqueo.code, message: como.bloqueo.message });
      return;
    }

    // Los mismos controles que cualquier otra salida de dinero. Una devolución
    // mueve plata hacia afuera igual que un pago: si no contara para el tope,
    // el tope sería trivial de esquivar.
    const {
      verificarTopeDiario,
      requiereDobleConfirmacion,
      MONTO_DOBLE_CONFIRMACION_ARS,
    } = await import("../../services/paymentSafeguards.js");

    const rol = String((req.user as any).adminRole || req.user.role || '');

    if (requiereDobleConfirmacion(importe) && !(req as any).passwordVerified) {
      res.status(403).json({
        success: false,
        requiereVerificacion: true,
        message:
          `Las devoluciones de $${MONTO_DOBLE_CONFIRMACION_ARS.toLocaleString('es-AR')} o más piden ` +
          "confirmar tu contraseña y tu código de 2FA.",
        monto: importe,
      });
      return;
    }

    const tope = await verificarTopeDiario(adminId, rol, importe, 'devolucion');
    if (!tope.permitido) {
      res.status(403).json({ success: false, message: tope.motivo, topeDiario: tope.detalle });
      return;
    }

    /**
     * Cuándo se usa el endpoint "total" de MercadoPago.
     *
     * Sólo cuando NO se devolvió nada antes y se está devolviendo todo. Si ya
     * hubo una devolución parcial, se pide el remanente como otra parcial, con
     * el monto explícito.
     *
     * La razón es que MercadoPago no documenta qué hace una devolución total
     * sobre un pago que ya tiene una parcial encima: podría devolver sólo el
     * resto, o podría intentar el total y fallar. Su propia recomendación es
     * calcular el remanente y pedirlo como parcial. Ante una ambigüedad sobre
     * plata, se toma el camino cuyo resultado es único.
     */
    const nadaDevueltoAun = yaDevuelto <= 0.01;
    const usarTotal = nadaDevueltoAun && importe >= total - 0.01;
    const tipoAccion = usarTotal ? 'REFUND_TOTAL' : 'REFUND_PARTIAL';

    const { executeFinancialAction } = await import("../../services/paymentActions.js");
    const mercadoPagoService = (await import("../../services/mercadopago.js")).default;

    const resultado = await executeFinancialAction(
      {
        contractId: como.contratoId,
        paymentId: String(payment.id),
        provider: 'mercadopago',
        actionType: tipoAccion,
        amount: importe,
        currency: String(payment.currency || 'ARS'),
        executedById: adminId,
        requestPayload: { motivo: String(motivo).trim(), montoSolicitado: importe },
      },
      // La llamada al proveedor va fuera de la transacción: la reserva ya
      // ocupó el lugar, así que si esto falla nadie más pudo colarse.
      async () => {
        try {
          const r = await mercadoPagoService.refundPayment(
            payment.mercadopagoPaymentId!,
            'mercadopago',
            usarTotal ? undefined : importe,
          );
          return { ok: true, resourceId: r.refundId };
        } catch (e: any) {
          // Se devuelve el fallo en vez de lanzarlo: así la reserva queda
          // marcada como FAILED y el contrato vuelve a estar disponible para
          // otro intento. Una excepción dejaría la reserva colgada en CREATED
          // y bloquearía cualquier movimiento futuro sobre ese contrato.
          return { ok: false, error: e.message };
        }
      },
    );

    if (!resultado.ok) {
      res.status(resultado.reason === 'CAP_EXCEEDED' ? 403 : 409).json({
        success: false,
        message: resultado.message,
        motivo: resultado.reason,
        topeDiario: resultado.detalle,
      });
      return;
    }

    // El acumulado se actualiza bajo bloqueo, igual que se leyó. Entre la
    // lectura de arriba y esto pasó la llamada a MercadoPago, así que el valor
    // pudo cambiar: se relee dentro de la transacción en vez de confiar en el
    // que teníamos.
    // El comprobante de la devolución queda guardado con el pago (se ve en «Detalles del pago (equipo)» como un comprobante del equipo) y la devolución anotada con todo
    // lo que la explica: qué regla se usó, si se descontó la comisión, el monto, el medio y el archivo. Es lo que muestra la clasificación «Devueltos» de Pagos.
    const referenciaDeLaDevolucion = String(referencia || '').trim().slice(0, 120);
    const existentesDeComprobantes = await PaymentProof.count({ where: { paymentId: String(payment.id) } });
    const comprobante: any = await PaymentProof.create({
      paymentId: String(payment.id),
      userId: adminId,
      kind: 'admin_verification',
      uploadedByRole: 'admin',
      sequence: existentesDeComprobantes + 1,
      fileUrl: comprobanteUrl,
      fileType: ['pdf', 'png', 'jpeg', 'jpg'].includes((comprobanteUrl.split('.').pop() || '').toLowerCase()) ? (comprobanteUrl.split('.').pop() || 'jpg').toLowerCase() : 'jpg',
      fileName: comprobanteUrl.split('/').pop() || 'comprobante-de-devolucion',
      fileSize: 0,
      bankReference: referenciaDeLaDevolucion || null,
      status: 'approved',
      verifiedBy: adminId,
      verifiedAt: new Date(),
      notes: `Comprobante de la devolución de $${importe.toLocaleString('es-AR')}${referenciaDeLaDevolucion ? ` · referencia ${referenciaDeLaDevolucion}` : ''}`,
      isActive: false,
      uploadedAt: new Date(),
    } as any).catch(() => null);

    const descuentaComision = claveDeOpcion === 'cancelacion_con_trabajador';
    const entradaDeDevolucion = {
      id: String((resultado.action as any)?.id || (resultado.action as any)?.externalReference || `dev-${Date.now()}`),
      fecha: new Date().toISOString(),
      monto: importe,
      opcion: claveDeOpcion,
      // Cancelación a tiempo: no se descuenta la comisión. Con trabajador o fuera de plazo: sí se descuenta (si existe). Total y personalizado: sin regla de cancelación.
      cancelacion: claveDeOpcion === 'cancelacion_a_tiempo' ? 'a_tiempo' : claveDeOpcion === 'cancelacion_con_trabajador' ? 'con_trabajador' : null,
      comisionDescontada: claveDeOpcion === 'cancelacion_a_tiempo' || claveDeOpcion === 'cancelacion_con_trabajador' ? descuentaComision && desglose.comision > 0 : null,
      comision: desglose.comision,
      ivaComision: desglose.ivaComision,
      procesamientoRetenido: claveDeOpcion === 'cancelacion_a_tiempo' || claveDeOpcion === 'cancelacion_con_trabajador' ? Math.round((desglose.procesamiento + desglose.ivaProcesamiento) * 100) / 100 : null,
      cierraElPago: esFinal,
      medio: 'mercadopago',
      idDeLaDevolucionEnMercadoPago: (resultado.action as any)?.externalReference ?? null,
      comprobanteUrl,
      comprobanteId: comprobante?.id ? String(comprobante.id) : null,
      referencia: referenciaDeLaDevolucion || null,
      motivo: String(motivo).trim(),
      porId: String(adminId),
      porNombre: (req.user as any)?.name ?? null,
    };

    // La misma operación se anota UNA vez (dos pedidos juntos pueden llegar los dos hasta acá con una sola llamada a Mercado Pago).
    let yaAnotada = false;
    await sequelize.transaction(async (t) => {
      const bloqueado: any = await Payment.findByPk(payment.id, {
        lock: t.LOCK.UPDATE,
        transaction: t,
      });
      if ((Array.isArray(bloqueado.metadata?.devoluciones) ? bloqueado.metadata.devoluciones : []).some((d: any) => String(d.id) === entradaDeDevolucion.id)) {
        yaAnotada = true;
        return;
      }
      const acumulado = Math.round(((Number(bloqueado.refundedAmount) || 0) + importe) * 100) / 100;
      bloqueado.refundedAmount = acumulado;
      bloqueado.refundedAt = new Date();
      bloqueado.refundedBy = adminId;
      bloqueado.metadata = { ...(bloqueado.metadata || {}), devoluciones: [...(Array.isArray(bloqueado.metadata?.devoluciones) ? bloqueado.metadata.devoluciones : []), entradaDeDevolucion] };
      bloqueado.changed('metadata', true);

      /**
       * Cuándo el pago queda cerrado.
       *
       * Hay dos formas y las dos son válidas:
       *
       *   se devolvió todo    no queda saldo, no hay nada más que hacer.
       *   se cerró el caso    queda un resto retenido a propósito -- el costo
       *                       de pasarela en una cancelación, o la parte que
       *                       corresponde al trabajador en una disputa
       *                       resuelta a medias -- y no va a haber otra
       *                       devolución.
       *
       * Sin la segunda, una cancelación quedaría abierta para siempre: para
       * MercadoPago es una devolución parcial (no se devolvió el 100%), pero
       * para el negocio está terminada. Dejarla abierta significa que alguien
       * puede devolver el resto por error meses después.
       */
      const seDevolvioTodo = acumulado >= Number(bloqueado.amount) - 0.01;
      if (seDevolvioTodo || esFinal) bloqueado.status = 'refunded';
      await bloqueado.save({ transaction: t });
    });
    if (yaAnotada) {
      res.status(409).json({ success: false, code: 'DEVOLUCION_YA_HECHA', message: 'Esta devolución ya estaba hecha y anotada: no se hizo de nuevo.' });
      return;
    }

    const { logMoneyEvent } = await import("../../utils/auditLog.js");
    await logMoneyEvent({
      action: tipoAccion,
      actor: `admin:${adminId}`,
      severity: 'critical',
      description: `Se devolvieron $${importe.toLocaleString('es-AR')} al cliente. Motivo: ${String(motivo).trim()}`,
      contractId: payment.contractId ? String(payment.contractId) : undefined,
      paymentId: String(payment.id),
      userId: payment.payerId ? String(payment.payerId) : undefined,
      monto: importe,
      moneda: String(payment.currency || 'ARS'),
      cuentas: {
        pagadorId: payment.payerId,
        idPagoMercadoPago: payment.mercadopagoPaymentId,
        medioDePago: payment.paymentMethodId,
        ultimos4: payment.cardLastFourDigits,
        marca: payment.cardBrand,
      },
      metadata: {
        montoOriginal: total,
        opcion: claveDeOpcion,
        comprobanteUrl,
        parcial: !usarTotal,
        motivo: String(motivo).trim(),
        idDevolucion: (resultado.action as any)?.externalReference,
        topeDiario: tope.detalle,
      },
    });

    // Devolver dinero es un momento donde MercadoPago y la plataforma se
    // pueden desincronizar, así que se concilia en el acto.
    const { conciliarPorEvento } = await import("../../services/reconciliation.js");
    void conciliarPorEvento('reembolso');

    await Notification.create({
      recipientId: payment.payerId,
      type: 'info',
      category: 'payment',
      title: 'Te devolvimos tu dinero',
      message:
        `Se devolvieron $${importe.toLocaleString('es-AR')} a tu medio de pago original. ` +
        'Según el banco, puede tardar unos días en aparecer en tu resumen.',
      relatedModel: 'Payment',
      relatedId: payment.id,
      sentVia: ['in_app'],
    } as any);

    res.json({
      success: true,
      message: `Se devolvieron $${importe.toLocaleString('es-AR')}.`,
      devolucion: { monto: importe, parcial: !usarTotal },
    });
  } catch (error: any) {
    console.error("Error procesando la devolución:", error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * Lo que «Devolver dinero» necesita ver ANTES de devolver (pedido del dueño, 2026-11-20): las partes del pago (precio, comisión, IVA, procesamiento), lo que ya volvió por
 * Mercado Pago, lo que ya se acreditó al saldo del cliente por este mismo pago (con cada movimiento), cuánto queda y las opciones calculadas.
 * GET /api/admin/payments/:paymentId/refund-info
 */
router.get("/:paymentId/refund-info", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!isValidUUID(req.params.paymentId)) {
      res.status(400).json({ success: false, message: "Pago inválido" });
      return;
    }
    const pago: any = await Payment.findByPk(req.params.paymentId);
    if (!pago) {
      res.status(404).json({ success: false, message: "Pago no encontrado" });
      return;
    }
    const { sequelize } = await import("../../config/database.js");
    const { QueryTypes } = await import("sequelize");
    const { conSistema } = await import("../../db/contextoRls.js");
    const movimientos = (await conSistema(() =>
      sequelize.query(
        `SELECT id, amount, status, type, description, created_at AS "createdAt", metadata->>'origen' AS origen
           FROM balance_transactions
          WHERE COALESCE(metadata->>'pagoId', metadata->>'pagoOrigenId') = :pagoId
            AND ((type = 'refund' AND status IN ('completed', 'pending'))
              OR (type = 'adjustment' AND status = 'completed' AND metadata->>'origen' = 'correccion_doble_devolucion'))
          ORDER BY created_at ASC`,
        { replacements: { pagoId: String(pago.id) }, type: QueryTypes.SELECT },
      ),
    )) as Array<Record<string, unknown>>;
    const acreditadoAlSaldo = Math.round(movimientos.reduce((s, m) => s + (Number(m.amount) || 0), 0) * 100) / 100;
    const total = Number(pago.amount) || 0;
    const devueltoPorMercadoPago = Math.round((Number(pago.refundedAmount) || 0) * 100) / 100;
    const queda = Math.round((total - devueltoPorMercadoPago - acreditadoAlSaldo) * 100) / 100;
    const desglose = desgloseDelPago(pago);
    const porCancelacion = await devolucionPorCancelacion(String(pago.id));
    const como = pago.mercadopagoPaymentId && pago.status !== 'refunded' ? await comoSeDevuelvePorMercadoPago(pago) : null;
    res.json({
      success: true,
      data: {
        // Por qué no se puede devolver: la pantalla lo explica y apaga las opciones antes de que se suba el comprobante.
        bloqueo:
          porCancelacion.cantidad > 0
            ? { codigo: 'YA_DEVUELTO_POR_CANCELACION', motivo: MENSAJE_YA_DEVUELTO_POR_CANCELACION(porCancelacion.monto) }
            : como?.bloqueo
              ? { codigo: como.bloqueo.code, motivo: como.bloqueo.message }
              : null,
        pagoId: String(pago.id),
        mercadopago: Boolean(pago.mercadopagoPaymentId),
        estado: pago.status,
        total,
        devueltoPorMercadoPago,
        acreditadoAlSaldo,
        movimientosAlSaldo: movimientos,
        disponible: Math.max(0, queda),
        // Lo devuelto o acreditado pasa de lo cobrado: casi seguro una acreditación duplicada. Se avisa en vez de esconderlo detrás de un «ya se devolvió».
        sobreacreditado: queda < -0.01,
        desglose,
        opciones: opcionesDeDevolucion(desglose, Math.max(0, queda)),
      },
    });
  } catch (error: any) {
    console.error("Error armando la información de la devolución:", error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * Reembolsar un pago hecho por TRANSFERENCIA (regla del dueño, 2026-11-09). Va al saldo del cliente (en el momento) o a su banco (con el comprobante de la transferencia
 * que hizo DOAPP). Nadie reembolsa un pago propio (otra persona del equipo, o el dueño con rastro). Lógica y reglas: `services/reembolsoPorTransferencia.ts`.
 * POST /api/admin/payments/:paymentId/refund-transfer   { destino: 'saldo'|'banco', monto?, motivo, comprobanteUrl? }
 */
router.post("/:paymentId/refund-transfer", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!isValidUUID(req.params.paymentId)) {
      res.status(400).json({ success: false, message: "Pago inválido" });
      return;
    }
    const { monto, motivo, destino, comprobanteUrl } = req.body || {};
    const pago: any = await Payment.findByPk(req.params.paymentId);
    if (!pago) {
      res.status(404).json({ success: false, message: "Pago no encontrado" });
      return;
    }
    const bloqueoPropio = bloqueoPorAprobacionPropia(pago, req.user);
    if (bloqueoPropio) {
      res.status(bloqueoPropio.status).json(bloqueoPropio.body);
      return;
    }
    const porCancelacion = await devolucionPorCancelacion(String(pago.id));
    if (porCancelacion.cantidad > 0) {
      res.status(409).json({ success: false, code: 'YA_DEVUELTO_POR_CANCELACION', message: MENSAJE_YA_DEVUELTO_POR_CANCELACION(porCancelacion.monto) });
      return;
    }
    const bloqueo = await bloqueoDelReembolso(pago);
    if (bloqueo) {
      res.status(409).json({ success: false, code: bloqueo.code, message: bloqueo.message });
      return;
    }
    const importe = monto === undefined || monto === null || monto === '' ? await restanteReembolsable(pago) : Number(monto);
    const controles = await controlesDelEquipoParaReembolsar({
      adminId: String(req.user.id),
      rol: String((req.user as any).adminRole || req.user.role || ''),
      importe: Number.isFinite(importe) ? importe : 0,
      passwordVerified: Boolean((req as any).passwordVerified),
    });
    if (controles) {
      res.status(controles.status).json(controles.body);
      return;
    }
    const r = await reembolsarPagoPorTransferencia({
      pagoId: String(pago.id),
      monto: monto === undefined || monto === null || monto === '' ? null : Number(monto),
      destino: destino as DestinoDeReembolso,
      motivo: String(motivo ?? ''),
      quien: String(req.user.id),
      comprobanteUrl: typeof comprobanteUrl === 'string' ? comprobanteUrl : null,
      aprobacionPropiaDelDueno: esAprobacionPropiaDelDueno(pago, req.user),
    });
    if (r.ok === false) {
      res.status(r.status).json({ success: false, code: r.code, message: r.message });
      return;
    }
    res.json({
      success: true,
      message: r.destino === 'saldo' ? `Se acreditaron $${r.monto.toLocaleString('es-AR')} al saldo del cliente.` : `Quedó registrada la transferencia de $${r.monto.toLocaleString('es-AR')} al banco del cliente.`,
      data: { monto: r.monto, destino: r.destino, completo: r.completo, restante: r.restante },
    });
  } catch (error: any) {
    console.error("Error reembolsando un pago por transferencia:", error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * Upload admin payment proof for client payments
 * POST /api/admin/payments/upload-proof
 * MUST be before parameterized routes like /:paymentId
 */
router.post("/upload-proof", protect, requireRole('admin', 'super_admin', 'owner'), clientProofUpload.single('file'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ success: false, message: "No se subió ningún archivo" });
      return;
    }
    const fileUrl = `/uploads/payment-proofs/${req.file.filename}`;
    res.status(200).json({
      success: true,
      url: fileUrl,
      filename: req.file.filename,
      originalName: req.file.originalname,
      size: req.file.size,
      mimetype: req.file.mimetype
    });
  } catch (error: any) {
    console.error("Error uploading payment proof:", error);
    res.status(500).json({ success: false, message: error.message || "Error al subir comprobante" });
  }
});

/**
 * Create a "nota de comprobante de pago" (extra evidence / note) for a payment.
 * The note is stored as a PaymentProof with kind='note' and isActive=false so it
 * never pollutes the active-receipt queries. Accepts an already-uploaded fileUrl
 * (from /upload-proof) OR a chat attachment URL.
 * POST /api/admin/payments/:paymentId/proof-notes
 */
router.post("/:paymentId/proof-notes", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { paymentId } = req.params;
    if (!isValidUUID(paymentId)) {
      res.status(400).json({ success: false, message: "ID de pago inválido" });
      return;
    }
    const { fileUrl, fileName, fileSize, caption } = req.body || {};
    const hasFile = fileUrl && typeof fileUrl === 'string';
    const captionText = (caption || '').toString().trim();
    // A note needs either a file, a caption, or both (text-only notes are allowed).
    if (!hasFile && !captionText) {
      res.status(400).json({ success: false, message: "Escribí un pie o adjuntá un archivo para la nota." });
      return;
    }

    const payment = await Payment.findByPk(paymentId);
    if (!payment) {
      res.status(404).json({ success: false, message: "Pago no encontrado" });
      return;
    }

    let fileType: string | null = null;
    if (hasFile) {
      const ext = (fileName || fileUrl).split('.').pop()?.toLowerCase() || '';
      fileType = ext === 'pdf' ? 'pdf' : ext === 'png' ? 'png' : ext === 'jpeg' ? 'jpeg' : 'jpg';
    }

    // Sequence = order of this attachment among everything uploaded for the payment
    const existingCount = await PaymentProof.count({ where: { paymentId } });

    const note = await PaymentProof.create({
      paymentId,
      userId: req.user!.id,
      kind: 'note',
      uploadedByRole: 'admin',
      sequence: existingCount + 1,
      isActive: false,
      status: 'approved',
      fileUrl: hasFile ? fileUrl : null,
      fileType,
      fileName: hasFile ? (fileName || fileUrl.split('/').pop() || 'nota') : null,
      fileSize: Number(fileSize) || 0,
      notes: captionText.slice(0, 2000) || null,
      uploadedAt: new Date(),
    } as any);

    // Quien pagó se entera: una notificación con el botón para subir lo que el equipo pide (reporte del dueño, 2026-11-19: «soporte me envió un mensaje desde comprobante y no me
    // llegó la notificación; el mensaje debe tener un botón para subir lo deseado»). Antes la nota quedaba guardada y nadie avisaba. Si la nota la escribe la misma persona que pagó,
    // no se avisa a sí misma.
    if (payment.payerId && String(payment.payerId) !== String(req.user!.id)) {
      try {
        await Notification.create({
          recipientId: payment.payerId,
          type: 'info',
          category: 'payment',
          title: 'Soporte te escribió sobre tu comprobante',
          message: captionText ? captionText.slice(0, 240) : 'Revisá tu comprobante de pago: el equipo te dejó un mensaje.',
          actionUrl: `/payments/${payment.id}/comprobante`,
          actionText: 'Subir comprobante',
          relatedModel: 'Payment',
          relatedId: payment.id,
          sentVia: ['in_app'],
          data: { paymentId: String(payment.id), pideComprobante: true },
        } as any);
      } catch (e: any) {
        console.error('No se pudo avisar de la nota del comprobante:', e?.message);
      }
    }

    void logAudit({
      req, action: 'payment.proof_note.add', category: 'payment', severity: 'low',
      description: `Agregó una nota de comprobante al pago ${paymentId}${caption ? `: ${String(caption).slice(0, 80)}` : ''}`,
      targetModel: 'Payment', targetId: paymentId, metadata: { noteId: note.id, fileUrl },
    });

    res.status(201).json({
      success: true,
      note: {
        id: note.id,
        fileUrl: note.fileUrl,
        fileType: note.fileType,
        fileName: note.fileName,
        caption: note.notes,
        sequence: note.sequence,
        uploadedByRole: note.uploadedByRole,
        uploadedAt: note.uploadedAt,
      },
    });
  } catch (error: any) {
    console.error("Error creating proof note:", error);
    res.status(500).json({ success: false, message: error.message || "Error al crear la nota" });
  }
});

/**
 * El equipo sube un comprobante a un pago (pedido del dueño, 2026-11-15: «en gestión de pagos permitir además subir un comprobante»), sin tener que aprobarlo.
 * Se guarda como comprobante de verificación (kind='admin_verification', no activo): no pisa el recibo del cliente, se ve aparte en la lista y en el visor.
 * Subir un comprobante NO cambia el estado del pago: aprobar o rechazar sigue siendo otra acción.
 * POST /api/admin/payments/:paymentId/admin-proof   { fileUrl (de /upload-proof), fileName?, fileSize?, bankReference?, notes? }
 */
router.post("/:paymentId/admin-proof", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { paymentId } = req.params;
    if (!isValidUUID(paymentId)) {
      res.status(400).json({ success: false, message: "ID de pago inválido" });
      return;
    }
    const { fileUrl, fileName, fileSize, bankReference, notes } = req.body || {};
    // Solo un archivo que acaba de subirse por /upload-proof: la dirección no puede apuntar a otro lado.
    if (typeof fileUrl !== 'string' || !/^\/uploads\/payment-proofs\/[\w.-]+$/.test(fileUrl)) {
      res.status(400).json({ success: false, message: "Subí el archivo del comprobante primero." });
      return;
    }
    const payment = await Payment.findByPk(paymentId);
    if (!payment) {
      res.status(404).json({ success: false, message: "Pago no encontrado" });
      return;
    }

    const referencia = String(bankReference || '').trim().slice(0, 120);
    const repetida = referencia
      ? (await referenciasRepetidas([{ paymentId, bankReference: referencia }]).catch(() => new Map<string, ReferenciaRepetida>())).get(paymentId) ?? null
      : null;
    const ext = (fileUrl.split('.').pop() || 'jpg').toLowerCase();
    const fileType = ['pdf', 'png', 'jpeg', 'jpg'].includes(ext) ? ext : 'jpg';
    const existingCount = await PaymentProof.count({ where: { paymentId } });

    const proof = await PaymentProof.create({
      paymentId,
      userId: req.user!.id,
      kind: 'admin_verification',
      uploadedByRole: 'admin',
      sequence: existingCount + 1,
      fileUrl,
      fileType,
      fileName: String(fileName || fileUrl.split('/').pop() || 'comprobante').slice(0, 255),
      fileSize: Number(fileSize) || 0,
      bankReference: referencia || null,
      status: 'approved',
      verifiedBy: req.user!.id,
      verifiedAt: new Date(),
      notes: [referencia ? `Referencia: ${referencia}` : null, repetida ? `⚠ ${describirReferenciaRepetida(repetida)}` : null, String(notes || '').trim().slice(0, 1500) || null].filter(Boolean).join(' | ') || null,
      isActive: false,
      uploadedAt: new Date(),
    } as any);

    void logAudit({
      req, action: 'payment.proof_upload', category: 'payment', severity: 'low',
      description: `Subió un comprobante al pago ${paymentId}${referencia ? ` (referencia ${referencia})` : ''}`,
      targetModel: 'Payment', targetId: paymentId, metadata: { proofId: proof.id, fileUrl, comprobanteDuplicado: repetida ? true : undefined },
    });

    res.status(201).json({ success: true, message: 'Comprobante guardado.', proof: { id: proof.id, fileUrl, fileType, bankReference: referencia || null, comprobanteDuplicado: repetida ?? null } });
  } catch (error: any) {
    console.error("Error subiendo el comprobante de un pago:", error);
    res.status(500).json({ success: false, message: error.message || "Error al guardar el comprobante" });
  }
});

/**
 * List every proof + note for a payment (receipts and notes), ordered by upload.
 * GET /api/admin/payments/:paymentId/proofs
 */
router.get("/:paymentId/proofs", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { paymentId } = req.params;
    if (!isValidUUID(paymentId)) {
      res.status(400).json({ success: false, message: "ID de pago inválido" });
      return;
    }
    const proofs = await PaymentProof.findAll({
      where: { paymentId },
      include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email'] }],
      order: [['sequence', 'ASC'], ['uploadedAt', 'ASC']],
    });
    // «Comprobante duplicado»: el mismo número de operación en otro pago. Se calcula al leer (ver services/comprobanteDuplicado.ts).
    // Un comprobante a la vez: así cada uno lleva SU marca aunque el pago tenga dos números distintos.
    const marcaDe = new Map<string, ReferenciaRepetida>();
    for (const p of proofs as any[]) {
      if (p.kind === 'note' || !p.bankReference) continue;
      const m = (await referenciasRepetidas([{ paymentId, bankReference: p.bankReference }])).get(paymentId);
      if (m) marcaDe.set(String(p.id), m);
    }

    const map = (p: any) => ({
      comprobanteDuplicado: marcaDe.get(String(p.id)) ?? null,
      id: p.id,
      kind: p.kind || 'client_receipt',
      fileUrl: p.fileUrl,
      fileType: p.fileType,
      fileName: p.fileName,
      caption: p.notes,
      status: p.status,
      sequence: p.sequence,
      uploadedByRole: p.uploadedByRole,
      uploadedBy: p.user ? { id: p.user.id, name: p.user.name } : null,
      uploadedAt: p.uploadedAt,
      isActive: p.isActive,
      // «Ya pagué»: lo que declaró quien transfirió, para cruzarlo con el extracto
      bankReference: p.bankReference ?? null,
      senderName: p.senderName ?? null,
      senderDocument: p.senderDocument ?? null,
      senderBankName: p.senderBankName ?? null,
      transferDate: p.transferDate ?? null,
      transferAmount: p.transferAmount != null ? Number(p.transferAmount) : null,
    });

    res.json({
      success: true,
      receipts: proofs.filter((p: any) => p.kind !== 'note').map(map),
      notes: proofs.filter((p: any) => p.kind === 'note').map(map),
    });
  } catch (error: any) {
    console.error("Error listing payment proofs:", error);
    res.status(500).json({ success: false, message: error.message || "Error al listar comprobantes" });
  }
});

/**
 * List refunds (devoluciones) — refunds are credited to a user's balance as
 * BalanceTransaction(type='refund'). Connected to transactions (each refund is a
 * balance movement) and to withdrawals (the refunded balance can be withdrawn).
 * GET /api/admin/payments/refunds
 */
router.get("/refunds", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { limit = '50', offset = '0' } = req.query;
    const { count, rows } = await BalanceTransaction.findAndCountAll({
      where: { type: 'refund' },
      include: [{ association: 'user', attributes: ['id', 'name', 'email'], required: false }],
      order: [['createdAt', 'DESC']],
      limit: Number(limit),
      offset: Number(offset),
    });

    const refunds = rows
      .filter((r: any) => !((r.user?.email || '').match(/@(example|test)\.com$/)))
      .map((r: any) => {
        const meta = r.metadata || {};
        return {
          id: r.id,
          userId: r.userId,
          user: r.user ? { id: r.user.id, name: r.user.name, email: r.user.email } : null,
          amount: Number(r.amount) || 0,
          balanceAfter: Number(r.balanceAfter) || 0,
          status: r.status,
          description: r.description,
          reason: meta.reason || null,
          jobId: meta.jobId || null,
          relatedContractId: r.relatedContractId || null,
          relatedPaymentId: r.relatedPaymentId || null,
          createdAt: r.createdAt,
        };
      });

    res.json({
      success: true,
      data: {
        refunds,
        pagination: { total: count, limit: Number(limit), offset: Number(offset) },
      },
    });
  } catch (error: any) {
    console.error("Error listing refunds:", error);
    res.status(500).json({ success: false, message: error.message || "Error al listar devoluciones" });
  }
});

/**
 * Detect a reused operation/transaction number across DIFFERENT payments.
 * Keyed on the reference, NOT the amount (two jobs may share an amount legitimately).
 * GET /api/admin/payments/check-reference?reference=X&excludePaymentId=Y
 */
router.get("/check-reference", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const reference = ((req.query.reference as string) || '').trim();
    const excludePaymentId = (req.query.excludePaymentId as string) || '';
    if (!reference) {
      res.json({ success: true, duplicate: false, matches: [] });
      return;
    }
    const where: any = { bankReference: { [Op.iLike]: reference } };
    if (excludePaymentId && isValidUUID(excludePaymentId)) {
      where.paymentId = { [Op.ne]: excludePaymentId };
    }
    const proofs = await PaymentProof.findAll({
      where,
      include: [{
        model: Payment,
        as: 'payment',
        attributes: ['id', 'amount', 'status'],
        include: [{ association: 'payer', attributes: ['name', 'email'] }],
      }],
      order: [['uploadedAt', 'DESC']],
      limit: 10,
    });
    const matches = proofs.map((p: any) => ({
      proofId: p.id,
      paymentId: p.paymentId,
      reference: p.bankReference,
      status: p.status,
      uploadedAt: p.uploadedAt,
      payerName: p.payment?.payer?.name || null,
      amount: p.payment ? Number(p.payment.amount) || null : null,
    }));
    res.json({ success: true, duplicate: matches.length > 0, matches });
  } catch (error: any) {
    console.error("Error checking reference:", error);
    res.status(500).json({ success: false, message: error.message || "Error al verificar la referencia" });
  }
});

/**
 * Get all payments pending verification (admin only)
 * GET /api/admin/payments/pending
 * Muestra TODOS los pagos pendientes: MercadoPago y transferencias bancarias
 */
router.get("/pending", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const {
      status,
      search,
      paymentType,
      limit = '50',
      offset = '0',
      dateFrom,
      dateTo,
      minAmount,
      maxAmount,
      sortBy = 'createdAt',
      sortOrder = 'DESC'
    } = req.query;

    const where: any = {};

    // "Pendiente Verificacion" is defined by what it is NOT.
    //
    // It used to list two statuses by name, pending_verification and pending.
    // Payment.status has fifteen values and the tabs together named six of
    // them, so a payment sitting in processing, approved, awaiting_confirmation,
    // completed, failed, refunded or cancelled belonged to no tab at all: it
    // showed under "Todos" and nowhere else. An admin filtering for unverified
    // payments was being told, wrongly, that there were none.
    //
    // Naming the resolved states instead means a payment can only leave this
    // list by actually reaching one of them -- and any status added later
    // surfaces here for review rather than disappearing from the panel.
    // Condiciones sueltas que se juntan con AND (la búsqueda ocupa `Op.or`).
    const condiciones: any[] = [];
    if (status === 'all') {
      // no status constraint
    } else if (status === 'devueltos') {
      // «Devueltos» (pedido del dueño, 2026-11-20): pagos con algo devuelto por Mercado Pago, cerrados como devueltos o con devoluciones anotadas (las nuevas traen la
      // regla usada, el monto, el medio y el comprobante).
      condiciones.push(literal(`("Payment"."status" = 'refunded' OR COALESCE("Payment"."refunded_amount", 0) > 0 OR ("Payment"."metadata"->'devoluciones') IS NOT NULL)`));
    } else if (status && status !== 'unverified') {
      where.status = status;
    } else {
      where.status = { [Op.notIn]: RESOLVED_PAYMENT_STATUSES };
    }

    // Free-text search, applied in SQL.
    //
    // It used to run in the browser over whatever rows had already loaded,
    // and this query is capped at 50 rows per status. So searching an id
    // found it under "Todos" and not under "Pendiente Verificacion": the row
    // simply was not in the page being filtered. Searching inside a filter
    // has to reach the whole set, not the visible slice of it.
    if (search && String(search).trim()) {
      const q = String(search).trim();
      const like = { [Op.iLike]: "%" + q + "%" };
      const or: any[] = [
        { description: like },
        { paymentType: like },
        { paymentMethod: like },
      ];
      // Cast uuid columns only when the term could be one. The value is
      // reduced to uuid characters first, so nothing else can reach the SQL.
      const uuidish = q.toLowerCase().replace(/[^0-9a-f-]/g, "");
      if (uuidish.length >= 4 && uuidish.length === q.length) {
        for (const col of ["id", "payer_id", "contract_id"]) {
          or.push(literal(`CAST("Payment"."${col}" AS TEXT) ILIKE '%${uuidish}%'`));
        }
      }
      where[Op.or] = or;
    }
    // Filter by payment type
    if (paymentType) {
      where.paymentType = paymentType;
    }

    // Los intentos de pago sin completar (se tocó «Pagar» varias veces) no se listan por su cuenta: van anidados bajo el último pago de esa operación
    // (pedido del dueño, 2026-11-13). Con una búsqueda o un filtro de otro estado se ven todos (el pago que los lleva podría quedar fuera del resultado).
    const ocultaIntentos = !(search && String(search).trim()) && (!status || ['all', 'unverified', 'pending'].includes(String(status)));
    if (ocultaIntentos) condiciones.push(literal(`NOT ${SQL_ES_UN_INTENTO_ANIDADO}`));
    // En «Pendiente verificación», los intentos que nunca se pagaron no van en la lista: se devuelven aparte (`sinPagar`) y la pantalla los muestra plegados.
    const apartaLosSinPagar = ocultaIntentos && (!status || ['unverified', 'pending'].includes(String(status)));
    const condicionesSinPagar = [...condiciones, literal(SQL_SIN_SENAL_DE_DINERO)];
    if (apartaLosSinPagar) condiciones.push(literal(`NOT ${SQL_SIN_SENAL_DE_DINERO}`));
    if (condiciones.length) where[Op.and] = condiciones;

    // Date range filter
    if (dateFrom || dateTo) {
      where.createdAt = {};
      if (dateFrom) {
        where.createdAt[Op.gte] = fechaDelPedido(dateFrom);
      }
      if (dateTo) {
        // Add 1 day to include the end date
        const endDate = fechaDelPedido(dateTo);
        endDate.setDate(endDate.getDate() + 1);
        where.createdAt[Op.lt] = endDate;
      }
    }

    // Amount range filter
    if (minAmount || maxAmount) {
      where.amount = {};
      if (minAmount) {
        where.amount[Op.gte] = parseFloat(minAmount as string);
      }
      if (maxAmount) {
        where.amount[Op.lte] = parseFloat(maxAmount as string);
      }
    }

    // Determine sort field and order
    const validSortFields = ['createdAt', 'amount', 'status'];
    const sortField = validSortFields.includes(sortBy as string) ? sortBy as string : 'createdAt';
    const orderDirection = (sortOrder as string).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    const payments = await Payment.findAll({
      where,
      limit: parseInt(limit as string),
      offset: parseInt(offset as string),
      order: [[sortField, orderDirection]],
      include: [
        {
          model: User,
          as: 'payer',
          attributes: ['id', 'username', 'email', 'name', 'phone', 'dni', 'address', 'bankingInfo']
        },
        {
          model: User,
          as: 'recipient',
          attributes: ['id', 'username', 'email', 'name', 'phone', 'dni', 'address', 'bankingInfo']
        },
        {
          model: Contract,
          as: 'contract',
          required: false,
          attributes: ['id', 'status', 'price', 'allocatedAmount', 'clientId', 'doerId', 'jobId', 'clientConfirmed', 'doerConfirmed', 'commission', 'escrowStatus', 'paymentStatus', 'startDate', 'endDate', 'clientConfirmedAt'],
          include: [
            {
              model: Job,
              as: 'job',
              attributes: ['id', 'title', 'description', 'category']
            },
            {
              model: User,
              as: 'client',
              attributes: ['id', 'name', 'email', 'phone', 'bankingInfo']
            },
            {
              model: User,
              as: 'doer',
              attributes: ['id', 'name', 'email', 'phone', 'dni', 'address', 'bankingInfo']
            }
          ]
        },
        {
          model: PaymentProof,
          as: 'proofs',
          where: { isActive: true },
          required: false,
          include: [
            {
              model: User,
              as: 'user',
              attributes: ['id', 'username', 'email']
            }
          ]
        }
      ]
    });

    // Get related jobs for job publication and budget increase payments
    const paymentsWithJobs = await Promise.all(payments.map(async (payment) => {
      const paymentObj = payment.toJSON();

      // Handle job_publication and budget_increase payments
      if (payment.paymentType === 'job_publication' || payment.paymentType === 'budget_increase') {
        const job = await Job.findOne({
          where: { publicationPaymentId: payment.id },
          attributes: ['id', 'title', 'status', 'price', 'category', 'pendingNewPrice', 'pendingPaymentAmount', 'priceChangeReason', 'clientId', 'priceHistory'],
          include: [
            {
              model: User,
              as: 'client',
              attributes: ['id', 'name', 'email', 'phone', 'bankingInfo']
            }
          ]
        });

        return {
          ...paymentObj,
          job: job?.toJSON(),
          // Información clave para el admin
          paymentMethod: metodoDelPago(payment),
          hasProof: paymentObj.proofs && paymentObj.proofs.length > 0,
          isMercadoPago: metodoDelPago(payment) === 'MercadoPago',
          displayInfo: {
            title: job?.title || 'Publicación de trabajo',
            type: payment.paymentType,
            amount: payment.amount,
            payer: paymentObj.payer,
            status: payment.status,
            createdAt: payment.createdAt,
            mercadopagoId: payment.mercadopagoPaymentId
          }
        };
      }

      // Contract payments already have the contract included
      if (payment.contractId) {
        return {
          ...paymentObj,
          // Información clave para el admin
          paymentMethod: metodoDelPago(payment),
          hasProof: paymentObj.proofs && paymentObj.proofs.length > 0,
          isMercadoPago: metodoDelPago(payment) === 'MercadoPago',
          displayInfo: {
            title: paymentObj.contract?.job?.title || 'Contrato',
            type: payment.paymentType,
            amount: payment.amount,
            payer: paymentObj.payer,
            recipient: paymentObj.recipient,
            contract: paymentObj.contract,
            status: payment.status,
            createdAt: payment.createdAt,
            mercadopagoId: payment.mercadopagoPaymentId
          }
        };
      }

      return {
        ...paymentObj,
        paymentMethod: metodoDelPago(payment),
        hasProof: paymentObj.proofs && paymentObj.proofs.length > 0,
        isMercadoPago: metodoDelPago(payment) === 'MercadoPago'
      };
    }));

    // El comprobante que sube la administración al verificar (kind 'admin_verification') se guarda aparte del recibo del cliente y NO activo, para no pisarlo.
    // La lista solo traía los activos, así que un pago verificado con el comprobante de la administración se veía como «Sin comprobante» y parecía que no se había guardado.
    const idsDeLaPagina = payments.map((p) => String(p.id));
    const delAdmin: any[] = idsDeLaPagina.length
      ? await PaymentProof.findAll({
          where: { paymentId: { [Op.in]: idsDeLaPagina }, kind: 'admin_verification' } as any,
          attributes: ['id', 'paymentId', 'fileUrl', 'fileType', 'fileName', 'status', 'bankReference', 'senderBankName', 'uploadedAt'],
          order: [['uploadedAt', 'ASC']],
        })
      : [];
    const delAdminPorPago = new Map<string, any[]>();
    for (const c of delAdmin) {
      const k = String(c.paymentId);
      delAdminPorPago.set(k, [...(delAdminPorPago.get(k) ?? []), c.toJSON()]);
    }
    // «Comprobante duplicado»: el mismo número de operación en otro pago. Se deja pasar pero se marca (services/comprobanteDuplicado.ts).
    const repetidas = await referenciasRepetidas(
      payments.flatMap((p: any) => {
        const referencias = [...(p.proofs ?? []), ...(delAdminPorPago.get(String(p.id)) ?? [])];
        return referencias.map((r: any) => ({ paymentId: String(p.id), bankReference: r.bankReference }));
      }),
    );
    // Enlaces para ir al trabajo y al contrato de cada pago. Un pago de contrato trae su contrato; uno de publicación, su trabajo; una cotización pagada que
    // todavía no se vinculó solo recuerda su propuesta: de ahí salen el trabajo y, si es uno solo, el contrato (marcado «sin vincular»).
    const propuestaIds = [...new Set((payments as any[]).filter((p) => !p.contractId && p.metadata?.proposalId).map((p) => String(p.metadata.proposalId)))];
    const propuestas: any[] = propuestaIds.length ? await Proposal.findAll({ where: { id: { [Op.in]: propuestaIds } } as any, attributes: ['id', 'jobId', 'freelancerId'] }) : [];
    const propuestaPorId = new Map<string, any>(propuestas.map((p) => [String(p.id), p]));
    const trabajosDePropuestas: any[] = propuestas.length ? await Job.findAll({ where: { id: { [Op.in]: [...new Set(propuestas.map((p) => String(p.jobId)))] } } as any, attributes: ['id', 'title'] }) : [];
    const trabajoPorId = new Map<string, any>(trabajosDePropuestas.map((j) => [String(j.id), j]));
    const contratosDePropuestas: any[] = propuestas.length
      ? await Contract.findAll({ where: { jobId: { [Op.in]: [...trabajoPorId.keys()] } } as any, attributes: ['id', 'jobId', 'doerId', 'clientId', 'status'] })
      : [];

    const enlacesDe = (row: any, original: any) => {
      let trabajo: { id: string; title: string | null } | null = null;
      let contrato: { id: string; sinVincular: boolean } | null = null;
      if (row.contract?.id) {
        contrato = { id: String(row.contract.id), sinVincular: false };
        if (row.contract.job?.id) trabajo = { id: String(row.contract.job.id), title: row.contract.job.title ?? null };
      }
      if (!trabajo && row.job?.id) trabajo = { id: String(row.job.id), title: row.job.title ?? null };
      if (!contrato && !original.contractId && original.metadata?.proposalId) {
        const prop = propuestaPorId.get(String(original.metadata.proposalId));
        if (prop) {
          const t = trabajoPorId.get(String(prop.jobId));
          if (!trabajo && t) trabajo = { id: String(t.id), title: t.title ?? null };
          const candidatos = contratosDePropuestas.filter(
            (c) => String(c.jobId) === String(prop.jobId) && String(c.doerId) === String(prop.freelancerId) && String(c.clientId) === String(original.payerId) && !['cancelled', 'rejected'].includes(String(c.status)),
          );
          if (candidatos.length === 1) contrato = { id: String(candidatos[0].id), sinVincular: true };
        }
      }
      return { trabajo, contrato };
    };
    const originalPorId = new Map<string, any>((payments as any[]).map((p) => [String(p.id), p]));

    // La situación de cada pago, de punta a punta (pedido del dueño, 2026-11-12: el estado tiene que ser descriptivo —«falta pagar al trabajador»— y todo debe
    // decir lo mismo): sale de la MISMA cuenta que el panel de Publicaciones (`services/panelDePublicaciones.ts` → `shared/admin/resumenDePublicacion.ts`).
    const trabajoDeCadaPago = new Map<string, string>();
    for (const row of paymentsWithJobs as any[]) {
      const idT = row.jobId ?? row.contract?.jobId ?? row.job?.id ?? enlacesDe(row, originalPorId.get(String(row.id)) ?? row).trabajo?.id ?? null;
      if (idT) trabajoDeCadaPago.set(String(row.id), String(idT));
    }
    const trabajosDeLaPagina: any[] = trabajoDeCadaPago.size
      ? await Job.findAll({
          where: { id: { [Op.in]: [...new Set(trabajoDeCadaPago.values())] } } as any,
          attributes: ['id', 'status', 'publicationPaid', 'publicationPaymentId', 'cancellationRequestedAt'],
        })
      : [];
    const resumenes = await resumenesDeTrabajos(trabajosDeLaPagina);

    // Los intentos de pago anteriores de cada pago de esta página: solo rastro (nunca movieron dinero).
    const intentosPorPago = new Map<string, any[]>();
    if (ocultaIntentos && payments.length > 0) {
      const candidatos: any[] = await Payment.findAll({
        where: {
          status: { [Op.in]: [...ESTADOS_SIN_PAGO] },
          payerId: { [Op.in]: [...new Set((payments as any[]).map((p) => p.payerId).filter(Boolean))] },
          paymentType: { [Op.in]: [...new Set((payments as any[]).map((p) => p.paymentType))] },
        } as any,
        attributes: ['id', 'status', 'payerId', 'paymentType', 'jobId', 'contractId', 'metadata', 'createdAt', 'amount', 'description', 'paymentMethod', 'mercadopagoPaymentId'],
        order: [['createdAt', 'ASC']],
        limit: 500,
      });
      const paraEmparejar = (p: any) => ({ id: String(p.id), status: p.status, payerId: p.payerId, paymentType: p.paymentType, jobId: p.jobId, metadataJobId: p.metadata?.jobId, contractId: p.contractId, descripcion: p.description, monto: p.amount, createdAt: p.createdAt });
      const porId = new Map<string, any>(candidatos.map((c) => [String(c.id), c]));
      for (const [pagoId, intentos] of emparejarIntentos((payments as any[]).map(paraEmparejar), candidatos.map(paraEmparejar))) {
        intentosPorPago.set(pagoId, intentos.map((i) => {
          const c = porId.get(i.id);
          return { id: String(c.id), createdAt: c.createdAt, status: c.status, amount: c.amount, paymentMethod: c.paymentMethod };
        }));
      }
    }

    // Los pagos hechos con SALDO se distinguen de una transferencia y dicen cuánto saldo había antes de pagar y cuánto quedó (pedido del dueño, 2026-12-05).
    const saldosDeLaPagina = await saldosDePagos(
      (paymentsWithJobs as any[]).map((r) => ({ id: String(r.id), payerId: r.payerId, amount: r.amount, createdAt: r.createdAt, paymentMethod: r.paymentMethod, jobId: r.job?.id ?? r.jobId ?? null })),
    );

    const { plazosDelContrato } = await import('../../services/liberacionDeSaldo.js');
    const plazosPorPago = new Map<string, unknown>();
    for (const row of paymentsWithJobs as any[]) {
      if (['contract_payment', 'escrow_deposit'].includes(String(row.paymentType))) plazosPorPago.set(String(row.id), await plazosDelContrato(row.contract ?? null, row));
    }
    const conComprobantes = paymentsWithJobs.map((row: any) => {
      const adminProofs = delAdminPorPago.get(String(row.id)) ?? [];
      const idTrabajo = trabajoDeCadaPago.get(String(row.id)) ?? null;
      const resumen = idTrabajo ? resumenes.get(idTrabajo) ?? null : null;
      return {
        ...row,
        adminProofs,
        hasProof: Boolean(row.hasProof) || adminProofs.length > 0,
        // Con saldo no hay pasarela ni comprobante; `saldoDelPago` (antes / descontado / después) es null si el asiento no aparece (datos viejos).
        pagadoConSaldo: pagadoConSaldo(row.paymentMethod),
        saldoDelPago: saldosDeLaPagina.get(String(row.id)) ?? null,
        comprobanteDuplicado: repetidas.get(String(row.id)) ?? null,
        intentos: intentosPorPago.get(String(row.id)) ?? [],
        enlaces: enlacesDe(row, originalPorId.get(String(row.id)) ?? row),
        // Las devoluciones de este pago con todo lo que las explica (regla usada, comisión, monto, medio, comprobante). Las anteriores a este registro solo traen el monto.
        devoluciones: Array.isArray(row.metadata?.devoluciones)
          ? row.metadata.devoluciones
          : Number(row.refundedAmount) > 0
            ? [{ id: 'anterior', fecha: row.refundedAt ?? null, monto: Number(row.refundedAmount), opcion: null, cancelacion: null, comisionDescontada: null, medio: row.mercadopagoPaymentId ? 'mercadopago' : null, comprobanteUrl: null, motivo: null, porNombre: null, anterior: true }]
            : [],
        situacion: resumen ? { trabajoId: idTrabajo, estadoFinal: resumen.estadoFinal, contrato: resumen.contrato, pago: resumen.pago, alerta: resumen.alerta } : null,
        // Si el pago es por una modificación del monto: de cuánto a cuánto y por qué (dueño, 2026-12-23). Se aprueba igual que antes.
        cambioDeMonto: cambioDeMontoDelPago(row, row.job ?? null),
        // Las fechas de lo que sigue con la plata del contrato: inicio, fin y desde cuándo se le paga al trabajador (dueño, 2026-12-24).
        plazos: plazosPorPago.get(String(row.id)) ?? null,
      };
    });

    const total = await Payment.count({ where });

    // Los intentos que nunca se pagaron, con quién y de qué eran. Los intentos anteriores de cada uno quedan contados en el suyo.
    let sinPagar: any[] = [];
    if (apartaLosSinPagar) {
      const filas: any[] = await Payment.findAll({
        where: { ...where, [Op.and]: condicionesSinPagar },
        attributes: ['id', 'status', 'payerId', 'paymentType', 'jobId', 'contractId', 'metadata', 'createdAt', 'amount', 'currency', 'description', 'paymentMethod'],
        include: [{ model: User, as: 'payer', attributes: ['id', 'name', 'email'] }],
        order: [['createdAt', 'DESC']],
        limit: 200,
      });
      const anteriores: any[] = filas.length
        ? await Payment.findAll({
            where: { status: { [Op.in]: [...ESTADOS_SIN_PAGO] }, payerId: { [Op.in]: [...new Set(filas.map((p) => p.payerId))] } } as any,
            attributes: ['id', 'status', 'payerId', 'paymentType', 'jobId', 'contractId', 'metadata', 'createdAt', 'amount', 'description'],
            limit: 500,
          })
        : [];
      const par = (p: any) => ({ id: String(p.id), status: p.status, payerId: p.payerId, paymentType: p.paymentType, jobId: p.jobId, metadataJobId: p.metadata?.jobId, contractId: p.contractId, descripcion: p.description, monto: p.amount, createdAt: p.createdAt });
      const deCadaUno = emparejarIntentos(filas.map(par), anteriores.map(par));
      sinPagar = filas.map((p) => ({
        id: String(p.id),
        createdAt: p.createdAt,
        paymentType: p.paymentType,
        paymentMethod: p.paymentMethod,
        amount: p.amount,
        currency: p.currency,
        descripcion: p.description,
        pagador: p.payer ? { id: p.payer.id, name: p.payer.name, email: p.payer.email } : null,
        intentosAnteriores: deCadaUno.get(String(p.id))?.length ?? 0,
      }));
    }

    res.json({
      success: true,
      data: conComprobantes,
      sinPagar,
      pagination: {
        total,
        limit: parseInt(limit as string),
        offset: parseInt(offset as string)
      }
    });
  } catch (error: any) {
    console.error("Get pending payments error:", error);
    res.status(500).json({ success: false, message: error.message || "Error obteniendo pagos pendientes" });
  }
});

/**
 * Get payment details with proof (admin only)
 * GET /api/admin/payments/:paymentId
 */
router.get("/:paymentId", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { paymentId } = req.params;

    // Validate UUID to prevent PostgreSQL errors
    if (!isValidUUID(paymentId)) {
      res.status(400).json({ success: false, message: "ID de pago inválido" });
      return;
    }

    const payment = await Payment.findByPk(paymentId, {
      include: [
        {
          model: User,
          as: 'payer',
          attributes: ['id', 'username', 'email', 'name', 'phone', 'dni', 'address', 'bankingInfo']
        },
        {
          model: User,
          as: 'recipient',
          attributes: ['id', 'username', 'email', 'name', 'phone', 'dni', 'address', 'bankingInfo']
        },
        {
          model: Contract,
          as: 'contract',
          required: false,
          include: [
            {
              model: Job,
              as: 'job',
              attributes: ['id', 'title', 'description', 'category', 'price']
            },
            {
              model: User,
              as: 'client',
              attributes: ['id', 'name', 'email', 'phone', 'bankingInfo']
            },
            {
              model: User,
              as: 'doer',
              attributes: ['id', 'name', 'email', 'phone', 'dni', 'address', 'bankingInfo']
            }
          ]
        },
        {
          model: PaymentProof,
          as: 'proofs',
          order: [['uploadedAt', 'DESC']],
          include: [
            {
              model: User,
              as: 'user',
              attributes: ['id', 'username', 'email']
            },
            {
              model: User,
              as: 'verifier',
              attributes: ['id', 'username', 'email']
            }
          ]
        }
      ]
    });

    if (!payment) {
      res.status(404).json({ success: false, message: "Pago no encontrado" });
      return;
    }

    const paymentData = payment.toJSON();

    // Get related job if job publication or budget increase payment
    if (payment.paymentType === 'job_publication' || payment.paymentType === 'budget_increase') {
      const job = await Job.findOne({
        where: { publicationPaymentId: paymentId },
        include: [
          {
            model: User,
            as: 'client',
            attributes: ['id', 'name', 'email', 'phone', 'bankingInfo']
          }
        ]
      });

      if (job) {
        paymentData.job = job.toJSON();
      }
    }

    // Cómo se pagó: la MISMA cuenta que la lista (`metodoDelPago`). Antes acá todo pago sin id de Mercado Pago figuraba como «Transferencia Bancaria», también el
    // que se pagó con saldo (pedido del dueño, 2026-12-05).
    paymentData.paymentMethod = metodoDelPago(payment);
    paymentData.isMercadoPago = metodoDelPago(payment) === 'MercadoPago';
    paymentData.pagadoConSaldo = pagadoConSaldo(payment.paymentMethod);
    paymentData.saldoDelPago = paymentData.pagadoConSaldo
      ? (await saldosDePagos([{ id: String(payment.id), payerId: payment.payerId, amount: payment.amount, createdAt: payment.createdAt, paymentMethod: payment.paymentMethod, jobId: paymentData.job?.id ?? (payment as any).jobId ?? null }])).get(String(payment.id)) ?? null
      : null;
    paymentData.hasProof = paymentData.proofs && paymentData.proofs.length > 0;

    // Add summary info for admin
    paymentData.adminSummary = {
      requiresAction: needsVerification(payment.status),
      paymentMethod: metodoDelPago(payment),
      pagadoConSaldo: paymentData.pagadoConSaldo,
      saldoDelPago: paymentData.saldoDelPago,
      mercadopagoId: payment.mercadopagoPaymentId,
      amount: payment.amount,
      currency: payment.currency,
      type: payment.paymentType,
      status: payment.status,
      createdAt: payment.createdAt,
      payer: {
        id: paymentData.payer?.id,
        name: paymentData.payer?.name,
        email: paymentData.payer?.email,
        phone: paymentData.payer?.phone,
        bankingInfo: paymentData.payer?.bankingInfo
      },
      recipient: paymentData.recipient ? {
        id: paymentData.recipient?.id,
        name: paymentData.recipient?.name,
        email: paymentData.recipient?.email,
        phone: paymentData.recipient?.phone,
        dni: paymentData.recipient?.dni,
        address: paymentData.recipient?.address,
        bankingInfo: paymentData.recipient?.bankingInfo
      } : null
    };

    res.json({
      success: true,
      data: paymentData
    });
  } catch (error: any) {
    console.error("Get payment error:", error);
    res.status(500).json({ success: false, message: error.message || "Error obteniendo pago" });
  }
});

/** Estados de un pago desde los que un administrador lo aprueba: todavía no se aprobó, ni se rechazó, ni se devolvió. */
const ESTADOS_QUE_SE_APRUEBAN = ESTADOS_DEL_PAGO_QUE_SE_APRUEBAN as string[];
/** Dónde queda un archivo subido por `/upload-proof`: un comprobante que el panel manda a aprobar no puede apuntar a otro lado. */
const RUTA_DE_COMPROBANTE_SUBIDO = /^\/uploads\/payment-proofs\/[\w.-]+$/;
/** Estados de una publicación que todavía espera su pago: aprobarlo la publica. De cualquier otro estado no se la mueve. */
const PUBLICACION_ESPERANDO_EL_PAGO = ['draft', 'pending_payment', 'pending_approval'];

/**
 * Lo que dice Mercado Pago de este pago AHORA. Un pago de Mercado Pago existe en DOS lugares (DOAPP y Mercado Pago) y los dos tienen que decir lo
 * mismo antes de aprobarlo o rechazarlo: aprobar lo que Mercado Pago no cobró regala una publicación, y rechazar lo que Mercado Pago sí cobró deja al
 * cliente sin su trabajo y sin su plata. `aplica` es false si el pago no pasó por Mercado Pago (una transferencia, un pago con saldo): ahí no hay
 * otro lugar donde mirar. `disponible` es false si no se pudo consultar: en ese caso no se decide a ciegas.
 */
async function estadoEnMercadoPago(payment: any): Promise<{ aplica: boolean; disponible: boolean; status?: string; devuelto?: number; monto?: number }> {
  if (!payment?.mercadopagoPaymentId) return { aplica: false, disponible: true };
  try {
    const mercadoPagoService = (await import("../../services/mercadopago.js")).default;
    const vivo: any = await mercadoPagoService.getPayment(String(payment.mercadopagoPaymentId), 'mercadopago');
    if (!vivo) return { aplica: true, disponible: false };
    return { aplica: true, disponible: true, status: String(vivo.status || ''), devuelto: Number(vivo.transaction_amount_refunded) || 0, monto: Number(vivo.transaction_amount) || 0 };
  } catch {
    return { aplica: true, disponible: false };
  }
}

const MP_NO_RESPONDE = {
  success: false,
  code: 'MERCADOPAGO_NO_RESPONDE',
  message: 'No pude consultar a Mercado Pago para confirmar este pago, y no se decide a ciegas. Probá de nuevo en un momento.',
};

/**
 * Approve payment proof OR MercadoPago payment (admin only)
 * POST /api/admin/payments/:paymentId/approve
 * Accepts: notes, proofId (optional), proofUrl + bankReference + transferAmount + transferDate (admin-uploaded proof)
 */
router.post("/:paymentId/approve", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    // D-QA-02: aviso para el administrador si la publicación con «No lo sé aún» vence en menos de una hora (o ya se canceló).
    let avisoDelFinAlAdmin: string | null = null;
    let canceladaPorFaltaDeFin = false;
    const { paymentId } = req.params;
    const { notes, proofId, proofUrl, bankReference, transferAmount, transferDate, senderBankName } = req.body;
    const adminId = req.user.id;

    // Validate UUID to prevent PostgreSQL errors
    if (!isValidUUID(paymentId)) {
      res.status(400).json({ success: false, message: "ID de pago inválido" });
      return;
    }

    const payment = await Payment.findByPk(paymentId);
    if (!payment) {
      res.status(404).json({ success: false, message: "Pago no encontrado" });
      return;
    }

    // Nadie aprueba un pago propio (salvo el dueño): si no, nadie más comprueba que el dinero entró.
    const bloqueoPropio = bloqueoPorAprobacionPropia(payment, req.user);
    if (bloqueoPropio) {
      res.status(bloqueoPropio.status).json(bloqueoPropio.body);
      return;
    }

    // El comprobante que sube el administrador tiene que ser un archivo recién subido por el panel (`/upload-proof`), no cualquier dirección.
    if (proofUrl !== undefined && proofUrl !== null && proofUrl !== '' && (typeof proofUrl !== 'string' || !RUTA_DE_COMPROBANTE_SUBIDO.test(proofUrl))) {
      res.status(400).json({ success: false, message: 'Subí el archivo del comprobante primero.' });
      return;
    }
    const comprobanteDelAdmin = typeof proofUrl === 'string' && proofUrl !== '' ? proofUrl : null;

    /**
     * Spec 008, T18e. El pago de una publicación se aprueba con comprobante y aprobarlo la publica, así que antes de tocar nada:
     * - si el cliente pidió cancelarla, no se publica (se aprueba la cancelación desde Publicaciones);
     * - si ya no espera el pago (cancelada, publicada, terminada), aprobar no la mueve: antes la volvía a «publicada» desde cualquier estado;
     * - con transferencia o Binance hace falta un comprobante: el del cliente, uno que subió el administrador antes o el que manda ahora (D4).
     */
    // Un pago ya resuelto sigue de largo: más abajo responde que ya no espera aprobación.
    if (payment.paymentType === 'job_publication' && ESTADOS_QUE_SE_APRUEBAN.includes(String(payment.status))) {
      const publicacion: any = await Job.findOne({ where: { publicationPaymentId: paymentId } });
      if (publicacion?.cancellationRequestedAt) {
        res.status(409).json({
          success: false,
          code: 'CANCELACION_PEDIDA',
          message: 'El cliente pidió cancelar esta publicación: no se publica. Resolvé la cancelación desde Publicaciones.',
        });
        return;
      }
      if (publicacion && !PUBLICACION_ESPERANDO_EL_PAGO.includes(String(publicacion.status))) {
        res.status(409).json({
          success: false,
          code: 'PUBLICACION_NO_ESPERA_EL_PAGO',
          message: `La publicación de este pago está "${publicacion.status}": aprobar el pago no la cambia. Revisala antes en Publicaciones.`,
        });
        return;
      }
      if (MEDIOS_CON_COMPROBANTE_OBLIGATORIO.includes(String(payment.paymentMethod)) && !comprobanteDelAdmin) {
        const comprobantes = await PaymentProof.count({
          where: { paymentId, [Op.or]: [{ isActive: true, status: 'pending' }, { kind: 'admin_verification' }] } as any,
        });
        if (comprobantes === 0) {
          res.status(409).json({
            success: false,
            code: 'FALTA_COMPROBANTE',
            message: 'Con transferencia o Binance se aprueba con un comprobante: el cliente todavía no subió uno. Si te lo mandó por otro lado, subilo vos al aprobar.',
          });
          return;
        }
      }
    }

    // Si el pago pasó por Mercado Pago, Mercado Pago tiene que confirmarlo ahora: aprobado, por el monto y sin devolución. Se mira ANTES de tocar nada.
    const enMp = await estadoEnMercadoPago(payment);
    if (enMp.aplica) {
      if (!enMp.disponible) {
        res.status(503).json(MP_NO_RESPONDE);
        return;
      }
      if (enMp.status !== 'approved' || (enMp.devuelto || 0) > 0) {
        res.status(409).json({
          success: false,
          code: 'MERCADOPAGO_NO_CONFIRMA',
          message: `Mercado Pago dice que este pago está "${enMp.status || 'sin estado'}"${(enMp.devuelto || 0) > 0 ? ` y ya devolvió $${enMp.devuelto}` : ''}: no se aprueba hasta que figure aprobado y sin devolución. Mirá el pago en el panel de Mercado Pago.`,
        });
        return;
      }
      if ((enMp.monto || 0) + 0.01 < (Number(payment.amount) || 0)) {
        res.status(409).json({
          success: false,
          code: 'MERCADOPAGO_MONTO_DISTINTO',
          message: `Mercado Pago cobró $${enMp.monto} y DOAPP esperaba $${Number(payment.amount)}: no se aprueba. Mirá el pago en el panel de Mercado Pago.`,
        });
        return;
      }
    }

    // Determine the correct status based on payment type.
    // Escrow flow (money that ends up with the worker) goes through the full
    // sequence: pending_verification → verified → held_escrow → confirmed_for_payout.
    //   - contract_payment / escrow_deposit: the contract amount.
    //   - budget_increase: the extra budget also goes to the worker, so it must
    //     follow the same escrow flow (NOT jump straight to "completed").
    // Other payments (job_publication, membership, ...) finish at "completed".
    const isEscrowFlow = ['contract_payment', 'escrow_deposit', 'budget_increase'].includes(payment.paymentType);
    // El aumento del presupuesto de un TRABAJO (sin contrato) se aprueba en un paso y termina en "completed", como la publicación, se haya pagado
    // con Mercado Pago, transferencia o Binance (dueño, 2026-12-23: «el admin debe aprobar de la misma manera»). Antes, por transferencia
    // quedaba en "verified" y el panel pedía «Verificar Escrow», un segundo paso que no corresponde: no hay contrato ni garantía todavía.
    // La ampliación de un CONTRATO sí sigue el camino de la garantía (la plata es del trabajador).
    const esAumentoDelTrabajo = payment.paymentType === 'budget_increase' && !payment.contractId;
    const newStatus = isEscrowFlow && !esAumentoDelTrabajo ? 'verified' : 'completed';

    // Un comprobante que ya se procesó no se vuelve a aprobar.
    if (proofId) {
      const elegido = await PaymentProof.findOne({ where: { id: proofId, paymentId, isActive: true } });
      if (elegido && elegido.status !== 'pending') {
        res.status(400).json({ success: false, message: "Este comprobante ya fue procesado" });
        return;
      }
    }

    // Solo se aprueba un pago que está esperando aprobación. Antes este endpoint aprobaba cualquiera: uno ya completado, en garantía, devuelto o
    // rechazado volvía a «completed»/«verified», reabría el trabajo aunque ya estuviera en curso o cancelado y repetía avisos y facturas (con dos
    // toques seguidos al botón alcanzaba). El cambio de estado es un solo UPDATE condicional: si dos aprobaciones llegan juntas, gana una.
    const [reclamados] = await Payment.update(
      { status: newStatus, approvedBy: adminId, approvedAt: new Date(), ...(notes ? { adminNotes: notes } : {}) } as any,
      { where: { id: paymentId, status: { [Op.in]: ESTADOS_QUE_SE_APRUEBAN } } },
    );
    if (reclamados === 0) {
      res.status(409).json({
        success: false,
        code: 'PAYMENT_NOT_PENDING_APPROVAL',
        message: `Este pago ya está "${payment.status}": solo se aprueba un pago que espera aprobación.`,
      });
      return;
    }
    await payment.reload();

    // Un pago de contrato SIN contrato (una cotización pagada antes de que se apruebe el contrato) se vincula acá si le corresponde UN solo contrato, por su propuesta.
    // Antes el vínculo solo se hacía al aprobar el CONTRATO y solo si el pago seguía «pendiente de verificación»: si el administrador aprobaba primero el pago,
    // quedaba suelto para siempre (el contrato no aparecía al buscarlo por su pago y el cobro del trabajador no tenía de dónde salir). Si hay dudas (ningún
    // contrato o varios) no se toca nada: queda el vínculo manual en «Gestión de contratos».
    if (['contract_payment', 'escrow_deposit'].includes(String(payment.paymentType)) && !payment.contractId) {
      try {
        const porPropuesta = (await contratosDeUnPago(payment as any)).filter((c) => c.via === 'propuesta');
        if (porPropuesta.length === 1) {
          const vinculo = await vincularPagoAlContrato(String(payment.id), porPropuesta[0].contratoId);
          if (vinculo.ok) {
            await payment.reload();
            void logAudit({
              req, action: 'payment.link_contract', category: 'payment', severity: 'medium',
              description: `Al aprobar el pago ${paymentId} se vinculó solo al contrato ${vinculo.contratoId} (su propuesta lo identifica).`,
              targetModel: 'Payment', targetId: paymentId, metadata: { contratoId: vinculo.contratoId, via: 'propuesta', automatico: true },
            });
          }
        }
      } catch (e: any) {
        console.error('[approve] no se pudo vincular el pago al contrato (no fatal):', e?.message);
      }
    }

    // «Comprobante duplicado»: si el número de operación ya figura en OTRO pago, se deja pasar (regla del dueño) pero queda marcado: en la nota del comprobante,
    // en la auditoría y en la lista de pagos. Se mira ANTES de guardar el comprobante nuevo para no contarse a sí mismo.
    const referenciaAprobada = String(bankReference || '').trim();
    const repetida = referenciaAprobada
      ? (await referenciasRepetidas([{ paymentId, bankReference: referenciaAprobada }]).catch(() => new Map<string, ReferenciaRepetida>())).get(paymentId) ?? null
      : null;

    // If admin uploaded a proof directly, store it as the ADMIN VERIFICATION proof
    // (kind='admin_verification', isActive=false) so it never replaces the client's
    // receipt in active-proof queries — both are kept and shown separately.
    if (comprobanteDelAdmin && !proofId) {
      const ext = (comprobanteDelAdmin.split('.').pop() || 'jpg').toLowerCase() as any;
      const allowedExts = ['pdf', 'png', 'jpeg', 'jpg'];
      const fileType = allowedExts.includes(ext) ? ext : 'jpg';
      const existingCount = await PaymentProof.count({ where: { paymentId } });
      const comprobanteNuevo: any = await PaymentProof.create({
        paymentId,
        userId: adminId,
        kind: 'admin_verification',
        uploadedByRole: 'admin',
        sequence: existingCount + 1,
        fileUrl: comprobanteDelAdmin,
        fileType,
        fileName: comprobanteDelAdmin.split('/').pop() || 'comprobante-verificacion',
        fileSize: 0,
        senderBankName: senderBankName || null,
        bankReference: bankReference || null,
        status: 'approved',
        verifiedBy: adminId,
        verifiedAt: new Date(),
        notes: [
          bankReference ? `Referencia: ${bankReference}` : null,
          transferAmount ? `Monto: $${transferAmount}` : null,
          transferDate ? `Fecha: ${transferDate}` : null,
          repetida ? `⚠ ${describirReferenciaRepetida(repetida)}` : null,
          notes || null
        ].filter(Boolean).join(' | ') || null,
        isActive: false,
        uploadedAt: new Date(),
      } as any);
      // Queda en la historia (el expediente de la publicación lee el registro de su pago): quién subió el comprobante y con qué referencia.
      void logAudit({
        req, action: 'payment.proof_upload', category: 'payment', severity: 'low',
        description: `Subió un comprobante al pago ${paymentId} al aprobarlo${bankReference ? ` (referencia ${bankReference})` : ''}`,
        targetModel: 'Payment', targetId: paymentId, metadata: { proofId: comprobanteNuevo.id, fileUrl: comprobanteDelAdmin, alAprobar: true, comprobanteDuplicado: repetida ? true : undefined },
      });
    }

    // Check if there's a proof to verify (only for bank transfers with uploaded proofs)
    let proof = null;
    if (proofId) {
      proof = await PaymentProof.findOne({
        where: { id: proofId, paymentId, isActive: true }
      });
    } else {
      // Try to find an active pending proof
      proof = await PaymentProof.findOne({
        where: { paymentId, isActive: true, status: 'pending' }
      });
    }

    // If proof exists, verify it
    if (proof) {
      if (proof.status !== 'pending') {
        res.status(400).json({ success: false, message: "Este comprobante ya fue procesado" });
        return;
      }

      // Update proof
      proof.status = 'approved';
      proof.verifiedBy = adminId;
      proof.verifiedAt = new Date();
      if (bankReference) proof.bankReference = bankReference;
      if (notes) proof.notes = notes;
      await proof.save();
    }
    // If no proof exists, that's OK - we can still approve the payment directly
    // This handles MercadoPago payments and migrated payments without proofs

    void logAudit({
      req, action: 'payment.approve', category: 'payment', severity: 'high',
      description: `Aprobó/verificó el pago ${paymentId} (nuevo estado: ${newStatus})`,
      targetModel: 'Payment', targetId: paymentId,
      metadata: {
        newStatus, bankReference: bankReference || null, amount: Number(payment.amount) || null, aprobacionPropiaDelDueno: esAprobacionPropiaDelDueno(payment, req.user),
        comprobanteDuplicado: repetida ? { referencia: repetida.referencia, otrosPagos: repetida.otrosPagos.map((o) => o.paymentId) } : false,
      },
    });

    console.log(`✅ [ADMIN APPROVE] Payment ${paymentId} approved with status: ${newStatus}`);

    // Generate client payment invoice (async, don't block)
    generateClientPaymentInvoice(paymentId).catch(err =>
      console.error('[Invoice] Failed to generate client invoice:', err.message)
    );

    // Side-effects (job/notification updates) are best-effort: the payment status
    // was already saved above, so a failure here must NOT return a 500 (that made
    // the admin think verification failed while it actually persisted).
    try {
    // Handle job publication payment
    if (payment.paymentType === 'job_publication') {
      const job = await Job.findOne({
        where: { publicationPaymentId: paymentId }
      });

      // Aprobar el pago la publica y la deja revisada por quien aprobó (vio el comprobante). Es un UPDATE condicional: solo si todavía espera
      // el pago (se miró arriba, pero el cliente pudo cancelarla mientras tanto).
      const ahora = new Date();
      const [publicadas] = job
        ? await Job.update(
            { status: 'open', publicationPaid: true, publicationPaidAt: (job as any).publicationPaidAt ?? ahora, reviewedBy: adminId, reviewedAt: ahora } as any,
            { where: { id: job.id, status: { [Op.in]: PUBLICACION_ESPERANDO_EL_PAGO }, cancellationRequestedAt: null } as any },
          )
        : [0];
      if (job && publicadas === 0) {
        console.warn(`[ADMIN APPROVE] Pago ${paymentId} aprobado; su publicación ${job.id} ya no esperaba el pago y no se movió.`);
      }
      if (job && publicadas > 0) {
        await job.reload();
        // El muro público se guarda en memoria un minuto: sin esto, la publicación recién aprobada no aparece hasta que pasa.
        cacheService.delPattern('jobs:*');
        // D-QA-02: con «No lo sé aún», la regla del plazo corre ahora para este trabajo.
        {
          const { revisarElFinAlPublicar } = await import('../../jobs/suspendFlexibleEndDateJobs.js');
          const revision = await revisarElFinAlPublicar(job);
          avisoDelFinAlAdmin = revision.avisoAlAdmin;
          canceladaPorFaltaDeFin = revision.suspendida;
        }

        // Notify job owner. H-08: si se canceló sola al aprobar, el aviso de cancelación ya le explica qué hacer; acá no se le dice «publicado».
        await Notification.create({
          recipientId: job.clientId,
          title: 'Pago aprobado',
          message: canceladaPorFaltaDeFin
            ? `Tu pago para publicar "${job.title}" fue aprobado, pero la publicación no quedó visible: falta la fecha de fin y el plazo para cargarla ya venció. Editala y elegí una fecha nueva para publicarla.`
            : `Tu pago para publicar "${job.title}" fue aprobado. ¡El trabajo está ahora publicado!`,
          type: 'success',
          category: 'payment',
          relatedId: job.id,
          relatedModel: 'Job',
        });
      }
    }

    // Ampliación de un contrato: el precio sube recién acá, con la plata ya
    // acreditada. Se aplica antes que la rama de Job porque una ampliación de
    // contrato no tiene un job con pendingNewPrice asociado.
    if (payment.paymentType === 'budget_increase' && payment.contractId) {
      const contrato = await Contract.findByPk(payment.contractId);

      if (contrato && contrato.extensionPaymentId === paymentId) {
        const extra = Number(contrato.extensionAmount) || 0;
        contrato.price = Number(contrato.price) + extra;
        contrato.commission = Number(contrato.commission) + Number(payment.platformFee || 0);
        contrato.totalPrice = Number(contrato.price) + Number(contrato.commission);
        // Se limpia para que el mismo pago no pueda aplicarse dos veces.
        contrato.extensionAmount = 0;
        await contrato.save();

        await Notification.create({
          recipientId: contrato.doerId,
          title: 'Ampliación confirmada',
          message: `El cliente pagó la ampliación del contrato. El monto acordado se sumó a lo que vas a cobrar.`,
          type: 'success',
          category: 'payment',
          relatedId: contrato.id,
          relatedModel: 'Contract',
        });
      }
    }

    // Aumento de presupuesto de un trabajo: se aplica con el camino común (descuenta el saldo reservado, deja el
    // historial y reactiva el trabajo). El de un contrato se aplicó arriba.
    if (payment.paymentType === 'budget_increase' && !payment.contractId) {
      const { aplicarAumentoDePrecio } = await import('../../services/aumentoDePrecio.js');
      const aplicado = await aplicarAumentoDePrecio(payment, 'admin', adminId);
      if (aplicado.aplicado) {
        console.log(`✅ [ADMIN APPROVE] Budget increase applied: $${aplicado.precioAnterior} -> $${aplicado.precioNuevo} for job ${aplicado.trabajoId}`);
      } else {
        console.warn(`⚠️ [ADMIN APPROVE] Pago de aumento ${paymentId} aprobado pero no hay aumento pendiente en el trabajo: ${aplicado.motivo}`);
        // Queda marcado para que el panel lo muestre: la plata entró y el precio no cambió, hay que devolverla o volver a pedir el cambio (caso 25b).
        await Payment.update(
          { metadata: { ...((payment as any).metadata || {}), aumentoSinAplicar: true, motivoSinAplicar: aplicado.motivo ?? null } } as any,
          { where: { id: paymentId } },
        );
      }
    }

    // Una cotización pagada (todavía sin contrato) que acredita el equipo: se concreta como cuando la acredita Mercado Pago. Queda elegido el
    // trabajador, nace el contrato y el pago queda en su garantía (caso 18, 2026-12-23).
    if (payment.paymentType === 'contract_payment' && !payment.contractId && (payment as any).metadata?.tipo === 'aceptacion_cotizacion') {
      const { concretarCotizacionPagada } = await import('../../services/quotePayment.js');
      const r = await concretarCotizacionPagada(String(paymentId), String(adminId));
      if (!r.ok) console.warn(`⚠️ [ADMIN APPROVE] Cotización pagada ${paymentId} sin contrato: ${r.motivo}`);
    }

    // Handle contract payment verification (first step - proof verification only)
    // This step only verifies the proof but does NOT move to escrow yet
    // Admin must use verify-escrow endpoint to complete the escrow step
    if (payment.paymentType === 'contract_payment' || payment.paymentType === 'escrow_deposit') {
      const contract = await Contract.findByPk(payment.contractId, {
        include: [
          { model: User, as: 'client', attributes: ['id', 'name', 'email'] },
          { model: User, as: 'doer', attributes: ['id', 'name', 'email'] },
          { model: Job, as: 'job', attributes: ['id', 'title'] }
        ]
      });

      if (contract) {
        const job = contract.job as any;
        const jobTitle = job?.title || 'Contrato';

        console.log(`✅ [ADMIN APPROVE] Payment ${paymentId} verified (Step 1). Awaiting escrow confirmation (Step 2).`);

        // Notify both parties about proof verification (not escrow yet)
        await Promise.all([
          Notification.create({
            recipientId: contract.clientId,
            type: 'info',
            category: 'payment',
            title: 'Comprobante verificado',
            message: `Tu comprobante de pago de $${payment.amount} para "${jobTitle}" fue verificado. Pendiente confirmación de escrow.`,
            relatedModel: 'Contract',
            relatedId: contract.id,
            sentVia: ['in_app'],
          }),
          Notification.create({
            recipientId: contract.doerId,
            type: 'info',
            category: 'contract',
            title: 'Comprobante verificado',
            message: `El comprobante de pago de $${payment.amount} para "${jobTitle}" fue verificado. Pendiente confirmación de escrow.`,
            relatedModel: 'Contract',
            relatedId: contract.id,
            sentVia: ['in_app'],
          })
        ]);
      }
    }

    // Publicidad que había quedado en revisión (por ejemplo, Mercado Pago informó otro monto): al aprobarla se activa lo comprado.
    if (payment.paymentType === 'profile_promotion' || payment.paymentType === 'advertisement') {
      const { activarPublicidadDeUnPago } = await import('../../services/publicidadPagada.js');
      await activarPublicidadDeUnPago(payment as any);
      (await import('../../services/advertisementService.js')).olvidarAvisosEnCache();
    }

    // Notify user
    const hasMercadoPagoId = !!payment.mercadopagoPaymentId;
    await Notification.create({
      recipientId: payment.payerId,
      title: hasMercadoPagoId ? 'Pago de MercadoPago aprobado' : 'Pago aprobado',
      message: hasMercadoPagoId
        ? 'Tu pago de MercadoPago fue verificado y aprobado por un administrador.'
        : 'Tu pago fue verificado y aprobado por un administrador.',
      type: 'success',
      category: 'payment',
      relatedId: paymentId,
      relatedModel: 'Payment',
    });
    } catch (sideErr: any) {
      console.error("[approve side-effects] non-fatal error after status was saved:", sideErr?.message);
    }

    res.json({
      success: true,
      message: "Pago aprobado exitosamente",
      // En qué estado quedó (un pago de publicación, de membresía o un aumento ya cobrado por Mercado Pago pasa directo a «completed»; los de contrato
      // quedan «verified» a la espera de la garantía): la pantalla elige la pestaña según esto, no según lo que supone.
      newStatus,
      // Si el número de operación ya figuraba en otro pago: se aprobó igual, pero quedó marcado como comprobante duplicado.
      comprobanteDuplicado: repetida,
      avisoAlAdmin: avisoDelFinAlAdmin,
      canceladaPorFaltaDeFin,
      data: {
        payment: payment.toJSON(),
        proof: proof?.toJSON()
      }
    });
  } catch (error: any) {
    console.error("Approve payment error:", error);
    res.status(500).json({ success: false, message: error.message || "Error aprobando pago" });
  }
});

/**
 * Reject payment (admin only)
 * POST /api/admin/payments/:paymentId/reject
 *
 * Allows rejecting a payment with or without a proof.
 * - If proof exists, it will be marked as rejected
 * - Payment will be marked as rejected regardless
 */
router.post("/:paymentId/reject", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { paymentId } = req.params;
    const { reason, notes, proofId } = req.body;
    const adminId = req.user.id;

    // Validate UUID to prevent PostgreSQL errors
    if (!isValidUUID(paymentId)) {
      res.status(400).json({ success: false, message: "ID de pago inválido" });
      return;
    }

    if (!reason) {
      res.status(400).json({ success: false, message: "Debe proporcionar un motivo de rechazo" });
      return;
    }

    const payment = await Payment.findByPk(paymentId);
    if (!payment) {
      res.status(404).json({ success: false, message: "Pago no encontrado" });
      return;
    }

    // DOAPP: solo se rechaza un pago que espera aprobación. Antes se rechazaba cualquiera: uno completado, en garantía o devuelto pasaba a «rechazado» y la
    // publicación volvía a «pendiente de pago» aunque ya estuviera en curso.
    if (!ESTADOS_QUE_SE_APRUEBAN.includes(String(payment.status))) {
      res.status(409).json({
        success: false,
        code: 'PAYMENT_NOT_PENDING_APPROVAL',
        message: `Este pago ya está "${payment.status}": solo se rechaza un pago que espera aprobación. Si hay que devolver plata, se hace con un reembolso.`,
      });
      return;
    }
    // DOAPP: si ya se le devolvió plata al cliente (reembolso o saldo a favor) por este pago, no hay nada que rechazar.
    const { acreditadoAlSaldoPorElPago } = await import("../../services/controlesDeDinero.js");
    const yaAlSaldo = await acreditadoAlSaldoPorElPago(String(payment.id));
    if (yaAlSaldo > 0 || Number((payment as any).refundedAmount) > 0) {
      res.status(409).json({
        success: false,
        code: 'PAYMENT_ALREADY_REFUNDED',
        message: `A este pago ya se le devolvió plata al cliente (${yaAlSaldo > 0 ? `$${yaAlSaldo} a su saldo` : ''}${yaAlSaldo > 0 && Number((payment as any).refundedAmount) > 0 ? ' y ' : ''}${Number((payment as any).refundedAmount) > 0 ? `$${Number((payment as any).refundedAmount)} por Mercado Pago` : ''}): no se rechaza.`,
      });
      return;
    }
    // Mercado Pago: si ya cobró este pago, rechazarlo en DOAPP NO devuelve la plata: el cliente se queda sin su publicación y sin su dinero hasta que alguien le haga el
    // reembolso. Por eso no se rechaza «a ciegas»: quien lo hace tiene que reconocer que Mercado Pago ya cobró (queda anotado) y que falta devolver.
    let mpYaCobro = false;
    const enMp = await estadoEnMercadoPago(payment);
    if (enMp.aplica) {
      if (!enMp.disponible) {
        res.status(503).json(MP_NO_RESPONDE);
        return;
      }
      if (enMp.status === 'approved' && !((enMp.devuelto || 0) > 0)) {
        if (req.body?.reconoceQueMercadoPagoYaCobro !== true) {
          res.status(409).json({
            success: false,
            code: 'MERCADOPAGO_YA_COBRO',
            requiereReconocimiento: true,
            message: 'Mercado Pago ya cobró este pago. Rechazarlo en DOAPP no devuelve la plata: el cliente se queda sin su publicación y sin su dinero hasta que se le haga el reembolso. Lo normal es aprobarlo, o devolverlo con un reembolso.',
          });
          return;
        }
        mpYaCobro = true;
      }
    }

    // De una sola vez: si dos rechazos (o un rechazo y una aprobación) llegan juntos, gana uno.
    const [reclamados] = await Payment.update(
      { status: 'rejected', adminNotes: `[Rechazado] ${reason}${notes ? `\nNotas: ${notes}` : ''}${mpYaCobro ? '\n⚠️ Mercado Pago ya había cobrado este pago: falta devolverle la plata al cliente.' : ''}` } as any,
      { where: { id: paymentId, status: { [Op.in]: ESTADOS_QUE_SE_APRUEBAN } } },
    );
    if (reclamados === 0) {
      res.status(409).json({ success: false, code: 'PAYMENT_NOT_PENDING_APPROVAL', message: 'Este pago ya no espera aprobación: otra persona lo aprobó o lo rechazó mientras tanto. Actualizá la lista.' });
      return;
    }
    await payment.reload();

    // Find active proof (optional - payment can be rejected without proof)
    let proof = null;
    if (proofId) {
      proof = await PaymentProof.findOne({
        where: { id: proofId, paymentId, isActive: true }
      });
    } else {
      // Try to find any active pending proof
      proof = await PaymentProof.findOne({
        where: { paymentId, isActive: true, status: 'pending' }
      });
    }

    // If proof exists and is pending, mark it as rejected
    if (proof && proof.status === 'pending') {
      proof.status = 'rejected';
      proof.verifiedBy = adminId;
      proof.verifiedAt = new Date();
      proof.rejectionReason = reason;
      if (notes) proof.notes = notes;
      await proof.save();
      console.log(`[ADMIN REJECT] Proof ${proof.id} rejected for payment ${paymentId}`);
    }

    void logAudit({
      req, action: 'payment.reject', category: 'payment', severity: 'high',
      description: `Rechazó el pago ${paymentId}. Motivo: ${reason}`,
      targetModel: 'Payment', targetId: paymentId, metadata: { reason, mercadoPagoYaCobro: mpYaCobro },
    });

    console.log(`[ADMIN REJECT] Payment ${paymentId} rejected. Reason: ${reason}`);

    // If job publication payment, set job back to pending_payment
    if (payment.paymentType === 'job_publication') {
      const job = await Job.findOne({
        where: { publicationPaymentId: paymentId }
      });

      // Solo una publicación que todavía espera su pago vuelve a «pendiente de pago»: una que ya está publicada, en curso, terminada o cancelada no se toca.
      if (job && ['pending_approval', 'pending_payment', 'draft'].includes(String(job.status))) {
        job.status = 'pending_payment';
        await job.save();

        // Notify job owner
        await Notification.create({
          recipientId: job.clientId,
          title: 'Comprobante rechazado',
          message: `El comprobante de pago para "${job.title}" fue rechazado. Motivo: ${reason}. Por favor, sube un nuevo comprobante.`,
          type: 'warning',
          category: 'payment',
          relatedId: job.id,
          relatedModel: 'Job',
        });
      }
    }

    // If budget increase payment, keep job paused but allow new proof upload
    if (payment.paymentType === 'budget_increase') {
      const job = await Job.findOne({
        where: { publicationPaymentId: paymentId }
      });

      if (job && payment.mercadopagoVerifiedAt) {
        // Cobrado por Mercado Pago: no hay comprobante que volver a subir. El trabajo vuelve a su estado y precio de antes
        // (si no, quedaría pausado para siempre) y la devolución del dinero la coordina un administrador.
        const estadoAnterior = (job as any).previousStatus || 'open';
        await job.update({
          pendingNewPrice: null,
          pendingPaymentAmount: 0,
          pendingBalanceDeduction: 0,
          previousStatus: null,
          priceChangeReason: null,
          // Si ese aumento lo habían aceptado las personas elegidas, el pedido se cierra con él.
          budgetChangeRequest: null,
          status: ['paused', 'pending_payment'].includes(job.status) ? estadoAnterior : job.status,
        } as any);
        await Notification.create({
          recipientId: job.clientId,
          title: 'Aumento de presupuesto rechazado',
          message: `El aumento de presupuesto de "${job.title}" fue rechazado. Motivo: ${reason}. El trabajo vuelve a su estado y precio anteriores. Si ya pagaste, escribinos desde el Centro de ayuda para coordinar la devolución.`,
          type: 'warning',
          category: 'payment',
          relatedId: job.id,
          relatedModel: 'Job',
        });
      } else if (job) {
        // Job stays paused, user can upload a new proof
        console.log(`⚠️ [ADMIN REJECT] Budget increase proof rejected for job ${job.id}, waiting for new proof`);

        // Notify job owner
        await Notification.create({
          recipientId: job.clientId,
          title: 'Comprobante rechazado',
          message: `El comprobante de pago para el aumento de presupuesto de "${job.title}" fue rechazado. Motivo: ${reason}. Por favor, sube un nuevo comprobante.`,
          type: 'warning',
          category: 'payment',
          relatedId: job.id,
          relatedModel: 'Job',
        });
      }
    }

    // Handle contract payments
    if (payment.paymentType === 'contract_payment' || payment.paymentType === 'escrow_deposit') {
      const contract = await Contract.findByPk(payment.contractId, {
        include: [{ model: Job, as: 'job', attributes: ['id', 'title'] }]
      });

      if (contract) {
        // Update contract status
        (contract as any).paymentStatus = 'failed';
        await contract.save();

        const job = contract.job as any;
        const jobTitle = job?.title || 'Contrato';

        // Notify both parties
        await Promise.all([
          Notification.create({
            recipientId: contract.clientId,
            type: 'warning',
            category: 'payment',
            title: 'Pago rechazado',
            message: `El pago para "${jobTitle}" fue rechazado. Motivo: ${reason}. Por favor, realiza un nuevo pago.`,
            relatedModel: 'Contract',
            relatedId: contract.id,
            sentVia: ['in_app', 'push'],
          }),
          Notification.create({
            recipientId: contract.doerId,
            type: 'warning',
            category: 'contract',
            title: 'Pago rechazado',
            message: `El pago del cliente para "${jobTitle}" fue rechazado. El contrato está pendiente de pago.`,
            relatedModel: 'Contract',
            relatedId: contract.id,
            sentVia: ['in_app'],
          })
        ]);
      }
    }

    // Notify user (for non-contract payments)
    if (payment.paymentType !== 'contract_payment' && payment.paymentType !== 'escrow_deposit') {
      // Link the notification to the job so "Ver detalles" opens the publication
      // (where the owner can re-upload the proof) instead of the Balance page.
      const relatedJob = await Job.findOne({ where: { publicationPaymentId: paymentId }, attributes: ['id'] });
      await Notification.create({
        recipientId: payment.payerId,
        title: 'Pago rechazado',
        message: `Tu pago fue rechazado. Motivo: ${reason}. Por favor, sube un nuevo comprobante o realiza el pago nuevamente.`,
        type: 'warning',
        category: 'payment',
        relatedId: relatedJob ? relatedJob.id : paymentId,
        relatedModel: relatedJob ? 'Job' : 'Payment',
        data: relatedJob ? { jobId: relatedJob.id } : { paymentId },
      });
    }

    res.json({
      success: true,
      message: "Pago rechazado exitosamente",
      data: {
        payment: payment.toJSON(),
        proof: proof?.toJSON() || null
      }
    });
  } catch (error: any) {
    console.error("Reject payment error:", error);
    res.status(500).json({ success: false, message: error.message || "Error rechazando pago" });
  }
});

/**
 * Verify Escrow - Second step of payment verification (admin only)
 * Moves payment from 'verified' to 'held_escrow' and updates contract
 * POST /api/admin/payments/:paymentId/verify-escrow
 */
router.post("/:paymentId/verify-escrow", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { paymentId } = req.params;
    const { notes } = req.body;
    const adminId = req.user.id;

    // Validate UUID to prevent PostgreSQL errors
    if (!isValidUUID(paymentId)) {
      res.status(400).json({ success: false, message: "ID de pago inválido" });
      return;
    }

    const payment = await Payment.findByPk(paymentId);
    if (!payment) {
      res.status(404).json({ success: false, message: "Pago no encontrado" });
      return;
    }

    // Nadie verifica la garantía de un pago propio (salvo el dueño).
    const bloqueoPropio = bloqueoPorAprobacionPropia(payment, req.user);
    if (bloqueoPropio) {
      res.status(bloqueoPropio.status).json(bloqueoPropio.body);
      return;
    }

    // Only allow verify-escrow from 'verified' status
    if (payment.status !== 'verified') {
      res.status(400).json({
        success: false,
        message: `No se puede verificar escrow para un pago con estado "${payment.status}". El pago debe estar en estado "verified".`
      });
      return;
    }

    // Una cotización pagada que quedó «verificada» sin contrato (antes de T18s): se concreta acá (caso 18).
    if (payment.paymentType === 'contract_payment' && !payment.contractId && (payment as any).metadata?.tipo === 'aceptacion_cotizacion') {
      const { concretarCotizacionPagada } = await import('../../services/quotePayment.js');
      const r = await concretarCotizacionPagada(String(paymentId), String(adminId));
      if (!r.ok) {
        res.status(409).json({ success: false, message: `No se pudo crear el contrato de la cotización: ${r.motivo}` });
        return;
      }
      void logAudit({
        req, action: 'payment.verify_escrow', category: 'payment', severity: 'medium',
        description: `Concretó la cotización pagada (${paymentId}): contrato ${r.contractId} y pago en garantía`,
        targetModel: 'Payment', targetId: paymentId,
      });
      res.json({ success: true, message: 'Se creó el contrato y el pago quedó en garantía.', data: { id: paymentId, status: 'held_escrow', contractId: r.contractId } });
      return;
    }

    // Un pago por modificación del monto que quedó en "verified" (dueño, 2026-12-23): antes este paso lo rechazaba y el pago quedaba trabado.
    //   - Aumento del presupuesto de un trabajo: no hay garantía que verificar; queda completado, como si se hubiera aprobado en un paso.
    //   - Ampliación de un contrato: la plata es del trabajador y queda en garantía junto con la del contrato. El contrato ya se actualizó al aprobar.
    if (payment.paymentType === 'budget_increase') {
      const delContrato = !!payment.contractId;
      const [movidos] = await Payment.update(
        delContrato
          ? ({ status: 'held_escrow', escrowVerifiedBy: adminId, escrowVerifiedAt: new Date() } as any)
          : ({ status: 'completed' } as any),
        { where: { id: paymentId, status: 'verified' } },
      );
      if (movidos === 0) {
        res.status(409).json({ success: false, message: 'El pago ya cambió de estado. Recargá la lista.' });
        return;
      }
      void logAudit({
        req, action: 'payment.verify_escrow', category: 'payment', severity: 'medium',
        description: delContrato
          ? `Pasó a garantía el pago de la ampliación del contrato (${paymentId})`
          : `Completó el pago del aumento del presupuesto (${paymentId}), que había quedado en «verificado»`,
        targetModel: 'Payment', targetId: paymentId,
      });
      res.json({
        success: true,
        message: delContrato ? 'La ampliación quedó en garantía con el resto del contrato.' : 'El aumento del presupuesto quedó completado.',
        data: { id: paymentId, status: delContrato ? 'held_escrow' : 'completed' },
      });
      return;
    }

    // Only for contract payments
    if (payment.paymentType !== 'contract_payment' && payment.paymentType !== 'escrow_deposit') {
      res.status(400).json({
        success: false,
        message: "Solo se puede verificar escrow para pagos de contrato"
      });
      return;
    }

    // La garantía es DE UN CONTRATO: sin contrato no hay a quién pagarle ni fechas que esperar. Antes un pago de contrato sin contrato pasaba
    // igual a la garantía y después a «confirmado para pago» (5be32644 en staging, 2026-12-24). Las cotizaciones se concretan más arriba.
    if (payment.paymentType === 'contract_payment' && !payment.contractId) {
      res.status(409).json({
        success: false,
        code: 'GARANTIA_SIN_CONTRATO',
        message: 'Este pago no tiene contrato: no puede quedar en garantía. Vinculalo a su contrato (o devolvelo) antes.',
      });
      return;
    }

    // Update payment to held_escrow
    payment.status = 'held_escrow';
    payment.escrowVerifiedBy = adminId;
    payment.escrowVerifiedAt = new Date();
    if (notes) {
      payment.adminNotes = (payment.adminNotes || '') + `\n[Escrow] ${notes}`;
    }
    void logAudit({
      req, action: 'payment.verify_escrow', category: 'payment', severity: 'medium',
      description: `Pasó el pago ${paymentId} a escrow (held_escrow)`,
      targetModel: 'Payment', targetId: paymentId,
    });
    await payment.save();

    console.log(`✅ [ADMIN VERIFY-ESCROW] Payment ${paymentId} moved to held_escrow`);

    // Now update the contract
    const contract = await Contract.findByPk(payment.contractId, {
      include: [
        { model: User, as: 'client', attributes: ['id', 'name', 'email'] },
        { model: User, as: 'doer', attributes: ['id', 'name', 'email'] },
        { model: Job, as: 'job', attributes: ['id', 'title'] }
      ]
    });

    if (contract) {
      const job = contract.job as any;
      const jobTitle = job?.title || 'Contrato';

      // Update contract escrow status
      contract.escrowStatus = 'held_escrow';
      contract.paymentDate = new Date();

      // Determine the correct payment status based on contract state
      if (contract.clientConfirmed && contract.doerConfirmed) {
        // Both confirmed - ready for worker payout
        contract.paymentStatus = 'pending_payout';
      } else if (contract.status === 'completed' || contract.status === 'awaiting_confirmation') {
        // Contract completed but waiting for confirmations
        contract.paymentStatus = 'escrow';
      } else {
        // Contrato que todavía no empezó: la plata queda asegurada y NADA MÁS. Verificar la garantía NO lo arranca (regla del dueño, 2026-12-04: «verificar garantía no puede
        // arrancar contratos antes de su fecha»): lo empieza el ciclo del contrato cuando llega su hora (cicloDelContrato.ts), con las mismas puertas de siempre.
        contract.paymentStatus = 'escrow';
      }

      await contract.save();
      // Si su hora de inicio ya pasó (la plata llegó tarde), no hace falta esperar a la próxima vuelta del reloj: lo empieza el ciclo ahora, con todos sus controles.
      // Si todavía no llegó, no hace nada. Un fallo acá no deshace la verificación: el reloj lo vuelve a intentar cada 5 minutos.
      if (['pending', 'ready', 'accepted'].includes(String(contract.status))) {
        await iniciarContratosQueLlegaronASuHora(new Date(), String(contract.id)).catch((e: unknown) =>
          console.error('[verify-escrow] no se pudo empezar el contrato:', (e as Error).message),
        );
        await contract.reload();
      }

      console.log(`✅ [ADMIN VERIFY-ESCROW] Contract ${contract.id}: escrowStatus=${contract.escrowStatus}, paymentStatus=${contract.paymentStatus}, status=${contract.status}`);

      // Los avisos dicen las fechas de lo que sigue (pedido del dueño, 2026-12-24): cuándo empieza, cuándo termina y desde cuándo se le paga al trabajador.
      const { plazosDelContrato } = await import('../../services/liberacionDeSaldo.js');
      const plazos = await plazosDelContrato(contract, payment as any);
      // Determine notification message based on contract state
      let clientMessage: string;
      let workerMessage: string;

      if (contract.clientConfirmed && contract.doerConfirmed) {
        clientMessage = `Tu pago de $${payment.amount} para "${jobTitle}" está en garantía.`;
        workerMessage = `El pago de $${payment.amount} para "${jobTitle}" está en garantía.`;
      } else {
        clientMessage = `Tu pago de $${payment.amount} para "${jobTitle}" está asegurado en garantía.`;
        // El contrato empieza solo a su hora de inicio (o ya empezó, si esa hora había pasado): el aviso no dice «podés empezar» a quien todavía no puede.
        workerMessage = contract.status === 'in_progress'
          ? `El pago de $${payment.amount} para "${jobTitle}" está asegurado en garantía.`
          : `El pago de $${payment.amount} para "${jobTitle}" está asegurado en garantía. El trabajo empieza solo a la hora de inicio.`;
      }

      clientMessage = `${clientMessage} ${plazos.proximo}`;
      workerMessage = `${workerMessage} ${plazos.proximo}`;

      // Notify both parties
      await Promise.all([
        Notification.create({
          recipientId: contract.clientId,
          type: 'success',
          category: 'payment',
          title: 'Pago en Escrow',
          message: clientMessage,
          relatedModel: 'Contract',
          relatedId: contract.id,
          sentVia: ['in_app', 'push'],
        }),
        Notification.create({
          recipientId: contract.doerId,
          type: 'success',
          category: 'contract',
          title: 'Pago en Escrow',
          message: workerMessage,
          relatedModel: 'Contract',
          relatedId: contract.id,
          sentVia: ['in_app', 'push'],
        })
      ]);
    }

    res.json({
      success: true,
      message: "Pago verificado y movido a escrow exitosamente",
      data: {
        payment: payment.toJSON(),
        contract: contract?.toJSON()
      }
    });
  } catch (error: any) {
    console.error("Verify escrow error:", error);
    res.status(500).json({ success: false, message: error.message || "Error verificando escrow" });
  }
});

/**
 * Confirm for Worker Payout - Move from held_escrow to pending_payout (admin only)
 * This endpoint is used when the admin confirms that the escrow funds should be
 * released for worker payment (to appear in "Pagos a Trabajadores - Pendiente")
 * POST /api/admin/payments/:paymentId/confirm-for-payout
 */
router.post("/:paymentId/confirm-for-payout", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { paymentId } = req.params;
    const { notes } = req.body;
    const adminId = req.user.id;

    // Validate UUID to prevent PostgreSQL errors
    if (!isValidUUID(paymentId)) {
      res.status(400).json({ success: false, message: "ID de pago inválido" });
      return;
    }

    const payment = await Payment.findByPk(paymentId);
    if (!payment) {
      res.status(404).json({ success: false, message: "Pago no encontrado" });
      return;
    }

    // Nadie confirma para el pago un pago propio (lo pagó o lo va a cobrar), salvo el dueño.
    const bloqueoPropio = bloqueoPorAprobacionPropia(payment, req.user);
    if (bloqueoPropio) {
      res.status(bloqueoPropio.status).json(bloqueoPropio.body);
      return;
    }

    // Only allow from 'held_escrow' status
    if (payment.status !== 'held_escrow') {
      res.status(400).json({
        success: false,
        message: `No se puede confirmar para pago un pago con estado "${payment.status}". El pago debe estar en estado "held_escrow".`
      });
      return;
    }

    // Only for contract payments
    if (payment.paymentType !== 'contract_payment' && payment.paymentType !== 'escrow_deposit') {
      res.status(400).json({
        success: false,
        message: "Solo se puede confirmar para pago los pagos de contrato"
      });
      return;
    }

    // La plata queda en garantía hasta que el trabajo TERMINA. Antes se podía confirmar con el contrato recién creado, y al trabajador le llegaba
    // «Pronto recibirás el dinero» por un trabajo que no había hecho (pago 5be32644 en staging, 2026-12-23).
    const delContrato: any = payment.contractId ? await Contract.findByPk(payment.contractId, { attributes: ['id', 'status'] }) : null;
    if (!delContrato || String(delContrato.status) !== 'completed') {
      res.status(409).json({
        success: false,
        code: 'PAYOUT_ANTES_DE_TERMINAR',
        message: 'La plata queda en garantía hasta que el trabajo termine. Se confirma para pagar al trabajador cuando el contrato está completado.',
      });
      return;
    }

    // Update payment to confirmed_for_payout (ready for worker payout)
    payment.status = 'confirmed_for_payout';
    if (notes) {
      payment.adminNotes = (payment.adminNotes || '') + `\n[Confirmado para pago] ${notes}`;
    }
    await payment.save();

    void logAudit({
      req, action: 'payment.confirm_for_payout', category: 'payment', severity: 'medium',
      description: `Confirmó el pago ${paymentId} para transferir al trabajador`,
      targetModel: 'Payment', targetId: paymentId,
    });

    console.log(`✅ [ADMIN CONFIRM-FOR-PAYOUT] Payment ${paymentId} moved to confirmed_for_payout`);

    // Now update the contract
    const contract = await Contract.findByPk(payment.contractId, {
      include: [
        { model: User, as: 'client', attributes: ['id', 'name', 'email'] },
        { model: User, as: 'doer', attributes: ['id', 'name', 'email'] },
        { model: Job, as: 'job', attributes: ['id', 'title'] }
      ]
    });

    if (contract) {
      const job = contract.job as any;
      const jobTitle = job?.title || 'Contrato';

      // Update contract payment status to pending_payout
      contract.paymentStatus = 'pending_payout';
      await contract.save();

      console.log(`✅ [ADMIN CONFIRM-FOR-PAYOUT] Contract ${contract.id}: paymentStatus=${contract.paymentStatus}`);

      // Notify worker that payment is ready to be processed
      await Notification.create({
        recipientId: contract.doerId,
        type: 'success',
        category: 'payment',
        title: 'Pago en proceso',
        message: `El pago de $${payment.amount} para "${jobTitle}" está siendo procesado. Pronto recibirás el dinero en tu cuenta.`,
        relatedModel: 'Contract',
        relatedId: contract.id,
        sentVia: ['in_app', 'push'],
      });
    }

    res.json({
      success: true,
      message: "Pago confirmado para procesamiento. Ahora aparece en 'Pagos a Trabajadores - Pendiente'.",
      data: {
        payment: payment.toJSON(),
        contract: contract?.toJSON()
      }
    });
  } catch (error: any) {
    console.error("Confirm for payout error:", error);
    res.status(500).json({ success: false, message: error.message || "Error confirmando pago" });
  }
});

/**
 * Volver a la garantía un pago que se confirmó para pagar al trabajador ANTES de que el trabajo terminara (pasaba antes de que se exigiera el
 * contrato completado). Solo si al trabajador todavía no se le pagó nada por ese contrato.
 * POST /api/admin/payments/:paymentId/back-to-escrow
 */
router.post("/:paymentId/back-to-escrow", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { paymentId } = req.params;
    if (!isValidUUID(paymentId)) {
      res.status(400).json({ success: false, message: "ID de pago inválido" });
      return;
    }
    const payment: any = await Payment.findByPk(paymentId);
    if (!payment) {
      res.status(404).json({ success: false, message: "Pago no encontrado" });
      return;
    }
    // Una cotización pagada que avanzó sin contrato (antes de T18s/T18v): se concreta (elige al trabajador, crea el contrato) y queda en garantía.
    if (!payment.contractId && payment.metadata?.tipo === 'aceptacion_cotizacion' && ['held_escrow', 'confirmed_for_payout', 'verified'].includes(String(payment.status))) {
      const { concretarCotizacionPagada } = await import('../../services/quotePayment.js');
      const r = await concretarCotizacionPagada(String(paymentId), String(req.user.id));
      if (!r.ok) {
        res.status(409).json({ success: false, message: `No se pudo crear el contrato de la cotización: ${r.motivo}` });
        return;
      }
      void logAudit({
        req, action: 'payment.back_to_escrow', category: 'payment', severity: 'medium',
        description: `Concretó la cotización pagada ${paymentId}, que había avanzado sin contrato: contrato ${r.contractId} y pago en garantía`,
        targetModel: 'Payment', targetId: paymentId,
      });
      res.json({ success: true, message: 'Se creó el contrato de la cotización y el pago quedó en su garantía.', data: { id: paymentId, status: 'held_escrow', contractId: r.contractId } });
      return;
    }
    const contrato: any = payment.contractId ? await Contract.findByPk(payment.contractId) : null;
    if (payment.status !== 'confirmed_for_payout' || !contrato || String(contrato.status) === 'completed' || contrato.paymentStatus === 'paid') {
      res.status(409).json({ success: false, message: 'Solo vuelve a la garantía un pago confirmado para pagar cuyo contrato todavía no terminó ni se le pagó al trabajador.' });
      return;
    }
    const [filas] = await Payment.update({ status: 'held_escrow' } as any, { where: { id: paymentId, status: 'confirmed_for_payout' } });
    if (filas === 0) {
      res.status(409).json({ success: false, message: 'El pago cambió de estado mientras tanto. Recargá la lista.' });
      return;
    }
    contrato.paymentStatus = 'escrow';
    contrato.escrowStatus = 'held_escrow';
    await contrato.save();
    void logAudit({
      req, action: 'payment.back_to_escrow', category: 'payment', severity: 'medium',
      description: `Volvió a la garantía el pago ${paymentId}: se había confirmado para pagar antes de que el trabajo terminara`,
      targetModel: 'Payment', targetId: paymentId,
    });
    res.json({ success: true, message: 'El pago volvió a la garantía. Se confirma para pagar cuando el trabajo termine.', data: { id: paymentId, status: 'held_escrow' } });
  } catch (error: any) {
    console.error("Back to escrow error:", error);
    res.status(500).json({ success: false, message: error.message || "Error" });
  }
});

/**
 * Cancel payment rejection - reverts payment to pending_verification (admin only)
 * POST /api/admin/payments/:paymentId/cancel-reject
 */
router.post("/:paymentId/cancel-reject", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { paymentId } = req.params;
    const { notes } = req.body;
    const adminId = req.user.id;

    // Validate UUID to prevent PostgreSQL errors
    if (!isValidUUID(paymentId)) {
      res.status(400).json({ success: false, message: "ID de pago inválido" });
      return;
    }

    const payment = await Payment.findByPk(paymentId);
    if (!payment) {
      res.status(404).json({ success: false, message: "Pago no encontrado" });
      return;
    }

    // Only allow cancel-reject from 'rejected' status
    if (payment.status !== 'rejected') {
      res.status(400).json({
        success: false,
        message: `No se puede cancelar el rechazo de un pago con estado "${payment.status}". El pago debe estar en estado "rejected".`
      });
      return;
    }

    // Revert payment to pending_verification
    payment.status = 'pending_verification';
    payment.adminNotes = (payment.adminNotes || '') + `\n[Rechazo cancelado] ${notes || 'Revertido a pendiente de verificación'}`;
    await payment.save();

    console.log(`✅ [ADMIN CANCEL-REJECT] Payment ${paymentId} reverted to pending_verification`);

    // If there are rejected proofs, revert them to pending
    const rejectedProofs = await PaymentProof.findAll({
      where: { paymentId, status: 'rejected' }
    });

    for (const proof of rejectedProofs) {
      proof.status = 'pending';
      proof.verifiedBy = undefined;
      proof.verifiedAt = undefined;
      proof.rejectionReason = undefined;
      await proof.save();
      console.log(`[ADMIN CANCEL-REJECT] Proof ${proof.id} reverted to pending`);
    }

    // Handle contract payments - revert contract status if needed
    if (payment.paymentType === 'contract_payment' || payment.paymentType === 'escrow_deposit') {
      const contract = await Contract.findByPk(payment.contractId, {
        include: [{ model: Job, as: 'job', attributes: ['id', 'title'] }]
      });

      if (contract && (contract as any).paymentStatus === 'failed') {
        contract.paymentStatus = 'pending';
        await contract.save();
        console.log(`[ADMIN CANCEL-REJECT] Contract ${contract.id} payment status reverted to pending`);
      }
    }

    // Handle job publication payment - revert job status
    const relatedJob = await Job.findOne({
      where: { publicationPaymentId: paymentId },
      attributes: ['id', 'status'],
    });
    if (payment.paymentType === 'job_publication') {
      if (relatedJob && relatedJob.status === 'pending_payment') {
        // Job stays in pending_payment - user can upload a new proof
        console.log(`[ADMIN CANCEL-REJECT] Job ${relatedJob.id} remains in pending_payment for new proof upload`);
      }
    }

    // Notify user that their payment can be retried — link to the job so
    // "Ver detalles" opens the publication (re-upload) instead of Balance.
    await Notification.create({
      recipientId: payment.payerId,
      title: 'Rechazo de pago cancelado',
      message: 'El rechazo de tu pago fue cancelado por un administrador. Puedes subir un nuevo comprobante o el pago será revisado nuevamente.',
      type: 'info',
      category: 'payment',
      relatedId: relatedJob ? relatedJob.id : paymentId,
      relatedModel: relatedJob ? 'Job' : 'Payment',
      data: relatedJob ? { jobId: relatedJob.id } : { paymentId },
    });

    res.json({
      success: true,
      message: "Rechazo cancelado. El pago volvió a estado 'pendiente de verificación'.",
      data: {
        payment: payment.toJSON(),
        proofsReverted: rejectedProofs.length
      }
    });
  } catch (error: any) {
    console.error("Cancel reject error:", error);
    res.status(500).json({ success: false, message: error.message || "Error cancelando rechazo" });
  }
});

export default router;
