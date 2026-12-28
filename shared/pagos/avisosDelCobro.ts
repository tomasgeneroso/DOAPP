/**
 * Spec 009, T24: lo que dicen los avisos de plata (en la app, push y correo). Cada uno dice la FECHA de lo que sigue: desde cuándo se puede retirar, y
 * que un reclamo la frena. Sin «pronto», sin «se transfiere»: desde 009 el cobro entra al saldo y sale con un retiro que pide la persona.
 *
 * Funciones puras: las usa `server/services/avisosDelCobro.ts`, que manda el aviso una vez por hito.
 */
import { fechaArgentinaCorta } from './plazosDeLaGarantia.js';

export interface TextoDeAviso {
  /** Título del aviso en la app, del push y asunto del correo. */
  titulo: string;
  /** El texto del aviso en la app y del push; el correo lo usa como cuerpo. */
  mensaje: string;
  /** Dónde lleva el aviso. */
  enlace: string;
  textoDelEnlace: string;
}

const pesos = (monto: number): string => `$${(Math.round((Number(monto) || 0) * 100) / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
const dia = (v: string | Date): string => fechaArgentinaCorta(v, false);
const nombre = (titulo: string | null | undefined): string => `«${String(titulo || 'tu trabajo').replace(/\s+/g, ' ').trim()}»`;
const yaLlego = (desde: string | Date | null | undefined, ahora: Date): boolean => !desde || new Date(desde).getTime() <= ahora.getTime();

/** Al trabajador, cuando su cobro entra al saldo al terminar el contrato. */
export function avisoDeCobroAlTerminar(p: { titulo?: string | null; monto: number; disponibleDesde?: string | Date | null; ahora?: Date }): TextoDeAviso {
  const ahora = p.ahora ?? new Date();
  const listo = yaLlego(p.disponibleDesde, ahora);
  return {
    titulo: listo ? `Cobraste ${pesos(p.monto)}: ya lo podés retirar` : `Cobraste ${pesos(p.monto)}: se liquida el ${dia(p.disponibleDesde as string | Date)}`,
    mensaje: listo
      ? `El trabajo ${nombre(p.titulo)} terminó y ${pesos(p.monto)} entraron a tu saldo. Ya los podés usar en la app o retirar.`
      : `El trabajo ${nombre(p.titulo)} terminó y ${pesos(p.monto)} entraron a tu saldo. Se liquidan el ${dia(p.disponibleDesde as string | Date)}: desde ese día los podés usar en la app o retirar. Si el cliente abre un reclamo antes, la fecha se frena hasta que se resuelva.`,
    enlace: '/withdrawals',
    textoDelEnlace: 'Ver mi saldo',
  };
}

/** A quien tiene la plata, el día en que se liquida: ya la puede usar o retirar. */
export function avisoDeCobroLiquidado(p: { titulo?: string | null; monto: number; concepto?: 'cobro' | 'devolucion' }): TextoDeAviso {
  const deQue = p.concepto === 'devolucion' ? `la devolución de ${nombre(p.titulo)}` : `el trabajo ${nombre(p.titulo)}`;
  return {
    titulo: `Ya podés retirar ${pesos(p.monto)}`,
    mensaje: `Se liquidaron ${pesos(p.monto)} por ${deQue}: ya los podés usar en la app o retirar.`,
    enlace: '/withdrawals',
    textoDelEnlace: 'Retirar',
  };
}

/** Spec 009, T24c: a quien trabaja, cuando se abre un reclamo sobre su contrato. Con el cobro ya en el saldo, dice qué fecha se frena. */
export function avisoDeCobroCongelado(p: { titulo?: string | null; monto?: number | null; seIbaALiquidarEl?: string | Date | null; contratoId: string }): TextoDeAviso {
  const conMonto = Number(p.monto) > 0;
  return {
    titulo: conMonto ? `Tu cobro de ${pesos(p.monto as number)} quedó congelado por un reclamo` : 'Lo que cobrás quedó congelado por un reclamo',
    mensaje: conMonto && p.seIbaALiquidarEl
      ? `Se abrió un reclamo por ${nombre(p.titulo)}: tus ${pesos(p.monto as number)} ya no se liquidan el ${dia(p.seIbaALiquidarEl)}. Quedan congelados hasta que se resuelva; si el reclamo se cierra sin devolución, se liquidan en cuanto se resuelve (o en esa fecha, si todavía no llegó).`
      : `Se abrió un reclamo por ${nombre(p.titulo)}: lo que cobrás por este trabajo queda congelado hasta que se resuelva, y no se puede retirar mientras tanto.`,
    enlace: `/contracts/${p.contratoId}`,
    textoDelEnlace: 'Ver contrato',
  };
}

/** Spec 009, T24c: a quien pagó, cuando el equipo le devuelve plata desde el panel. Dice desde cuándo la puede usar o retirar. */
export function avisoDeDevolucionAlSaldo(p: { monto: number; disponibleDesde?: string | Date | null; motivo?: string | null; ahora?: Date }): TextoDeAviso {
  const ahora = p.ahora ?? new Date();
  const motivo = String(p.motivo || '').replace(/\s+/g, ' ').trim();
  const fin = motivo ? ` Motivo: ${motivo}` : '';
  return {
    titulo: `Te devolvimos ${pesos(p.monto)} a tu saldo`,
    mensaje: yaLlego(p.disponibleDesde, ahora)
      ? `Se acreditaron ${pesos(p.monto)} a tu saldo: ya los podés usar en la app o retirar.${fin}`
      : `Se acreditaron ${pesos(p.monto)} a tu saldo, pendientes de liquidar: los podés usar en la app o retirar desde el ${dia(p.disponibleDesde as string | Date)}.${fin}`,
    enlace: '/withdrawals',
    textoDelEnlace: 'Ver mi saldo',
  };
}
