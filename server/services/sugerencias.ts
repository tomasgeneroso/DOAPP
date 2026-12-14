import { Op, literal } from 'sequelize';
import { User } from '../models/sql/User.model.js';
import { Job } from '../models/sql/Job.model.js';
import { Proposal } from '../models/sql/Proposal.model.js';
import { JobInvitation } from '../models/sql/JobInvitation.model.js';
import { Notification } from '../models/sql/Notification.model.js';
import { conSistema } from '../db/contextoRls.js';
import { esPremium, ATRIBUTOS_DE_MEMBRESIA } from './prioridadDeSoporte.js';
import { ocultarContacto, ocultarDireccion } from './privacidadTrabajo.js';
import { sePuedeVolverAPostular } from '../../shared/jobs/cambioDePresupuesto.js';
import { laHoraDeInicioYaPaso } from '../../shared/contratos/inicioYFinDelContrato.js';
import { etiquetaDeRubro } from '../../shared/perfiles/zonaDeTrabajo.js';
import { avisarEnElChat } from './avisosEnElChat.js';
import { avisos } from '../../shared/chat/avisosDelTrabajo.js';
import {
  INVITACIONES_POR_DIA_Y_PERSONA_QUE_INVITA, INVITACIONES_POR_DIA_Y_TRABAJADOR, MAXIMO_DE_CANDIDATOS, MAXIMO_DE_INVITACIONES_POR_TRABAJO, TARJETAS_POR_PAGINA,
  avisoDeLaInvitacion, bloqueDeUnTrabajo, coincidenciaDeRubro, compararTrabajadoresSugeridos, compararTrabajosSugeridos, escalonDeCercania, estaCerca,
  kmAlTrabajo, kmDeLaPersonaAlPunto, motivoParaNoInvitar, puntoParaMedir, ESCALON_DESCONOCIDO,
  type CodigoParaNoInvitar, type OrigenDelPunto, type PuntoDelMapa, type TrabajadorParaOrdenar, type TrabajoParaOrdenar,
} from '../../shared/sugerencias/sugerencias.js';

/**
 * Sugerencias de trabajadores para un trabajo y de trabajos para quien busca (pedido del dueño, 2026-12-10). La regla de orden vive en `shared/sugerencias/sugerencias.ts`; acá solo
 * se juntan los datos, se aplican las puertas (quién puede ser sugerido, quién puede invitar) y se arma lo que sale: SOLO datos públicos y etiquetas (`pro` solo en las PERSONAS; `cerca`, `coincide`),
 * nunca una distancia, un punto ni una zona de nadie. La cuenta PRO pesa donde se elige a una persona (perfil, contratar, chat), no al ver una publicación.
 */

const ATRIBUTOS_DE_LA_PERSONA = [
  'id', 'name', 'username', 'avatar', 'rating', 'reviewsCount', 'completedJobs', 'profession', 'address',
  'workCategories', 'workAnyCategory', 'workZones', 'workLatitude', 'workLongitude', ...ATRIBUTOS_DE_MEMBRESIA,
];

/** Las cuentas que pueden recibir una invitación o aparecer como sugeridas: registro terminado, correo confirmado, sin baja ni unión. */
const CONDICIONES_DE_UNA_CUENTA_ACTIVA = [
  { isBanned: false },
  { mergedIntoId: null },
  { registrationPending: false },
  { isVerified: true },
  { email: { [Op.and]: [{ [Op.ne]: null }, { [Op.ne]: '' }] } },
  { role: { [Op.in]: ['doer', 'both'] } },
];

type FilaDeUnaPersona = User & Record<string, any>;

export interface TrabajadorSugerido {
  id: string;
  name: string;
  username: string;
  avatar: string | null;
  rating: number;
  reviewsCount: number;
  completedJobs: number;
  profession: string | null;
  city: string | null;
  state: string | null;
  rubros: Array<{ id: string; label: string }>;
  workAnyCategory: boolean;
  pro: boolean;
  cercaDelTrabajo: boolean;
  coincideElRubro: boolean;
  invitado: boolean;
}

const lugaresLibresDe = (job: Job): number => (Number(job.maxWorkers) || 1) - (Array.isArray(job.selectedWorkers) ? job.selectedWorkers.length : 0);

/** El estado del trabajo frente a «invitar» (la misma función para quien mira el carrusel y para quien invita: no hay dos reglas). */
export function motivoDeUnTrabajoParaNoInvitar(job: Job): { codigo: CodigoParaNoInvitar; motivo: string } | null {
  return motivoParaNoInvitar({
    estado: String(job.status),
    lugaresLibres: lugaresLibresDe(job),
    horaDeInicioPasada: laHoraDeInicioYaPaso(job.startDate),
    enLaPapelera: !!(job as any).deletedAt,
  });
}

/* --------------------------------------------------------------------------------------------------------------------------------------------- */
/* Trabajadores sugeridos                                                                                                                         */
/* --------------------------------------------------------------------------------------------------------------------------------------------- */

/** Quiénes quedan afuera por el trabajo mismo: quien lo publicó, quienes ya están elegidos y quienes tienen una postulación viva. */
async function personasQueYaEstanEnElTrabajo(job: Job): Promise<Set<string>> {
  const afuera = new Set<string>([String(job.clientId)]);
  for (const id of Array.isArray(job.selectedWorkers) ? job.selectedWorkers : []) afuera.add(String(id));
  const propuestas = await conSistema(() => Proposal.findAll({ where: { jobId: job.id }, attributes: ['freelancerId', 'status', 'cancellationReason'] }));
  for (const p of propuestas) if (!sePuedeVolverAPostular(p)) afuera.add(String(p.freelancerId));
  return afuera;
}

/** La puerta del rubro, en SQL: quien eligió ese rubro, quien eligió «cualquiera» y quien todavía no eligió ninguno (un dato que no se sabe no descalifica). */
const puertaDelRubro = (categoria: string | null | undefined) =>
  categoria
    ? { [Op.or]: [{ workAnyCategory: true }, { workCategories: { [Op.contains]: [categoria] } }, literal('COALESCE(cardinality("User"."work_categories"), 0) = 0')] }
    : {};

/** ¿Esta persona puede ser sugerida (y por eso invitada) para este trabajo? Una sola respuesta para el carrusel y para quien invita. */
export async function personaInvitable(job: Job, trabajadorId: string): Promise<FilaDeUnaPersona | null> {
  const persona = (await conSistema(() =>
    User.findOne({ where: { [Op.and]: [{ id: trabajadorId }, ...CONDICIONES_DE_UNA_CUENTA_ACTIVA, puertaDelRubro(job.category)] }, attributes: ATRIBUTOS_DE_LA_PERSONA }),
  )) as FilaDeUnaPersona | null;
  if (!persona) return null;
  if ((await personasQueYaEstanEnElTrabajo(job)).has(String(persona.id))) return null;
  return persona;
}

export async function trabajadoresSugeridos(job: Job, pagina: number): Promise<{
  sugeridos: TrabajadorSugerido[];
  hayMas: boolean;
  total: number;
  sinUbicacion: boolean;
}> {
  const punto: PuntoDelMapa | null =
    job.latitude !== null && job.latitude !== undefined && job.longitude !== null && job.longitude !== undefined && Number.isFinite(Number(job.latitude)) && Number.isFinite(Number(job.longitude))
      ? { lat: Number(job.latitude), lng: Number(job.longitude) }
      : null;
  const afuera = await personasQueYaEstanEnElTrabajo(job);
  const candidatos = (await conSistema(() =>
    User.findAll({
      where: { [Op.and]: [...CONDICIONES_DE_UNA_CUENTA_ACTIVA, puertaDelRubro(job.category), { id: { [Op.notIn]: [...afuera] } }] },
      attributes: ATRIBUTOS_DE_LA_PERSONA,
      order: [['rating', 'DESC'], ['completedJobs', 'DESC'], ['id', 'ASC']],
      limit: MAXIMO_DE_CANDIDATOS,
    }),
  )) as FilaDeUnaPersona[];
  const invitados = new Set(
    (await conSistema(() => JobInvitation.findAll({ where: { jobId: job.id }, attributes: ['workerId'] }))).map((i) => String(i.workerId)),
  );

  const filas = candidatos.map((u) => {
    const km = punto ? kmDeLaPersonaAlPunto(punto, u) : null;
    const rubro = coincidenciaDeRubro(job.category, u) as 'coincide' | 'sin-dato';
    const orden: TrabajadorParaOrdenar = {
      id: String(u.id),
      rubro,
      escalon: punto ? escalonDeCercania(km) : ESCALON_DESCONOCIDO,
      pro: esPremium(u),
      rating: Number(u.rating) || 0,
      completedJobs: Number(u.completedJobs) || 0,
    };
    return { u, orden, km, invitado: invitados.has(String(u.id)) };
  });
  // A quien ya se invitó se lo manda al final (sigue a la vista como «Invitado» pero no tapa a quien falta invitar); el resto, por la regla de siempre.
  filas.sort((a, b) => Number(a.invitado) - Number(b.invitado) || compararTrabajadoresSugeridos(a.orden, b.orden));

  const desde = (Math.max(1, pagina) - 1) * TARJETAS_POR_PAGINA;
  const tarjetas = filas.slice(desde, desde + TARJETAS_POR_PAGINA).map(({ u, orden, km, invitado }): TrabajadorSugerido => ({
    id: String(u.id),
    name: u.name,
    username: u.username,
    avatar: u.avatar ?? null,
    rating: Number(u.rating) || 0,
    reviewsCount: Number(u.reviewsCount) || 0,
    completedJobs: orden.completedJobs,
    profession: u.profession ?? null,
    // Solo la ciudad y la provincia: la calle y el número no salen (igual que en el directorio).
    city: u.address?.city ?? null,
    state: u.address?.state ?? null,
    rubros: (u.workCategories || []).map((id: string) => ({ id, label: etiquetaDeRubro(id) })),
    workAnyCategory: !!u.workAnyCategory,
    pro: orden.pro,
    cercaDelTrabajo: estaCerca(km),
    coincideElRubro: orden.rubro === 'coincide',
    invitado,
  }));
  return { sugeridos: tarjetas, hayMas: desde + TARJETAS_POR_PAGINA < filas.length, total: filas.length, sinUbicacion: punto === null };
}

/* --------------------------------------------------------------------------------------------------------------------------------------------- */
/* Invitar a postularse                                                                                                                           */
/* --------------------------------------------------------------------------------------------------------------------------------------------- */

export type ResultadoDeInvitar =
  | { ok: true; invitacionId: string }
  | { ok: false; status: number; code: string; message: string };

const falla = (status: number, code: string, message: string): ResultadoDeInvitar => ({ ok: false, status, code, message });

const hace24Horas = (): Date => new Date(Date.now() - 24 * 3_600_000);

/**
 * Invita a una persona a postularse a un trabajo. Puertas, en este orden: el estado del trabajo (`motivoParaNoInvitar`), que la persona pueda ser sugerida (cuenta activa, rubro,
 * sin postulación viva ni elegida), que no se la haya invitado ya, y los topes (por trabajo, por quien invita y por persona invitada). La invitación se escribe primero (el índice único
 * arbitra dos clics a la vez) y el aviso después; si el aviso no se puede guardar, la invitación se deshace: una invitación sin aviso no sirve para nada.
 */
export async function invitarAPostularse(job: Job, quienInvita: { id: string; name?: string | null }, trabajadorId: string): Promise<ResultadoDeInvitar> {
  if (String(job.clientId) !== String(quienInvita.id)) return falla(403, 'NO_ES_TU_TRABAJO', 'Solo quien publicó el trabajo puede invitar a personas a postularse.');
  const motivo = motivoDeUnTrabajoParaNoInvitar(job);
  if (motivo) return falla(409, motivo.codigo, motivo.motivo);
  if (String(trabajadorId) === String(quienInvita.id)) return falla(400, 'PERSONA_NO_INVITABLE', 'No podés invitarte a vos mismo.');

  const persona = await personaInvitable(job, trabajadorId);
  if (!persona) return falla(404, 'PERSONA_NO_INVITABLE', 'No se puede invitar a esa persona a este trabajo: no hace este rubro, ya se postuló, ya está elegida o no puede recibir invitaciones.');

  if (await conSistema(() => JobInvitation.findOne({ where: { jobId: job.id, workerId: persona.id } }))) return falla(409, 'YA_INVITADO', 'Ya invitaste a esta persona a este trabajo.');

  const [porTrabajo, deQuienInvita, deLaPersona] = await conSistema(() =>
    Promise.all([
      JobInvitation.count({ where: { jobId: job.id } }),
      JobInvitation.count({ where: { invitedBy: quienInvita.id, createdAt: { [Op.gte]: hace24Horas() } } }),
      JobInvitation.count({ where: { workerId: persona.id, createdAt: { [Op.gte]: hace24Horas() } } }),
    ]),
  );
  if (porTrabajo >= MAXIMO_DE_INVITACIONES_POR_TRABAJO) {
    return falla(429, 'TOPE_POR_TRABAJO', `Ya invitaste a ${MAXIMO_DE_INVITACIONES_POR_TRABAJO} personas a este trabajo. Esperá las postulaciones antes de invitar a más.`);
  }
  if (deQuienInvita >= INVITACIONES_POR_DIA_Y_PERSONA_QUE_INVITA) {
    return falla(429, 'TOPE_DEL_DIA', `Hoy ya mandaste ${INVITACIONES_POR_DIA_Y_PERSONA_QUE_INVITA} invitaciones. Probá de nuevo mañana.`);
  }
  if (deLaPersona >= INVITACIONES_POR_DIA_Y_TRABAJADOR) {
    return falla(429, 'PERSONA_CON_MUCHAS_INVITACIONES', 'Esa persona ya recibió varias invitaciones hoy. Probá con otra o más tarde.');
  }

  let invitacion: JobInvitation;
  try {
    invitacion = await conSistema(() => JobInvitation.create({ jobId: job.id, workerId: persona.id, invitedBy: quienInvita.id } as any));
  } catch (e: any) {
    if (e?.name === 'SequelizeUniqueConstraintError' || e?.parent?.code === '23505') return falla(409, 'YA_INVITADO', 'Ya invitaste a esta persona a este trabajo.');
    throw e;
  }

  try {
    const aviso = avisoDeLaInvitacion(quienInvita.name || '', job.title || '');
    await conSistema(() =>
      Notification.create({
        recipientId: persona.id,
        type: 'info',
        category: 'jobs',
        title: aviso.titulo,
        message: aviso.mensaje,
        relatedModel: 'Job',
        relatedId: job.id,
        actionUrl: `/jobs/${job.id}`,
        actionText: 'Ver el trabajo',
        sentVia: ['in_app'],
        data: { jobId: job.id, invitacion: true },
      } as any),
    );
  } catch (e) {
    await conSistema(() => invitacion.destroy()).catch(() => undefined);
    throw e;
  }
  // Además de la notificación, la invitación queda en el chat del trabajo: desde ahí la persona pregunta lo que necesite antes de postularse.
  await avisarEnElChat({ ...avisos.invitacion(), jobId: String(job.id), deId: String(quienInvita.id), paraId: String(persona.id) });
  return { ok: true, invitacionId: String(invitacion.id) };
}

/** ¿Esta persona fue invitada a este trabajo? (la pantalla del trabajo se lo dice a quien trabaja). */
export async function fueInvitada(jobId: string, trabajadorId: string): Promise<boolean> {
  return !!(await conSistema(() => JobInvitation.findOne({ where: { jobId, workerId: trabajadorId }, attributes: ['id'] })));
}

/* --------------------------------------------------------------------------------------------------------------------------------------------- */
/* Trabajos sugeridos para quien busca trabajo                                                                                                    */
/* --------------------------------------------------------------------------------------------------------------------------------------------- */

/** Etiquetas de un trabajo sugerido. Sin `pro`: que quien publicó tenga membresía no cuenta al VER una publicación (pedido del dueño, 2026-12-11). */
export interface TrabajoSugeridoEtiquetas {
  cercaDeVos: boolean;
  coincideConTusIntereses: boolean;
  invitado: boolean;
}

export async function trabajosSugeridos(
  persona: { id: string; workCategories?: string[] | null; workAnyCategory?: boolean | null; workLatitude?: unknown; workLongitude?: unknown },
  pedido: { punto: PuntoDelMapa | null; pagina: number },
): Promise<{ trabajos: Array<Record<string, any>>; hayMas: boolean; total: number; origen: OrigenDelPunto }> {
  const { punto, origen } = puntoParaMedir(pedido.punto, persona);
  const ahora = new Date();
  const candidatos = (await conSistema(() =>
    Job.findAll({
      where: {
        status: 'open',
        publicationPaid: true,
        clientId: { [Op.ne]: persona.id },
        startDate: { [Op.gt]: ahora },
        [Op.or]: [{ endDate: null }, { endDate: { [Op.gte]: ahora } }],
      },
      include: [{ model: User, as: 'client', attributes: ['id', 'name', 'avatar', 'rating', 'reviewsCount'] }],
      order: [['createdAt', 'DESC'], ['id', 'ASC']],
      limit: MAXIMO_DE_CANDIDATOS,
    }),
  )) as Job[];
  const ids = candidatos.map((j) => String(j.id));
  const [propuestas, invitaciones] = ids.length
    ? await conSistema(() =>
        Promise.all([
          Proposal.findAll({ where: { freelancerId: persona.id, jobId: { [Op.in]: ids } }, attributes: ['jobId', 'status', 'cancellationReason'] }),
          JobInvitation.findAll({ where: { workerId: persona.id, jobId: { [Op.in]: ids } }, attributes: ['jobId'] }),
        ]),
      )
    : [[], []];
  const yaPostulado = new Set(propuestas.filter((p) => !sePuedeVolverAPostular(p)).map((p) => String(p.jobId)));
  const invitadoA = new Set(invitaciones.map((i) => String(i.jobId)));

  const filas: Array<{ job: Job; orden: TrabajoParaOrdenar; km: number | null; coincide: boolean; invitado: boolean }> = [];
  for (const job of candidatos) {
    if (yaPostulado.has(String(job.id)) || lugaresLibresDe(job) <= 0) continue;
    const km = punto ? kmAlTrabajo(punto, job) : null;
    const coincidencia = coincidenciaDeRubro(job.category, persona);
    const bloque = bloqueDeUnTrabajo(coincidencia, km);
    if (bloque === null) continue;
    const cliente = (job as any).client;
    filas.push({
      job,
      km,
      coincide: coincidencia === 'coincide',
      invitado: invitadoA.has(String(job.id)),
      orden: {
        id: String(job.id),
        bloque,
        escalon: punto ? escalonDeCercania(km) : ESCALON_DESCONOCIDO,
        ratingDeQuienPublica: Number(cliente?.rating) || 0,
        creadoEn: new Date(job.createdAt as any).getTime() || 0,
      },
    });
  }
  filas.sort((a, b) => compararTrabajosSugeridos(a.orden, b.orden));
  // A quien lo invitó una persona se le muestra primero ese trabajo (es lo más específico que hay). Del resto: lo que va con sus intereses y está cerca, y así.
  // La membresía de quien publicó NO pesa: ver una publicación no depende de si es PRO (la cuenta PRO pesa solo donde se elige a una persona).
  const invitados = filas.filter((f) => f.invitado);
  const resto = filas.filter((f) => !f.invitado);
  const ordenadas = [...invitados, ...resto];

  const desde = (Math.max(1, pedido.pagina) - 1) * TARJETAS_POR_PAGINA;
  const trabajos = ordenadas.slice(desde, desde + TARJETAS_POR_PAGINA).map((f) => {
    // La misma forma que el listado público: sin la dirección exacta y sin datos de contacto.
    const datos: Record<string, any> = ocultarDireccion(ocultarContacto(f.job.toJSON() as any));
    if (datos.price) datos.price = parseFloat(datos.price);
    if (datos.publicationAmount) datos.publicationAmount = parseFloat(datos.publicationAmount);
    if (datos.client?.rating) datos.client.rating = parseFloat(datos.client.rating);
    // De quien publicó solo se muestra lo que ya mostraba el listado: la consulta ni siquiera trae su membresía ni sus fechas.
    const sugerencia: TrabajoSugeridoEtiquetas = { cercaDeVos: estaCerca(f.km), coincideConTusIntereses: f.coincide, invitado: f.invitado };
    return { ...datos, sugerencia };
  });
  return { trabajos, hayMas: desde + TARJETAS_POR_PAGINA < ordenadas.length, total: ordenadas.length, origen };
}
