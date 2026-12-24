import { nombreDelTipoDePago } from './tiposDePago';
import type { CambioDeMonto } from './cambioDeMonto';
import type { PlazosDeLaGarantia } from './plazosDeLaGarantia';
import { rotuloDelEstadoDeUnPago, type TonoDeEstado } from '../admin/resumenDePublicacion';
import {
  registroDeMercadoPago,
  rotuloDelMetodo,
  type DetalleDelPagoDeLaPublicacion,
  type EntradaDelDetalle,
  type RegistroDeMercadoPago,
} from './detalleDelPagoDeLaPublicacion';

/**
 * «Ver el detalle del pago» desde «Mis pagos» (pedido del dueño, 2026-12-23): cualquier pago, no solo el de una publicación. Las piezas son las
 * mismas que ya usan los «Detalles del pago» de un trabajo (estado con su tono, registro de Mercado Pago, comprobante, qué incluye el total), así
 * el mismo pago se ve igual en todas las pantallas.
 */

export interface EntradaDelDetalleDelPago {
  /** Quién lo mira: decide si «pagaste» o «recibiste». */
  usuarioId: string;
  pago: NonNullable<EntradaDelDetalle['pago']> & {
    id: string;
    paymentType?: string | null;
    payerId?: string | null;
    recipientId?: string | null;
    description?: string | null;
  };
  pagador?: string | null;
  receptor?: string | null;
  /** A qué corresponde: el trabajo o el contrato (si hay). */
  trabajo?: { id: string; title?: string | null } | null;
  contrato?: { id: string } | null;
  /** Si es el pago de una publicación, sus «Detalles del pago» (historia incluida), los mismos de la ficha del trabajo. */
  publicacion?: DetalleDelPagoDeLaPublicacion | null;
  /** Si el pago es por una modificación del monto (`cambioDeMontoDelPago`). */
  cambioDeMonto?: CambioDeMonto | null;
  /** Fechas de lo que sigue con la plata del contrato (`plazosDeLaGarantia`). */
  plazos?: PlazosDeLaGarantia | null;
  /** Si quien lo mira puede subir (o volver a subir) el comprobante (transferencia o Binance esperando). */
  puedeSubirComprobante?: boolean;
}

export interface DetalleDelPago {
  pagoId: string;
  /** «Publicación de un trabajo», «Cotización»… */
  tipo: string;
  titulo: string;
  estado: { rotulo: string; tono: TonoDeEstado };
  monto: number;
  moneda: string;
  fecha: string | null;
  aprobadoEl: string | null;
  metodo: string | null;
  rol: 'pagaste' | 'recibiste';
  /** Del otro lado: a quién se le pagó o quién pagó. Los pagos a la plataforma dicen «DOAPP». */
  contraparte: string | null;
  /** La comisión de DOAPP que incluye el pago, si tiene. */
  comision: number | null;
  /** A dónde ir para ver lo que se pagó. */
  relacion: { rotulo: string; ruta: string } | null;
  registroMp: RegistroDeMercadoPago | null;
  /** Para subir (o volver a subir) el comprobante. */
  comprobante: { ruta: string } | null;
  publicacion: DetalleDelPagoDeLaPublicacion | null;
  cambioDeMonto: CambioDeMonto | null;
  plazos: PlazosDeLaGarantia | null;
}

const PAGOS_A_LA_PLATAFORMA = ['job_publication', 'membership', 'profile_promotion', 'advertisement'];
const numero = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
const fecha = (v: Date | string | null | undefined): string | null => (v ? new Date(v).toISOString() : null);

export function armarDetalleDelPago(e: EntradaDelDetalleDelPago): DetalleDelPago {
  const p = e.pago;
  const tipo = String(p.paymentType ?? '');
  const rol: DetalleDelPago['rol'] = p.recipientId && String(p.recipientId) === String(e.usuarioId) ? 'recibiste' : 'pagaste';
  const aLaPlataforma = PAGOS_A_LA_PLATAFORMA.includes(tipo) || (!p.recipientId && rol === 'pagaste');

  let relacion: DetalleDelPago['relacion'] = null;
  if (e.contrato?.id) relacion = { rotulo: 'Ver el contrato', ruta: `/contracts/${e.contrato.id}` };
  else if (e.trabajo?.id) relacion = { rotulo: 'Ver el trabajo', ruta: `/jobs/${e.trabajo.id}` };
  else if (tipo === 'membership') relacion = { rotulo: 'Ver mi membresía', ruta: '/membership' };

  const estado = e.publicacion?.estadoDelPago && e.publicacion.estadoDelPago === 'Pagado'
    ? { rotulo: 'Pagado', tono: 'fin' as TonoDeEstado }
    : (({ rotulo, tono }) => ({ rotulo, tono }))(rotuloDelEstadoDeUnPago(p.status));

  const comision = numero(p.platformFee);
  return {
    pagoId: String(p.id),
    tipo: nombreDelTipoDePago(tipo),
    titulo: e.trabajo?.title || p.description || nombreDelTipoDePago(tipo),
    estado,
    monto: numero(p.amount),
    moneda: String(p.currency || 'ARS'),
    fecha: fecha(p.createdAt),
    aprobadoEl: fecha(p.approvedAt ?? p.mercadopagoVerifiedAt),
    metodo: rotuloDelMetodo(p.paymentMethod),
    rol,
    contraparte: rol === 'recibiste' ? e.pagador ?? null : aLaPlataforma ? 'DOAPP' : e.receptor ?? null,
    comision: comision > 0 ? comision : null,
    relacion,
    registroMp: registroDeMercadoPago(p),
    comprobante: e.puedeSubirComprobante && rol === 'pagaste' ? { ruta: `/payments/${p.id}/comprobante` } : null,
    publicacion: e.publicacion ?? null,
    cambioDeMonto: e.cambioDeMonto ?? null,
    plazos: e.plazos ?? null,
  };
}
