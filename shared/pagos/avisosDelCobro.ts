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
