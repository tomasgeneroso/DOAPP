import { comisionDelRetiro, medioDelDestino, COMISION_RETIRO_A_BANCO } from '../../shared/pagos/comisionDelRetiro';
import { esLemon, validarDestinoBinance } from '../../shared/pagos/destinoDeRetiro';

/**
 * Spec 009, T28c: el retiro del saldo en la app, con las mismas reglas que la web (`client/pages/WithdrawalRequestPage.tsx`). Se retira todo el
 * saldo disponible (C5), a la cuenta del perfil, a una cuenta nueva o a Binance; la comisión se calcula con la misma función que el servidor, y el
 * servidor confirma los números con un 409 `requiereConfirmacion` antes de pedirlo.
 */
export type ModoDeCuenta = 'perfil' | 'otra' | 'binance';

export interface DatosDelRetiro {
  accountHolder: string;
  bankName: string;
  cbu: string;
  alias: string;
  red: string;
  direccion: string;
  guardarEnPerfil: boolean;
}

export interface RedDeBinance {
  red: string;
  nombre: string;
  comisionUsdt: number;
  comisionArs: number;
  minimoUsdt?: number;
  habilitada: boolean;
  cotizacion: number;
}

const pesos = (n: number) => `$${Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;

/** Lo que falta en el formulario, o null si se puede mandar. */
export function problemaDelFormulario(modo: ModoDeCuenta, d: DatosDelRetiro): string | null {
  if (modo === 'binance') {
    const v = validarDestinoBinance({ red: d.red, direccion: d.direccion });
    return 'message' in v ? v.message : null;
  }
  if (modo === 'otra') {
    if (!d.accountHolder.trim()) return 'Cargá el titular de la cuenta.';
    if (!d.bankName.trim()) return 'Cargá el banco o la billetera.';
    if (d.cbu && !/^\d{22}$/.test(d.cbu)) return esLemon(d.bankName) ? 'El CVU debe tener exactamente 22 dígitos.' : 'El CBU debe tener exactamente 22 dígitos.';
    if (!d.cbu && !d.alias.trim()) return 'Cargá el CBU (22 dígitos) o el alias de la cuenta.';
  }
  return null;
}

/** El cuerpo de `POST /balance/withdraw`. Sin cuenta en el pedido, el servidor usa la del perfil. */
export function cuerpoDelRetiro(monto: number, modo: ModoDeCuenta, d: DatosDelRetiro, aceptaCostoPasarela: boolean): Record<string, unknown> {
  return {
    amount: monto,
    aceptaCostoPasarela,
    ...(modo === 'binance' ? { destinoBinance: { red: d.red, direccion: d.direccion.trim() } } : {}),
    ...(modo === 'otra'
      ? {
          guardarEnPerfil: d.guardarEnPerfil,
          bankingInfo: {
            accountHolder: d.accountHolder.trim(),
            bankName: d.bankName.trim(),
            accountType: 'savings',
            cbu: d.cbu || undefined,
            alias: d.alias.trim() || undefined,
          },
        }
      : {}),
  };
}

/** Monto, comisión y lo que llega, antes de confirmar. El servidor confirma los números finales. */
export function resumenDelRetiro(
  saldo: number,
  modo: ModoDeCuenta,
  bancoElegido: string | undefined,
  red: RedDeBinance | undefined,
): { monto: number; comision: number; neto: number; detalle: string; usdt: number | null; noAlcanza: boolean } | null {
  if (!(saldo > 0)) return null;
  const medio = modo === 'binance' ? 'binance' : medioDelDestino({ bankName: bancoElegido });
  if (medio === 'binance' && !red) return null;
  try {
    const r = comisionDelRetiro(saldo, medio === 'binance' ? { medio, comisionDeRed: red!.comisionArs } : { medio });
    return {
      monto: r.monto,
      comision: r.comision,
      neto: r.neto,
      detalle:
        medio === 'mercado_pago'
          ? 'A una cuenta de Mercado Pago no tiene costo.'
          : medio === 'banco'
          ? `Comisión de transferencia del ${(COMISION_RETIRO_A_BANCO * 100).toLocaleString('es-AR')} % (a una cuenta de Mercado Pago no tiene costo).`
          : `Binance cobra ${red!.comisionUsdt} USDT por la red ${red!.nombre}, a $${red!.cotizacion.toLocaleString('es-AR')} por USDT.`,
      usdt: medio === 'binance' ? Math.floor((r.neto / red!.cotizacion) * 100) / 100 : null,
      noAlcanza: false,
    };
  } catch {
    return { monto: saldo, comision: 0, neto: 0, detalle: 'Lo que tenés disponible no alcanza para cubrir la comisión de esta red.', usdt: null, noAlcanza: true };
  }
}

/** El 409 `requiereConfirmacion` del servidor, como lo muestra la app: título, mensaje con los números y el botón de confirmar. */
export function confirmacionDelRetiro(r: any): { titulo: string; mensaje: string; boton: string } {
  const d = r?.detalle;
  const lineas: string[] = [];
  if (r?.message) lineas.push(String(r.message));
  if (d) {
    lineas.push('');
    lineas.push(`Saldo que retirás: ${pesos(d.saldoTotal)}`);
    const descuento = Number(d.retencion || 0) + Number(d.comisionTransferencia || 0);
    if (descuento > 0) lineas.push(`Se descuenta: ${pesos(descuento)}`);
    if (d.binance) lineas.push(`Comisión de Binance: ${d.binance.comisionUsdt} USDT`);
    lineas.push(`Recibís: ${d.binance ? `${Number(d.binance.netoUsdt || 0).toLocaleString('es-AR')} USDT` : pesos(d.recibirias)}`);
  }
  return {
    titulo: d ? 'Tu retiro tiene un costo' : 'Vas a retirar saldo de una publicación',
    mensaje: lineas.join('\n'),
    boton: d?.binance
      ? `Retirar ${Number(d.binance.netoUsdt || 0).toLocaleString('es-AR')} USDT`
      : d
      ? `Retirar ${pesos(d.recibirias)}`
      : 'Retirar igual',
  };
}

/**
 * Spec 009, T28d: cómo lee un retiro el panel de la app (lo mismo que `client/pages/admin/AdminWithdrawalManager.tsx`): adónde va, lo que sale del
 * saldo, lo que se descuenta y lo que hay que transferir (en USDT si es a Binance). El servidor guarda el destino en `bankingInfo` y los números en
 * `metadata`.
 */
export function retiroEnElPanel(w: any): { destino: string; titular: string; transferir: string; descuentos: string[]; cuentaNueva: boolean } {
  const bi = w?.bankingInfo ?? {};
  const md = w?.metadata ?? {};
  const binance = bi.binance;
  const destino = binance
    ? `USDT · ${md.binance?.nombreDeLaRed || binance.red} · ${binance.direccion}`
    : [bi.bankName, [bi.lemonTag, bi.alias, bi.cbu].filter(Boolean).join(' · ')].filter(Boolean).join(' — ') || 'Sin destino';
  const descuentos: string[] = [];
  if (Number(md.retencion) > 0) descuentos.push(`Retención: ${pesos(Number(md.retencion))}`);
  if (Number(md.comisionTransferencia) > 0) descuentos.push(`Comisión de transferencia: ${pesos(Number(md.comisionTransferencia))}`);
  return {
    destino,
    titular: bi.accountHolder || '',
    transferir: `${pesos(Number(w?.amount))}${md.binance?.netoUsdt !== undefined ? ` = ${md.binance.netoUsdt} USDT` : ''}`,
    descuentos,
    cuentaNueva: !!md.destinoNuevo,
  };
}
