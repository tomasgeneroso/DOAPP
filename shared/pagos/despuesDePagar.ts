/**
 * Qué se le muestra a quien vuelve de pagar, según QUÉ pagó (pedido del dueño, 2026-11-30: pagó una promoción y la pantalla ofrecía «ver mis
 * trabajos»). El tipo viene en la dirección de vuelta que arma el servidor (`/payment/success?type=…`).
 */
import { nombreDelTipoDePago } from './tiposDePago.js';

export interface BotonDespuesDePagar {
  texto: string;
  ruta: string;
}

export interface DespuesDePagar {
  /** «Promoción de perfil · 3 días». */
  quePagaste: string;
  principal: BotonDespuesDePagar;
  secundario: BotonDespuesDePagar;
}

/** Los tipos que vuelven por la pantalla de pago confirmado. `contract` es el nombre que usa la dirección para el pago de un contrato. */
export const TIPOS_QUE_VUELVEN_DE_PAGAR = ['job_publication', 'budget_increase', 'contract', 'membership', 'profile_promotion', 'advertisement'] as const;

export function despuesDePagar(tipo: string, datos: { jobId?: string | null; contractId?: string | null; dias?: number | null } = {}): DespuesDePagar {
  const trabajo = datos.jobId ? `/jobs/${datos.jobId}` : '/my-jobs';
  const panel: BotonDespuesDePagar = { texto: 'Ir al Dashboard', ruta: '/dashboard' };
  const nombre = nombreDelTipoDePago(tipo === 'contract' ? 'contract_payment' : tipo);
  switch (tipo) {
    case 'profile_promotion':
      return {
        quePagaste: datos.dias ? `${nombre} · ${datos.dias} ${datos.dias === 1 ? 'día' : 'días'}` : nombre,
        principal: { texto: 'Ver mi promoción en el muro', ruta: '/?mi-promocion=1' },
        secundario: { texto: 'Volver a promocionar mi perfil', ruta: '/settings?tab=promotion' },
      };
    case 'advertisement':
      return { quePagaste: nombre, principal: { texto: 'Seguir mi aviso', ruta: '/publicidad' }, secundario: panel };
    case 'membership':
      return { quePagaste: nombre, principal: { texto: 'Ver mi membresía', ruta: '/settings?tab=membership' }, secundario: panel };
    case 'budget_increase':
      return { quePagaste: nombre, principal: { texto: 'Ver mi trabajo', ruta: trabajo }, secundario: panel };
    case 'job_publication':
      return { quePagaste: nombre, principal: { texto: 'Ver mi publicación', ruta: trabajo }, secundario: { texto: 'Ver mis trabajos', ruta: '/my-jobs' } };
    default:
      return { quePagaste: nombre, principal: { texto: 'Ver el contrato', ruta: datos.contractId ? `/contracts/${datos.contractId}` : '/my-jobs' }, secundario: panel };
  }
}
