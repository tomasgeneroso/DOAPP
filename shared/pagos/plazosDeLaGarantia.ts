/**
 * Las fechas de lo que sigue con la plata de un contrato, para decírselas a todos con las mismas palabras: en la línea de tiempo del panel, en
 * el detalle del pago y en los avisos (pedido del dueño, 2026-12-24: «siempre informar sobre fechas y plazos siguientes»).
 *
 * El orden es fijo y cada paso depende del CONTRATO, no solo del pago: se verifica el pago → la plata queda en garantía → el trabajo empieza en
 * su fecha → termina (el cobro entra al saldo del trabajador) → pasado el plazo para reclamar (y, si se pagó con Mercado Pago, cuando Mercado Pago la
 * libera) se liquida y lo puede retirar (spec 009).
 * La fecha de liberación es la misma regla que usa el servidor para pagar (`pagableDesde` en server/services/liberacionDeSaldo.ts): el máximo
 * entre el fin del trabajo más los días de reclamo y la liberación de Mercado Pago. Antes de que el trabajo termine es una ESTIMACIÓN con la
 * fecha de fin pactada.
 */
import { diaArgentino, horaArgentina } from '../fechas/zonaArgentina.js';
import { vencePlazoDeReclamo } from './finDelContrato.js';

export interface ContratoParaLosPlazos {
  status?: string | null;
  startDate?: string | Date | null;
  endDate?: string | Date | null;
  completedAt?: string | Date | null;
  clientConfirmedAt?: string | Date | null;
}

export type EtapaDeLaGarantia = 'sin_contrato' | 'antes_de_empezar' | 'en_curso' | 'terminado' | 'pagado' | 'cancelado';

export interface PlazosDeLaGarantia {
  etapa: EtapaDeLaGarantia;
  empieza: string | null;
  termina: string | null;
  /** Desde cuándo se liquida el cobro en el saldo del trabajador (desde ahí lo puede retirar). */
  seLibera: string | null;
  /** `true` mientras el trabajo no terminó: la fecha sale del fin PACTADO y puede moverse. */
  estimada: boolean;
  /** Una frase con lo que sigue, lista para mostrar o mandar en un aviso. */
  proximo: string;
}

const DIA = 86_400_000;
const fecha = (v: string | Date | null | undefined): Date | null => {
  const d = v ? new Date(v) : null;
  return d && Number.isFinite(d.getTime()) ? d : null;
};

/** «8/1/2027 09:00» en hora argentina. */
export function fechaArgentinaCorta(v: string | Date | null | undefined, conHora = true): string {
  const d = fecha(v);
  if (!d) return '';
  const [a, m, dd] = diaArgentino(d).split('-');
  return `${Number(dd)}/${Number(m)}/${a}${conHora ? ` ${horaArgentina(d)}` : ''}`;
}

export function plazosDeLaGarantia(
  contrato: ContratoParaLosPlazos | null | undefined,
  opciones: {
    diasDeReclamo: number; liberaMercadoPagoEl?: string | Date | null; pagadoAlTrabajador?: boolean; ahora?: Date;
    /** Spec 009, T24b: el texto le habla a quien trabaja («tu saldo», «lo podés retirar») en vez de hablar de él. */
    paraElTrabajador?: boolean;
  },
): PlazosDeLaGarantia {
  if (!contrato) {
    return {
      etapa: 'sin_contrato', empieza: null, termina: null, seLibera: null, estimada: true,
      proximo: 'Todavía no hay contrato: la plata no pasa a la garantía hasta que haya un trabajador elegido.',
    };
  }
  const empieza = fecha(contrato.startDate);
  const termina = fecha(contrato.completedAt) ?? fecha(contrato.clientConfirmedAt) ?? fecha(contrato.endDate);
  const terminado = String(contrato.status) === 'completed';
  const libMp = fecha(opciones.liberaMercadoPagoEl);
  // Nunca antes de que venza el plazo para reclamar, que se cuenta desde la fecha de fin (spec 009, la misma regla que `pagableDesde`).
  const venceElReclamo = vencePlazoDeReclamo(contrato, opciones.diasDeReclamo)?.getTime() ?? 0;
  const seLibera = termina ? new Date(Math.max(termina.getTime() + opciones.diasDeReclamo * DIA, libMp?.getTime() ?? 0, venceElReclamo)) : null;
  const base = {
    empieza: empieza?.toISOString() ?? null,
    termina: termina?.toISOString() ?? null,
    seLibera: seLibera?.toISOString() ?? null,
    estimada: !terminado,
  };
  // Spec 009, T10: al terminar, el cobro entra al saldo del trabajador y se liquida en esta fecha; desde ahí lo retira. Nadie le transfiere a mano.
  const yo = opciones.paraElTrabajador === true;
  const suSaldo = yo ? 'tu saldo' : 'el saldo del trabajador';
  const puede = yo ? 'podés' : 'puede';
  const alTerminar = seLibera
    ? `al terminar, el cobro se acredita en ${suSaldo} y se liquida el ${fechaArgentinaCorta(seLibera, false)}`
    : `al terminar, el cobro se acredita en ${suSaldo}`;

  if (['cancelled', 'rejected'].includes(String(contrato.status))) {
    return { ...base, etapa: 'cancelado', seLibera: null, proximo: yo ? 'El contrato se canceló: esta plata no se te paga.' : 'El contrato se canceló: la plata no se le paga al trabajador.' };
  }
  if (opciones.pagadoAlTrabajador) {
    // Pagado a mano por transferencia (antes de 009): queda como historial.
    return { ...base, etapa: 'pagado', estimada: false, proximo: yo ? 'Ya se te pagó.' : 'Ya se le pagó al trabajador.' };
  }
  if (terminado) {
    if (!seLibera) return { ...base, etapa: 'terminado', proximo: `Acreditado en ${suSaldo}.` };
    const dia = fechaArgentinaCorta(seLibera, false);
    const yaPaso = seLibera.getTime() <= (opciones.ahora ?? new Date()).getTime();
    return {
      ...base, etapa: 'terminado',
      proximo: yaPaso
        ? `Acreditado en ${suSaldo} — se liquidó el ${dia}: ya lo ${puede} retirar.`
        : `Acreditado en ${suSaldo} — se liquida el ${dia}. Desde ese día lo ${puede} retirar, si no hay reclamos.`,
    };
  }
  if (['in_progress', 'awaiting_confirmation'].includes(String(contrato.status))) {
    return {
      ...base, etapa: 'en_curso',
      proximo: `El trabajo está en curso${termina ? ` y termina el ${fechaArgentinaCorta(termina)}` : ''}. La plata sigue en garantía; ${alTerminar} si no hay reclamos.`,
    };
  }
  return {
    ...base, etapa: 'antes_de_empezar',
    proximo: `La plata queda en garantía. El trabajo empieza${empieza ? ` el ${fechaArgentinaCorta(empieza)}` : ' en su fecha'}${termina ? ` y termina el ${fechaArgentinaCorta(termina)}` : ''}; ${alTerminar} si no hay reclamos.`,
  };
}
