/**
 * Cada acción de un trabajo entre dos personas deja también un aviso en su chat (pedido del dueño, 2026-12-11: «las invitaciones deben
 * enviarse por chat y tener su notificación como lo hace ahora. Lo mismo para cada acción de un trabajo»). La notificación de siempre sigue
 * saliendo como antes; esto la acompaña: el aviso queda en la conversación de ese trabajo, a la vista de las dos partes, y desde ahí se
 * contesta. Es lo que hace que la gente hable entre sí y vuelva a la app.
 *
 * Reglas:
 *   - La conversación es la del trabajo entre esas dos personas (la misma que abre una postulación). Si no existe, se crea.
 *   - El texto lo leen LAS DOS partes, así que va en tercera persona y con nombres («Ana invitó a Juan a postularse»), nunca «te».
 *   - La acción va como `aviso_<algo>` y nunca con `proposalId` en la metadata: así el chat lo dibuja como aviso y no como una tarjeta de
 *     postulación con botones (shared/chat/tarjetas.ts), y las rutas que actualizan la tarjeta de la postulación no lo tocan.
 *   - No crea otra notificación: la acción ya tiene la suya. Sí suma el no leído y lo manda en vivo.
 *   - Nunca frena la acción: si el aviso no se puede dejar, se anota y la acción sigue.
 */
import { Op } from 'sequelize';
import { Conversation } from '../models/sql/Conversation.model.js';
import { ChatMessage } from '../models/sql/ChatMessage.model.js';
import { Job } from '../models/sql/Job.model.js';
import { Contract } from '../models/sql/Contract.model.js';
import { User } from '../models/sql/User.model.js';
import { conSistema } from '../db/contextoRls.js';
import { textoDelAviso, type AvisoDelChat } from '../../shared/chat/avisosDelTrabajo.js';

export type { AvisoDelChat };

type Emisor = { emitir(sala: string, evento: string, datos: unknown): void; noLeidos(userId: string, cantidad: number, conversaciones: number): void };

/** El socket se pide recién al usarlo: importar `../index.js` arriba arrancaría el servidor entero en las pruebas y en los scripts. */
async function emisor(): Promise<Emisor | null> {
  try {
    const { socketService } = await import('../index.js');
    if (!socketService) return null;
    return {
      emitir: (sala, evento, datos) => (socketService as any).getIO?.().to(sala).emit(evento, datos),
      noLeidos: (userId, cantidad, conversaciones) => socketService.notifyUnreadMessagesUpdate(userId, cantidad, conversaciones),
    };
  } catch {
    return null;
  }
}

async function noLeidosDe(userId: string): Promise<{ cantidad: number; conversaciones: number }> {
  const conversaciones = await Conversation.findAll({ where: { participants: { [Op.contains]: [userId] }, archived: false }, attributes: ['id', 'unreadCount'] });
  let cantidad = 0;
  let conAlgo = 0;
  for (const c of conversaciones) {
    const n = Number((c.unreadCount as Record<string, number> | null)?.[userId]) || 0;
    cantidad += n;
    if (n > 0) conAlgo++;
  }
  return { cantidad, conversaciones: conAlgo };
}

/** Busca la conversación del trabajo entre las dos personas o la crea. */
async function conversacionDelTrabajo(jobId: string, a: string, b: string): Promise<Conversation> {
  const existente = await Conversation.findOne({ where: { participants: { [Op.contains]: [a, b] }, jobId, type: 'direct' } as any });
  if (existente) return existente;
  return Conversation.create({ participants: [a, b], jobId, type: 'direct', lastMessageAt: new Date() } as any);
}

/**
 * Deja el aviso en el chat del trabajo entre `deId` (quien hizo la acción: el mensaje sale a su nombre) y `paraId` (a quien le toca leerlo).
 * Devuelve el id de la conversación, o null si no se pudo (nunca lanza).
 */
export async function avisarEnElChat(aviso: AvisoDelChat & { jobId: string; deId: string; paraId: string; paraLosDos?: boolean }): Promise<string | null> {
  const de = String(aviso.deId);
  const para = String(aviso.paraId);
  if (!aviso.jobId || !de || !para || de === para) return null;
  try {
    const resultado = await conSistema(async () => {
      const [trabajo, personas] = await Promise.all([
        Job.findByPk(aviso.jobId, { attributes: ['id', 'title'] }),
        User.findAll({ where: { id: [de, para] }, attributes: ['id', 'name'] }),
      ]);
      if (!trabajo) return null;
      const nombre = (id: string) => String(personas.find((p) => String(p.id) === id)?.name || '').trim();
      const texto = textoDelAviso(aviso, trabajo.title || 'el trabajo', { de: nombre(de), para: nombre(para) });
      const conversacion = await conversacionDelTrabajo(String(trabajo.id), de, para);
      const mensaje = await ChatMessage.create({
        conversationId: conversacion.id,
        senderId: de,
        message: texto.mensaje,
        type: 'system',
        metadata: { jobId: String(trabajo.id), action: `aviso_${aviso.accion}`, ...(aviso.datos || {}) },
      } as any);
      await mensaje.reload({ include: [{ model: User, as: 'sender', attributes: ['id', 'name', 'avatar'] }] });

      conversacion.lastMessage = texto.resumen.slice(0, 200);
      conversacion.lastMessageAt = new Date();
      const noLeidos = { ...((conversacion.unreadCount as Record<string, number> | null) || {}) };
      // Un aviso de DOAPP (no lo hizo ninguna de las partes) es nuevo para las dos.
      const destinatarios = aviso.paraLosDos ? [para, de] : [para];
      for (const id of destinatarios) noLeidos[id] = (Number(noLeidos[id]) || 0) + 1;
      conversacion.unreadCount = noLeidos as any;
      conversacion.changed('unreadCount', true);
      // Una conversación archivada vuelve a la lista: llegó algo nuevo de ese trabajo.
      if ((conversacion as any).archived) (conversacion as any).archived = false;
      await conversacion.save();
      const totales = await Promise.all(destinatarios.map(async (id) => ({ id, ...(await noLeidosDe(id)) })));
      return { conversacionId: String(conversacion.id), mensaje: mensaje.toJSON(), totales };
    });
    if (!resultado) return null;

    const socket = await emisor();
    if (socket) {
      socket.emitir(`conversation:${resultado.conversacionId}`, 'message:new', resultado.mensaje);
      for (const t of resultado.totales) socket.noLeidos(t.id, t.cantidad, t.conversaciones);
    }
    return resultado.conversacionId;
  } catch (e) {
    console.warn(`⚠️ No se pudo dejar el aviso «${aviso.accion}» en el chat del trabajo ${aviso.jobId}:`, (e as Error)?.message);
    return null;
  }
}

/** Para las acciones de un contrato: las dos partes salen del contrato (quien hizo la acción y la otra). */
export async function avisarEnElChatDelContrato(
  contrato: { jobId?: unknown; clientId?: unknown; doerId?: unknown } | null | undefined,
  deId: string,
  aviso: AvisoDelChat,
): Promise<string | null> {
  if (!contrato?.jobId || !contrato.clientId || !contrato.doerId) return null;
  const cliente = String(contrato.clientId);
  const trabajador = String(contrato.doerId);
  const de = String(deId);
  if (de !== cliente && de !== trabajador) return null; // acciones del equipo o del sistema: las cuentan sus propias notificaciones
  return avisarEnElChat({ ...aviso, jobId: String(contrato.jobId), deId: de, paraId: de === cliente ? trabajador : cliente });
}

/** Un aviso que no hizo ninguna de las partes (lo hizo DOAPP: un administrador o el reloj del reclamo). Les llega a las dos. */
export async function avisarDeDoappEnElChatDelContrato(
  contrato: { jobId?: unknown; clientId?: unknown; doerId?: unknown } | null | undefined,
  aviso: AvisoDelChat,
): Promise<string | null> {
  if (!contrato?.jobId || !contrato.clientId || !contrato.doerId) return null;
  return avisarEnElChat({ ...aviso, jobId: String(contrato.jobId), deId: String(contrato.clientId), paraId: String(contrato.doerId), paraLosDos: true });
}

/**
 * Los pasos de un reclamo: el contrato se busca acá. Con `deId` (una de las partes) sale a su nombre y le llega a la otra; sin `deId`,
 * es de DOAPP y les llega a las dos. Nunca lanza.
 */
export async function avisarEnElChatDelReclamo(contratoId: unknown, deId: string | null, aviso: AvisoDelChat): Promise<string | null> {
  try {
    const contrato = await conSistema(() => Contract.findByPk(String(contratoId), { attributes: ['id', 'jobId', 'clientId', 'doerId'] }));
    return deId ? await avisarEnElChatDelContrato(contrato, deId, aviso) : await avisarDeDoappEnElChatDelContrato(contrato, aviso);
  } catch (e) {
    console.warn(`⚠️ No se pudo dejar el aviso «${aviso.accion}» del reclamo en el chat:`, (e as Error)?.message);
    return null;
  }
}
