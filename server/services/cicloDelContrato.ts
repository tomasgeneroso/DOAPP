import { Op } from 'sequelize';
import { avisarContratoAlChatDelEquipo } from './chatDelEquipo.js';
import { Contract } from '../models/sql/Contract.model.js';
import { Job } from '../models/sql/Job.model.js';
import { Notification } from '../models/sql/Notification.model.js';
import { ContractChangeRequest } from '../models/sql/ContractChangeRequest.model.js';
import { ContractCancellationRequest } from '../models/sql/ContractCancellationRequest.model.js';
import { sequelize } from '../config/database.js';
import { intentarDevolverPresupuesto } from './presupuestoDelTrabajo.js';
import { puedeArrancarElTrabajo } from '../../shared/jobs/coherenciaDeEstados.js';
import { POLITICAS } from '../../shared/constants/policies.js';
import { conSistema } from '../db/contextoRls.js';
import { horaArgentina, diaArgentino } from '../../shared/fechas/zonaArgentina.js';
import {
  MINUTOS_PARA_EMPEZAR_ANTES,
  momentoDesdeElQueSePuedeEmpezarAntes,
  momentoEnQueEmpiezaSolo,
  sePuedeEmpezarAntes,
} from '../../shared/contratos/inicioYFinDelContrato.js';

/**
 * El ciclo del contrato que corre solo (regla del dueño, 2026-10-24; ajustada el 2026-12-04):
 *
 *  - EMPIEZA `INICIO_AUTOMATICO_MINUTOS` (10) minutos después de la hora de inicio (2026-12-04: antes era en el mismo instante). No hace falta que un administrador lo
 *    apruebe ni escribir el código de emparejamiento: el emparejamiento es OPCIONAL (se aconseja a quien contrata y se le cuenta a quien trabaja antes de aceptar,
 *    `shared/contratos/inicioYFinDelContrato.ts`); sirve para dejar anotada la presencia de las dos partes en el lugar y, si lo hacen antes, el contrato empieza en ese momento.
 *    Si se emparejan antes (dentro de la hora de inicio y esos minutos) o tocan «Empezar el trabajo antes», empieza en ese momento. NO se puede contratar con la hora de inicio
 *    ya pasada (2026-12-05): `contratar` lo frena.
 *  - TERMINA cuando las dos partes tocan «terminó el trabajo» (`POST /contracts/:id/confirm`) o, si nadie lo hizo, al llegar la hora de fin: el contrato
 *    deja de estar «en progreso» y pasa a «esperando confirmación». Desde ahí corre el plazo de `AUTO_CONFIRMACION_HORAS` (24 h): si las partes no confirman,
 *    se da por terminado solo y se libera el pago (T&C 7.6; jobs/autoConfirmContracts.ts). Es decir, 24 h después de la hora de fin, sin hora extra de gracia.
 *
 * Antes un contrato que nadie empezaba a mano se quedaba «pendiente» para siempre aunque el trabajo ya hubiera pasado, y la pantalla mostraba a la vez
 * «¡Trabajo finalizado!» y «el contrato todavía está pendiente: un administrador tiene que aprobarlo».
 *
 * Qué NO empieza solo: un contrato sin la plata asegurada (ni el pago de la publicación acreditado ni la custodia de este contrato), uno cuyo trabajo ya
 * no está activo, o uno con un pedido de cambio, de cancelación o un reclamo abierto. Esos esperan a que se resuelva.
 */

/** Estados anteriores al inicio: de cualquiera de ellos el contrato puede empezar solo. */
export const ESTADOS_SIN_EMPEZAR = ['pending', 'ready', 'accepted'] as const;

/** ¿La plata de este trabajo está asegurada? El pago de la publicación está acreditado, o la custodia del contrato ya está tomada. */
export function hayPlataAsegurada(
  contrato: { escrowStatus?: unknown; paymentStatus?: unknown },
  trabajo: { publicationPaid?: unknown } | null | undefined,
): boolean {
  if (trabajo?.publicationPaid === true) return true;
  return String(contrato.escrowStatus) === 'held_escrow' || ['escrow', 'held'].includes(String(contrato.paymentStatus));
}

/** ¿Hay algo abierto sobre el contrato que tiene que resolverse antes de que empiece o termine solo? */
export async function tieneAlgoSinResolver(contractId: string): Promise<boolean> {
  const [cambios, cancelaciones] = await Promise.all([
    ContractChangeRequest.count({ where: { contractId, status: 'pending' } as never }),
    ContractCancellationRequest.count({ where: { contractId, status: 'pending' } as never }),
  ]);
  return cambios > 0 || cancelaciones > 0;
}

export interface MotivoParaNoEmpezar {
  code: string;
  message: string;
  status: number;
}

/** «dd/mm HH:MM» en hora argentina (solo «HH:MM» si es hoy): lo que se le dice a quien toca el botón antes de tiempo. */
function textoDeHoraArgentina(instante: Date, ahora: Date): string {
  const hora = horaArgentina(instante);
  const dia = diaArgentino(instante);
  if (dia === diaArgentino(ahora)) return hora;
  const [, mes, d] = dia.split('-');
  return `${d}/${mes} ${hora}`;
}

/**
 * ¿Se puede empezar ESTE contrato ahora con la confirmación de las dos partes («Empezar el trabajo antes», o el emparejamiento con código)? Devuelve el motivo si no.
 *
 * Las dos puertas manuales (`confirm-pairing` y `force-start-pairing` de `routes/contracts.ts`) ponían el contrato «en curso» sin mirar la hora ni lo que mira el ciclo
 * automático (inventario de reglas: `el-contrato-empieza-y-termina-solo`). Ahora piden lo mismo que el ciclo: la hora (desde `EMPEZAR_ANTES_MINUTOS` antes del inicio),
 * el trabajo activo, la plata asegurada, el equipo completo si hace falta y ningún pedido de cambio o de cancelación abierto. Empezar antes NO mueve la hora de fin.
 */
export async function motivoParaNoEmpezarAntes(
  contrato: { id?: unknown; jobId?: unknown; startDate?: unknown; escrowStatus?: unknown; paymentStatus?: unknown },
  ahora: Date = new Date(),
): Promise<MotivoParaNoEmpezar | null> {
  if (contrato.startDate && !sePuedeEmpezarAntes(contrato.startDate as Date, ahora)) {
    const desde = momentoDesdeElQueSePuedeEmpezarAntes(contrato.startDate as Date);
    return {
      code: 'TODAVIA_NO_SE_PUEDE_EMPEZAR',
      status: 409,
      message: `Todavía no se puede empezar el trabajo: se habilita a las ${textoDeHoraArgentina(desde, ahora)} (hora de Argentina), ${MINUTOS_PARA_EMPEZAR_ANTES} minutos antes de la hora de inicio.`,
    };
  }
  // Se lee con permisos de sistema: es una comprobación, no se devuelve nada de lo que se lee.
  const trabajo = await conSistema(() =>
    Job.findByPk(String(contrato.jobId), { attributes: ['id', 'status', 'publicationPaid', 'maxWorkers', 'partialStartAllowed', 'selectedWorkers'] }),
  );
  if (!trabajo || !['open', 'in_progress'].includes(String(trabajo.status))) {
    return { code: 'TRABAJO_NO_ACTIVO', status: 409, message: 'Este trabajo ya no está activo: no se puede empezar.' };
  }
  if (!hayPlataAsegurada(contrato, trabajo)) {
    return { code: 'PLATA_SIN_ASEGURAR', status: 409, message: 'Todavía no está confirmado el pago de este trabajo: no se puede empezar hasta que esté asegurado.' };
  }
  if (!puedeArrancarElTrabajo(trabajo)) {
    return { code: 'EQUIPO_INCOMPLETO', status: 409, message: 'Este trabajo no empieza hasta cubrir todos los lugares del equipo.' };
  }
  if (await conSistema(() => tieneAlgoSinResolver(String(contrato.id)))) {
    return { code: 'HAY_UN_PEDIDO_ABIERTO', status: 409, message: 'Hay un pedido de cambio o de cancelación sin responder en este contrato: se resuelve primero y después se empieza.' };
  }
  return null;
}

const avisar = (recipientId: string, contractId: string, title: string, message: string, actionText = 'Ver contrato') =>
  Notification.create({
    recipientId,
    type: 'info',
    category: 'contracts',
    title,
    message,
    relatedModel: 'Contract',
    relatedId: contractId,
    actionText,
    data: { contractId, automatico: true },
    read: false,
  } as never).catch((e: unknown) => console.error('[ciclo del contrato] no se pudo avisar:', (e as Error).message));

/**
 * Empieza los contratos a los que les llegó la hora de inicio. Devuelve cuántos empezaron.
 * El UPDATE es condicional al estado: si alguien lo empezó a mano un instante antes, no se pisa.
 */
export async function iniciarContratosQueLlegaronASuHora(ahora: Date = new Date(), soloElContrato?: string): Promise<number> {
  const candidatos = (await Contract.findAll({
    where: { status: { [Op.in]: [...ESTADOS_SIN_EMPEZAR] }, startDate: { [Op.lte]: ahora }, ...(soloElContrato ? { id: soloElContrato } : {}) } as never,
    include: [{ model: Job, as: 'job', attributes: ['id', 'title', 'status', 'publicationPaid', 'maxWorkers', 'partialStartAllowed', 'selectedWorkers'] }],
    order: [['startDate', 'ASC']],
    limit: 200,
  })) as unknown as Array<Contract & { job?: { title?: string; status?: string; publicationPaid?: boolean; maxWorkers?: number; partialStartAllowed?: boolean; selectedWorkers?: string[] } }>;

  let empezaron = 0;
  for (const contrato of candidatos) {
    try {
      const trabajo = contrato.job;
      if (!trabajo || !['open', 'in_progress'].includes(String(trabajo.status))) continue;
      if (!hayPlataAsegurada(contrato, trabajo)) continue;
      if (!puedeArrancarElTrabajo(trabajo)) continue;
      // Se da por iniciado MINUTOS_DE_ESPERA_PARA_EMPEZAR minutos después de la hora de inicio (el emparejamiento es opcional; esos minutos dejan lugar a emparejarse o a
      // objetar). Ya no se crean contratos con la hora de inicio pasada (`contratar` los frena), así que no hay un caso de «creado tarde».
      const empezoEl = momentoEnQueEmpiezaSolo(contrato.startDate);
      if (ahora.getTime() < empezoEl.getTime()) continue;
      if (await tieneAlgoSinResolver(String(contrato.id))) continue;
      // El contrato y el trabajo pasan a «en curso» en la MISMA transacción: nunca queda uno empezado y el otro como publicado.
      const [filas, trabajosQueEmpezaron] = await sequelize.transaction(async (t) => {
        const [contratos] = await Contract.update(
          {
            status: 'in_progress',
            actualStartDate: empezoEl,
            // Sin código de emparejamiento no hubo verificación de presencia: queda anotado, no «pendiente».
            locationVerificationStatus: contrato.locationVerificationStatus === 'pending' || !contrato.locationVerificationStatus ? 'skipped' : contrato.locationVerificationStatus,
          } as never,
          { where: { id: contrato.id, status: { [Op.in]: [...ESTADOS_SIN_EMPEZAR] } } as never, transaction: t },
        );
        if (contratos === 0) return [0, 0];
        const [trabajos] = await Job.update({ status: 'in_progress' } as never, { where: { id: contrato.jobId, status: 'open' } as never, transaction: t });
        return [contratos, trabajos];
      });
      if (filas === 0) continue;
      empezaron += 1;
      // Un equipo que arranca ya no suma gente: lo que no se contrató vuelve a quien publicó (si falla, el barrido de devolución lo reintenta).
      if (trabajosQueEmpezaron > 0 && (Number(trabajo.maxWorkers) || 1) > 1) await intentarDevolverPresupuesto(String(contrato.jobId));
      void avisarContratoAlChatDelEquipo(String(contrato.id), (n) => `▶️ Empezó el trabajo de ${n}.`, 'contrato_empezo');

      const titulo = trabajo.title || 'el trabajo';
      // Spec 009, T24b: el aviso dice cuándo termina y desde cuándo se podrá retirar el cobro; sale en la app, push y correo, una vez por contrato.
      const { plazosDelContrato } = await import('./liberacionDeSaldo.js');
      const { avisarDelCobro } = await import('./avisosDelCobro.js');
      const { default: Payment } = await import('../models/sql/Payment.model.js');
      const pago: any = await Payment.findOne({ where: { contractId: String(contrato.id) } as never }).catch(() => null);
      const enCurso = { ...(typeof contrato.get === 'function' ? contrato.get({ plain: true }) : contrato), status: 'in_progress' };
      const [paraElCliente, paraElTrabajador] = await Promise.all([plazosDelContrato(enCurso, pago), plazosDelContrato(enCurso, pago, { paraElTrabajador: true })]);
      const empezo = (userId: string, mensaje: string) =>
        avisarDelCobro({
          userId,
          prefijo: 'contrato_empezo:',
          de: String(contrato.id),
          categoria: 'contract',
          tipo: 'info',
          texto: { titulo: 'Empezó el trabajo', mensaje, enlace: `/contracts/${contrato.id}`, textoDelEnlace: 'Ver contrato' },
          relatedModel: 'Contract',
          relatedId: String(contrato.id),
          datos: { contractId: String(contrato.id), automatico: true, termina: paraElCliente.termina, seLibera: paraElCliente.seLibera },
        }).catch((e: unknown) => console.error('[ciclo del contrato] no se pudo avisar:', (e as Error).message));
      await empezo(String(contrato.clientId), `Llegó la hora de inicio de "${titulo}": el contrato está en progreso. ${paraElCliente.proximo} Si hay algún problema durante el trabajo, tocá «Hubo problemas durante el trabajo» en el contrato.`);
      // Recordatorio al trabajador (pedido del dueño, 2026-11-21): al terminar tiene que tocar «Completé el trabajo»; si no, se confirma solo.
      await empezo(String(contrato.doerId), `Llegó la hora de inicio de "${titulo}": el contrato está en progreso. ${paraElTrabajador.proximo} Cuando termines, tocá «Completé el trabajo»: si no lo hacés, se confirma solo ${POLITICAS.AUTO_CONFIRMACION_HORAS} horas después de la hora de fin, salvo que quien contrató se oponga.`);
    } catch (e) {
      console.error(`[ciclo del contrato] no se pudo iniciar el contrato ${contrato.id}:`, (e as Error).message);
    }
  }
  return empezaron;
}

/**
 * Pasa a «esperando confirmación» los contratos en progreso a los que ya les llegó la hora de fin sin que nadie confirmara. Ahí empiezan a correr las
 * `AUTO_CONFIRMACION_HORAS` (24 h) para responder; vencidas, `autoConfirmContracts` los da por terminados y libera el pago. `awaitingConfirmationAt` es el
 * momento en que se avisa (no la hora de fin): un contrato que se descubre tarde (por ejemplo uno que nadie empezó) también tiene sus 24 h para responder. Un trabajo de fin flexible que todavía no tiene fecha de fin no termina solo: la fecha del
 * contrato es solo una estimación (inicio + duración estimada). Devuelve cuántos.
 */
export async function cerrarContratosQueTerminaron(ahora: Date = new Date()): Promise<number> {
  const candidatos = (await Contract.findAll({
    where: { status: 'in_progress', endDate: { [Op.ne]: null, [Op.lte]: ahora } } as never,
    include: [{ model: Job, as: 'job', attributes: ['id', 'title', 'endDate', 'endDateFlexible'] }],
    order: [['endDate', 'ASC']],
    limit: 200,
  })) as unknown as Array<Contract & { job?: { title?: string; endDate?: Date | null; endDateFlexible?: boolean } }>;

  let terminaron = 0;
  for (const contrato of candidatos) {
    try {
      // Fin flexible y sin fecha de fin: la fecha del contrato es una estimación, no una hora de fin.
      if (contrato.job?.endDateFlexible && !contrato.job.endDate) continue;
      // Una ampliación pedida y sin responder mueve la hora de fin: se espera a que se resuelva.
      if (contrato.extensionRequestedBy && !contrato.extensionApprovedBy) continue;
      if (await tieneAlgoSinResolver(String(contrato.id))) continue;

      const [filas] = await Contract.update(
        { status: 'awaiting_confirmation', awaitingConfirmationAt: ahora } as never,
        { where: { id: contrato.id, status: 'in_progress' } as never },
      );
      if (filas === 0) continue;
      terminaron += 1;
      void avisarContratoAlChatDelEquipo(String(contrato.id), (n) => `⏳ Pasó la hora de fin del trabajo de ${n}: falta confirmar.`, 'contrato_fin_de_plazo');

      const titulo = contrato.job?.title || 'el trabajo';
      const aviso = `Pasó la hora de fin de "${titulo}". Confirmá que el trabajo se completó; si nadie responde en ${POLITICAS.AUTO_CONFIRMACION_HORAS} horas, se confirma solo y se libera el pago.`;
      await avisar(String(contrato.clientId), String(contrato.id), 'Terminó el trabajo: falta confirmar', aviso, 'Confirmar');
      await avisar(String(contrato.doerId), String(contrato.id), 'Terminó el trabajo: falta confirmar', aviso, 'Confirmar');
    } catch (e) {
      console.error(`[ciclo del contrato] no se pudo cerrar el contrato ${contrato.id}:`, (e as Error).message);
    }
  }
  return terminaron;
}
