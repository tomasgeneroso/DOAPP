import { rotuloDelEstadoDeUnPago } from '../admin/resumenDePublicacion';
import { SALDO_SIN_ASIENTO, pagadoConSaldo, textoDelSaldoDelPago, type SaldoDelPago } from './saldoDelPago';

/**
 * «Detalles del pago» de una publicación (pedido del dueño, 2026-11-15): lo ve el administrador y también la persona que publicó el trabajo, plegable, con
 * cuándo se aprobó el PAGO y cuándo se aprobó el TRABAJO, y si fue automático o lo hizo una persona del equipo.
 *
 * Qué cuenta como cada cosa (sale de lo que ya guarda el sistema, no se inventa):
 * - Pago aprobado por un administrador: `payments.approved_by` + `approved_at` (una transferencia que el equipo verifica).
 * - Pago aprobado solo: Mercado Pago lo confirmó (`payments.mercadopago_verified_at`) sin que nadie del equipo lo tocara.
 * - Trabajo aprobado por un administrador: `jobs.reviewed_by` + `reviewed_at` (el módulo «Aprobación de publicaciones pagadas» está encendido).
 * - Trabajo aprobado solo: quedó publicado al confirmarse el pago, sin pasar por el equipo (módulo apagado): `jobs.publication_paid_at`.
 */

export type ModoDeAprobacion = 'automatico' | 'administrador' | 'pendiente' | 'no_llego' | 'sin_dato';

export interface AprobacionDelDetalle {
  modo: ModoDeAprobacion;
  /** Cuándo (ISO), si se sabe. */
  cuando: string | null;
  /** Quién lo aprobó: solo para el equipo (la persona que publicó ve «un administrador»). */
  quien: string | null;
  /** La frase lista para mostrar. */
  texto: string;
}

export interface EntradaDelDetalle {
  trabajo: {
    status: string;
    price?: number | string | null;
    publicationPaid?: boolean | null;
    publicationPaidAt?: Date | string | null;
    reviewedAt?: Date | string | null;
    reviewedByName?: string | null;
    rejectedReason?: string | null;
    cancelledAt?: Date | string | null;
    cancellationReason?: string | null;
  };
  pago: null | {
    id?: string;
    status: string;
    amount?: number | string | null;
    platformFee?: number | string | null;
    platformFeePercentage?: number | string | null;
    /** Lo cobrado por procesamiento, SIN IVA (Payment.processingCharge). Null en pagos anteriores a ese cargo. */
    processingCharge?: number | string | null;
    /** El precio del trabajo por el que se cobró este pago (metadata.precioDelTrabajo). Un cambio de presupuesto posterior mueve el precio del trabajo, no lo cobrado. */
    precioCobrado?: number | string | null;
    paymentMethod?: string | null;
    mercadopagoPaymentId?: string | null;
    mercadopagoVerifiedAt?: Date | string | null;
    approvedAt?: Date | string | null;
    /** Quién lo aprobó (id). Sin persona, un `approvedAt` de un pago de Mercado Pago es la fecha en que Mercado Pago lo aprobó. */
    approvedBy?: string | null;
    approvedByName?: string | null;
    currency?: string | null;
    /** Medio dentro de Mercado Pago (`credit_card`, `debit_card`, `account_money`…) y tarjeta, si la hubo. */
    paymentTypeId?: string | null;
    paymentMethodId?: string | null;
    cardBrand?: string | null;
    cardLastFourDigits?: string | null;
    createdAt?: Date | string | null;
    /** Si se pagó con saldo: el saldo de antes y de después (`services/saldoDelPago.ts`). Sin asiento, null. */
    saldo?: SaldoDelPago | null;
  };
  pagador?: string | null;
  /** Los comprobantes que tiene el pago (no las notas): los sube el cliente o el equipo. */
  comprobantes?: { cuando: Date | string | null; porElEquipo: boolean }[];
  /** El equipo ve el nombre de quien aprobó; la persona que publicó, solo «un administrador». */
  verNombres: boolean;
}

/** Un hecho de la historia del pago y del trabajo. */
export interface EventoDeHistoria {
  clave: 'saldo_descontado' | 'pago_iniciado' | 'comprobante' | 'pago_aprobado' | 'trabajo_aprobado' | 'trabajo_no_aprobado' | 'trabajo_cancelado' | 'pendiente_pago' | 'pendiente_trabajo';
  titulo: string;
  texto: string;
  /** Cuándo pasó (ISO). Los hechos que todavía no pasaron no tienen fecha. */
  cuando: string | null;
  /** Cómo fue, cuando corresponde (automático o por un administrador). */
  modo?: ModoDeAprobacion;
  /** Lo que todavía falta: va arriba de todo, antes de lo más reciente. */
  pendiente?: boolean;
}

export interface DetalleDelPagoDeLaPublicacion {
  /** Las partes del cobro según el pago guardado (QA-006-09). Vacío sin pago. */
  partes: ParteDelCobro[];
  estadoDelPago: string;
  monto: number;
  /** El IMPORTE que cobra DOAPP (en pesos). */
  comision: number;
  /** La TASA con que se calculó (en %): comisión ÷ precio. */
  tasaDeComision: number;
  metodo: string | null;
  /** Se pagó con el saldo de DOAPP (no con una pasarela ni por transferencia): no tiene comprobante ni lo verifica nadie. */
  pagadoConSaldo: boolean;
  /** Si se pagó con saldo: cuánto había antes de pagar y cuánto quedó. Null si no se pagó con saldo o no se encontró el asiento. */
  saldo: SaldoDelPago | null;
  pagador: string | null;
  pagoCreado: string | null;
  pagoAprobado: AprobacionDelDetalle;
  trabajoAprobado: AprobacionDelDetalle;
  cancelado: { cuando: string | null; motivo: string | null } | null;
  /** La historia completa, de lo más reciente a lo más viejo (lo que todavía falta, arriba de todo). */
  historia: EventoDeHistoria[];
  /** Spec 008 (D9): el registro de la operación de Mercado Pago, que hace de comprobante. Null si no se cobró por Mercado Pago. */
  registroMp: RegistroDeMercadoPago | null;
  /** El pago de la publicación (para agregarle un comprobante). */
  pagoId: string | null;
  /** Con tarjeta (Mercado Pago ya cobrado) el cliente puede agregar un comprobante opcional: no cambia nada del pago (spec 008, T12). */
  admiteComprobanteOpcional: boolean;
}

/** Lo que la app comprobó contra Mercado Pago antes de dar el pago por bueno (`server/services/pagoMercadoPago.ts`, `evaluarPagoMercadoPago`). */
export const CONTROLES_DE_MERCADO_PAGO = ['Monto exacto', 'Moneda ARS', 'En un pago (sin cuotas)', 'Sin cupón de descuento'] as const;

export interface RegistroDeMercadoPago {
  /** El número de operación de Mercado Pago. */
  operacion: string;
  monto: number;
  moneda: string;
  /** Cuándo lo aprobó Mercado Pago (o, sin ese dato, cuándo lo confirmó la app). */
  fecha: string | null;
  /** El medio dentro de Mercado Pago, en palabras. */
  medio: string | null;
  /** «VISA terminada en 4242», si se pagó con tarjeta. */
  tarjeta: string | null;
  controles: string[];
}

const MEDIO_DE_MP: Record<string, string> = {
  credit_card: 'Tarjeta de crédito',
  debit_card: 'Tarjeta de débito',
  prepaid_card: 'Tarjeta prepaga',
  account_money: 'Dinero en cuenta de Mercado Pago',
  ticket: 'Efectivo (cupón)',
  bank_transfer: 'Transferencia desde Mercado Pago',
};

/** Estados de un pago en los que Mercado Pago ya cobró y la app lo dio por bueno. */
const COBRADO = ['completed', 'held_escrow', 'awaiting_confirmation', 'released', 'confirmed_for_payout', 'verified', 'approved'];
/** Medios que NO son Mercado Pago aunque el pago tenga algún dato de Mercado Pago. */
const NO_ES_MP = ['bank_transfer', 'transferencia_bancaria', 'binance', 'balance', 'saldo'];

/** El registro de la operación de Mercado Pago, si el pago se cobró por ahí y la app lo verificó. */
export function registroDeMercadoPago(p: EntradaDelDetalle['pago']): RegistroDeMercadoPago | null {
  if (!p || !p.mercadopagoPaymentId) return null;
  if (NO_ES_MP.includes(String(p.paymentMethod ?? '').toLowerCase())) return null;
  const verificado = COBRADO.includes(String(p.status)) || (String(p.status) === 'pending_verification' && !!p.mercadopagoVerifiedAt);
  if (!verificado) return null;
  const marca = p.cardBrand ? String(p.cardBrand).toUpperCase() : null;
  return {
    operacion: String(p.mercadopagoPaymentId),
    monto: num(p.amount),
    moneda: String(p.currency || 'ARS'),
    fecha: iso(p.approvedAt ?? p.mercadopagoVerifiedAt),
    medio: p.paymentTypeId ? MEDIO_DE_MP[String(p.paymentTypeId)] ?? String(p.paymentTypeId) : null,
    tarjeta: marca && p.cardLastFourDigits ? `${marca} terminada en ${p.cardLastFourDigits}` : marca,
    controles: [...CONTROLES_DE_MERCADO_PAGO],
  };
}

const iso = (d: Date | string | null | undefined): string | null => {
  if (!d) return null;
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
};
const num = (n: unknown): number => {
  const v = Number(n);
  return Number.isFinite(v) ? v : 0;
};

export const ROTULO_DEL_METODO: Record<string, string> = {
  mercadopago: 'Mercado Pago',
  bank_transfer: 'Transferencia bancaria',
  balance: 'Saldo de DOAPP',
  binance: 'Binance',
};

/** El nombre legible de un método de pago (también sirve para el «Transferencia Bancaria»/«MercadoPago» que arma la lista de Pagos). */
export function rotuloDelMetodo(metodo: string | null | undefined): string | null {
  if (!metodo) return null;
  const clave = String(metodo).toLowerCase().replace(/\s+/g, '_');
  if (ROTULO_DEL_METODO[clave]) return ROTULO_DEL_METODO[clave];
  if (clave === 'transferencia_bancaria') return 'Transferencia bancaria';
  return String(metodo);
}

/** Estados del trabajo en los que ya estuvo publicado (se aprobó, a mano o solo). */
const YA_PUBLICADO = ['open', 'in_progress', 'completed', 'paused', 'disputed'];

function aprobacionDelPago(e: EntradaDelDetalle): AprobacionDelDetalle {
  const p = e.pago;
  if (!p) return { modo: 'pendiente', cuando: null, quien: null, texto: 'Todavía no hay un pago.' };
  // La vuelta del pago guarda en `approvedAt` la fecha en que Mercado Pago aprobó, sin persona: eso no es «lo aprobó un administrador» (T12).
  const aproboUnaPersona = !!p.approvedAt && (!!p.approvedBy || !!p.approvedByName || !p.mercadopagoPaymentId);
  if (aproboUnaPersona) {
    const quien = e.verNombres ? p.approvedByName ?? null : null;
    return { modo: 'administrador', cuando: iso(p.approvedAt), quien, texto: `Lo aprobó un administrador${quien ? ` (${quien})` : ''}.` };
  }
  if (p.mercadopagoVerifiedAt || (p.mercadopagoPaymentId && p.approvedAt)) {
    return { modo: 'automatico', cuando: iso(p.approvedAt ?? p.mercadopagoVerifiedAt), quien: null, texto: 'Automático: Mercado Pago confirmó el pago.' };
  }
  const sinDinero = ['pending', 'processing', 'failed', 'cancelled', 'pending_verification', 'rejected'].includes(String(p.status));
  // Con saldo no hay pasarela ni comprobante: la plata ya estaba adentro de DOAPP y el descuento del saldo ES la confirmación.
  if (pagadoConSaldo(p.paymentMethod) && !sinDinero) {
    return { modo: 'automatico', cuando: iso(p.createdAt), quien: null, texto: 'Automático: se pagó con el saldo de DOAPP (no hay comprobante ni pasarela).' };
  }
  if (sinDinero) {
    return {
      modo: 'pendiente',
      cuando: null,
      quien: null,
      texto: p.status === 'pending_verification' ? 'Falta que un administrador verifique el comprobante.' : p.status === 'rejected' ? 'Un administrador rechazó el pago.' : 'Todavía no se acreditó.',
    };
  }
  return { modo: 'sin_dato', cuando: iso(e.trabajo.publicationPaidAt), quien: null, texto: 'El pago está acreditado, pero no quedó registrado cuándo ni cómo se aprobó.' };
}

function aprobacionDelTrabajo(e: EntradaDelDetalle): AprobacionDelDetalle {
  const t = e.trabajo;
  if (t.reviewedAt && t.rejectedReason) {
    return { modo: 'no_llego', cuando: iso(t.reviewedAt), quien: null, texto: 'Un administrador no aprobó la publicación.' };
  }
  if (t.reviewedAt) {
    const quien = e.verNombres ? t.reviewedByName ?? null : null;
    return { modo: 'administrador', cuando: iso(t.reviewedAt), quien, texto: `La aprobó un administrador${quien ? ` (${quien})` : ''}.` };
  }
  if (t.status === 'pending_approval') {
    return { modo: 'pendiente', cuando: null, quien: null, texto: 'Está en revisión: la tiene que aprobar un administrador.' };
  }
  if (t.publicationPaid && YA_PUBLICADO.includes(t.status)) {
    const cuando = iso(t.publicationPaidAt);
    if (cuando) return { modo: 'automatico', cuando, quien: null, texto: 'Automática: quedó publicada apenas se confirmó el pago.' };
    // QA-006-09: sin la fecha guardada, la publicación automática fue al confirmarse el pago; si tampoco está esa, se dice que no quedó registrada.
    const delPago = e.pago ? iso(e.pago.approvedAt ?? e.pago.mercadopagoVerifiedAt) : null;
    return delPago
      ? { modo: 'automatico', cuando: delPago, quien: null, texto: 'Automática: quedó publicada apenas se confirmó el pago (la fecha es la de la aprobación del pago).' }
      : { modo: 'automatico', cuando: null, quien: null, texto: 'Automática: quedó publicada apenas se confirmó el pago. No quedó registrada la fecha.' };
  }
  if (t.status === 'cancelled') {
    return { modo: 'no_llego', cuando: null, quien: null, texto: 'No llegó a aprobarse: se canceló antes.' };
  }
  return { modo: 'pendiente', cuando: null, quien: null, texto: 'Todavía no se aprobó: primero tiene que confirmarse el pago.' };
}

/** Orden lógico de la cadena (el más nuevo primero), para desempatar hechos con la misma fecha. */
const RANGO_DE_LA_CADENA: Record<EventoDeHistoria['clave'], number> = {
  pendiente_trabajo: 9,
  pendiente_pago: 8,
  trabajo_cancelado: 7,
  trabajo_no_aprobado: 6,
  trabajo_aprobado: 5,
  pago_aprobado: 4,
  comprobante: 3,
  pago_iniciado: 1,
  saldo_descontado: 0,
};

function armarLaHistoria(e: EntradaDelDetalle, d: Omit<DetalleDelPagoDeLaPublicacion, 'historia' | 'registroMp' | 'pagoId' | 'admiteComprobanteOpcional'>): EventoDeHistoria[] {
  const hechos: EventoDeHistoria[] = [];
  if (d.pagoCreado) hechos.push({ clave: 'pago_iniciado', titulo: 'Pago iniciado', texto: `Se generó el pago${d.metodo ? ` (${d.metodo})` : ''}.`, cuando: d.pagoCreado });
  // Pagado con saldo: cuánto había antes y cuánto quedó después (pedido del dueño, 2026-12-05). Sin el asiento, se dice que falta; no se inventa un número.
  if (d.pagadoConSaldo) {
    hechos.push({
      clave: 'saldo_descontado',
      titulo: 'Saldo descontado',
      texto: d.saldo ? textoDelSaldoDelPago(d.saldo) : SALDO_SIN_ASIENTO,
      cuando: d.saldo?.cuando ?? d.pagoCreado,
    });
  }
  for (const c of e.comprobantes ?? []) {
    hechos.push({ clave: 'comprobante', titulo: c.porElEquipo ? 'Comprobante subido por el equipo' : 'Comprobante subido', texto: c.porElEquipo ? 'Lo subió una persona del equipo.' : 'Lo subió quien pagó.', cuando: iso(c.cuando) });
  }
  const pa = d.pagoAprobado;
  if (pa.modo === 'automatico' || pa.modo === 'administrador' || (pa.modo === 'sin_dato' && pa.cuando)) {
    hechos.push({ clave: 'pago_aprobado', titulo: 'Pago aprobado', texto: pa.texto, cuando: pa.cuando, modo: pa.modo });
  } else if (pa.modo === 'pendiente') {
    hechos.push({ clave: 'pendiente_pago', titulo: 'Pago por aprobar', texto: pa.texto, cuando: null, pendiente: true, modo: 'pendiente' });
  }
  const ta = d.trabajoAprobado;
  if (ta.modo === 'automatico' || ta.modo === 'administrador') {
    hechos.push({ clave: 'trabajo_aprobado', titulo: 'Trabajo aprobado', texto: ta.texto, cuando: ta.cuando, modo: ta.modo });
  } else if (ta.modo === 'no_llego' && ta.cuando) {
    hechos.push({ clave: 'trabajo_no_aprobado', titulo: 'Trabajo no aprobado', texto: ta.texto, cuando: ta.cuando, modo: 'no_llego' });
  } else if (ta.modo === 'pendiente' && e.trabajo.status !== 'cancelled') {
    hechos.push({ clave: 'pendiente_trabajo', titulo: 'Trabajo por aprobar', texto: ta.texto, cuando: null, pendiente: true, modo: 'pendiente' });
  }
  if (d.cancelado) {
    hechos.push({ clave: 'trabajo_cancelado', titulo: 'Trabajo cancelado', texto: d.cancelado.motivo || 'El trabajo se canceló.', cuando: d.cancelado.cuando });
  }
  const instante = (h: EventoDeHistoria) => (h.cuando ? new Date(h.cuando).getTime() : Number.NEGATIVE_INFINITY);
  return hechos.sort((a, b) => {
    if (!!a.pendiente !== !!b.pendiente) return a.pendiente ? -1 : 1;
    const dif = instante(b) - instante(a);
    return dif !== 0 ? dif : RANGO_DE_LA_CADENA[b.clave] - RANGO_DE_LA_CADENA[a.clave];
  });
}

/** Una parte del cobro, tal como quedó en el pago guardado. */
export interface ParteDelCobro {
  clave: 'precio' | 'comision' | 'iva_comision' | 'procesamiento' | 'sin_identificar';
  rotulo: string;
  monto: number;
}

const IVA_DEL_COBRO = 0.21;
const r2c = (n: number) => Math.round(n * 100) / 100;

/**
 * Informe QA 006, QA-006-09: B4163 cobró $15.841,48 por un precio de $15.000 con comisión 0 %, y el detalle no decía qué eran los $841,48. Las partes
 * salen del pago guardado (comisión, procesamiento sin IVA) y su IVA; lo que no cierra se muestra como «sin identificar», sin suponer qué es.
 */
export function partesDelCobro(p: { total: number; precio: number; comision: number; procesamientoSinIva: number | null }): ParteDelCobro[] {
  const partes: ParteDelCobro[] = [{ clave: 'precio', rotulo: 'Precio del trabajo', monto: r2c(p.precio) }];
  partes.push({ clave: 'comision', rotulo: 'Comisión de DOAPP', monto: r2c(p.comision) });
  const ivaComision = r2c(p.comision * IVA_DEL_COBRO);
  if (ivaComision > 0) partes.push({ clave: 'iva_comision', rotulo: 'IVA de la comisión (21 %)', monto: ivaComision });
  if (p.procesamientoSinIva && p.procesamientoSinIva > 0) {
    partes.push({ clave: 'procesamiento', rotulo: 'Costo de procesamiento del pago (con IVA)', monto: r2c(p.procesamientoSinIva * (1 + IVA_DEL_COBRO)) });
  }
  const resto = r2c(p.total - partes.reduce((a, x) => a + x.monto, 0));
  if (Math.abs(resto) >= 0.01) {
    partes.push({ clave: 'sin_identificar', rotulo: resto > 0 ? 'Diferencia sin identificar en el pago guardado' : 'Diferencia a favor sin identificar en el pago guardado', monto: resto });
  }
  return partes;
}

export function armarDetalleDelPagoDeLaPublicacion(e: EntradaDelDetalle): DetalleDelPagoDeLaPublicacion {
  const p = e.pago;
  const monto = num(p?.amount ?? e.trabajo.price);
  const comision = num(p?.platformFee);
  const tasa = num(p?.platformFeePercentage);
  const base = {
    estadoDelPago: e.trabajo.publicationPaid ? 'Pagado' : p ? rotuloDelEstadoDeUnPago(p.status).rotulo : 'Esperando pago',
    monto,
    comision,
    tasaDeComision: tasa,
    partes: p
      ? partesDelCobro({ total: monto, precio: num(p.precioCobrado) > 0 ? num(p.precioCobrado) : num(e.trabajo.price), comision, procesamientoSinIva: p.processingCharge == null ? null : num(p.processingCharge) })
      : [],
    metodo: rotuloDelMetodo(p?.paymentMethod),
    pagadoConSaldo: pagadoConSaldo(p?.paymentMethod),
    saldo: pagadoConSaldo(p?.paymentMethod) ? p?.saldo ?? null : null,
    pagador: e.pagador ?? null,
    pagoCreado: iso(p?.createdAt),
    pagoAprobado: aprobacionDelPago(e),
    trabajoAprobado: aprobacionDelTrabajo(e),
    cancelado: e.trabajo.status === 'cancelled' ? { cuando: iso(e.trabajo.cancelledAt), motivo: e.trabajo.cancellationReason ?? null } : null,
  };
  const registroMp = registroDeMercadoPago(p);
  return { ...base, historia: armarLaHistoria(e, base), registroMp, pagoId: p?.id ? String(p.id) : null, admiteComprobanteOpcional: !!registroMp };
}
