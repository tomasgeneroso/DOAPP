import { Op } from 'sequelize';
import { Job } from '../models/sql/Job.model.js';
import { Payment } from '../models/sql/Payment.model.js';
import { User } from '../models/sql/User.model.js';
import { Contract } from '../models/sql/Contract.model.js';
import { Proposal } from '../models/sql/Proposal.model.js';
import { AuditLog } from '../models/sql/AuditLog.model.js';
import BalanceTransaction from '../models/sql/BalanceTransaction.model.js';
import { quienConfirmoElPago } from './controlesDeDinero.js';
import { esDevolucionDeLaPublicacion } from './creditoDePublicacion.js';
import { ChatMessage } from '../models/sql/ChatMessage.model.js';
import { eleccionDeLaPostulacion, cambiosDePrecioSinAnotar, precioConQueSeCreo } from '../../shared/admin/historiaDePublicacion.js';
import { incoherenciasDelTrabajo, INCOHERENCIAS } from '../../shared/jobs/coherenciaDeEstados.js';
import { avanceDelPedido, fraseDelCambio, lineasDelCambio, type CambioDeTarea } from '../../shared/jobs/cambiosDeTareas.js';
import { historialDelTrabajo } from './cambiosDeTareas.js';
import { fraseDelCambioDelTrabajo, lineasDelCambioDelTrabajo, type CambioDelTrabajo } from '../../shared/jobs/cambiosDelTrabajo.js';
import { historialDeCambiosDelTrabajo } from './cambiosDelTrabajo.js';

/**
 * El EXPEDIENTE de una publicación: todo lo que administración necesita para entender qué pasó con ella y con su plata, en un solo lugar.
 *
 * Reúne lo que antes había que buscar a mano en la base: la publicación (quién la creó, la revisó, la pausó, la canceló), el pago que la
 * respalda (y quién lo confirmó), los movimientos de saldo que generó (con quién los hizo), los contratos, las postulaciones y el rastro
 * de auditoría; los ordena en una cronología y marca con alertas lo que no cierra (por ejemplo, plata devuelta de una publicación que nunca
 * se cobró). Solo LEE.
 */

export interface Persona {
  id: string;
  nombre: string;
  email: string | null;
  rol: string | null;
}

/** Una alerta que una persona del equipo marcó como explicada: el registro quedó así, pero fue por esta razón. No borra ni corrige nada. */
export interface ExplicacionDeAlerta {
  por: Persona | null;
  el: string;
  motivo: string;
}

export interface Alerta {
  nivel: 'alta' | 'media' | 'info';
  /** Identifica la alerta aunque cambie su texto (los números del detalle cambian; el código no). Es a lo que se ata una explicación. */
  codigo: string;
  /** Si el equipo ya la explicó. Una alerta explicada sigue a la vista, pero no cuenta como pendiente. */
  explicada?: ExplicacionDeAlerta;
  titulo: string;
  detalle: string;
  /** Qué hacer al respecto. */
  queHacer?: string;
}

export interface MovimientoDeSaldo {
  id: string;
  fecha: string;
  tipo: string;
  monto: number;
  estado: string;
  descripcion: string;
  usuario: Persona | null;
  origen: string | null;
  hechoPor: { tipo: string | null; persona: Persona | null } | null;
  saldoAntes: number;
  saldoDespues: number;
  pagoId: string | null;
  /** Es una devolución por cancelación y no tiene pago anotado. */
  sinPago: boolean;
  /** La publicación a la que se refiere el movimiento (si el asiento la nombra). */
  publicacionId: string | null;
}

export interface EventoDeLaLinea {
  fecha: string;
  tipo: 'publicacion' | 'pago' | 'saldo' | 'contrato' | 'postulacion' | 'auditoria' | 'tareas';
  titulo: string;
  detalle?: string;
  quien?: string | null;
  monto?: number | null;
}

export interface ExpedienteDePublicacion {
  publicacion: {
    id: string;
    titulo: string;
    estado: string;
    previousStatus?: string | null;
    pausedByAdmin?: boolean;
    precio: number;
    /** El precio con el que se creó (si después se cambió, `precio` es el de hoy). */
    precioOriginal: number;
    trabajadoresPedidos: number;
    trabajadoresElegidos: number;
    puedeEmpezarConMenos: boolean;
    inicio: string | null;
    fin: string | null;
    creadaEl: string | null;
    dueno: Persona | null;
    figuraPagada: boolean;
    pagadaEl: string | null;
    pagoId: string | null;
    pagadaConSaldo: boolean;
    creditoVinculado: number;
    revisadaPor: Persona | null;
    revisadaEl: string | null;
    motivoDeRechazo: string | null;
    pausadaPorAdmin: boolean;
    reprogramadaDesde: { inicio: string | null; fin: string | null; el: string | null } | null;
    canceladaPor: Persona | null;
    canceladaComo: string | null;
    canceladaEl: string | null;
    motivoDeCancelacion: string | null;
    cancelacionDefinitiva: boolean;
  };
  pago: {
    id: string;
    monto: number;
    moneda: string;
    estado: string;
    medio: string;
    mercadoPago: { id: string | null; estado: string | null };
    confirmadoPor: string | null;
    pagador: Persona | null;
    aprobadoPor: Persona | null;
    aprobadoEl: string | null;
    /** La misma cuenta que pagó fue la que lo aprobó. */
    aprobadoPorElPagador: boolean;
    /** Lo confirmó una persona (transferencia, comprobante), no una pasarela: nadie más comprobó que el dinero entró. */
    esManual: boolean;
    comision: number;
    devuelto: number;
    creadoEl: string | null;
    pagadoEl: string | null;
  } | null;
  pagosDeContratos: Array<{ id: string; contratoId: string | null; monto: number; moneda: string; estado: string; tipo: string; creadoEl: string | null }>;
  movimientos: MovimientoDeSaldo[];
  contratos: Array<{
    id: string;
    estado: string;
    trabajador: Persona | null;
    precio: number;
    comision: number;
    total: number;
    pago: string;
    garantia: string;
    confirmoElDueno: boolean;
    confirmoElTrabajador: boolean;
    inicio: string | null;
    fin: string | null;
    creadoEl: string | null;
    canceladoPor: Persona | null;
    motivoDeCancelacion: string | null;
  }>;
  postulaciones: { total: number; porEstado: Record<string, number>; lista: Array<{ id: string; persona: Persona | null; estado: string; creadaEl: string | null; elegidaEl: string | null; elegidaPor: string | null }> };
  auditoria: Array<{ fecha: string; accion: string; descripcion: string; gravedad: string; quien: string | null; sobre: string }>;
  /** Los cambios de las tareas (pedidos, respuestas y cambios directos), en orden cronológico: es la misma cronología que ven quien contrató y quien trabaja. */
  cambiosDeTareas: CambioDeTarea[];
  /** Los pedidos de cambio del trabajo (descripción, lugar y demás lo acordado) con alguien elegido, en orden cronológico. */
  cambiosDelTrabajo: CambioDelTrabajo[];
  linea: EventoDeLaLinea[];
  alertas: Alerta[];
  /** Listas que no se pudieron leer (la página sigue con lo demás). */
  avisos: string[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const iso = (v: unknown): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const pesos = (n: number) => `$${r2(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Las acciones del registro de auditoría que guardan una explicación. El registro solo se agrega: explicar o quitar la explicación son dos asientos, nunca un borrado. */
export const ACCION_EXPLICAR_ALERTA = 'expediente.explicar_alerta';
export const ACCION_QUITAR_EXPLICACION = 'expediente.quitar_explicacion';

/** Todos los códigos que puede tener una alerta. Solo se puede explicar una alerta de nivel «alta» o «media» (las «info» no piden nada). */
export const CODIGOS_DE_ALERTA = [
  'devolucion-sin-cobro-corregida', 'devolucion-sin-cobro', 'figura-pagada-sin-pago', 'pago-no-recibido', 'pago-aprobado-por-el-pagador', 'pago-manual',
  'devuelto-de-mas', 'doble-devolucion', 'pago-menor-que-el-precio', 'pago-anulado', 'devolucion-sin-pago-anotado', 'ajustes-manuales', 'pausada-por-admin',
  'reprogramada', 'plata-a-favor-pendiente', 'saldo-vinculado', 'en-curso-sin-contrato', 'estados-que-no-coinciden',
] as const;

/**
 * Las explicaciones vigentes de una publicación: por código, la última entrada del registro (explicar o quitar). Lee SOLO ese tipo de asientos, así que no depende del
 * tope de filas de la pestaña «Auditoría».
 */
export async function explicacionesVigentes(jobId: string): Promise<Map<string, { por: string | null; el: string; motivo: string }>> {
  const filas: any[] = await AuditLog.findAll({
    where: { targetId: String(jobId), action: { [Op.in]: [ACCION_EXPLICAR_ALERTA, ACCION_QUITAR_EXPLICACION] } } as any,
    order: [['createdAt', 'ASC']],
    limit: 500,
  });
  const vigentes = new Map<string, { por: string | null; el: string; motivo: string }>();
  for (const f of filas) {
    const codigo = String(f.metadata?.codigo ?? '');
    if (!codigo) continue;
    if (f.action === ACCION_QUITAR_EXPLICACION) vigentes.delete(codigo);
    else vigentes.set(codigo, { por: f.performedBy ? String(f.performedBy) : null, el: new Date(f.createdAt).toISOString(), motivo: String(f.metadata?.motivo ?? '') });
  }
  return vigentes;
}

const ESTADOS_CON_DINERO = new Set(['completed', 'held_escrow', 'awaiting_confirmation', 'confirmed_for_payout', 'verified', 'approved']);

export interface DatosParaLasAlertas {
  estado: string;
  precio: number;
  figuraPagada: boolean;
  /** El pago registrado de la publicación (el que figura en la publicación, no el que anotó un asiento). */
  pagoId: string | null;
  pagadaConSaldo: boolean;
  creditoVinculado: number;
  pausadaPorAdmin: boolean;
  reprogramada: boolean;
  duenoNombre: string | null;
  pago: { monto: number; moneda: string; estado: string; medio?: string; aprobadoPorElPagador?: boolean; esManual?: boolean } | null;
  /** Devoluciones por cancelación de esta publicación. `pagoId` es el pago que anotó el asiento (los viejos no lo anotan). */
  devoluciones: Array<{ monto: number; pagoId: string | null }>;
  /** Lo que ya se descontó con ajustes manuales atados a esta publicación (scripts/ajustarSaldo --publicacion). */
  corregidoAMano?: number;
  /** Plata a favor del dueño que todavía NO está en su saldo (el pago original sigue en Mercado Pago), con la fecha en que pasa a ser saldo. */
  pendientes?: Array<{ monto: number; disponibleDesde: string | null }>;
  /** Contratos que siguen en pie (sin los cancelados ni los rechazados). */
  contratosVigentes?: number;
  /** Lo que no coincide entre el trabajo, sus contratos y sus postulaciones (shared/jobs/coherenciaDeEstados.ts). */
  estadosQueNoCoinciden?: string[];
  jobId?: string;
}

/** Lo que no cierra de una publicación, en palabras y con qué hacer. Pura: se prueba sin base de datos. */
export function alertasDeLaPublicacion(d: DatosParaLasAlertas): Alerta[] {
  const alertas: Alerta[] = [];
  const totalDevuelto = r2(d.devoluciones.reduce((s, x) => s + x.monto, 0));
  const corregido = d.corregidoAMano ?? 0;
  const pagoVigente = d.pago && d.pago.estado !== 'cancelled' && d.pago.estado !== 'failed' && d.pago.estado !== 'rejected';

  if (d.estado === 'in_progress' && d.contratosVigentes === 0) {
    alertas.push({
      nivel: 'alta',
      codigo: 'en-curso-sin-contrato', titulo: 'Figura en curso y no tiene ningún contrato',
      detalle: 'Un trabajo en curso tiene que tener el contrato de quien lo está haciendo. Sin contrato nadie puede confirmarlo, cobrarlo ni reclamar.',
      queHacer: `Mirá la cronología y las postulaciones para ver a quién se eligió. En el servidor, npx tsx server/scripts/revisarCoherenciaDeEstados.ts --publicacion=${d.jobId || '<id>'} muestra las dos formas de arreglarlo sin cambiar nada.`,
    });
  } else if ((d.estadosQueNoCoinciden?.length ?? 0) > 0) {
    alertas.push({
      nivel: 'alta',
      codigo: 'estados-que-no-coinciden', titulo: 'El trabajo, sus contratos y sus postulaciones no coinciden',
      detalle: `${d.estadosQueNoCoinciden!.join('. ')}.`,
      queHacer: `En el servidor, npx tsx server/scripts/revisarCoherenciaDeEstados.ts --publicacion=${d.jobId || '<id>'} muestra qué se puede hacer sin cambiar nada.`,
    });
  }

  // La publicación NO tiene ningún pago detrás (ni registro de pago ni descuento de saldo) y aun así se devolvió plata.
  if (d.devoluciones.length > 0 && !d.pagoId && !d.pagadaConSaldo) {
    if (corregido >= totalDevuelto - 0.01) {
      alertas.push({
        nivel: 'info',
        codigo: 'devolucion-sin-cobro-corregida', titulo: 'Se devolvió plata sin cobro, y ya se corrigió',
        detalle: `Se habían acreditado ${pesos(totalDevuelto)} sin pago detrás; se descontaron con un ajuste manual (queda en el historial del usuario).`,
      });
    } else {
      alertas.push({
        nivel: 'alta',
        codigo: 'devolucion-sin-cobro', titulo: 'Se devolvió plata de una publicación que nunca se cobró',
        detalle: `Se acreditaron ${pesos(totalDevuelto)} al saldo de ${d.duenoNombre || 'el dueño'} por cancelar esta publicación, pero no tiene ningún pago registrado ni un descuento de saldo detrás: esa plata no entró.`,
        queHacer: 'Confirmá en Pagos que no hubo un cobro real. Si no lo hubo, descontalo con el script ajustarSaldo (queda como asiento de ajuste en el historial del usuario).',
      });
    }
  } else if (d.figuraPagada && !d.pagoId && !d.pagadaConSaldo && !['draft', 'pending_payment'].includes(d.estado)) {
    alertas.push({
      nivel: 'media',
      codigo: 'figura-pagada-sin-pago', titulo: 'Figura pagada pero no tiene pago registrado',
      detalle: 'La publicación está marcada como pagada, pero no hay un pago ni un descuento de saldo del dueño que lo respalde (puede ser un contrato libre de comisión, de prueba, o una cotización pagada por otro camino).',
      queHacer: 'Si se cancela, no se devuelve nada (no hay plata que devolver). Revisá si hubo un cobro real antes de dar por buena la publicación.',
    });
  }

  if (d.pago && pagoVigente) {
    if (d.figuraPagada && !ESTADOS_CON_DINERO.has(d.pago.estado)) {
      alertas.push({
        nivel: 'alta',
        codigo: 'pago-no-recibido', titulo: `La publicación figura pagada pero su pago está «${d.pago.estado}»`,
        detalle: `El pago de ${pesos(d.pago.monto)} no está en un estado de dinero recibido, y aun así la publicación se dio por pagada.`,
        queHacer: 'Revisá el pago (comprobante, Mercado Pago). Si el dinero no llegó, la publicación no debería estar publicada.',
      });
    }

    // Un pago que NADIE más verificó: lo confirmó a mano la misma cuenta que pagó. Es lo que dejó pasar el caso «try» ($431.956,80).
    if (d.pago.esManual && d.pago.aprobadoPorElPagador && ESTADOS_CON_DINERO.has(d.pago.estado)) {
      alertas.push({
        nivel: 'media',
        codigo: 'pago-aprobado-por-el-pagador', titulo: 'Pago aprobado a mano por la misma persona que pagó',
        detalle: `El pago de ${pesos(d.pago.monto)}${d.pago.medio ? ` (${d.pago.medio})` : ''} lo confirmó a mano la misma cuenta que lo hizo, sin que una pasarela lo confirmara. Nadie más comprobó que el dinero haya entrado.`,
        queHacer: 'Confirmá en el banco que el dinero entró. Si no entró, anulá el pago (script anularPago) y, si se devolvió algo al saldo, descontalo con ajustarSaldo --publicacion.',
      });
    } else if (d.pago.esManual && ESTADOS_CON_DINERO.has(d.pago.estado)) {
      alertas.push({ nivel: 'info', codigo: 'pago-manual', titulo: 'Pago confirmado a mano (sin pasarela)', detalle: 'Lo confirmó una persona (transferencia o comprobante), no una pasarela de pago.' });
    }

    if (totalDevuelto > d.pago.monto + 0.01) {
      alertas.push({
        nivel: 'alta',
        codigo: 'devuelto-de-mas', titulo: 'Se devolvió más de lo que se pagó',
        detalle: `Pagó ${pesos(d.pago.monto)} y se devolvieron ${pesos(totalDevuelto)}.`,
        queHacer: 'Corregí la diferencia con ajustarSaldo y revisá por qué se acreditó de más.',
      });
    }
    // El mismo pago devuelto más de una vez. Los asientos viejos no anotan el pago: se cuenta el de la publicación.
    const porPago = new Map<string, number>();
    for (const x of d.devoluciones) {
      const clave = x.pagoId ?? d.pagoId;
      if (clave) porPago.set(clave, (porPago.get(clave) || 0) + 1);
    }
    if ([...porPago.values()].some((n) => n > 1)) {
      alertas.push({
        nivel: 'alta',
        codigo: 'doble-devolucion', titulo: 'El mismo pago se devolvió más de una vez',
        detalle: 'Hay más de una devolución por cancelación apuntando al mismo pago.',
        queHacer: 'Corré corregirDobleDevolucion (muestra qué haría antes de tocar nada).',
      });
    }
    if (d.pago.moneda.toUpperCase() === 'ARS' && d.pago.monto + 1 < d.precio) {
      alertas.push({
        nivel: 'media',
        codigo: 'pago-menor-que-el-precio', titulo: 'El pago es menor que el precio de la publicación',
        detalle: `Pagó ${pesos(d.pago.monto)} y el precio es ${pesos(d.precio)}. Puede ser un precio que cambió después, pero conviene mirarlo.`,
      });
    }
  }

  if (d.pago && !pagoVigente) {
    alertas.push({ nivel: 'info', codigo: 'pago-anulado', titulo: `El pago está ${d.pago.estado === 'cancelled' ? 'anulado' : d.pago.estado}`, detalle: 'Ya no cuenta como dinero recibido.' });
  }
  // Un asiento viejo que no anota el pago, de una publicación que sí lo tiene: no es «sin cobro», es un dato que falta en el asiento.
  if (d.pagoId && d.devoluciones.some((x) => !x.pagoId)) {
    alertas.push({ nivel: 'info', codigo: 'devolucion-sin-pago-anotado', titulo: 'La devolución no anota de qué pago salió', detalle: 'Es un asiento anterior a que se anotara el pago; se respalda con el pago registrado de la publicación.' });
  }
  if (corregido > 0 && d.devoluciones.length > 0 && !(d.devoluciones.length > 0 && !d.pagoId && !d.pagadaConSaldo)) {
    alertas.push({ nivel: 'info', codigo: 'ajustes-manuales', titulo: 'Hay ajustes manuales por esta publicación', detalle: `Se descontaron ${pesos(corregido)} con ajustes manuales (queda en el historial del usuario).` });
  }

  if (d.pausadaPorAdmin) {
    alertas.push({ nivel: 'info', codigo: 'pausada-por-admin', titulo: 'La pausó un administrador', detalle: 'El dueño la tiene que editar y volver a publicar; vuelve a pasar por revisión.' });
  }
  if (d.reprogramada) {
    alertas.push({ nivel: 'info', codigo: 'reprogramada', titulo: 'Fue reprogramada', detalle: 'Las fechas anteriores figuran abajo, en «Publicación».' });
  }
  const pendientes = d.pendientes ?? [];
  if (pendientes.length > 0) {
    const total = r2(pendientes.reduce((s, x) => s + x.monto, 0));
    const primera = pendientes.map((x) => x.disponibleDesde).filter((x): x is string => !!x).sort()[0];
    alertas.push({
      nivel: 'info',
      codigo: 'plata-a-favor-pendiente', titulo: 'Hay plata a favor del dueño pendiente de liquidar',
      detalle: `${pesos(total)} que todavía NO están en el saldo de ${d.duenoNombre || 'el dueño'}: el pago original sigue en Mercado Pago${primera ? ` y pasan a su saldo el ${new Date(primera).toLocaleDateString('es-AR')}` : ''}. Hasta entonces no los puede usar ni retirar.`,
    });
  }
  if (d.creditoVinculado > 0) {
    alertas.push({
      nivel: 'info',
      codigo: 'saldo-vinculado', titulo: 'Tiene saldo vinculado',
      detalle: `${pesos(d.creditoVinculado)} del saldo del dueño están vinculados a esta publicación (sirven para volver a publicarla; si los retira, hay que pagarla de nuevo).`,
    });
  }
  const orden = { alta: 0, media: 1, info: 2 } as const;
  return alertas.sort((a, b) => orden[a.nivel] - orden[b.nivel]);
}

/** Les pone su explicación a las alertas que el equipo ya explicó, y las manda al final: lo que sigue pendiente se ve primero. */
export function conExplicaciones(alertas: Alerta[], explicaciones: Map<string, ExplicacionDeAlerta>): Alerta[] {
  const orden = { alta: 0, media: 1, info: 2 } as const;
  return alertas
    .map((a) => (a.nivel !== 'info' && explicaciones.has(a.codigo) ? { ...a, explicada: explicaciones.get(a.codigo)! } : a))
    .sort((a, b) => Number(!!a.explicada) - Number(!!b.explicada) || orden[a.nivel] - orden[b.nivel]);
}

export async function expedienteDePublicacion(jobId: string): Promise<ExpedienteDePublicacion | null> {
  const job: any = await Job.findByPk(jobId);
  if (!job) return null;

  // Cada lista se pide por separado: si una falla, la página sigue con lo demás y lo dice en `avisos`.
  const avisos: string[] = [];
  const seguro = async <T,>(nombre: string, f: () => Promise<T>, vacio: T): Promise<T> => {
    try {
      return await f();
    } catch (e: any) {
      avisos.push(`${nombre}: ${e?.message}`);
      return vacio;
    }
  };

  const pagoRegistrado: any = job.publicationPaymentId ? await seguro('pago', () => Payment.findByPk(job.publicationPaymentId), null as any) : null;

  const contratos: any[] = await seguro('contratos', () => Contract.findAll({ where: { jobId }, order: [['createdAt', 'ASC']] }), [] as any[]);
  const idsDeContratos = contratos.map((c) => String(c.id));

  const [movimientosCrudos, postulaciones, pagosDeContratos]: [any[], any[], any[]] = await Promise.all([
    seguro(
      'movimientos de saldo',
      () =>
        BalanceTransaction.findAll({
          where: {
            [Op.or]: [
              { metadata: { jobId: String(jobId) } },
              { metadata: { relatedModel: 'Job', relatedId: String(jobId) } },
              { metadata: { corrigeLaPublicacion: String(jobId) } },
              ...(idsDeContratos.length > 0 ? [{ relatedContractId: { [Op.in]: idsDeContratos } }] : []),
            ],
          } as any,
          order: [['createdAt', 'ASC']],
          limit: 200,
        }),
      [] as any[],
    ),
    seguro('postulaciones', () => Proposal.findAll({ where: { jobId }, attributes: ['id', 'status', 'freelancerId', 'createdAt', 'updatedAt', 'approvedAt', 'approvedBy'], order: [['createdAt', 'ASC']] }), [] as any[]),
    idsDeContratos.length > 0
      ? seguro('pagos de los contratos', () => Payment.findAll({ where: { contractId: { [Op.in]: idsDeContratos } } as any, order: [['createdAt', 'ASC']], limit: 100 }), [] as any[])
      : Promise.resolve([] as any[]),
  ]);

  const cambiosDeTareas = await seguro('cambios de las tareas', () => historialDelTrabajo(String(jobId)), [] as CambioDeTarea[]);
  const cambiosDelTrabajo = await seguro('cambios del trabajo', () => historialDeCambiosDelTrabajo(String(jobId)), [] as CambioDelTrabajo[]);

  // El registro de acciones apunta a lo que se tocó: la publicación, SU PAGO (quién lo aprobó) y sus contratos. Antes solo se miraba la publicación.
  const idsAuditados = [String(jobId), ...(pagoRegistrado ? [String(pagoRegistrado.id)] : []), ...idsDeContratos, ...pagosDeContratos.map((p) => String(p.id))];
  const auditoriaCruda: any[] = await seguro('auditoría', () => AuditLog.findAll({ where: { targetId: { [Op.in]: idsAuditados } } as any, order: [['createdAt', 'ASC']], limit: 150 }), [] as any[]);

  // Las personas que aparecen, en una sola consulta.
  const ids = new Set<string>();
  const sumar = (v: unknown) => {
    if (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)) ids.add(v);
  };
  [job.clientId, job.cancelledById, job.reviewedBy, pagoRegistrado?.payerId, pagoRegistrado?.approvedBy, pagoRegistrado?.escrowVerifiedBy].forEach(sumar);
  for (const c of contratos) [c.doerId, c.cancelledBy].forEach(sumar);
  for (const p of postulaciones) sumar(p.freelancerId);
  for (const a of Array.isArray(job.workerAllocations) ? job.workerAllocations : []) sumar(a.workerId);
  sumar(job.doerId);
  for (const m of movimientosCrudos) {
    sumar(m.userId);
    sumar(m.metadata?.actor?.id);
  }
  for (const a of auditoriaCruda) sumar(a.performedBy);
  const explicacionesCrudas = await seguro('explicaciones', () => explicacionesVigentes(jobId), new Map<string, { por: string | null; el: string; motivo: string }>());
  for (const x of explicacionesCrudas.values()) sumar(x.por);
  const usuarios: any[] = await seguro('personas', () => User.findAll({ where: { id: { [Op.in]: [...ids] } } as any, attributes: ['id', 'name', 'email', 'role'] }), [] as any[]);
  const porId = new Map<string, Persona>(usuarios.map((u) => [String(u.id), { id: String(u.id), nombre: String(u.name || u.email || u.id), email: u.email ?? null, rol: u.role ?? null }]));
  const persona = (id: unknown): Persona | null => (id ? porId.get(String(id)) ?? { id: String(id), nombre: `usuario ${String(id).slice(0, 8)}… (ya no existe)`, email: null, rol: null } : null);

  const movimientos: MovimientoDeSaldo[] = movimientosCrudos.map((m) => {
    const meta = m.metadata || {};
    const origen = meta.origen ?? null;
    return {
      id: String(m.id),
      fecha: iso(m.createdAt) || '',
      tipo: String(m.type),
      monto: Number(m.amount) || 0,
      estado: String(m.status),
      descripcion: String(m.description || ''),
      usuario: persona(m.userId),
      origen,
      hechoPor: meta.actor ? { tipo: meta.actor.tipo ?? null, persona: persona(meta.actor.id) } : null,
      saldoAntes: Number(m.balanceBefore) || 0,
      saldoDespues: Number(m.balanceAfter) || 0,
      pagoId: meta.pagoId ?? null,
      // «Sin pago detrás» = la publicación no tiene ningún pago registrado (el asiento viejo puede no anotarlo aunque exista).
      sinPago: m.type === 'refund' && esDevolucionDeLaPublicacion(meta) && !meta.pagoId && !job.publicationPaymentId,
      publicacionId: meta.jobId ?? (meta.relatedModel === 'Job' ? meta.relatedId ?? null : null) ?? meta.corrigeLaPublicacion ?? null,
    };
  });

  // Un descuento de saldo por esta publicación = se pagó con saldo.
  // Un ajuste manual (corrección) no es un pago con saldo.
  const pagadaConSaldo = movimientos.some((m) => m.tipo === 'adjustment' && m.estado === 'completed' && m.origen !== 'ajuste_manual' && m.publicacionId === String(jobId));
  const corregidoAMano = r2(movimientos.filter((m) => m.origen === 'ajuste_manual' && m.estado === 'completed' && m.monto < 0).reduce((s, m) => s + Math.abs(m.monto), 0));
  // Solo la devolución de la publicación cancelada: otras (un trabajador que no está disponible, un contrato cancelado) se respaldan con el pago del contrato.
  const devoluciones = movimientos.filter((m, i) => m.tipo === 'refund' && m.estado === 'completed' && esDevolucionDeLaPublicacion(movimientosCrudos[i]?.metadata));
  // Lo que se le devolvió a este dueño por esta publicación pero todavía no es saldo (a favor pendiente): no cuenta como devuelto hasta liquidarse.
  const pendientes = movimientos
    .map((m, i) => ({ m, meta: (movimientosCrudos[i]?.metadata || {}) as Record<string, any> }))
    .filter(({ m, meta }) => m.tipo === 'refund' && m.estado === 'pending' && meta.pendienteDeLiquidacion === true && m.publicacionId === String(jobId))
    .map(({ m, meta }) => ({ monto: m.monto, disponibleDesde: meta.disponibleDesde ? String(meta.disponibleDesde) : null }));

  const dueno = persona(job.clientId);
  const elegidos = Array.isArray(job.selectedWorkers) ? job.selectedWorkers.length : 0;
  const reprogramada = job.rescheduledFrom && (job.rescheduledFrom.startDate || job.rescheduledFrom.endDate) ? job.rescheduledFrom : null;

  const pago = pagoRegistrado
    ? {
        id: String(pagoRegistrado.id),
        monto: Number(pagoRegistrado.amount) || 0,
        moneda: String(pagoRegistrado.currency || 'ARS'),
        estado: String(pagoRegistrado.status),
        medio: String(pagoRegistrado.paymentMethod || ''),
        mercadoPago: { id: pagoRegistrado.mercadopagoPaymentId ?? null, estado: pagoRegistrado.mercadopagoStatus ?? null },
        confirmadoPor: quienConfirmoElPago(pagoRegistrado),
        pagador: persona(pagoRegistrado.payerId),
        aprobadoPor: persona(pagoRegistrado.approvedBy ?? pagoRegistrado.escrowVerifiedBy),
        aprobadoPorElPagador: !!(pagoRegistrado.approvedBy ?? pagoRegistrado.escrowVerifiedBy) && String(pagoRegistrado.approvedBy ?? pagoRegistrado.escrowVerifiedBy) === String(pagoRegistrado.payerId),
        esManual: (quienConfirmoElPago(pagoRegistrado) ?? '').startsWith('por un administrador'),
        aprobadoEl: iso(pagoRegistrado.approvedAt ?? pagoRegistrado.escrowVerifiedAt),
        comision: Number(pagoRegistrado.platformFee) || 0,
        devuelto: Number(pagoRegistrado.refundedAmount) || 0,
        creadoEl: iso(pagoRegistrado.createdAt),
        pagadoEl: iso(pagoRegistrado.paidAt),
      }
    : null;

  const historialDePrecios: any[] = Array.isArray(job.priceHistory) ? job.priceHistory : [];
  const precioOriginal = precioConQueSeCreo(job, movimientosCrudos);

  const publicacion: ExpedienteDePublicacion['publicacion'] = {
    id: String(job.id),
    titulo: String(job.title),
    estado: String(job.status),
    previousStatus: job.previousStatus,
    pausedByAdmin: job.pausedByAdmin,
    precio: Number(job.price) || 0,
    precioOriginal,
    trabajadoresPedidos: Number(job.maxWorkers) || 1,
    trabajadoresElegidos: elegidos,
    puedeEmpezarConMenos: job.partialStartAllowed !== false,
    inicio: iso(job.startDate),
    fin: iso(job.endDate),
    creadaEl: iso(job.createdAt),
    dueno,
    figuraPagada: job.publicationPaid === true,
    pagadaEl: iso(job.publicationPaidAt),
    pagoId: job.publicationPaymentId ? String(job.publicationPaymentId) : null,
    pagadaConSaldo,
    creditoVinculado: Number(job.publicationCredit) || 0,
    revisadaPor: persona(job.reviewedBy),
    revisadaEl: iso(job.reviewedAt),
    motivoDeRechazo: job.rejectedReason ?? null,
    pausadaPorAdmin: job.pausedByAdmin === true,
    reprogramadaDesde: reprogramada ? { inicio: iso(reprogramada.startDate), fin: iso(reprogramada.endDate), el: reprogramada.at ?? null } : null,
    canceladaPor: persona(job.cancelledById),
    canceladaComo: job.cancelledByRole ?? null,
    canceladaEl: iso(job.cancelledAt),
    motivoDeCancelacion: job.cancellationReason ?? null,
    cancelacionDefinitiva: job.permanentlyCancelled === true,
  };

  const alertasSinExplicar = alertasDeLaPublicacion({
    estado: publicacion.estado,
    precio: publicacion.precio,
    figuraPagada: publicacion.figuraPagada,
    pagoId: publicacion.pagoId,
    pagadaConSaldo,
    creditoVinculado: publicacion.creditoVinculado,
    pausadaPorAdmin: publicacion.pausadaPorAdmin,
    reprogramada: !!reprogramada,
    duenoNombre: dueno?.nombre ?? null,
    pago: pago ? { monto: pago.monto, moneda: pago.moneda, estado: pago.estado, medio: pago.medio, aprobadoPorElPagador: pago.aprobadoPorElPagador, esManual: pago.esManual } : null,
    devoluciones: devoluciones.map((d) => ({ monto: d.monto, pagoId: d.pagoId })),
    corregidoAMano,
    pendientes,
    contratosVigentes: contratos.filter((c) => !['cancelled', 'rejected'].includes(String(c.status))).length,
    estadosQueNoCoinciden: incoherenciasDelTrabajo(job, contratos, postulaciones).map((c) => INCOHERENCIAS[c].titulo),
    jobId: String(job.id),
  });
  const alertas = conExplicaciones(
    alertasSinExplicar,
    new Map([...explicacionesCrudas].map(([codigo, x]) => [codigo, { por: persona(x.por), el: x.el, motivo: x.motivo }] as const)),
  );

  const contratosSalida = contratos.map((c) => ({
    id: String(c.id),
    estado: String(c.status),
    trabajador: persona(c.doerId),
    precio: Number(c.price) || 0,
    comision: Number(c.commission) || 0,
    total: Number(c.totalPrice) || 0,
    pago: String(c.paymentStatus || ''),
    garantia: String(c.escrowStatus || ''),
    confirmoElDueno: c.clientConfirmed === true,
    confirmoElTrabajador: c.doerConfirmed === true,
    inicio: iso(c.startDate),
    fin: iso(c.endDate),
    creadoEl: iso(c.createdAt),
    canceladoPor: persona(c.cancelledBy),
    motivoDeCancelacion: c.cancellationReason ?? null,
  }));

  // Cuándo y cómo se eligió a cada persona. En datos viejos, la tarjeta del chat dice si fue la selección automática.
  const aceptadas = postulaciones.filter((p) => String(p.status) === 'approved' && !p.approvedBy).map((p) => String(p.id));
  const tarjetasAutomaticas: any[] = aceptadas.length
    ? await seguro('tarjetas del chat', () => ChatMessage.findAll({ where: { type: 'system', 'metadata.proposalId': { [Op.in]: aceptadas } } as any, attributes: ['metadata'], limit: 200 }), [] as any[])
    : [];
  const autoEnElChat = new Set(tarjetasAutomaticas.filter((m) => m.metadata?.autoSelected === true).map((m) => String(m.metadata.proposalId)));
  const elecciones = new Map(
    postulaciones.flatMap((p) => {
      const eleccion = eleccionDeLaPostulacion(p, { contratoCreadoEl: contratos.find((c) => String(c.doerId) === String(p.freelancerId))?.createdAt, autoEnElChat: autoEnElChat.has(String(p.id)) });
      return eleccion ? [[String(p.id), eleccion] as const] : [];
    }),
  );

  const porEstado: Record<string, number> = {};
  for (const p of postulaciones) porEstado[String(p.status)] = (porEstado[String(p.status)] || 0) + 1;

  const auditoria = auditoriaCruda.map((a) => ({
    fecha: iso(a.createdAt) || '',
    accion: String(a.action),
    descripcion: String(a.description || ''),
    gravedad: String(a.severity || 'low'),
    quien: a.performedBy ? persona(a.performedBy)?.nombre ?? null : a.actor ?? null,
    sobre: a.targetModel === 'Payment' ? 'Pago' : a.targetModel === 'Contract' ? 'Contrato' : 'Publicación',
  }));

  // La cronología: todo en orden de fecha, con quién lo hizo.
  const linea: EventoDeLaLinea[] = [];
  const evento = (fecha: string | null, e: Omit<EventoDeLaLinea, 'fecha'>) => {
    if (fecha) linea.push({ fecha, ...e });
  };
  evento(publicacion.creadaEl, { tipo: 'publicacion', titulo: 'Publicación creada', quien: dueno?.nombre ?? null, monto: precioOriginal });
  // Cada cambio de precio, haya terminado como haya terminado, y el que esté esperando respuesta.
  const COMO_TERMINO: Record<string, string> = { rechazado: 'no se aceptó', cancelado: 'lo retiró quien publicó', vencido: 'quedó sin efecto' };
  for (const h of historialDePrecios) {
    const montos = `${pesos(Number(h.oldPrice))} → ${pesos(Number(h.newPrice))}`;
    const plata = h.refundedToBalance ? ` · ${pesos(Number(h.refundedToBalance))} a favor del dueño` : h.paidViaGateway ? ` · pagó ${pesos(Number(h.paidViaGateway))}` : h.paidFromBalance ? ` · ${pesos(Number(h.paidFromBalance))} descontados de su saldo` : '';
    evento(iso(h.pedidoEl), { tipo: 'publicacion', titulo: `Cambio de precio pedido: ${montos}`, detalle: h.reason, quien: dueno?.nombre ?? null });
    evento(iso(h.changedAt), {
      tipo: 'publicacion',
      titulo: h.resultado ? `Cambio de precio sin aplicar (${COMO_TERMINO[h.resultado] || h.resultado}): ${montos}` : `Precio cambiado: ${montos}`,
      detalle: `${h.reason || ''}${plata}`,
    });
  }
  for (const c of cambiosDePrecioSinAnotar(historialDePrecios, movimientosCrudos)) {
    evento(c.fecha, { tipo: 'publicacion', titulo: `Precio cambiado: ${pesos(c.anterior)} → ${pesos(c.nuevo)}`, detalle: 'Quedó anotado solo en el movimiento de plata.' });
  }
  const enCurso: any = job.budgetChangeRequest;
  if (enCurso) {
    evento(iso(enCurso.pedidoEl), {
      tipo: 'publicacion',
      titulo: `Cambio de precio pedido y todavía sin aplicar: ${pesos(Number(enCurso.precioAnterior))} → ${pesos(Number(enCurso.precioNuevo))}`,
      detalle: `${enCurso.motivo} · ${enCurso.estado === 'esperando_pago' ? 'aceptado: falta pagar la diferencia' : 'falta que acepten'}`,
      quien: dueno?.nombre ?? null,
    });
  }
  const ESTADO_DE_LA_POSTULACION: Record<string, string> = { pending: 'pendiente', approved: 'aceptada', rejected: 'rechazada', withdrawn: 'la retiró', cancelled: 'quitada' };
  // Lo que valía el contrato de cada persona CUANDO se la eligió: antes del primer cambio, si hubo alguno. El contrato y la asignación guardan el monto de hoy.
  const montoAlPrincipio = (c: any): number | null => Number(c?.priceModificationHistory?.[0]?.previousPrice) || null;
  const montoAlElegir = new Map(contratos.map((c: any) => [String(c.doerId), montoAlPrincipio(c)] as const));
  const montoAlCrearElContrato = new Map(contratos.map((c: any) => [String(c.id), montoAlPrincipio(c)] as const));
  for (const p of postulaciones) {
    const nombre = persona(p.freelancerId)?.nombre ?? null;
    evento(iso(p.createdAt), { tipo: 'postulacion', titulo: 'Postulación recibida', detalle: `hoy: ${ESTADO_DE_LA_POSTULACION[String(p.status)] || p.status}`, quien: nombre });
    const eleccion = elecciones.get(String(p.id));
    if (eleccion) evento(eleccion.fecha, { tipo: 'postulacion', titulo: eleccion.titulo, detalle: eleccion.detalle, quien: nombre });
  }
  for (const a of Array.isArray(job.workerAllocations) ? job.workerAllocations : []) {
    evento(iso(a.allocatedAt), { tipo: 'postulacion', titulo: 'Persona elegida: se le asignó el presupuesto', quien: persona(a.workerId)?.nombre ?? null, monto: montoAlElegir.get(String(a.workerId)) ?? (Number(a.allocatedAmount) || null) });
  }
  evento(publicacion.pagadaEl, { tipo: 'publicacion', titulo: 'Quedó marcada como pagada', detalle: publicacion.pagoId ? `pago ${publicacion.pagoId.slice(0, 8)}…` : 'sin pago registrado' });
  evento(publicacion.revisadaEl, { tipo: 'publicacion', titulo: 'Revisada por un administrador', quien: publicacion.revisadaPor?.nombre ?? null });
  evento(publicacion.reprogramadaDesde?.el ?? null, { tipo: 'publicacion', titulo: 'Reprogramada', detalle: 'cambiaron las fechas' });
  evento(publicacion.canceladaEl, {
    tipo: 'publicacion',
    titulo: 'Cancelada',
    quien: publicacion.canceladaPor?.nombre ?? (publicacion.canceladaComo ? `(${publicacion.canceladaComo})` : null),
    detalle: publicacion.motivoDeCancelacion ?? undefined,
  });
  if (pago) {
    evento(pago.creadoEl, { tipo: 'pago', titulo: `Pago registrado (${pago.estado})`, monto: pago.monto, detalle: pago.medio });
    evento(pago.aprobadoEl, { tipo: 'pago', titulo: 'Pago aprobado', quien: pago.aprobadoPor?.nombre ?? null });
  }
  for (const m of movimientos) {
    evento(m.fecha, {
      tipo: 'saldo',
      titulo: `${m.tipo === 'refund' ? 'Devolución' : m.origen === 'ajuste_manual' ? 'Ajuste manual (corrección)' : m.tipo === 'adjustment' ? 'Descuento de saldo' : m.tipo === 'payment' ? 'Pago al trabajador' : m.tipo === 'withdrawal' ? 'Retiro' : 'Movimiento de saldo'}${m.sinPago ? ' (sin pago detrás)' : ''}`,
      detalle: m.descripcion,
      quien: m.hechoPor?.persona?.nombre ?? m.hechoPor?.tipo ?? null,
      monto: m.monto,
    });
  }
  for (const c of contratosSalida) evento(c.creadoEl, { tipo: 'contrato', titulo: `Contrato creado (${c.estado})`, quien: c.trabajador?.nombre ?? null, monto: montoAlCrearElContrato.get(c.id) ?? c.precio });
  for (const c of cambiosDeTareas) evento(c.el, { tipo: 'tareas', titulo: fraseDelCambio(c), detalle: [...lineasDelCambio(c), avanceDelPedido(c)].join(' · '), quien: c.quien.nombre });
  for (const c of cambiosDelTrabajo) evento(c.el, { tipo: 'tareas', titulo: fraseDelCambioDelTrabajo(c), detalle: [...lineasDelCambioDelTrabajo(c), avanceDelPedido(c)].join(' · '), quien: c.quien.nombre });
  // De los cambios de presupuesto la línea ya cuenta el pedido y cómo terminó (con el historial del precio): del registro se suma solo lo que dice QUIÉN respondió.
  // En la pestaña de auditoría están todos los pasos.
  const PASOS_DEL_PRESUPUESTO: Record<string, string | null> = {
    'budget.change_requested': null, 'budget.change_applied': null, 'budget.change_cancelled': null, 'budget.change_expired': null,
    'budget.change_accepted': 'Aceptaron el cambio de presupuesto', 'budget.change_rejected': 'Rechazaron el cambio de presupuesto', 'budget.change_awaiting_payment': 'Cambio aceptado: falta pagar la diferencia',
    // El pago de la publicación (T18e): el comprobante que sube un administrador se nombra; la aprobación ya la cuenta la línea «Pago aprobado».
    'payment.proof_upload': 'Comprobante subido por un administrador', 'payment.approve': null,
    // Caso 7 del QA: la publicación no tenía pago y un administrador registró la transferencia.
    'payment.transfer_registered': 'Transferencia registrada por un administrador',
  };
  for (const a of auditoria) {
    const rotulo = PASOS_DEL_PRESUPUESTO[a.accion];
    if (rotulo === null) continue;
    evento(a.fecha, { tipo: 'auditoria', titulo: rotulo ?? a.accion, detalle: a.descripcion, quien: a.quien });
  }
  linea.sort((x, y) => x.fecha.localeCompare(y.fecha));

  return {
    publicacion,
    pago,
    pagosDeContratos: pagosDeContratos.map((p) => ({
      id: String(p.id),
      contratoId: p.contractId ? String(p.contractId) : null,
      monto: Number(p.amount) || 0,
      moneda: String(p.currency || 'ARS'),
      estado: String(p.status),
      tipo: String(p.paymentType),
      creadoEl: iso(p.createdAt),
    })),
    movimientos,
    contratos: contratosSalida,
    postulaciones: {
      total: postulaciones.length,
      porEstado,
      lista: postulaciones.map((p) => {
        const eleccion = elecciones.get(String(p.id));
        return { id: String(p.id), persona: persona(p.freelancerId), estado: String(p.status), creadaEl: iso(p.createdAt), elegidaEl: eleccion?.fecha ?? null, elegidaPor: eleccion?.como ?? null, horaAproximada: eleccion ? !eleccion.horaExacta : false };
      }),
    },
    auditoria,
    cambiosDeTareas,
    cambiosDelTrabajo,
    linea,
    alertas,
    avisos,
  };
}
