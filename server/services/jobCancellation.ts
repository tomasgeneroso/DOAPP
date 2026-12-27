import { Job } from '../models/sql/Job.model.js';
import { User } from '../models/sql/User.model.js';
import { Payment } from '../models/sql/Payment.model.js';
import { Notification } from '../models/sql/Notification.model.js';
import { liquidarCancelacion, type LiquidacionCancelacion } from '../../shared/pricing/processingCost.js';
import { POLITICAS } from '../../shared/constants/policies.js';
import { logMoneyEvent } from '../utils/auditLog.js';
import { acreditarSaldo, acreditarDevolucion } from './quotePayment.js';
import { vincularCredito, pagadaConSaldoSegunElLibro } from './creditoDePublicacion.js';
import { componentesDelPago } from './payoutAmount.js';
import { liberacionDeLaPublicacion } from './liberacionDeSaldo.js';
import { problemaDelCatalogo, type CodigoDeProblema, type ProblemaDeDinero } from '../../shared/errores/catalogoDeProblemas.js';
import {
  acreditadoAlSaldoPorElPago,
  avisarProblemasDeDinero,
  controlarPagoOriginal,
  problemaDesdeControles,
  textoDelProblema,
  type Control,
} from './controlesDeDinero.js';

/**
 * Liquidar la cancelacion de una PUBLICACION (un trabajo, con o sin trabajador
 * seleccionado) y mover la plata. Una sola funcion para los tres caminos:
 *
 *   el cliente cancela una publicacion abierta     → regla 9.2 / 9.3
 *   un admin aprueba la cancelacion que pidio el   → regla 9.1 (sin trabajador:
 *     cliente mientras esperaba aprobacion            vuelve todo como saldo)
 *   un admin RECHAZA una publicacion pagada        → regla 9.1 tambien: el
 *                                                    cliente no hizo nada mal
 *
 * La plata del cliente vuelve SIEMPRE a su saldo (spec 009, T14): queda como saldo a favor, bruto, y republicar no cuesta. Si despues lo
 * retira, el retiro le descuenta lo que la liquidacion dejo anotado en `alRetirar` (parte de la comision si no hubo trabajador): esa anotacion
 * viaja en la metadata del credito y la lee balance.ts. Se usa o se retira desde la fecha de T13 (el fin pactado mas los dias de reclamo, o la
 * liberacion de Mercado Pago si es posterior): hasta entonces es a favor pendiente. Antes existia la salida `devolucion` (al medio de pago, ya
 * neta de esa retencion); `salida: 'devolucion'` se acepta y se trata como saldo.
 *
 * El costo de procesamiento no entra en ningun lado: el cliente lo pago al
 * pagar y ya se fue a la pasarela.
 *
 * El tercer camino (rechazo) no devolvia nada: rechazar ponia el trabajo en
 * `cancelled` y la plata quedaba en escrow para siempre.
 *
 * La regla de reparto es liquidarCancelacion (shared/pricing/processingCost.ts).
 * Aca solo se lee el pago, se llama, se mueve la plata por donde el cliente
 * eligio, se avisa a cada parte con SU numero, y queda en el libro.
 *
 * NADA de esto puede fallar en silencio: cada movimiento va en su try, y lo
 * que no se pudo hacer vuelve en `errores` y le llega a administracion. Un
 * trabajo cancelado con la plata sin mover es el peor resultado posible, y es
 * el que hay que poder ver.
 */

export type SalidaDeLaPlata = 'saldo' | 'devolucion';

export interface ResultadoCancelacionPublicacion {
  liq: LiquidacionCancelacion;
  trabajadores: string[];
  porTrabajador: number;
  /** Por donde salio finalmente la plata del cliente. */
  salida: SalidaDeLaPlata;
  /** Lo que se devolvio por Mercado Pago, si esa fue la salida. */
  devueltoPorMp: number;
  /**
   * Lo que no se pudo hacer. Vacio es el caso normal. Si trae algo, la
   * cancelacion igual ocurrio pero hay plata que un humano tiene que mover.
   */
  errores: string[];
  /** Lo mismo que `errores` pero con código del catálogo (lleva a la guía del admin) y los números exactos. */
  problemas: ProblemaDeDinero[];
  /** Las comprobaciones que se hicieron sobre el pago original, con lo esperado y lo encontrado. */
  controles: Control[];
  /** Si de verdad se movió plata al cliente (saldo o devolución). false = quedó para revisión y NO hay que decirle que ya tiene su dinero. */
  plataMovida: boolean;
  /**
   * Si lo que le toca al cliente quedó a favor PENDIENTE (el pago original sigue en Mercado Pago): la fecha en que pasa a su saldo. null = ya es saldo (o salió
   * por Mercado Pago, o no se movió plata). Mientras sea pendiente no lo puede usar ni retirar.
   */
  pendienteHasta: string | null;
}

const $ = (n: number) => `$${Number(n || 0).toLocaleString('es-AR')}`;

export async function liquidarCancelacionDePublicacion(
  job: Job,
  opts: {
    /** Si la publicacion habia sido aprobada por un admin. */
    aprobada: boolean;
    /** Horas hasta el inicio (negativo si ya empezo). */
    horasHastaInicio: number;
    /** Quien dispara: el cliente, o un admin. Para el libro y los mensajes. */
    actor: { id: string; tipo: 'cliente' | 'admin' };
    motivo?: string | null;
    /** Por donde quiere el cliente su plata. Por defecto, saldo a favor. */
    salida?: SalidaDeLaPlata;
  },
): Promise<ResultadoCancelacionPublicacion> {
  const errores: string[] = [];
  const problemas: ProblemaDeDinero[] = [];
  let controles: Control[] = [];
  // Un solo lugar donde se anota un problema: el texto legible y el código con sus números van siempre juntos.
  const anotar = (codigo: CodigoDeProblema, detalle: string, extra?: Partial<ProblemaDeDinero>) => {
    const p: ProblemaDeDinero = { codigo, detalle, ...extra };
    problemas.push(p);
    errores.push(textoDelProblema(p));
  };
  const jobPrice = Number(job.price) || 0;
  const selectedWorkers: string[] = Array.isArray(job.selectedWorkers) ? (job.selectedWorkers as any) : [];
  const hasWorker = selectedWorkers.length > 0;
  const esTardia = opts.horasHastaInicio <= POLITICAS.CANCELACION_CLIENTE_HORAS_ANTES;

  // Comision, IVA y procesamiento tal como se cobraron, leidos del pago.
  // Si el pago no se puede leer se sigue igual con lo que se sabe del trabajo:
  // el cliente tiene que recuperar su plata aunque falle una consulta.
  let pagoReal: Payment | null = null;
  try {
    pagoReal = job.publicationPaymentId ? await Payment.findByPk(job.publicationPaymentId) : null;
  } catch (e: any) {
    anotar('PAGO-NO-LEIDO', `no se pudo leer el pago de la publicación: ${e?.message}`);
  }
  // Lo que el libro ya le acreditó al saldo por ESTE pago (una baja de precio, un trabajador que no pudo…). El IVA se deduce como lo que sobra del total, así que con el
  // precio ya REBAJADO esa devolución caía dentro del «IVA» y se devolvía otra vez al cancelar: el precio pagado es el actual más lo que ya volvió.
  const acreditadoAlSaldoDelPago = pagoReal ? await acreditadoAlSaldoPorElPago(String((pagoReal as any).id)) : 0;
  const { comision, iva, procesamiento } = componentesDelPago(pagoReal as any, jobPrice + acreditadoAlSaldoDelPago);

  const liq = liquidarCancelacion({
    precio: jobPrice,
    comision,
    iva,
    procesamiento,
    aprobada: opts.aprobada,
    hayTrabajador: hasWorker,
    tardia: esTardia,
    parteTrabajador: POLITICAS.CANCELACION_TARDIA_PARTE_TRABAJADOR,
  });

  // Spec 009, T14: la plata ya no vuelve al medio de pago. Lo que le toca al cliente vuelve a su saldo, con el mismo monto (la retención de
  // `alRetirar` se aplica si después lo retira), y se usa o se retira desde la fecha de T13 (liberacionDeLaPublicacion). Si alguien pide
  // `devolucion` (una pantalla vieja), se trata como saldo.
  const salida: SalidaDeLaPlata = 'saldo';
  const { disponibleDesde: desdeLaDevolucion } = await liberacionDeLaPublicacion(job as any);

  // ANTES de mover plata: el pago que la justifica tiene que estar confirmado, ser del cliente y de esta publicacion, y cerrar en monto,
  // moneda y fecha. Para devolver por Mercado Pago se le pregunta ademas a Mercado Pago, en este momento.
  const jobParaControlar = {
    id: String(job.id),
    clientId: String(job.clientId),
    price: jobPrice,
    publicationPaymentId: (job as any).publicationPaymentId ? String((job as any).publicationPaymentId) : null,
    publicationPaid: (job as any).publicationPaid === true,
  };
  const canceladoEl = (job as any).cancelledAt ? new Date((job as any).cancelledAt) : new Date();
  const control = controlarPagoOriginal({
    job: jobParaControlar,
    pago: pagoReal as any,
    monto: liq.aCliente,
    destino: 'saldo',
    canceladoEl,
    acreditadoAlSaldoDelPago,
    pagadaConSaldo: pagoReal ? undefined : await pagadaConSaldoSegunElLibro(String(job.id)),
  });
  controles = control.controles;

  // El pago no esta confirmado, o no es de este cliente / esta publicacion, o no cierra: NO se acredita nada ni se devuelve nada. El trabajo
  // ya quedo cancelado; la plata la resuelve una persona con los numeros a la vista (si no, acreditar "a ciegas" le regalaria saldo a quien
  // nunca pago).
  const moverPlata = control.aprobado || (salida === 'saldo' && control.recibioElDinero);
  if (!moverPlata) {
    const p = problemaDesdeControles('PAGO-SIN-CONFIRMAR', control, 'no se movió dinero');
    anotar('PAGO-SIN-CONFIRMAR', p.detalle, { controles: p.controles });
  }

  const devueltoPorMp = 0;
  let acreditado = false;
  let pendienteHasta: string | null = null;

  // Al cliente, como saldo a favor. acreditarSaldo bloquea la fila y escribe
  // el asiento en la misma transaccion: saldo y libro no pueden separarse.
  if (moverPlata && salida === 'saldo' && liq.aCliente > 0) {
    try {
      const client = await User.findByPk(job.clientId, { attributes: ['id'] });
      if (!client) throw new Error('el cliente del trabajo no existe');

      // Si el pago original todavía está en Mercado Pago, la plata no está en la cuenta de DOAPP: queda a favor PENDIENTE (el cliente la ve, no la puede
      // usar ni retirar) y pasa a su saldo cuando Mercado Pago la libera (ver acreditarDevolucion).
      const devolucion = await acreditarDevolucion(String(job.clientId), liq.aCliente, `Saldo a favor por cancelación de "${job.title}"`, {
        relatedModel: 'Job',
        relatedId: job.id,
        metadata: {
          reason: `job_cancelled_${liq.regla}`,
          origen: 'cancelacion',
          jobId: job.id,
          jobPrice,
          procesamientoNoVuelve: liq.procesamientoNoVuelve,
          retieneApp: liq.retieneApp,
          aTrabajador: liq.aTrabajador,
          // Lo que se descuenta si retira este saldo a efectivo. Lo lee el retiro.
          alRetirar: liq.alRetirar,
          horasHastaInicio: Math.round(opts.horasHastaInicio * 100) / 100,
          actor: opts.actor,
          // Que se comprobo del pago antes de acreditar: quien lo confirmo, monto y fecha. Es lo que se mira si despues hay un reclamo.
          comprobaciones: control.controles.map(({ id, ok, esperado, encontrado }) => ({ id, ok, esperado, encontrado })),
          // Spec 009, T14: hasta esa fecha (T13) es a favor pendiente: no se usa ni se retira.
          disponibleDesde: desdeLaDevolucion,
          pagoId: (pagoReal as any)?.id ?? null,
          // Sin trabajador, esta devolución sirve para volver a publicar: se vincula a la publicación cuando pasa a ser saldo.
          ...(!hasWorker ? { vincularAlLiquidar: true } : {}),
        },
      });
      acreditado = true;
      pendienteHasta = devolucion.pendiente ? devolucion.disponibleDesde ?? null : null;
      // Sin trabajador, ese saldo es de ESTA publicación: sirve para volver a publicarla (reprogramar) y, si se retira, ya no. Si todavía es pendiente,
      // se vincula recién cuando se liquida (liquidarSaldoPendiente): hasta entonces no hay saldo que vincular.
      if (!hasWorker && !devolucion.pendiente) await vincularCredito(String(job.id), liq.aCliente).catch(() => {});

      await Notification.create({
        recipientId: job.clientId,
        type: pendienteHasta ? 'info' : 'success',
        category: 'payment',
        title: pendienteHasta ? 'Saldo a favor pendiente' : 'Saldo a favor acreditado',
        message: mensajeDeCancelacion(liq, job.title, pendienteHasta),
        relatedModel: 'Job',
        relatedId: job.id,
        read: false,
      } as any).catch(() => {
        /* el saldo ya esta acreditado; el aviso es secundario */
      });
    } catch (e: any) {
      // Lo peor que puede pasar: el trabajo cancelado y la plata sin mover.
      // No se traga: queda en el libro, se le avisa a administracion, y el
      // llamador lo devuelve para que el cliente lo vea.
      anotar('SALDO-ACREDITACION-FALLIDA', `no se pudo acreditar ${$(liq.aCliente)} al cliente: ${e?.message}`);
    }
  }

  // Al trabajador: la mitad de la bolsa por el dia que reservo y perdio.
  const porTrabajador = liq.aTrabajador > 0 && hasWorker
    ? Math.round((liq.aTrabajador / selectedWorkers.length) * 100) / 100
    : 0;

  if (porTrabajador > 0) {
    const { default: emailService } = await import('./email.js');
    for (const workerId of selectedWorkers) {
      const worker = await User.findByPk(workerId).catch(() => null);
      if (!worker) continue;

      // Cada trabajador por separado: que falle el credito de uno no puede
      // dejar sin cobrar a los demas ni cortar el resto de la liquidacion.
      try {
        await acreditarSaldo(String(workerId), porTrabajador, `Compensación por cancelación tardía de "${job.title}"`, {
          relatedModel: 'Job',
          relatedId: job.id,
          tipo: 'payment',
          // La compensación sale de lo que pagó el cliente: no se retira antes de que Mercado Pago libere ese pago.
          metadata: { reason: 'job_cancelled_late_compensation', jobId: job.id, jobPrice, disponibleDesde: desdeLaDevolucion },
        });
      } catch (e: any) {
        anotar('TRABAJADOR-COMPENSACION-FALLIDA', `no se pudo acreditar ${$(porTrabajador)} al trabajador ${workerId}: ${e?.message}`);
        continue;
      }

      await Notification.create({
        recipientId: workerId,
        type: 'warning',
        category: 'payment',
        title: 'El cliente canceló el trabajo',
        message: `"${job.title}" fue cancelado con menos de ${POLITICAS.CANCELACION_CLIENTE_HORAS_ANTES} horas de anticipación. Por el día que reservaste se te acreditaron ${$(porTrabajador)} a tu saldo. Podés pedir la transferencia desde tu balance.`,
        relatedModel: 'Job',
        relatedId: job.id,
        read: false,
      } as any).catch(() => { /* el saldo ya esta; el aviso es secundario */ });
      // Import perezoso: traer server/index.js arriba arrastra el servidor
      // entero (y rompe los tests que solo quieren liquidar).
      try {
        const { socketService } = await import('../index.js');
        socketService.notifyUser(workerId, 'job_cancelled_compensation', { jobId: job.id, amount: porTrabajador });
      } catch { /* sin socket en tests */ }
      if ((worker as any).email) {
        emailService.sendEmail({
          to: (worker as any).email,
          subject: `Cancelaron "${job.title}" — tenés una compensación`,
          html: `
            <h2>El cliente canceló el trabajo</h2>
            <p>Hola <strong>${(worker as any).name || ''}</strong>, el cliente canceló <strong>"${job.title}"</strong> con menos de ${POLITICAS.CANCELACION_CLIENTE_HORAS_ANTES} horas de anticipación.</p>
            <p>Por el día que reservaste te corresponde la mitad del precio: <strong>${$(porTrabajador)}</strong>. Ya está en tu saldo de DOAPP y podés pedir la transferencia a tu cuenta desde la sección Balance.</p>
            <p style="color:#666;font-size:12px">Es lo que dicen los términos (punto 9.3). Si algo no te cierra, escribinos desde el centro de ayuda.</p>
          `,
        }).catch((e: any) => console.error('[cancelación] email al trabajador:', e?.message));
      }
    }
  }

  // Las notas informativas (por ejemplo "ese pago no tiene numero de Mercado Pago, se acredito como saldo") no alarman a nadie: el dinero se
  // movio bien. Solo avisa a administracion lo que de verdad necesita una persona.
  const paraAdmin = problemas.filter((p) => problemaDelCatalogo(p.codigo)?.gravedad !== 'baja');

  await logMoneyEvent({
    action: 'JOB_CANCELLED_SETTLED',
    actor: `${opts.actor.tipo === 'admin' ? 'admin' : 'user'}:${opts.actor.id}`,
    severity: paraAdmin.length > 0 ? 'high' : liq.aTrabajador > 0 ? 'medium' : 'low',
    description:
      `Publicación cancelada (${opts.actor.tipo}). Regla: ${liq.regla}. Salida: ${salida}.` +
      `${opts.motivo ? ` Motivo: ${opts.motivo}` : ''}` +
      `${errores.length > 0 ? ` PROBLEMAS: ${errores.join(' | ')}` : ''}`,
    userId: job.clientId,
    monto: jobPrice,
    moneda: 'ARS',
    metadata: {
      jobId: job.id, ...liq, salida, devueltoPorMp, errores, problemas, controles,
      horasHastaInicio: Math.round(opts.horasHastaInicio * 100) / 100,
      trabajadores: selectedWorkers,
    },
  }).catch(() => {});

  // Plata que no se movio: tiene que verlo una persona hoy, no aparecer en la auditoria de saldos dentro de una semana. La notificacion
  // lleva el codigo y el enlace a la guia.
  await avisarProblemasDeDinero(paraAdmin, {
    titulo: `Cancelación con plata sin mover o a revisar: "${job.title}"`,
    relatedModel: 'Job',
    relatedId: String(job.id),
    userId: String(job.clientId),
    actor: `${opts.actor.tipo === 'admin' ? 'admin' : 'user'}:${opts.actor.id}`,
  });

  return { liq, trabajadores: selectedWorkers, porTrabajador, salida, devueltoPorMp, errores, problemas, controles, plataMovida: devueltoPorMp > 0 || acreditado, pendienteHasta };
}


/**
 * El mensaje para el cliente, con el desglose y sin eufemismos. Dice las dos
 * cosas que importan: cuanto tiene ahora como saldo (y que usarlo no cuesta),
 * y cuanto le quedaria si lo retira a efectivo. Si todavia no se puede usar
 * (`pendienteHasta`: el fin pactado mas los dias de reclamo, o la liberacion de
 * Mercado Pago si es posterior), lo que le toca es a favor PENDIENTE, y el
 * mensaje lo dice con la fecha (spec 009, T18).
 */
export function mensajeDeCancelacion(liq: LiquidacionCancelacion, titulo?: string, pendienteHasta?: string | null): string {
  const hasta = pendienteHasta ? new Date(pendienteHasta).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) : null;
  const aFavor = (detalle: string, conVolver: boolean) =>
    hasta
      ? `Te quedan ${$(liq.aCliente)} a favor ${detalle}, pendientes de liquidar: vuelven a tu saldo y los podés usar o retirar desde el ${hasta} (hasta entonces no los podés usar ni retirar).${conVolver ? ' Cuando estén en tu saldo podés volver a publicar sin pagar de nuevo.' : ''}`
      : `Tenés ${$(liq.aCliente)} de saldo a favor ${detalle}${conVolver ? ': podés volver a publicar sin pagar de nuevo.' : '.'}`;
  const h = POLITICAS.CANCELACION_CLIENTE_HORAS_ANTES;
  const que = titulo ? `"${titulo}"` : 'la publicación';
  const retencion = liq.alRetirar.comision;
  const enEfectivo = Math.max(0, liq.aCliente - retencion);
  const retiro = retencion > 0
    ? ` Si en cambio lo retirás a tu cuenta, recibís ${$(enEfectivo)}: se descuentan ${$(retencion)} de la comisión por la revisión ya hecha.`
    : ' Retirarlo a tu cuenta no tiene costo.';
  const proc = liq.procesamientoNoVuelve > 0
    ? ` El costo de procesamiento del pago (${$(liq.procesamientoNoVuelve)}) no se devuelve: la pasarela ya lo cobró.`
    : '';
  const m: Record<LiquidacionCancelacion['regla'], string> = {
    antes_de_aprobar: `Se canceló ${que} antes de aprobarse. ${aFavor('(precio y comisión)', true)}${retiro}${proc}`,
    sin_trabajador: `Se canceló ${que} sin trabajador seleccionado. ${aFavor('(precio y comisión)', true)}${retiro}${proc}`,
    con_tiempo: `Se canceló ${que}. ${aFavor('(el precio del trabajo; la comisión de publicación no se devuelve porque ya había un trabajador seleccionado)', false)}${retiro}${proc}`,
    tardia_con_trabajador: `Se canceló ${que} con menos de ${h} horas. La mitad del precio es para el trabajador que reservó el día (${$(liq.aTrabajador)}); la otra mitad, ${$(liq.aCliente)}, ${hasta ? `queda a tu favor, pendiente de liquidar: vuelve a tu saldo y la podés usar o retirar desde el ${hasta}` : 'es tu saldo a favor'}. La comisión de publicación no se devuelve.${retiro}${proc}`,
  };
  return m[liq.regla];
}
