/**
 * Si un pago es por una MODIFICACIÓN DEL MONTO (pedido del dueño, 2026-12-23: «en el panel debe detallarme si el pago es relacionado a una
 * modificación del monto»): de cuánto a cuánto pasó el precio, la diferencia y el motivo. Lo usan el panel de pagos y el detalle del pago.
 *
 * De dónde sale, en orden: lo que se anotó en el pago al crearlo (`metadata.cambioDeMonto`); si es un pago viejo sin esa nota, el pedido que
 * el trabajo tiene pendiente (precio actual → precio pedido) o el último cambio de su historial. Si no hay forma de saberlo, se dice que es un
 * cambio de monto, sin inventar números.
 */
export interface CambioDeMonto {
  /** El aumento del presupuesto de un trabajo, o la ampliación de un contrato (más días y más plata). */
  origen: 'trabajo' | 'contrato';
  rotulo: string;
  precioAnterior: number | null;
  precioNuevo: number | null;
  diferencia: number | null;
  motivo: string | null;
  /** Se aprobó el pago pero el aumento no se pudo aplicar: la plata entró y el precio no cambió (hay que devolverla). */
  sinAplicar: string | null;
}

export interface NotaDelCambioDeMonto {
  origen: 'trabajo' | 'contrato';
  precioAnterior: number;
  precioNuevo: number;
  motivo?: string | null;
}

const ROTULO: Record<CambioDeMonto['origen'], string> = {
  trabajo: 'Aumento del presupuesto del trabajo',
  contrato: 'Ampliación del contrato',
};

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

/** La nota que se guarda en `metadata.cambioDeMonto` al crear el pago. */
export function notaDelCambioDeMonto(n: NotaDelCambioDeMonto): NotaDelCambioDeMonto {
  return { origen: n.origen, precioAnterior: num(n.precioAnterior) ?? 0, precioNuevo: num(n.precioNuevo) ?? 0, motivo: n.motivo?.trim() || null };
}

export function cambioDeMontoDelPago(
  pago: { paymentType?: string | null; contractId?: string | null; metadata?: any },
  trabajo?: {
    price?: unknown;
    pendingNewPrice?: unknown;
    priceChangeReason?: string | null;
    priceHistory?: Array<{ oldPrice?: unknown; newPrice?: unknown; reason?: string | null }> | null;
  } | null,
): CambioDeMonto | null {
  if (String(pago.paymentType ?? '') !== 'budget_increase') return null;
  const origen: CambioDeMonto['origen'] = pago.contractId ? 'contrato' : 'trabajo';
  const armar = (anterior: unknown, nuevo: unknown, motivo: unknown, de = origen): CambioDeMonto => {
    const a = num(anterior);
    const b = num(nuevo);
    return {
      origen: de,
      rotulo: ROTULO[de],
      precioAnterior: a,
      precioNuevo: b,
      diferencia: a !== null && b !== null ? Math.round((b - a) * 100) / 100 : null,
      motivo: typeof motivo === 'string' && motivo.trim() ? motivo.trim() : null,
      sinAplicar: pago.metadata?.aumentoSinAplicar ? String(pago.metadata?.motivoSinAplicar || 'El aumento no se pudo aplicar.') : null,
    };
  };

  const nota = pago.metadata?.cambioDeMonto;
  if (nota && typeof nota === 'object') return armar(nota.precioAnterior, nota.precioNuevo, nota.motivo, nota.origen === 'contrato' ? 'contrato' : 'trabajo');

  if (origen === 'trabajo' && trabajo) {
    if (num(trabajo.pendingNewPrice) !== null) return armar(trabajo.price, trabajo.pendingNewPrice, trabajo.priceChangeReason);
    const ultimo = Array.isArray(trabajo.priceHistory) ? trabajo.priceHistory[trabajo.priceHistory.length - 1] : null;
    if (ultimo && num(ultimo.newPrice) !== null && num(ultimo.oldPrice) !== null && Number(ultimo.newPrice) > Number(ultimo.oldPrice)) {
      return armar(ultimo.oldPrice, ultimo.newPrice, ultimo.reason);
    }
  }
  return armar(null, null, null);
}
